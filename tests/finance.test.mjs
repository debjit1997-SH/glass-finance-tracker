import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

// Load only pure/services modules. All external requests are mocked; never reach Google.
const sourceRoot = path.resolve('src');
function moduleURL(file, enabled = true) {
  const filename = path.resolve(sourceRoot, file);
  let code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  code = code.replaceAll(
    'import.meta.env',
    JSON.stringify({ VITE_ENABLE_UPGRADE_WRITES: enabled ? 'true' : 'false' })
  );
  code = code.replace(
    /from ['"](\.[^'"]+)['"]/g,
    (_, relative) =>
      `from '${moduleURL(path.relative(sourceRoot, path.resolve(path.dirname(filename), relative + '.ts')), enabled)}'`
  );
  return 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
}
const rules = await import(moduleURL('services/financeRules.ts'));
const renewals = await import(moduleURL('services/recurringBills.ts'));
const sheetNotes = await import(moduleURL('services/sheetNotes.ts'));
const calc = await import(moduleURL('services/calculations.ts'));
const flow = await import(moduleURL('services/flowPlanner.ts'));
const db = await import(moduleURL('services/db.ts'));
const locked = await import(moduleURL('services/db.ts', false));
const memory = new Map();
global.localStorage = {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => memory.set(k, v),
  removeItem: (k) => memory.delete(k),
};
global.fetch = async () => {
  throw new Error('Unexpected network request blocked by test');
};
const response = (data) => ({
  ok: true,
  status: 200,
  text: async () => (typeof data === 'string' ? data : JSON.stringify(data)),
});
const confirmedSave = (row, revision) => response({
  success: true,
  id: row.id,
  row: { ...row, _revision: revision },
  revision,
});
const baseBill = {
  id: 'ccb-test',
  cardId: 'cc-test',
  billingMonth: '2026-01',
  statementDate: '2026-01-17',
  paymentDueDate: '2026-02-07',
  billAmount: 12000,
  amountPaid: 0,
  paymentDateActual: '',
  status: 'Pending',
};
const loan = {
  id: 'l1',
  loanName: 'Example',
  lender: 'Example',
  monthlyAmount: 1000,
  outstandingPrincipal: 10000,
  interestRate: 8,
  dueDate: '2026-01-17',
  startDate: '2026-01-17',
  accountId: 'a',
  status: 'Pending',
  totalInstallments: 12,
};

test('17th bill is due on 7th of following month, including year rollover', () => {
  assert.equal(rules.billDueDate('2026-11-17', 7), '2026-12-07');
  assert.equal(rules.billDueDate('2026-12-17', 7), '2027-01-07');
  assert.equal(rules.billDueDate('2026-01-17', 31), '2026-02-28');
});
test('partial payments accumulate and preserve history', () => {
  const first = rules.applyBillPayment(baseBill, 5000, '2026-02-01');
  const second = rules.applyBillPayment(first, 7000, '2026-02-05');
  assert.equal(first.status, 'Partial');
  assert.equal(second.amountPaid, 12000);
  assert.equal(second.payments.length, 2);
  assert.equal(rules.billStatus(second), 'Paid on time');
  assert.equal(baseBill.amountPaid, 0);
  assert.throws(() => rules.applyBillPayment(second, 1, '2026-02-05'));
});
test('late completion remains late when an earlier partial payment is added later', () => {
  const first = rules.applyBillPayment(baseBill, 5000, '2026-02-09');
  const second = rules.applyBillPayment(first, 7000, '2026-02-01');
  assert.equal(rules.billStatus(second), 'Paid late');
});
test('quarterly and month-end renewals clamp correctly', () => {
  assert.equal(rules.addMonthsClamped('2026-01-31', 1), '2026-02-28');
  assert.equal(rules.addMonthsClamped('2026-11-30', 3), '2027-02-28');
});

const recurringBill = {
  id: 'subscription',
  name: 'Internet',
  amount: 500,
  frequency: 'Monthly',
  nextRenewalDate: '2026-01-31',
  category: 'Utilities',
  accountId: 'a',
  notes: '  Original note\nwith line breaks.  ',
};

