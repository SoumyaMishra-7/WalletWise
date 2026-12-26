const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const savingGoalController = require('../controllers/savingGoalController');
const { parseContribution } = require('../utils/savingsGoalContribution');

// The currency middleware converts numeric values only; normalize valid numeric
// strings before it runs so both accepted request formats move the same amount.
const normalizeContribution = (req, res, next) => {
  const amount = parseContribution(req.body?.amount);
  if (amount !== null) req.body.amount = amount;
  next();
};

// Create Savings Goal
router.post('/', protect, savingGoalController.createGoal);

// Get all savings goals
router.get('/', protect, savingGoalController.getAllGoals);

// Get immutable transfer history (owned by the authenticated user).
router.get('/transfers', protect, savingGoalController.getTransfers);

// Add amount to savings goal
router.post('/:id/add', normalizeContribution, protect, savingGoalController.addAmount);
router.patch('/:id/add', normalizeContribution, protect, savingGoalController.addAmount);

module.exports = router;
