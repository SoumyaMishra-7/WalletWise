// Goal contributions update only financial fields. An unchanged, past deadline
// must not prevent a user from continuing to save towards an existing goal.
const parseContribution = (value) => {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && !value.trim()) return null;
    const amount = Number(value);
    return Number.isFinite(amount) && amount > 0 ? amount : null;
};

const contributeToGoal = (model, userId, goalId, amount) => {
    // A single atomic update prevents lost contributions under concurrent requests.
    // Pipeline updates do not execute the document save hook, so compute progress
    // and updatedAt explicitly from the new currentAmount.
    return model.findOneAndUpdate(
        { _id: goalId, userId, isActive: true },
        [
            {
                $set: {
                    currentAmount: {
                        $min: [
                            '$targetAmount',
                            { $add: [{ $ifNull: ['$currentAmount', 0] }, amount] }
                        ]
                    }
                }
            },
            {
                $set: {
                    progress: {
                        $cond: [
                            { $gt: ['$targetAmount', 0] },
                            { $min: [100, { $multiply: [{ $divide: ['$currentAmount', '$targetAmount'] }, 100] }] },
                            0
                        ]
                    },
                    updatedAt: '$$NOW'
                }
            }
        ],
        { new: true }
    );
};

module.exports = { parseContribution, contributeToGoal };
