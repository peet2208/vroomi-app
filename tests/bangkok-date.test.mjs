import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { bangkok as lifeBangkok } from '../public/vroomi-life.js';

const indexHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const workerSrc = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');

function extractFrontendDateHelpers(nowMs = Date.now()) {
  const start = indexHtml.indexOf('function bangkokNow(instant = Date.now()) {');
  const end = indexHtml.indexOf('// 2. State + Safe V1 -> V2.5 Data Migration', start);
  assert.ok(start > 0 && end > start, 'Expected Bangkok date helpers block in public/index.html');
  const snippet = indexHtml.slice(start, end);
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [nowMs])); }
    static now() { return nowMs; }
  }
  const ctx = {
    Date: FixedDate,
    Number,
    String,
    Array,
    isBackupDate: (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v),
    parseLocalISODate: (iso) => {
      const p = String(iso || '').split('-').map(Number);
      if (p.length !== 3 || !p[0] || !p[1] || !p[2]) return null;
      return new Date(p[0], p[1] - 1, p[2]);
    }
  };
  vm.createContext(ctx);
  vm.runInContext(snippet, ctx, { filename: 'public/index.html [bangkok-helpers]' });
  return ctx;
}

function extractWorkerDateHelpers() {
  const isoStart = workerSrc.indexOf('function bangkokDateISO(');
  const isoEnd = workerSrc.indexOf('function formatIsoYMD(', isoStart);
  const keyStart = workerSrc.indexOf('function bangkokDateKey(');
  const keyEnd = workerSrc.indexOf('function parseEntitlementTime(', keyStart);
  assert.ok(isoStart > 0 && isoEnd > isoStart, 'Expected bangkokDateISO in src/worker.js');
  assert.ok(keyStart > 0 && keyEnd > keyStart, 'Expected bangkokDateKey in src/worker.js');
  const ctx = { Date, Number, String };
  vm.createContext(ctx);
  vm.runInContext(workerSrc.slice(isoStart, isoEnd) + '\n' + workerSrc.slice(keyStart, keyEnd), ctx, {
    filename: 'src/worker.js [bangkok-helpers]'
  });
  return ctx;
}

function extractDatePickerHelpers() {
  const start = indexHtml.indexOf('// --- 5. Custom Warm Cozy Thai Date Picker Engine');
  const end = indexHtml.indexOf('let dpActiveInput = null;', start);
  assert.ok(start > 0 && end > start, 'Expected Date Picker helpers block in public/index.html');
  const ctx = { Date, Number, String };
  vm.createContext(ctx);
  return vm.runInContext(
    indexHtml.slice(start, end) + '\n({ bangkokNow, bangkokTodayISO, pickerToday, toISO, parseISO });',
    ctx,
    { filename: 'public/index.html [datepicker-helpers]' }
  );
}

test('Late-night Bangkok 23:43 +07:00 on day 15 stays on 2026-12-15 (never jumps to day 14)', () => {
  const lateNightIso = '2026-12-15T23:43:00+07:00';
  const lateNightMs = Date.parse(lateNightIso);
  const lateNightDate = new Date(lateNightMs);

  const fe = extractFrontendDateHelpers(lateNightMs);
  const wk = extractWorkerDateHelpers();
  const dp = extractDatePickerHelpers();

  // Frontend main helpers (epoch ms, Date object, and Date.now() default)
  assert.equal(fe.todayISO(), '2026-12-15');
  assert.equal(fe.bangkokDateISO(lateNightMs), '2026-12-15');
  assert.equal(fe.bangkokDateISO(lateNightDate), '2026-12-15');
  assert.equal(fe.bangkokClock(), '23:43');
  assert.equal(fe.bangkokClock(lateNightMs), '23:43');
  assert.equal(fe.bangkokClock(lateNightDate), '23:43');
  assert.equal(fe.formatThaiDate('2026-12-15'), '15 ธ.ค. 2569');
  assert.equal(fe.formatThaiDate('2026-12-15', false), '15 ธ.ค.');

  // Date Picker helpers
  assert.equal(dp.bangkokTodayISO(lateNightMs), '2026-12-15');
  assert.equal(dp.bangkokTodayISO(lateNightDate), '2026-12-15');
  assert.equal(dp.toISO(dp.pickerToday(lateNightMs)), '2026-12-15');

  // Vroomi Life helper
  assert.equal(lifeBangkok(lateNightMs), '2026-12-15');
  assert.equal(lifeBangkok(lateNightDate), '2026-12-15');

  // Cloudflare Worker helpers
  assert.equal(wk.bangkokDateISO(0, lateNightMs), '2026-12-15');
  assert.equal(wk.bangkokDateISO(0, lateNightDate), '2026-12-15');
  assert.equal(wk.bangkokDateKey(lateNightMs), '2026-12-15');
  assert.equal(wk.bangkokDateKey(lateNightDate), '2026-12-15');
});