test('unpaid recurring renewals remain due across months and can be corrected', () => {
  const unpaid = renewals.setRecurringRenewalStatus(recurringBill, '2026-01', 'Unpaid');
  assert.equal(unpaid.nextRenewalDate, '2026-02-28');
  assert.equal(renewals.setRecurringRenewalStatus(unpaid, '2026-01', 'Unpaid'), unpaid);
  const skipped = renewals.setRecurringRenewalStatus(unpaid, '2026-02', 'Skipped');
  assert.equal(skipped.nextRenewalDate, '2026-03-31');
  const restored = renewals.setRecurringRenewalStatus(skipped, '2026-02', 'Pending');
  const dues = (bill) => calc.getDueSoonItems([], [], [bill], [], '2026-02-28');
  assert.deepEqual(dues(skipped).map(({ dueDate }) => dueDate), ['2026-01-31']);
  assert.deepEqual(dues(restored).map(({ dueDate }) => dueDate), ['2026-01-31', '2026-02-28']);
  const paid = renewals.setRecurringRenewalStatus(restored, '2026-01', 'Paid');
  assert.deepEqual(dues(paid).map(({ dueDate }) => dueDate), ['2026-02-28']);
  assert.equal(renewals.getRecurringBillRenewal(paid, '2026-01').status, 'Paid');
  assert.equal(paid.nextRenewalDate, '2026-03-31');
});

test('legacy months can be explicitly recorded without changing future schedule', () => {
  const quarterly = { ...recurringBill, frequency: 'Quarterly' };
  assert.equal(renewals.getRecurringBillRenewal(quarterly, '2025-10').status, 'Unrecorded');
  assert.equal(renewals.getRecurringBillRenewal(quarterly, '2025-12'), undefined);
  assert.deepEqual(calc.getDueSoonItems([], [], [quarterly], [], '2025-10-31'), []);
  const late = renewals.setRecurringRenewalStatus(quarterly, '2025-10', 'Unpaid');
  assert.equal(late.nextRenewalDate, '2026-01-31');
  assert.equal(calc.getDueSoonItems([], [], [late], [], '2025-10-31')[0].dueDate, '2025-10-31');
  assert.throws(() => renewals.setRecurringRenewalStatus(quarterly, '2025-12', 'Unpaid'), /no scheduled renewal/);
  assert.equal(renewals.getRecurringBillRenewal({ ...quarterly, templateEnabled: true }, '2026-01'), undefined);
});

test('marking a future renewal preserves earlier pending months and stored amounts', () => {
  const skipped = renewals.setRecurringRenewalStatus(recurringBill, '2026-02', 'Skipped');
  assert.equal(skipped.nextRenewalDate, '2026-01-31');
  const paid = renewals.setRecurringRenewalStatus({ ...skipped, amount: 600 }, '2026-01', 'Paid');
  assert.equal(paid.nextRenewalDate, '2026-03-31');
  assert.equal(renewals.getRecurringBillRenewal(paid, '2026-02').amount, 500);
  assert.equal(renewals.getRecurringBillRenewal(paid, '2026-03').amount, 600);
});

test('versioned Sheet Notes preserve legacy text and reject unrelated or malformed metadata', () => {
  const validate = renewals.isRecurringRenewalHistory;
  const scope = 'recurring-bill';
  const id = recurringBill.id;
  const history = renewals.setRecurringRenewalStatus(recurringBill, '2026-01', 'Unpaid').renewalHistory;
  const original = recurringBill.notes + '\n\n[AuraFinance Notes Metadata]\n{broken';
  assert.equal(sheetNotes.encodeSheetNote(original, scope, id), original);
  assert.deepEqual(sheetNotes.decodeSheetNote(original, scope, id, validate), { notes: original });
  const encoded = sheetNotes.encodeSheetNote(original, scope, id, history);
  assert.deepEqual(sheetNotes.decodeSheetNote(encoded, scope, id, validate), { notes: original, metadata: history });
  assert.deepEqual(sheetNotes.decodeSheetNote(encoded, scope, 'other-bill', validate), { notes: encoded });
  assert.deepEqual(sheetNotes.decodeSheetNote(encoded, 'goal-transfer', id, validate), { notes: encoded });
  const invalidStatus = encoded.replace('"Unpaid"', '"Unexpected"');
  assert.deepEqual(sheetNotes.decodeSheetNote(invalidStatus, scope, id, validate), { notes: invalidStatus });
  const newerVersion = encoded.replace('"version":1', '"version":2');
  assert.deepEqual(sheetNotes.decodeSheetNote(newerVersion, scope, id, validate), { notes: newerVersion });
  assert.throws(() => sheetNotes.encodeSheetNote('x'.repeat(50_000), scope, id, history), /50,000 characters/);
});

