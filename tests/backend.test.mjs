import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

function harness() {
  const props = new Map([['AURA_API_SECRET', 's'.repeat(40)]]),
    books = new Map();
  let copies = 0,
    locked = false;
  const metrics = { valueCells: 0, formulaCells: 0, digests: 0, writes: 0 };
  const serviceCalls = { timeZone: 0, propertyKeys: [], propertySnapshotsWhileLocked: [] };
  const clone = (v) =>
    v instanceof Date
      ? new Date(v)
      : Array.isArray(v)
        ? v.map(clone)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)]))
          : v;
  class Sheet {
    constructor(name, cells = []) {
      this.name = name;
      this.cells = clone(cells);
    }
    getName() {
      return this.name;
    }
    getLastRow() {
      return this.cells.length;
    }
    getLastColumn() {
      return Math.max(0, ...this.cells.map((r) => r.length));
    }
    getDataRange() {
      return this.getRange(
        1,
        1,
        Math.max(1, this.getLastRow()),
        Math.max(1, this.getLastColumn())
      );
    }
    appendRow(values) {
      this.getRange(this.getLastRow() + 1, 1, 1, values.length).setValues([values]);
      return this;
    }
    getRange(r, c, n = 1, m = 1) {
      const self = this;
      return {
        getValues() {
          metrics.valueCells += n * m;
          return Array.from({ length: n }, (_, i) =>
            Array.from({ length: m }, (_, j) => {
              const v = self.cells[r - 1 + i]?.[c - 1 + j] ?? '';
              return v && typeof v === 'object' && 'formula' in v ? v.value : v;
            })
          );
        },
        getFormulas() {
          metrics.formulaCells += n * m;
          return Array.from({ length: n }, (_, i) =>
            Array.from(
              { length: m },
              (_, j) => self.cells[r - 1 + i]?.[c - 1 + j]?.formula || ''
            )
          );
        },
        setValues(rows) {
          metrics.writes++;
          for (let i = 0; i < n; i++) {
            self.cells[r - 1 + i] ??= [];
            for (let j = 0; j < m; j++) {
              let v = rows[i][j];
              if (typeof v === 'string' && v.startsWith('='))
                v = { formula: v, value: 42 };
              else if (typeof v === 'string' && v.startsWith("'"))
                v = v.slice(1);
              self.cells[r - 1 + i][c - 1 + j] = v;
            }
          }
          return this;
        },
      };
    }
  }
  class Book {
    constructor(id, sheets) {
      this.id = id;
      this.sheets = sheets;
      books.set(id, this);
    }
    getId() {
      return this.id;
    }
    getName() {
      return 'Finance';
    }
    getUrl() {
      return 'https://example.test/' + this.id;
    }
    getSpreadsheetTimeZone() {
      serviceCalls.timeZone++;
      return this.timeZone || 'Asia/Kolkata';
    }
    getSheets() {
      return this.sheets;
    }
    getSheetByName(n) {
      return this.sheets.find((s) => s.name === n) || null;
    }
    insertSheet(n) {
      const s = new Sheet(n);
      this.sheets.push(s);
      return s;
    }
    copy() {
      copies++;
      return new Book(
        'copy-' + copies,
        this.sheets.map((s) => new Sheet(s.name, s.cells))
      );
    }
  }
  const original = new Book('original', [
    new Sheet('Accounts', [
      ['id', 'Name', 'Type', 'OpeningBalance', 'Notes', 'Custom formula'],
      [
        'old-id',
        'Main bank',
        'bank',
        5000,
        'Keep exactly',
        { formula: '=1+41', value: 42 },
      ],
    ]),
    new Sheet('Personal Notes', [['Anything'], ['Do not touch']]),
  ]);
  const context = {
    console: { log() {} },
    Date,
    Set,
    JSON,
    Number,
    String,
    Object,
    Array,
    Boolean,
    Error,
    Math,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => original,
      openById: (id) => {
        if (!books.has(id)) throw new Error('not found');
        return books.get(id);
      },
      flush() {},
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => {
          serviceCalls.propertyKeys.push(k);
          return props.get(k) || null;
        },
        getProperties: () => {
          serviceCalls.propertySnapshotsWhileLocked.push(locked);
          return Object.fromEntries(props);
        },
        setProperty: (k, v) => props.set(k, v),
      }),
    },
    LockService: {
      getScriptLock: () => ({
        waitLock() {
          if (locked) throw new Error('lock busy');
          locked = true;
        },
        releaseLock() {
          locked = false;
        },
      }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (_, s) => {
        metrics.digests++;
        return [...createHash('sha256').update(s).digest()];
      },
      formatDate: (date, zone, format) => {
        const parts = new Intl.DateTimeFormat('en-CA', {
          timeZone: zone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(date);
        return format === 'yyyy-MM' ? parts.slice(0, 7) : parts;
      },
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text) => ({
        setMimeType() {
          return JSON.parse(text);
        },
      }),
    },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('apps-script/Code.gs', 'utf8'), context);
  return {
    context,
    original,
    props,
    books,
    metrics,
    serviceCalls,
    resetMetrics() {
      for (const key of Object.keys(metrics)) metrics[key] = 0;
      serviceCalls.timeZone = 0;
      serviceCalls.propertyKeys.length = 0;
      serviceCalls.propertySnapshotsWhileLocked.length = 0;
    },
    get copies() {
      return copies;
    },
    post: (body) =>
      context.doPost({
        postData: {
          contents: JSON.stringify({ token: 's'.repeat(40), ...body }),
        },
      }),
  };
}
test('preview does not write; migration copies first, appends only, and is repeatable', () => {
  const h = harness(),
    before = JSON.stringify(h.original.getSheetByName('Accounts').cells);
  h.context.previewUpgrade();
  assert.equal(h.copies, 0);
  assert.equal(
    JSON.stringify(h.original.getSheetByName('Accounts').cells),
    before
  );
  h.context.backupAndUpgrade();
  assert.equal(h.copies, 1);
  const a = h.original.getSheetByName('Accounts');
  assert.deepEqual(a.cells[1], [
    'old-id',
    'Main bank',
    'bank',
    5000,
    'Keep exactly',
    { formula: '=1+41', value: 42 },
  ]);
  assert.deepEqual(
    h.books.get('copy-1').getSheetByName('Accounts').cells,
    JSON.parse(before)
  );
  assert.equal(
    h.original.getSheetByName('Personal Notes').cells[1][0],
    'Do not touch'
  );
  assert(h.original.getSheetByName('EMI Payments'));
  assert.equal(h.props.get('AURA_WRITES_ENABLED'), 'false');
  h.context.backupAndUpgrade();
  assert.equal(h.copies, 1);
});
test('duplicate headers stop migration before backup or mutation', () => {
  const h = harness();
  h.original.getSheetByName('Accounts').cells[0].push('Name');
  assert.throws(() => h.context.backupAndUpgrade(), /Duplicate/);
  assert.equal(h.copies, 0);
});
test('authentication and write gate block unapproved mutations', () => {
  const h = harness();
  assert.equal(
    h.post({ token: 'bad', action: 'read', sheet: 'Accounts' }).code,
    'AUTH_REQUIRED'
  );
  assert.equal(h.context.doGet().code, 'AUTH_REQUIRED');
  assert.equal(
    h.post({
      action: 'create',
      sheet: 'Accounts',
      id: 'new',
      row: { id: 'new' },
    }).success,
    false
  );
});
test('each locked backup and write guard must pass before a verified save can touch a sheet', () => {
  const h = harness();
  h.context.backupAndUpgrade();
  h.context.enableWritesAfterReview();
  for (const [key, invalid] of [
    ['AURA_SCHEMA_VERSION', '1'], ['AURA_WRITES_ENABLED', 'false'],
    ['AURA_BACKUP_ID', ''], ['AURA_BACKUP_SOURCE', 'different-book'],
  ]) {
    const valid = h.props.get(key);
    h.props.set(key, invalid);
    h.resetMetrics();
    const result = h.post({ action: 'verifiedMutation', operation: 'create', sheet: 'Accounts', id: 'guard-test' });
    assert.equal(result.success, false);
    assert.match(result.error, /Verified backup and enabled writes/);
    assert.deepEqual(h.serviceCalls.propertySnapshotsWhileLocked, [true]);
    assert.deepEqual(h.metrics, { valueCells: 0, formulaCells: 0, digests: 0, writes: 0 });
    h.props.set(key, valid);
  }
});
test('stable create ID is preserved, retry is idempotent and different payload conflicts', () => {
  const h = harness();
  h.context.backupAndUpgrade();
  h.context.enableWritesAfterReview();
  const req = {
    action: 'create',
    sheet: 'Accounts',
    id: 'stable-client-id',
    row: { id: 'stable-client-id', Name: 'New', OpeningBalance: 0 },
  };
  assert.equal(h.post(req).id, 'stable-client-id');
  assert.equal(h.post(req).duplicate, true);
  assert.equal(h.original.getSheetByName('Accounts').getLastRow(), 3);
  assert.equal(
    h.post({ ...req, row: { ...req.row, Name: 'Other' } }).success,
    false
  );
});
test('revision update preserves formulas, unknown columns and notes; stale write rejected', () => {
  const h = harness();
  h.context.backupAndUpgrade();
  h.context.enableWritesAfterReview();
  const row = h.post({ action: 'read', sheet: 'Accounts' })[0];
  const result = h.post({
    action: 'update',
    sheet: 'Accounts',
    id: 'old-id',
    expectedRevision: row._revision,
    row: { Name: 'Updated' },
  });
  assert.equal(result.success, true);
  assert.equal(result.row.Notes, 'Keep exactly');
  assert.equal(
    h.original.getSheetByName('Accounts').cells[1][5].formula,
    '=1+41'
  );
  const stale = h.post({
    action: 'update',
    sheet: 'Accounts',
    id: 'old-id',
    expectedRevision: row._revision,
    row: { Name: 'Stale' },
  });
  assert.equal(stale.code, 'CONFLICT');
});
test('formula-backed editable cell is never overwritten', () => {
  const h = harness();
  h.original.getSheetByName('Accounts').cells[1][3] = {
    formula: '=21*2',
    value: 42,
  };
  h.context.backupAndUpgrade();
  h.context.enableWritesAfterReview();
  const row = h.post({ action: 'read', sheet: 'Accounts' })[0];
  const result = h.post({
    action: 'update',
    sheet: 'Accounts',
    id: 'old-id',
    expectedRevision: row._revision,
    row: { OpeningBalance: 100 },
  });
  assert.equal(result.success, false);
  assert.equal(
    h.original.getSheetByName('Accounts').cells[1][3].formula,
    '=21*2'
  );
});
test('an unchanged save does not rewrite a row; editing preserves custom literal and formula cells', () => {
  const h = harness();
  h.context.backupAndUpgrade();
  h.context.enableWritesAfterReview();
  const sheet = h.original.getSheetByName('Accounts');
  sheet.cells[0].splice(2, 0, 'Custom text');
  sheet.cells[1].splice(2, 0, "'0012");
  const original = h.post({ action: 'read', sheet: 'Accounts' })[0];
  const req = { action: 'verifiedMutation', operation: 'update', sheet: 'Accounts', id: 'old-id', expectedRevision: original._revision };
  h.resetMetrics();
  const same = h.post({ ...req, row: { Name: original.Name, OpeningBalance: 5000 } });
  assert.equal(same.revision, original._revision);
  assert.equal(h.metrics.writes, 0);
  assert.equal(h.metrics.digests, 1);
  const result = h.post({ ...req, row: { Name: 'Updated', color: 'green' } });
  assert.equal(result.success, true);
  assert.equal(result.row['Custom text'], "'0012");
  assert.deepEqual(sheet.cells[1][6], { formula: '=1+41', value: 42 });
});
test('a populated ordinary table reads IDs and two target-row revisions per update', () => {
  const h = harness();
  h.context.backupAndUpgrade();
  h.context.enableWritesAfterReview();
  const sheet = h.original.getSheetByName('Accounts');
  const original = h.post({ action: 'read', sheet: 'Accounts' })[0];
  for (let i = 1; i < 1000; i++) sheet.cells.push([`account-${i}`, 'Other account', 'bank', 50]);
  const columns = sheet.cells[0].length;
  const update = {
    action: 'verifiedMutation', operation: 'update', sheet: 'Accounts', id: 'old-id',
    expectedRevision: original._revision,
    row: { id: 'old-id', Name: 'Changed', Type: 'bank', OpeningBalance: 900, Notes: 'New notes' },
  };
  h.resetMetrics();
  const saved = h.post(update);
  assert.equal(saved.success, true);
  assert.deepEqual(h.serviceCalls.propertyKeys, ['AURA_API_SECRET', 'SPREADSHEET_ID']);
  assert.deepEqual(h.serviceCalls.propertySnapshotsWhileLocked, [true]);
  assert.equal(h.serviceCalls.timeZone, 0);
  assert.deepEqual(h.metrics, {
    valueCells: 1000 + 3 * columns, // ID column, header, target before and after write
    formulaCells: 2 * columns,
    digests: 2,
    writes: 1,
  });
  assert.equal(saved.row['Custom formula'], 42);
  assert.equal(saved.row.Name, 'Changed');
  h.resetMetrics();
  assert.equal(h.post(update).code, 'CONFLICT');
  assert.equal(h.metrics.digests, 1);
  assert.equal(h.metrics.writes, 0);

  // A formula-derived numeric ID in an archived row still collides with a text ID.
  sheet.cells[500][0] = '7';
  sheet.cells[999][0] = { formula: '=7', value: 7 };
  sheet.cells[999][sheet.cells[0].indexOf('_DeletedAt')] = 'archived';
  h.resetMetrics();
  assert.match(h.post({ ...update, id: '7', row: { Name: 'No write' } }).error, /Duplicate record IDs/);
  assert.deepEqual(h.metrics, { valueCells: 1000 + columns, formulaCells: 0, digests: 0, writes: 0 });
});
test('batch reads resolve date cells in the current spreadsheet timezone once per request', () => {
  const h = harness();
  h.context.backupAndUpgrade();
  const date = new Date('2026-12-31T20:00:00.000Z');
  const sheets = ['Income Tracker', 'Budget vs Actual'];
  h.original.getSheetByName(sheets[0]).cells.push(...Array.from({ length: 50 }, (_, i) => ['income-' + i, date]));
  h.original.getSheetByName(sheets[1]).cells.push(['budget', 'Food', 200, date]);
  const read = () => h.post({ action: 'readMany', sheets }).data;
  h.resetMetrics();
  const india = read();
  assert.equal(india[sheets[0]][0].Date, '2027-01-01');
  assert.equal(india[sheets[1]][0].Month, '2027-01');
  assert.equal(h.serviceCalls.timeZone, 1);
  h.original.timeZone = 'UTC';
  const utc = read();
  assert.equal(utc[sheets[0]][0].Date, '2026-12-31');
  assert.equal(utc[sheets[1]][0].Month, '2026-12');
  assert.equal(utc[sheets[0]][0]._revision, india[sheets[0]][0]._revision);
  assert.equal(utc[sheets[1]][0]._revision, india[sheets[1]][0]._revision);
  assert.equal(h.serviceCalls.timeZone, 2);
});
test('delete archives instead of physically deleting; prior record and ID remain', () => {
  const h = harness();
  h.context.backupAndUpgrade();
  h.context.enableWritesAfterReview();
  const row = h.post({ action: 'read', sheet: 'Accounts' })[0];
  assert.equal(
    h.post({
      action: 'delete',
      sheet: 'Accounts',
      id: 'old-id',
      expectedRevision: row._revision,
    }).archived,
    true
  );
  assert.equal(h.original.getSheetByName('Accounts').getLastRow(), 2);
  assert.equal(h.original.getSheetByName('Accounts').cells[1][0], 'old-id');
  assert.equal(h.post({ action: 'read', sheet: 'Accounts' }).length, 0);
});
test('template retry never replaces an existing paid transaction', () => {
  const h = harness();
  h.context.backupAndUpgrade();
  h.context.enableWritesAfterReview();
  h.post({
    action: 'create',
    sheet: 'Expense Tracker',
    id: 'template-2026-11',
    row: { id: 'template-2026-11', Name: 'Rent', Status: 'Paid' },
  });
  const repeat = h.post({
    action: 'create',
    sheet: 'Expense Tracker',
    id: 'template-2026-11',
    createOnly: true,
    row: { id: 'template-2026-11', Name: 'Rent', Status: 'Pending' },
  });
  assert.equal(repeat.row.Status, 'Paid');
});
test('formula-looking user text remains literal text', () => {
  const h = harness();
  h.context.backupAndUpgrade();
  h.context.enableWritesAfterReview();
  const result = h.post({
    action: 'create',
    sheet: 'Accounts',
    id: 'literal',
    row: { id: 'literal', Name: '=IMPORTXML("bad")' },
  });
  assert.equal(result.success, true);
  assert.equal(
    h.original.getSheetByName('Accounts').cells[2][1],
    '=IMPORTXML("bad")'
  );
});

