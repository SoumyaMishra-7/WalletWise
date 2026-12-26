import { getWorkspaceMetrics, normalizeWorkspace } from './workspaceMetrics';

test('defaults unknown or missing preferences to student', () => {
  expect(normalizeWorkspace(null)).toBe('student');
  expect(normalizeWorkspace('unknown')).toBe('student');
  expect(normalizeWorkspace('corporate')).toBe('corporate');
});

test('calculates both workspaces from the same monthly ledger', () => {
  const metrics = getWorkspaceMetrics({ incomeThisMonth: 2000, spentThisMonth: 500, monthlyBudget: 1000 }, new Date(2026, 10, 28));
  expect(metrics.cashFlow).toBe(1500);
  expect(metrics.savingsRate).toBe(75);
  expect(metrics.daysRemaining).toBe(3);
  expect(metrics.dailyAllowance).toBeCloseTo(500 / 3);
});

test('handles missing income, unset budget and overspending safely', () => {
  const empty = getWorkspaceMetrics({}, new Date(2026, 10, 30));
  expect(empty.savingsRate).toBeNull();
  expect(empty.dailyAllowance).toBeNull();
  const over = getWorkspaceMetrics({ incomeThisMonth: 100, spentThisMonth: 200, monthlyBudget: 150 }, new Date(2026, 10, 30));
  expect(over.savingsRate).toBe(-100);
  expect(over.dailyAllowance).toBe(0);
});
