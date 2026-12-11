import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Pencil, Plus, Printer, RefreshCw, Trash2 } from 'lucide-react';
import { FlowStatement } from '../components/FlowStatement';
import { useFinance } from '../context/FinanceContext';
import {
  calculateFlow,
  flowMonthLabel,
  formatFlowMoney,
  MAX_FLOW_CENTS,
  MAX_FLOW_DESCRIPTION,
  parseFlowAmount,
  type FlowEntry,
  type FlowMonth,
} from '../services/flowPlanner';
import {
  deleteFlowEntry,
  FlowPlannerError,
  readFlowMonth,
  saveFlowEntry,
  saveFlowOpening,
} from '../services/flowPlannerStore';
import './flow-planner.css';

type LoadStatus = 'loading' | 'ready' | 'error';

type EntryEditor = {
  type: 'entry';
  isNew: boolean;
  id: string;
  date: string;
  description: string;
  kind: FlowEntry['kind'];
  planned: string;
};

type Editor =
  | EntryEditor
  | { type: 'actual'; id: string; amount: string }
  | { type: 'remove'; id: string };

type Change =
  | { type: 'opening'; cents: number; revision?: string }
  | { type: 'entry'; entry: FlowEntry }
  | { type: 'delete'; entry: FlowEntry };

const dateLabel = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  timeZone: 'UTC',
});
const maxRupees = MAX_FLOW_CENTS / 100;

function moneyInput(cents: number): string {
  return (cents / 100).toString();
}

function signedMoney(cents: number, kind: FlowEntry['kind']): string {
  const sign = cents === 0 ? '' : kind === 'income' ? '+' : '−';
  return sign + formatFlowMoney(cents);
}

