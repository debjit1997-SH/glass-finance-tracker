import React, { useRef, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { GoalAccountField } from '../components/GoalAccountField';
import { GlassCard } from '../components/ui/GlassCard';
import { GlassModal } from '../components/ui/GlassModal';
import { StatCardSkeleton, AccountCardSkeleton } from '../components/ui/GlassSkeleton';
import { SavingsGoal } from '../types/finance';
import { isGoalFundingAccount, localDate } from '../services/financeRules';
import {
  Target,
  Plus,
  Trash2,
  Edit2,
  Coins,
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface SavingsGoalsPageProps {
  onOpenAddGoal: () => void;
}

export const SavingsGoalsPage: React.FC<SavingsGoalsPageProps> = ({ onOpenAddGoal }) => {
  const {
    savingsGoalProgress,
    accounts,
    contributeToGoal,
    updateSavingsGoal,
    deleteSavingsGoal,
    emergencyHealth,
    settings,
    isPageLoading,
  } = useFinance();

  const [contributingGoal, setContributingGoal] = useState<SavingsGoal | null>(null);
  const [contributionAmount, setContributionAmount] = useState('');
  const [fromAccountId, setFromAccountId] = useState('');
  const [contributionError, setContributionError] = useState('');
  const [isContributing, setIsContributing] = useState(false);
  const contributionInFlight = useRef(false);
  const transferAttempt = useRef<{ id: string; date: string } | null>(null);
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const [deleteError, setDeleteError] = useState('');

  const [today] = useState(() => new Date());
  const fundingAccounts = accounts.filter(isGoalFundingAccount);
  const linkedDestination = fundingAccounts.find((account) => account.id === contributingGoal?.linkedAccountId);
  const fundingSources = fundingAccounts.filter((account) => account.id !== linkedDestination?.id);
  const isRetryingTransfer = Boolean(contributionError && fromAccountId);

  // Calculate monthly required for each goal: (Target - Current) / months remaining
  const enrichedGoals = savingsGoalProgress.map((progress) => {
    const { goal, savedAmount } = progress;
    const targetDate = new Date(goal.targetDate);
    const monthsRemaining = Math.max(
      1,
      (targetDate.getFullYear() - today.getFullYear()) * 12 +
        (targetDate.getMonth() - today.getMonth())
    );

    const remainingAmount = Math.max(0, goal.targetAmount - savedAmount);
    const monthlyRequired = Math.ceil(remainingAmount / monthsRemaining);

    return {
      ...progress,
      monthsRemaining,
      remainingAmount,
      monthlyRequired,
    };
  });

  const totalTargetCorpus = savingsGoalProgress.reduce((sum, { goal }) => sum + goal.targetAmount, 0);
  const totalSavedCorpus = savingsGoalProgress.reduce((sum, { savedAmount }) => sum + savedAmount, 0);
  const totalMonthlyCommitment = enrichedGoals.reduce(
    (sum, g) => sum + (g.remainingAmount > 0 ? g.monthlyRequired : 0),
    0
  );

  const handleContributeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contributingGoal || !contributionAmount || contributionInFlight.current) return;
    contributionInFlight.current = true;
    setIsContributing(true);
    setContributionError('');

    try {
      const amount = Number(contributionAmount);
      const previousSaved = savingsGoalProgress.find(({ goal }) => goal.id === contributingGoal.id)?.savedAmount ?? 0;
      if (fromAccountId) {
        if (!linkedDestination) throw new Error('The linked account is unavailable. Reopen this contribution.');
        transferAttempt.current ??= { id: `tr-goal-${crypto.randomUUID()}`, date: localDate() };
        await contributeToGoal(contributingGoal, amount, {
          ...transferAttempt.current,
          fromAccountId,
          toAccountId: linkedDestination.id,
        });
      } else {
        await contributeToGoal(contributingGoal, amount);
      }
      if (previousSaved < contributingGoal.targetAmount && previousSaved + amount >= contributingGoal.targetAmount) {
        confetti({ particleCount: 120, spread: 70, origin: { y: 0.6 } });
      }
      setContributingGoal(null);
      setContributionAmount('');
      transferAttempt.current = null;
    } catch (error) {
      setContributionError(error instanceof Error ? error.message : 'Could not save this contribution.');
    } finally {
      contributionInFlight.current = false;
      setIsContributing(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGoal?.name.trim() || isSavingEdit) return;
    setIsSavingEdit(true);
    setEditError('');
    try {
      await updateSavingsGoal({ ...editingGoal, name: editingGoal.name.trim() });
      setEditingGoal(null);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'Could not update this goal.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (window.confirm(`Delete savings goal "${name}"?`)) {
      setDeleteError('');
      try {
        await deleteSavingsGoal(id);
      } catch (error) {
        setDeleteError(error instanceof Error ? error.message : 'Could not delete this goal.');
      }
    }
  };

  if (isPageLoading('savings-goals') && savingsGoalProgress.length === 0) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[...Array(4)].map((_, i) => (
            <AccountCardSkeleton key={i} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <Target className="w-5 h-5 text-emerald-400" />
            Savings Goals &amp; Sinking Funds
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Automated monthly required allocations for safety, travel, gadgets, and milestones
          </p>
        </div>

        <button
          onClick={onOpenAddGoal}
          className="glass-btn-primary px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>New Goal</span>
        </button>
      </div>

      {/* Aggregate Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <GlassCard className="p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Total Saved Across Goals
          </div>
          <div className="text-2xl font-bold text-emerald-400 mt-1">
            {settings.currency}
            {totalSavedCorpus.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Target Corpus: {settings.currency}
            {totalTargetCorpus.toLocaleString('en-IN')}
          </div>
        </GlassCard>

        <GlassCard glow="indigo" className="p-4 border-indigo-500/20">
          <div className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
            Monthly Required Savings
          </div>
          <div className="text-2xl font-bold text-indigo-300 mt-1">
            {settings.currency}
            {totalMonthlyCommitment.toLocaleString('en-IN')}
            <span className="text-xs text-slate-400 font-normal"> / mo</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Auto-calculated = (Target − Current) ÷ Months Remaining
          </div>
        </GlassCard>

        <GlassCard glow="emerald" className="p-4 border-emerald-500/20">
          <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
            Emergency Fund Health
          </div>
          <div className="text-2xl font-bold text-white mt-1">
            {emergencyHealth.monthsCovered} Months
          </div>
          <div className="text-[11px] text-emerald-300 mt-0.5">
            {emergencyHealth.statusText} (Target: 3-6 mo)
          </div>
        </GlassCard>
      </div>

      {/* Goals Cards Grid */}
      {deleteError && <p role="alert" className="text-sm text-rose-300">{deleteError}</p>}
      {enrichedGoals.length === 0 && (
        <GlassCard className="p-6 text-sm text-slate-400">No savings goals yet.</GlassCard>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {enrichedGoals.map(({ goal, savedAmount, monthsRemaining, remainingAmount, monthlyRequired, percentCompleted }) => {
          const isDone = percentCompleted === 100 && savedAmount >= goal.targetAmount;
          const linkedAccount = fundingAccounts.find((account) => account.id === goal.linkedAccountId);

          return (
            <GlassCard
              key={goal.id}
              glow={isDone ? 'emerald' : 'none'}
              className="p-5 flex flex-col justify-between relative overflow-hidden group"
            >
              <div>
                {/* Header */}
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2.5 rounded-xl bg-slate-800/80 border border-white/10 text-purple-400">
                      <Target className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-white tracking-tight">{goal.name}</h4>
                      <span className="text-[11px] text-purple-300 uppercase font-semibold">
                        {goal.category}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      aria-label={`Edit ${goal.name}`}
                      onClick={() => {
                        setEditError('');
                        setEditingGoal(goal);
                      }}
                      className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      aria-label={`Delete ${goal.name}`}
                      onClick={() => handleDelete(goal.id, goal.name)}
                      className="p-1 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Progress Circle & Metrics */}
                <div className="p-3.5 rounded-xl bg-slate-900/60 border border-white/5 space-y-2 mt-4">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Target Amount:</span>
                    <span className="font-mono font-semibold text-white">
                      {settings.currency}
                      {goal.targetAmount.toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Current Saved:</span>
                    <span className="font-mono font-bold text-emerald-400">
                      {settings.currency}
                      {savedAmount.toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-400 pt-1 border-t border-white/5">
                    <span>Target Date:</span>
                    <span className="font-mono text-slate-300">
                      {goal.targetDate} ({monthsRemaining} mo left)
                    </span>
                  </div>

                  <div className="flex items-start justify-between gap-2 text-xs text-slate-400">
                    <span>Linked account</span>
                    <span className="text-right text-slate-300">
                      {linkedAccount?.name ?? (goal.linkedAccountId ? 'Unavailable' : 'None')}
                    </span>
                  </div>

                  {!isDone && (
                    <div className="flex items-center justify-between text-xs text-indigo-300 pt-1 font-semibold">
                      <span>Monthly Required:</span>
                      <span className="font-mono font-bold text-indigo-300">
                        {settings.currency}
                        {monthlyRequired.toLocaleString('en-IN')} / mo
                      </span>
                    </div>
                  )}
                </div>

                {/* Progress bar */}
                <div className="mt-4">
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-slate-400 font-medium">
                      {percentCompleted}% saved
                    </span>
                    <span
                      className={`font-semibold ${
                        isDone ? 'text-emerald-400' : 'text-purple-300'
                      }`}
                    >
                      {isDone ? 'Goal Reached! 🎉' : `${settings.currency}${remainingAmount.toLocaleString('en-IN')} to go`}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={`${goal.name} progress`}
                    aria-valuenow={percentCompleted}
                    className="w-full bg-slate-800 rounded-full h-2.5 overflow-hidden"
                  >
                    <div
                      className="h-full rounded-full bg-[color:var(--accent)] transition-[width] duration-500"
                      style={{ width: `${percentCompleted}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Action */}
              <div className="mt-4 pt-3 border-t border-white/5 flex items-center justify-between">
                <span className="text-[11px] text-slate-400">Sinking Fund</span>
                <button
                  onClick={() => {
                    setContributingGoal(goal);
                    setContributionAmount(monthlyRequired > 0 ? monthlyRequired.toString() : '');
                    setFromAccountId(
                      linkedAccount ? fundingAccounts.find((account) => account.id !== linkedAccount.id)?.id ?? '' : ''
                    );
                    setContributionError('');
                    transferAttempt.current = null;
                  }}
                  className="glass-btn-secondary px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <Coins className="w-3.5 h-3.5 text-purple-300" />
                  <span>Add Contribution</span>
                </button>
              </div>
            </GlassCard>
          );
        })}
      </div>

      {/* Contribution Modal */}
      {contributingGoal && (
        <GlassModal
          isOpen={true}
          onClose={() => { if (!isContributing) setContributingGoal(null); }}
          title={`Contribute to ${contributingGoal.name}`}
        >
          <form onSubmit={handleContributeSubmit} className="space-y-4">
            <label className="block text-sm font-medium text-[color:var(--muted)]">
              Contribution amount ({settings.currency})
              <input
                type="number"
                step="any"
                min="0.01"
                required
                value={contributionAmount}
                onChange={(e) => setContributionAmount(e.target.value)}
                className="glass-input w-full mt-1 text-sm font-semibold text-emerald-400"
                readOnly={isContributing || isRetryingTransfer}
                autoFocus
              />
            </label>

            {linkedDestination && fundingSources.length > 0 && (
              <label className="block text-sm font-medium text-[color:var(--muted)]">
                Funding source
                <select
                  value={fromAccountId}
                  disabled={isContributing || isRetryingTransfer}
                  onChange={(e) => setFromAccountId(e.target.value)}
                  className="glass-input w-full mt-1 text-sm"
                >
                  <option value="">Record money already set aside</option>
                  {fundingSources.map((account) => (
                    <option key={account.id} value={account.id}>{account.name}</option>
                  ))}
                </select>
              </label>
            )}
            <p className="text-sm text-[color:var(--muted)]">
              {fromAccountId && linkedDestination
                ? `This records a transfer to ${linkedDestination.name} and counts it toward your goal.`
                : 'This records money already set aside as goal progress.'}
            </p>

            {contributionError && <p role="alert" className="text-sm text-rose-300">{contributionError}</p>}

            <div className="pt-2 flex items-center justify-end gap-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setContributingGoal(null)}
                disabled={isContributing}
                className="glass-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isContributing}
                className="glass-btn-primary px-5 py-2 rounded-xl text-xs font-semibold"
              >
                {isContributing ? 'Saving…' : isRetryingTransfer ? 'Retry contribution' : 'Confirm contribution'}
              </button>
            </div>
          </form>
        </GlassModal>
      )}

      {/* Edit Goal Modal */}
      {editingGoal && (
        <GlassModal
          isOpen={true}
          onClose={() => { if (!isSavingEdit) setEditingGoal(null); }}
          title="Edit Savings Goal"
        >
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Goal Name
              </label>
              <input
                aria-label="Goal name"
                type="text"
                required
                value={editingGoal.name}
                onChange={(e) => setEditingGoal({ ...editingGoal, name: e.target.value })}
                className="glass-input w-full mt-1 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Target Amount ({settings.currency})
                </label>
                <input
                  aria-label="Target amount"
                  type="number"
                  step="any"
                  min="1"
                  required
                  value={editingGoal.targetAmount}
                  onChange={(e) =>
                    setEditingGoal({
                      ...editingGoal,
                      targetAmount: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="glass-input w-full mt-1 text-sm font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Already saved ({settings.currency})
                </label>
                <input
                  aria-label="Already saved"
                  type="number"
                  step="any"
                  min="0"
                  required
                  value={editingGoal.currentSaved}
                  onChange={(e) =>
                    setEditingGoal({
                      ...editingGoal,
                      currentSaved: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="glass-input w-full mt-1 text-sm font-semibold text-emerald-400"
                />
              </div>
            </div>

            <p className="text-xs text-[color:var(--muted)]">
              Already saved is money you set aside separately from linked transfers.
            </p>
            <GoalAccountField
              accounts={accounts}
              value={editingGoal.linkedAccountId ?? ''}
              onChange={(accountId) => setEditingGoal({ ...editingGoal, linkedAccountId: accountId || undefined })}
              disabled={isSavingEdit}
            />

            {editError && <p role="alert" className="text-sm text-rose-300">{editError}</p>}

            <div className="pt-2 flex items-center justify-end gap-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setEditingGoal(null)}
                disabled={isSavingEdit}
                className="glass-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="glass-btn-primary px-5 py-2 rounded-xl text-xs font-semibold"
              >
                {isSavingEdit ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        </GlassModal>
      )}
    </div>
  );
};
