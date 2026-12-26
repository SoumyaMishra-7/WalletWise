jest.mock('../utils/currencyConverter', () => ({
    BASE_CURRENCY: 'USD',
    getRate: jest.fn().mockImplementation(async currency => currency === 'INR' ? 80 : 1)
}));
jest.mock('../utils/mailer', () => ({ sendEmail: jest.fn() }));

const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const User = require('../models/User');
const SavingsGoal = require('../models/SavingGoal');
const SavingsTransfer = require('../models/SavingsTransfer');
const Transaction = require('../models/Transactions');
const SavingsGoalService = require('../services/SavingsGoalService');
const savingsRoutes = require('../routes/savingGoalRoutes');
const transactionRoutes = require('../routes/transactionRoutes');
const authRoutes = require('../routes/authRoutes');
const errorMiddleware = require('../middleware/errorMiddleware');
const { signAccessToken } = require('../utils/tokens');

const app = express();
app.use(express.json());
app.use('/api/v1/savings-goals', savingsRoutes);
app.use('/api/v1/transactions', transactionRoutes);
app.use('/api/v1/auth', authRoutes);
app.use(errorMiddleware);

const endpoint = '/api/v1/savings-goals';
const authenticate = (req, user) => req.set('Authorization', 'Bearer ' + signAccessToken(user));
const contribute = (goal, user, amount) => authenticate(request(app).post(endpoint + '/' + goal.id + '/add'), user).send({ amount });
const history = user => authenticate(request(app).get(endpoint + '/transfers'), user);
const balance = async user => (await User.findById(user._id)).walletBalance;

