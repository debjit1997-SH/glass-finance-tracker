import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Calculator,
  CalendarDays,
  CreditCard,
  Plus,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { QuickEntry } from '../components/QuickEntry';
import { DueSoonBanner } from '../components/layout/DueSoonBanner';
import type { NavTab } from '../components/layout/GlassSidebar';
import { GaugeChart } from '../components/ui/GaugeChart';
import { GlassCard } from '../components/ui/GlassCard';
import {
  ChartSkeleton,
  StatCardSkeleton,
} from '../components/ui/GlassSkeleton';
import { StatCard } from '../components/ui/StatCard';
import { useFinance } from '../context/FinanceContext';
import { getMonthlyEmiInstances } from '../services/calculations';

interface DashboardPageProps {
  onNavigate: (tab: NavTab) => void;
  onOpenExpense: () => void;
  onOpenIncome: () => void;
  onOpenTransfer: () => void;
}

const cashFlowSeries = [
  { dataKey: 'income', label: 'Income', color: '#1ED760' },
  { dataKey: 'expense', label: 'Expenses', color: '#aa96d8' },
  { dataKey: 'emi', label: 'EMI', color: '#708c9c' },
] as const;
const chartPeriods = [3, 6] as const;
const categoryColors = ['#1ED760', '#86a7ff', '#be9cea', '#f1ad78', '#63778a'];
const compactAmount = new Intl.NumberFormat('en-IN', {
  notation: 'compact',
  maximumFractionDigits: 1,
});
const tooltipStyle = {
  backgroundColor: 'var(--surface-solid)',
  border: '1px solid var(--line)',
  borderRadius: '12px',
  color: 'var(--ink)',
  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)',
  fontSize: '12px',
};

