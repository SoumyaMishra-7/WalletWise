export const normalizeWorkspace = (value) => value === 'corporate' ? 'corporate' : 'student';

const amount = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const getWorkspaceMetrics = (stats, today = new Date()) => {
  const income = amount(stats.incomeThisMonth);
  const expense = amount(stats.spentThisMonth);
  const budget = amount(stats.monthlyBudget);
  const remaining = Math.max(0, budget - expense);
  const days = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const daysRemaining = Math.max(1, days - today.getDate() + 1);
  const cashFlow = income - expense;
  return {
    cashFlow,
    savingsRate: income > 0 ? cashFlow / income * 100 : null,
    dailyAllowance: budget > 0 ? remaining / daysRemaining : null,
    daysRemaining,
    projectedSpend: expense / Math.max(1, today.getDate()) * days,
    budgetRemaining: budget > 0 ? remaining : null,
  };
};
