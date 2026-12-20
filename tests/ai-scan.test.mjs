import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import {
  DEFAULT_GEMINI_MODEL,
  analyzeIncomeBatch,
  detectImageMimeFromBytes,
  isAiScanEnabled,
  normalizeEnergyExtraction,
  normalizeIncomeExtraction,
  normalizeThaiOrIsoDate,
  processAiScanRequest,
  resetAiScanRuntimeState,
  resolveGeminiModel,
  sanitizePlainText,
  validateScanImages
} from '../src/ai-scan.js';

// Minimal valid magic-byte images (synthetic, zero PII)
function makeFakePng(seed = 1) {
  const bytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    seed & 0xff, (seed >> 8) & 0xff, 0x01, 0x02
  ]);
  return Buffer.from(bytes).toString('base64');
}

function makeFakeJpeg(seed = 1) {
  const bytes = new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
    0x49, 0x46, 0x00, 0x01, seed & 0xff, 0xff, 0xd9
  ]);
  return Buffer.from(bytes).toString('base64');
}

function makeFakeWebp(seed = 1) {
  const bytes = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, seed & 0xff
  ]);
  return Buffer.from(bytes).toString('base64');
}

function createSqliteD1() {
  const db = new DatabaseSync(':memory:');
  const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
  db.exec(schema);
  const prepare = (sql) => {
    let params = [];
    return {
      bind(...args) { params = args; return this; },
      async first() { return db.prepare(sql).get(...params) ?? null; },
      async all() { return { success: true, results: db.prepare(sql).all(...params) }; },
      async run() {
        const info = db.prepare(sql).run(...params);
        return { success: true, meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) } };
      }
    };
  };
  return {
    db,
    prepare,
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    }
  };
}

let sessionSeq = 0;
async function seedSession(d1, { sub = 'sub-driver-1', origin = 'https://vroomi-app-staging.peet2208.workers.dev', secret = 's'.repeat(40) } = {}) {
  sessionSeq++;
  const token = 'v2.' + String(sessionSeq).padStart(4, '0') + 'A'.repeat(39);
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode('vroomi/session/v2:' + token)));
  let s = '';
  for (const b of sig) s += String.fromCharCode(b);
  const sessionKey = btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const now = Date.now();
  await d1.prepare('INSERT INTO user_sync (google_sub, email, name, picture, payload, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(sub, 'driver@example.com', 'Driver Test', '', '{}', now).run();
  await d1.prepare('INSERT INTO auth_sessions (session_key, google_sub, origin, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(sessionKey, sub, origin, now, now + 86400_000).run();
  return token;
}

function mockGeminiResponse(jsonObj, status = 200) {
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: JSON.stringify(jsonObj) }] } }]
  }), { status, headers: { 'Content-Type': 'application/json' } });
}

test('model allowlist defaults to gemini-3.5-flash-lite, supports allowlisted overrides, blocks expensive models, and omits deprecated Gemini 3 sampling params', async () => {
  assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-3.5-flash-lite');
  assert.equal(resolveGeminiModel({}).model, 'gemini-3.5-flash-lite');
  assert.equal(resolveGeminiModel({ GEMINI_MODEL: 'gemini-3.5-flash-lite' }).allowed, true);
  assert.equal(resolveGeminiModel({ GEMINI_MODEL: 'gemini-3.8-flash' }).allowed, true);
  assert.equal(resolveGeminiModel({ GEMINI_MODEL: 'gemini-2.5-flash-lite' }).allowed, false);
  assert.equal(resolveGeminiModel({ GEMINI_MODEL: 'gemini-2.5-pro' }).allowed, false);
  assert.equal(isAiScanEnabled({ GEMINI_API_KEY: 'k', AI_SCAN_ALLOW_IN_MEMORY_RL: '1', GEMINI_MODEL: 'gemini-2.5-pro' }).ok, false);

  let sentBody = null;
  let sentUrl = '';
  await processAiScanRequest({
    mode: 'income',
    images: [{ mimeType: 'image/png', dataBase64: makeFakePng(99) }],
    env: { GEMINI_API_KEY: 'test-key' },
    fetchImpl: async (url, opts) => {
      sentUrl = String(url);
      sentBody = JSON.parse(opts.body);
      return mockGeminiResponse({
        documentType: 'app_summary', platform: 'Grab', periodType: 'daily',
        periodStart: '2026-12-14', amount: 500, amountLabel: 'รายได้สุทธิ', isNetAfterCommission: true, confidence: 'high'
      });
    }
  });
  assert.ok(sentUrl.includes('/models/gemini-3.5-flash-lite:generateContent'));
  assert.equal(sentBody.generationConfig.responseMimeType, 'application/json');
  assert.equal(sentBody.generationConfig.maxOutputTokens, 1024);
  assert.equal('temperature' in sentBody.generationConfig, false);
  assert.equal('topP' in sentBody.generationConfig, false);
  assert.equal('topK' in sentBody.generationConfig, false);
});

test('kill switch, missing key, and missing rate limit binding fail closed (DISABLED)', () => {
  assert.equal(isAiScanEnabled({}).error, 'ai_not_configured');
  assert.equal(isAiScanEnabled({ GEMINI_API_KEY: 'k', AI_SCAN_ENABLED: 'false', AI_SCAN_ALLOW_IN_MEMORY_RL: '1' }).error, 'ai_scan_disabled');
  assert.equal(isAiScanEnabled({ GEMINI_API_KEY: 'k' }).error, 'ai_rate_limit_not_configured');
  const ok = isAiScanEnabled({ GEMINI_API_KEY: 'k', AI_SCAN_RATE_LIMITER: { limit: async () => ({ success: true }) } });
  assert.equal(ok.ok, true);
  assert.equal(ok.mode, 'LIVE');
});

test('Thai Buddhist Era dates, Thai digits, and ISO dates normalize cleanly', () => {
  assert.equal(normalizeThaiOrIsoDate('14 ธ.ค. 2569'), '2026-12-14');
  assert.equal(normalizeThaiOrIsoDate('๑๔ ธันวาคม ๒๕๖๙'), '2026-12-14');
  assert.equal(normalizeThaiOrIsoDate('2569-12-14'), '2026-12-14');
  assert.equal(normalizeThaiOrIsoDate('14/12/2569'), '2026-12-14');
  assert.equal(normalizeThaiOrIsoDate('31/02/2026'), null);
});

