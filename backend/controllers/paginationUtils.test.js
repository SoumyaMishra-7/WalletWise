// Exercise the mounted transaction router and real controller, authenticated
// with the production token helper against the shared in-memory MongoDB.
jest.mock('../utils/currencyConverter', () => ({
    BASE_CURRENCY: 'USD',
    getRate: jest.fn().mockResolvedValue(1),
}));

const express = require('express');
const request = require('supertest');
const User = require('../models/User');
const Transaction = require('../models/Transactions');
const transactionRoutes = require('../routes/transactionRoutes');
const errorMiddleware = require('../middleware/errorMiddleware');
const { signAccessToken } = require('../utils/tokens');

const endpoint = '/api/v1/transactions';
const app = express();
app.use(express.json());
app.use(endpoint, transactionRoutes);
app.use(errorMiddleware);

describe('GET /api/v1/transactions query behavior', () => {
    let user;

    const fixture = (userId, amount, date, type = 'expense') => ({
        userId, type, amount, date, category: type === 'income' ? 'salary' : 'food',
    });

    const list = async (query = {}) => {
        const res = await request(app)
            .get(endpoint)
            .set('Authorization', 'Bearer ' + signAccessToken(user))
            .query(query)
            .expect(200);
        expect(res.body.success).toBe(true);
        return res.body;
    };

    beforeEach(async () => {
        user = await User.create({
            studentId: 'TXQUERY001',
            email: 'query@example.test',
        });
    });

    describe('pagination', () => {
        beforeEach(async () => {
            const transactions = Array.from({ length: 105 }, (_, i) =>
                fixture(user._id, i + 1, new Date(Date.UTC(2024, 0, i + 1))));
            // An unrelated user's record must not count toward pagination totals.
            const other = await User.create({
                studentId: 'TXQUERY002',
                email: 'foreign@example.test',
            });
            transactions.push(fixture(other._id, 999, new Date(Date.UTC(2025, 0, 1))));
            await Transaction.insertMany(transactions);
        });

        it('defaults to page 1 and limit 10 with no query parameters', async () => {
            const result = await list();
            expect(result.pagination).toEqual({ total: 105, page: 1, pages: 11, limit: 10 });
            expect(result.transactions.map(tx => tx.amount)).toEqual([105, 104, 103, 102, 101, 100, 99, 98, 97, 96]);
        });

        it('returns the correct non-overlapping second page', async () => {
            const result = await list({ page: '2', limit: '10' });
            expect(result.pagination).toEqual({ total: 105, page: 2, pages: 11, limit: 10 });
            expect(result.transactions.map(tx => tx.amount)).toEqual([95, 94, 93, 92, 91, 90, 89, 88, 87, 86]);
        });

        it('applies a custom limit and the correct third-page offset', async () => {
            const result = await list({ page: '3', limit: '20' });
            expect(result.pagination).toEqual({ total: 105, page: 3, pages: 6, limit: 20 });
            expect(result.transactions).toHaveLength(20);
            expect(result.transactions[0].amount).toBe(65);
            expect(result.transactions[19].amount).toBe(46);
        });

        it.each(['abc', '0', '-5'])('falls back to page 1 for page=%s', async page => {
            const result = await list({ page, limit: '10' });
            expect(result.pagination.page).toBe(1);
            expect(result.transactions[0].amount).toBe(105);
            expect(result.transactions).toHaveLength(10);
        });

        it.each(['xyz', '0'])('uses the default limit for limit=%s', async limit => {
            const result = await list({ page: '1', limit });
            expect(result.pagination.limit).toBe(10);
            expect(result.transactions).toHaveLength(10);
        });

        it('clamps a negative limit to one', async () => {
            const result = await list({ limit: '-2' });
            expect(result.pagination).toEqual({ total: 105, page: 1, pages: 105, limit: 1 });
            expect(result.transactions.map(tx => tx.amount)).toEqual([105]);
        });

        it('caps the page size at 100 and rounds total pages up', async () => {
            const result = await list({ limit: '1000' });
            expect(result.pagination).toEqual({ total: 105, page: 1, pages: 2, limit: 100 });
            expect(result.transactions).toHaveLength(100);
            expect(result.transactions[99].amount).toBe(6);
        });

        it('returns the partial last page and an empty page beyond it', async () => {
            const result = await list({ page: '2', limit: '100' });
            expect(result.pagination).toEqual({ total: 105, page: 2, pages: 2, limit: 100 });
            expect(result.transactions.map(tx => tx.amount)).toEqual([5, 4, 3, 2, 1]);
            const beyond = await list({ page: '3', limit: '100' });
            expect(beyond.pagination).toEqual({ total: 105, page: 3, pages: 2, limit: 100 });
            expect(beyond.transactions).toEqual([]);
        });

        it('returns an empty collection and zero totals when filters match nothing', async () => {
            const result = await list({ type: 'income' });
            expect(result.pagination).toEqual({ total: 0, page: 1, pages: 0, limit: 10 });
            expect(result.transactions).toEqual([]);
        });
    });

    describe('sorting', () => {
        beforeEach(async () => {
            // Deliberately keep chronological and amount order different.
            const amounts = [10, 50, 20, 40, 30];
            await Transaction.insertMany(amounts.map((amount, i) =>
                fixture(user._id, amount, new Date(Date.UTC(2024, 0, i + 1)))));
        });

        it.each([
            [undefined, [30, 40, 20, 50, 10]],
            ['newest', [30, 40, 20, 50, 10]],
            ['oldest', [10, 50, 20, 40, 30]],
            ['amount-high', [50, 40, 30, 20, 10]],
            ['amount-low', [10, 20, 30, 40, 50]],
            ['random', [30, 40, 20, 50, 10]],
        ])('returns the database rows in the correct order for sort=%s', async (sort, expected) => {
            const result = await list(sort === undefined ? {} : { sort });
            expect(result.transactions.map(tx => tx.amount)).toEqual(expected);
            expect(result.pagination.total).toBe(5);
        });

        it('applies sorting before skipping and limiting rows', async () => {
            const result = await list({ sort: 'amount-high', page: '2', limit: '2' });
            expect(result.transactions.map(tx => tx.amount)).toEqual([30, 20]);
            expect(result.pagination).toEqual({ total: 5, page: 2, pages: 3, limit: 2 });
        });
    });
});