function adjustmentHarness() {
  const h = harness();
  h.context.backupAndUpgrade();
  h.context.enableWritesAfterReview();
  return h;
}
function adjustmentRequest(
  h,
  targetCents,
  id = 'adj_11111111-1111-4111-8111-111111111111_' + targetCents
) {
  const preview = h.post({
    action: 'previewAdjustment',
    accountId: 'old-id',
    targetCents,
  });
  return {
    preview,
    request: {
      action: 'adjustBalance',
      accountId: 'old-id',
      targetCents,
      id,
      expectedRevision: preview.revision,
    },
  };
}
test('account deficit creates exactly one paid expense with requested description/notes', () => {
  const h = adjustmentHarness();
  const { preview, request } = adjustmentRequest(h, 320000);
  assert.equal(preview.currentBalance, 5000);
  assert.equal(preview.delta, -1800);
  assert.equal(preview.kind, 'Expense');
  const result = h.post(request);
  assert.equal(result.success, true);
  assert.equal(result.currentBalance, 3200);
  const entries = h.post({ action: 'read', sheet: 'Expense Tracker' });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].Name, 'Account adjustment');
  assert.equal(entries[0].Notes, 'check bank statement for details');
  assert.equal(entries[0].Status, 'Paid');
  assert.equal(entries[0].ActualAmount, 1800);
  assert.equal(h.original.getSheetByName('Accounts').cells[1][3], 5000);
  assert.equal(
    h.post({
      action: 'previewAdjustment',
      accountId: 'old-id',
      targetCents: 320000,
    }).delta,
    0
  );
});
test('surplus becomes received income and zero difference adds no row', () => {
  const h = adjustmentHarness();
  const increase = adjustmentRequest(h, 550050);
  const result = h.post(increase.request);
  assert.equal(result.entry.Source, 'Account adjustment');
  assert.equal(result.entry.ActualAmount, 500.5);
  assert.equal(result.entry.Status, 'Received');
  const same = adjustmentRequest(
    h,
    550050,
    'adj_22222222-2222-4222-8222-222222222222_550050'
  );
  assert.equal(h.post(same.request).noChange, true);
  assert.equal(h.post({ action: 'read', sheet: 'Income Tracker' }).length, 1);
});
test('repeated confirmation cannot double count a saved adjustment', () => {
  const h = adjustmentHarness();
  const { request } = adjustmentRequest(h, 250000);
  h.post(request);
  const retry = h.post(request);
  assert.equal(retry.duplicate, true);
  assert.equal(h.post({ action: 'read', sheet: 'Expense Tracker' }).length, 1);
});
test('adjustment detects changed account history instead of saving a stale delta', () => {
  const h = adjustmentHarness();
  const { request } = adjustmentRequest(h, 250000);
  h.post({
    action: 'create',
    sheet: 'Expense Tracker',
    id: 'new-spend',
    row: {
      id: 'new-spend',
      Name: 'Tea',
      Account: 'old-id',
      ActualAmount: 100,
      Status: 'Paid',
    },
  });
  const result = h.post(request);
  assert.equal(result.code, 'CONFLICT');
  assert.equal(h.post({ action: 'read', sheet: 'Expense Tracker' }).length, 1);
});
test('fresh ledger includes income, paid expense, transfers and EMI without double counting legacy EMI', () => {
  const h = adjustmentHarness();
  const add = (sheet, id, row) =>
    h.post({ action: 'create', sheet, id, row: { id, ...row } });
  add('Income Tracker', 'i', {
    Account: 'old-id',
    ActualAmount: 1000,
    Status: 'Received',
  });
  add('Income Tracker', 'pending', {
    Account: 'old-id',
    ExpectedAmount: 2000,
    Status: 'Pending',
  });
  add('Expense Tracker', 'e', {
    Account: 'old-id',
    ActualAmount: 100,
    Status: 'Paid',
  });
  add('Account Transfers', 't', {
    FromAccount: 'old-id',
    ToAccount: 'other',
    Amount: 200,
    Status: 'Completed',
  });
  add('EMI Tracker', 'l', {
    Account: 'old-id',
    MonthlyAmount: 300,
    Status: 'Paid',
    StartDate: '2026-01-05',
    DueDate: '2026-01-05',
  });
  add('EMI Payments', 'p', {
    Account: 'old-id',
    LoanId: 'l',
    Month: '2026-01',
    PaidAmount: 300,
    Status: 'Paid',
  });
  assert.equal(
    h.post({
      action: 'previewAdjustment',
      accountId: 'old-id',
      targetCents: 540000,
    }).currentBalance,
    5400
  );
});
test('zero and negative actual balances work; invalid amounts and card accounts are rejected', () => {
  const h = adjustmentHarness();
  const zero = adjustmentRequest(h, 0);
  assert.equal(h.post(zero.request).currentBalance, 0);
  const negative = adjustmentRequest(h, -1050);
  assert.equal(h.post(negative.request).currentBalance, -10.5);
  assert.equal(
    h.post({
      action: 'previewAdjustment',
      accountId: 'old-id',
      targetCents: 1.5,
    }).success,
    false
  );
  assert.equal(
    h.post({
      action: 'previewAdjustment',
      accountId: 'old-id',
      targetCents: null,
    }).success,
    false
  );
  h.post({
    action: 'create',
    sheet: 'Accounts',
    id: 'card',
    row: { id: 'card', Name: 'Card', Type: 'credit_card', OpeningBalance: 0 },
  });
  assert.equal(
    h.post({ action: 'previewAdjustment', accountId: 'card', targetCents: 0 })
      .success,
    false
  );
});
test('archived adjustment cannot be recreated by retry; preview cannot write while server locked', () => {
  const h = adjustmentHarness();
  const { request } = adjustmentRequest(h, 100000);
  const saved = h.post(request);
  h.post({
    action: 'delete',
    sheet: 'Expense Tracker',
    id: saved.id,
    expectedRevision: saved.entry._revision,
  });
  assert.equal(h.post(request).success, false);
  h.context.disableWrites();
  const next = adjustmentRequest(h, 200000);
  assert.equal(next.preview.success, true);
  assert.equal(h.post(next.request).success, false);
});

