const User = require('../models/User');
const SavingsTransfer = require('../models/SavingsTransfer');
const AppError = require('./appError');

// Goal contributions update only financial fields. An unchanged, past deadline
// must not prevent a user from continuing to save towards an existing goal.
const parseContribution = (value) => {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && !value.trim()) return null;
    const amount = Number(value);
    return Number.isFinite(amount) && amount > 0 ? amount : null;
};

const contributeToGoal = async (model, userId, goalId, amount) => {
    await SavingsTransfer.init();
    try {
        // MongoDB retries transient write conflicts: both a goal receiving
        // concurrent contributions and two goals competing for one wallet
        // are recalculated using the latest committed balance on retry.
        // MongoDB driver v5 returns commit metadata, not the callback value.
        let result;
        await model.db.transaction(async (session) => {
            const ownership = { _id: goalId, userId, isActive: true };
            const goal = await model.findOne(ownership).session(session);
            if (!goal) throw new AppError('Goal not found', 404);

            const current = goal.currentAmount ?? 0;
            const target = goal.targetAmount;
            if (!Number.isFinite(current) || !Number.isFinite(target) || current < 0 || target <= 0) {
                throw new AppError('Invalid stored savings goal balance', 409);
            }

            // A fully funded or overfunded legacy goal is a no-op, not a
            // wallet deduction. Cap the debit at the actual remaining amount.
            const funded = Math.min(amount, Math.max(0, target - current));
            const nextAmount = Math.min(target, current + funded);
            if (funded <= 0 || nextAmount <= current) {
                result = { goal, transfer: null };
                return;
            }

            const wallet = await User.findOneAndUpdate(
                { _id: userId, walletBalance: { $gte: funded } },
                { $inc: { walletBalance: -funded } },
                { session, new: true }
            );
            if (!wallet) {
                const userExists = await User.exists({ _id: userId }).session(session);
                if (!userExists) throw new AppError('User not found', 404);
                throw new AppError('Insufficient wallet balance to add to this goal', 400);
            }

            const updated = await model.findOneAndUpdate(
                ownership,
                { $set: {
                    currentAmount: nextAmount,
                    progress: Math.min(100, nextAmount / target * 100),
                    updatedAt: new Date()
                } },
                { session, new: true }
            );
            if (!updated) throw new AppError('Goal not found', 404);

            // Do not log client-provided amounts or categorise an internal
            // transfer as spending. Failure to write this record rolls back
            // the wallet debit and goal credit.
            const [transfer] = await SavingsTransfer.create([{
                userId,
                goalId: goal._id,
                type: 'transfer',
                amount: funded,
                description: 'Transfer to ' + goal.name,
                date: new Date()
            }], { session });
            result = { goal: updated, transfer };
        });
        return result;
    } catch (error) {
        if (error.code === 20 && error.message.includes('Transaction numbers are only allowed')) {
            throw new AppError('Savings transfers require a MongoDB replica set', 503);
        }
        throw error;
    }
};

module.exports = { parseContribution, contributeToGoal };