test('a recurring status writes only the existing Notes field when the next date is already advanced', async () => {
  let row = {
    id: recurringBill.id,
    Name: recurringBill.name,
    Amount: recurringBill.amount,
    Frequency: 'Monthly',
    NextRenewalDate: '2026-02-28',
    Notes: recurringBill.notes,
    CustomColumn: 'Keep this value',
    _revision: 'before-status',
  };
  const updates = [];
  let reads = 0;
  global.fetch = async (_, options) => {
    if (options.method === 'GET') {
      reads++;
      return response([row]);
    }
    const update = JSON.parse(options.body);
    updates.push(update);
    row = { ...row, ...update.row, _revision: 'after-status' };
    return confirmedSave(row, row._revision);
  };

  const [legacy] = await db.getAllFromStore('recurringBills');
  const updated = renewals.setRecurringRenewalStatus(legacy, '2026-01', 'Unpaid');
  const saved = await db.putItemInStore('recurringBills', updated);
  assert.equal(reads, 1);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].sheet, 'Recurring Bills');
  assert.equal(updates[0].expectedRevision, 'before-status');
  assert.equal(updates[0].action, 'update');
  assert.deepEqual(Object.keys(updates[0].row).sort(), ['Notes', 'id']);
  assert.equal(row.CustomColumn, 'Keep this value');
  assert.equal(saved.notes, recurringBill.notes);
  assert.equal(saved.nextRenewalDate, '2026-02-28');
  const [loaded] = await db.getAllFromStore('recurringBills');
  assert.equal(renewals.getRecurringBillRenewal(loaded, '2026-01').status, 'Unpaid');
});
test('foreclosure removes future dues but preserves paid installments and past months', () => {
  const closed = {
    ...loan,
    lifecycle: 'Closed',
    closureDate: '2026-03-10',
    settlementAmount: 8000,
  };
  assert.equal(calc.getMonthlyEmiInstances([closed], [], '2026-04').length, 0);
  assert.equal(calc.getMonthlyEmiInstances([closed], [], '2026-02').length, 1);
  const payment = {
    id: 'p',
    loanId: 'l1',
    month: '2026-03',
    dueDate: '2026-03-17',
    amount: 1000,
    status: 'Paid',
    paidAmount: 1000,
    accountId: 'a',
  };
  assert.equal(
    calc.getMonthlyEmiInstances([closed], [payment], '2026-03')[0].status,
    'Paid'
  );
  assert.equal(rules.outstandingPrincipal(closed), 0);
  assert.equal(closed.outstandingPrincipal, 10000);
});
test('part payment revised EMI does not rewrite earlier monthly schedule', () => {
  const revised = {
    ...loan,
    monthlyAmount: 800,
    totalInstallments: 10,
    loanEvents: [
      {
        date: '2026-05-01',
        previousMonthlyAmount: 1000,
        previousTotalInstallments: 12,
      },
    ],
  };
  assert.equal(
    calc.getMonthlyEmiInstances([revised], [], '2026-04')[0].amount,
    1000
  );
  assert.equal(
    calc.getMonthlyEmiInstances([revised], [], '2026-06')[0].amount,
    800
  );
});
test('actual zero is not replaced with expected amount', () => {
  assert.equal(
    calc
      .calculateLiveBalances(
        [{ id: 'a', openingBalance: 100 }],
        [
          {
            accountId: 'a',
            status: 'Received',
            expectedAmount: 500,
            actualAmount: 0,
          },
        ],
        [],
        [],
        []
      )
      .get('a'),
    100
  );
});
test('card link, loan lifecycle and tax financial year round trip', () => {
  const card = {
    id: 'c',
    name: 'Card',
    bank: 'Bank',
    accountId: 'legacy-account',
    color: 'red',
    limit: 20000,
    currentUnbilled: 100,
    statementDay: 17,
    dueDay: 7,
  };
  assert.equal(
    db.mapSheetRowToEntity(
      'creditCards',
      db.mapEntityToSheetRow('creditCards', card)
    ).accountId,
    card.accountId
  );
  const closed = {
    ...loan,
    lifecycle: 'Closed',
    closureDate: '2026-05-01',
    loanEvents: [{ id: 'event', date: '2026-05-01' }],
  };
  const result = db.mapSheetRowToEntity(
    'emis',
    db.mapEntityToSheetRow('emis', closed)
  );
  assert.equal(result.lifecycle, 'Closed');
  assert.equal(result.loanEvents[0].id, 'event');
  const tax = {
    id: 'tax',
    date: '2025-05-01',
    financialYear: '2025-2026',
    name: 'PPF',
    section: '80C',
    amount: 100,
    notes: 'Keep',
  };
  const taxResult = db.mapSheetRowToEntity(
    'taxSavings',
    db.mapEntityToSheetRow('taxSavings', tax)
  );
  assert.equal(taxResult.financialYear, '2025-2026');
  assert.equal(taxResult.notes, 'Keep');
});
test('read-only preview blocks writes before any POST', async () => {
  let calls = 0;
  global.fetch = async () => {
    calls++;
    throw new Error('no');
  };
  await assert.rejects(
    locked.apiMutate('Accounts', 'create', {}),
    /Read-only preview/
  );
  assert.equal(calls, 0);
});
test('invalid, missing sheet, rejected, local-only and empty write replies fail', async () => {
  for (const reply of [
    'not JSON',
    '',
    { success: false, error: 'Rejected' },
    { success: true, localOnly: true },
    { error: 'Sheet not found' },
  ]) {
    global.fetch = async () => response(reply);
    await assert.rejects(db.apiMutate('TEST', 'create', { id: 'x' }));
  }
});
test('failed read does not erase confirmed cache', async () => {
  db.setCachedStore('expenses', [{ id: 'keep' }]);
  global.fetch = async () => {
    throw new Error('offline');
  };
  await assert.rejects(db.getAllFromStore('expenses'));
  assert.equal(db.getCachedStore('expenses')[0].id, 'keep');
});
test('shared legacy card sheet is separated into card and bill rows', async () => {
  global.fetch = async () =>
    response([
      { id: 'cc-1', CardName: 'Card', CreditLimit: 10000 },
      {
        id: 'ccb-1',
        CardName: 'cc-1',
        BillingMonth: '2026-01',
        BillAmount: 100,
      },
    ]);
  assert.deepEqual(
    (await db.getAllFromStore('creditCards')).map((r) => r.id),
    ['cc-1']
  );
  assert.deepEqual(
    (await db.getAllFromStore('creditCardBills')).map((r) => r.id),
    ['ccb-1']
  );
});
test('failed create and delete leave local cache unchanged', async () => {
  const initial = [{ id: 'keep', _revision: 'confirmed-before-failure' }];
  db.setCachedStore('expenses', initial);
  const methods = [];
  global.fetch = async (_, options) => {
    methods.push(options.method);
    return response({ success: false, error: 'denied' });
  };
  await assert.rejects(
    db.putItemInStore('expenses', { id: 'new', name: 'New' }), /denied/
  );
  await assert.rejects(db.deleteItemFromStore('expenses', 'keep'), /denied/);
  assert.deepEqual(methods, ['POST', 'POST']);
  assert.deepEqual(db.getCachedStore('expenses'), initial);
});
test('creating a regular record uses one POST and caches the confirmed row', async () => {
  db.setCachedStore('expenses', []);
  const methods = [];
  global.fetch = async (_, options) => {
    methods.push(options.method);
    const payload = JSON.parse(options.body);
    assert.equal(payload.action, 'create');
    assert.equal(payload.expectedRevision, undefined);
    return confirmedSave({ ...payload.row, Name: 'Confirmed purchase' }, 'created');
  };
  const saved = await db.putItemInStore('expenses', { id: 'one-post', name: 'Purchase' });
  assert.deepEqual(methods, ['POST']);
  assert.equal(saved.name, 'Confirmed purchase');
  assert.deepEqual(db.getCachedStore('expenses'), [saved]);
});
test('create-only recurring entry asks the server to return an existing paid row', async () => {
  db.setCachedStore('expenses', []);
  const methods = [];
  global.fetch = async (_, options) => {
    methods.push(options.method);
    const payload = JSON.parse(options.body);
    assert.equal(payload.action, 'create');
    assert.equal(payload.createOnly, true);
    assert.equal(payload.expectedRevision, undefined);
    return confirmedSave({ id: payload.id, Name: 'Rent', Status: 'Paid', ActualAmount: 100 }, 'already-paid');
  };
  const entry = await db.putItemInStore(
    'expenses',
    { id: 'recurring-r1-2026-01', name: 'Rent', status: 'Pending' },
    true
  );
  assert.deepEqual(methods, ['POST']);
  assert.equal(entry.status, 'Paid');
  assert.equal(entry._revision, 'already-paid');
  assert.deepEqual(db.getCachedStore('expenses'), [entry]);
});
test('update sends one POST with changed mapped fields and the expected revision', async () => {
  const row = { id: 'a', Name: 'Old', Notes: 'Keep', Custom: 'Keep', _revision: 'rev-1' };
  const [existing] = await db.getAllFromStore('accounts', [row]);
  const methods = [];
  let payload;
  global.fetch = async (_, options) => {
    methods.push(options.method);
    payload = JSON.parse(options.body);
    return confirmedSave({ ...row, ...payload.row }, 'rev-2');
  };
  await db.putItemInStore('accounts', {
    ...existing,
    name: 'New',
    openingBalance: 100,
  });
  assert.deepEqual(methods, ['POST']);
  assert.equal(payload.action, 'update');
  assert.deepEqual(payload.row, { id: row.id, Name: 'New', OpeningBalance: 100 });
  assert.equal(payload.expectedRevision, 'rev-1');
  const [saved] = db.getCachedStore('accounts');
  assert.equal(saved._revision, 'rev-2');
  assert.equal(saved.createdAt, '');
});
test('stale client updates fail with the server conflict and preserve the cache', async () => {
  const initial = [{ id: 'a', _revision: 'old' }];
  db.setCachedStore('accounts', initial);
  const methods = [];
  global.fetch = async (_, options) => {
    methods.push(options.method);
    const payload = JSON.parse(options.body);
    assert.equal(payload.action, 'update');
    assert.equal(payload.expectedRevision, 'old');
    return {
      ok: false,
      status: 409,
      json: async () => ({ error: 'Record changed. Refresh before saving.' }),
    };
  };
  await assert.rejects(
    db.putItemInStore('accounts', { id: 'a', name: 'Stale', _revision: 'old' }),
    /Refresh/
  );
  assert.deepEqual(methods, ['POST']);
  assert.deepEqual(db.getCachedStore('accounts'), initial);
});
test('a caller cannot borrow the revision from a newer cached edit', async () => {
  db.setCachedStore('accounts', [{ id: 'a', _revision: 'new' }]);
  let calls = 0;
  global.fetch = async () => { calls++; };
  await assert.rejects(db.putItemInStore('accounts', { id: 'a', _revision: 'old' }), /Refresh/);
  assert.equal(calls, 0);
});
test('a same-ID create with different values cannot overwrite a cached row', async () => {
  const original = [{ id: 'a', name: 'Existing', _revision: 'current' }];
  db.setCachedStore('accounts', original);
  const methods = [];
  global.fetch = async (_, options) => {
    methods.push(options.method);
    const body = JSON.parse(options.body);
    assert.equal(body.action, 'create');
    assert.equal(body.expectedRevision, undefined);
    return response({ success: false, error: 'This ID already exists with different data.' });
  };
  await assert.rejects(db.putItemInStore('accounts', { id: 'a', name: 'Different' }), /already exists/);
  assert.deepEqual(methods, ['POST']);
  assert.deepEqual(db.getCachedStore('accounts'), original);
});
test('reset and bulk import cannot modify live records', async () => {
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return response({ success: true });
  };
  await assert.rejects(db.clearAllDatabaseData());
  await assert.rejects(db.importDatabase({}));
  await assert.rejects(db.putItemsInStore('expenses', []));
  assert.equal(calls, 0);
});

