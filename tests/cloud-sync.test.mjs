import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { mapProductToKey } from '../src/worker.js';

const origin = 'https://vroomi.invalid';
const secret = 'local synthetic test secret for Vroomi';
const sub = 'test-driver';
const token = 'v2.' + Buffer.alloc(32, 7).toString('base64url');
const sessionKey = createHmac('sha256', secret).update('vroomi/session/v2:' + token).digest('base64url');
const cookie = '__Host-vroomi_session=' + token;
const t = Date.now() - 600_000;
const day = '2026-12-11';
const slot = (value) => ({ present: true, value });
const noSlot = { present: false };
const ledger = (id, extra = {}) => ({
  id, updatedAt: t, isoDate: day, payout: 460, km: 30, energyCost: 120, extra: 10,
  wearCost: 0, cashFlow: 330, net: 330, platform: 'Grab', ...extra
});

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  db.prepare('INSERT INTO user_sync (google_sub, updated_at) VALUES (?, ?)').run(sub, 0);
  db.prepare('INSERT INTO auth_sessions VALUES (?, ?, ?, ?, ?)').run(sessionKey, sub, origin, t, Date.now() + 3_600_000);
  let holdReads;
  let afterRevisionRead;
  const env = { GOOGLE_CLIENT_ID: 'test-id', GOOGLE_CLIENT_SECRET: 'test-only', SESSION_SECRET: secret, AUTH_ALLOWED_ORIGINS: origin, DB: {
    prepare(sql) {
      return { bind(...args) {
        return {
          async first() {
            const row = db.prepare(sql).get(...args);
            if (sql.startsWith('SELECT u.payload')) {
              if (holdReads) await holdReads.pause();
              if (afterRevisionRead) {
                const action = afterRevisionRead;
                afterRevisionRead = null;
                action();
              }
            }
            return row;
          },
          run() { return { success: true, meta: { changes: db.prepare(sql).run(...args).changes } }; }
        };
      } };
    },
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const results = statements.map(statement => statement.run());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
  } };
  async function sync(method = 'GET', body, overrides = {}) {
    const response = await worker.fetch(new Request(origin + '/api/sync', {
      method, headers: { Cookie: cookie, 'Content-Type': 'application/json', Origin: origin, 'X-Vroomi-Owner': sub, ...overrides },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    }), env, {});
    return { status: response.status, cache: response.headers.get('Cache-Control'), ...await response.json() };
  }
  return {
    db, sync, env,
    afterRead(action) { afterRevisionRead = action; },
    raceTwoReads() {
      let count = 0;
      let release;
      const ready = new Promise((resolve) => { release = resolve; });
      holdReads = { pause: async () => { if (++count >= 2) { holdReads = null; release(); } await ready; } };
    }
  };
}

function v24(payload) {
  const { logs, dailyFixed, config, deletedIds, carCare, sosData, darkMode } = payload;
  return { schemaVersion: 3, logs, dailyFixed, config, deletedIds, carCare, sosData, darkMode };
}

const v25 = (baseUpdatedAt, payload, edits = []) => ({ syncVersion: 2, accountId: sub, baseUpdatedAt, payload, edits });

