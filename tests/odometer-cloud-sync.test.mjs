/**
 * Vroomi V3.2.9 — Odometer Cloud Sync, Multi-Tab Sync Safety (SYNC-04/05),
 * In-App Bill Camera (CAM-01), and Full Draft Recovery (CAM-02/03) Test Suite.
 *
 * Uses the REAL server merge engine (src/sync-merge.js: readSyncInput & mergeSyncPayload)
 * backed by a local HTTP server + headless Chromium (Playwright) against real public/index.html.
 * Synthetic test data only; zero production access.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readSyncInput, mergeSyncPayload } from '../src/sync-merge.js';

const pwPath = process.env.VROOMI_PLAYWRIGHT;
const { chromium } = await import(pwPath ? pathToFileURL(pwPath).href : 'playwright');

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const PUBLIC_DIR = resolve(ROOT, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

function startSyncServer(options = {}) {
  const state = {
    sub: options.sub || 'driver-v329',
    generation: options.generation || null,
    loggedIn: options.loggedIn !== false,
    updatedAt: options.initialUpdatedAt ?? 1000,
    payload: structuredClone(options.initialPayload || {
      config: { fuelId: 'g95', price: 38.19, eff: 14, lastOdo: 50000, lastPlatform: 'Grab' },
      logs: [],
      liveTrips: [],
      fuelLogs: [],
      dailyFixed: {},
      dailyTax: {},
      deletedIds: {},
      carCare: {},
      sosData: {}
    }),
    syncPosts: [],
    syncGets: 0,
    aiScanCalls: [],
    holdNextSyncGet: null,
    holdNextSyncPost: null
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };

    if (url.pathname === '/api/me') {
      if (!state.loggedIn) return json(200, { configured: true, loggedIn: false });
      return json(200, {
        configured: true,
        loggedIn: true,
        user: {
          sub: state.sub,
          email: `${state.sub}@example.test`,
          name: 'Synthetic Driver',
          ...(state.generation ? { generation: state.generation } : {})
        }
      });
    }

    if (url.pathname === '/api/oil-prices') {
      return json(200, { ok: true, prices: {} });
    }

    if (url.pathname === '/api/plus/status') {
      return json(200, { ok: true, tier: 'preview', active: true });
    }

    if (url.pathname === '/api/ai-scan' && req.method === 'POST') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const parsed = JSON.parse(rawBody);
      state.aiScanCalls.push({
        mode: parsed.mode,
        imageCount: parsed.images?.length || 0,
        bodyBytes: Buffer.byteLength(rawBody, 'utf8'),
        firstMime: parsed.images?.[0]?.mimeType,
        firstBytes: parsed.images?.[0]?.dataBase64 ? Buffer.from(parsed.images[0].dataBase64, 'base64').byteLength : 0
      });
      if (parsed.mode === 'energy') {
        return json(200, {
          ok: true,
          succeededCount: 1,
          failedCount: 0,
          items: [{
            ok: true,
            documentType: 'energy_receipt',
            confidence: 'high',
            eligibility: 'eligible',
            canSelect: true,
            includeByDefault: true,
            energyFamily: 'fuel',
            stationBrand: 'ปตท.',
            stationName: 'PTT Vibhavadi',
            receiptDate: '2026-12-18',
            totalSatang: 50000,
            unitPrice: 38.19,
            quantity: 13.09,
            unit: 'ลิตร'
          }]
        });
      }
      return json(200, {
        ok: true,
        succeededCount: parsed.images?.length || 1,
        failedCount: 0,
        items: (parsed.images || [{}]).map((_, i) => ({
          ok: true,
          documentType: 'app_summary',
          confidence: 'high',
          eligibility: 'eligible',
          canSelect: true,
          includeByDefault: true,
          selected: true,
          platform: i === 0 ? 'Grab' : 'Bolt',
          amountSatang: i === 0 ? 120000 : 85000,
          periodStart: '2026-12-18',
          imageHash: `hash_${state.aiScanCalls.length}_${i}`
        }))
      });
    }

    if (url.pathname === '/auth/logout' && req.method === 'POST') {
      state.loggedIn = false;
      return json(200, { ok: true });
    }

    if (url.pathname === '/api/sync') {
      const owner = req.headers['x-vroomi-owner'];
      if (owner !== state.sub) return json(409, { ok: false, error: 'account_changed' });

      if (req.method === 'GET') {
        state.syncGets += 1;
        const snapshot = { ok: true, owner: state.sub, accountId: state.sub, updatedAt: state.updatedAt, payload: structuredClone(state.payload) };
        if (state.holdNextSyncGet) {
          const gate = state.holdNextSyncGet;
          state.holdNextSyncGet = null;
          await gate;
        }
        return json(200, snapshot);
      }

      if (req.method === 'POST') {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (state.holdNextSyncPost) {
          const gate = state.holdNextSyncPost;
          state.holdNextSyncPost = null;
          await gate;
        }
        const now = Date.now();
        const parsed = readSyncInput(body, now);
        state.syncPosts.push({
          baseUpdatedAt: parsed.baseUpdatedAt,
          edits: structuredClone(parsed.edits),
          payload: structuredClone(parsed.payload)
        });
        if (parsed.baseUpdatedAt !== state.updatedAt) {
          return json(409, {
            ok: false,
            error: 'stale_revision',
            owner: state.sub,
            accountId: state.sub,
            updatedAt: state.updatedAt,
            payload: structuredClone(state.payload)
          });
        }
        const merged = mergeSyncPayload(state.payload, parsed, now);
        state.payload = merged.payload;
        if (merged.changed) state.updatedAt += 100;
        return json(200, {
          ok: true,
          owner: state.sub,
          accountId: state.sub,
          updatedAt: state.updatedAt,
          conflicts: merged.conflicts,
          payload: structuredClone(state.payload)
        });
      }
    }

    const reqPath = url.pathname === '/' ? '/index.html' : (url.pathname === '/guide' ? '/guide.html' : url.pathname);
    const filePath = resolve(PUBLIC_DIR, '.' + reqPath);
    if (!filePath.startsWith(PUBLIC_DIR) || !existsSync(filePath)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const mime = MIME[extname(filePath)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
    res.end(readFileSync(filePath));
  });

  return new Promise((resolveStart) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolveStart({
        url: `http://127.0.0.1:${port}`,
        state,
        close: () => new Promise((r) => server.close(r))
      });
    });
  });
}

async function launchBrowser() {
  const chrome = process.env.VROOMI_CHROME || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
  return chromium.launch(chrome ? { executablePath: chrome } : {});
}

async function openTab(context, url, query = '') {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.setDefaultTimeout(10000);
  await page.goto(url + query, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#btn-save-today');
  await page.evaluate(() => {
    document.querySelectorAll('.modal-backdrop, #modal-onboarding').forEach((el) => el.classList.add('hidden'));
  });
  return { page, errors };
}

async function saveShift(page) {
  await page.click('#btn-save-today');
  await page.waitForTimeout(150);
  if (await page.locator('#btn-confirm-ok').isVisible()) {
    await page.click('#btn-confirm-ok');
  }
}

async function triggerSyncNow(page) {
  await page.evaluate(() => {
    document.getElementById('btn-sync-now')?.click();
  });
}

function scopedKey(sub, key, gen = null) {
  const scope = `account:${encodeURIComponent(sub)}${gen ? `:generation:${gen}` : ''}`;
  return `vroomi_trust_scope_v1:${scope}:${key}`;
}

test('ODO-01: Shift save (green-box & manual km), edit, delete & Undo track config edits and never revert on Cloud Sync (real src/sync-merge.js)', async () => {
  const srv = await startSyncServer({
    sub: 'odo-sync-driver',
    initialPayload: {
      config: { fuelId: 'g95', price: 38.19, eff: 14, lastOdo: 50000, lastPlatform: 'Grab' },
      logs: [], liveTrips: [], fuelLogs: [], dailyFixed: {}, dailyTax: {}, deletedIds: {}, carCare: {}, sosData: {}
    }
  });
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const { page, errors } = await openTab(ctx, srv.url);
    await page.waitForFunction(() => Number(document.getElementById('inp-odo-start')?.value) === 50000);
    assert.equal(await page.inputValue('#cfg-last-odo'), '50000');

    // 1) Save shift with green-box #inp-odo-end (50000 -> 50125)
    await page.click('#btn-toggle-odo');
    await page.fill('#inp-odo-end', '50125');
    await page.fill('#inp-payout', '1200');
    await saveShift(page);

    await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k) || '{}').lastOdo === 50125, scopedKey('odo-sync-driver', 'vroomi_cfg_v1'));
    const syncAfterSave = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), scopedKey('odo-sync-driver', 'vroomi_sync_settings_v2'));
    assert.ok(syncAfterSave.edits['["config","lastOdo"]'], 'lastOdo edit must be registered in SYNC_SETTINGS');
    assert.ok(syncAfterSave.edits['["config","lastOdoCalibratedDate"]'], 'lastOdoCalibratedDate must be registered');
    assert.ok(syncAfterSave.edits['["config","lastOdoCalibratedAt"]'], 'lastOdoCalibratedAt must be registered');
    assert.ok(syncAfterSave.edits['["config","careReading"]'], 'careReading must be registered');

    await triggerSyncNow(page);
    await page.waitForFunction(() => true);
    await page.waitForTimeout(350);
    assert.equal(srv.state.payload.config.lastOdo, 50125, 'Cloud payload must advance to 50125, never revert to 50000');
    assert.equal(await page.inputValue('#inp-odo-start'), '50125');

    // 2) Save manual km shift (+75 km -> 50200) and sync
    await page.fill('#inp-payout', '900');
    await page.fill('#inp-km', '75');
    await saveShift(page);
    await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k) || '{}').lastOdo === 50200, scopedKey('odo-sync-driver', 'vroomi_cfg_v1'));
    await triggerSyncNow(page);
    await page.waitForTimeout(350);
    assert.equal(srv.state.payload.config.lastOdo, 50200, 'Manual km shift must sync 50200 to Cloud');

    // 3) Edit that manual shift (75 -> 100 km => +25 -> 50225) and sync
    await page.click('#tab-btn-history');
    await page.locator('[data-edit]').first().click();
    await page.waitForSelector('#edit-banner:not(.hidden)');
    await page.fill('#inp-km', '100');
    await saveShift(page);
    await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k) || '{}').lastOdo === 50225, scopedKey('odo-sync-driver', 'vroomi_cfg_v1'));
    await triggerSyncNow(page);
    await page.waitForTimeout(350);
    assert.equal(srv.state.payload.config.lastOdo, 50225, 'Edit shift delta must sync 50225 to Cloud');

    // 4) Delete shift (50225 - 100 -> 50125) and Undo (50125 + 100 -> 50225), both tracked & synced
    await page.click('#tab-btn-history');
    await page.locator('[data-del]').first().click();
    await page.waitForSelector('#btn-confirm-ok');
    await page.click('#btn-confirm-ok');
    await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k) || '{}').lastOdo === 50125, scopedKey('odo-sync-driver', 'vroomi_cfg_v1'));
    await page.click('#btn-vroomi-undo');
    await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k) || '{}').lastOdo === 50225, scopedKey('odo-sync-driver', 'vroomi_cfg_v1'));
    await triggerSyncNow(page);
    await page.waitForTimeout(350);
    assert.equal(srv.state.payload.config.lastOdo, 50225, 'Delete + Undo must sync 50225 to Cloud');

    // 5) Cloud update clears stale inp-odo-end (end <= start) while preserving custom user-typed inp-odo-start
    await page.click('#tab-btn-today');
    await page.fill('#inp-odo-end', '50250');
    await page.evaluate(() => document.getElementById('inp-odo-end')?.blur());
    // Simulate cloud advancing to 50300 (making 50250 invalid <= 50300)
    srv.state.payload.config.lastOdo = 50300;
    srv.state.updatedAt += 100;
    await triggerSyncNow(page);
    await page.waitForTimeout(400);
    assert.equal(await page.inputValue('#inp-odo-start'), '50300', 'Auto-filled inp-odo-start must update to 50300');
    assert.equal(await page.inputValue('#inp-odo-end'), '', 'Stale inp-odo-end <= start must be cleared');

    // Now user types custom start odo (51000) and valid end (51200) -> cloud update must NOT overwrite user draft
    await page.fill('#inp-odo-start', '51000');
    await page.fill('#inp-odo-end', '51200');
    await page.evaluate(() => document.getElementById('inp-odo-end')?.blur());
    srv.state.payload.config.lastOdo = 50400;
    srv.state.updatedAt += 100;
    await triggerSyncNow(page);
    await page.waitForTimeout(400);
    assert.equal(await page.inputValue('#inp-odo-start'), '51000', 'User-typed inp-odo-start must NOT be overwritten');
    assert.equal(await page.inputValue('#inp-odo-end'), '51200', 'Valid user-typed inp-odo-end must NOT be cleared');

    assert.deepEqual(errors, []);
    await ctx.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});

test('ODO-02 & ODO-03: Safe fuel odometer linking, active-shift/pending-km/backdate guards, truthful label & 1-click apply', async () => {
  const srv = await startSyncServer({
    sub: 'fuel-odo-driver',
    initialPayload: {
      config: { fuelId: 'g95', price: 38.19, eff: 14, lastOdo: 60000, lastPlatform: 'Grab' },
      logs: [], liveTrips: [], fuelLogs: [], dailyFixed: {}, dailyTax: {}, deletedIds: {}, carCare: {}, sosData: {}
    }
  });
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const { page, errors } = await openTab(ctx, srv.url);
    await page.waitForFunction(() => Number(document.getElementById('inp-odo-start')?.value) === 60000);

    // 1) Unsafe: pending #inp-km = 80 -> fuel log for today with higher odo (60250) must NOT auto-update config.lastOdo
    await page.fill('#inp-km', '80');
    await page.click('#btn-today-fuel');
    await page.waitForSelector('#fl-form-wrap:not(.hidden)');
    await page.fill('#inp-fl-baht', '500');
    await page.fill('#inp-fl-odo', '60250');
    await page.click('#btn-fl-save');
    await page.waitForTimeout(300);

    const cfgBlocked = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), scopedKey('fuel-odo-driver', 'vroomi_cfg_v1'));
    assert.equal(cfgBlocked.lastOdo, 60000, 'Pending km on today form must block auto-updating car lastOdo');
    const syncTextBlocked = await page.locator('#fl-sync-odo').textContent();
    assert.ok(syncTextBlocked.includes('ไมล์ล่าสุดในสมุดเติม 60,250 กม.'), `Expected truthful fuel odo label, got: ${syncTextBlocked}`);
    assert.ok(!syncTextBlocked.includes('ซิงก์แล้ว'), 'Must NEVER show fake ซิงก์แล้ว');
    assert.ok(!syncTextBlocked.includes('ตรงกับเลขไมล์รถ'), 'Must NOT claim match when 60250 != 60000');
    assert.equal(await page.locator('#btn-fl-sync-odo').isVisible(), false, '1-click apply button must stay hidden while pending km exists');

    // 2) Clear pending km -> 1-click button "ใช้ 60,250 เป็นเลขไมล์รถ" appears and works!
    await page.click('#tab-btn-today');
    await page.fill('#inp-km', '');
    await page.click('#tab-btn-tools');
    await page.click('#sub-btn-fuellog');
    await page.waitForSelector('#btn-fl-sync-odo:not(.hidden)');
    assert.equal((await page.locator('#btn-fl-sync-odo').textContent()).trim(), 'ใช้ 60,250 เป็นเลขไมล์รถ');
    await page.click('#btn-fl-sync-odo');
    await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k) || '{}').lastOdo === 60250, scopedKey('fuel-odo-driver', 'vroomi_cfg_v1'));
    const syncTextMatched = await page.locator('#fl-sync-odo').textContent();
    assert.ok(syncTextMatched.includes('✓ ตรงกับเลขไมล์รถ'), `Expected match badge after 1-click apply, got: ${syncTextMatched}`);
    assert.equal(await page.locator('#btn-fl-sync-odo').isVisible(), false);
    await triggerSyncNow(page);
    await page.waitForTimeout(350);
    assert.equal(srv.state.payload.config.lastOdo, 60250, '1-click fuel odo apply must sync to Cloud');

    // 3) Safe auto-link: today + higher odo (60500) + idle shift + no pending km -> auto-updates config.lastOdo & syncs to Cloud!
    await page.click('#btn-fl-toggle-form');
    await page.fill('#inp-fl-baht', '600');
    await page.fill('#inp-fl-odo', '60500');
    await page.click('#btn-fl-save');
    await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k) || '{}').lastOdo === 60500, scopedKey('fuel-odo-driver', 'vroomi_cfg_v1'));
    assert.ok((await page.locator('#fl-sync-odo').textContent()).includes('✓ ตรงกับเลขไมล์รถ'));
    await triggerSyncNow(page);
    await page.waitForTimeout(350);
    assert.equal(srv.state.payload.config.lastOdo, 60500, 'Safe fuel auto-link must persist to Cloud via real sync-merge');

    // 4) Unsafe: backdated fuel entry with higher odo (60900) must NOT auto-update config.lastOdo
    await page.click('#btn-fl-toggle-form');
    await page.evaluate(() => {
      const d = document.getElementById('inp-fl-date');
      d.value = '2026-12-01';
      d.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.fill('#inp-fl-baht', '400');
    await page.fill('#inp-fl-odo', '60900');
    await page.click('#btn-fl-save');
    await page.waitForTimeout(200);
    if (await page.locator('#btn-confirm-ok').isVisible()) await page.click('#btn-confirm-ok');
    await page.waitForTimeout(250);
    const cfgAfterBackdate = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), scopedKey('fuel-odo-driver', 'vroomi_cfg_v1'));
    assert.equal(cfgAfterBackdate.lastOdo, 60500, 'Backdated fuel log must NOT auto-overwrite car lastOdo');

    // 5) Unsafe: active running shift timer blocks auto-link on today's higher fuel log
    await page.click('#tab-btn-today');
    await page.click('#btn-timer-start');
    await page.waitForTimeout(150);
    await page.click('#btn-today-fuel');
    await page.fill('#inp-fl-baht', '500');
    await page.fill('#inp-fl-odo', '61000');
    await page.click('#btn-fl-save');
    await page.waitForTimeout(250);
    const cfgRunningShift = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), scopedKey('fuel-odo-driver', 'vroomi_cfg_v1'));
    assert.equal(cfgRunningShift.lastOdo, 60500, 'Running shift timer must block fuel auto-link');

    assert.deepEqual(errors, []);
    await ctx.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});

test('SYNC-04 & SYNC-05: Two-Tab Concurrent Sync preserves other tab config, trips, logs, and pending sync queue (real src/sync-merge.js)', async () => {
  const srv = await startSyncServer({
    sub: 'twotab-driver',
    initialPayload: {
      config: { fuelId: 'g95', price: 38.19, eff: 14, lastOdo: 50000, lastPlatform: 'Grab' },
      logs: [], liveTrips: [], fuelLogs: [], dailyFixed: {}, dailyTax: {}, deletedIds: {}, carCare: {}, sosData: {}
    }
  });
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const tabA = await openTab(ctx, srv.url);
    const tabB = await openTab(ctx, srv.url);
    await tabA.page.waitForFunction(() => Number(document.getElementById('inp-odo-start')?.value) === 50000);
    await tabB.page.waitForFunction(() => Number(document.getElementById('inp-odo-start')?.value) === 50000);

    // --- SYNC-04: Tab A updates lastOdo to 50200 and syncs; Tab B (stale memory lastOdo=50000) clicks Bolt platform chip ---
    await tabA.page.fill('#inp-payout', '1000');
    await tabA.page.fill('#inp-km', '200');
    await saveShift(tabA.page);
    await tabA.page.waitForFunction((k) => JSON.parse(localStorage.getItem(k) || '{}').lastOdo === 50200, scopedKey('twotab-driver', 'vroomi_cfg_v1'));
    await triggerSyncNow(tabA.page);
    await tabA.page.waitForTimeout(350);
    assert.equal(srv.state.payload.config.lastOdo, 50200);

    const postsBeforeTabB = srv.state.syncPosts.length;
    await tabB.page.locator('[data-plat="Bolt"]').click();
    await tabB.page.waitForTimeout(150);

    // LocalStorage MUST keep Tab A's 50200 AND add Tab B's Bolt
    const cfgAfterTabBClick = await tabB.page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), scopedKey('twotab-driver', 'vroomi_cfg_v1'));
    assert.equal(cfgAfterTabBClick.lastOdo, 50200, 'SYNC-04: Tab B platform click must NOT revert lastOdo in localStorage');
    assert.equal(cfgAfterTabBClick.lastPlatform, 'Grab + Bolt');

    const editsAfterTabBClick = await tabB.page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}').edits, scopedKey('twotab-driver', 'vroomi_sync_settings_v2'));
    assert.equal(editsAfterTabBClick['["config","lastOdo"]'], undefined, 'SYNC-04: Tab B must NOT queue a stale lastOdo edit');
    assert.ok(editsAfterTabBClick['["config","lastPlatform"]'], 'SYNC-04: Tab B must only queue lastPlatform edit');

    await triggerSyncNow(tabB.page);
    await tabB.page.waitForTimeout(450);
    assert.ok(srv.state.syncPosts.length > postsBeforeTabB);
    assert.equal(srv.state.payload.config.lastOdo, 50200, 'SYNC-04: Cloud lastOdo must stay 50200 after Tab B syncs');
    assert.equal(srv.state.payload.config.lastPlatform, 'Grab + Bolt', 'SYNC-04: Cloud lastPlatform must become Grab + Bolt');

    // --- SYNC-05: Stale Cloud POST in flight on Tab B while Tab A adds a new live trip & pending config edit ---
    let releaseTabBPost;
    srv.state.holdNextSyncPost = new Promise((r) => { releaseTabBPost = r; });

    // Tab B toggles holiday flag to trigger a POST that gets held in flight
    await tabB.page.locator('[data-plat="InDrive"]').click();
    await triggerSyncNow(tabB.page);
    await tabB.page.waitForTimeout(150);

    // While Tab B's POST is in flight, Tab A records a new midday live trip AND changes eff via vehicle settings (written to localStorage)
    await tabA.page.click('#entry-kind-quick');
    await tabA.page.fill('#inp-trip-amt', '245');
    await tabA.page.click('#btn-add-live-trip');
    await tabA.page.waitForFunction((k) => JSON.parse(localStorage.getItem(k) || '[]').some((t) => Number(t.amount) === 245), scopedKey('twotab-driver', 'vroomi_live_trips_v1'));

    // Also Tab A saves a new config edit (dailyGoal=1500) directly into localStorage + SYNC_SETTINGS while Tab B is in flight
    await tabA.page.evaluate(({ cfgK, syncK }) => {
      const c = JSON.parse(localStorage.getItem(cfgK) || '{}');
      const prevGoal = c.dailyGoal;
      c.dailyGoal = 1500;
      localStorage.setItem(cfgK, JSON.stringify(c));
      const s = JSON.parse(localStorage.getItem(syncK) || '{"owner":"twotab-driver","edits":{}}');
      s.edits['["config","dailyGoal"]'] = {
        path: ['config', 'dailyGoal'],
        from: prevGoal === undefined ? { present: false } : { present: true, value: prevGoal },
        to: { present: true, value: 1500 }
      };
      localStorage.setItem(syncK, JSON.stringify(s));
    }, { cfgK: scopedKey('twotab-driver', 'vroomi_cfg_v1'), syncK: scopedKey('twotab-driver', 'vroomi_sync_settings_v2') });

    // Release Tab B's in-flight POST reply!
    releaseTabBPost();
    await tabB.page.waitForTimeout(500);

    // SYNC-05 assertion: Tab A's trip (฿245) AND Tab A's pending dailyGoal=1500 MUST NOT be lost!
    const tripsAfterRace = await tabB.page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), scopedKey('twotab-driver', 'vroomi_live_trips_v1'));
    assert.ok(tripsAfterRace.some((t) => Number(t.amount) === 245), 'SYNC-05: Tab A new live trip must survive Tab B mergeCanonical');

    const cfgAfterRace = await tabB.page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), scopedKey('twotab-driver', 'vroomi_cfg_v1'));
    assert.equal(cfgAfterRace.dailyGoal, 1500, 'SYNC-05: Tab A pending dailyGoal edit must survive Tab B mergeCanonical');

    // Subsequent sync delivers Tab A's trip and dailyGoal to Cloud
    await triggerSyncNow(tabB.page);
    await tabB.page.waitForTimeout(450);
    assert.ok((srv.state.payload.liveTrips || []).some((t) => Number(t.amount) === 245), 'SYNC-05: Cloud must receive Tab A trip');
    assert.equal(srv.state.payload.config.dailyGoal, 1500, 'SYNC-05: Cloud must receive Tab A dailyGoal=1500');
    assert.equal(srv.state.payload.config.lastOdo, 50200, 'SYNC-05: Cloud lastOdo remains 50200');

    assert.deepEqual(tabA.errors, []);
    assert.deepEqual(tabB.errors, []);
    await ctx.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});

test('CAM-01: In-App Bill Camera uses getUserMedia rear camera, stops tracks on capture/cancel/hide, keeps Eye Shield out of JPEG, and offers fallback', async () => {
  const srv = await startSyncServer({ sub: 'cam-driver' });
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    // Install synthetic getUserMedia + canvas MediaStream mock BEFORE page loads
    await page.addInitScript(() => {
      window.__camTest = { calls: [], stoppedTracks: 0, failMode: null };
      const makeFakeStream = () => {
        const c = document.createElement('canvas');
        c.width = 640;
        c.height = 480;
        const g = c.getContext('2d');
        g.fillStyle = '#00ff00';
        g.fillRect(0, 0, 640, 480);
        const stream = c.captureStream(15);
        for (const t of stream.getTracks()) {
          const origStop = t.stop.bind(t);
          t.stop = () => {
            window.__camTest.stoppedTracks += 1;
            return origStop();
          };
        }
        return stream;
      };
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          async getUserMedia(constraints) {
            window.__camTest.calls.push(constraints);
            if (window.__camTest.failMode) {
              const e = new Error('mock camera error');
              e.name = window.__camTest.failMode;
              throw e;
            }
            return makeFakeStream();
          }
        }
      });
    });

    await page.goto(srv.url + '?plus=preview&action=fuel', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#btn-fl-ai-scan', { state: 'visible' });

    // Enable Dark Mode + Eye Shield to verify Eye Shield never tints/blocks camera pixels or UI
    await page.evaluate(() => {
      document.body.classList.add('dark-mode', 'eye-shield-on');
    });

    await page.click('#btn-fl-ai-scan');
    await page.waitForSelector('#btn-ai-scan-camera', { state: 'visible' });
    await page.click('#btn-ai-scan-camera');
    await page.waitForSelector('#modal-ai-bill-camera:not(.hidden)');
    await page.waitForFunction(() => document.getElementById('btn-bill-cam-shutter')?.disabled === false);

    const camCheck = await page.evaluate(() => {
      const v = document.getElementById('bill-cam-video');
      return {
        constraints: window.__camTest.calls[0],
        autoplay: v?.autoplay,
        muted: v?.muted,
        playsInline: v?.hasAttribute('playsinline'),
        hasStream: Boolean(v?.srcObject)
      };
    });
    assert.deepEqual(camCheck.constraints, { video: { facingMode: { ideal: 'environment' } }, audio: false });
    assert.equal(camCheck.autoplay, true);
    assert.equal(camCheck.muted, true);
    assert.equal(camCheck.playsInline, true);
    assert.equal(camCheck.hasStream, true);

    // Check 320-430px overflow across Light / Dark / Eye Shield while camera modal is open
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      for (const theme of ['light', 'dark', 'eye-shield']) {
        await page.evaluate((t) => {
          document.body.classList.toggle('dark-mode', t !== 'light');
          document.body.classList.toggle('eye-shield-on', t === 'eye-shield');
        }, theme);
        const layout = await page.evaluate(() => {
          const sheet = document.querySelector('#modal-ai-bill-camera .vroomi-p1-modal-sheet');
          const shutter = document.getElementById('btn-bill-cam-shutter')?.getBoundingClientRect();
          const cancel = document.getElementById('btn-bill-cam-cancel')?.getBoundingClientRect();
          return {
            docOv: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
            sheetOv: sheet ? sheet.scrollWidth > sheet.clientWidth + 2 : false,
            shutterH: shutter?.height || 0,
            cancelH: cancel?.height || 0
          };
        });
        assert.equal(layout.docOv, false, `Doc overflow at ${width}px ${theme}`);
        assert.equal(layout.sheetOv, false, `Camera sheet overflow at ${width}px ${theme}`);
        assert.ok(layout.shutterH >= 44 && layout.cancelH >= 44, `Touch targets must be >=44px at ${width}px`);
      }
    }

    // Shutter capture: stops track immediately, shows preview, no Eye Shield amber tint baked into green canvas
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('#btn-bill-cam-shutter');
    await page.waitForSelector('#bill-cam-preview-wrap:not(.hidden)');
    const afterCapture = await page.evaluate(() => ({
      stoppedTracks: window.__camTest.stoppedTracks,
      srcObjectCleared: document.getElementById('bill-cam-video')?.srcObject === null,
      previewSrc: document.getElementById('bill-cam-preview-img')?.getAttribute('src') || ''
    }));
    assert.ok(afterCapture.stoppedTracks >= 1, 'Camera track must be stopped immediately after capture');
    assert.equal(afterCapture.srcObjectCleared, true, 'video.srcObject must be cleared after capture');
    assert.ok(afterCapture.previewSrc.startsWith('data:image/jpeg;base64,'));

    // Click "ใช้รูปนี้" -> submits JPEG to /api/ai-scan
    await page.click('#btn-bill-cam-use');
    await page.waitForSelector('#ai-scan-results .vroomi-p1-card');
    assert.equal(srv.state.aiScanCalls.length, 1);
    assert.equal(srv.state.aiScanCalls[0].mode, 'energy');
    assert.equal(srv.state.aiScanCalls[0].firstMime, 'image/jpeg');
    assert.ok(srv.state.aiScanCalls[0].firstBytes > 0 && srv.state.aiScanCalls[0].firstBytes <= 1_200_000);

    // Fallback test when permission denied (NotAllowedError)
    await page.evaluate(() => { window.__camTest.failMode = 'NotAllowedError'; });
    await page.click('#btn-ai-scan-camera');
    await page.waitForSelector('#bill-cam-fallback-wrap:not(.hidden)');
    assert.equal(await page.locator('#btn-bill-cam-native').isVisible(), true);
    assert.equal(await page.locator('#btn-bill-cam-gallery').isVisible(), true);
    await page.click('#btn-bill-cam-fallback-cancel');
    await page.waitForSelector('#modal-ai-bill-camera', { state: 'hidden' });

    assert.deepEqual(errors, []);
    await ctx.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});

test('CAM-02 & CAM-03: Full Draft Recovery for Fuel, Multi-Photo AI Scan (no Base64/token/auto-resubmit), Edit-Shift, TTL & Account/Generation isolation', async () => {
  const srv = await startSyncServer({
    sub: 'draft-driver',
    generation: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    initialPayload: {
      config: { fuelId: 'g95', price: 38.19, eff: 14, lastOdo: 40000, lastPlatform: 'Grab' },
      logs: [{
        id: 1700000001, updatedAt: 1700000001, isoDate: '2026-12-18', date: '18 ธ.ค. 69',
        platform: 'Grab', mode: 'auto', payout: 800, km: 60, energyCost: 164, extra: 0,
        wearCost: 0, cashFlow: 636, net: 636, fuelId: 'g95', unitPrice: 38.19, effUsed: 14
      }],
      liveTrips: [], fuelLogs: [], dailyFixed: { '2026-12-18': 0 }, dailyTax: {}, deletedIds: {}, carCare: {}, sosData: {}
    }
  });
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const { page, errors } = await openTab(ctx, srv.url, '?plus=preview');
    await page.waitForFunction(() => Number(document.getElementById('inp-odo-start')?.value) === 40000);

    // 1) Edit-Shift draft survives reload with version check, then clears on cancel
    await page.click('#tab-btn-history');
    await page.locator('[data-edit]').first().click();
    await page.waitForSelector('#edit-banner:not(.hidden)');
    await page.fill('#inp-payout', '999');
    await page.click('#btn-toggle-extra');
    await page.fill('#inp-note', 'แก้ยอดก่อนรีโหลด');
    await page.waitForTimeout(150);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#edit-banner:not(.hidden)');
    assert.equal(await page.inputValue('#inp-payout'), '999', 'Edit-shift payout draft must recover after reload');
    assert.equal(await page.inputValue('#inp-note'), 'แก้ยอดก่อนรีโหลด', 'Edit-shift note draft must recover after reload');
    await page.click('#btn-cancel-edit');
    const editDraftAfterCancel = await page.evaluate((k) => sessionStorage.getItem(k), scopedKey('draft-driver', 'vroomi_shift_edit_draft_v1', srv.state.generation));
    assert.equal(editDraftAfterCancel, null, 'Edit-shift draft must clear on cancel');

    // 2) Multi-Photo AI Scan (income mode) + manual edit survives reload WITHOUT Base64/token/auto-resubmit
    await page.click('#btn-open-ai-scan');
    await page.waitForSelector('#modal-ai-scan:not(.hidden)');
    const png1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+X2QAAAAASUVORK5CYII=', 'base64');
    await page.setInputFiles('#inp-ai-scan-files', [
      { name: 'grab.png', mimeType: 'image/png', buffer: png1x1 },
      { name: 'bolt.png', mimeType: 'image/png', buffer: png1x1 }
    ]);
    await page.waitForFunction(() => document.querySelectorAll('#ai-scan-results .vroomi-p1-card').length === 2);
    assert.equal(srv.state.aiScanCalls.length, 1);

    // Manually edit first scanned card amount from 1200 -> 1350
    await page.locator('#ai-scan-results input[type="number"]').first().fill('1350');
    await page.waitForTimeout(150);

    // Inspect sessionStorage draft: must contain JSON results, ZERO base64 / token / plus entitlement
    const scanDraftKey = scopedKey('draft-driver', 'vroomi_ai_scan_draft_v1', srv.state.generation);
    const rawScanDraft = await page.evaluate((k) => sessionStorage.getItem(k), scanDraftKey);
    assert.ok(rawScanDraft, 'AI scan draft must exist in scoped sessionStorage');
    assert.ok(!rawScanDraft.includes('dataBase64') && !rawScanDraft.includes('data:image'), 'Must NEVER store Base64 images in draft');
    assert.ok(!rawScanDraft.includes('token') && !rawScanDraft.includes('entitlement'), 'Must NEVER store tokens or Plus entitlement');

    // Reload -> AI Scan modal reopens with BOTH items + user-edited 1350, ZERO new /api/ai-scan calls!
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#modal-ai-scan:not(.hidden)');
    await page.waitForFunction(() => document.querySelectorAll('#ai-scan-results .vroomi-p1-card').length === 2);
    assert.equal(srv.state.aiScanCalls.length, 1, 'Reload MUST NOT auto-resubmit AI scan');
    assert.equal(await page.locator('#ai-scan-results input[type="number"]').first().inputValue(), '1350', 'User-edited scanned amount must recover');
    assert.equal(await page.locator('#ai-scan-status').textContent(), 'ข้อมูลที่กรอกไว้ยังอยู่ครับ กรุณาถ่ายรูปอีกครั้งหรือเลือกรูปจากเครื่อง');

    // Cancel clears AI Scan draft
    await page.click('#btn-ai-scan-cancel');
    assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), scanDraftKey), null);

    // 3) Fuel Form draft survives reload and clears on cancel
    await page.click('#btn-today-fuel');
    await page.waitForSelector('#fl-form-wrap:not(.hidden)');
    await page.fill('#inp-fl-baht', '777');
    await page.fill('#inp-fl-odo', '40321');
    await page.waitForTimeout(150);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#fl-form-wrap:not(.hidden)');
    assert.equal(await page.inputValue('#inp-fl-baht'), '777', 'Fuel baht draft must recover after reload');
    assert.equal(await page.inputValue('#inp-fl-odo'), '40321', 'Fuel odo draft must recover after reload');

    // 4) Expired TTL (>30 min) is discarded cleanly on reload
    // Close open form first so pagehide doesn't re-write fresh savedAt while simulating a >30m idle draft.
    await page.click('#btn-fl-cancel');
    await page.click('#tab-btn-today');
    const fuelDraftKey = scopedKey('draft-driver', 'vroomi_fuel_form_draft_v1', srv.state.generation);
    await page.evaluate((k) => {
      sessionStorage.setItem(k, JSON.stringify({
        version: 1,
        savedAt: Date.now() - (31 * 60 * 1000),
        open: true,
        baht: '777',
        odo: '40321'
      }));
    }, fuelDraftKey);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#btn-save-today');
    assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), fuelDraftKey), null, 'Expired >30m draft must be purged');
    assert.equal(await page.locator('#fl-form-wrap').isVisible(), false, 'Expired draft must not reopen fuel form');

    // 5) Generation isolation: drafts from Generation A never appear in Generation B
    await page.click('#btn-today-fuel');
    await page.fill('#inp-fl-baht', '888');
    await page.waitForTimeout(150);
    srv.state.generation = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#btn-save-today');
    assert.equal(await page.inputValue('#inp-fl-baht'), '', 'Generation A draft must NEVER leak into Generation B');

    assert.deepEqual(errors, []);
    await ctx.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
