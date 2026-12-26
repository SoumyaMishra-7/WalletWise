const SavingsGoal = require('../models/SavingGoal');
const SavingsTransfer = require('../models/SavingsTransfer');
const { escapeRegex } = require('../utils/helpers');
const { isValidObjectId } = require('../utils/validation');
const gamification = require('../utils/gamification');
const { parseContribution, contributeToGoal } = require('../utils/savingsGoalContribution');

// Calculate predictive fields helper
const calculatePredictiveFields = (goal) => {
    const now = new Date();
    const targetDate = new Date(goal.targetDate);
    const createdAt = goal.createdAt ? new Date(goal.createdAt) : now;

    const timeRemaining = targetDate.getTime() - now.getTime();
    let daysRemaining = Math.max(0, Math.ceil(timeRemaining / (1000 * 3600 * 24)));

    const remainingAmount = Math.max(0, goal.targetAmount - goal.currentAmount);

    let requiredDailySavings = 0;
    let requiredWeeklySavings = 0;

    if (daysRemaining > 0 && remainingAmount > 0) {
        requiredDailySavings = remainingAmount / daysRemaining;
        requiredWeeklySavings = requiredDailySavings * 7;
    }

    let status = 'Lagging';
    if (goal.currentAmount >= goal.targetAmount) {
        status = 'Completed';
    } else {
        const totalDurationDays = Math.max(1, Math.ceil((targetDate.getTime() - createdAt.getTime()) / (1000 * 3600 * 24)));
        const daysElapsed = Math.max(0, Math.ceil((now.getTime() - createdAt.getTime()) / (1000 * 3600 * 24)));

        const expectedAmount = (goal.targetAmount / totalDurationDays) * daysElapsed;

        if (goal.currentAmount >= expectedAmount) {
            status = 'On track';
        }
    }

    return {
        daysRemaining,
        requiredDailySavings: Number(requiredDailySavings.toFixed(2)),
        requiredWeeklySavings: Number(requiredWeeklySavings.toFixed(2)),
        status
    };
};

