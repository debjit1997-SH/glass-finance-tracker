import { useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { calculateFlow, flowMonthLabel, formatFlowMoney, type FlowMonth } from '../services/flowPlanner';
import './FlowStatement.css';

const statementDate = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  timeZone: 'UTC',
});

export function FlowStatement({ plan, onClose }: { plan: FlowMonth; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const month = flowMonthLabel(plan.month);
  const flow = calculateFlow(plan);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = document.activeElement;
    const title = document.title;
    document.title = `AuraFinance - ${month} cash flow`;
    document.documentElement.classList.add('flow-statement-open');
    dialog.showModal();
    return () => {
      dialog.close();
      document.documentElement.classList.remove('flow-statement-open');
      document.title = title;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [month]);

  return createPortal(
    <dialog
      ref={dialogRef}
      className="flow-statement"
      aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onClose(); }}
    >
      <div className="flow-statement-toolbar">
        <button type="button" className="glass-btn-secondary" onClick={onClose}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to planner
        </button>
        <span>Print preview · A4</span>
        <button type="button" className="glass-btn-primary" onClick={() => window.print()}>
          <Printer size={16} aria-hidden="true" /> Print / Save PDF
        </button>
      </div>
      <article className="flow-paper">
        <header className="flow-paper-masthead"><strong>AuraFinance</strong><span>Monthly statement</span></header>
        <div className="flow-paper-title">
          <span>Cash flow plan</span>
          <h1 id={titleId}>{month}</h1>
          <p>Personal income &amp; expense forecast</p>
        </div>
        <dl className="flow-paper-totals">
          <div><dt>Opening cash</dt><dd>{formatFlowMoney(plan.openingCents)}</dd></div>
          <div><dt>Planned income</dt><dd>{formatFlowMoney(flow.incomeCents)}</dd></div>
          <div><dt>Planned expenses</dt><dd>{formatFlowMoney(flow.expenseCents)}</dd></div>
          <div><dt>Actually spent</dt><dd>{formatFlowMoney(flow.paidCents)}</dd></div>
        </dl>
        <table className="flow-paper-ledger" aria-label={`Cash flow by date for ${month}`}>
          <thead><tr>
            <th scope="col">Date</th><th scope="col">Entry</th><th scope="col">Planned</th>
            <th scope="col">Actual</th><th scope="col">Expected balance</th>
          </tr></thead>
          <tbody>
            {flow.rows.length === 0 && <tr><td className="flow-paper-empty" colSpan={5}>No entries for this month.</td></tr>}
            {flow.rows.map(row => {
              const sign = row.kind === 'income' ? '+' : '−';
              return <tr key={row.id}>
                <td><time dateTime={row.date}>{statementDate.format(new Date(row.date))}</time></td>
                <th scope="row">{row.description}</th>
                <td data-label="Planned">{sign}{formatFlowMoney(row.plannedCents)}</td>
                <td data-label="Actual">{row.actualCents === null ? 'Pending' : sign + formatFlowMoney(row.actualCents)}</td>
                <td data-label="Expected balance">{formatFlowMoney(row.balanceCents)}</td>
              </tr>;
            })}
          </tbody>
        </table>
        <dl className="flow-paper-balances">
          <div><dt>Expected at month end</dt><dd>{formatFlowMoney(flow.closingCents)}</dd></div>
          <div><dt>In hand so far</dt><dd>{formatFlowMoney(flow.inHandCents)}</dd></div>
        </dl>
        <footer className="flow-paper-footer"><span>Flow Planner</span><span>Amounts in INR</span></footer>
      </article>
    </dialog>,
    document.body
  );
}