const flowEntry = {
  id: 'flow-entry-1',
  date: '2026-12-05',
  description: '=2+2',
  kind: 'expense',
  plannedCents: 1_499,
  actualCents: 0,
};
const flowMutation = (h, operation, input) =>
  h.post({ action: 'verifiedMutation', operation, ...input });
const authenticateFlowWrites = (h) => {
  h.context.backupAndUpgrade();
  h.context.enableWritesAfterReview();
};

test('viewing and exporting a missing planner are read-only, and first save creates only the planner tab', () => {
  const h = harness();
  assert.equal(h.post({ action: 'capabilities' }).flowPlanner, true);
  assert.deepEqual(h.post({ action: 'readFlowMonth', month: '2026-12' }), {
    success: true,
    data: { month: '2026-12', openingCents: 0, entries: [] },
  });
  assert.deepEqual(h.post({ action: 'readFlowPlans' }), { success: true, data: [] });
  assert.equal(h.original.getSheetByName('Flow Planner'), null);
  assert.equal(h.copies, 0);
  assert.equal(flowMutation(h, 'saveFlowEntry', { entry: flowEntry }).success, false);
  assert.equal(h.original.getSheetByName('Flow Planner'), null);

  authenticateFlowWrites(h);
  const existingSheets = h.original.getSheets().map((sheet) => [sheet.name, JSON.stringify(sheet.cells)]);
  assert.equal(h.original.getSheetByName('Flow Planner'), null);
  assert.equal(h.post({ action: 'saveFlowEntry', entry: flowEntry }).success, false);
  for (const entry of [
    { ...flowEntry, id: 'opening-2026-12' },
    { ...flowEntry, date: '2026-02-29' },
    { ...flowEntry, plannedCents: 0 },
    { ...flowEntry, plannedCents: 100_000_000_000 },
    { ...flowEntry, actualCents: 1.2 },
    { ...flowEntry, description: 'x'.repeat(161) },
  ]) {
    assert.equal(flowMutation(h, 'saveFlowEntry', { entry }).success, false);
  }
  assert.equal(flowMutation(h, 'saveFlowOpening', { month: '2026-13', openingCents: 0 }).success, false);
  assert.equal(flowMutation(h, 'saveFlowOpening', { month: '2026-12', openingCents: -1 }).success, false);
  assert.equal(flowMutation(h, 'deleteFlowEntry', { id: flowEntry.id, expectedRevision: 'missing' }).code, 'CONFLICT');
  assert.equal(h.original.getSheetByName('Flow Planner'), null);

  const opening = flowMutation(h, 'saveFlowOpening', { month: '2026-12', openingCents: 25_000 });
  assert.equal(opening.success, true);
  const planner = h.original.getSheetByName('Flow Planner');
  assert.equal(h.original.getSheets().length, existingSheets.length + 1);
  assert.equal(planner.getLastRow(), 2);
  for (const [name, snapshot] of existingSheets) {
    assert.equal(JSON.stringify(h.original.getSheetByName(name).cells), snapshot, name);
  }
  assert.equal(h.post({ action: 'readFlowMonth', month: '2026-12' }).data.openingRevision, opening.revision);
});

