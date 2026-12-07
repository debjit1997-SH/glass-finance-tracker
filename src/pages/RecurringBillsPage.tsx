import { RecurringTemplates } from '../components/RecurringTemplates';
import React, { useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { GlassCard } from '../components/ui/GlassCard';
import { GlassModal } from '../components/ui/GlassModal';
import { GlassDatePicker } from '../components/ui/GlassDatePicker';
import { StatCardSkeleton, AccountCardSkeleton } from '../components/ui/GlassSkeleton';
import { getRecurringBillRenewal } from '../services/recurringBills';
import type { RecurringBill, RecurringRenewalStatus } from '../types/finance';
import {
  Repeat,
  Plus,
  Calendar,
  Trash2,
  Edit2,
  Wallet,
} from 'lucide-react';

interface RecurringBillsPageProps {
  onOpenAddRecurring: () => void;
}

const renewalStyles = {
  Pending: 'bg-amber-400/10 text-amber-300',
  Unpaid: 'bg-rose-400/10 text-rose-300',
  Paid: 'bg-[color:var(--accent-soft)] text-[color:var(--accent)]',
  Skipped: 'bg-[color:var(--surface-soft)] text-[color:var(--muted)]',
  Unrecorded: 'bg-[color:var(--surface-soft)] text-[color:var(--muted)]',
};

const renewalDescriptions: Record<RecurringRenewalStatus, string> = {
  Pending: 'This renewal is due when its scheduled date arrives.',
  Unpaid: 'This renewal stays due until you mark it paid or skipped.',
  Paid: 'Record the payment separately in Expenses to include it in your ledger.',
  Skipped: 'This month’s renewal is skipped. Later months follow the usual schedule.',
};

export const RecurringBillsPage: React.FC<RecurringBillsPageProps> = ({
  onOpenAddRecurring,
}) => {
  const {
    recurringBills: allRecurringBills,
    accounts,
    updateRecurringBill,
    deleteRecurringBill,
    setRecurringBillStatus,
    selectedMonth,
    settings,
    isStoreLoading,
  } = useFinance();

  const [editingBill, setEditingBill] = useState<RecurringBill | null>(null);
  const [statusEdit, setStatusEdit] = useState<{
    billId: string;
    month: string;
    status: RecurringRenewalStatus | '';
  } | null>(null);
  const [statusSaving, setStatusSaving] = useState(false);
  const [statusError, setStatusError] = useState('');

  const accountMap = new Map<string, string>();
  accounts.forEach((a) => accountMap.set(a.id, a.name));

  // Compute monthly normalized expense
  const recurringBills = allRecurringBills.filter(b => !b.templateEnabled);
  const billingMonth = new Date(`${selectedMonth}-01T00:00:00`).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
  const monthlyBills = recurringBills.map((bill) => ({
    bill,
    renewal: getRecurringBillRenewal(bill, selectedMonth),
  }));
  const unpaid = monthlyBills.filter(({ renewal }) => renewal?.status === 'Unpaid');
  const unpaidTotal = unpaid.reduce((sum, { renewal }) => sum + (renewal?.amount ?? 0), 0);
  const statusBill = statusEdit && recurringBills.find(({ id }) => id === statusEdit.billId);
  const editingRenewal = statusEdit && statusBill && getRecurringBillRenewal(statusBill, statusEdit.month);
  const monthlyNormalizedTotal = recurringBills.reduce((sum, b) => {
    if (b.frequency === 'Monthly') return sum + b.amount;
    if (b.frequency === 'Yearly') return sum + b.amount / 12;
    if (b.frequency === 'Quarterly') return sum + b.amount / 3;
    return sum + b.amount;
  }, 0);

  const yearlyTotal = monthlyNormalizedTotal * 12;

  const handleStatusSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!statusEdit?.status || statusSaving) return;

    setStatusError('');
    setStatusSaving(true);
    try {
      await setRecurringBillStatus(statusEdit.billId, statusEdit.month, statusEdit.status);
      setStatusEdit(null);
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : 'Could not save the renewal status.');
    } finally {
      setStatusSaving(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBill) return;
    await updateRecurringBill(editingBill);
    setEditingBill(null);
  };

  const handleDelete = async (id: string, name: string) => {
    if (window.confirm(`Delete recurring subscription "${name}"?`)) {
      await deleteRecurringBill(id);
    }
  };

  if (isStoreLoading('recurringBills') && recurringBills.length === 0) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <StatCardSkeleton />
          <StatCardSkeleton />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...Array(6)].map((_, i) => (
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
            <Repeat className="w-5 h-5 text-cyan-400" />
            Recurring Bills &amp; Subscriptions
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Track renewals and payment status for {billingMonth}.
          </p>
        </div>

        <button
          onClick={onOpenAddRecurring}
          className="glass-btn-primary px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Add Subscription</span>
        </button>
      </div>

      {/* Aggregate Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <GlassCard className="p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Monthly Normalized Cost
          </div>
          <div className="text-2xl font-bold text-white mt-1">
            {settings.currency}
            {Math.round(monthlyNormalizedTotal).toLocaleString('en-IN')}
            <span className="text-xs text-slate-400 font-normal"> / mo</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {recurringBills.length} active recurring {recurringBills.length === 1 ? 'bill' : 'bills'}
          </div>
        </GlassCard>

        <GlassCard className="p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Annual Subscription Run-Rate
          </div>
          <div className="text-2xl font-bold text-cyan-400 mt-1">
            {settings.currency}
            {Math.round(yearlyTotal).toLocaleString('en-IN')}
            <span className="text-xs text-slate-400 font-normal"> / yr</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Projected 12-month outflow</div>
        </GlassCard>

        <GlassCard className="p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Unpaid in {billingMonth}
          </div>
          <div className={`mt-1 text-2xl font-bold tabular-nums ${unpaid.length ? 'text-rose-300' : ''}`}>
            {settings.currency}{unpaidTotal.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {unpaid.length} marked unpaid
          </div>
        </GlassCard>
      </div>

      {/* Subscriptions Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {monthlyBills.map(({ bill, renewal }) => {
          const accountName = accountMap.get(bill.accountId) || 'Unknown Account';

          return (
            <GlassCard
              key={bill.id}
              role="group"
              aria-label={bill.name}
              className="p-5 flex flex-col justify-between relative overflow-hidden group"
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-white/10">
                      {bill.category}
                    </span>
                    <h4 className="text-base font-bold text-white mt-1.5">{bill.name}</h4>
                  </div>

                  <div className="text-right">
                    <div className="text-base font-bold font-mono text-white">
                      {settings.currency}
                      {bill.amount.toLocaleString('en-IN')}
                    </div>
                    <span className="text-[10px] text-slate-400 font-medium">
                      {bill.frequency}
                    </span>
                  </div>
                </div>

                <div className="mt-4 p-3 rounded-xl bg-slate-900/60 border border-white/5 space-y-2 text-xs">
                  <div className="flex items-center justify-between text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-purple-400" />
                      Next Renewal:
                    </span>
                    <span className="font-mono font-semibold text-slate-200">
                      {bill.nextRenewalDate}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <Wallet className="w-3.5 h-3.5 text-cyan-400" />
                      Auto-Debit:
                    </span>
                    <span className="text-slate-300 truncate max-w-[140px]">
                      {accountName}
                    </span>
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium">{billingMonth}</p>
                    {renewal && renewal.status !== 'Unrecorded' && (
                      <p className="mt-0.5 text-xs tabular-nums text-slate-400">Due {renewal.dueDate}</p>
                    )}
                  </div>
                  {renewal ? (
                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${renewalStyles[renewal.status]}`}>
                      {renewal.status}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">No renewal scheduled</span>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/5 pt-3">
                {renewal && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusError('');
                      setStatusEdit({
                        billId: bill.id,
                        month: selectedMonth,
                        status: renewal.status === 'Unrecorded' ? '' : renewal.status,
                      });
                    }}
                    className="glass-btn-secondary rounded-full px-3 py-2 text-xs font-semibold"
                  >
                    Update renewal status
                  </button>
                )}

                <div className="ml-auto flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Edit ${bill.name}`}
                    onClick={() => setEditingBill(bill)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${bill.name}`}
                    onClick={() => handleDelete(bill.id, bill.name)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </GlassCard>
          );
        })}
      </div>

      <RecurringTemplates />

      {statusBill && statusEdit && editingRenewal && (
        <GlassModal
          isOpen
          onClose={() => { if (!statusSaving) setStatusEdit(null); }}
          title="Update renewal status"
          subtitle={`${statusBill.name} · ${editingRenewal.dueDate} · ${settings.currency}${editingRenewal.amount.toLocaleString('en-IN')}`}
        >
          <form onSubmit={handleStatusSubmit} className="space-y-4">
            {editingRenewal.status === 'Unrecorded' && (
              <p className="text-sm text-slate-400">Confirm the renewal was due on this date before recording a status.</p>
            )}
            <label className="block text-sm font-medium">
              Renewal status
              <select
                required
                className="glass-input mt-1.5 w-full"
                value={statusEdit.status}
                onChange={(event) => setStatusEdit({ ...statusEdit, status: event.target.value as RecurringRenewalStatus })}
                disabled={statusSaving}
              >
                <option value="" disabled>Choose a status</option>
                <option value="Paid">Paid</option>
                <option value="Unpaid">Unpaid</option>
                <option value="Skipped">Skipped</option>
                <option value="Pending">Pending</option>
              </select>
            </label>
            {statusEdit.status && (
              <p className="text-sm text-slate-400">{renewalDescriptions[statusEdit.status]}</p>
            )}
            {statusError && <p role="alert" className="text-sm text-rose-300">{statusError}</p>}
            <div className="flex justify-end gap-2 border-t border-white/10 pt-4">
              <button
                type="button"
                onClick={() => setStatusEdit(null)}
                disabled={statusSaving}
                className="glass-btn-secondary rounded-xl px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={statusSaving || !statusEdit.status || statusEdit.status === editingRenewal.status}
                className="glass-btn-primary rounded-xl px-4 py-2 text-sm"
              >
                {statusSaving ? 'Saving…' : 'Save status'}
              </button>
            </div>
          </form>
        </GlassModal>
      )}

      {/* Edit Bill Modal */}
      {editingBill && (
        <GlassModal
          isOpen={true}
          onClose={() => setEditingBill(null)}
          title="Edit Recurring Subscription"
          subtitle="Modify renewal date or amount"
        >
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Subscription Name
              </label>
              <input
                type="text"
                required
                value={editingBill.name}
                onChange={(e) =>
                  setEditingBill({ ...editingBill, name: e.target.value })
                }
                className="glass-input w-full mt-1 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Amount ({settings.currency})
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={editingBill.amount}
                  onChange={(e) =>
                    setEditingBill({
                      ...editingBill,
                      amount: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="glass-input w-full mt-1 text-sm font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Frequency
                </label>
                <select
                  value={editingBill.frequency}
                  onChange={(e) =>
                    setEditingBill({ ...editingBill, frequency: e.target.value as any })
                  }
                  className="glass-input w-full mt-1 text-sm bg-slate-900"
                >
                  <option value="Monthly">Monthly</option>
                  <option value="Quarterly">Quarterly</option>
                  <option value="Yearly">Yearly</option>
                </select>
              </div>
            </div>

            <GlassDatePicker
              label="Next Renewal Date"
              required
              value={editingBill.nextRenewalDate}
              onChange={(e) =>
                setEditingBill({ ...editingBill, nextRenewalDate: e.target.value })
              }
            />

            <div className="pt-2 flex items-center justify-end gap-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setEditingBill(null)}
                className="glass-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="glass-btn-primary px-5 py-2 rounded-xl text-xs font-semibold"
              >
                Save Changes
              </button>
            </div>
          </form>
        </GlassModal>
      )}
    </div>
  );
};