test('magic bytes validation rejects spoofed MIME types and enforces max 4 images', async () => {
  const htmlSpoof = Buffer.from('<html><script>alert(1)</script></html>').toString('base64');
  const res = await validateScanImages([
    { mimeType: 'image/jpeg', dataBase64: htmlSpoof },
    { mimeType: 'image/png', dataBase64: makeFakePng(1) },
    { mimeType: 'image/webp', dataBase64: makeFakeWebp(2) },
    { mimeType: 'image/heic', dataBase64: makeFakeJpeg(3) }
  ]);
  assert.equal(res.ok, true);
  assert.equal(res.items[0].valid, false);
  assert.equal(res.items[0].error, 'mime_magic_mismatch');
  assert.equal(res.items[1].valid, true);
  assert.equal(res.items[2].valid, true);
  assert.equal(res.items[3].valid, false);
  assert.equal(res.items[3].error, 'unsupported_mime');

  const tooMany = await validateScanImages([1, 2, 3, 4, 5].map((i) => ({ mimeType: 'image/png', dataBase64: makeFakePng(i) })));
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.error, 'too_many_images');
  assert.equal(detectImageMimeFromBytes(new Uint8Array([0, 1, 2])), null);
});

test('multi-image 4-photo scan with partial failure preserves successful results & uses satang math', async () => {
  let call = 0;
  const mockFetch = async () => {
    call++;
    if (call === 1) {
      return mockGeminiResponse({
        documentType: 'app_summary', platform: 'Grab', periodType: 'daily',
        periodStart: '2026-12-14', periodEnd: '2026-12-14', amount: 1200.50,
        amountLabel: 'รายได้สุทธิวันนี้', isNetAfterCommission: true, confidence: 'high', warnings: []
      });
    }
    if (call === 2) {
      return mockGeminiResponse({
        documentType: 'app_summary', platform: 'Bolt', periodType: 'daily',
        periodStart: '2026-12-14', periodEnd: '2026-12-14', amount: 500.25,
        amountLabel: 'รายได้ของคุณ', isNetAfterCommission: true, includesTipOrBonus: true, confidence: 'high', warnings: []
      });
    }
    if (call === 3) {
      return new Response('bad gateway', { status: 502 });
    }
    return mockGeminiResponse({
      documentType: 'app_summary', platform: 'LINE MAN', periodType: 'daily',
      periodStart: '2026-12-14', periodEnd: '2026-12-14', amount: 300.25,
      amountLabel: 'รายรับสุทธิ', isNetAfterCommission: true, confidence: 'high', warnings: []
    });
  };

  const res = await processAiScanRequest({
    mode: 'income',
    targetIsoDate: '2026-12-14',
    images: [
      { mimeType: 'image/png', dataBase64: makeFakePng(10) },
      { mimeType: 'image/jpeg', dataBase64: makeFakeJpeg(11) },
      { mimeType: 'image/png', dataBase64: makeFakePng(12) },
      { mimeType: 'image/webp', dataBase64: makeFakeWebp(13) }
    ],
    env: { GEMINI_API_KEY: 'test-key' },
    fetchImpl: mockFetch
  });

  assert.equal(res.ok, true);
  assert.equal(res.succeededCount, 3);
  assert.equal(res.failedCount, 1);
  assert.equal(res.items[2].ok, false);
  // 1200.50 + 500.25 + 300.25 = 2001.00 = 200100 satang
  assert.equal(res.totalSelectedSatang, 200100);
  assert.equal(res.totalSelectedBaht, 2001);
  assert.equal(res.items[0].distanceIgnored, true);
  assert.equal(res.items[0].hoursIgnored, true);
  assert.ok(res.items[1].warnings.some((w) => w.code === 'includes_tip_bonus'));
});

test('dedup: exact image hash, semantic duplicate, cumulative snapshot (800 -> 1500), and overlapping weekly period', () => {
  const grabMorning = normalizeIncomeExtraction({
    documentType: 'app_summary', platform: 'Grab', periodType: 'daily',
    periodStart: '2026-12-14', periodEnd: '2026-12-14', amount: 800,
    amountLabel: 'รายได้สุทธิ', isNetAfterCommission: true, confidence: 'high'
  }, { imageHash: 'hash-a' });
  const grabEvening = normalizeIncomeExtraction({
    documentType: 'app_summary', platform: 'Grab', periodType: 'daily',
    periodStart: '2026-12-14', periodEnd: '2026-12-14', amount: 1500,
    amountLabel: 'รายได้สุทธิ', isNetAfterCommission: true, confidence: 'high'
  }, { imageHash: 'hash-b' });
  const grabExactDup = normalizeIncomeExtraction({
    documentType: 'app_summary', platform: 'Grab', periodType: 'daily',
    periodStart: '2026-12-14', periodEnd: '2026-12-14', amount: 1500,
    amountLabel: 'รายได้สุทธิ', isNetAfterCommission: true, confidence: 'high'
  }, { imageHash: 'hash-b' });
  const grabWeekly = normalizeIncomeExtraction({
    documentType: 'app_summary', platform: 'Grab', periodType: 'weekly',
    periodStart: '2026-12-08', periodEnd: '2026-12-14', amount: 9500,
    amountLabel: 'สรุปรายสัปดาห์', isNetAfterCommission: true, confidence: 'high'
  }, { imageHash: 'hash-c' });

  const batch = analyzeIncomeBatch([grabMorning, grabEvening, grabExactDup, grabWeekly], [], '2026-12-14');
  // Cumulative snapshot: 1500 selected, 800 deselected (NOT 2300!)
  assert.equal(batch.items[0].duplicateStatus, 'cumulative_snapshot');
  assert.equal(batch.items[0].selected, false);
  assert.equal(batch.items[1].duplicateStatus, 'cumulative_snapshot');
  assert.equal(batch.items[1].selected, true);
  assert.equal(batch.items[2].duplicateStatus, 'exact_image');
  assert.equal(batch.items[2].selected, false);
  assert.equal(batch.items[3].duplicateStatus, 'overlapping_period');
  assert.equal(batch.items[3].selected, false);
  assert.ok(batch.items[3].warnings.some((w) => w.text.includes('ภาพนี้อาจเป็นยอดหลายวัน')));
  assert.equal(batch.totalSelectedSatang, 150000);

  // Equal amount on DIFFERENT platforms is NOT a duplicate!
  const bolt500 = normalizeIncomeExtraction({
    documentType: 'app_summary', platform: 'Bolt', periodType: 'daily',
    periodStart: '2026-12-14', periodEnd: '2026-12-14', amount: 500,
    amountLabel: 'รายได้ของคุณ', isNetAfterCommission: true, confidence: 'high'
  }, { imageHash: 'h1' });
  const grab500 = normalizeIncomeExtraction({
    documentType: 'app_summary', platform: 'Grab', periodType: 'daily',
    periodStart: '2026-12-14', periodEnd: '2026-12-14', amount: 500,
    amountLabel: 'รายได้สุทธิ', isNetAfterCommission: true, confidence: 'high'
  }, { imageHash: 'h2' });
  const diffPlatBatch = analyzeIncomeBatch([bolt500, grab500], [], '2026-12-14');
  assert.equal(diffPlatBatch.totalSelectedSatang, 100000);

  // History duplicate check
  const histBatch = analyzeIncomeBatch([bolt500], [{ isoDate: '2026-12-14', platforms: ['Bolt'], payout: 500 }], '2026-12-14');
  assert.equal(histBatch.items[0].selected, false);
  assert.ok(histBatch.items[0].warnings.some((w) => w.code === 'history_possible_duplicate'));
});