test('V2.4/V2.5 alternate for five rounds using the actual Worker API and SQLite CAS', async () => {
  const { sync } = fixture();
  const original = ledger(100, { note: 'V2.4 already in production' });
  const initial = { logs: [original, ledger(101)], dailyFixed: { [day]: 0 }, config: { price: 35, eff: 14 },
    carCare: { taxDate: '2027-01-01' }, deletedIds: {} };
  assert.equal((await sync('POST', v24(initial))).status, 200);
  let last = await sync();
  const protectedData = {
    fuelLogs: [{ id: 710, updatedAt: t, isoDate: day, brand: 'ปตท.', baht: 185.25 }],
    liveTrips: [{ id: 810, updatedAt: t, isoDate: day, amount: 235.75, closedShiftId: null }]
  };
  for (let round = 1; round <= 5; round++) {
    const newer = ledger(100, { updatedAt: t + round * 20, note: 'V2.5 round ' + round, tip: 32.75,
      tipItems: [20, 12.75], cashFlow: 362.75, net: 362.75 });
    const modern = v25(last.updatedAt, {
      logs: [newer, ledger(300 + round)], ...protectedData,
      dailyTax: { [day]: 9 }, dailyFixed: { [day]: 0 }
    }, round === 1 ? [
      { path: ['carCare', 'gasTankDate'], from: noSlot, to: slot('2027-11-27') },
      { path: ['carCare', 'taxDate'], from: slot('2027-01-01'), to: slot('2027-02-01') },
      { path: ['config', 'secondaryEff'], from: noSlot, to: slot(12.5) }
    ] : []);
    assert.equal((await sync('POST', modern)).status, 200);

    // The legacy app submits its old fields and explicitly saves a ledger edit.
    const legacy = v24({
      ...initial, logs: [ledger(100, { updatedAt: t + round * 20 + 1, note: 'V2.4 round ' + round }), ledger(101), ledger(200 + round)],
      ...(round >= 2 ? { deletedIds: { '101': t + 47 } } : {}),
      dailyFixed: { [day]: 999 }
    });
    assert.equal((await sync('POST', legacy)).status, 200);
    last = await sync();
    assert.equal(last.cache, 'no-store');
    const { payload } = last;
    assert.deepEqual(payload.fuelLogs, protectedData.fuelLogs);
    assert.deepEqual(payload.liveTrips, protectedData.liveTrips);
    assert.equal(payload.dailyFixed[day], 0);
    assert.equal(payload.dailyTax[day], 9);
    assert.equal(payload.config.secondaryEff, 12.5);
    assert.deepEqual(payload.carCare, { taxDate: '2027-02-01', gasTankDate: '2027-11-27' });
    const record = payload.logs.find(({ id }) => id === 100);
    assert.equal(record.tip, 32.75);
    assert.deepEqual(record.tipItems, [20, 12.75]);
    assert.equal(record.cashFlow, 362.75);
    assert.equal(record.note, 'V2.4 round ' + round);
    assert.equal(payload.logs.some(({ id }) => id === 101), round === 1);
    assert.equal(payload.logs.length, (round === 1 ? 2 : 1) + round * 2);
  }
  // Even an old request with a later edit timestamp cannot resurrect an explicit deletion.
  assert.equal((await sync('POST', v24({ logs: [ledger(101, { updatedAt: t + 5000 })] }))).status, 200);
  assert.equal((await sync()).payload.logs.length, 11);
});

test('SQLite CAS cannot write after the authenticated session is revoked between read and write', async () => {
  const { db, sync, afterRead } = fixture();
  await sync('POST', v24({ logs: [ledger(191)] }));
  const before = await sync();
  afterRead(() => db.prepare('DELETE FROM auth_sessions WHERE session_key = ?').run(sessionKey));
  const response = await sync('POST', v25(before.updatedAt, { logs: [ledger(192)] }));
  assert.equal(response.status, 401);
  assert.equal('payload' in response, false);
  const row = db.prepare('SELECT payload, updated_at FROM user_sync WHERE google_sub = ?').get(sub);
  assert.equal(row.updated_at, before.updatedAt);
  assert.deepEqual(JSON.parse(row.payload), before.payload);
});