test('two concurrent saves preserve both confirmed records in the cache', async () => {
  db.setCachedStore('expenses', []);
  const methods = [];
  global.fetch = async (_, options) => {
    methods.push(options.method);
    const { row } = JSON.parse(options.body);
    return confirmedSave(row, `saved-${row.id}`);
  };
  await Promise.all(['first', 'second'].map(id => db.putItemInStore('expenses', { id, name: id })));
  assert.deepEqual(methods, ['POST', 'POST']);
  assert.deepEqual(db.getCachedStore('expenses').map(row => row.id).sort(), ['first', 'second']);
});

test('an earlier save response does not replace a newer confirmed cached row', async () => {
  const row = { id: 'same-row', Name: 'Before', _revision: 'r1' };
  const [existing] = await db.getAllFromStore('accounts', [row]);
  let resolveSave;
  global.fetch = () => new Promise((resolve) => { resolveSave = resolve; });
  const saving = db.putItemInStore('accounts', { ...existing, name: 'First edit' });
  await db.getAllFromStore('accounts', [{ ...row, Name: 'Later edit', _revision: 'r3' }]);
  resolveSave(confirmedSave({ ...row, Name: 'First edit' }, 'r2'));
  await saving;
  assert.equal(db.getCachedStore('accounts')[0]._revision, 'r3');
  assert.equal(db.getCachedStore('accounts')[0].name, 'Later edit');
});

