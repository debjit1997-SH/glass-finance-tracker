export type FlowEntry = {
  id: string;
  date: string;
  description: string;
  kind: 'income' | 'expense';
  plannedCents: number;
  actualCents: number | null;
  revision?: string;
};

export type FlowMonth = {
  month: string;
  openingCents: number;
  openingRevision?: string;
  entries: FlowEntry[];
};

export const MAX_FLOW_DESCRIPTION = 160;
export const MAX_FLOW_CENTS = 99_999_999_999;

const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2,
});
const monthLabel = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export function flowMonthLabel(month: string): string {
  return monthLabel.format(new Date(month + '-01T00:00:00Z'));
}

export function formatFlowMoney(cents: number): string {
  return currency.format(cents / 100);
}

/** Convert a decimal rupee input to paise without rounding away user-entered digits. */
export function parseFlowAmount(input: string): number | null {
  const value = input.trim();
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return null;
  const [rupees, fraction = ''] = value.split('.');
  const cents = Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents <= MAX_FLOW_CENTS ? cents : null;
}

export function calculateFlow(plan: FlowMonth) {
  let incomeCents = 0;
  let expenseCents = 0;
  let receivedCents = 0;
  let paidCents = 0;
  let closingCents = plan.openingCents;
  const entries = [...plan.entries].sort((a, b) => a.date.localeCompare(b.date));
  const rows = entries.map((entry) => {
    const expected = entry.actualCents ?? entry.plannedCents;
    if (entry.kind === 'income') {
      incomeCents += entry.plannedCents;
      receivedCents += entry.actualCents ?? 0;
      closingCents += expected;
    } else {
      expenseCents += entry.plannedCents;
      paidCents += entry.actualCents ?? 0;
      closingCents -= expected;
    }
    return { ...entry, balanceCents: closingCents };
  });
  return {
    rows, incomeCents, expenseCents, receivedCents, paidCents,
    inHandCents: plan.openingCents + receivedCents - paidCents, closingCents,
  };
}