test('Plus fields survive older saves and explicitly cleared fields do not return after sync', async () => {
  const { sync } = fixture();
  const original = ledger(195, {plusFinance:{version:1,grossSatang:50000},plusShiftPeriod:'morning'});
  const before = await sync();
  assert.equal((await sync('POST', v25(before.updatedAt, {logs:[original]}))).status,200);
  assert.equal((await sync('POST', v24({logs:[ledger(195, {updatedAt:t+1})]}))).status,200);
  let current = await sync();
  assert.deepEqual(current.payload.logs[0].plusFinance,original.plusFinance);
  assert.equal(current.payload.logs[0].plusShiftPeriod,'morning');
  const cleared = ledger(195, {updatedAt:t+2,plusFinance:null,plusShiftPeriod:null});
  assert.equal((await sync('POST', v25(current.updatedAt, {logs:[cleared]}))).status,200);
  current = await sync();
  assert.equal((await sync('POST', v25(current.updatedAt, {logs:[original]}))).status,200);
  assert.equal((await sync()).payload.logs[0].plusFinance,null);
  assert.equal((await sync()).payload.logs[0].plusShiftPeriod,null);
});

test('real SQLite serializes concurrent same-revision writes and permits a safe rebase', async () => {
  const f = fixture();
  await f.sync('POST', v24({ logs: [ledger(111)] }));
  const before = await f.sync();
  f.raceTwoReads();
  const replies = await Promise.all([f.sync('POST', v25(before.updatedAt, { logs: [ledger(112)] })),
    f.sync('POST', v25(before.updatedAt, { logs: [ledger(113)] }))]);
  assert.deepEqual(replies.map(({ status }) => status).sort(), [200, 409]);
  const stale = replies.find(({ status }) => status === 409);
  assert.equal(stale.error, 'stale_revision');
  const record = stale.payload.logs.some(({ id }) => id === 112) ? 113 : 112;
  assert.equal((await f.sync('POST', v25(stale.updatedAt, { logs: [ledger(record)] }))).status, 200);
  assert.deepEqual((await f.sync()).payload.logs.map(({ id }) => id).sort(), [111, 112, 113]);
});

test('concurrent legacy writes retry the row CAS without removing either record', async () => {
  const f = fixture();
  await f.sync('POST', v24({ logs: [ledger(120)] }));
  f.raceTwoReads();
  const replies = await Promise.all([f.sync('POST', v24({ logs: [ledger(121)] })),
    f.sync('POST', v24({ logs: [ledger(122)] }))]);
  assert.deepEqual(replies.map(({ status }) => status), [200, 200]);
  assert.deepEqual((await f.sync()).payload.logs.map(({ id }) => id).sort(), [120, 121, 122]);
});

test('stale edits and deletions lose; newer explicit Undo survives legacy replay', async () => {
  const { sync } = fixture();
  await sync('POST', v24({ logs: [ledger(21, { updatedAt: t + 7, note: 'canonical' })] }));
  await sync('POST', v24({ logs: [ledger(21, { updatedAt: t + 6, note: 'stale' })], deletedIds: { 21: t + 6 } }));
  let current = await sync();
  assert.equal(current.payload.logs[0].note, 'canonical');
  await sync('POST', v24({ deletedIds: { 21: t + 8 } }));
  current = await sync();
  assert.deepEqual(current.payload.logs, []);
  // A different recorded-deletion time is not permission to restore.
  await sync('POST', v25(current.updatedAt, { logs: [ledger(21, { updatedAt: t + 10 })], restoredIds: { 21: t + 7 } }));
  current = await sync();
  assert.deepEqual(current.payload.logs, []);
  await sync('POST', v25(current.updatedAt, { logs: [ledger(21, { updatedAt: t + 10 })], restoredIds: { 21: t + 8 } }));
  await sync('POST', v24({ deletedIds: { 21: t + 8 } }));
  current = await sync();
  assert.equal(current.payload.logs[0].id, 21);
  assert.equal(current.payload.restoredIds[21], t + 8);
  await sync('POST', v24({ deletedIds: { 21: t + 11 } }));
  assert.deepEqual((await sync()).payload.logs, []);
});