test('editing a legacy goal note preserves blank mapped columns and unrelated cells', async () => {
  const row = { id: 'legacy', GoalName: 'Trip', CurrentSaved: 150, category: '', Notes: 'Before', Custom: 'Keep', _revision: 'v1' };
  const [goal] = await db.getAllFromStore('savingsGoals', [row]);
  const methods = [];
  let payload;
  global.fetch = async (_, options) => {
    methods.push(options.method);
    payload = JSON.parse(options.body);
    return confirmedSave({ ...row, ...payload.row }, 'v2');
  };
  await db.putItemInStore('savingsGoals', { ...goal, notes: 'After' });
  assert.deepEqual(methods, ['POST']);
  assert.deepEqual(payload.row, { id: row.id, Notes: 'After' });
});

test('a stale edit cannot recreate a missing Sheet row', async () => {
  const [bill] = await db.getAllFromStore('recurringBills', [{ id: 'absent', Name: 'Bill', _revision: 'v1' }]);
  const methods = [];
  global.fetch = async (_, options) => {
    methods.push(options.method);
    const body = JSON.parse(options.body);
    assert.equal(body.action, 'update');
    assert.equal(body.expectedRevision, 'v1');
    return response({ success: false, error: 'Row not found. Refresh before retrying.' });
  };
  await assert.rejects(db.putItemInStore('recurringBills', { ...bill, name: 'Modified' }), /Refresh/);
  assert.deepEqual(methods, ['POST']);
});

