// Run against a local build with VITE_ENABLE_UPGRADE_WRITES=true. All API calls are intercepted.
const { chromium, devices, webkit } = require('playwright');
const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const path = require('node:path');

async function mockSheets(context, origin) {
  const months = new Map();
  const writes = [];
  const monthReads = [];
  const unexpected = [];
  let revision = 0;
  let nextReceipt = 'snapshot';
  let heldWrite;
  function plan(month) {
    if (!months.has(month)) months.set(month, { month, openingCents: 0, entries: [] });
    return months.get(month);
  }
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const respond = (json, status = 200) => route.fulfill({ json, status });
    if (url.pathname === '/api/auth') return respond({ authenticated: true });
    if (url.pathname !== '/api/sheets' || request.method() !== 'POST') {
      unexpected.push(`${request.method()} ${url.pathname}`);
      return respond({ error: 'Unhandled fixture request' }, 400);
    }
    const input = request.postDataJSON();
    if (input.action === 'readMany') {
      return respond({ success: true, data: Object.fromEntries(input.sheets.map(name => [name, []])) });
    }
    if (input.action === 'readFlowMonth') {
      monthReads.push(input.month);
      return respond({ success: true, data: plan(input.month) });
    }
    if (heldWrite) {
      const pending = heldWrite;
      heldWrite = undefined;
      pending.start();
      await pending.finished;
    }
    const conflict = () => respond({ success: false, code: 'CONFLICT', error: 'Stale revision' }, 409);
    const nextRevision = String(++revision);
    const confirmation = (id, month, archived = false) => {
      const receipt = nextReceipt;
      nextReceipt = 'snapshot';
      if (receipt === 'uncertain') return respond({ error: 'Save response interrupted' }, 502);
      const result = { success: true, id, revision: nextRevision, archived };
      if (receipt === 'legacy') return respond(result);
      const data = structuredClone(month);
      if (receipt === 'stale') data.openingRevision = 'before-this-save';
      return respond({ ...result, data });
    };
    if (input.action === 'saveFlowOpening') {
      const month = plan(input.month);
      if ((input.expectedRevision || '') !== (month.openingRevision || '')) return conflict();
      month.openingCents = input.openingCents;
      month.openingRevision = nextRevision;
      writes.push(input.action);
      return confirmation(`opening-${input.month}`, month);
    }
    if (input.action === 'saveFlowEntry') {
      const entry = input.entry;
      const month = plan(entry.date.slice(0, 7));
      const entries = month.entries;
      const index = entries.findIndex(record => record.id === entry.id);
      if ((input.expectedRevision || '') !== (entries[index]?.revision || '')) return conflict();
      const saved = { ...entry, revision: nextRevision };
      if (index < 0) entries.push(saved);
      else entries[index] = saved;
      writes.push(input.action);
      return confirmation(entry.id, month);
    }
    if (input.action === 'deleteFlowEntry') {
      for (const month of months.values()) {
        const index = month.entries.findIndex(entry => entry.id === input.id);
        if (index < 0) continue;
        if (month.entries[index].revision !== input.expectedRevision) return conflict();
        month.entries.splice(index, 1);
        writes.push(input.action);
        return confirmation(input.id, month, true);
      }
      return conflict();
    }
    unexpected.push(input.action);
    return respond({ error: 'Unhandled fixture action' }, 400);
  });
  return {
    writes, monthReads, unexpected, plan,
    replyNextWrite: (receipt) => { nextReceipt = receipt; },
    holdNextWrite() {
      let start, release;
      const started = new Promise(resolve => { start = resolve; });
      const finished = new Promise(resolve => { release = resolve; });
      heldWrite = { start, finished };
      return { started, release };
    },
  };
}