test('settings use field preconditions, keep independent fields and do not resurrect removals', async () => {
  const { sync } = fixture();
  const initial = { config: { eff: 14, price: 40, dailyGoalsByDate: { [day]: 1000 } },
    carCare: { taxDate: '2027-03-01' } };
  await sync('POST', v24(initial));
  let current = await sync();
  let result = await sync('POST', v25(current.updatedAt, {}, [
    { path: ['config', 'eff'], from: slot(14), to: slot(15) },
    { path: ['config', 'dailyGoalsByDate', day], from: slot(1000), to: noSlot }
  ]));
  assert.deepEqual(result.conflicts, []);
  await sync('POST', v24(initial));
  current = await sync();
  assert.deepEqual(current.payload.config.dailyGoalsByDate, {});
  result = await sync('POST', v25(current.updatedAt, { logs: [ledger(212)] }, [
    { path: ['config', 'eff'], from: slot(14), to: slot(18) },
    { path: ['carCare', 'taxDate'], from: slot('2027-03-01'), to: slot('2027-04-01') }
  ]));
  assert.equal(result.payload.config.eff, 15);
  assert.equal(result.payload.carCare.taxDate, '2027-04-01');
  assert.equal(result.payload.logs[0].id, 212);
  assert.deepEqual(result.conflicts.map(({ path }) => path), [['config', 'eff']]);
});

test('rejected input, wrong account, bad origin and unreadable stored payload never overwrite the row', async () => {
  const { sync, db } = fixture();
  const old = await sync('POST', v24({ logs: [ledger(13)] }));
  assert.equal((await sync('POST', { logs: [null] })).status, 400);
  assert.equal((await sync('POST', { logs: [ledger(12)] }, { Origin: 'https://unrelated.invalid' })).status, 403);
  assert.equal((await sync('POST', { ...v25(old.updatedAt, {}), accountId: 'another-driver' })).status, 409);
  assert.equal((await sync('POST', v24({ logs: [ledger(14, { note: 'ก'.repeat(700_000) })] }))).status, 413);
  assert.equal((await sync()).updatedAt, old.updatedAt);
  db.prepare('UPDATE user_sync SET payload = ? WHERE google_sub = ?').run('[invalid', sub);
  assert.equal((await sync('POST', v24({ logs: [ledger(14)] }))).status, 503);
  assert.equal(db.prepare('SELECT payload FROM user_sync WHERE google_sub = ?').get(sub).payload, '[invalid');
});