// Create Savings Goal
const createGoal = async (req, res) => {
    try {
        const {
            name,
            description = '',
            targetAmount,
            currentAmount = 0,
            targetDate,
            category = 'Other',
            priority = 'Medium',
            monthlyContribution = 0
        } = req.body;

        // Basic validation
        if (!name || !targetAmount || !targetDate) {
            return res.status(400).json({
                success: false,
                message: 'Name, target amount, and target date are required'
            });
        }

        // Parse amounts
        const parsedTarget = parseFloat(targetAmount);
        const parsedCurrent = parseFloat(currentAmount) || 0;
        const parsedMonthly = parseFloat(monthlyContribution) || 0;

        if (isNaN(parsedTarget) || parsedTarget <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Valid target amount is required'
            });
        }

        // Create goal
        const savingsGoal = new SavingsGoal({
            userId: req.userId,
            name: name.trim(),
            description: description.trim(),
            targetAmount: parsedTarget,
            currentAmount: parsedCurrent,
            targetDate: new Date(targetDate),
            category,
            priority,
            monthlyContribution: parsedMonthly,
            isActive: true
        });

        await savingsGoal.save();

        // Gamification Hook: Award First Savings Goal badge if applicable
        const badgeAwarded = await gamification.awardBadge(req.userId, 'SAVINGS_GOAL_STARTED');

        res.status(201).json({
            success: true,
            message: 'Savings goal created successfully',
            gamification: badgeAwarded ? { badge: badgeAwarded.badge } : null,
            goal: {
                id: savingsGoal._id,
                name: savingsGoal.name,
                targetAmount: savingsGoal.targetAmount,
                currentAmount: savingsGoal.currentAmount,
                targetDate: savingsGoal.targetDate,
                progress: savingsGoal.progress,
                ...calculatePredictiveFields(savingsGoal)
            }
        });

    } catch (error) {
        console.error('❌ Create savings goal error:', error);
        console.error('Error stack:', error.stack);

        let errorMessage = 'Failed to create savings goal';

        if (error.name === 'ValidationError') {
            errorMessage = Object.values(error.errors).map(e => e.message).join(', ');
        } else if (error.code === 11000) {
            errorMessage = 'Duplicate goal detected';
        }

        res.status(500).json({
            success: false,
            message: errorMessage,
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
};

// Get all savings goals
const getAllGoals = async (req, res) => {
    try {
        const goals = await SavingsGoal.find({ userId: req.userId, isActive: true });

        res.json({
            success: true,
            goals: goals.map(g => ({
                id: g._id,
                name: g.name,
                targetAmount: g.targetAmount,
                currentAmount: g.currentAmount,
                targetDate: g.targetDate,
                progress: g.progress,
                ...calculatePredictiveFields(g)
            })),
            count: goals.length
        });
    } catch (error) {
        console.error('Get goals error:', error);
        res.status(500).json({ success: false, message: 'Failed to fetch goals' });
    }
};

// Add amount to a savings goal
const addAmount = async (req, res) => {
    try {
        const goalId = req.params.id;

        if (!isValidObjectId(goalId)) {
            return res.status(400).json({ success: false, message: 'Invalid goal ID format' });
        }

        const amount = parseContribution(req.body?.amount);

        if (amount === null) {
            return res.status(400).json({
                success: false,
                message: 'Valid amount is required'
            });
        }

        const { goal, transfer } = await contributeToGoal(SavingsGoal, req.userId, goalId, amount);

        res.json({
            success: true,
            message: transfer ? 'Amount added successfully' : 'Goal is already funded',
            transfer: transfer || null,
            goal: {
                id: goal._id,
                name: goal.name,
                targetAmount: goal.targetAmount,
                currentAmount: goal.currentAmount,
                targetDate: goal.targetDate,
                progress: goal.progress,
                category: goal.category,
                isActive: goal.isActive,
                ...calculatePredictiveFields(goal)
            }
        });
    } catch (error) {
        if (error.isOperational) {
            return res.status(error.statusCode).json({ success: false, message: error.message });
        }
        console.error('Add amount error:', error);
        res.status(500).json({ success: false, message: 'Failed to add amount' });
    }
};

// Read-only transfers are listed separately from normal income/expense
// transactions so ordinary editing, deletion and reports cannot double-count
// or reverse a savings transfer.
const getTransfers = async (req, res) => {
    try {
        const { page, limit, sort, search, startDate, endDate } = req.query;
        const query = { userId: req.userId };
        if (search) {
            const escaped = escapeRegex(String(search).slice(0, 200));
            const regex = new RegExp(escaped, 'i');
            query.$or = [{ description: regex }, { category: regex }];
        }
        if (startDate || endDate) {
            query.date = {};
            if (startDate) {
                const start = new Date(startDate);
                if (!Number.isFinite(start.getTime())) return res.status(400).json({ success: false, message: 'Invalid start date' });
                query.date.$gte = start;
            }
            if (endDate) {
                const end = new Date(endDate);
                if (!Number.isFinite(end.getTime())) return res.status(400).json({ success: false, message: 'Invalid end date' });
                end.setHours(23, 59, 59, 999);
                query.date.$lte = end;
            }
        }
        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
        const sorting = { oldest: { date: 1, _id: 1 }, 'amount-high': { amount: -1, _id: -1 }, 'amount-low': { amount: 1, _id: 1 } };
        const sortOptions = Object.hasOwn(sorting, sort) ? sorting[sort] : { date: -1, _id: -1 };
        const [transactions, total] = await Promise.all([
            SavingsTransfer.find(query).sort(sortOptions).skip((pageNum - 1) * limitNum).limit(limitNum).lean(),
            SavingsTransfer.countDocuments(query)
        ]);
        res.json({ success: true, transactions, pagination: { page: pageNum, total, pages: Math.ceil(total / limitNum) } });
    } catch (error) {
        console.error('Get savings transfers error:', error);
        res.status(500).json({ success: false, message: 'Failed to fetch transfers' });
    }
};

module.exports = {
    createGoal,
    getAllGoals,
    addAmount,
    getTransfers
};
