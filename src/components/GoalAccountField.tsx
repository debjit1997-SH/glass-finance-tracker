import { isGoalFundingAccount } from '../services/financeRules';
import type { Account } from '../types/finance';

interface GoalAccountFieldProps {
  accounts: Account[];
  value: string;
  onChange: (accountId: string) => void;
  disabled?: boolean;
}

export function GoalAccountField({ accounts, value, onChange, disabled }: GoalAccountFieldProps) {
  const availableAccounts = accounts.filter(isGoalFundingAccount);
  const unavailableLink = value && !availableAccounts.some((account) => account.id === value);

  return (
    <label className="block text-sm font-medium text-[color:var(--muted)]">
      Linked savings account
      <select
        className="glass-input mt-1 w-full text-sm"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">No linked account</option>
        {unavailableLink && <option value={value}>Linked account unavailable</option>}
        {availableAccounts.map((account) => (
          <option key={account.id} value={account.id}>{account.name}</option>
        ))}
      </select>
    </label>
  );
}