test('fuel mapping and partial provider failure keep explicit reference status', async () => {
  const products = {
    'Gasohol E85': 'e85', 'เบนซิน 95': 'benzine95', 'Super Power GSH 95': 'g95_premium',
    'ดีเซล B20': 'diesel_b20', 'Hi Premium Diesel S': 'diesel_premium', 'Diesel B7': 'diesel',
    'Gasohol 95': 'g95', 'Hi Premium 97': null
  };
  for (const [label, expected] of Object.entries(products)) assert.equal(mapProductToKey(label), expected);
  assert.equal(mapProductToKey('เบนซิน', 'PTT'), 'benzine95');
  assert.equal(mapProductToKey('เบนซิน', 'Bangchak'), null);
  assert.equal(mapProductToKey('เบนซินแก๊สโซฮอล์ 95', 'PTT'), 'g95');
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  const pttProducts = [
    ['Gasohol E85', 31.38], ['เบนซิน', 47.68], ['Super Power GSH 95', 47.05],
    ['ดีเซล B20', 32.90], ['Hi Premium Diesel S', 49.05]
  ];
  const soap = '<CurrentOilPriceResult>'
    + pttProducts.map(([label, price]) => `<FUEL><PRODUCT>${label}</PRODUCT><PRICE>${price}</PRICE></FUEL>`).join('')
    + '<FUEL><PRODUCT>Gasohol 95</PRODUCT><PRICE>45000</PRICE></FUEL></CurrentOilPriceResult>';
  const cacheKeys = [];
  globalThis.caches = { default: { match: async (req) => { cacheKeys.push(req.url); }, put: async () => {} } };
  globalThis.fetch = async (url) => String(url).includes('bangchak')
    ? new Response(JSON.stringify([{ OilList: [{ OilName: 'Diesel B7', PriceToday: '40', PriceTomorrow: '40.50' }] }]))
    : new Response(soap);
  try {
    const route = () => worker.fetch(new Request(origin + '/api/oil-prices'), {}, { waitUntil() {} });
    const actual = await (await route()).json();
    for (const [index, key] of ['e85', 'benzine95', 'g95_premium', 'diesel_b20', 'diesel_premium'].entries()) {
      assert.equal(actual.prices[key], pttProducts[index][1]);
      assert.deepEqual(actual.priceMeta[key], { provider: 'PTT', live: true });
    }
    assert.equal(actual.priceMeta.g95.live, false);
    assert.equal(actual.tomorrowDiff.diesel, .5);
    assert.equal(actual.tomorrowDiff.e85, 0);
    assert.equal(actual.forecastAvailable, true);
    assert.equal(actual.schema, 'v251');
    assert.ok(cacheKeys[0].endsWith('schema=v251'));
    globalThis.fetch = async (url) => String(url).includes('bangchak')
      ? new Response(JSON.stringify([{ OilList: [{ OilName: 'Diesel B7', PriceToday: '40' }] }]))
      : new Response(soap);
    assert.equal((await (await route()).json()).forecastAvailable, false);
    globalThis.fetch = async () => { throw Error('fixture network failure'); };
    const fallback = await (await route()).json();
    assert.equal(fallback.live, false);
    assert.equal(fallback.forecastAvailable, false);
    assert.equal(fallback.hasTomorrowChange, false);
    assert.equal(fallback.cacheTtlSeconds, 60);
    assert.equal(fallback.priceMeta.e85.live, false);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.caches = originalCaches;
  }
});

test('legacy edits preserve dual-fuel context; repeated trip links fail atomically', async () => {
  const { sync } = fixture();
  const ids = [{ id: 790, amount: 340.25 }];
  const dualMeta = { gasCost: 80, petrolCost: 40 };
  let updatedAt = (await sync()).updatedAt;
  await sync('POST', v25(updatedAt, { logs: [ledger(601, { dualMeta, tripItems: ids })],
    liveTrips: [{ id: 790, updatedAt: t, isoDate: day, closedShiftId: 601 }] }));
  await sync('POST', v24({ logs: [ledger(601, { updatedAt: t+1, payout: 140, energyCost: 300, isoDate: '2026-12-12' })] }));
  let current = await sync();
  assert.deepEqual(current.payload.logs[0].dualMeta, dualMeta);
  assert.equal(current.payload.logs[0].payout, 340.25);
  assert.equal(current.payload.logs[0].isoDate, day);
  assert.equal(current.payload.logs[0].energyCost, 120);
  const duplicate = await sync('POST', v25(current.updatedAt, { logs: [ledger(602, { tripItems: ids })] }));
  assert.equal(duplicate.error, 'trip_conflict');
  assert.equal((await sync()).updatedAt, current.updatedAt);
  await sync('POST', v24({ deletedIds: { 601: t+2 } }));
  current = await sync();
  assert.equal(current.payload.liveTrips[0].closedShiftId, null);
});

