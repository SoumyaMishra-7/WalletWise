const mongoose = require('mongoose');

// Deleted documents remain outside the live transaction collection so that
// existing analytics, exports, recurring jobs and queries cannot see them.
const deletedTransactionSchema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  walletId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  transaction: { type: mongoose.Schema.Types.Mixed, required: true },
  expiresAt: { type: Date, required: true, expires: 0 }
}, { versionKey: false });

module.exports = mongoose.model('DeletedTransaction', deletedTransactionSchema);