test('unverified cached records and revisionless edits fail before sending any request', async () => {
  db.setCachedStore('accounts', [{ id: 'legacy-unverified' }]);
  db.setCachedStore('savingsGoals', []);
  let calls = 0;
  global.fetch = async () => { calls++; };
  await assert.rejects(db.putItemInStore('accounts', { id: 'legacy-unverified', name: 'Edit' }), /Refresh/);
  await assert.rejects(db.putItemInStore('accounts', { id: 'unknown', _revision: undefined }), /Refresh/);
  await assert.rejects(db.putItemInStore('savingsGoals', { id: 'previously-loaded', _revision: 'v1' }), /original fields/);
  assert.equal(calls, 0);
});

test('a recomputed snapshot updates only with the corresponding confirmed revision', async () => {
  const row = { id: 'nw-2026-09', Date: '2026-09-15', month: '2026-09', TotalAssets: 500, _revision: 'snapshot-v1' };
  await db.getAllFromStore('netWorthSnapshots', [row]);
  const requests = [];
  global.fetch = async (_, options) => {
    requests.push({ method: options.method, ...JSON.parse(options.body) });
    return confirmedSave({ ...row, ...requests[0].row }, 'snapshot-v2');
  };
  await db.putItemInStore('netWorthSnapshots', { id: row.id, date: row.Date, month: row.month, totalAssets: 550 });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].action, 'update');
  assert.equal(requests[0].expectedRevision, 'snapshot-v1');
  assert.equal(db.getCachedStore('netWorthSnapshots')[0].totalAssets, 550);
});