test('HTTP hardening keeps session redirects and isolates the staging crawler policy', async () => {
  const assets = { ASSETS: { fetch: async () => new Response('User-agent: *\nAllow: /\n') } };
  const request = path => new Request(origin + path);
  const { env } = fixture();
  const staging = { ...assets, ...env, APP_ENV: 'staging' };
  const robots = await worker.fetch(request('/robots.txt'), staging, {});
  assert.equal(await robots.text(), 'User-agent: *\nDisallow: /\n');
  assert.equal(robots.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  const prodRobots = await worker.fetch(request('/robots.txt'), assets, {});
  assert.match(await prodRobots.text(), /Allow: \/\n/);
  assert.equal(prodRobots.headers.get('X-Robots-Tag'), null);
  const auth = await worker.fetch(request('/auth/google'), staging, {});
  assert.equal(auth.status, 302);
  assert.match(auth.headers.get('Location'), /^https:\/\/accounts\.google\.com\//);
  assert.match(auth.headers.get('Set-Cookie'), /HttpOnly; Path=\/; SameSite=Lax; Secure/);
  const sync = await worker.fetch(request('/api/me'), staging, {});
  assert.equal(sync.headers.get('Cache-Control'), 'no-store');
  assert.equal(sync.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(sync.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(prodRobots.headers.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
  assert.equal(sync.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(sync.headers.get('Strict-Transport-Security'), 'max-age=31536000');
});

test('Google uses the same request origin for login, token exchange, and return on both production domains', async (t) => {
  const { db, env, sync } = fixture();
  const original = { logs: [ledger(42)] };
  await sync('POST', v24(original));
  const exchanges = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      exchanges.push(options.body.get('redirect_uri'));
      return Response.json({ access_token: 'fixture-token' });
    }
    assert.equal(url, 'https://www.googleapis.com/oauth2/v3/userinfo');
    return Response.json({ sub, email: 'driver@example.invalid', name: 'Test Driver' });
  });

  for (const host of ['https://vroomi.app', 'https://vroomi-app.peet2208.workers.dev']) {
    const start = await worker.fetch(new Request(`${host}/auth/google`), env, {});
    assert.equal(start.status, 302);
    assert.equal(start.headers.get('Cache-Control'), 'no-store');
    const google = new URL(start.headers.get('Location'));
    assert.equal(google.hostname, 'accounts.google.com');
    assert.equal(google.searchParams.get('redirect_uri'), `${host}/auth/callback`);
    const state = google.searchParams.get('state');
    const stateCookie = start.headers.getSetCookie()[0];
    assert.doesNotMatch(stateCookie, /\bDomain=/i);
    const callback = await worker.fetch(new Request(`${host}/auth/callback?code=fixture-code&state=${state}`, {
      headers: { Cookie: stateCookie.split(';', 1)[0] }
    }), env, {});
    assert.equal(callback.status, 302);
    assert.equal(callback.headers.get('Location'), `${host}/?synced=1`);
    assert.equal(exchanges.at(-1), `${host}/auth/callback`);
    assert.match(callback.headers.getSetCookie()[0], /vroomi_session=.*HttpOnly; Path=\/; SameSite=Lax; Secure/);
    assert.doesNotMatch(callback.headers.getSetCookie()[0], /\bDomain=/i);
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM user_sync').get().count, 1);
  assert.deepEqual((await sync()).payload.logs, original.logs);
});

test('campaign links redirect to the guide while counting only eligible opens by code', async (t) => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_campaign_clicks.sql', import.meta.url), 'utf8'));
  const pending = [];
  let resumeWrites;
  const ready = new Promise((resolve) => { resumeWrites = resolve; });
  const env = { DB: { prepare(sql) {
    return { bind(...values) { return { async run() {
      await ready;
      return db.prepare(sql).run(...values);
    } }; } };
  } } };
  const ctx = { waitUntil(promise) { pending.push(promise); } };
  const open = (path, init, host = 'https://vroomi.app') => worker.fetch(new Request(host + path, init), env, ctx);
  const count = (code) => db.prepare('SELECT click_count FROM campaign_clicks WHERE code = ?').get(code)?.click_count ?? 0;
  const first = await open('/go/Rider1');
  assert.equal(first.status, 302);
  assert.equal(first.headers.get('Location'), 'https://vroomi.app/guide');
  assert.equal(first.headers.get('Cache-Control'), 'no-store');
  assert.equal(pending.length, 1);
  assert.equal(count('rider1'), 0);
  const legacy = await open('/go/rider1', undefined, 'https://vroomi-app.peet2208.workers.dev');
  assert.equal(legacy.headers.get('Location'), 'https://vroomi.app/guide');
  assert.equal((await open('/go/rider-2/')).status, 302);
  assert.equal((await open('/go/rider1', { method: 'HEAD' })).status, 302);
  assert.equal((await open('/go/rider1', { headers: { 'Sec-Purpose': 'prefetch' } })).status, 302);
  assert.equal((await open('/go/rider1', { method: 'POST' })).status, 405);
  assert.equal((await open('/go/rider1/details')).status, 404);
  assert.equal(pending.length, 3);
  resumeWrites();
  await Promise.all(pending);
  assert.equal(count('rider1'), 2);
  assert.equal(count('rider-2'), 1);
  assert.ok(db.prepare('SELECT last_clicked_at FROM campaign_clicks WHERE code = ?').get('rider1').last_clicked_at > 0);

  const warn = t.mock.method(console, 'warn', () => {});
  const unavailable = { DB: { prepare() { throw new Error('D1 unavailable'); } } };
  const fallback = await worker.fetch(new Request('https://vroomi.app/go/rider3'), unavailable, ctx);
  assert.equal(fallback.status, 302);
  assert.equal(fallback.headers.get('Location'), 'https://vroomi.app/guide');
  await pending.at(-1);
  assert.equal(warn.mock.callCount(), 1);
});

test('Font preferences survive legacy writes without changing vehicle fields or history', async () => {
  const { sync } = fixture();
  const original = {config:{eff:14, price:35}, logs:[ledger(814)]};
  await sync('POST', v24(original));
  const history = (await sync()).payload.logs;
  let previous = noSlot;
  for (const size of ['md','lg','sm']) {
    const {updatedAt} = await sync();
    const result = await sync('POST', v25(updatedAt, {}, [
      {path:['config','fontScale'],from:previous,to:slot(size)}
    ]));
    assert.deepEqual(result.conflicts,[]);
    await sync('POST', v24(original));
    const {payload} = await sync();
    assert.deepEqual(payload.config,{...original.config,fontScale:size});
    assert.deepEqual(payload.logs,history);
    previous = slot(size);
  }
});

test('AUD-02 merges closed months across devices, legacy writes and stale whole-map edits', async () => {
  const {sync} = fixture();
  const logs = [ledger(603, {isoDate:'2026-11-30'})];
  const old = {logs,config:{rentalOn:true,rentalMode:'monthly',rentalMonthlyAmt:10000}};
  await sync('POST',v24(old));
  const prior = await sync();
  const nov = {monthlyInstTarget:10000,monthlyTaxTarget:0};
  const oct = {monthlyInstTarget:0,monthlyTaxTarget:800};
  const next = {config:{rentalMonthlyAmt:15000,monthlyFixedByMonth:{'2026-11':nov}}};
  const saved = await sync('POST',v25(prior.updatedAt,next,[
    {path:['config','rentalMonthlyAmt'],from:slot(10000),to:slot(15000)}
  ]));
  assert.equal(saved.status,200);
  assert.deepEqual(saved.payload.config.monthlyFixedByMonth,{'2026-11':nov});
  await sync('POST',v24(old));
  const second = await sync();
  const stale = {'2026-11':oct,'2026-10':oct};
  const merged = await sync('POST',v25(second.updatedAt,{config:{monthlyFixedByMonth:stale}},[
    {path:['config','monthlyFixedByMonth'],from:slot({'2026-11':nov}),to:slot(stale)}
  ]));
  assert.equal(merged.status,200);
  const {payload} = await sync();
  assert.deepEqual(payload.config.monthlyFixedByMonth,{'2026-11':nov,'2026-10':oct});
  assert.equal(payload.config.rentalMonthlyAmt,15000);
  assert.deepEqual(payload.logs,prior.payload.logs);
});

test('Prefab: account config keeps life fields, latest Thai nudge day and distinct pocket movements on retry', async () => {
  const {sync} = fixture();
  const lifeGoal = {home:6000,family:9000,utilities:1000,saving:4000,days:20};
  const a = {jar:'wear',day,at:t,satang:8000};
  const b = {...a,at:t+1,satang:-2500};
  const config = {lifeGoal,dailyGoal:1000,restShownDay:day,pocketEntries:{a}};
  const first = await sync('POST',v25(0,{config}));
  assert.equal(first.status,200);
  const update = {config:{restShownDay:'2026-12-12',pocketEntries:{b}}};
  const second = await sync('POST',v25(first.updatedAt,update));
  assert.equal(second.status,200);
  const retry = await sync('POST',v25(second.updatedAt,{config},[
    {path:['config','pocketEntries'],from:slot({a,b}),to:slot({a})}
  ]));
  assert.equal(retry.status,200);
  const legacy = await sync('POST',v24({config:{price:37}}));
  assert.equal(legacy.status,200);
  const result = (await sync()).payload.config;
  assert.deepEqual(result.pocketEntries,{a,b});
  assert.equal(result.restShownDay,'2026-12-12');
  assert.deepEqual(result.lifeGoal,lifeGoal);
  assert.equal(result.dailyGoal,1000);
});

test('Batch 2 payoff survives old snapshots and partial edits, explicit new installment still works',async()=>{
  const {sync}=fixture();
  const initial={rentalMode:'monthly',rentalOn:true,rentalAmt:200,rentalMonthlyAmt:6000,rentalDueDay:5};
  const snapshots={dailyFixed:{[day]:200},dailyTax:{[day]:15},logs:[ledger(844)]};
  await sync('POST',v25((await sync()).updatedAt,{config:initial,...snapshots}));
  const post=async edits=>sync('POST',v25((await sync()).updatedAt,{},edits));
  const edit=(key,from,to)=>({path:['config',key],from:from===undefined?noSlot:slot(from),to:slot(to)});
  const off=await post([edit('installmentPaidOff',undefined,true)]);
  const paid={installmentPaidOff:true,rentalMode:'monthly',rentalOn:false,rentalMonthlyAmt:0,rentalAmt:0,rentalDueDay:0};
  assert.deepEqual(off.payload.config,paid);
  await sync('POST',v24({config:initial}));
  await post([edit('rentalOn',false,true),edit('rentalMonthlyAmt',0,6000)]);
  const {payload}=await sync();
  assert.deepEqual(payload.config,paid);
  for (const key of Object.keys(snapshots)) assert.deepEqual(payload[key],snapshots[key]);
  const next=await post([edit('installmentPaidOff',true,false),edit('rentalOn',false,true),
    edit('rentalMonthlyAmt',0,9000),edit('rentalAmt',0,300)]);
  assert.equal(next.payload.config.rentalOn,true);
  assert.equal(next.payload.config.rentalMonthlyAmt,9000);
});

test('Pocket: grouped keys and both original-ID reversals survive stale retry and legacy merge',async()=>{
  const {sync}=fixture();
  const parts={'split_123-45_wear':{jar:'wear',day,at:t,satang:323},
    'split_123-45_fixed':{jar:'fixed',day,at:t,satang:677}};
  const undo=Object.fromEntries(Object.entries(parts).map(([key,r])=>['undo_'+key,{...r,at:t+1,satang:-r.satang}]));
  const post=(rev,pocketEntries)=>sync('POST',v25(rev,{config:{pocketEntries}}));
  const first=await post(0,parts);
  assert.equal(first.status,200);
  const second=await post(first.updatedAt,{...parts,...undo});
  assert.equal(second.status,200);
  assert.equal((await post(second.updatedAt,parts)).status,200);
  assert.equal((await sync('POST',v24({config:{pocketEntries:parts}}))).status,200);
  assert.deepEqual((await sync()).payload.config.pocketEntries,{...parts,...undo});
});
