// Avoid contacting a live exchange-rate service or leaving a timer running.
jest.mock('../utils/currencyConverter', () => ({
    BASE_CURRENCY: 'USD',
    getRate: jest.fn().mockResolvedValue(1)
}));

jest.mock('../utils/mailer', () => ({ sendEmail: jest.fn() }));

process.env.STRICT_WALLET_BALANCE = 'true';
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const User = require('../models/User');
const Wallet = require('../models/Wallet');
const Transaction = require('../models/Transactions');
const DeletedTransaction = require('../models/DeletedTransaction');
const Activity = require('../models/TransactionActivity');
const routes = require('../routes/transactionRoutes');
const walletRoutes = require('../routes/walletRoutes');
const authRoutes = require('../routes/authRoutes');
const errorMiddleware = require('../middleware/errorMiddleware');
const { signAccessToken } = require('../utils/tokens');

const app = express();
app.use(express.json());
app.use('/api/v1/transactions', routes);
app.use('/api/v1/wallets', walletRoutes);
app.use('/api/v1/auth', authRoutes);
app.use(errorMiddleware);

const endpoint = '/api/v1/transactions';
const authenticated = (req, user) => req.set('Authorization', 'Bearer ' + signAccessToken(user));
const destroy = (id, user) => authenticated(request(app).delete(endpoint + '/' + id), user);
const restore = (id, user) => authenticated(request(app).post(endpoint + '/' + id + '/undo'), user);

