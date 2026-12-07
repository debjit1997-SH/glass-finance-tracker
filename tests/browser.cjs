const { chromium, devices, webkit } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

async function checkIPhone(page, screenshot) {
  const overview = page.getByRole('heading', { name: 'Overview', exact: true });
  await overview.waitFor();
  assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), true);
  assert.match(await page.locator('meta[name="viewport"]').getAttribute('content'), /viewport-fit=cover/);
  await screenshot('webkit-iphone-portrait.png');

  const month = page.getByLabel('Select month', { exact: true });
  await month.fill('2026-10');
  await page.getByText('October 2026', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Next month', exact: true }).tap();
  await page.getByText('November 2026', { exact: true }).waitFor();

  const openNavigation = page.getByRole('button', { name: 'Browse all pages' });
  const drawer = page.getByRole('dialog', { name: 'Browse all pages' });
  await openNavigation.tap();
  const creditCards = drawer.getByRole('button', { name: 'Credit Cards', exact: true });
  await creditCards.scrollIntoViewIfNeeded();
  await creditCards.tap();
  await drawer.waitFor({ state: 'hidden' });
  await page.getByRole('heading', { name: 'Credit cards', exact: true }).waitFor();
  await page.getByText('Everyday card', { exact: true }).first().waitFor();
  await openNavigation.tap();
  await drawer.getByRole('button', { name: 'Dashboard', exact: true }).tap();
  await overview.waitFor();

  // Inject the landscape insets a device with a display cutout would supply.
  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--safe-left', '47px');
    document.documentElement.style.setProperty('--safe-right', '47px');
    document.documentElement.style.setProperty('--safe-bottom', '21px');
  });
  assert.equal(await page.evaluate(() => matchMedia('(orientation: landscape)').matches), true);
  const viewportBounds = (locator) => locator.evaluate((node) => {
    const { top, right, bottom, left } = node.getBoundingClientRect();
    return { top, right, bottom, left };
  });
  await openNavigation.tap();
  const drawerBounds = await viewportBounds(drawer);
  assert.ok(
    drawerBounds.left >= 46.5 && drawerBounds.bottom <= 369.5,
    `drawer respects landscape insets: ${JSON.stringify(drawerBounds)}`
  );
  assert.ok(await drawer.getByRole('navigation').evaluate((nav) => nav.scrollHeight > nav.clientHeight));
  await drawer.getByRole('button', { name: 'Close navigation' }).tap();

  await page.getByRole('button', { name: 'Add expense', exact: true }).tap();
  const expense = page.getByRole('dialog', { name: 'Record Expense' });
  await expense.waitFor();
  const expenseBounds = await viewportBounds(expense);
  assert.ok(expenseBounds.left >= 46.5 && expenseBounds.right <= 797.5, 'dialog respects side insets');
  assert.ok(
    expenseBounds.top >= 0 && expenseBounds.bottom <= 369.5,
    `dialog fits the landscape viewport: ${JSON.stringify(expenseBounds)}`
  );
  const expenseName = expense.getByPlaceholder('e.g. Grocery Supermarket, Uber, Dinner');
  await expenseName.fill('Sample expense');
  const paymentDate = expense.getByLabel('Expense / Due Date');
  await paymentDate.fill('2026-11-12');
  assert.equal(await paymentDate.inputValue(), '2026-11-12');
  const fieldSizes = await expense.locator('.glass-input').evaluateAll((fields) =>
    fields.map((field) => parseFloat(getComputedStyle(field).fontSize))
  );
  assert.ok(fieldSizes.length > 0 && fieldSizes.every((size) => size >= 16), 'touch form fields use at least 16px');
  await screenshot('webkit-iphone-landscape-dialog.png');
  await expense.getByRole('button', { name: 'Close dialog' }).tap();
  await expense.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);

  await openNavigation.tap();
  await drawer.getByRole('button', { name: 'Sign out' }).tap();
  await page.getByRole('heading', { name: 'Sign in to AuraFinance' }).waitFor();
  const password = page.getByLabel('Password', { exact: true });
  assert.ok(await password.evaluate((input) => parseFloat(getComputedStyle(input).fontSize)) >= 16);
  await password.fill('sample-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).tap();
  await overview.waitFor();
}

