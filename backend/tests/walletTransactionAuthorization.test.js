// Keep this authorization suite independent of the external exchange-rate API
// and its background refresh interval. The real router, auth and DB are used.
jest.mock('../utils/currencyConverter', () => ({
    BASE_CURRENCY: 'USD',
    getRate: jest.fn().mockResolvedValue(1),
}));

const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const User = require('../models/User');
const Wallet = require('../models/Wallet');
const Transaction = require('../models/Transactions');
const transactionRoutes = require('../routes/transactionRoutes');
const errorMiddleware = require('../middleware/errorMiddleware');
const { signAccessToken } = require('../utils/tokens');

const app = express();
app.use(express.json());
app.use('/api/v1/transactions', transactionRoutes);
app.use(errorMiddleware);

const endpoint = '/api/v1/transactions';
const authenticate = (req, user) => req.set('Authorization', 'Bearer ' + signAccessToken(user));

describe('Shared wallet transaction authorization', () => {
    let owner, member, outsider, shared, otherWallet, transaction, personal;

    beforeEach(async () => {
        [owner, member, outsider] = await User.create([
            { studentId: 'WALLET001', email: 'owner@example.test' },
            { studentId: 'WALLET002', email: 'member@example.test' },
            { studentId: 'WALLET003', email: 'outsider@example.test' },
        ]);
        shared = await Wallet.create({
            name: 'Shared wallet', owner: owner._id, balance: 100,
            members: [{ user: member._id, role: 'member' }],
        });
        otherWallet = await Wallet.create({
            name: 'Other wallet', owner: outsider._id,
        });
        [transaction, personal] = await Transaction.create([
            { userId: owner._id, walletId: shared._id, type: 'expense', amount: 20, category: 'food' },
            { userId: outsider._id, type: 'expense', amount: 10, category: 'food' },
            { userId: outsider._id, walletId: otherWallet._id, type: 'income', amount: 50, category: 'salary' },
        ]);
    });

    it('denies a user who owns a different wallet without revealing transactions', async () => {
        const res = await authenticate(request(app).get(endpoint), outsider)
            .query({ walletId: shared.id }).expect(403);
        expect(res.body).toMatchObject({ success: false, message: 'Access denied to this wallet' });
        expect(res.body).not.toHaveProperty('transactions');
        expect(res.body).not.toHaveProperty('pagination');
    });

    it('allows both owner and member to view only the requested shared wallet', async () => {
        for (const user of [owner, member]) {
            const res = await authenticate(request(app).get(endpoint), user)
                .query({ walletId: shared.id }).expect(200);
            expect(res.body.transactions.map(tx => tx._id)).toEqual([transaction.id]);
            expect(res.body.pagination.total).toBe(1);
        }
    });

    it('preserves personal transaction isolation without a walletId', async () => {
        const res = await authenticate(request(app).get(endpoint), outsider).expect(200);
        expect(res.body.transactions.map(tx => tx._id)).toEqual([personal.id]);
    });

    it('returns 404 for a missing wallet', async () => {
        const res = await authenticate(request(app).get(endpoint), owner)
            .query({ walletId: new mongoose.Types.ObjectId().toString() }).expect(404);
        expect(res.body.message).toBe('Wallet not found');
    });

    it('rejects a malformed wallet ID', async () => {
        await authenticate(request(app).get(endpoint), owner)
            .query({ walletId: 'invalid' }).expect(400);
    });

    it('rejects an unauthenticated request', async () => {
        await request(app).get(endpoint).query({ walletId: shared.id }).expect(401);
    });

    it('denies creating a transaction in another wallet without changing its balance', async () => {
        const before = await Transaction.countDocuments({ walletId: shared._id });
        await authenticate(request(app).post(endpoint), outsider)
            .send({ walletId: shared.id, type: 'expense', amount: 5, category: 'food' }).expect(403);
        expect(await Transaction.countDocuments({ walletId: shared._id })).toBe(before);
        expect((await Wallet.findById(shared._id)).balance).toBe(100);
    });

    it('allows an existing wallet member to update their own transaction', async () => {
        const res = await authenticate(request(app).put(endpoint + '/' + transaction.id), owner)
            .send({ description: 'Updated description' }).expect(200);
        expect(res.body.transaction.description).toBe('Updated description');
        expect(res.body.transaction.walletId).toBe(shared.id);
    });

    it('rejects an update after the transaction owner has lost wallet membership', async () => {
        const memberTransaction = await Transaction.create({
            userId: member._id, walletId: shared._id, type: 'expense', amount: 12, category: 'food',
        });
        await Wallet.updateOne({ _id: shared._id }, { $pull: { members: { user: member._id } } });
        await authenticate(request(app).put(endpoint + '/' + memberTransaction.id), member)
            .send({ amount: 42 }).expect(403);
        expect((await Transaction.findById(memberTransaction._id)).amount).toBe(12);
        expect((await Wallet.findById(shared._id)).balance).toBe(100);
    });

    it('denies moving a personal transaction into another wallet', async () => {
        await authenticate(request(app).put(endpoint + '/' + personal.id), outsider)
            .send({ walletId: shared.id }).expect(403);
        expect((await Transaction.findById(personal._id)).walletId).toBeNull();
    });
});
