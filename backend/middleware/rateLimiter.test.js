// Hard-limit tests use the real server and real limiter instances. Stub only
// the delay layer here so a test that sends 100 local requests is not slowed
// by two seconds per request. The real delay middleware is tested separately.
jest.mock('./rateLimiter', () => {
  const real = jest.requireActual('./rateLimiter');
  return { ...real, speedLimiter: (_req, _res, next) => next() };
});

// Never contact the exchange-rate service while importing the server.
jest.mock('../utils/currencyConverter', () => ({
  BASE_CURRENCY: 'USD',
  getRate: jest.fn().mockResolvedValue(1),
  convertCurrency: jest.fn(async (amount) => amount),
  fetchExchangeRates: jest.fn().mockResolvedValue({ USD: 1 }),
}));

const express = require('express');
const request = require('supertest');
const { authLimiter, globalLimiter, totalTrafficLimiter, speedLimiter } =
  jest.requireActual('./rateLimiter');
const app = require('../server');

const AUTH_IP = '192.0.2.10';
const OTHER_AUTH_IP = '192.0.2.11';
const FINANCE_IP = '192.0.2.12';
const OTHER_FINANCE_IP = '192.0.2.13';
const ISOLATED_AUTH_IP = '192.0.2.14';
const SPEED_IP = '192.0.2.15';

beforeEach(() => {
  // Reset the actual in-memory stores between tests; no public servers involved.
  for (const ip of [AUTH_IP, OTHER_AUTH_IP, FINANCE_IP, OTHER_FINANCE_IP, ISOLATED_AUTH_IP]) {
    authLimiter.resetKey(ip);
    globalLimiter.resetKey(ip);
  }
  totalTrafficLimiter.resetKey('global');
  speedLimiter.resetKey(SPEED_IP);
});

describe('Request throttling', () => {
  // Silence repetitive request logs, without hiding Jest assertion failures.
  beforeAll(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
  afterAll(() => jest.restoreAllMocks());

  it('counts each real login or register request once across API aliases', async () => {
    for (let i = 0; i < 100; i += 1) {
      const path = i % 2 ? '/api/auth/register' : '/api/v1/auth/login';
      // Deliberately invalid input tests rate-limit middleware before any
      // database writes or credential checks.
      const response = await request(app).post(path)
        .set('X-Forwarded-For', AUTH_IP).send({}).expect(400);
      if (i === 0) {
        expect(response.headers['ratelimit-remaining']).toBe('99');
      }
    }
    const denied = await request(app).post('/api/v1/auth/login')
      .set('X-Forwarded-For', AUTH_IP).send({}).expect(429);
    expect(denied.body.success).toBe(false);
    expect(Number(denied.headers['retry-after'])).toBeGreaterThan(0);
    await request(app).post('/api/v1/auth/login')
      .set('X-Forwarded-For', OTHER_AUTH_IP).send({}).expect(400);
  });

  it('blocks excessive requests to actual transaction and budget endpoints', async () => {
    const paths = [
      ['post', '/api/v1/transactions'],
      ['put', '/api/v1/transactions/507f1f77bcf86cd799439011'],
      ['delete', '/api/transactions/507f1f77bcf86cd799439011'],
      ['post', '/api/v1/budget'],
      ['put', '/api/budget/507f1f77bcf86cd799439011'],
    ];

    for (let i = 0; i < 100; i += 1) {
      const [method, path] = paths[i % paths.length];
      // No access token: financial operations are not executed.
      await request(app)[method](path)
        .set('X-Forwarded-For', FINANCE_IP).send({}).expect(401);
    }
    const denied = await request(app).post('/api/v1/budget')
      .set('X-Forwarded-For', FINANCE_IP).send({}).expect(429);
    expect(denied.body).toEqual({
      success: false,
      message: 'Too many requests from this IP, please try again after 15 minutes',
    });
    expect(Number(denied.headers['retry-after'])).toBeGreaterThan(0);
    await request(app).post('/api/v1/transactions')
      .set('X-Forwarded-For', OTHER_FINANCE_IP).send({}).expect(401);
  });

  it('returns the configured auth-specific 429 response at its threshold', async () => {
    // Isolate the real auth limiter because the server's global limiter may
    // reject first when the IP has already exhausted its global quota.
    const router = express();
    router.set('trust proxy', 1);
    router.use('/api/v1/auth', authLimiter);
    router.post('/api/v1/auth/login', (_req, res) => res.sendStatus(204));
    for (let i = 0; i < 100; i += 1) {
      await request(router).post('/api/v1/auth/login')
        .set('X-Forwarded-For', ISOLATED_AUTH_IP).expect(204);
    }
    const denied = await request(router).post('/api/v1/auth/login')
      .set('X-Forwarded-For', ISOLATED_AUTH_IP).expect(429);
    expect(denied.body).toEqual({
      success: false,
      message: 'Too many login attempts from this IP, please try again after 15 minutes',
    });
  });

  it('applies the aggregate traffic fuse independently of source IP', async () => {
    const router = express();
    router.set('trust proxy', 1);
    router.get('/health', totalTrafficLimiter, (_req, res) => res.sendStatus(204));
    // Bounded, local loopback requests only; the two addresses share a quota.
    for (let i = 0; i < 1000; i += 1) {
      const ip = i % 2 ? '198.51.100.1' : '198.51.100.2';
      await request(router).get('/health').set('X-Forwarded-For', ip).expect(204);
    }
    const denied = await request(router).get('/health')
      .set('X-Forwarded-For', '198.51.100.3').expect(429);
    expect(denied.body).toEqual({
      success: false,
      message: 'The server is currently experiencing high traffic. Please try again later.',
    });
    expect(denied.headers['ratelimit-limit']).toBeUndefined();
  }, 30_000);

  it('uses the actual speed limiter to delay requests after 50 hits', async () => {
    const router = express();
    router.set('trust proxy', 1);
    router.get('/health', speedLimiter, (req, res) => res.json({
      delay: req.slowDown.delay,
    }));
    for (let i = 0; i < 50; i += 1) {
      const allowed = await request(router).get('/health').set('X-Forwarded-For', SPEED_IP);
      expect(allowed.body.delay).toBe(0);
    }
    const throttled = await request(router).get('/health').set('X-Forwarded-For', SPEED_IP);
    expect(throttled.status).toBe(200);
    expect(throttled.body.delay).toBe(2000);
  });
});
