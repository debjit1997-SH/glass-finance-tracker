export interface TransactionFilterValue {
  query: string;
  account: string;
  from: string;
  to: string;
  allMonths: boolean;
}
export const emptyTransactionFilter: TransactionFilterValue = {
  query: '',
  account: '',
  from: '',
  to: '',
  allMonths: false,
};
export function matchesTransaction(
  item: {
    accountId: string;
    date: string;
    name?: string;
    source?: string;
    notes?: string;
  },
  filter: TransactionFilterValue
) {
  return (
    (!filter.account || item.accountId === filter.account) &&
    (!filter.from || item.date >= filter.from) &&
    (!filter.to || item.date <= filter.to) &&
    `${item.name || item.source || ''} ${item.notes || ''}`
      .toLowerCase()
      .includes(filter.query.toLowerCase())
  );
}
export function TransactionFilters({
  value,
  onChange,
  accounts,
}: {
  value: TransactionFilterValue;
  onChange: (value: TransactionFilterValue) => void;
  accounts: { id: string; name: string }[];
}) {
  return (
    <div className="glass-panel grid gap-3 rounded-2xl p-4 sm:grid-cols-2 xl:grid-cols-5" role="group" aria-label="Transaction filters">
      <label className="min-w-0 text-xs font-medium text-[color:var(--muted)]">
        Search
        <input
          aria-label="Search transactions"
          className="glass-input mt-1 w-full text-sm"
          placeholder="Name or note…"
          value={value.query}
          onChange={(e) => onChange({ ...value, query: e.target.value })}
        />
      </label>
      <label className="min-w-0 text-xs font-medium text-[color:var(--muted)]">
        Account
        <select
          className="glass-input mt-1 w-full text-sm"
          value={value.account}
          onChange={(e) => onChange({ ...value, account: e.target.value })}
        >
          <option value="">All accounts</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <label className="min-w-0 text-xs font-medium text-[color:var(--muted)]">
        From
        <input
          type="date"
          className="glass-input mt-1 min-w-0 w-full text-sm"
          value={value.from}
          onChange={(e) => onChange({ ...value, from: e.target.value })}
        />
      </label>
      <label className="min-w-0 text-xs font-medium text-[color:var(--muted)]">
        To
        <input
          type="date"
          className="glass-input mt-1 min-w-0 w-full text-sm"
          value={value.to}
          onChange={(e) => onChange({ ...value, to: e.target.value })}
        />
      </label>
      <label className="flex min-h-10 items-center gap-2 self-end text-sm">
        <input
          type="checkbox"
          className="size-4 accent-[var(--accent)]"
          checked={value.allMonths}
          onChange={(e) => onChange({ ...value, allMonths: e.target.checked })}
        />
        Search all months
      </label>
    </div>
  );
}