test('a partial or mismatched confirmation does not change the cache', async () => {
  const previous = [{ id: 'old', _revision: 'r1' }];
  db.setCachedStore('expenses', previous);
  for (const reply of [
    response({ success: true, id: 'pending', revision: 'unverified' }),
    confirmedSave({ id: 'some-other-record' }, 'r2'),
    response({ success: true, id: 'pending', row: { id: 'pending', _revision: 'old-revision' }, revision: 'different' }),
  ]) {
    global.fetch = async () => reply;
    await assert.rejects(db.putItemInStore('expenses', { id: 'pending', name: 'Pending save' }), /incomplete save confirmation/);
    assert.deepEqual(db.getCachedStore('expenses'), previous);
  }
});

test('confirmed saves stay visible when storage refuses a write and contains older data', async () => {
  const initial = [{ id: 'older', _revision: 'r1' }];
  db.setCachedStore('expenses', initial);
  const storage = global.localStorage;
  global.localStorage = { ...storage, setItem() { throw new Error('quota exceeded'); } };
  try {
    global.fetch = async (_, options) => confirmedSave(JSON.parse(options.body).row, 'r2');
    const confirmed = await db.putItemInStore('expenses', { id: 'latest', name: 'Confirmed' });
    assert.deepEqual(JSON.parse(storage.getItem('gas_cache_expenses')), initial);
    assert.deepEqual(db.getCachedStore('expenses'), [...initial, confirmed]);
    global.localStorage = storage;
    db.setCachedStore('expenses', [...initial, confirmed]);
    storage.setItem('gas_cache_expenses', JSON.stringify([{ id: 'external-refresh' }]));
    assert.deepEqual(db.getCachedStore('expenses'), [{ id: 'external-refresh' }]);
  } finally {
    global.localStorage = storage;
    db.setCachedStore('expenses', initial);
  }
});

test('savings goal links reuse Notes and unlinking restores the original text', () => {
  const notes = 'Keep the monthly receipt.\n\nReview in December.';
  const legacyRow = {
    id: 'goal-trip',
    GoalName: 'Trip',
    CurrentSaved: 1200,
    TargetAmount: 5000,
    Notes: notes,
  };
  const goal = db.mapSheetRowToEntity('savingsGoals', legacyRow);
  assert.equal(goal.linkedAccountId, undefined);
  const linkedRow = db.mapEntityToSheetRow('savingsGoals', { ...goal, linkedAccountId: 'travel-bank' });
  assert.deepEqual(Object.keys(linkedRow), Object.keys(db.mapEntityToSheetRow('savingsGoals', goal)));
  const linkedGoal = db.mapSheetRowToEntity('savingsGoals', linkedRow);
  assert.equal(linkedGoal.linkedAccountId, 'travel-bank');
  assert.equal(linkedGoal.notes, notes);
  assert.equal(linkedGoal.currentSaved, 1200);
  assert.equal(
    db.mapEntityToSheetRow('savingsGoals', { ...linkedGoal, linkedAccountId: undefined }).Notes,
    notes
  );
});

