// Keep test suites independent of outside currency and email providers.
jest.mock('axios', () => {
    const axios = jest.requireActual('axios');
    jest.spyOn(axios, 'get').mockImplementation(async (url) => {
        if (!url.startsWith('https://open.er-api.com/v6/latest/')) {
            throw new Error('Unexpected external HTTP GET in test: ' + url);
        }
        return { data: { rates: { USD: 1, INR: 83, JPY: 150, GBP: 0.8, EUR: 0.9 } } };
    });
    return axios;
});
jest.mock('../utils/mailer', () => ({
    sendEmail: jest.fn().mockResolvedValue({ skipped: true })
}));

const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

let mongoServer;

beforeAll(async () => {
    // One replica-set fixture per suite supports both normal writes and transactions.
    mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);
});

afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
});

beforeEach(async () => {
    const collections = mongoose.connection.collections;
    for (const key in collections) {
        const collection = collections[key];
        await collection.deleteMany();
    }
});
