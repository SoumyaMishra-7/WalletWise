// Restrict integration tests to the local in-memory database.
jest.mock('../utils/currencyConverter', () => ({
    BASE_CURRENCY: 'USD',
    getRate: jest.fn().mockResolvedValue(1)
}));
jest.mock('../utils/mailer', () => ({ sendEmail: jest.fn() }));

const request = require('supertest');
const app = require('../server');
const SavingsGoal = require('../models/SavingGoal');
const User = require('../models/User');
const mongoose = require('mongoose');

describe('Savings Goals Protected Routes', () => {
    let token;

    beforeEach(async () => {
        // Register and login to get a token
        const userData = {
            studentId: 'GOALSTU' + Date.now(),
            fullName: 'Goal Test User',
            email: `goaltest${Date.now()}@example.com`,
            password: 'Password123!',
            department: 'Computer Science',
            year: '3rd'
        };
        const regRes = await request(app).post('/api/v1/auth/register').send(userData);
        token = regRes.body.token;
        await User.updateOne({ email: userData.email }, { $set: { walletBalance: 1000 } });
    });

    it('POST /api/savings-goals should creating a savings goal (protected)', async () => {
        const goalData = {
            name: 'New Laptop',
            description: 'Save for a new gaming laptop',
            targetAmount: 50000,
            currentAmount: 5000,
            targetDate: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString(),
            category: 'Other',
            priority: 'Medium',
            monthlyContribution: 7500,
            isActive: true
        };

        const res = await request(app)
            .post('/api/v1/savings-goals')
            .set('Authorization', `Bearer ${token}`)
            .send(goalData);
        expect(res.statusCode).toBe(201);
        expect(res.body).toHaveProperty('success', true);
        expect(res.body.goal).toHaveProperty('name', 'New Laptop');
        expect(res.body.goal).toHaveProperty('daysRemaining');
        expect(res.body.goal).toHaveProperty('requiredDailySavings');
        expect(res.body.goal).toHaveProperty('requiredWeeklySavings');
        expect(res.body.goal).toHaveProperty('status');
    });

    it('GET /api/v1/savings-goals should list goals (protected)', async () => {
        const res = await request(app)
            .get('/api/v1/savings-goals')
            .set('Authorization', `Bearer ${token}`);

        expect(res.statusCode).toBe(200);
        expect(res.body).toHaveProperty('success', true);
        expect(Array.isArray(res.body.goals)).toBe(true);
    });

    it('allows contributions to overdue goals, preserves deadline, and updates progress atomically', async () => {
        const created = await request(app)
            .post('/api/v1/savings-goals')
            .set('Authorization', `Bearer ${token}`)
            .send({
                name: 'Overdue goal regression',
                targetAmount: 100,
                currentAmount: 0,
                targetDate: new Date(Date.now() + 7 * 86400000).toISOString()
            });
        expect(created.statusCode).toBe(201);
        const id = created.body.goal.id;
        // Simulate an existing goal whose valid creation-time deadline has passed.
        const pastDate = new Date(Date.now() - 86400000);
        await SavingsGoal.collection.updateOne(
            { _id: new mongoose.Types.ObjectId(id) },
            { $set: { targetDate: pastDate } }
        );
        const contribute = (amount) => request(app)
            .patch(`/api/savings-goals/${id}/add`)
            .set('Authorization', `Bearer ${token}`)
            .send({ amount });
        const responses = await Promise.all([contribute(20), contribute(30)]);
        expect(responses.every(response => response.statusCode === 200)).toBe(true);
        const stored = await SavingsGoal.findById(id);
        expect(stored.progress).toBeCloseTo(50);
        expect(stored.targetDate.getTime()).toBe(pastDate.getTime());
        const capped = await contribute(100);
        expect(capped.statusCode).toBe(200);
        expect(capped.body.goal.progress).toBe(100);
        expect(capped.body.goal.status).toBe('Completed');
        const invalid = await contribute(-1);
        expect(invalid.statusCode).toBe(400);
        const unauthorized = await request(app)
            .patch(`/api/savings-goals/${id}/add`).send({ amount: 1 });
        expect(unauthorized.statusCode).toBe(401);
    });

    it('POST /api/v1/savings-goals should fail without token', async () => {
        const res = await request(app)
            .post('/api/v1/savings-goals')
            .send({});

        expect(res.statusCode).toBe(401);
    });
});