export const DashboardPage: React.FC<DashboardPageProps> = ({
  onNavigate,
  onOpenExpense,
  onOpenIncome,
  onOpenTransfer,
}) => {
  const {
    isPageLoading,
    accounts,
    dashboardMetrics,
    emergencyHealth,
    savingsGoalProgress,
    settings,
    updateSettings,
    selectedMonth,
    incomes,
    expenses,
    emis,
    emiPayments,
  } = useFinance();

  const [chartPeriod, setChartPeriod] =
    useState<(typeof chartPeriods)[number]>(6);
  const [isEditingTarget, setIsEditingTarget] = useState(false);
  const [targetInput, setTargetInput] = useState('');
  const [isSavingTarget, setIsSavingTarget] = useState(false);
  const [targetError, setTargetError] = useState('');

  const handleSaveTarget = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSavingTarget(true);
    setTargetError('');
    try {
      await updateSettings({ savingsRateTarget: Number(targetInput) });
      setIsEditingTarget(false);
    } catch (error) {
      setTargetError(
        error instanceof Error ? error.message : 'Could not save the target.',
      );
    } finally {
      setIsSavingTarget(false);
    }
  };

  const trendData = useMemo(() => {
    const [year, month] = selectedMonth.split('-').map(Number);

    return Array.from({ length: 6 }, (_, index) => {
      const date = new Date(year, month - 6 + index, 1);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      const income = incomes
        .filter((entry) => entry.date.startsWith(key))
        .reduce(
          (sum, entry) =>
            sum +
            (entry.status === 'Received'
              ? (entry.actualAmount ?? entry.expectedAmount)
              : entry.expectedAmount),
          0,
        );
      const expense = expenses
        .filter((entry) => entry.date.startsWith(key))
        .reduce(
          (sum, entry) =>
            sum +
            (entry.status === 'Paid'
              ? (entry.actualAmount ?? entry.expectedAmount)
              : entry.expectedAmount),
          0,
        );
      const emi = getMonthlyEmiInstances(emis, emiPayments, key).reduce(
        (sum, installment) => sum + installment.amount,
        0,
      );

      return {
        label: date.toLocaleDateString('en-IN', { month: 'short' }),
        income,
        expense,
        emi,
        savingsRate:
          income > 0
            ? Math.round(((income - expense - emi) / income) * 100)
            : 0,
      };
    });
  }, [selectedMonth, incomes, expenses, emis, emiPayments]);

  const spendingCategories = useMemo(() => {
    const byCategory = new Map<string, number>();
    for (const expense of expenses) {
      if (!expense.date.startsWith(selectedMonth)) continue;
      const category = expense.category.trim() || 'Uncategorized';
      const amount =
        expense.status === 'Paid'
          ? (expense.actualAmount ?? expense.expectedAmount)
          : expense.expectedAmount;
      byCategory.set(category, (byCategory.get(category) ?? 0) + amount);
    }
    const entries = Array.from(byCategory, ([label, amount]) => ({
      label,
      amount,
    }))
      .filter(({ amount }) => amount > 0)
      .sort((a, b) => b.amount - a.amount);
    const visible = entries.slice(
      0,
      entries.length > categoryColors.length
        ? categoryColors.length - 1
        : categoryColors.length,
    );
    if (entries.length > visible.length) {
      visible.push({
        label: 'Other categories',
        amount: entries.slice(4).reduce((sum, { amount }) => sum + amount, 0),
      });
    }
    return visible;
  }, [expenses, selectedMonth]);

  const {
    openingBalance,
    totalIncome,
    receivedIncome,
    totalExpense,
    totalEmi,
    netBalanceInHand,
    totalCardOutstanding,
    savingsRate,
  } = dashboardMetrics;

  const formatAmount = (amount: number) =>
    `${settings.currency}${amount.toLocaleString('en-IN')}`;
  const isTargetAchieved = savingsRate >= settings.savingsRateTarget;
  const savingsProgress = Math.min(100, Math.max(0, savingsRate));
  const chartData = trendData.slice(-chartPeriod);
  const hasCashFlow = chartData.some(
    ({ income, expense, emi }) => income || expense || emi,
  );
  const categorizedSpending = spendingCategories.reduce(
    (sum, { amount }) => sum + amount,
    0,
  );
  const categorySegments: string[] = [];
  let segmentStart = 0;
  for (const [index, { amount }] of spendingCategories.entries()) {
    const segmentEnd =
      index === spendingCategories.length - 1
        ? 100
        : segmentStart + (amount / categorizedSpending) * 100;
    categorySegments.push(
      `${categoryColors[index]} ${segmentStart}% ${segmentEnd}%`,
    );
    segmentStart = segmentEnd;
  }

  const quickActions = [
    { label: 'Record expense', icon: ArrowUpRight, open: onOpenExpense },
    { label: 'Record income', icon: ArrowDownLeft, open: onOpenIncome },
    {
      label: 'Transfer between accounts',
      icon: ArrowLeftRight,
      open: onOpenTransfer,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[clamp(2rem,4vw,2.65rem)] font-semibold leading-tight tracking-[-0.055em] text-white">
          Overview
        </h1>
        <button
          type="button"
          onClick={onOpenExpense}
          className="glass-btn-primary inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold sm:px-5"
        >
          <Plus aria-hidden="true" className="size-4" />
          Add expense
        </button>
      </div>

      {isPageLoading('dashboard') &&
      accounts.length === 0 &&
      expenses.length === 0 ? (
        <div className="space-y-5" aria-busy="true">
          <div className="grid gap-3 sm:grid-cols-3">
            {Array.from({ length: 3 }, (_, index) => (
              <StatCardSkeleton key={index} />
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
            <ChartSkeleton height="h-72" />
            <ChartSkeleton height="h-72" />
          </div>
        </div>
      ) : (
        <>
          <section
            aria-label="Balance summary"
            className="grid grid-cols-2 gap-3 sm:grid-cols-3"
          >
            <GlassCard className="relative isolate col-span-2 min-w-0 overflow-hidden p-5 sm:col-span-1 sm:p-6">
              <div
                aria-hidden="true"
                className="dashboard-balance-art pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(30,215,96,.22),transparent_75%)]"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-10 -top-24 -z-10 size-64 rounded-full border border-[#1ED760]/15 shadow-[0_0_0_20px_rgba(30,215,96,.045),0_0_0_42px_rgba(30,215,96,.04),0_0_0_65px_rgba(30,215,96,.025)]"
              />
              <div className="mb-4 flex items-center gap-2.5 text-sm font-medium text-[color:var(--ink)]">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-[#1ED760]/20 bg-[#1ED760]/10 text-[color:var(--accent)]">
                  <Wallet aria-hidden="true" className="size-[17px]" />
                </span>
                Balance in hand
              </div>
              <p className="text-[clamp(1.55rem,3.2vw,2.8rem)] font-semibold leading-none tracking-[-0.06em] text-white tabular-nums [overflow-wrap:anywhere]">
                {formatAmount(netBalanceInHand)}
              </p>
              <p className="mt-2.5 text-xs text-slate-400">
                Bank, cash and wallet balances
              </p>
            </GlassCard>
            <StatCard
              title="Total income"
              value={totalIncome}
              prefix={settings.currency}
              subtext={`${formatAmount(receivedIncome)} received`}
              icon={
                <ArrowDownLeft aria-hidden="true" className="size-[17px]" />
              }
              accentColor="emerald"
            />
            <StatCard
              title="Total expenses"
              value={totalExpense}
              prefix={settings.currency}
              subtext="Excludes loan payments"
              icon={<ArrowUpRight aria-hidden="true" className="size-[17px]" />}
              accentColor="rose"
            />
          </section>

          <GlassCard className="overflow-hidden">
            <dl className="grid divide-y divide-white/10 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              {[
                {
                  label: 'Opening balance',
                  amount: openingBalance,
                  icon: Wallet,
                },
                { label: 'Monthly EMI', amount: totalEmi, icon: Calculator },
                {
                  label: 'Credit card debt',
                  amount: totalCardOutstanding,
                  icon: CreditCard,
                },
              ].map(({ label, amount, icon: Icon }) => (
                <div
                  key={label}
                  className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3.5 sm:items-start xl:items-center"
                >
                  <dt className="flex items-center gap-2 text-xs font-medium text-slate-400">
                    <Icon aria-hidden="true" className="size-4 shrink-0" />
                    {label}
                  </dt>
                  <dd className="text-sm font-semibold text-white tabular-nums [overflow-wrap:anywhere]">
                    {formatAmount(amount)}
                  </dd>
                </div>
              ))}
            </dl>
          </GlassCard>

          <div className="grid items-stretch gap-4 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
            <GlassCard className="flex min-w-0 flex-col p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <h2 className="text-lg font-semibold tracking-tight text-white">
                  Cash flow
                </h2>
                <div
                  role="group"
                  aria-label="Cash flow period"
                  className="flex items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.035] p-1"
                >
                  {chartPeriods.map((period) => (
                    <button
                      key={period}
                      type="button"
                      aria-pressed={chartPeriod === period}
                      onClick={() => setChartPeriod(period)}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                        chartPeriod === period
                          ? 'bg-[#1ED760]/15 text-[color:var(--accent)]'
                          : 'text-slate-400 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {period} months
                    </button>
                  ))}
                </div>
              </div>
              <ul
                className="mb-4 mt-2.5 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-400"
                aria-label="Cash flow chart legend"
              >
                {cashFlowSeries.map(({ label, color }) => (
                  <li key={label} className="flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="size-2 rounded-full"
                      style={{ backgroundColor: color }}
                    />
                    {label}
                  </li>
                ))}
              </ul>

              {hasCashFlow ? (
                <div className="h-[15rem] min-w-0 overflow-x-clip sm:h-[17rem]">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                    <BarChart
                      data={chartData}
                      margin={{ top: 6, right: 0, bottom: 0, left: 0 }}
                      barGap={3}
                      maxBarSize={24}
                      accessibilityLayer
                    >
                      <CartesianGrid
                        vertical={false}
                        stroke="var(--line)"
                        strokeDasharray="3 5"
                      />
                      <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: 'var(--muted)', fontSize: 11 }}
                        tickMargin={10}
                      />
                      <YAxis
                        width={48}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: 'var(--muted)', fontSize: 11 }}
                        tickFormatter={(value: number) =>
                          `${settings.currency}${compactAmount.format(value)}`
                        }
                      />
                      <Tooltip
                        contentStyle={tooltipStyle}
                        itemStyle={{ color: 'var(--ink)' }}
                        cursor={{ fill: 'rgba(140, 150, 155, 0.10)' }}
                        formatter={(value) => formatAmount(Number(value))}
                      />
                      {cashFlowSeries.map(({ dataKey, label, color }) => (
                        <Bar
                          key={dataKey}
                          dataKey={dataKey}
                          name={label}
                          fill={color}
                          radius={[5, 5, 0, 0]}
                          isAnimationActive={false}
                        />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="grid min-h-[15rem] flex-1 place-items-center rounded-xl border border-dashed border-white/10 p-4 text-center text-sm text-slate-400">
                  No income, expenses, or EMI in this period.
                </p>
              )}
            </GlassCard>

            <GlassCard className="flex min-w-0 flex-col p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight text-white">
                    Spending mix
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Categories for the selected month
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('expenses')}
                  className="flex min-h-8 items-center gap-1.5 rounded-lg px-1 text-xs font-semibold text-[color:var(--accent)] hover:bg-white/5"
                >
                  View expenses
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </button>
              </div>
              {categorizedSpending > 0 ? (
                <div className="my-auto pt-3">
                  <div className="relative mx-auto my-3 grid size-[8.75rem] place-items-center sm:size-40">
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full"
                      style={{
                        background: `conic-gradient(${categorySegments.join(', ')})`,
                        maskImage:
                          'radial-gradient(circle closest-side, transparent 79%, #000 80%)',
                      }}
                    />
                    <div className="max-w-[6.25rem] text-center leading-tight">
                      <p className="text-[0.7rem] text-slate-400">
                        Total spending
                      </p>
                      <p className="mt-1.5 text-lg font-semibold tracking-tight text-white tabular-nums [overflow-wrap:anywhere]">
                        {formatAmount(categorizedSpending)}
                      </p>
                    </div>
                  </div>
                  <dl className="mt-4 space-y-2.5 text-xs">
                    {spendingCategories.map(({ label, amount }, index) => (
                      <div
                        key={`${index}-${label}`}
                        className="flex min-w-0 items-start justify-between gap-3"
                      >
                        <dt className="flex min-w-0 items-start gap-2.5 text-slate-400">
                          <span
                            className="mt-1 size-2 shrink-0 rounded-full"
                            style={{ backgroundColor: categoryColors[index] }}
                            aria-hidden="true"
                          />
                          <span className="[overflow-wrap:anywhere]">
                            {label}
                          </span>
                        </dt>
                        <dd className="shrink-0 font-medium text-white tabular-nums">
                          {formatAmount(amount)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ) : (
                <p className="mt-5 grid min-h-[12rem] flex-1 place-items-center rounded-xl border border-dashed border-white/10 p-4 text-center text-sm text-slate-400">
                  No expenses recorded for this month.
                </p>
              )}
            </GlassCard>
          </div>

          <DueSoonBanner />

          <GlassCard className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold tracking-tight text-white">Savings goals</h2>
              <button
                type="button"
                onClick={() => onNavigate('savings-goals')}
                className="flex min-h-8 items-center gap-1.5 rounded-lg px-1 text-xs font-semibold text-[color:var(--accent)] hover:bg-white/5"
              >
                View all goals
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </button>
            </div>
            {savingsGoalProgress.length > 0 ? (
              <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {savingsGoalProgress.slice(0, 3).map(({ goal, savedAmount, percentCompleted }) => (
                  <li key={goal.id} className="min-w-0 rounded-xl border border-[color:var(--line)] bg-[var(--surface-soft)] p-3.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="min-w-0 text-sm font-semibold text-white [overflow-wrap:anywhere]">{goal.name}</h3>
                      <span className="text-xs font-semibold text-[color:var(--accent)]">{percentCompleted}%</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`${goal.name} progress`}
                      aria-valuenow={percentCompleted}
                      className="my-2.5 h-1.5 overflow-hidden rounded-full bg-[var(--hover)]"
                    >
                      <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${percentCompleted}%` }} />
                    </div>
                    <p className="text-xs text-slate-400 tabular-nums">
                      <span className="font-medium text-white">{formatAmount(savedAmount)}</span>
                      {' of '}{formatAmount(goal.targetAmount)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-slate-400">No savings goals yet.</p>
            )}
          </GlassCard>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <GlassCard className="min-w-0 p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="text-lg font-semibold tracking-tight text-white">
                  Savings rate
                </h2>
                {isEditingTarget ? (
                  <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={handleSaveTarget}
                  >
                    <input
                      aria-label="Savings target percentage"
                      type="number"
                      required
                      min="0"
                      max="100"
                      step="any"
                      value={targetInput}
                      onChange={(event) => setTargetInput(event.target.value)}
                      className="glass-input !w-[4.75rem] !px-2 !py-1.5 text-xs"
                      autoFocus
                    />
                    <button
                      type="submit"
                      disabled={isSavingTarget}
                      className="glass-btn-primary rounded-full px-2.5 py-1.5 text-xs font-semibold"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      disabled={isSavingTarget}
                      onClick={() => setIsEditingTarget(false)}
                      className="rounded px-1 py-1.5 text-xs text-slate-400 hover:text-white"
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    aria-label={`Edit savings target, currently ${settings.savingsRateTarget}%`}
                    onClick={() => {
                      setTargetError('');
                      setTargetInput(settings.savingsRateTarget.toString());
                      setIsEditingTarget(true);
                    }}
                    className="glass-btn-secondary rounded-full px-2.5 py-1.5 text-xs font-medium"
                  >
                    {settings.savingsRateTarget}% target
                  </button>
                )}
              </div>
              {targetError && (
                <p role="alert" className="mt-2 text-xs text-rose-300">
                  {targetError}
                </p>
              )}
              <div className="my-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <p className="text-4xl font-semibold leading-none tracking-[-0.055em] text-white tabular-nums">
                  {savingsRate.toFixed(1)}%
                </p>
                <p
                  className={`text-xs font-medium ${isTargetAchieved ? 'text-[color:var(--accent)]' : 'text-amber-300'}`}
                >
                  {isTargetAchieved ? 'Target met' : 'Below target'}
                </p>
              </div>
              <div
                className="relative h-1.5 overflow-hidden rounded-full bg-white/10"
                role="progressbar"
                aria-label="Percentage of income saved"
                aria-valuenow={savingsProgress}
                aria-valuetext={`${savingsRate.toFixed(1)}%`}
              >
                <div
                  className="h-full rounded-full bg-[#1ED760]"
                  style={{ width: `${savingsProgress}%` }}
                />
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 w-px -translate-x-1/2 bg-[var(--ink)]"
                  style={{ left: `${settings.savingsRateTarget}%` }}
                />
              </div>
              <p className="mb-1 mt-4 text-xs text-slate-400">
                Six-month trend
              </p>
              <div className="h-16 w-full overflow-x-clip">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <LineChart
                    data={trendData}
                    margin={{ top: 5, right: 3, bottom: 5, left: 3 }}
                  >
                    <XAxis dataKey="label" hide />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      itemStyle={{ color: 'var(--ink)' }}
                      formatter={(value) => `${value}%`}
                    />
                    <Line
                      type="monotone"
                      dataKey="savingsRate"
                      name="Savings rate"
                      stroke="#1ED760"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>

            <GlassCard className="flex min-w-0 flex-col p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                <h2 className="text-lg font-semibold tracking-tight text-white">
                  Emergency fund
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('savings-goals')}
                  className="flex min-h-8 items-center gap-1.5 rounded-lg px-1 text-xs font-semibold text-[color:var(--accent)] hover:bg-white/5"
                >
                  View goals
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </button>
              </div>
              <div className="my-2 flex flex-1 items-center justify-center">
                <GaugeChart
                  value={emergencyHealth.monthsCovered}
                  targetMin={emergencyHealth.targetMin}
                  targetMax={emergencyHealth.targetMax}
                  label={emergencyHealth.statusText}
                  subtext={`Average expenses: ${formatAmount(Math.round(emergencyHealth.avgExpense))}/mo`}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-xs text-slate-400">
                <span>Total saved</span>
                <span className="font-semibold text-white tabular-nums">
                  {formatAmount(emergencyHealth.currentEmergencyFund)}
                </span>
              </div>
            </GlassCard>

            <GlassCard className="flex min-w-0 flex-col p-4 sm:p-5 md:col-span-2 xl:col-span-1">
              <h2 className="mb-3 text-lg font-semibold tracking-tight text-white">
                Quick actions
              </h2>
              <div className="grid gap-1.5 md:grid-cols-3 xl:grid-cols-1">
                {quickActions.map(({ label, icon: Icon, open }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={open}
                    className="group flex w-full min-w-0 items-center gap-2.5 rounded-xl border border-transparent px-2 py-2 text-left text-sm font-medium text-white transition-colors hover:border-white/10 hover:bg-white/5"
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-[color:var(--accent)]">
                      <Icon aria-hidden="true" className="size-4" />
                    </span>
                    <span className="flex-1">{label}</span>
                    <ArrowRight
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-slate-400 group-hover:text-[color:var(--accent)]"
                    />
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('runway')}
                className="mt-auto flex w-full items-center gap-2 rounded-lg pt-3 text-left text-xs font-semibold text-[color:var(--accent)] hover:underline"
              >
                <CalendarDays aria-hidden="true" className="size-4" />
                Open cash flow calendar
              </button>
            </GlassCard>
          </div>

          <QuickEntry />
        </>
      )}
    </div>
  );
};