test('planner records are literal and isolated by month, with safe retries and revisioned edits', () => {
  const h = harness();
  authenticateFlowWrites(h);
  const initialOpening = flowMutation(h, 'saveFlowOpening', { month: '2026-12', openingCents: 0 });
  assert.equal(flowMutation(h, 'saveFlowOpening', { month: '2026-12', openingCents: 0 }).duplicate, true);
  assert.equal(flowMutation(h, 'saveFlowOpening', { month: '2026-12', openingCents: 45 }).code, 'CONFLICT');
  assert.equal(flowMutation(h, 'saveFlowOpening', {
    month: '2026-12', openingCents: 45, expectedRevision: initialOpening.revision,
  }).success, true);
  assert.equal(flowMutation(h, 'saveFlowOpening', {
    month: '2026-12', openingCents: 5, expectedRevision: initialOpening.revision,
  }).code, 'CONFLICT');

  const saved = flowMutation(h, 'saveFlowEntry', { entry: flowEntry });
  assert.equal(saved.success, true);
  assert.equal(flowMutation(h, 'saveFlowEntry', { entry: flowEntry }).duplicate, true);
  const different = { ...flowEntry, description: "'0042" };
  assert.equal(flowMutation(h, 'saveFlowEntry', { entry: different }).code, 'CONFLICT');
  const planner = h.original.getSheetByName('Flow Planner');
  assert.equal(planner.getLastRow(), 3);
  assert.equal(planner.cells[2][4], '=2+2');
  assert.equal(h.post({ action: 'readFlowMonth', month: '2026-12' }).data.entries[0].actualCents, 0);

  const updated = flowMutation(h, 'saveFlowEntry', {
    entry: { ...different, date: '2027-01-02', actualCents: null }, expectedRevision: saved.revision,
  });
  assert.equal(updated.success, true);
  assert.notEqual(updated.revision, saved.revision);
  assert.equal(planner.getLastRow(), 3);
  assert.equal(planner.cells[2][4], "'0042");
  assert.equal(flowMutation(h, 'saveFlowEntry', { entry: different, expectedRevision: saved.revision }).code, 'CONFLICT');
  assert.equal(flowMutation(h, 'saveFlowEntry', { entry: { ...different, id: 'changed-id' }, expectedRevision: updated.revision }).code, 'CONFLICT');
  assert.equal(flowMutation(h, 'deleteFlowEntry', { id: flowEntry.id, expectedRevision: saved.revision }).code, 'CONFLICT');
  const plans = h.post({ action: 'readFlowPlans' }).data;
  assert.deepEqual(plans.map(({ month }) => month), ['2026-12', '2027-01']);
  assert.equal(plans[0].openingCents, 45);
  assert.deepEqual(plans[0].entries, []);
  assert.deepEqual(plans[1].entries, [{ ...different, date: '2027-01-02', actualCents: null, revision: updated.revision }]);

  const archived = flowMutation(h, 'deleteFlowEntry', { id: flowEntry.id, expectedRevision: updated.revision });
  assert.equal(archived.archived, true);
  assert.equal(planner.getLastRow(), 3);
  assert.equal(planner.cells[2][0], flowEntry.id);
  assert.deepEqual(h.post({ action: 'readFlowMonth', month: '2027-01' }).data.entries, []);
  assert.deepEqual(h.post({ action: 'readFlowPlans' }).data.map(({ month }) => month), ['2026-12']);
  assert.equal(flowMutation(h, 'saveFlowEntry', { entry: flowEntry }).code, 'CONFLICT');
});