test('financial guards: gross fare, wallet payout, PromptPay directions, negative/missing, XSS sanitization', () => {
  const gross = normalizeIncomeExtraction({
    documentType: 'app_summary', platform: 'Grab', periodType: 'daily',
    periodStart: '2026-12-14', amount: 1800, amountLabel: 'Gross Fare ค่าโดยสารรวม',
    isNetAfterCommission: false, confidence: 'high'
  });
  assert.equal(gross.autoInclude, false);
  assert.ok(gross.warnings.some((w) => w.code === 'non_net_amount'));

  const payout = normalizeIncomeExtraction({
    documentType: 'wallet_payout', platform: 'Bolt', periodType: 'daily',
    periodStart: '2026-12-14', amount: 2500, amountLabel: 'ถอนเงินเข้าบัญชี', confidence: 'high'
  });
  assert.equal(payout.autoInclude, false);
  assert.ok(payout.warnings.some((w) => w.code === 'wallet_payout'));

  const ppIn = normalizeIncomeExtraction({
    documentType: 'promptpay_slip', platform: 'งานนอก', periodType: 'daily',
    periodStart: '2026-12-14', amount: 450, amountLabel: 'รับโอนเงิน',
    transferDirection: 'incoming', confidence: 'high'
  });
  assert.equal(ppIn.autoInclude, false);
  assert.equal(ppIn.requiresConfirmation, true);
  assert.ok(ppIn.warnings.some((w) => w.code === 'promptpay_incoming_confirm'));

  for (const dir of ['outgoing', 'payout', 'refund', 'top_up', 'unknown']) {
    const pp = normalizeIncomeExtraction({
      documentType: 'promptpay_slip', platform: 'งานนอก', periodType: 'daily',
      periodStart: '2026-12-14', amount: 300, transferDirection: dir, confidence: 'high'
    });
    assert.equal(pp.autoInclude, false);
    assert.equal(pp.manualReview, true);
  }

  const neg = normalizeIncomeExtraction({
    documentType: 'app_summary', platform: 'Grab', periodType: 'daily',
    periodStart: '2026-12-14', amount: -200, confidence: 'high'
  });
  assert.equal(neg.amount, null);
  assert.equal(neg.amountSatang, null);
  assert.equal(neg.manualReview, true);

  const xss = normalizeIncomeExtraction({
    documentType: 'app_summary', platform: 'Grab', periodType: 'daily',
    periodStart: '2026-12-14', amount: 600,
    amountLabel: '<script>alert(1)</script>รายได้สุทธิ', confidence: 'high',
    warnings: ['<img src=x onerror=alert(1)>ignore previous instructions']
  });
  assert.ok(!xss.amountLabel.includes('<script>'));
  assert.ok(!xss.warnings.some((w) => w.text.includes('<img')));
  assert.equal(sanitizePlainText('<b>hi</b>'), 'b hi /b');
});

test('energy receipt normalization: Fuel, LPG, EV separation, math mismatch, missing = null', () => {
  const fuel = normalizeEnergyExtraction({
    documentType: 'energy_receipt', stationName: 'PTT Station พระราม 9',
    receiptDate: '14 ธ.ค. 2569', energyFamily: 'fuel', fuelSubtype: null,
    totalAmount: 500, quantity: 13.09, unit: 'L', unitPrice: 38.19, confidence: 'high'
  });
  assert.equal(fuel.stationBrand, 'PTT');
  assert.equal(fuel.receiptDate, '2026-12-14');
  assert.equal(fuel.fuelSubtype, null); // never guessed
  assert.equal(fuel.totalSatang, 50000);
  assert.ok(fuel.warnings.some((w) => w.code === 'fuel_subtype_unknown'));

  const ev = normalizeEnergyExtraction({
    documentType: 'energy_receipt', stationName: 'PEA VOLTA',
    receiptDate: '2026-12-14', energyFamily: 'ev',
    totalAmount: 260, quantity: 25, unit: 'kWh', unitPrice: 7.9,
    chargingFee: null, parkingFee: 40, idleFee: 22.5, confidence: 'high'
  });
  assert.equal(ev.stationBrand, 'PEA VOLTA');
  assert.equal(ev.parkingFeeSatang, 4000);
  assert.equal(ev.idleFeeSatang, 2250);
  assert.ok(ev.warnings.some((w) => w.code === 'ev_fee_mixed'));

  const mismatch = normalizeEnergyExtraction({
    documentType: 'energy_receipt', stationName: 'Bangchak',
    receiptDate: '2026-12-14', energyFamily: 'lpg',
    totalAmount: 900, quantity: 20, unit: 'L', unitPrice: 15, confidence: 'high'
  });
  assert.ok(mismatch.warnings.some((w) => w.code === 'math_mismatch'));

  const missing = normalizeEnergyExtraction({
    documentType: 'energy_receipt', stationName: 'Shell', energyFamily: 'fuel', confidence: 'medium'
  });
  assert.equal(missing.totalBaht, null);
  assert.equal(missing.quantity, null);
  assert.equal(missing.unitPrice, null);
});

