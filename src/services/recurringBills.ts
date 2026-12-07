import type {
  RecurringBill,
  RecurringRenewal,
  RecurringRenewalHistory,
  RecurringRenewalStatus,
} from '../types/finance';
import { addMonthsClamped } from './financeRules';

function isDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && addMonthsClamped(value, 0) === value;
}

function isRenewal(value: unknown): value is RecurringRenewal {
  if (!value || typeof value !== 'object') return false;
  const { dueDate, amount, status } = value as Partial<RecurringRenewal>;
  return isDate(dueDate) && typeof amount === 'number' && Number.isFinite(amount) && (
    status === 'Pending' || status === 'Paid' || status === 'Unpaid' || status === 'Skipped'
  );
}

export function isRecurringRenewalHistory(value: unknown): value is RecurringRenewalHistory {
  if (!value || typeof value !== 'object') return false;
  const { anchorDate, renewals } = value as Partial<RecurringRenewalHistory>;
  return isDate(anchorDate) && Array.isArray(renewals) && renewals.every(isRenewal) &&
    new Set(renewals.map(({ dueDate }) => monthOf(dueDate))).size === renewals.length;
}

function monthOf(date: string): string {
  return date.slice(0, 7);
}

function monthsBetween(start: string, end: string): number {
  const [startYear, startMonth] = start.split('-').map(Number);
  const [endYear, endMonth] = end.split('-').map(Number);
  return (endYear - startYear) * 12 + endMonth - startMonth;
}

function frequencyMonths(bill: RecurringBill): number {
  if (bill.frequency === 'Yearly') return 12;
  return bill.frequency === 'Quarterly' ? 3 : 1;
}

function scheduleAnchor(bill: RecurringBill): string {
  const lastAnchor = bill.renewalHistory?.anchorDate;
  if (!lastAnchor) return bill.nextRenewalDate;
  if (!isDate(bill.nextRenewalDate)) return lastAnchor;

  const elapsed = monthsBetween(lastAnchor, bill.nextRenewalDate);
  // If the next date was edited, use the new schedule for unrecorded months.
  if (elapsed < 0 || addMonthsClamped(lastAnchor, elapsed) !== bill.nextRenewalDate) {
    return bill.nextRenewalDate;
  }
  return lastAnchor;
}

type BillRenewalForMonth = Omit<RecurringRenewal, 'status'> & {
  status: RecurringRenewalStatus | 'Unrecorded';
};

export function getRecurringBillRenewal(bill: RecurringBill, month: string): BillRenewalForMonth | undefined {
  if (bill.templateEnabled || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;

  const recorded = bill.renewalHistory?.renewals.find(({ dueDate }) => monthOf(dueDate) === month);
  if (recorded) return recorded;
  if (!isDate(bill.nextRenewalDate)) return;

  const elapsed = monthsBetween(bill.nextRenewalDate, month);
  if (elapsed % frequencyMonths(bill) !== 0) return;

  const anchor = scheduleAnchor(bill);
  return {
    dueDate: addMonthsClamped(anchor, monthsBetween(anchor, month)),
    amount: bill.amount,
    status: elapsed < 0 ? 'Unrecorded' : 'Pending',
  };
}

function nextUnrecordedDate(bill: RecurringBill, renewals: RecurringRenewal[], anchor: string): string {
  let dueDate = bill.nextRenewalDate;
  const recordedMonths = new Set(renewals.map((renewal) => monthOf(renewal.dueDate)));
  while (recordedMonths.has(monthOf(dueDate))) {
    dueDate = addMonthsClamped(anchor, monthsBetween(anchor, dueDate) + frequencyMonths(bill));
  }
  return dueDate;
}

export function setRecurringRenewalStatus(
  bill: RecurringBill,
  month: string,
  status: RecurringRenewalStatus
): RecurringBill {
  const renewal = getRecurringBillRenewal(bill, month);
  if (!renewal) throw new Error('This bill has no scheduled renewal in the selected month.');
  if (renewal.status === status) return bill;

  const anchorDate = scheduleAnchor(bill);
  const otherRenewals = bill.renewalHistory?.renewals.filter(({ dueDate }) => monthOf(dueDate) !== month) ?? [];
  const renewals = [...otherRenewals, { ...renewal, status }].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return {
    ...bill,
    nextRenewalDate: monthOf(bill.nextRenewalDate) === month
      ? nextUnrecordedDate(bill, renewals, anchorDate)
      : bill.nextRenewalDate,
    renewalHistory: { anchorDate, renewals },
  };
}

export function getOpenRecurringBillRenewals(bill: RecurringBill): RecurringRenewal[] {
  if (bill.templateEnabled) return [];

  const renewals = bill.renewalHistory?.renewals ?? [];
  const open = renewals.filter(({ status }) => status === 'Pending' || status === 'Unpaid');
  const next = nextUnrecordedDate(bill, renewals, scheduleAnchor(bill));
  if (isDate(next)) open.push({ dueDate: next, amount: bill.amount, status: 'Pending' });
  return open;
}