async function main() {
  const origin = new URL(process.env.PREVIEW_URL || 'http://127.0.0.1:5173').origin;
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname), 'Use a local preview');
  const useWebKit = process.env.UI_BROWSER === 'webkit-iphone';
  const iPhone = useWebKit || process.env.UI_BROWSER === 'chromium-iphone';
  const browser = useWebKit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
    : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
  try {
    const context = await browser.newContext({
      ...(iPhone ? devices['iPhone 13'] : { viewport: { width: 1440, height: 1000 } }),
      serviceWorkers: 'block', timezoneId: 'Asia/Kolkata',
    });
    const { writes, monthReads, unexpected, plan, replyNextWrite, holdNextWrite } =
      await mockSheets(context, origin);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.print = () => { window.plannerPrintCalled = true; };
    });
    const press = locator => iPhone ? locator.tap() : locator.click();
    const button = name => page.getByRole('button', { name, exact: true });
    const selectMonth = page.getByLabel('Select month', { exact: true });
    const emptyMonth = page.getByText('Your month is ready. Add the first income or expense above.');
    const confirmForecast = async (closing, inHand) => {
      await page.locator('.flow-planner-closing').and(page.getByText(closing, { exact: true })).waitFor();
      await page.getByText(`In hand so far · ${inHand}`, { exact: true }).waitFor();
    };
    const openPlanner = async () => {
      if (iPhone) await press(button('Browse all pages'));
      await press(button('Flow Planner'));
      await page.getByRole('heading', { name: 'Flow Planner', exact: true }).waitFor();
    };
    const opening = page.getByRole('spinbutton', { name: /Opening cash in hand/i });
    async function addEntry(day, kind, description, amount) {
      await press(page.getByRole('button', { name: /Add entry/i }));
      const form = page.locator('form').filter({ has: button('Add to plan') });
      await form.getByLabel('Date', { exact: true }).fill(`2027-01-${day}`);
      await form.getByRole('combobox', { name: /^Type/ }).selectOption({ label: kind });
      await form.getByLabel('Description', { exact: true }).fill(description);
      await form.getByRole('spinbutton', { name: /planned/i }).fill(String(amount));
      await press(form.getByRole('button', { name: 'Add to plan' }));
      await form.waitFor({ state: 'hidden' });
    }
    async function setActual(description, amount, changing = false) {
      await press(button(`${changing ? 'Edit' : 'Record'} actual for ${description}`));
      await page.getByRole('spinbutton', { name: /Actual amount/i }).fill(String(amount));
      await press(button('Save actual'));
      await page.getByRole('spinbutton', { name: /Actual amount/i }).waitFor({ state: 'hidden' });
    }
    await page.goto(origin);
    await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
    await selectMonth.fill('2027-01');
    await openPlanner();
    await emptyMonth.waitFor();
    await confirmForecast('₹0', '₹0');
    assert.equal(writes.length, 0, 'viewing a blank month cannot write records');
    assert.equal(plan('2027-01').entries.length, 0);
    const initialReads = monthReads.length;
    await opening.fill('10000');
    await press(button('Save opening'));
    await addEntry('03', 'Expense', 'Rent', 8000);
    await addEntry('05', 'Income', 'Salary', 30000);
    await addEntry('12', 'Expense', 'Groceries', 4000);
    await addEntry('20', 'Income', 'Freelance', 5000);
    await addEntry('25', 'Expense', 'Electricity', 1500);
    await setActual('Rent', 8000);
    await setActual('Salary', 0);
    assert.equal(plan('2027-01').entries.find(entry => entry.description === 'Salary').actualCents, 0);
    await confirmForecast('₹1,500', '₹2,000');
    await setActual('Salary', 30000, true);
    await setActual('Groceries', 4500);
    const january = structuredClone(plan('2027-01'));
    await confirmForecast('₹31,000', '₹27,500');
    assert.equal(monthReads.length, initialReads, 'confirmed saves use the server snapshot without reading the month again');
    await press(button('Next month'));
    await page.getByText('February 2027', { exact: true }).first().waitFor();
    await emptyMonth.waitFor();
    await confirmForecast('₹0', '₹0');
    assert.equal(plan('2027-02').entries.length, 0);
    await press(button('Previous month'));
    await confirmForecast('₹31,000', '₹27,500');
    await page.reload();
    await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
    await selectMonth.fill('2027-01');
    await openPlanner();
    await confirmForecast('₹31,000', '₹27,500');
    assert.deepEqual(plan('2027-01'), january);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    const directory = process.env.UI_ARTIFACT_DIR || 'artifacts/ui';
    mkdirSync(directory, { recursive: true });
    await page.screenshot({ path: path.join(directory, `flow-planner-${iPhone ? 'iphone' : 'desktop'}.png`), fullPage: !iPhone });

    await press(button('Print preview'));
    const report = page.getByRole('dialog', { name: 'January 2027' });
    await report.waitFor();
    assert.deepEqual(await report.locator('.flow-paper-balances dd').allTextContents(), ['₹31,000', '₹27,500']);
    for (const entry of january.entries) await report.getByText(entry.description, { exact: true }).waitFor();
    await press(report.getByRole('button', { name: 'Print / Save PDF' }));
    await page.waitForFunction(() => window.plannerPrintCalled === true);
    if (!iPhone) {
      await page.emulateMedia({ media: 'print' });
      assert.equal(await page.locator('#root').isVisible(), false, 'application chrome excluded from print');
      assert.equal(await report.getByRole('button', { name: 'Back to planner' }).isVisible(), false);
      const pdf = await page.pdf({ path: path.join(directory, 'flow-planner.pdf'), preferCSSPageSize: true, printBackground: true });
      const mediaBox = /\/MediaBox\s*\[0\s+0\s+([\d.]+)\s+([\d.]+)\]/.exec(pdf.toString('latin1'));
      assert.ok(mediaBox && Math.abs(Number(mediaBox[1]) - 595.28) < 2 && Math.abs(Number(mediaBox[2]) - 841.89) < 2, 'PDF is portrait A4');
      await page.emulateMedia({ media: 'screen' });
    }
    await press(report.getByRole('button', { name: 'Back to planner' }));
    await report.waitFor({ state: 'hidden' });
    assert.equal(writes.length, 10, 'only explicit saves reached the in-memory API');
    const beforeEditReads = monthReads.length;
    await press(button('Edit actual for Groceries'));
    await press(button('Set pending'));
    await confirmForecast('₹31,500', '₹32,000');
    await press(button('Edit Groceries'));
    await page.getByRole('spinbutton', { name: /planned/i }).fill('3800');
    await press(button('Save changes'));
    await confirmForecast('₹31,700', '₹32,000');
    await press(button('Remove Groceries'));
    await press(button('Cancel'));
    assert.equal(writes.length, 12, 'cancelled removal did not change the sheet');
    await press(button('Remove Groceries'));
    await press(button('Remove entry'));
    await confirmForecast('₹35,500', '₹32,000');
    assert.equal(plan('2027-01').entries.length, 4);
    assert.equal(writes.length, 13);
    assert.equal(monthReads.length, beforeEditReads, 'editing, clearing actuals and deleting use the confirmed snapshots');

    plan('2027-01').entries.push({
      id: 'another-tab', date: '2027-01-02', description: 'Added in another tab',
      kind: 'expense', plannedCents: 10000, actualCents: null, revision: 'peer',
    });
    await opening.fill('10200');
    await press(button('Save opening'));
    await confirmForecast('₹35,600', '₹32,200');
    await page.getByText('Added in another tab', { exact: true }).waitFor();
    assert.equal(monthReads.length, beforeEditReads, 'the fast path applies the canonical month, including concurrent changes');

    for (const [receipt, value, closing, inHand] of [
      ['legacy', '10300', '₹35,700', '₹32,300'],
      ['stale', '10400', '₹35,800', '₹32,400'],
      ['uncertain', '10500', '₹35,900', '₹32,500'],
    ]) {
      const readsBefore = monthReads.length;
      const writesBefore = writes.length;
      replyNextWrite(receipt);
      await opening.fill(value);
      await press(button('Save opening'));
      await confirmForecast(closing, inHand);
      assert.equal(monthReads.length, readsBefore + 1, `${receipt} receives one verification read`);
      assert.equal(writes.length, writesBefore + 1, `${receipt} does not repeat the confirmed write`);
    }

    plan('2027-01').openingCents = 1055000;
    plan('2027-01').openingRevision = 'external-opening';
    await opening.fill('10600');
    const beforeConflict = monthReads.length;
    await press(button('Save opening'));
    await page.getByRole('alert').filter({ hasText: 'The latest plan is loaded for review.' }).waitFor();
    assert.equal(await opening.inputValue(), '10600', 'the draft survives the stale revision');
    await confirmForecast('₹35,950', '₹32,550');
    assert.equal(monthReads.length, beforeConflict + 1);
    await press(button('Save opening'));
    await confirmForecast('₹36,000', '₹32,600');

    const pending = holdNextWrite();
    try {
      await opening.fill('10700');
      await press(button('Save opening'));
      await pending.started;
      await press(button('Next month'));
      await emptyMonth.waitFor();
      const beforeReturning = monthReads.length;
      await press(button('Previous month'));
      await page.getByText('Loading the plan for January 2027…', { exact: true }).waitFor();
      assert.equal(monthReads.length, beforeReturning, 'returning to a month waits for its in-flight save');
    } finally {
      pending.release();
    }
    await confirmForecast('₹36,100', '₹32,700');
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    const browserLabel = `${useWebKit ? 'WebKit' : 'Chromium'}${iPhone ? ' in an emulated iPhone viewport' : ''}`;
    console.log(`Flow Planner passed on ${browserLabel}, including confirmed saves, revision/timeout recovery, month isolation, and print.`);
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