test('only completed tagged transfers contribute to a goal on top of saved money', () => {
  const goal = db.mapSheetRowToEntity('savingsGoals', {
    id: 'goal-trip',
    GoalName: 'Trip',
    TargetAmount: 5000,
    CurrentSaved: 1200,
  });
  const transfer = {
    id: 'tr-goal-funding',
    date: '2026-01-04',
    fromAccountId: 'main',
    toAccountId: 'travel-bank',
    amount: 125,
    reason: 'Contribution towards goal: Trip',
    status: 'Completed',
    notes: 'Paid on January 4',
    savingsGoalId: goal.id,
  };
  const row = db.mapEntityToSheetRow('transfers', transfer);
  assert.deepEqual(db.mapSheetRowToEntity('transfers', row), transfer);
  const [progress] = calc.calculateSavingsGoalProgress(
    [{ ...goal, linkedAccountId: 'new-bank' }],
    [
      db.mapSheetRowToEntity('transfers', row),
      { ...transfer, id: 'pending', status: 'Pending', amount: 500 },
      { ...transfer, id: 'unrelated', savingsGoalId: undefined, amount: 900 },
    ]
  );
  assert.equal(progress.goal.currentSaved, 1200);
  assert.equal(progress.transferredAmount, 125);
  assert.equal(progress.savedAmount, 1325);
  assert.equal(progress.percentCompleted, 27);
});

test('Flow Planner records actuals once, keeps zero distinct from pending, and orders rows by date', () => {
  const entries = [
    { id: 'invoice', date: '2027-01-20', kind: 'income', plannedCents: 100_00, actualCents: null },
    { id: 'rent', date: '2027-01-02', kind: 'expense', plannedCents: 150_00, actualCents: 160_25 },
    { id: 'salary', date: '2027-01-05', kind: 'income', plannedCents: 80_00, actualCents: 75_50 },
    { id: 'waived', date: '2027-01-05', kind: 'expense', plannedCents: 10_00, actualCents: 0 },
  ];
  const result = flow.calculateFlow({ month: '2027-01', openingCents: 100_00, entries });
  assert.deepEqual(result.rows.map(row => [row.id, row.balanceCents]), [
    ['rent', -6025], ['salary', 1525], ['waived', 1525], ['invoice', 11525],
  ]);
  assert.equal(result.inHandCents, 1525);
  assert.equal(result.closingCents, 11525);
  assert.equal(result.paidCents, 16025);
  assert.equal(result.expenseCents, 16000);
  assert.equal(result.incomeCents, 18000);
  assert.equal(result.receivedCents, 7550);
  assert.equal(entries[0].id, 'invoice');
});

test('Flow Planner parses exact paise and rejects unintended rounding or invalid input', () => {
  for (const [raw, expected] of [['0', 0], ['.05', 5], [' 1.1 ', 110], ['999999999.99', 99999999999]]) {
    assert.equal(flow.parseFlowAmount(raw), expected);
  }
  for (const invalid of ['', '-1', '4.125', '1e3', 'Infinity', '1000000000']) {
    assert.equal(flow.parseFlowAmount(invalid), null);
  }
  assert.equal(flow.flowMonthLabel('2027-01'), 'January 2027');
  assert.match(flow.formatFlowMoney(1500045), /15,000\.45/);
});

test('JSON export includes independent plans from supported deployments and keeps older exports readable', async (t) => {
  let supportsPlanner = true;
  let failPlanner = false;
  let plannerReads = 0;
  const plan = { month: '2027-01', openingCents: 80000, openingRevision: 'sample-revision', entries: [] };
  t.mock.method(global, 'fetch', async (url, options) => {
    if (String(url).endsWith('?action=capabilities')) {
      return Response.json({ success: true, ...(supportsPlanner && { flowPlanner: true }) });
    }
    if (options?.method === 'POST') {
      assert.equal(JSON.parse(options.body).action, 'readFlowPlans');
      plannerReads++;
      return failPlanner
        ? Response.json({ success: false, error: 'Planner unavailable' }, { status: 503 })
        : Response.json({ success: true, data: [plan] });
    }
    return Response.json([]);
  });
  assert.deepEqual((await db.exportDatabase()).flowPlans, [plan]);
  supportsPlanner = false;
  assert.equal((await db.exportDatabase()).flowPlans, undefined);
  assert.equal(plannerReads, 1);
  supportsPlanner = true;
  failPlanner = true;
  await assert.rejects(db.exportDatabase(), /planner|export|503/i);
});
