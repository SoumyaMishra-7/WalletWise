import React from 'react';
import { ArrowUpRight, CalendarDays, Target, Wallet, ChartNoAxesCombined, ReceiptText, TrendingUp } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

export default function WorkspaceFocus({ metrics, formatCurrency, onBudget, navigate, isDemo }) {
  const { isCorporate } = useWorkspace();
  const items = isCorporate ? [
    {
      icon: Wallet,
      title: 'Monthly net cash flow',
      value: formatCurrency(metrics.cashFlow),
      detail: 'Recorded income minus expenses this month',
      action: 'Review transactions',
      onClick: () => navigate('/transactions'),
    },
    {
      icon: ChartNoAxesCombined,
      title: 'Savings rate',
      value: metrics.savingsRate === null ? 'Not available' : metrics.savingsRate.toFixed(1) + '%',
      detail: 'Net cash flow as a share of recorded income',
      action: 'View reports',
      onClick: () => navigate('/reports'),
    },
    {
      icon: ReceiptText,
      title: 'Bills & subscriptions',
      value: 'Review renewals',
      detail: 'Manage recurring commitments and upcoming payments',
      action: 'Open subscriptions',
      onClick: () => navigate('/subscriptions'),
    },
  ] : [
    {
      icon: CalendarDays,
      title: 'Daily spending allowance',
      value: metrics.dailyAllowance === null ? 'Set a budget' : formatCurrency(metrics.dailyAllowance) + '/day',
      detail: metrics.daysRemaining + ' days remaining, including today',
      action: 'Plan my budget',
      onClick: onBudget,
    },
    {
      icon: Target,
      title: 'Campus savings goals',
      value: 'Make progress',
      detail: 'Save for courses, trips, gadgets and other goals',
      action: 'Open goals',
      onClick: () => navigate('/goals'),
    },
    {
      icon: TrendingUp,
      title: 'Spending habits',
      value: 'Build awareness',
      detail: 'Understand emotional spending and purchase decisions',
      action: 'Explore mood insights',
      onClick: () => navigate('/mood-insight'),
    },
  ];

  return (
    <section className="workspace-focus" aria-labelledby="workspace-focus-heading">
      <div className="workspace-focus-heading">
        <div>
          <span className="workspace-kicker">{isCorporate ? 'MONTHLY FINANCIAL REVIEW' : 'CAMPUS MONEY PLAN'}</span>
          <h2 id="workspace-focus-heading">{isCorporate ? 'Your financial overview' : 'Make your money go further'}</h2>
        </div>
        <span className="workspace-source">{isDemo ? 'Demo data' : 'Based on your recorded finances'}</span>
      </div>
      <div className="workspace-focus-grid">
        {items.map(({ icon: Icon, title, value, detail, action, onClick }) => (
          <article className="workspace-focus-card" key={title}>
            <Icon size={21} className="workspace-focus-icon" aria-hidden="true" />
            <h3>{title}</h3>
            <strong>{value}</strong>
            <p>{detail}</p>
            <button type="button" onClick={onClick}>{action}<ArrowUpRight size={15} aria-hidden="true" /></button>
          </article>
        ))}
      </div>
    </section>
  );
}
