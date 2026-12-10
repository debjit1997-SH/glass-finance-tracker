import test from 'node:test';
import assert from 'node:assert/strict';
import {
  signSession,
  validSession,
  sameOrigin,
} from '../server/finance-auth.js';
import handler from '../api/sheets.js';
process.env.APP_PASSWORD = 'example-password-for-tests-only';
process.env.SESSION_SECRET = 'x'.repeat(40);
test('signed session accepts only untampered, unexpired cookies', () => {
  const now = Date.now(),
    token = signSession(now);
  assert(validSession({ headers: { cookie: 'aura_session=' + token } }, now));
  assert(
    !validSession({ headers: { cookie: 'aura_session=' + token + 'x' } }, now)
  );
  assert(
    !validSession(
      { headers: { cookie: 'aura_session=' + token } },
      now + 8 * 86400000
    )
  );
});
test('cross-origin mutations are rejected', () => {
  assert(
    sameOrigin({ headers: { origin: 'https://app.test', host: 'app.test' } })
  );
  assert(
    !sameOrigin({ headers: { origin: 'https://other.test', host: 'app.test' } })
  );
});
test('proxy does not contact Google without a session', async () => {
  let calls = 0;
  global.fetch = async () => {
    calls++;
    throw new Error('Network forbidden');
  };
  let body;
  const res = {
    setHeader() {},
    end(v) {
      body = JSON.parse(v);
    },
  };
  await handler(
    { headers: {}, method: 'GET', url: '/api/sheets?sheet=Accounts' },
    res
  );
  assert.equal(res.statusCode, 401);
  assert.equal(calls, 0);
  assert(body.error);
});

test('authenticated proxy uses server secret and never returns it', async () => {
  process.env.GAS_WEB_APP_URL =
    'https://script.google.com/macros/s/test-deployment/exec';
  process.env.GAS_SHARED_SECRET = 'server-only-secret-'.repeat(3);
  let forwarded;
  global.fetch = async (_, options) => {
    forwarded = JSON.parse(options.body);
    return { ok: true, json: async () => [{ id: 'x', Name: 'Example' }] };
  };
  let body;
  const res = {
    setHeader() {},
    end(value) {
      body = JSON.parse(value);
    },
  };
  await handler(
    {
      headers: { cookie: 'aura_session=' + signSession() },
      method: 'GET',
      url: '/api/sheets?sheet=Accounts',
    },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(forwarded.token, process.env.GAS_SHARED_SECRET);
  assert.equal(forwarded.action, 'read');
  assert(!JSON.stringify(body).includes(process.env.GAS_SHARED_SECRET));
});
test('old or unverified backend is rejected before mutation', async () => {
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return { ok: true, json: async () => ({ error: 'Unknown action' }) };
  };
  const res = { setHeader() {}, end() {} };
  await handler(
    {
      headers: {
        cookie: 'aura_session=' + signSession(),
        origin: 'https://app.test',
        host: 'app.test',
      },
      method: 'POST',
      url: '/api/sheets',
      body: { action: 'create', sheet: 'Accounts', id: 'x', row: { id: 'x' } },
    },
    res
  );
  assert.equal(res.statusCode, 409);
  assert.equal(calls, 1);
});

test('planner read and write requests use authenticated, scoped proxy actions', async () => {
  process.env.GAS_WEB_APP_URL = 'https://script.google.com/macros/s/test-planner/exec';
  process.env.GAS_SHARED_SECRET = 'server-only-secret-'.repeat(3);
  const forwarded = [];
  global.fetch = async (_, options) => {
    const request = JSON.parse(options.body);
    forwarded.push(request);
    const result = request.action === 'verifiedMutation'
      ? { success: true, id: request.entry.id, revision: 'confirmed' }
      : { success: true, data: { month: request.month, openingCents: 0, entries: [] } };
    return { ok: true, json: async () => result };
  };
  const invoke = async (input, authenticated = true) => {
    let result;
    const res = { setHeader() {}, end(body) { result = JSON.parse(body); } };
    await handler({
      headers: {
        ...(authenticated ? { cookie: 'aura_session=' + signSession() } : {}),
        origin: 'https://app.test',
        host: 'app.test',
      },
      method: 'POST',
      url: '/api/sheets',
      body: { ...input, token: 'client-supplied' },
    }, res);
    return { status: res.statusCode, result };
  };

  const month = '2026-12';
  assert.equal((await invoke({ action: 'readFlowMonth', month }, false)).status, 401);
  assert.deepEqual(await invoke({ action: 'readFlowMonth', month }), {
    status: 200,
    result: { success: true, data: { month, openingCents: 0, entries: [] } },
  });
  const entry = { id: 'planner-1', date: '2026-12-05', description: 'Rent', kind: 'expense', plannedCents: 20_000, actualCents: null };
  assert.equal((await invoke({ action: 'saveFlowEntry', entry, expectedRevision: 'previous' })).status, 200);
  assert.equal(forwarded.length, 2);
  assert.equal(forwarded[0].action, 'readFlowMonth');
  assert.equal(forwarded[0].month, month);
  assert.equal(forwarded[0].operation, undefined);
  assert.equal(forwarded[1].action, 'verifiedMutation');
  assert.equal(forwarded[1].operation, 'saveFlowEntry');
  assert.deepEqual(forwarded[1].entry, entry);
  assert.equal(forwarded[1].expectedRevision, 'previous');
  assert(forwarded.every((request) => request.token === process.env.GAS_SHARED_SECRET));
});
