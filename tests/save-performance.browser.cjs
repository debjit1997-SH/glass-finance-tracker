// Run against a loopback preview built with VITE_ENABLE_UPGRADE_WRITES=true.
// All API traffic, including authentication, is mocked before the app opens.
const assert = require('node:assert/strict');
const { chromium, devices, webkit } = require('playwright');

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

async function interceptSheets(context, previewOrigin) {
  const events = [];
  const expenseIds = [];
  const account = { id: 'test-bank', Name: 'Test bank', Type: 'bank', OpeningBalance: 4500 };
  const grocery = { id: 'test-cat', Category: 'Groceries', MonthlyBudget: 1000 };
  const records = { Accounts: [account], 'Budget vs Actual': [grocery], 'Expense Tracker': [], 'Income Tracker': [] };
  let reply = deferred();
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== previewOrigin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const respond = (json, status = 200) => route.fulfill({ json, status });
    if (url.pathname === '/api/auth') return respond({ authenticated: true });
    if (url.pathname !== '/api/sheets') return respond({ error: 'Unknown fixture path' }, 404);
    if (route.request().method() === 'GET') {
      const sheet = url.searchParams.get('sheet');
      events.push('read ' + sheet);
      return respond(records[sheet] || []);
    }
    const input = route.request().postDataJSON();
    events.push(input.action);
    if (input.action === 'readMany') {
      return respond({ success: true, data: Object.fromEntries(input.sheets.map(s => [s, records[s] || []])) });
    }
    if (input.action !== 'create' || !['Expense Tracker', 'Income Tracker'].includes(input.sheet)) {
      return respond({ success: false, error: 'Unexpected fixture action' }, 400);
    }
    if (input.sheet === 'Expense Tracker') expenseIds.push(input.row.id);
    const outcome = await reply.promise;
    if (outcome === 'reject') return respond({ success: false, error: 'Synthetic rejection. Try again.' }, 422);
    // Return a canonical field unlike the draft, including a server revision that a later edit can use.
    const serverFields = input.sheet === 'Income Tracker'
      ? { Source: 'Confirmed salary', _revision: 'income-rev-1' }
      : { Name: 'Confirmed groceries', _revision: 'expense-rev-1' };
    const row = { ...input.row, ...serverFields };
    records[input.sheet].push(row);
    return respond({ success: true, id: row.id, revision: row._revision, row });
  });
  return { events, expenseIds, release(outcome) { const previous = reply; reply = deferred(); previous.resolve(outcome); } };
}