test('Bangkok midnight boundary (23:59:59 -> 00:00:00 -> 00:15:00 +07:00) and year rollover stay exact', () => {
  const fe = extractFrontendDateHelpers();
  const wk = extractWorkerDateHelpers();
  const dp = extractDatePickerHelpers();

  const cases = [
    ['2026-12-15T23:59:59+07:00', '2026-12-15', '23:59'],
    ['2026-12-16T00:00:00+07:00', '2026-12-16', '00:00'],
    ['2026-12-16T00:15:00+07:00', '2026-12-16', '00:15'],
    ['2026-12-31T23:43:00+07:00', '2026-12-31', '23:43'],
    ['2027-01-01T00:05:00+07:00', '2027-01-01', '00:05'],
    ['2026-04-15T23:43:00+07:00', '2026-04-15', '23:43'],
    ['2026-04-16T00:01:00+07:00', '2026-04-16', '00:01']
  ];

  for (const [ts, expectedIso, expectedClock] of cases) {
    const ms = Date.parse(ts);
    assert.equal(fe.bangkokDateISO(ms), expectedIso, `fe.bangkokDateISO(${ts})`);
    assert.equal(fe.bangkokClock(ms), expectedClock, `fe.bangkokClock(${ts})`);
    assert.equal(dp.bangkokTodayISO(ms), expectedIso, `dp.bangkokTodayISO(${ts})`);
    assert.equal(lifeBangkok(ms), expectedIso, `lifeBangkok(${ts})`);
    assert.equal(wk.bangkokDateISO(0, ms), expectedIso, `wk.bangkokDateISO(${ts})`);
    assert.equal(wk.bangkokDateKey(ms), expectedIso, `wk.bangkokDateKey(${ts})`);
  }

  // Month/year formatting stays pinned to Asia/Bangkok Buddhist Era
  assert.equal(fe.formatThaiMonth(2026, 11), 'ธันวาคม 2569');
  assert.equal(fe.formatThaiMonth(2027, 0), 'มกราคม 2570');
});

test('refreshBangkokDay advances stale day-14 date to day-15 at 23:43 +07:00 without clobbering user-picked dates', () => {
  const start = indexHtml.indexOf('function refreshBangkokDay() {');
  const end = indexHtml.indexOf('let upgradeRequired = false;', start);
  assert.ok(start > 0 && end > start, 'Expected refreshBangkokDay in public/index.html');
  const fnSrc = indexHtml.slice(start, end);

  const lateNightMs = Date.parse('2026-12-15T23:43:00+07:00');
  const runCase = ({ curDate, draftWorkDate, userPickedDate, openTrips = 0, shiftInput = false }) => {
    const events = [];
    const ctx = {
      draftWorkDate,
      userPickedDate,
      refreshingDate: false,
      editingId: null,
      el: {
        inpDate: {
          value: curDate,
          dispatchEvent: (e) => events.push(e.type)
        }
      },
      Event: class { constructor(type) { this.type = type; } },
      window: { __VROOMI_SYNC_DATE_TRIGGERS__: () => events.push('sync-triggers') },
      todayISO: () => '2026-12-15',
      bangkokNow: () => new Date(lateNightMs + 7 * 3600000),
      isBackupDate: (v) => /^\d{4}-\d{2}-\d{2}$/.test(v),
      shiftHasInput: () => shiftInput,
      getOpenLiveTrips: () => Array(openTrips).fill({}),
      readTipDrafts: () => ({}),
      clearShiftExample: () => {},
      checkCarCareAlerts: () => {},
      updateNotificationDots: () => {},
      renderHistory: () => {}
    };
    vm.createContext(ctx);
    vm.runInContext(fnSrc + '\nrefreshBangkokDay();', ctx);
    return { date: ctx.el.inpDate.value, draftWorkDate: ctx.draftWorkDate, events };
  };

  // Stale day-14 date even when draftWorkDate already rolled to day-15 -> advances to 2026-12-15!
  const recovered = runCase({ curDate: '2026-12-14', draftWorkDate: '2026-12-15', userPickedDate: false });
  assert.equal(recovered.date, '2026-12-15');
  assert.ok(recovered.events.includes('change'));

  // Intentional user-picked backdate stays untouched!
  const manual = runCase({ curDate: '2026-12-10', draftWorkDate: '2026-12-15', userPickedDate: true });
  assert.equal(manual.date, '2026-12-10');

  // Active open live trips on day-14 stays on day-14!
  const withTrips = runCase({ curDate: '2026-12-14', draftWorkDate: '2026-12-15', userPickedDate: false, openTrips: 1 });
  assert.equal(withTrips.date, '2026-12-14');
});