describe('Atomic savings transfers', () => {
    let owner, outsider;
    const makeGoal = (fields = {}) => SavingsGoal.create({
        userId: owner._id, name: 'Emergency fund [test]', targetAmount: 100,
        currentAmount: 0, targetDate: new Date(Date.now() + 86400000), ...fields
    });

    beforeEach(async () => {
        [owner, outsider] = await User.create([
            { studentId: 'SAVINGS001', email: 'owner@example.test', walletBalance: 100 },
            { studentId: 'SAVINGS002', email: 'outsider@example.test', walletBalance: 80 }
        ]);
    });

    it('debits wallet, credits goal and creates a transfer without income/expense inflation', async () => {
        const goal = await makeGoal();
        const res = await contribute(goal, owner, 30).expect(200);
        expect(res.body.goal).toMatchObject({ currentAmount: 30, progress: 30 });
        expect(res.body.transfer).toMatchObject({ type: 'transfer', amount: 30, goalId: goal.id });
        expect(await balance(owner)).toBe(70);
        expect((await SavingsGoal.findById(goal._id)).currentAmount).toBe(30);
        expect(await SavingsTransfer.countDocuments({ userId: owner._id })).toBe(1);
        expect(await Transaction.countDocuments()).toBe(0);
        expect(await balance(owner) + (await SavingsGoal.findById(goal.id)).currentAmount).toBe(100);
    });

    it('checks the actual capped contribution rather than the requested amount; full goals are a no-op', async () => {
        const goal = await makeGoal({ currentAmount: 95 });
        await User.updateOne({ _id: owner._id }, { walletBalance: 5 });
        const capped = await contribute(goal, owner, 90).expect(200);
        expect(capped.body.goal.progress).toBe(100);
        expect(capped.body.transfer.amount).toBe(5);
        expect(await balance(owner)).toBe(0);
        const done = await contribute(goal, owner, 50).expect(200);
        expect(done.body.transfer).toBeNull();
        expect(await SavingsTransfer.countDocuments()).toBe(1);
        expect(await balance(owner)).toBe(0);
    });

    it('keeps an overdue goal deadline and recomputes progress without its creation-time validator', async () => {
        const goal = await makeGoal();
        const pastDate = new Date(Date.now() - 86400000);
        await SavingsGoal.updateOne({ _id: goal._id }, { targetDate: pastDate });
        await authenticate(request(app).patch(endpoint + '/' + goal.id + '/add'), owner)
            .send({ amount: 25 }).expect(200);
        const updated = await SavingsGoal.findById(goal.id);
        expect(updated.targetDate.getTime()).toBe(pastDate.getTime());
        expect(updated.progress).toBe(25);
        expect(await balance(owner)).toBe(75);
    });

    it('blocks invalid, unauthorized, nonexistent, inactive and unaffordable contributions without writes', async () => {
        const goal = await makeGoal({ targetAmount: 500 });
        const inactive = await makeGoal({ isActive: false });
        for (const amount of [0, -1, ' ', 'NaN', 'Infinity', true]) {
            await contribute(goal, owner, amount).expect(400);
        }
        await request(app).post(endpoint + '/' + goal.id + '/add').send({ amount: 1 }).expect(401);
        await contribute(goal, outsider, 5).expect(404);
        await contribute(inactive, owner, 5).expect(404);
        await contribute({ id: new mongoose.Types.ObjectId().toString() }, owner, 5).expect(404);
        await contribute(goal, owner, 101).expect(400);
        expect(await balance(owner)).toBe(100);
        expect(await balance(outsider)).toBe(80);
        expect((await SavingsGoal.findById(goal.id)).currentAmount).toBe(0);
        expect(await SavingsTransfer.countDocuments()).toBe(0);
    });

    it('serializes concurrent credits to the same goal and caps their combined wallet debit', async () => {
        const goal = await makeGoal({ targetAmount: 50 });
        const results = await Promise.all([contribute(goal, owner, 40), contribute(goal, owner, 40)]);
        expect(results.every(r => r.status === 200)).toBe(true);
        expect((await SavingsGoal.findById(goal.id)).currentAmount).toBe(50);
        expect(await balance(owner)).toBe(50);
        const transfers = await SavingsTransfer.find({ userId: owner._id });
        expect(transfers.map(t => t.amount).sort((a, b) => a - b)).toEqual([10, 40]);
    });

    it('prevents concurrent contributions to different goals from overdrawing the same wallet', async () => {
        const [a, b] = await Promise.all([makeGoal(), makeGoal()]);
        const results = await Promise.all([contribute(a, owner, 80), contribute(b, owner, 80)]);
        expect(results.map(r => r.status).sort()).toEqual([200, 400]);
        expect(await balance(owner)).toBe(20);
        const goals = await SavingsGoal.find({ userId: owner._id });
        expect(goals.reduce((sum, goal) => sum + goal.currentAmount, 0)).toBe(80);
        expect(await SavingsTransfer.countDocuments()).toBe(1);
    });

    it('rolls back wallet and goal when the transfer audit write fails', async () => {
        const goal = await makeGoal();
        const spy = jest.spyOn(SavingsTransfer, 'create').mockRejectedValueOnce(new Error('synthetic audit failure'));
        try {
            await contribute(goal, owner, 20).expect(500);
        } finally {
            spy.mockRestore();
        }
        expect(await balance(owner)).toBe(100);
        expect((await SavingsGoal.findById(goal.id)).currentAmount).toBe(0);
        expect(await SavingsTransfer.countDocuments()).toBe(0);
    });

    it('rolls back wallet when the goal write fails after the debit', async () => {
        const goal = await makeGoal();
        const spy = jest.spyOn(SavingsGoal, 'findOneAndUpdate').mockRejectedValueOnce(new Error('synthetic goal failure'));
        try {
            await contribute(goal, owner, 20).expect(500);
        } finally {
            spy.mockRestore();
        }
        expect(await balance(owner)).toBe(100);
        expect((await SavingsGoal.findById(goal.id)).currentAmount).toBe(0);
        expect(await SavingsTransfer.countDocuments()).toBe(0);
    });

    it('provides owner-only paginated transfer history and keeps records outside edit/delete routes', async () => {
        const goal = await makeGoal();
        const another = await makeGoal({ userId: outsider._id, name: 'Private goal' });
        await contribute(goal, owner, 10).expect(200);
        await contribute(goal, owner, 20).expect(200);
        await contribute(another, outsider, 15).expect(200);
        const res = await history(owner).query({ limit: 1, page: 1, sort: 'amount-high', search: '[test]' }).expect(200);
        expect(res.body.pagination).toMatchObject({ total: 2, pages: 2, page: 1 });
        expect(res.body.transactions).toHaveLength(1);
        expect(res.body.transactions[0]).toMatchObject({ amount: 20, type: 'transfer', goalId: goal.id });
        expect((await history(outsider).expect(200)).body.pagination.total).toBe(1);
        await request(app).get(endpoint + '/transfers').expect(401);
        const transferId = res.body.transactions[0]._id;
        await authenticate(request(app).put('/api/v1/transactions/' + transferId), owner).send({ amount: 999 }).expect(404);
        await authenticate(request(app).delete('/api/v1/transactions/' + transferId), owner).expect(404);
        expect(await SavingsTransfer.countDocuments()).toBe(3);
        expect(await balance(owner)).toBe(70);
    });

    it('uses the same verified contribution helper through the service abstraction', async () => {
        const goal = await makeGoal();
        const service = new SavingsGoalService({ savingsGoalModel: SavingsGoal });
        const result = await service.addAmount(owner.id, goal.id, 25);
        expect(result.currentAmount).toBe(25);
        expect(result.transfer.type).toBe('transfer');
        expect(await balance(owner)).toBe(75);
        expect(await SavingsTransfer.countDocuments()).toBe(1);
        // The contribution is capped to the remaining target, so set the
        // wallet below that remaining amount to test insufficient funds.
        await User.updateOne({ _id: owner._id }, { walletBalance: 20 });
        const invalid = await service.addAmount(owner.id, goal.id, 90);
        expect(invalid).toMatchObject({ status: 400 });
    });

    it('treats numeric strings and numbers equivalently under existing currency conversion', async () => {
        await User.updateOne({ _id: owner._id }, { currency: 'INR' });
        const goal = await makeGoal();
        await contribute(goal, owner, '800').expect(200);
        await contribute(goal, owner, 800).expect(200);
        expect(await balance(owner)).toBe(80);
        expect((await SavingsGoal.findById(goal.id)).currentAmount).toBe(20);
        expect((await SavingsTransfer.find({ userId: owner._id })).map(t => t.amount)).toEqual([10, 10]);
        expect((await history(owner).expect(200)).body.transactions.map(t => t.amount)).toEqual([800, 800]);
    });

    it('removes transfer records on permanent account deletion', async () => {
        const goal = await makeGoal();
        await contribute(goal, owner, 20).expect(200);
        await authenticate(request(app).delete('/api/v1/auth/account'), owner).expect(200);
        expect(await SavingsTransfer.countDocuments({ userId: owner._id })).toBe(0);
    });
});
