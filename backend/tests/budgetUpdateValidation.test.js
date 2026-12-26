// Budget routes deliberately bypass currency conversion. Mock only the external
// exchange-rate service to avoid network activity and its refresh timer.
jest.mock('../utils/currencyConverter', () => ({
    BASE_CURRENCY: 'USD',
    getRate: jest.fn().mockResolvedValue(1)
}));

const express = require('express');
const request = require('supertest');
const User = require('../models/User');
const Budget = require('../models/Budget');
const budgetRoutes = require('../routes/budgetRoutes');
const { updateBudget } = require('../controllers/budgetController');
const { signAccessToken } = require('../utils/tokens');

const app = express();
app.use(express.json());
app.use('/api/v1/budget', budgetRoutes);

describe('PUT /api/v1/budget/:id category validation', () => {
    let user;
    let budget;
    let token;

    beforeEach(async () => {
        user = await User.create({
            studentId: 'BUDGET-TEST',
            email: 'budget-validation@example.test'
        });
        token = signAccessToken(user);
        budget = await Budget.create({
            userId: user._id,
            month: '2026-01',
            totalBudget: 100,
            categories: [{ name: 'Original', amount: 100, percentage: 100 }]
        });
    });

    const update = (body) => request(app)
        .put('/api/v1/budget/' + budget.id)
        .set('Authorization', 'Bearer ' + token)
        .send(body);

    const expectUnchanged = async () => {
        const stored = await Budget.findById(budget._id);
        expect(stored.totalBudget).toBe(100);
        expect(stored.categories.map(({ name, amount, percentage }) => ({
            name, amount, percentage
        }))).toEqual([{ name: 'Original', amount: 100, percentage: 100 }]);
    };

    it.each([
        ['missing percentage', { name: 'Food', amount: 100 }],
        ['missing amount', { name: 'Food', percentage: 100 }],
        ['string percentage', { name: 'Food', amount: 100, percentage: '100' }],
        ['string amount', { name: 'Food', amount: '100', percentage: 100 }],
        ['nonnumeric percentage', { name: 'Food', amount: 100, percentage: 'invalid' }],
        ['nonnumeric amount', { name: 'Food', amount: 'invalid', percentage: 100 }],
        ['null percentage', { name: 'Food', amount: 100, percentage: null }],
        ['null amount', { name: 'Food', amount: null, percentage: 100 }],
        ['negative percentage', { name: 'Food', amount: 100, percentage: -1 }],
        ['negative amount', { name: 'Food', amount: -100, percentage: 100 }],
        ['percentage above 100', { name: 'Food', amount: 100, percentage: 101 }],
        ['null category entry', null],
    ])('rejects %s without persisting invalid values', async (_, category) => {
        const res = await update({ categories: [category] }).expect(400);
        expect(res.body.success).toBe(false);
        await expectUnchanged();
    });

    it.each([
        ['missing category list value', null],
        ['non-array categories', { name: 'Food', amount: 100, percentage: 100 }],
        ['empty categories', []],
        ['percentages totaling less than 100', [{ name: 'Food', amount: 100, percentage: 90 }]],
        ['amounts not totaling budget', [{ name: 'Food', amount: 99, percentage: 100 }]],
    ])('rejects %s', async (_, categories) => {
        const res = await update({ categories }).expect(400);
        expect(res.body.success).toBe(false);
        await expectUnchanged();
    });

    // NaN/Infinity cannot be represented by JSON. Exercise the real controller
    // directly to cover these JavaScript number values without serialization.
    it.each([
        ['percentage', NaN], ['amount', NaN],
        ['percentage', Infinity], ['amount', Infinity],
        ['percentage', -Infinity], ['amount', -Infinity]
    ])('rejects %s = %s in the controller', async (key, value) => {
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
        await updateBudget({
            params: { id: budget.id },
            userId: user.id,
            body: { categories: [{ name: 'Food', amount: 100, percentage: 100, [key]: value }] }
        }, res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
        await expectUnchanged();
    });

    it('persists valid numeric categories totaling 100%', async () => {
        const categories = [
            { name: 'Food', amount: 120, percentage: 60 },
            { name: 'Transport', amount: 80, percentage: 40 }
        ];
        const res = await update({ totalBudget: 200, categories }).expect(200);
        expect(res.body.success).toBe(true);
        const stored = await Budget.findById(budget._id);
        expect(stored.totalBudget).toBe(200);
        expect(stored.categories.map(({ name, amount, percentage }) => ({
            name, amount, percentage
        }))).toEqual(categories);
    });

    it('allows a partial update without categories', async () => {
        const res = await update({ isActive: false }).expect(200);
        expect(res.body.success).toBe(true);
        const stored = await Budget.findById(budget._id);
        expect(stored.isActive).toBe(false);
        await expectUnchanged();
    });
});