test('an unrelated Flow Planner tab and unexpected columns are protected on every operation', () => {
  const h = harness();
  authenticateFlowWrites(h);
  const unrelated = h.original.insertSheet('Flow Planner');
  unrelated.cells = [['id', 'Month', 'Notes'], ['user-row', '2026-12', 'Keep']];
  const before = JSON.stringify(unrelated.cells);
  for (const result of [
    h.post({ action: 'readFlowMonth', month: '2026-12' }),
    h.post({ action: 'readFlowPlans' }),
    flowMutation(h, 'saveFlowOpening', { month: '2026-12', openingCents: 4 }),
    flowMutation(h, 'saveFlowEntry', { entry: flowEntry }),
    flowMutation(h, 'saveFlowEntry', { entry: flowEntry, expectedRevision: 'stale' }),
    flowMutation(h, 'deleteFlowEntry', { id: flowEntry.id, expectedRevision: 'stale' }),
  ]) {
    assert.equal(result.success, false);
    assert.match(result.error, /different layout/);
  }
  assert.equal(JSON.stringify(unrelated.cells), before);

  unrelated.name = 'My own plan';
  const saved = flowMutation(h, 'saveFlowEntry', { entry: flowEntry });
  assert.equal(saved.success, true);
  const planner = h.original.getSheetByName('Flow Planner');
  planner.cells[0].push('Custom notes');
  const customized = JSON.stringify(planner.cells);
  assert.equal(flowMutation(h, 'deleteFlowEntry', { id: flowEntry.id, expectedRevision: saved.revision }).success, false);
  assert.equal(JSON.stringify(planner.cells), customized);
  assert.equal(JSON.stringify(unrelated.cells), before);
});