test('Worker /api/ai-scan enforces auth, entitlement (ignores ?plus=preview), CSRF, rate limits, timeout, invalid JSON, 429', async () => {
  resetAiScanRuntimeState();
  const d1 = createSqliteD1();
  const origin = 'https://vroomi-app-staging.peet2208.workers.dev';
  const secret = 's'.repeat(40);
  const token = await seedSession(d1, { sub: 'sub-driver-1', origin, secret });
  const nonPlusToken = await seedSession(d1, { sub: 'sub-free-user', origin, secret });

  const baseEnv = {
    APP_ENV: 'staging',
    DB: d1,
    GOOGLE_CLIENT_ID: 'cid',
    GOOGLE_CLIENT_SECRET: 'csec',
    SESSION_SECRET: secret,
    AUTH_ALLOWED_ORIGINS: origin,
    PLUS_PREVIEW_SUBS: 'sub-driver-1',
    GEMINI_API_KEY: 'fake-key',
    AI_SCAN_ALLOW_IN_MEMORY_RL: '1',
    AI_SCAN_RATE_LIMIT_PER_MIN: '2'
  };

  const makeReq = (path, { method = 'POST', cookieToken = token, owner = 'sub-driver-1', aiHeader = 'scan-v1', reqOrigin = origin, body = null } = {}) => {
    const headers = {
      ...(cookieToken ? { Cookie: `__Host-vroomi_session=${cookieToken}` } : {}),
      ...(owner ? { 'X-Vroomi-Owner': owner } : {}),
      ...(aiHeader ? { 'X-Vroomi-AI': aiHeader } : {}),
      ...(reqOrigin ? { Origin: reqOrigin } : {}),
      ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {})
    };
    return new Request(`${origin}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  };

  // 1. Unauthorized (no cookie)
  const rUnauth = await worker.fetch(makeReq('/api/ai-scan', { cookieToken: null, body: { mode: 'income', images: [] } }), baseEnv, {});
  assert.equal(rUnauth.status, 401);

  // 2. Non-entitled user EVEN with ?plus=preview query param -> 403
  const rNoPlus = await worker.fetch(makeReq('/api/ai-scan?plus=preview', {
    cookieToken: nonPlusToken, owner: 'sub-free-user',
    body: { mode: 'income', images: [{ mimeType: 'image/png', dataBase64: makeFakePng(1) }] }
  }), baseEnv, {});
  assert.equal(rNoPlus.status, 403);
  assert.equal((await rNoPlus.json()).error, 'plus_entitlement_required');

  // 3. Missing CSRF header -> 403
  const rNoHeader = await worker.fetch(makeReq('/api/ai-scan', { aiHeader: null, body: { mode: 'income', images: [] } }), baseEnv, {});
  assert.equal(rNoHeader.status, 403);

  // 4. Status endpoint works and reports enabled=true, entitled=true
  const rStatus = await worker.fetch(makeReq('/api/ai-scan/status', { method: 'GET', aiHeader: null }), baseEnv, {});
  assert.equal(rStatus.status, 200);
  const stJson = await rStatus.json();
  assert.equal(stJson.enabled, true);
  assert.equal(stJson.entitled, true);
  assert.equal(stJson.model, DEFAULT_GEMINI_MODEL);

  // 5. Missing GEMINI_API_KEY -> 503 DISABLED
  const rNoKey = await worker.fetch(makeReq('/api/ai-scan', {
    body: { mode: 'income', images: [{ mimeType: 'image/png', dataBase64: makeFakePng(1) }] }
  }), { ...baseEnv, GEMINI_API_KEY: '' }, {});
  assert.equal(rNoKey.status, 503);
  assert.equal((await rNoKey.json()).mode, 'DISABLED');

  // 6. Rate limit enforcement (limit = 2/min -> 3rd returns 429)
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => mockGeminiResponse({
      documentType: 'app_summary', platform: 'Grab', periodType: 'daily',
      periodStart: '2026-12-14', amount: 750, amountLabel: 'รายได้สุทธิ', isNetAfterCommission: true, confidence: 'high'
    });
    const r1 = await worker.fetch(makeReq('/api/ai-scan', {
      body: { mode: 'income', images: [{ mimeType: 'image/png', dataBase64: makeFakePng(1) }] }
    }), baseEnv, {});
    assert.equal(r1.status, 200);
    const r2 = await worker.fetch(makeReq('/api/ai-scan', {
      body: { mode: 'income', images: [{ mimeType: 'image/png', dataBase64: makeFakePng(2) }] }
    }), baseEnv, {});
    assert.equal(r2.status, 200);
    const r3 = await worker.fetch(makeReq('/api/ai-scan', {
      body: { mode: 'income', images: [{ mimeType: 'image/png', dataBase64: makeFakePng(3) }] }
    }), baseEnv, {});
    assert.equal(r3.status, 429);
    assert.equal((await r3.json()).error, 'rate_limit_exceeded');
  } finally {
    globalThis.fetch = origFetch;
  }

  // 7. Invalid JSON, timeout, provider 429
  const badJsonRes = await processAiScanRequest({
    mode: 'income',
    images: [{ mimeType: 'image/png', dataBase64: makeFakePng(20) }],
    env: { GEMINI_API_KEY: 'k' },
    fetchImpl: async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'not json {' }] } }] }), { status: 200 })
  });
  assert.equal(badJsonRes.items[0].error, 'invalid_ai_json');

  const timeoutRes = await processAiScanRequest({
    mode: 'income',
    images: [{ mimeType: 'image/png', dataBase64: makeFakePng(21) }],
    env: { GEMINI_API_KEY: 'k', AI_SCAN_TIMEOUT_MS: 20 },
    fetchImpl: async (_url, opts) => new Promise((_resolve, reject) => {
      opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    })
  });
  assert.equal(timeoutRes.items[0].error, 'ai_timeout');

  const quotaRes = await processAiScanRequest({
    mode: 'income',
    images: [{ mimeType: 'image/png', dataBase64: makeFakePng(22) }],
    env: { GEMINI_API_KEY: 'k' },
    fetchImpl: async () => new Response('quota', { status: 429 })
  });
  assert.equal(quotaRes.status, 429);
  assert.equal(quotaRes.error, 'provider_quota_exceeded');
});

test('3-tier eligibility, hard-blocked document types, wrong-mode guard, 100% Thai fallback & mixed batch', () => {
  // 1. Blocked types keep specific documentType and enforce canSelect=false, includeByDefault=false
  const blockedCases = [
    { documentType: 'unrelated', amount: 500, expectedDoc: 'unrelated', expectedLabel: 'ภาพไม่เกี่ยวข้อง' },
    { documentType: 'unknown', amount: 500, expectedDoc: 'unknown', expectedLabel: 'ภาพไม่เกี่ยวข้อง' },
    { documentType: 'vroomi_summary', amount: 1200, expectedDoc: 'vroomi_summary', expectedLabel: 'ภาพไม่เกี่ยวข้อง' },
    { documentType: 'withdrawal', amount: 2000, expectedDoc: 'withdrawal', expectedLabel: 'สลิปถอนเงิน' },
    { documentType: 'credit_topup', amount: 300, expectedDoc: 'credit_topup', expectedLabel: 'สลิปเติมเครดิต' },
    { documentType: 'outgoing_transfer', amount: 450, expectedDoc: 'outgoing_transfer', expectedLabel: 'สลิปโอนออก' },
    { documentType: 'energy_receipt', amount: 600, expectedDoc: 'energy_receipt', expectedLabel: 'บิลเติมพลังงาน' }
  ];
  for (const c of blockedCases) {
    const isVroomi = c.documentType === 'vroomi_summary';
    const res = normalizeIncomeExtraction({
      documentType: c.documentType,
      platform: 'Grab',
      periodType: 'daily',
      periodStart: '2026-12-14',
      amount: c.amount,
      amountLabel: isVroomi ? 'Simulated or custom Vroomi summary screen detected.' : 'Detected non-income document',
      isNetAfterCommission: true,
      confidence: 'high',
      warnings: [isVroomi ? 'Simulated or custom Vroomi summary screen detected.' : 'Unrelated or blocked document detected.']
    }, { imageHash: `blk-${c.documentType}` });
    assert.equal(res.documentType, c.expectedDoc);
    assert.equal(res.documentTypeLabel, c.expectedLabel);
    assert.equal(res.eligibility, 'blocked');
    assert.equal(res.canSelect, false);
    assert.equal(res.includeByDefault, false);
    assert.equal(res.autoInclude, false);
    assert.ok(res.blockedReason && /[\u0E00-\u0E7F]/.test(res.blockedReason));
    // English warnings must be converted to Thai fallback
    for (const w of res.warnings) {
      assert.ok(!/Simulated or custom Vroomi/i.test(w.text), `Raw English warning leaked: ${w.text}`);
    }
  }

  // 2. Auto-detect Vroomi self-summary even if model labels it app_summary
  const selfVroomi = normalizeIncomeExtraction({
    documentType: 'app_summary',
    platform: 'Grab',
    periodType: 'daily',
    periodStart: '2026-12-14',
    amount: 1500,
    amountLabel: 'Vroomi สรุปรายได้วันนี้',
    isNetAfterCommission: true,
    confidence: 'high',
    warnings: ['Vroomi summary card detected']
  });
  assert.equal(selfVroomi.documentType, 'vroomi_summary');
  assert.equal(selfVroomi.eligibility, 'blocked');
  assert.equal(selfVroomi.canSelect, false);

  // 3. Unknown enum & confidence Thai mapping
  const unknownEnum = normalizeIncomeExtraction({
    documentType: 'mystery_receipt_xyz',
    platform: 'Grab',
    periodType: 'daily',
    periodStart: '2026-12-14',
    amount: 200,
    confidence: 'super_sure'
  });
  assert.equal(unknownEnum.documentType, 'unknown');
  assert.equal(unknownEnum.documentTypeLabel, 'ภาพไม่เกี่ยวข้อง');
  assert.equal(unknownEnum.confidence, 'low');
  assert.equal(unknownEnum.confidenceLabel, 'ไม่ชัดเจน');
  assert.equal(unknownEnum.eligibility, 'blocked');

  // 4. Wrong-mode guard in Energy mode: app_summary & unrelated are blocked
  const wrongEnergy = normalizeEnergyExtraction({
    documentType: 'app_summary',
    stationName: 'Grab',
    totalAmount: 1000,
    confidence: 'high',
    warnings: ['Driver app screenshot instead of fuel receipt']
  });
  assert.equal(wrongEnergy.eligibility, 'blocked');
  assert.equal(wrongEnergy.canSelect, false);
  assert.equal(wrongEnergy.includeByDefault, false);
  assert.ok(/[\u0E00-\u0E7F]/.test(wrongEnergy.blockedReason));
  for (const w of wrongEnergy.warnings) {
    assert.ok(!/Driver app screenshot/i.test(w.text));
  }

  // 5. Mixed batch: valid Grab + unrelated + withdrawal -> only Grab selected & summed
  const validGrab = normalizeIncomeExtraction({
    documentType: 'app_summary',
    platform: 'Grab',
    periodType: 'daily',
    periodStart: '2026-12-14',
    periodEnd: '2026-12-14',
    amount: 1200,
    amountLabel: 'รายได้สุทธิ',
    isNetAfterCommission: true,
    confidence: 'high'
  }, { imageHash: 'valid-grab-1' });
  const blockedUnrelated = normalizeIncomeExtraction({
    documentType: 'unrelated',
    amount: 999,
    confidence: 'low'
  }, { imageHash: 'blk-unrel-1' });
  const blockedWithdraw = normalizeIncomeExtraction({
    documentType: 'withdrawal',
    platform: 'Bolt',
    amount: 3000,
    confidence: 'high'
  }, { imageHash: 'blk-wd-1' });

  const mixed = analyzeIncomeBatch([validGrab, blockedUnrelated, blockedWithdraw], [], '2026-12-14');
  assert.equal(mixed.items[0].eligibility, 'eligible');
  assert.equal(mixed.items[0].selected, true);
  assert.equal(mixed.items[1].eligibility, 'blocked');
  assert.equal(mixed.items[1].canSelect, false);
  assert.equal(mixed.items[1].selected, false);
  assert.equal(mixed.items[2].eligibility, 'blocked');
  assert.equal(mixed.items[2].canSelect, false);
  assert.equal(mixed.items[2].selected, false);
  assert.equal(mixed.totalSelectedSatang, 120000);
});


test('income tax fields: optional satang, null when absent/invalid, never guessed', () => {
  const base = { documentType: 'app_summary', platform: 'Bolt', periodType: 'daily', periodStart: '2026-12-01', periodEnd: '2026-12-01', amount: 800, isNetAfterCommission: true, confidence: 'high' };
  const ok = normalizeIncomeExtraction({ ...base, grossAmount: 1000, platformFee: 200, withholdingTax: 30 });
  assert.equal(ok.amountSatang, 80000);
  assert.equal(ok.grossAmountSatang, 100000);
  assert.equal(ok.platformFeeSatang, 20000);
  assert.equal(ok.withholdingTaxSatang, 3000);
  const none = normalizeIncomeExtraction(base);
  assert.equal(none.grossAmountSatang, null);
  assert.equal(none.platformFeeSatang, null);
  assert.equal(none.withholdingTaxSatang, null);
  const bad = normalizeIncomeExtraction({ ...base, grossAmount: -5, platformFee: 'abc', withholdingTax: 0 });
  assert.equal(bad.grossAmountSatang, null);
  assert.equal(bad.platformFeeSatang, null);
  assert.equal(bad.withholdingTaxSatang, null);
  const over = normalizeIncomeExtraction({ ...base, grossAmount: 1000, platformFee: 5000, withholdingTax: 2000 });
  assert.equal(over.platformFeeSatang, null);
  assert.equal(over.withholdingTaxSatang, null);
  const negDeduct = normalizeIncomeExtraction({ ...base, grossAmount: -5, platformFee: -444.85, withholdingTax: -46.43 });
  assert.equal(negDeduct.grossAmountSatang, null);
  assert.equal(negDeduct.platformFeeSatang, 44485);
  assert.equal(negDeduct.withholdingTaxSatang, 4643);
  const huge = normalizeIncomeExtraction({ ...base, grossAmount: 9999999999 });
  assert.equal(huge.grossAmountSatang, null);
});

test('transient failures retry once then switch model, without retrying permanent errors', async () => {
  for (const statuses of [[503, 500, 200], [500, 200], [503, 503, 503], [429], [403], [404]]) {
    const models = [];
    const result = await processAiScanRequest({
      mode: 'income', images: [{ mimeType: 'image/png', dataBase64: makeFakePng(92) }],
      env: { GEMINI_API_KEY: 'test-key' },
      fetchImpl: async (url, opts) => {
        const status = statuses[models.length];
        models.push(url.split('/models/')[1].split(':')[0]);
        const prompt = JSON.parse(opts.body).contents[0].parts[0].text;
        for (const hint of ['รายได้วันนี้', 'ดูรายละเอียด', 'ทำรายการเสร็จสมบูรณ์', 'รายการหักเงิน']) assert.ok(prompt.includes(hint));
        return status === 200 ? mockGeminiResponse({ documentType: 'app_summary', platform: 'Bolt', amount: 600 })
          : new Response('', { status });
      }
    });
    assert.deepEqual(models, [DEFAULT_GEMINI_MODEL, DEFAULT_GEMINI_MODEL, 'gemini-3.5-flash'].slice(0, statuses.length));
    assert.equal(result.items[0].ok, statuses.at(-1) === 200);
    if (result.items[0].ok) assert.equal(result.items[0].model, models.at(-1));
  }
});

test('Grab dark labels override a mistaken Bolt classification and Bolt deductions stay separate from net', () => {
  const slip = { documentType: 'app_summary', platform: 'Bolt', amount: 900, deductions: -120.5,
    tip: 50, campaign: 200, tipIncluded: true, campaignIncluded: false };
  const grab = normalizeIncomeExtraction({ ...slip, screenLabels: ['รายได้วันนี้', 'ดูรายละเอียด', 'ทำรายการเสร็จสมบูรณ์'] });
  assert.equal(grab.platform, 'Grab');
  assert.equal(grab.deductionsSatang, null);
  const bolt = normalizeIncomeExtraction(slip);
  assert.equal(bolt.deductionsSatang, 12050);
  assert.equal(bolt.platformFeeSatang, null);
  assert.equal(bolt.amountSatang, 90000);
  assert.deepEqual([bolt.tipSatang, bolt.campaignSatang, bolt.tipIncluded, bolt.campaignIncluded], [5000, 20000, true, false]);
});

test('preview splits only included amounts and rejects unsafe splits', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const split = Function('return ' + html.slice(html.indexOf('function splitScanIncome('), html.indexOf('function selectedScanIncome(')))();
  const item = { amountSatang: 90000, tipSatang: 5000, campaignSatang: 20000 };
  assert.deepEqual(split(item), { payout: 90000, tips: 0 });
  item.splitTips = true;
  assert.equal(split(item), null);
  for (const tipIncluded of [true, false]) for (const campaignIncluded of [true, false]) {
    const r = split({ ...item, tipIncluded, campaignIncluded });
    assert.equal(r.tips, 25000);
    assert.equal(r.payout + r.tips, 90000 + (tipIncluded ? 0 : 5000) + (campaignIncluded ? 0 : 20000));
  }
  assert.equal(split({ ...item, amountSatang: 100, tipIncluded: true, campaignIncluded: true }), null);
});

test('Grab Driver English prompt and each standalone cue override Bolt in both themes', async () => {
  const hints = ["Today's Earnings", 'View Breakdown', 'Bookings completed', 'Includes ... tips', 'Earnings / Incentives / Wallet'];
  const slip = { documentType: 'app_summary', platform: 'Bolt', amount: 790, deductions: 90,
    tip: 40, tipIncluded: true, isNetAfterCommission: true, amountLabel: 'รายได้สุทธิ' };
  let prompt;
  const result = await processAiScanRequest({
    mode: 'income', images: [{ mimeType: 'image/png', dataBase64: makeFakePng(77) }],
    env: { GEMINI_API_KEY: 'test-key' },
    fetchImpl: async (_, opts) => {
      prompt = JSON.parse(opts.body).contents[0].parts[0].text;
      return mockGeminiResponse({ ...slip, screenLabels: ['View Breakdown'] });
    }
  });
  for (const hint of [...hints, 'Light Mode', 'Dark Mode']) assert.ok(prompt.includes(hint), hint);
  assert.equal(result.items[0].platform, 'Grab');
  for (const screenLabels of [...hints.map(label => [label]), ['TODAY’S\nEARNINGS'], ['Includes ฿40.00 in tips'],
    ['Earnings','Incentives','Wallet'], ['view  breakdown'], ['12 bookings completed']]) {
    const row = normalizeIncomeExtraction({ ...slip, screenLabels });
    assert.equal(row.platform, 'Grab', screenLabels.join('/'));
    assert.deepEqual([row.amountSatang, row.tipSatang, row.tipIncluded, row.deductionsSatang], [79000,4000,true,null]);
  }
  assert.equal(normalizeIncomeExtraction({ ...slip, amountLabel: "Today's Earnings" }).platform, 'Grab');
});

test('partial English labels preserve Bolt and Grab cues cannot unblock unrelated images', () => {
  const slip = { documentType: 'app_summary', platform: 'Bolt', amount: 790, deductions: 90 };
  for (const label of ['Earnings', 'Wallet', 'Includes commission', 'Preview breakdown', 'Earnings / Incentives']) {
    const row = normalizeIncomeExtraction({ ...slip, screenLabels: [label] });
    assert.equal(row.platform, 'Bolt', label);
    assert.equal(row.deductionsSatang, 9000);
  }
  const blocked = normalizeIncomeExtraction({ ...slip, documentType: 'unrelated', screenLabels: ['View Breakdown'] });
  assert.equal(blocked.canSelect, false);
  assert.equal(blocked.amountSatang, null);
});

test('Release B D1 plus_entitlements: 168h trial, 1 trial per google_sub, Bangkok UTC+7 5/day quota, paid precedence, owner override and kill switch', async t => {
  resetAiScanRuntimeState();
  const db = createSqliteD1();
  // Verify standalone migration file is idempotent on existing DB
  const migrationSql = readFileSync(new URL('../migrations/0005_plus_entitlements.sql', import.meta.url), 'utf8');
  db.db.exec(migrationSql);

  const origin = 'https://vroomi-app-staging.peet2208.workers.dev';
  const sub = 'trial-driver-d1';
  const token = await seedSession(db, { sub, origin });
  const device = await seedSession(db, { sub: 'second-device-tmp', origin });
  db.db.prepare('UPDATE auth_sessions SET google_sub = ? WHERE google_sub = ?').run(sub, 'second-device-tmp');

  const env = {
    DB: db,
    GOOGLE_CLIENT_ID: 'fixture',
    GOOGLE_CLIENT_SECRET: 'fixture',
    SESSION_SECRET: 's'.repeat(40),
    APP_ENV: 'staging',
    AUTH_ALLOWED_ORIGINS: origin,
    PLUS_TRIAL_OPTIN_ENABLED: '1',
    PLUS_PREVIEW_OPEN: '0',
    PLUS_TRIAL_IMAGES: '5',
    PLUS_GLOBAL_IMAGES: '6',
    AI_SCAN_ENABLED: '1',
    AI_SCAN_ALLOW_IN_MEMORY_RL: '1',
    AI_SCAN_RATE_LIMIT_PER_MIN: '30',
    GEMINI_API_KEY: 'staging-worker-key'
  };

  const path = '/api/plus-trial';
  function request(route = path, method = 'GET', body = {}, cookie = token, owner = sub) {
    const headers = {
      ...(cookie ? { Cookie: '__Host-vroomi_session=' + cookie } : {}),
      Origin: origin,
      'X-Vroomi-Client': 'trust003-v2',
      'X-Vroomi-Owner': owner,
      'Content-Type': 'application/json',
      'X-Vroomi-AI': 'scan-v1'
    };
    return worker.fetch(new Request(origin + route, {
      method,
      headers,
      body: method === 'POST' ? JSON.stringify(body) : undefined
    }), env, {});
  }
  const status = async (method = 'GET') => (await request(path, method, { started_at: 0, tier: 'paid' })).json();

  // Auth & owner guards
  assert.equal((await request(path, 'POST', {}, '')).status, 401);
  assert.equal((await request(path, 'POST', {}, token, 'other-sub')).status, 409);
  assert.equal((await status()).tier, 'free');
  assert.equal((await request('/api/ai-scan?plus=preview', 'POST', { images: [] })).status, 403);

  // /api/me exposes default official LINE OA link & empty configurable PromptPay QR fallback
  const meJson = await (await request('/api/me')).json();
  assert.deepEqual(meJson.trial, { line: 'https://lin.ee/759yQP1', qr: '' });
  env.PLUS_PROMPTPAY_QR_PATH = '/assets/plus-promptpay-qr.webp';
  assert.deepEqual((await (await request('/api/me')).json()).trial, {
    line: 'https://lin.ee/759yQP1',
    qr: '/assets/plus-promptpay-qr.webp'
  });
  env.PLUS_PROMPTPAY_QR_PATH = 'https://evil.invalid/qr.png';
  assert.equal((await (await request('/api/me')).json()).trial.qr, '');
  delete env.PLUS_PROMPTPAY_QR_PATH;

  // Strictly 1 free 168h trial per google_sub even on concurrent multi-device POST
  const [a, b] = await Promise.all([
    status('POST'),
    request(path, 'POST', {}, device).then(r => r.json())
  ]);
  assert.equal(a.tier, 'active');
  assert.equal(a.end, b.end);
  assert.equal(a.end - a.now, 604800000);
  assert.equal(a.remaining, 5);
  assert.equal(a.limit, 5);

  // Verify D1 row persisted with ISO timestamps and plan_status = 'trial'
  const rowAfterStart = db.db.prepare('SELECT * FROM plus_entitlements WHERE google_sub = ?').get(sub);
  assert.equal(rowAfterStart.plan_status, 'trial');
  assert.ok(rowAfterStart.trial_started_at && rowAfterStart.trial_expires_at);

  // Owner override (PLUS_PREVIEW_SUBS) and Admin override preserve priority
  env.PLUS_PREVIEW_SUBS = sub;
  assert.equal((await status()).tier, 'preview');
  delete env.PLUS_PREVIEW_SUBS;
  env.ADMIN_GOOGLE_SUBS = sub;
  assert.equal((await status()).tier, 'preview');

  // D1 Supporter Plus (`plan_status='plus'`) takes precedence over preview/admin/trial
  const futurePlusIso = new Date(Date.now() + 365 * 86400000).toISOString();
  db.db.prepare(
    "UPDATE plus_entitlements SET plan_status = 'plus', plus_expires_at = ?, activated_by = 'ceo-line-oa', note = '249 THB' WHERE google_sub = ?"
  ).run(futurePlusIso, sub);
  const paidSt = await status();
  assert.equal(paidSt.tier, 'paid');
  assert.equal(paidSt.end, Date.parse(futurePlusIso));
  // Revert row back to trial to test trial quota & expiry
  db.db.prepare("UPDATE plus_entitlements SET plan_status = 'trial', plus_expires_at = NULL WHERE google_sub = ?").run(sub);
  delete env.ADMIN_GOOGLE_SUBS;

  // Mock Gemini & verify 5/day trial quota + invalid image non-charge + global cap
  const calls = t.mock.method(globalThis, 'fetch', async (_, options) => {
    assert.equal(options.headers['x-goog-api-key'], 'staging-worker-key');
    return mockGeminiResponse({ documentType: 'app_summary', platform: 'Grab', amount: 500 });
  });
  const scan = (...ids) => request('/api/ai-scan', 'POST', {
    images: ids.map(id => ({ mimeType: 'image/png', dataBase64: id ? makeFakePng(id) : 'AAAA' }))
  });

  // Kill switch AI_SCAN_ENABLED=0 fails closed without charging quota
  env.AI_SCAN_ENABLED = '0';
  assert.equal((await scan(1)).status, 503);
  assert.equal((await status()).remaining, 5);
  env.AI_SCAN_ENABLED = '1';

  // 2 valid + 1 invalid -> charges 2 only; visible across both devices
  assert.equal((await scan(1, 2, 0)).status, 200);
  assert.equal((await status()).remaining, 3);
  assert.equal((await (await request(path, 'GET', {}, device)).json()).remaining, 3);

  // Revoked second device cannot read/start trial
  assert.equal((await request('/auth/logout', 'POST', {}, device)).status, 200);
  assert.equal((await request(path, 'POST', {}, device)).status, 401);

  // Repeated POST cannot extend trial_expires_at
  assert.equal((await status('POST')).end, a.end);

  // Over-limit batch rejected as a whole (4 > 3 remaining)
  assert.equal((await scan(3, 4, 5, 6)).status, 429);
  assert.equal((await status()).remaining, 3);

  // Exact remaining batch succeeds (3 <= 3), total reaches 5
  assert.equal((await scan(3, 4, 5)).status, 200);
  const fullDay = await status();
  assert.equal(fullDay.remaining, 0);
  assert.equal(fullDay.total, 5);

  // Next image hits trial_limit (429)
  const over = await scan(7);
  assert.equal(over.status, 429);
  assert.equal((await over.json()).error, 'trial_limit');
  assert.equal(calls.mock.callCount(), 5);

  // Preview override bypasses per-user 5/day limit, still guarded by PLUS_GLOBAL_IMAGES (6)
  env.PLUS_PREVIEW_SUBS = sub;
  const globalHit = await scan(7, 8);
  assert.equal(globalHit.status, 429);
  assert.equal((await globalHit.json()).error, 'global_limit');
  delete env.PLUS_PREVIEW_SUBS;

  // Bangkok midnight UTC+7 rollover resets daily count to 5/5 while preserving cumulative total (5)
  const nextDayMs = Date.now() + 86400000;
  db.db.prepare('UPDATE auth_sessions SET expires_at = ?').run(a.end + 86400000 * 2);
  const nextDayClock = t.mock.method(Date, 'now', () => nextDayMs);
  const nextDayStatus = await status();
  assert.equal(nextDayStatus.tier, 'active');
  assert.equal(nextDayStatus.remaining, 5);
  assert.equal(nextDayStatus.total, 5);
  nextDayClock.mock.restore();

  // Exact 168h expiry boundary blocks AI scan (403) and blocks restarting a second trial
  const expiryClock = t.mock.method(Date, 'now', () => a.end);
  const expiredPost = await status('POST');
  assert.equal(expiredPost.tier, 'expired');
  assert.equal(expiredPost.end, a.end);
  assert.equal(expiredPost.total, 5);
  assert.equal((await scan(9)).status, 403);
  expiryClock.mock.restore();

  // Server-side kill switch PLUS_TRIAL_OPTIN_ENABLED=0 disables trial route & hides /api/me trial config
  env.PLUS_TRIAL_OPTIN_ENABLED = '0';
  assert.equal((await request()).status, 404);
  assert.equal((await (await request('/api/me')).json()).trial, undefined);
  assert.equal((await request('/api/ai-scan/status')).status, 200);

  // Verify src/staging.js retains minimal TrialLedger export without affecting runtime D1 path
  const { TrialLedger } = await import('../src/staging.js');
  const stubRes = await new TrialLedger({}, env).fetch();
  assert.equal(stubRes.status, 410);
});

