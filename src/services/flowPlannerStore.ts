import {
  MAX_FLOW_CENTS,
  MAX_FLOW_DESCRIPTION,
  type FlowEntry,
  type FlowMonth,
} from './flowPlanner';

type ReadRequest =
  { action: 'readFlowMonth'; month: string } | { action: 'readFlowPlans' };
type WriteRequest =
  | {
      action: 'saveFlowOpening';
      month: string;
      openingCents: number;
      expectedRevision?: string;
    }
  | {
      action: 'saveFlowEntry';
      entry: Omit<FlowEntry, 'revision'>;
      expectedRevision?: string;
    }
  | { action: 'deleteFlowEntry'; id: string; expectedRevision: string };

type PlannerResponse = {
  success?: boolean;
  data?: unknown;
  id?: string;
  revision?: string;
  archived?: boolean;
  code?: string;
  error?: string;
};

const pendingMonthWrites = new Map<string, Set<Promise<PlannerResponse>>>();

export class FlowPlannerError extends Error {
  constructor(
    message: string,
    public readonly code: string,
  ) {
    super(message);
    this.name = 'FlowPlannerError';
  }
}

function unconfirmedSave() {
  return new FlowPlannerError(
    'The planner save could not be confirmed. Refresh the month before trying again.',
    'UNCERTAIN',
  );
}

async function requestFlowPlan(
  request: ReadRequest | WriteRequest,
  writing = false,
): Promise<PlannerResponse> {
  if (writing && import.meta.env?.VITE_ENABLE_UPGRADE_WRITES !== 'true') {
    throw new FlowPlannerError(
      'Flow Planner is read-only while saving is disabled.',
      'READ_ONLY',
    );
  }

  let response: Response;
  let result: PlannerResponse | null;
  try {
    response = await fetch('/api/sheets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(writing ? 32_000 : 55_000),
    });
    result = await response.json();
  } catch {
    if (writing) throw unconfirmedSave();
    throw new FlowPlannerError(
      'Could not load Flow Planner. Refresh the month to try again.',
      'REQUEST_FAILED',
    );
  }

  if (response.status === 401)
    throw new FlowPlannerError(
      'Sign in again to access Flow Planner.',
      'AUTH_REQUIRED',
    );
  const message = typeof result?.error === 'string' ? result.error : '';
  if (/unknown (?:action|table|mutation operation)/i.test(message)) {
    throw new FlowPlannerError(
      'Update the Apps Script deployment to use Flow Planner, then refresh.',
      'UPDATE_REQUIRED',
    );
  }
  if (writing && (
    response.status === 502 ||
    (response.status === 409 && !result?.code) ||
    result?.code === 'UNCERTAIN'
  ))
    throw unconfirmedSave();
  if (!response.ok || result?.success !== true) {
    throw new FlowPlannerError(
      message || 'The Flow Planner request could not be confirmed.',
      typeof result?.code === 'string' ? result.code : 'REQUEST_FAILED',
    );
  }
  return result;
}

function isMoney(value: unknown, minimum: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= minimum &&
    value <= MAX_FLOW_CENTS
  );
}

function isRevision(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isEntry(value: unknown, month: string): value is FlowEntry {
  if (!value || typeof value !== 'object') return false;
  const { id, date, description, kind, plannedCents, actualCents, revision } =
    value as Partial<FlowEntry>;
  return (
    typeof id === 'string' &&
    /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,179}$/.test(id) &&
    !id.startsWith('opening-') &&
    typeof date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    date.slice(0, 7) === month &&
    typeof description === 'string' &&
    description.trim().length > 0 &&
    description.length <= MAX_FLOW_DESCRIPTION &&
    (kind === 'income' || kind === 'expense') &&
    isMoney(plannedCents, 1) &&
    (actualCents === null || isMoney(actualCents, 0)) &&
    isRevision(revision)
  );
}

function isMonthPlan(value: unknown): value is FlowMonth {
  if (!value || typeof value !== 'object') return false;
  const { month, openingCents, openingRevision, entries } =
    value as Partial<FlowMonth>;
  return (
    typeof month === 'string' &&
    /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(month) &&
    isMoney(openingCents, 0) &&
    (openingRevision === undefined
      ? openingCents === 0
      : isRevision(openingRevision)) &&
    Array.isArray(entries) &&
    entries.every((entry) => isEntry(entry, month)) &&
    new Set(entries.map((entry) => entry.id)).size === entries.length
  );
}

function invalidPlan() {
  return new FlowPlannerError(
    'Google Sheets returned incomplete Flow Planner records. Refresh and try again.',
    'INVALID_RESPONSE',
  );
}

export async function readFlowMonth(month: string): Promise<FlowMonth> {
  // Reopening a month during a save should read the settled version.
  const pending = pendingMonthWrites.get(month);
  if (pending) await Promise.allSettled(pending);
  const { data } = await requestFlowPlan({ action: 'readFlowMonth', month });
  if (!isMonthPlan(data) || data.month !== month) throw invalidPlan();
  return data;
}

export async function readAllFlowPlans(): Promise<FlowMonth[]> {
  const { data } = await requestFlowPlan({ action: 'readFlowPlans' });
  if (
    !Array.isArray(data) ||
    !data.every(isMonthPlan) ||
    new Set(data.map((plan) => plan.month)).size !== data.length
  ) {
    throw invalidPlan();
  }
  return data;
}

async function savePlanRecord(
  request: WriteRequest,
  id: string,
  month: string,
): Promise<FlowMonth | null> {
  const pending = requestFlowPlan(request, true);
  const writes = pendingMonthWrites.get(month) ?? new Set<Promise<PlannerResponse>>();
  writes.add(pending);
  pendingMonthWrites.set(month, writes);
  try {
    const result = await pending;
    if (result.id !== id || !isRevision(result.revision)) throw unconfirmedSave();

    const { data } = result;
    // Older deployments confirm the record without returning a month snapshot.
    if (!isMonthPlan(data) || data.month !== month) return null;
    if (request.action === 'saveFlowOpening') {
      return data.openingRevision === result.revision && data.openingCents === request.openingCents
        ? data
        : null;
    }
    const entry = data.entries.find((item) => item.id === id);
    if (request.action === 'deleteFlowEntry') {
      return result.archived === true && !entry ? data : null;
    }
    return entry?.revision === result.revision ? data : null;
  } finally {
    writes.delete(pending);
    if (writes.size === 0) pendingMonthWrites.delete(month);
  }
}

export function saveFlowOpening(
  month: string,
  openingCents: number,
  revision?: string,
): Promise<FlowMonth | null> {
  return savePlanRecord(
    {
      action: 'saveFlowOpening',
      month,
      openingCents,
      expectedRevision: revision,
    },
    `opening-${month}`,
    month,
  );
}

export function saveFlowEntry({
  revision,
  id,
  date,
  description,
  kind,
  plannedCents,
  actualCents,
}: FlowEntry): Promise<FlowMonth | null> {
  const entry = { id, date, description, kind, plannedCents, actualCents };
  return savePlanRecord(
    { action: 'saveFlowEntry', entry, expectedRevision: revision },
    id,
    date.slice(0, 7),
  );
}

export async function deleteFlowEntry({
  id,
  date,
  revision,
}: FlowEntry): Promise<FlowMonth | null> {
  if (!revision)
    throw new FlowPlannerError(
      'Refresh the month to confirm the entry before deleting it.',
      'CONFLICT',
    );
  return savePlanRecord(
    { action: 'deleteFlowEntry', id, expectedRevision: revision },
    id,
    date.slice(0, 7),
  );
}