test('planner mutations return the verified complete month and skip revisions for unrelated months', () => {
  const h = harness();
  authenticateFlowWrites(h);
  const opening = flowMutation(h, 'saveFlowOpening', { month: '2026-12', openingCents: 1_000 });
  const saved = flowMutation(h, 'saveFlowEntry', { entry: flowEntry });
  const neighbor = { ...flowEntry, id: 'neighbor', description: 'Other entry', actualCents: null };
  const second = flowMutation(h, 'saveFlowEntry', { entry: neighbor });
  const sheet = h.original.getSheetByName('Flow Planner');
  for (let i = 0; i < 1000; i++) {
    sheet.cells.push([`past-${i}`, 'entry', '2026-11', '2026-11-05', 'Earlier', 'income', '', 1200, '', '']);
  }
  // Simulate a separate edit to a different entry since the client loaded this month.
  sheet.cells[3][4] = 'Updated elsewhere';
  const update = { ...flowEntry, actualCents: 200 };
  h.resetMetrics();
  const result = flowMutation(h, 'saveFlowEntry', { entry: update, expectedRevision: saved.revision });
  assert.equal(result.success, true);
  assert.equal(h.metrics.digests, 4, 'only pre-write target, saved target, opening and other monthly entry were hashed');
  assert.equal(h.metrics.writes, 1);
  assert.deepEqual(result.data, h.post({ action: 'readFlowMonth', month: '2026-12' }).data);
  assert.equal(result.data.openingRevision, opening.revision);
  assert.equal(result.data.entries[0].revision, result.revision);
  assert.equal(result.data.entries[1].description, 'Updated elsewhere');
  assert.notEqual(result.data.entries[1].revision, second.revision);
  assert.deepEqual(flowMutation(h, 'saveFlowEntry', { entry: update }).data, result.data);

  const deleted = flowMutation(h, 'deleteFlowEntry', { id: update.id, expectedRevision: result.revision });
  assert.deepEqual(deleted.data.entries.map(entry => entry.id), ['neighbor']);
  assert.deepEqual(deleted.data, h.post({ action: 'readFlowMonth', month: '2026-12' }).data);
  assert.deepEqual(flowMutation(h, 'deleteFlowEntry', { id: update.id, expectedRevision: result.revision }).data, deleted.data);

  sheet.cells.at(-1)[7] = { formula: '=1200', value: 1200 };
  h.resetMetrics();
  const blocked = flowMutation(h, 'saveFlowOpening', { month: '2026-12', openingCents: 30, expectedRevision: opening.revision });
  assert.match(blocked.error, /contains a formula/);
  assert.equal(h.metrics.writes, 0);
});