(async () => {
  const previewUrl = process.env.PREVIEW_URL || 'http://127.0.0.1:5173';
  const previewOrigin = new URL(previewUrl).origin;
  const screenshotDirectory = process.env.UI_ARTIFACT_DIR || 'artifacts/ui';
  fs.mkdirSync(screenshotDirectory, { recursive: true });

  const testIPhone = process.env.UI_BROWSER === 'webkit-iphone';
  const browser = testIPhone
    ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
    : await chromium.launch({
      ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      args: ['--no-sandbox'],
    });
  const context = await browser.newContext(testIPhone
    ? devices['iPhone 13']
    : { viewport: { width: 1440, height: 1000 } }
  );
  const page = await context.newPage();
  if (testIPhone) page.setDefaultTimeout(12000);
  const screenshot = (name) =>
    page.screenshot({
      path: path.join(screenshotDirectory, name),
      fullPage: !testIPhone,
    });
  let batchReads = 0;
  let externalWrites = 0;
  let authenticated = true;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const records = {
    Accounts: [
      {
        id: 'preview-bank',
        Name: 'Everyday bank',
        Type: 'bank',
        OpeningBalance: 45000,
      },
    ],
    'Income Tracker': [
      {
        id: 'preview-income',
        Date: '2026-11-01',
        Source: 'Monthly salary',
        ExpectedAmount: 60000,
        ActualAmount: 60000,
        ActualDate: '2026-11-01',
        Account: 'preview-bank',
        Status: 'Received',
      },
    ],
    'Expense Tracker': [
      {
        id: 'preview-expense',
        Date: '2026-11-10',
        Name: 'Groceries',
        Category: 'Groceries',
        ExpectedAmount: 3500,
        ActualAmount: 3500,
        ActualDate: '2026-11-10',
        Account: 'preview-bank',
        Status: 'Paid',
      },
    ],
    'EMI Tracker': [
      {
        id: 'preview-loan',
        LoanName: 'Home loan',
        Lender: 'Example bank',
        MonthlyAmount: 12000,
        OutstandingPrincipal: 450000,
        InterestRate: 8,
        DueDate: '2026-01-05',
        StartDate: '2026-01-05',
        Account: 'preview-bank',
        Status: 'Pending',
      },
    ],
    'Credit Card Tracker': [
      {
        id: 'cc-preview',
        CardName: 'Everyday card',
        CreditLimit: 100000,
        StatementDate: 17,
        PaymentDueDate: 7,
      },
      {
        id: 'ccb-preview',
        CardName: 'cc-preview',
        BillingMonth: '2026-11',
        StatementDate: '2026-11-17',
        BillAmount: 12000,
        AmountPaid: 0,
        PaymentDueDate: '2026-12-07',
        Status: 'Pending',
      },
    ],
    'Savings Goals': [
      {
        id: 'preview-goal',
        GoalName: 'Emergency fund',
        TargetAmount: 200000,
        CurrentSaved: 75000,
        TargetDate: '2027-12-01',
      },
    ],
  };
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== previewOrigin) return route.abort();
    if (url.pathname === '/api/auth') {
      if (request.method() === 'POST') {
        const { action, password } = request.postDataJSON();
        authenticated = action !== 'logout' && password === 'sample-password';
      }
      return route.fulfill({ json: { authenticated } });
    }
    if (url.pathname === '/api/sheets') {
      if (request.method() === 'POST') {
        const { action, sheets } = request.postDataJSON();
        if (action === 'readMany' && Array.isArray(sheets)) {
          batchReads++;
          return route.fulfill({
            json: {
              success: true,
              data: Object.fromEntries(
                sheets.map((sheet) => [sheet, records[sheet] || []])
              ),
            },
          });
        }
      }
      if (request.method() === 'GET')
        return route.fulfill({
          json: records[url.searchParams.get('sheet')] || [],
        });
      externalWrites++;
      return route.abort();
    }
    return route.continue();
  });
  await page.addInitScript(() =>
    localStorage.setItem(
      'gas_cache_settings',
      JSON.stringify([{ key: 'activeMonth', value: '2026-11' }])
    )
  );
  await page.goto(previewUrl);
  await page.getByText('Up to date', { exact: true }).waitFor({ state: 'attached' });
  const theme = () => page.locator('html').getAttribute('data-theme');
  assert.equal(await theme(), 'dark', 'a fresh session opens in dark mode');
  assert.ok(batchReads > 0, 'the dashboard loads through the Sheet API');

  const workspace = await page.locator('.workspace-surface').evaluate((node) => {
    const styles = getComputedStyle(node);
    return {
      blur: styles.backdropFilter,
      background: styles.backgroundColor,
      border: styles.borderTop,
      radius: styles.borderTopLeftRadius,
    };
  });
  assert.deepEqual(workspace, {
    blur: 'blur(24px)',
    background: 'rgba(18, 22, 28, 0.55)',
    border: '1px solid rgba(255, 255, 255, 0.12)',
    radius: '24px',
  }, 'workspace uses the requested glass surface');

  const artwork = page.locator('.ambient-backdrop');
  assert.equal(await artwork.getAttribute('data-artwork'), 'overview');
  const waitForSampledColor = (previousColor) => page.waitForFunction((previous) => {
    const shell = document.querySelector('.app-shell');
    const color = getComputedStyle(shell).getPropertyValue('--ambient-primary').trim();
    return /^rgb\(\d+ \d+ \d+\)$/.test(color) && color !== previous ? color : false;
  }, previousColor);
  const overviewPalette = await (await waitForSampledColor()).jsonValue();

  if (testIPhone) {
    await checkIPhone(page, screenshot);
    console.log(JSON.stringify({
      browser: `WebKit ${browser.version()}`,
      device: 'iPhone 13 profile',
      batchReads,
      externalWrites,
      pageErrors: errors,
    }));
    assert.equal(externalWrites, 0);
    assert.deepEqual(errors, []);
    await browser.close();
    return;
  }

  await screenshot('dashboard-dark.png');
  const chartPeriod = page.getByRole('group', { name: 'Cash flow period' });
  for (const period of ['3 months', '6 months']) {
    const option = chartPeriod.getByRole('button', { name: period, exact: true });
    await option.click();
    assert.equal(await option.getAttribute('aria-pressed'), 'true');
  }
  const newEntry = page.getByRole('button', { name: 'New entry', exact: true });
  await newEntry.click();
  await page.getByRole('banner').getByRole('button', { name: 'Record income', exact: true }).click();
  const incomeDialog = page.getByRole('dialog', { name: 'Record Income' });
  await incomeDialog.waitFor();
  await page.keyboard.press('Escape');
  await incomeDialog.waitFor({ state: 'hidden' });

  const creditCards = page.getByRole('button', { name: 'Credit Cards', exact: true });
  await creditCards.click();
  await page.getByText('Everyday card', { exact: true }).first().waitFor();
  assert.equal(await creditCards.getAttribute('aria-current'), 'page');
  assert.equal(await artwork.getAttribute('data-artwork'), 'activity');
  await waitForSampledColor(overviewPalette);
  await screenshot('cards-dark.png');
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await screenshot('cards-light.png');
  await page.reload();
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  assert.equal(await theme(), 'dark');
  await page.reload();
  await page.getByRole('button', { name: 'Switch to light mode' }).waitFor();
  assert.equal(await theme(), 'dark', 'theme choice persists after reload');
  await page.getByRole('button', { name: 'EMI & Payoff', exact: true }).click();
  await page.getByRole('button', { name: 'Foreclose', exact: true }).click();
  await page
    .getByRole('button', { name: 'Confirm loan closure', exact: true })
    .waitFor();
  await screenshot('foreclosure-dark.png');
  await page.keyboard.press('Escape');
  await page
    .getByRole('button', { name: 'Recurring & templates', exact: true })
    .click();
  await page.getByText('Income & expense templates', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Expenses', exact: true }).click();
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await page.getByText('Copy as new expense', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByText('Up to date', { exact: true }).waitFor({ state: 'attached' });
  await page.getByRole('heading', { name: 'Cash flow', exact: true }).waitFor();
  await screenshot('dashboard-mobile-dark.png');
  const mobileOverflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(await mobileOverflow(), false, 'dashboard fits the mobile viewport');
  await page.getByRole('button', { name: 'Browse all pages' }).click();
  await page.getByRole('button', { name: 'Credit Cards', exact: true }).click();
  await page.getByText('Everyday card', { exact: true }).first().waitFor();
  await screenshot('cards-mobile-dark.png');
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await screenshot('cards-mobile-light.png');
  const overflow = await mobileOverflow();
  console.log(
    JSON.stringify({
      externalWrites,
      batchReads,
      pageErrors: errors,
      mobileOverflow: overflow,
      screenshots: screenshotDirectory,
    })
  );
  if (externalWrites || errors.length || overflow)
    throw new Error('UI smoke checks failed');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