function monthLastDay(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return `${month}-${lastDay}`;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function needsLatestPlan(error: unknown): boolean {
  return error instanceof FlowPlannerError &&
    (error.code === 'CONFLICT' || error.code === 'UNCERTAIN');
}

function includesChange(plan: FlowMonth, change: Change): boolean {
  if (change.type === 'opening') return plan.openingCents === change.cents;

  const updated = plan.entries.find((entry) => entry.id === change.entry.id);
  if (change.type === 'delete') return !updated;
  return Boolean(
    updated &&
      updated.date === change.entry.date &&
      updated.description === change.entry.description &&
      updated.kind === change.entry.kind &&
      updated.plannedCents === change.entry.plannedCents &&
      updated.actualCents === change.entry.actualCents
  );
}

function commitChange(month: string, change: Change): Promise<FlowMonth | null> {
  switch (change.type) {
    case 'opening':
      return saveFlowOpening(month, change.cents, change.revision);
    case 'entry':
      return saveFlowEntry(change.entry);
    case 'delete':
      return deleteFlowEntry(change.entry);
  }
}

export function FlowPlannerPage() {
  const { selectedMonth } = useFinance();
  return <FlowPlannerMonth key={selectedMonth} month={selectedMonth} />;
}

function FlowPlannerMonth({ month }: { month: string }) {
  const [plan, setPlan] = useState<FlowMonth | null>(null);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [writeError, setWriteError] = useState('');
  const [openingDraft, setOpeningDraft] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [showStatement, setShowStatement] = useState(false);
  const generation = useRef(0);
  const mounted = useRef(false);
  const saveInProgress = useRef(false);
  const editorOpener = useRef<HTMLButtonElement | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  const loadPlan = useCallback(async () => {
    const request = ++generation.current;
    try {
      const nextPlan = await readFlowMonth(month);
      if (request !== generation.current) return null;
      if (nextPlan.month !== month) throw new Error('The saved plan belongs to a different month.');
      setPlan(nextPlan);
      setLoadError('');
      setLoadStatus('ready');
      return nextPlan;
    } catch (error) {
      if (request !== generation.current) return null;
      setLoadError(errorMessage(error, 'Could not load this plan.'));
      setLoadStatus('error');
      return null;
    }
  }, [month]);

  useEffect(() => {
    mounted.current = true;
    const initialLoad = ++generation.current;
    queueMicrotask(() => {
      if (initialLoad === generation.current) void loadPlan();
    });
    return () => {
      mounted.current = false;
      generation.current += 1;
    };
  }, [loadPlan]);

  const reloadPlan = () => {
    setLoadStatus('loading');
    setLoadError('');
    return loadPlan();
  };

  const openEditor = (value: Editor, opener: HTMLButtonElement) => {
    editorOpener.current = opener;
    setEditor(value);
    setWriteError('');
    setNotice('');
  };

  const closeEditor = () => {
    setEditor(null);
    const opener = editorOpener.current;
    window.requestAnimationFrame(() => {
      const focusTarget = opener?.isConnected ? opener : addButton.current;
      focusTarget?.focus({ preventScroll: true });
    });
  };

  const saveChange = async (change: Change, afterSave: () => void) => {
    if (saveInProgress.current || loadStatus !== 'ready') return;
    const request = ++generation.current;
    saveInProgress.current = true;
    setSaving(true);
    setWriteError('');
    setNotice('');

    try {
      const savedPlan = await commitChange(month, change);
      if (!mounted.current) return;
      if (savedPlan && request === generation.current) {
        setPlan(savedPlan);
        afterSave();
        return;
      }
      const latest = await reloadPlan();
      if (!mounted.current) return;
      afterSave();
      if (!latest) {
        setNotice('The change was saved. Reload the plan to see the updated amounts.');
      }
    } catch (error) {
      if (!mounted.current) return;
      const message = errorMessage(error, 'Could not save this change.');

      if (!needsLatestPlan(error)) {
        setWriteError(message);
        return;
      }

      const latest = await reloadPlan();
      if (!mounted.current) return;
      if (latest && includesChange(latest, change)) {
        afterSave();
        setNotice('Your change is saved.');
      } else {
        setWriteError(latest ? `${message} The latest plan is loaded for review.` : message);
      }
    } finally {
      saveInProgress.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const summary = plan && calculateFlow(plan);
  const isBusy = saving || loadStatus === 'loading';
  const canEdit = !saving && loadStatus === 'ready';
  const canOpenEditor = canEdit && !editor;
  const openingValue = openingDraft ?? moneyInput(plan?.openingCents ?? 0);
  const openingCents = parseFlowAmount(openingValue);
  const openingChanged = Boolean(plan && openingDraft !== null && openingCents !== plan.openingCents);
  const existing = editor && plan?.entries.find((entry) => entry.id === editor.id);
  const editorNeedsExisting = editor && (editor.type !== 'entry' || !editor.isNew);
  const missingEntry = Boolean(editorNeedsExisting && !existing);
  const monthLabel = flowMonthLabel(month);

  const saveOpening = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!plan || openingCents === null || !openingChanged) return;
    void saveChange(
      { type: 'opening', cents: openingCents, revision: plan.openingRevision },
      () => setOpeningDraft(null)
    );
  };

  const savePlanned = (event: FormEvent<HTMLFormElement>, draft: EntryEditor) => {
    event.preventDefault();
    const plannedCents = parseFlowAmount(draft.planned);
    const description = draft.description.trim();
    if (
      plannedCents === null ||
      plannedCents < 1 ||
      !description ||
      description.length > MAX_FLOW_DESCRIPTION ||
      !draft.date.startsWith(`${month}-`) ||
      (!draft.isNew && !existing)
    ) {
      setWriteError('Enter a date in this month, a description and a planned amount greater than zero.');
      return;
    }
    void saveChange(
      {
        type: 'entry',
        entry: {
          id: draft.id,
          date: draft.date,
          description,
          kind: draft.kind,
          plannedCents,
          actualCents: existing?.actualCents ?? null,
          revision: existing?.revision,
        },
      },
      closeEditor
    );
  };

  const saveActual = (amount: number | null) => {
    if (!existing) return;
    void saveChange(
      { type: 'entry', entry: { ...existing, actualCents: amount } },
      closeEditor
    );
  };

  return (
    <div className="flow-planner">
      <section className="flow-planner-screen" aria-labelledby="flow-planner-title" aria-busy={isBusy}>
        <div className="flow-planner-intro">
          <div>
            <p className="flow-planner-overline">Monthly cash flow</p>
            <h1 id="flow-planner-title">Flow Planner</h1>
          </div>
          <div className="flow-planner-tools">
            <button
              type="button"
              className="flow-planner-button glass-btn-secondary"
              disabled={isBusy || Boolean(editor) || openingChanged}
              onClick={() => {
                setWriteError('');
                setNotice('');
                void reloadPlan();
              }}
            >
              <RefreshCw size={15} aria-hidden="true" /> Refresh plan
            </button>
            <button
              type="button"
              className="flow-planner-button glass-btn-secondary"
              disabled={!plan || isBusy || loadStatus !== 'ready'}
              onClick={() => setShowStatement(true)}
            >
              <Printer size={15} aria-hidden="true" /> Print preview
            </button>
          </div>
        </div>

        {!plan && loadStatus === 'loading' && (
          <p role="status" className="flow-planner-message">Loading the plan for {monthLabel}…</p>
        )}
        {loadError && (
          <div className="flow-planner-message flow-planner-message-error">
            <p role="alert">{loadError}</p>
            <button
              type="button"
              className="flow-planner-button glass-btn-secondary"
              disabled={isBusy}
              onClick={() => void reloadPlan()}
            >
              Reload plan
            </button>
          </div>
        )}
        {notice && <p role="status" className="flow-planner-message">{notice}</p>}

        {plan && summary && (
          <>
            <div className="flow-planner-hero">
              <div>
                <p className="flow-planner-overline">Expected at month end</p>
                <strong className="flow-planner-closing">{formatFlowMoney(summary.closingCents)}</strong>
                <p className="flow-planner-secondary">In hand so far · {formatFlowMoney(summary.inHandCents)}</p>
              </div>
              <form className="flow-planner-opening" onSubmit={saveOpening}>
                <label>
                  Opening cash in hand (₹)
                  <input
                    className="glass-input"
                    type="number"
                    min="0"
                    max={maxRupees}
                    step=".01"
                    required
                    value={openingValue}
                    onChange={(event) => setOpeningDraft(event.target.value)}
                    disabled={!canEdit}
                  />
                </label>
                {openingChanged && (
                  <>
                    <p className="flow-planner-opening-saved">Saved opening {formatFlowMoney(plan.openingCents)}</p>
                    <div className="flow-planner-actions">
                      <button
                        type="button"
                        className="flow-planner-button glass-btn-secondary"
                        onClick={() => setOpeningDraft(null)}
                        disabled={isBusy}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="flow-planner-button glass-btn-primary"
                        disabled={!canEdit || openingCents === null}
                      >
                        Save opening
                      </button>
                    </div>
                  </>
                )}
              </form>
            </div>

            <dl className="flow-planner-totals">
              <div className="flow-planner-total">
                <dt>Planned income</dt>
                <dd>
                  <strong>{formatFlowMoney(summary.incomeCents)}</strong>
                  <small>{formatFlowMoney(summary.receivedCents)} received</small>
                </dd>
              </div>
              <div className="flow-planner-total">
                <dt>Planned expenses</dt>
                <dd>
                  <strong>{formatFlowMoney(summary.expenseCents)}</strong>
                  <small>{formatFlowMoney(summary.paidCents)} paid</small>
                </dd>
              </div>
            </dl>

            <div className="flow-planner-section-head">
              <h2 id="flow-ledger-title">Cash flow by date</h2>
              <button
                type="button"
                ref={addButton}
                className="flow-planner-button glass-btn-primary"
                disabled={!canOpenEditor}
                onClick={(event) => openEditor({
                  type: 'entry',
                  isNew: true,
                  id: crypto.randomUUID(),
                  date: `${month}-01`,
                  kind: 'expense',
                  description: '',
                  planned: '',
                }, event.currentTarget)}
              >
                <Plus size={16} aria-hidden="true" /> Add entry
              </button>
            </div>

            {writeError && <p role="alert" className="flow-planner-message flow-planner-message-error">{writeError}</p>}

            {missingEntry && (
              <div className="flow-planner-message flow-planner-message-error">
                <p role="alert">This entry is no longer in the latest plan.</p>
                {editor?.type !== 'entry' && (
                  <button type="button" className="flow-planner-button glass-btn-secondary" onClick={closeEditor}>
                    Cancel
                  </button>
                )}
              </div>
            )}

            {editor?.type === 'entry' && (
              <form className="flow-planner-editor" onSubmit={(event) => savePlanned(event, editor)}>
                <h3>{editor.isNew ? 'Add entry' : 'Edit entry'}</h3>
                <div className="flow-planner-fields">
                  <label>
                    Date
                    <input
                      className="glass-input"
                      type="date"
                      min={`${month}-01`}
                      max={monthLastDay(month)}
                      required
                      value={editor.date}
                      disabled={isBusy}
                      onChange={(event) => setEditor({ ...editor, date: event.target.value })}
                    />
                  </label>
                  <label>
                    Type
                    <select
                      className="glass-input"
                      value={editor.kind}
                      disabled={isBusy}
                      onChange={(event) => setEditor({ ...editor, kind: event.target.value as FlowEntry['kind'] })}
                    >
                      <option value="expense">Expense</option>
                      <option value="income">Income</option>
                    </select>
                  </label>
                  <label>
                    Description
                    <input
                      className="glass-input"
                      type="text"
                      value={editor.description}
                      maxLength={MAX_FLOW_DESCRIPTION}
                      placeholder="e.g. Internet bill"
                      disabled={isBusy}
                      onChange={(event) => setEditor({ ...editor, description: event.target.value })}
                      required
                      autoFocus
                    />
                  </label>
                  <label>
                    Planned (₹)
                    <input
                      className="glass-input"
                      type="number"
                      min=".01"
                      max={maxRupees}
                      step=".01"
                      required
                      value={editor.planned}
                      disabled={isBusy}
                      onChange={(event) => setEditor({ ...editor, planned: event.target.value })}
                    />
                  </label>
                </div>
                <div className="flow-planner-actions">
                  <button type="button" className="flow-planner-button glass-btn-secondary" disabled={isBusy} onClick={closeEditor}>
                    Cancel
                  </button>
                  <button type="submit" className="flow-planner-button glass-btn-primary" disabled={!canEdit || missingEntry}>
                    {editor.isNew ? 'Add to plan' : 'Save changes'}
                  </button>
                </div>
              </form>
            )}

            {editor?.type === 'actual' && existing && (
              <form
                className="flow-planner-editor"
                onSubmit={(event) => {
                  event.preventDefault();
                  const amount = parseFlowAmount(editor.amount);
                  if (amount === null) {
                    setWriteError('Enter an actual amount of ₹0 or more with up to two decimal places.');
                    return;
                  }
                  saveActual(amount);
                }}
              >
                <h3>{existing.kind === 'income' ? 'Amount received' : 'Amount paid'} · {existing.description}</h3>
                <label className="flow-planner-actual-field">
                  Actual amount (₹)
                  <input
                    className="glass-input"
                    type="number"
                    min="0"
                    max={maxRupees}
                    step=".01"
                    value={editor.amount}
                    disabled={isBusy}
                    onChange={(event) => setEditor({ ...editor, amount: event.target.value })}
                    required
                    autoFocus
                  />
                </label>
                <div className="flow-planner-actions">
                  {existing.actualCents !== null && (
                    <button type="button" className="flow-planner-button glass-btn-secondary" disabled={!canEdit} onClick={() => saveActual(null)}>
                      Set pending
                    </button>
                  )}
                  <button type="button" className="flow-planner-button glass-btn-secondary" disabled={isBusy} onClick={closeEditor}>
                    Cancel
                  </button>
                  <button type="submit" className="flow-planner-button glass-btn-primary" disabled={!canEdit}>
                    Save actual
                  </button>
                </div>
              </form>
            )}

            {editor?.type === 'remove' && existing && (
              <div className="flow-planner-editor">
                <h3>Remove {existing.description}?</h3>
                <p className="flow-planner-secondary">This removes the entry from this monthly plan.</p>
                <div className="flow-planner-actions">
                  <button type="button" className="flow-planner-button glass-btn-secondary" disabled={isBusy} onClick={closeEditor} autoFocus>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="flow-planner-button flow-planner-remove"
                    disabled={!canEdit}
                    onClick={() => void saveChange({ type: 'delete', entry: existing }, closeEditor)}
                  >
                    Remove entry
                  </button>
                </div>
              </div>
            )}

            {summary.rows.length ? (
              <table className="flow-planner-ledger" role="table" aria-labelledby="flow-ledger-title">
                <thead role="rowgroup">
                  <tr role="row">
                    <th scope="col">Date</th>
                    <th scope="col">Entry</th>
                    <th scope="col">Planned</th>
                    <th scope="col">Actual</th>
                    <th scope="col">Expected balance</th>
                    <th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {summary.rows.map((row) => (
                    <tr key={row.id} role="row">
                      <td className="flow-planner-day">
                        <time dateTime={row.date}>{dateLabel.format(new Date(`${row.date}T00:00:00Z`))}</time>
                      </td>
                      <td className="flow-planner-entry-name">{row.description}</td>
                      <td className={`flow-planner-planned ${row.kind === 'income' ? 'flow-planner-income' : ''}`}>
                        {signedMoney(row.plannedCents, row.kind)}
                      </td>
                      <td className="flow-planner-actual">
                        <div className="flow-planner-actual-cell">
                          <span className="flow-planner-status">
                            {row.actualCents === null ? 'Pending' : row.kind === 'income' ? 'Received' : 'Paid'}
                          </span>
                          <button
                            type="button"
                            className="flow-planner-row-button glass-btn-secondary"
                            aria-label={`${row.actualCents === null ? 'Record' : 'Edit'} actual for ${row.description}`}
                            disabled={!canOpenEditor}
                            onClick={(event) => openEditor({
                              type: 'actual',
                              id: row.id,
                              amount: moneyInput(row.actualCents ?? row.plannedCents),
                            }, event.currentTarget)}
                          >
                            {row.actualCents === null ? 'Record actual' : signedMoney(row.actualCents, row.kind)}
                          </button>
                        </div>
                      </td>
                      <td className="flow-planner-balance">{formatFlowMoney(row.balanceCents)}</td>
                      <td className="flow-planner-row-actions">
                        <button
                          type="button"
                          className="flow-planner-icon-button"
                          aria-label={`Edit ${row.description}`}
                          disabled={!canOpenEditor}
                          onClick={(event) => openEditor({
                            type: 'entry',
                            isNew: false,
                            id: row.id,
                            date: row.date,
                            description: row.description,
                            kind: row.kind,
                            planned: moneyInput(row.plannedCents),
                          }, event.currentTarget)}
                        >
                          <Pencil size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="flow-planner-icon-button flow-planner-remove-icon"
                          aria-label={`Remove ${row.description}`}
                          disabled={!canOpenEditor}
                          onClick={(event) => openEditor({ type: 'remove', id: row.id }, event.currentTarget)}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="flow-planner-empty">Your month is ready. Add the first income or expense above.</p>
            )}
          </>
        )}
      </section>

      {plan && showStatement && <FlowStatement plan={plan} onClose={() => setShowStatement(false)} />}
    </div>
  );
}
