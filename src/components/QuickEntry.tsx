import { useState } from 'react';
import { useEntrySave } from '../hooks/useEntrySave';
import { useFinance } from '../context/FinanceContext';
import { GlassCard } from './ui/GlassCard';
import { localDate } from '../services/financeRules';
export function QuickEntry() {
  const { accounts, budgetCategories, addIncome, addExpense, settings } =
    useFinance();
  const [kind, setKind] = useState('Expense');
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [account, setAccount] = useState('');
  const [category, setCategory] = useState('');
  const [date, setDate] = useState(localDate());
  const [paid, setPaid] = useState(true);
  const { busy, error, save } = useEntrySave(kind === 'Income' ? 'inc' : 'exp');
  const [message, setMessage] = useState('');
  return (
    <GlassCard className="p-5">
      <h3 className="mb-4 text-base font-semibold tracking-tight">Quick entry</h3>
      <form
        aria-busy={busy}
        onSubmit={async (e) => {
          e.preventDefault();
          setMessage('');
          const saved = await save(async (id) => {
            const common = {
              date,
              expectedAmount: Number(amount),
              actualAmount: paid ? Number(amount) : 0,
              actualDate: paid ? date : '',
              accountId: account,
            };
            if (kind === 'Income')
              await addIncome({
                ...common,
                source: name.trim(),
                status: paid ? 'Received' : 'Pending',
              }, id);
            else
              await addExpense({
                ...common,
                name: name.trim(),
                category:
                  category || budgetCategories[0]?.category || 'Miscellaneous',
                status: paid ? 'Paid' : 'Pending',
              }, id);
          });
          if (saved) {
            setName('');
            setAmount('');
            setMessage('Saved to Google Sheets.');
          }
        }}
      >
        <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="min-w-0 text-xs font-medium text-[color:var(--muted)]">
            Type
            <select
              className="glass-input mt-1 w-full text-sm"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option>Expense</option>
              <option>Income</option>
            </select>
          </label>
          <label className="min-w-0 text-xs font-medium text-[color:var(--muted)]">
            Name
            <input
              required
              className="glass-input mt-1 w-full text-sm"
              placeholder="Coffee, salary…"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="min-w-0 text-xs font-medium text-[color:var(--muted)]">
            Amount ({settings.currency})
            <input
              type="number"
              required
              min="0.01"
              step="0.01"
              className="glass-input mt-1 w-full text-sm"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label className="min-w-0 text-xs font-medium text-[color:var(--muted)]">
            Account
            <select
              required
              className="glass-input mt-1 w-full text-sm"
              value={account}
              onChange={(e) => setAccount(e.target.value)}
            >
              <option value="">Choose account</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-0 text-xs font-medium text-[color:var(--muted)]">
            Date
            <input
              type="date"
              required
              className="glass-input mt-1 min-w-0 w-full text-sm"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          {kind === 'Expense' && (
            <label className="min-w-0 text-xs font-medium text-[color:var(--muted)]">
              Category
              <select
                className="glass-input mt-1 w-full text-sm"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">
                  {budgetCategories[0]?.category || 'Miscellaneous'}
                </option>
                {budgetCategories.map((c) => (
                  <option key={c.id}>{c.category}</option>
                ))}
              </select>
            </label>
          )}
          <label className="flex min-h-10 items-center gap-2 self-end text-sm">
            <input
              type="checkbox"
              className="size-4 accent-[var(--accent)]"
              checked={paid}
              onChange={(e) => setPaid(e.target.checked)}
            />
            {kind === 'Income' ? 'Already received' : 'Already paid'}
          </label>
          <button
            type="submit"
            disabled={busy || !name.trim()}
            className="glass-btn-primary self-end rounded-xl px-5 py-2.5 text-sm font-semibold"
          >
            {busy ? 'Saving…' : 'Save entry'}
          </button>
        </fieldset>
      </form>
      {error && <p role="alert" className="mt-3 text-sm text-rose-300">{error}</p>}
      {message && (
        <p role="status" className="mt-3 text-sm text-[color:var(--muted)]">
          {message}
        </p>
      )}
    </GlassCard>
  );
}
