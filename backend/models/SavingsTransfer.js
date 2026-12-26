const mongoose = require('mongoose');

// A transfer is neither new income nor an expense. Its own read-only ledger
// avoids counting internal asset movements in income/spending analytics.
const schema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    goalId: { type: mongoose.Schema.Types.ObjectId, ref: 'SavingsGoal', required: true },
    type: { type: String, enum: ['transfer'], default: 'transfer', required: true },
    amount: { type: Number, required: true, min: 0 },
    category: { type: String, default: 'Savings transfer' },
    description: { type: String, required: true },
    date: { type: Date, default: Date.now, required: true }
}, { timestamps: true });
schema.index({ userId: 1, date: -1 });
module.exports = mongoose.model('SavingsTransfer', schema);