async function run() {
  const origin = new URL(process.env.PREVIEW_URL || 'http://127.0.0.1:5173').origin;
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname));
  const mobile = process.env.UI_BROWSER === 'webkit-iphone';
  const browser = mobile
    ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
    : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
  try {
    const context = await browser.newContext({
      ...(mobile ? devices['iPhone 13'] : { viewport: { width: 1440, height: 900 } }),
      reducedMotion: 'reduce', timezoneId: 'Asia/Kolkata', serviceWorkers: 'block',
    });
    const { events, expenseIds, release } = await interceptSheets(context, origin);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const button = (parent, name) => parent.getByRole('button', { name, exact: true });
    const press = control => mobile ? control.tap() : control.click();
    const cache = store => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]'), 'gas_cache_' + store);
    const navigate = async label => {
      if (mobile) {
        await press(button(page, 'Browse all pages'));
        return press(button(page.getByRole('dialog', { name: 'Browse all pages' }), label));
      }
      return press(button(page, label));
    };
    await page.goto(origin);
    await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
    const upToDate = page.getByText('Up to date', { exact: true });
    await upToDate.waitFor({ state: 'attached' });
    await navigate('Expenses');
    await page.getByRole('heading', { name: 'Monthly Expenses' }).waitFor();
    await press(button(page, 'Record Expense'));
    const dialog = page.getByRole('dialog', { name: 'Record Expense' });
    await dialog.waitFor();
    const name = dialog.getByPlaceholder('e.g. Grocery Supermarket, Uber, Dinner');
    const amount = dialog.getByRole('spinbutton').first();
    const save = dialog.locator('button[type=submit]');
    await name.fill('Draft groceries');
    await amount.fill('350');
    const effect = control => control.evaluate(node => getComputedStyle(node).animationName);
    const routeView = page.locator('.workspace-page');
    assert.equal(await effect(dialog), 'none', 'dialog respects reduced motion');
    assert.equal(await effect(routeView), 'none', 'route respects reduced motion');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert.notEqual(await effect(dialog), 'none', 'dialog provides its standard motion');
    assert.notEqual(await effect(routeView), 'none', 'route provides its standard motion');
    await page.emulateMedia({ reducedMotion: 'reduce' });

    // Hold each response until the pending UI and deduplication checks are finished.
    const submitPending = async (control, input, store) => {
      const before = await cache(store);
      const createRequested = page.waitForRequest(request => {
        const u = new URL(request.url());
        return u.pathname === '/api/sheets' && request.method() === 'POST'
          && request.postDataJSON().action === 'create';
      });
      const start = events.length;
      await press(control);
      await createRequested;
      assert.ok(await control.isDisabled(), 'a second submit is blocked while saving');
      assert.ok(await input.isDisabled(), 'pending draft fields stay locked');
      assert.equal(await control.evaluate(node => node.form.getAttribute('aria-busy')), 'true');
      await control.evaluate(button => button.click());
      await page.keyboard.press('Enter');
      await page.getByText('Saving to Sheets…', { exact: true }).waitFor({ state: 'attached' });
      assert.equal(await upToDate.count(), 0, 'sync must not report a completed write early');
      assert.equal(await page.getByText(await input.inputValue(), { exact: true }).count(), 0,
        'the draft cannot appear as a recorded transaction while its write is pending');
      assert.deepEqual(await cache(store), before, 'an unconfirmed record must not enter the saved cache');
      return start;
    };
    const failedStart = await submitPending(save, name, 'expenses');
    assert.ok(await button(dialog, 'Close dialog').isDisabled());
    assert.ok(await button(dialog, 'Cancel').isDisabled());
    await page.keyboard.press('Escape');
    assert.ok(await dialog.isVisible(), 'a pending write cannot dismiss the draft');
    release('reject');
    await dialog.getByRole('alert').filter({ hasText: 'Synthetic rejection. Try again.' }).waitFor();
    await page.waitForFunction(() => !document.querySelector('dialog[open] button[type=submit]')?.disabled);
    assert.deepEqual(events.slice(failedStart), ['create'], 'failed create issued one Sheet request');
    assert.equal(await name.inputValue(), 'Draft groceries');
    assert.equal(await amount.inputValue(), '350');
    assert.deepEqual(await cache('expenses'), []);

    const successStart = await submitPending(save, name, 'expenses');
    release('confirm');
    await dialog.waitFor({ state: 'hidden' });
    await page.getByText('Confirmed groceries', { exact: true }).waitFor();
    await upToDate.waitFor({ state: 'attached' });
    assert.deepEqual(events.slice(successStart), ['create'], 'normal save needs exactly one Sheet request');
    const saved = await cache('expenses');
    assert.equal(saved.length, 1);
    assert.equal(saved[0].name, 'Confirmed groceries');
    assert.equal(saved[0]._revision, 'expense-rev-1');
    assert.ok(expenseIds[0], 'generated a stable record id');
    assert.deepEqual(expenseIds, [expenseIds[0], expenseIds[0]], 'manual retry reuses the original id');
    await press(button(page, 'Record Expense'));
    await name.fill('Draft groceries');
    await amount.fill('350');
    const nextStart = await submitPending(save, name, 'expenses');
    release('confirm');
    await dialog.waitFor({ state: 'hidden' });
    assert.notEqual(expenseIds[2], expenseIds[0], 'a new intentional expense gets a new ID');
    assert.deepEqual(events.slice(nextStart), ['create']);
    assert.equal((await cache('expenses')).length, 2);

    await navigate('Dashboard');
    await page.getByRole('heading', { name: 'Quick entry', exact: true }).waitFor();
    const quickName = page.getByPlaceholder('Coffee, salary…');
    const quick = page.locator('form').filter({ has: quickName });
    await quick.getByRole('combobox', { name: /^Type/ }).selectOption('Income');
    await quickName.fill('Draft salary');
    await quick.getByLabel(/Amount/).fill('750');
    await quick.getByRole('combobox', { name: /^Account/ }).selectOption('test-bank');
    const quickSubmit = quick.locator('button[type=submit]');
    const quickStart = await submitPending(quickSubmit, quickName, 'incomes');
    assert.equal(await quickName.inputValue(), 'Draft salary');
    assert.equal(await page.getByText('Saved to Google Sheets.', { exact: true }).count(), 0);
    release('confirm');
    await page.getByText('Saved to Google Sheets.', { exact: true }).waitFor();
    assert.deepEqual(events.slice(quickStart), ['create'], 'dashboard Quick entry uses one Sheet request');
    const incomes = await cache('incomes');
    assert.equal(incomes.length, 1);
    assert.equal(incomes[0].source, 'Confirmed salary');
    assert.equal(incomes[0]._revision, 'income-rev-1');
    assert.deepEqual(errors, []);
    console.log(`Save and retry with one request, canonical record, revision and reduced motion passed on ${mobile ? 'iPhone WebKit' : 'desktop Chromium'}.`);
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