describe('Atomic transaction deletion and undo', () => {
    let owner, outsider, wallet;
    const makeExpense = (fields = {}) => Transaction.create({
        userId: owner._id, amount: 40, type: 'expense', category: 'food', ...fields
    });
    const personalBalance = async user => (await User.findById(user._id)).walletBalance;
    const sharedBalance = async () => (await Wallet.findById(wallet._id)).balance;

    beforeEach(async () => {
        [owner, outsider] = await User.create([
            { studentId: 'UNDO001', email: 'owner@example.test', walletBalance: 100 },
            { studentId: 'UNDO002', email: 'other@example.test', walletBalance: 80 }
        ]);
        wallet = await Wallet.create({ owner: owner._id, name: 'Shared', balance: 500 });
    });

    it('rejects invalid, nonexistent, active, and unauthenticated IDs without balance changes', async () => {
        const active = await makeExpense();
        await restore('invalid', owner).expect(400);
        await restore(new mongoose.Types.ObjectId(), owner).send({ deletedTransaction: { type: 'income', amount: 1 } }).expect(404);
        await restore(active.id, owner).expect(404);
        await request(app).post(endpoint + '/' + active.id + '/undo').expect(401);
        expect(await personalBalance(owner)).toBe(100);
        expect(await Transaction.countDocuments()).toBe(1);
    });

    it('restores a personal expense from the trusted snapshot, ignoring the submitted body', async () => {
        const original = await makeExpense({ description: 'Original' });
        const before = await Transaction.findById(original.id).lean();
        const deleted = await destroy(original.id, owner).expect(200);
        expect(deleted.body.deletedTransaction).toEqual(JSON.parse(JSON.stringify(before)));
        expect(await Transaction.findById(original.id)).toBeNull();
        expect(await personalBalance(owner)).toBe(140);
        const restored = await restore(original.id, owner).send({
            deletedTransaction: { _id: new mongoose.Types.ObjectId(), amount: 1, type: 'income' }
        }).expect(200);
        expect(restored.body.transaction).toEqual(JSON.parse(JSON.stringify(before)));
        expect(await Transaction.findById(original.id).lean()).toEqual(before);
        expect(await personalBalance(owner)).toBe(100);
        expect(await DeletedTransaction.findById(original.id)).toBeNull();
        expect((await Activity.find({ transactionId: original.id }).sort({ timestamp: 1 })).map(a => a.action))
            .toEqual(['DELETED', 'RESTORED']);
    });

    it('restores complete shared-wallet metadata and never changes personal balance', async () => {
        const original = await makeExpense({
            walletId: wallet._id, paidBy: owner._id, description: 'Shared dinner',
            date: new Date('2025-12-15T09:30:00Z'), paymentMethod: 'card', mood: 'happy',
            isRecurring: true, recurringInterval: 'monthly', nextExecutionDate: new Date('2027-02-01T00:00:00Z'),
            isEncrypted: true, encryptedData: 'synthetic-test-ciphertext'
        });
        const before = await Transaction.findById(original.id).lean();
        await destroy(original.id, owner).expect(200);
        expect(await sharedBalance()).toBe(540);
        expect(await personalBalance(owner)).toBe(100);
        await restore(original.id, owner).expect(200);
        expect(await Transaction.findById(original.id).lean()).toEqual(before);
        expect(await sharedBalance()).toBe(500);
        expect(await personalBalance(owner)).toBe(100);
    });

    it('rejects cross-user restoration and leaves the owner snapshot available', async () => {
        const original = await makeExpense();
        await destroy(original.id, owner).expect(200);
        await restore(original.id, outsider).expect(404);
        expect(await personalBalance(outsider)).toBe(80);
        expect(await DeletedTransaction.findById(original.id)).not.toBeNull();
        await restore(original.id, owner).expect(200);
    });

    it('requires current shared-wallet membership even for an original payer', async () => {
        wallet.members.push({ user: outsider._id, role: 'member' });
        await wallet.save();
        const original = await Transaction.create({
            userId: outsider._id, paidBy: outsider._id, walletId: wallet._id,
            amount: 20, type: 'expense', category: 'food'
        });
        await destroy(original.id, outsider).expect(200);
        await Wallet.updateOne({ _id: wallet._id }, { $pull: { members: { user: outsider._id } } });
        await restore(original.id, outsider).expect(403);
        expect(await sharedBalance()).toBe(520);
        expect(await personalBalance(outsider)).toBe(80);
        expect(await Transaction.findById(original.id)).toBeNull();
        expect(await DeletedTransaction.findById(original.id)).not.toBeNull();
    });

    it('rejects expired snapshots even before asynchronous TTL cleanup', async () => {
        const original = await makeExpense();
        await destroy(original.id, owner).expect(200);
        await DeletedTransaction.updateOne({ _id: original._id }, { expiresAt: new Date(0) });
        await restore(original.id, owner).expect(404);
        expect(await Transaction.findById(original.id)).toBeNull();
        expect(await personalBalance(owner)).toBe(140);
    });

    it('allows only one successful concurrent delete and restoration, including subsequent replay', async () => {
        const original = await makeExpense();
        const deletes = await Promise.all([destroy(original.id, owner), destroy(original.id, owner)]);
        expect(deletes.map(r => r.status).sort()).toEqual([200, 404]);
        expect(await personalBalance(owner)).toBe(140);
        const restores = await Promise.all([restore(original.id, owner), restore(original.id, owner)]);
        expect(restores.map(r => r.status).sort()).toEqual([200, 404]);
        await restore(original.id, owner).expect(404);
        expect(await personalBalance(owner)).toBe(100);
        expect(await Transaction.countDocuments({ _id: original._id })).toBe(1);
    });

    it('rolls back delete if storing its audit record fails', async () => {
        const original = await makeExpense();
        const spy = jest.spyOn(Activity, 'create').mockRejectedValueOnce(new Error('Synthetic write failure'));
        try {
            await destroy(original.id, owner).expect(500);
        } finally {
            spy.mockRestore();
        }
        expect(await personalBalance(owner)).toBe(100);
        expect(await Transaction.findById(original.id)).not.toBeNull();
        expect(await DeletedTransaction.findById(original.id)).toBeNull();
    });

    it('rolls back undo if audit insertion fails, preserving the snapshot for retry', async () => {
        const original = await makeExpense();
        await destroy(original.id, owner).expect(200);
        const spy = jest.spyOn(Activity, 'create').mockRejectedValueOnce(new Error('Synthetic write failure'));
        try {
            await restore(original.id, owner).expect(500);
        } finally {
            spy.mockRestore();
        }
        expect(await personalBalance(owner)).toBe(140);
        expect(await Transaction.findById(original.id)).toBeNull();
        expect(await DeletedTransaction.findById(original.id)).not.toBeNull();
        await restore(original.id, owner).expect(200);
        expect(await personalBalance(owner)).toBe(100);
    });

    it('rejects strict-mode undo when funds are insufficient, preserving the snapshot', async () => {
        const original = await makeExpense();
        await destroy(original.id, owner).expect(200);
        await User.updateOne({ _id: owner._id }, { $set: { walletBalance: 10 } });
        await restore(original.id, owner).expect(400);
        expect(await personalBalance(owner)).toBe(10);
        expect(await Transaction.findById(original.id)).toBeNull();
        expect(await DeletedTransaction.findById(original.id)).not.toBeNull();
    });

    it('removes retained snapshots when a shared wallet is permanently deleted', async () => {
        const original = await makeExpense({ walletId: wallet._id, paidBy: owner._id });
        await destroy(original.id, owner).expect(200);
        await authenticated(request(app).delete('/api/v1/wallets/' + wallet.id), owner).expect(200);
        expect(await DeletedTransaction.findById(original.id)).toBeNull();
        await restore(original.id, owner).expect(404);
    });

    it('removes personal and owned-wallet snapshots on permanent account deletion', async () => {
        const personal = await makeExpense();
        await destroy(personal.id, owner).expect(200);
        wallet.members.push({ user: outsider._id, role: 'member' });
        await wallet.save();
        const shared = await Transaction.create({
            userId: outsider._id, walletId: wallet._id, paidBy: outsider._id,
            amount: 20, type: 'expense', category: 'food'
        });
        await destroy(shared.id, outsider).expect(200);
        await authenticated(request(app).delete('/api/v1/auth/account'), owner).expect(200);
        expect(await DeletedTransaction.findById(personal.id)).toBeNull();
        expect(await DeletedTransaction.findById(shared.id)).toBeNull();
        await restore(shared.id, outsider).expect(404);
    });

    it('restores income with the correct balance sign', async () => {
        const income = await Transaction.create({
            userId: owner._id, amount: 25, type: 'income', category: 'salary'
        });
        await destroy(income.id, owner).expect(200);
        expect(await personalBalance(owner)).toBe(75);
        await restore(income.id, owner).expect(200);
        expect(await personalBalance(owner)).toBe(100);
    });
});
