/**
 * Vroomi V2 — 100% Cloudflare Workers + Cloudflare D1 + Google OAuth Cloud Sync
 * Zero external npm dependencies (uses native fetch & Web Crypto API).
 *
 * Required Secrets (set via `wrangler secret put` or Cloudflare Dashboard):
 *   - GOOGLE_CLIENT_ID
 *   - GOOGLE_CLIENT_SECRET
 *   - SESSION_SECRET (any random 32+ char string)
 * Required D1 Binding:
 *   - DB (bound to `vroomi-db` with `schema.sql` applied)
 */

const PTT_SOAP_URL = 'https://orapiweb.pttor.com/oilservice/OilPrice.asmx';
const BANGCHAK_API_URL = 'https://oil-price.bangchak.co.th/ApiOilPrice2/th';
const CACHE_TTL_PEAK_SECONDS = 60 * 15; // 15 min during 16:30-20:30 (announcement) & 04:55-06:15 (05:00 switch)
const CACHE_TTL_NORMAL_SECONDS = 60 * 60; // 1 hour during off-peak hours
const FETCH_TIMEOUT_MS = 4500;
const SESSION_COOKIE = 'vroomi_session';
const STATE_COOKIE = 'vroomi_oauth_state';
const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

const FALLBACK_PRICES = {
  g95: 38.19,
  e20: 29.60,
  g91: 37.82,
  diesel: 39.34,
  ngv: 21.00
};

const ZERO_DIFFS = { g95: 0, e20: 0, g91: 0, diesel: 0, ngv: 0 };

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function getSmartOilCacheTTL() {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Bangkok',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(new Date()).split(':');
    const mins = (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
    // 16:30-20:30 (evening announcement) or 04:55-06:15 (05:00 AM effective time)
    const isPeak = (mins >= 990 && mins <= 1230) || (mins >= 295 && mins <= 375);
    return isPeak ? CACHE_TTL_PEAK_SECONDS : CACHE_TTL_NORMAL_SECONDS;
  } catch {
    return CACHE_TTL_NORMAL_SECONDS;
  }
}

const SOAP_BODY = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
               xmlns:xsd="http://www.w3.org/2001/XMLSchema"
               xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <CurrentOilPrice xmlns="http://www.pttor.com">
      <Language>TH</Language>
    </CurrentOilPrice>
  </soap:Body>
</soap:Envelope>`;

// ==========================================
// 1. Oil Price API (PTT OR + Bangchak Tomorrow Price Alert)
// ==========================================
async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function decodeXmlEntities(str) {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"');
}

function mapProductToKey(product) {
  if (/แก๊สโซฮอล์\s*95/i.test(product) && !/พรีเมียม|ซูเปอร์|Super|Premium/i.test(product)) return 'g95';
  if (/E20/i.test(product) && !/พรีเมียม|Super|Premium/i.test(product)) return 'e20';
  if (/แก๊สโซฮอล์\s*91/i.test(product)) return 'g91';
  if (/ดีเซล/i.test(product) && !/B20|พรีเมียม|ซูเปอร์|Super|Premium/i.test(product)) return 'diesel';
  if (/NGV/i.test(product)) return 'ngv';
  return null;
}

function parsePttOilXml(rawSoapXml) {
  const resultMatch = rawSoapXml.match(/<CurrentOilPriceResult>([\s\S]*?)<\/CurrentOilPriceResult>/i);
  if (!resultMatch) return null;
  const innerXml = decodeXmlEntities(resultMatch[1]);
  const fuelBlocks = innerXml.match(/<FUEL>[\s\S]*?<\/FUEL>/gi);
  if (!fuelBlocks || fuelBlocks.length === 0) return null;

  const prices = { ...FALLBACK_PRICES };
  let matched = 0;
  for (const block of fuelBlocks) {
    const prodMatch = block.match(/<PRODUCT>([\s\S]*?)<\/PRODUCT>/i);
    const priceMatch = block.match(/<PRICE>([\s\S]*?)<\/PRICE>/i);
    if (!prodMatch || !priceMatch) continue;
    const key = mapProductToKey(prodMatch[1].trim());
    const price = parseFloat(priceMatch[1].trim());
    if (key && Number.isFinite(price) && price > 0) {
      prices[key] = round2(price);
      matched++;
    }
  }
  return matched >= 2 ? prices : null;
}

async function fetchFromPTT() {
  const res = await fetchWithTimeout(PTT_SOAP_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      'SOAPAction': '"http://www.pttor.com/CurrentOilPrice"'
    },
    body: SOAP_BODY
  });
  if (!res.ok) return null;
  return parsePttOilXml(await res.text());
}

async function fetchFromBangchak() {
  const res = await fetchWithTimeout(BANGCHAK_API_URL, {
    method: 'GET',
    headers: { 'Accept': 'application/json' }
  });
  if (!res.ok) return null;
  const raw = await res.json();
  const first = Array.isArray(raw) ? raw[0] : raw;
  const listStr = first && first.OilList ? first.OilList : null;
  const items = typeof listStr === 'string' ? JSON.parse(listStr) : (Array.isArray(listStr) ? listStr : null);
  if (!Array.isArray(items)) return null;

  const prices = { ...FALLBACK_PRICES };
  const tomorrowPrices = { ...FALLBACK_PRICES };
  const tomorrowDiff = { ...ZERO_DIFFS };
  const yesterdayDiff = { ...ZERO_DIFFS };
  let matched = 0;

  for (const item of items) {
    const key = mapProductToKey(String(item.OilName || ''));
    const todayP = parseFloat(item.PriceToday);
    if (!key || !Number.isFinite(todayP) || todayP <= 0) continue;

    prices[key] = round2(todayP);
    const tmrP = parseFloat(item.PriceTomorrow);
    const diffTmrRaw = parseFloat(item.PriceDifTomorrow);
    const diffYstRaw = parseFloat(item.PriceDifYesterday);

    if (Number.isFinite(tmrP) && tmrP > 0) {
      tomorrowPrices[key] = round2(tmrP);
      tomorrowDiff[key] = Number.isFinite(diffTmrRaw) ? round2(diffTmrRaw) : round2(tmrP - todayP);
    } else {
      tomorrowPrices[key] = round2(todayP);
      tomorrowDiff[key] = Number.isFinite(diffTmrRaw) ? round2(diffTmrRaw) : 0;
    }

    if (Number.isFinite(diffYstRaw)) {
      yesterdayDiff[key] = round2(diffYstRaw);
    } else {
      const ystP = parseFloat(item.PriceYesterday);
      yesterdayDiff[key] = (Number.isFinite(ystP) && ystP > 0) ? round2(todayP - ystP) : 0;
    }
    matched++;
  }

  if (matched < 2) return null;
  return {
    prices,
    tomorrowPrices,
    tomorrowDiff,
    yesterdayDiff,
    announcedDate: first && first.OilPriceDate ? String(first.OilPriceDate) : '',
    announcedTime: first && first.OilPriceTime ? String(first.OilPriceTime) : ''
  };
}

async function handleOilPrices(request, ctx) {
  const cache = caches.default;
  const cacheKey = new Request(new URL('/api/oil-prices', request.url).toString(), { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  const ttl = getSmartOilCacheTTL();
  const now = new Date();
  const thaiDate = now.toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: '2-digit'
  });
  const thaiTime = now.toLocaleTimeString('th-TH', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });

  // Fetch Bangchak (includes tomorrow 05:00 prices) + PTT (includes NGV + redundancy) in parallel
  const [bcpRes, pttRes] = await Promise.allSettled([fetchFromBangchak(), fetchFromPTT()]);
  const bcp = bcpRes.status === 'fulfilled' ? bcpRes.value : null;
  const ptt = pttRes.status === 'fulfilled' ? pttRes.value : null;

  let payload = {
    ok: true,
    live: false,
    provider: 'fallback',
    source: 'ราคาอ้างอิง ปตท. (Fallback)',
    updatedAt: now.toISOString(),
    cacheTtlSeconds: ttl,
    prices: { ...FALLBACK_PRICES },
    tomorrowPrices: { ...FALLBACK_PRICES },
    tomorrowDiff: { ...ZERO_DIFFS },
    yesterdayDiff: { ...ZERO_DIFFS },
    hasTomorrowChange: false
  };

  if (bcp && ptt) {
    const mergedPrices = { ...bcp.prices, ngv: ptt.ngv };
    const mergedTomorrow = { ...bcp.tomorrowPrices, ngv: ptt.ngv };
    const hasTomorrowChange = Object.values(bcp.tomorrowDiff).some((d) => Math.abs(d) >= 0.01);
    payload = {
      ok: true,
      live: true,
      provider: 'PTT+Bangchak',
      source: `ปตท./บางจาก อัปเดต ${thaiDate} ${thaiTime} น.`,
      updatedAt: now.toISOString(),
      cacheTtlSeconds: ttl,
      prices: mergedPrices,
      tomorrowPrices: mergedTomorrow,
      tomorrowDiff: bcp.tomorrowDiff,
      yesterdayDiff: bcp.yesterdayDiff,
      hasTomorrowChange
    };
  } else if (bcp) {
    const hasTomorrowChange = Object.values(bcp.tomorrowDiff).some((d) => Math.abs(d) >= 0.01);
    payload = {
      ok: true,
      live: true,
      provider: 'Bangchak',
      source: `บางจาก อัปเดต ${thaiDate} ${thaiTime} น.`,
      updatedAt: now.toISOString(),
      cacheTtlSeconds: ttl,
      prices: bcp.prices,
      tomorrowPrices: bcp.tomorrowPrices,
      tomorrowDiff: bcp.tomorrowDiff,
      yesterdayDiff: bcp.yesterdayDiff,
      hasTomorrowChange
    };
  } else if (ptt) {
    payload = {
      ok: true,
      live: true,
      provider: 'PTT',
      source: `ปตท. อัปเดต ${thaiDate} ${thaiTime} น.`,
      updatedAt: now.toISOString(),
      cacheTtlSeconds: ttl,
      prices: ptt,
      tomorrowPrices: { ...ptt },
      tomorrowDiff: { ...ZERO_DIFFS },
      yesterdayDiff: { ...ZERO_DIFFS },
      hasTomorrowChange: false
    };
  }

  const response = new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${ttl}`,
      'Access-Control-Allow-Origin': '*'
    }
  });

  if (payload.live && ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}

// ==========================================
// 2. Web Crypto Signed Session Cookies + Google OAuth
// ==========================================
function isCloudConfigured(env) {
  return Boolean(env && env.DB && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

function getSigningSecret(env) {
  return (env && (env.SESSION_SECRET || env.GOOGLE_CLIENT_SECRET)) || '';
}

function parseCookies(request) {
  const header = request.headers.get('Cookie') || '';
  const map = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) map[k] = decodeURIComponent(v);
  }
  return map;
}

function toBase64Url(bytes) {
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64) {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmacSign(message, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return toBase64Url(new Uint8Array(sig));
}

async function createSessionToken(userObj, env) {
  const data = { ...userObj, exp: Date.now() + SESSION_MAX_AGE * 1000 };
  const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(data)));
  const sig = await hmacSign(payloadB64, getSigningSecret(env));
  return `${payloadB64}.${sig}`;
}

async function verifySession(request, env) {
  const secret = getSigningSecret(env);
  if (!secret) return null;
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (!token || !token.includes('.')) return null;

  const [payloadB64, sig] = token.split('.');
  const expectedSig = await hmacSign(payloadB64, secret);
  if (sig !== expectedSig) return null;

  try {
    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64)));
    if (!decoded || !decoded.sub || Date.now() > decoded.exp) return null;
    return decoded;
  } catch {
    return null;
  }
}

function jsonRes(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders }
  });
}

function cookieFlags(request) {
  const isHttps = new URL(request.url).protocol === 'https:';
  return `HttpOnly; Path=/; SameSite=Lax${isHttps ? '; Secure' : ''}`;
}

async function handleAuthGoogle(request, env) {
  if (!isCloudConfigured(env)) {
    return new Response('Google Cloud Sync is not configured yet. Please bind D1 (DB) and set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET.', { status: 503 });
  }
  const url = new URL(request.url);
  const redirectUri = `${url.origin}/auth/callback`;
  const stateBytes = new Uint8Array(16);
  crypto.getRandomValues(stateBytes);
  const state = toBase64Url(stateBytes);

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('prompt', 'select_account');

  return new Response(null, {
    status: 302,
    headers: {
      'Location': authUrl.toString(),
      'Set-Cookie': `${STATE_COOKIE}=${state}; Max-Age=600; ${cookieFlags(request)}`
    }
  });
}

async function handleAuthCallback(request, env) {
  if (!isCloudConfigured(env)) {
    return Response.redirect(new URL('/?sync_error=not_configured', request.url).toString(), 302);
  }
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const cookies = parseCookies(request);

  if (!code || !state || state !== cookies[STATE_COOKIE]) {
    return Response.redirect(new URL('/?sync_error=invalid_state', request.url).toString(), 302);
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${url.origin}/auth/callback`,
        grant_type: 'authorization_code'
      })
    });
    if (!tokenRes.ok) throw new Error('token_exchange_failed');
    const tokenData = await tokenRes.json();

    const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { 'Authorization': `Bearer ${tokenData.access_token}` }
    });
    if (!userRes.ok) throw new Error('userinfo_failed');
    const profile = await userRes.json();

    // Ensure user record exists in D1
    await env.DB.prepare(
      `INSERT INTO user_sync (google_sub, email, name, picture, payload, updated_at)
       VALUES (?, ?, ?, ?, '{}', ?)
       ON CONFLICT(google_sub) DO UPDATE SET email = excluded.email, name = excluded.name, picture = excluded.picture`
    ).bind(profile.sub, profile.email || '', profile.name || '', profile.picture || '', Date.now()).run();

    const sessionToken = await createSessionToken({
      sub: profile.sub,
      email: profile.email || '',
      name: profile.name || '',
      picture: profile.picture || ''
    }, env);

    const headers = new Headers();
    headers.set('Location', `${url.origin}/?synced=1`);
    headers.append('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(sessionToken)}; Max-Age=${SESSION_MAX_AGE}; ${cookieFlags(request)}`);
    headers.append('Set-Cookie', `${STATE_COOKIE}=; Max-Age=0; ${cookieFlags(request)}`);
    return new Response(null, { status: 302, headers });
  } catch {
    return Response.redirect(new URL('/?sync_error=oauth_failed', request.url).toString(), 302);
  }
}

// TRUST-003: bind each request to the account selected by the client.
function checkExpectedOwner(request, session) {
  if (!session) return 401;
  const expected = request.headers.get('X-Vroomi-Owner');
  if (!expected) return 428;
  return expected === session.sub ? 0 : 409;
}

function ownerError(status) {
  if (status === 428) return jsonRes({
    ok: false, error: 'owner_required', updateRequired: true,
    minimumClient: 'trust003-v2', message: 'กรุณาอัปเดต Vroomi ก่อนซิงก์ ข้อมูลที่จดในเครื่องยังอยู่'
  }, 428, { 'X-Vroomi-Update-Required': 'trust003-v2' });
  return jsonRes({ ok: false, error: status === 401 ? 'unauthorized' : 'account_changed' }, status);
}

async function handleSyncGet(request, env) {
  if (!isCloudConfigured(env)) return jsonRes({ ok: false, error: 'not_configured' }, 503);
  const session = await verifySession(request, env);
  const ownerStatus = checkExpectedOwner(request, session);
  if (ownerStatus) return ownerError(ownerStatus);

  const row = await env.DB.prepare(
    'SELECT payload, updated_at FROM user_sync WHERE google_sub = ?'
  ).bind(session.sub).first();

  let parsed = {};
  if (row && row.payload) {
    try { parsed = JSON.parse(row.payload); } catch { return jsonRes({ ok: false, error: 'invalid_stored_payload' }, 500); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return jsonRes({ ok: false, error: 'invalid_stored_payload' }, 500);
  }
  return jsonRes({ ok: true, owner: session.sub, payload: parsed, updatedAt: row ? row.updated_at : 0 });
}

async function handleSyncPost(request, env) {
  if (!isCloudConfigured(env)) return jsonRes({ ok: false, error: 'not_configured' }, 503);
  const session = await verifySession(request, env);
  const ownerStatus = checkExpectedOwner(request, session);
  if (ownerStatus) return ownerError(ownerStatus);

  const rawText = await request.text();
  if (rawText.length > 1000000) return jsonRes({ ok: false, error: 'payload_too_large' }, 413);

  let body;
  try { body = JSON.parse(rawText); } catch { return jsonRes({ ok: false, error: 'invalid_json' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonRes({ ok: false, error: 'invalid_payload' }, 400);

  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO user_sync (google_sub, email, name, picture, payload, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(google_sub) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`
  ).bind(session.sub, session.email, session.name, session.picture, JSON.stringify(body), now).run();

  return jsonRes({ ok: true, owner: session.sub, updatedAt: now });
}

// ==========================================
// 3. Feedback / Bug Report API (D1 + Optional Telegram Alert)
// ==========================================
let feedbackTableReady = false;

const FEEDBACK_CATEGORIES = {
  bug: '🐛 แจ้งบั๊ก / ปัญหา',
  feature: '💡 เสนอฟีเจอร์',
  other: '💬 ติชมทั่วไป'
};

async function ensureFeedbackTable(db) {
  if (feedbackTableReady) return;
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      message TEXT NOT NULL,
      contact TEXT NOT NULL DEFAULT '',
      meta TEXT NOT NULL DEFAULT '{}',
      user_email TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    )`
  ).run();
  feedbackTableReady = true;
}

async function notifyTelegramFeedback(env, record) {
  if (!env || !env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  const catLabel = FEEDBACK_CATEGORIES[record.category] || record.category;
  const timeStr = new Date(record.createdAt).toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    dateStyle: 'medium',
    timeStyle: 'short'
  });

  const metaBits = [];
  if (record.metaObj.version) metaBits.push(record.metaObj.version);
  if (record.metaObj.vehicleType) metaBits.push(record.metaObj.vehicleType === 'moto' ? 'มอเตอร์ไซค์' : 'รถยนต์');
  if (record.metaObj.darkMode !== undefined) metaBits.push(record.metaObj.darkMode ? 'Dark' : 'Light');
  if (record.metaObj.screen) metaBits.push(record.metaObj.screen);

  const lines = [
    `📣 Vroomi Feedback #${record.id || '-'}`,
    `ประเภท: ${catLabel}`,
    `เวลา: ${timeStr}`,
    '',
    record.message
  ];
  if (record.contact) lines.push('', `ช่องทางติดต่อ: ${record.contact}`);
  if (record.userEmail) lines.push(`บัญชี Google: ${record.userEmail}`);
  if (metaBits.length > 0) lines.push(`ข้อมูลเครื่อง: ${metaBits.join(' • ')}`);
  if (record.metaObj.ua) lines.push(`UA: ${String(record.metaObj.ua).slice(0, 140)}`);

  const tgUrl = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`;
  await fetchWithTimeout(tgUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: env.TELEGRAM_CHAT_ID,
      text: lines.join('\n')
    })
  });
}

async function handleFeedbackPost(request, env, ctx) {
  if (request.method !== 'POST') {
    return jsonRes({ ok: false, error: 'method_not_allowed' }, 405);
  }

  const rawText = await request.text();
  if (rawText.length > 10000) {
    return jsonRes({ ok: false, error: 'payload_too_large' }, 413);
  }

  let body;
  try {
    body = JSON.parse(rawText);
  } catch {
    return jsonRes({ ok: false, error: 'invalid_json' }, 400);
  }

  if (!body || typeof body !== 'object') {
    return jsonRes({ ok: false, error: 'invalid_payload' }, 400);
  }

  // Honeypot field for simple bot filtering
  if (typeof body.website === 'string' && body.website.trim().length > 0) {
    return jsonRes({ ok: true, id: 0 });
  }

  const category = typeof body.category === 'string' && FEEDBACK_CATEGORIES[body.category]
    ? body.category
    : 'other';
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const contact = typeof body.contact === 'string' ? body.contact.trim().slice(0, 120) : '';

  if (message.length < 3) {
    return jsonRes({ ok: false, error: 'message_too_short' }, 400);
  }
  if (message.length > 1500) {
    return jsonRes({ ok: false, error: 'message_too_long' }, 400);
  }

  const rawMeta = body.meta && typeof body.meta === 'object' ? body.meta : {};
  const metaObj = {
    version: typeof rawMeta.version === 'string' ? rawMeta.version.slice(0, 32) : '',
    vehicleType: rawMeta.vehicleType === 'moto' ? 'moto' : (rawMeta.vehicleType === 'car' ? 'car' : ''),
    darkMode: Boolean(rawMeta.darkMode),
    screen: typeof rawMeta.screen === 'string' ? rawMeta.screen.slice(0, 32) : '',
    inApp: Boolean(rawMeta.inApp),
    ua: (request.headers.get('User-Agent') || '').slice(0, 220)
  };
  const metaJson = JSON.stringify(metaObj);

  let userEmail = '';
  try {
    const session = await verifySession(request, env);
    if (session && session.email) userEmail = String(session.email).slice(0, 160);
  } catch { /* ignore session errors for guest feedback */ }

  const createdAt = Date.now();
  const hasDB = Boolean(env && env.DB);
  const hasTg = Boolean(env && env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID);

  if (!hasDB && !hasTg) {
    return jsonRes({ ok: false, error: 'feedback_not_configured' }, 503);
  }

  let insertedId = 0;
  if (hasDB) {
    try {
      await ensureFeedbackTable(env.DB);
      const res = await env.DB.prepare(
        `INSERT INTO feedback (category, message, contact, meta, user_email, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).bind(category, message, contact, metaJson, userEmail, createdAt).run();
      insertedId = (res && res.meta && res.meta.last_row_id) ? res.meta.last_row_id : 0;
    } catch {
      feedbackTableReady = false;
      if (!hasTg) return jsonRes({ ok: false, error: 'db_error' }, 500);
    }
  }

  if (hasTg) {
    const tgTask = notifyTelegramFeedback(env, {
      id: insertedId,
      category,
      message,
      contact,
      userEmail,
      metaObj,
      createdAt
    }).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(tgTask);
    } else {
      await tgTask;
    }
  }

  return jsonRes({ ok: true, id: insertedId });
}

// ==========================================
// 4. Main Worker Router
// ==========================================
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === '/api/oil-prices') {
      return handleOilPrices(request, ctx);
    }

    if (url.pathname === '/api/feedback') {
      return handleFeedbackPost(request, env, ctx);
    }

    if (url.pathname === '/auth/google') {
      return handleAuthGoogle(request, env);
    }

    if (url.pathname === '/auth/callback') {
      return handleAuthCallback(request, env);
    }

    if (url.pathname === '/auth/logout' && request.method === 'POST') {
      const session = await verifySession(request, env);
      const ownerStatus = checkExpectedOwner(request, session);
      if (ownerStatus) return ownerError(ownerStatus);
      return jsonRes({ ok: true }, 200, {
        'Set-Cookie': `${SESSION_COOKIE}=; Max-Age=0; ${cookieFlags(request)}`
      });
    }

    if (url.pathname === '/api/me') {
      const configured = isCloudConfigured(env);
      const session = configured ? await verifySession(request, env) : null;
      return jsonRes({
        configured,
        loggedIn: Boolean(session),
        user: session ? { sub: session.sub, name: session.name, email: session.email, picture: session.picture } : null
      });
    }

    if (url.pathname === '/api/sync') {
      if (request.method === 'GET') return handleSyncGet(request, env);
      if (request.method === 'POST') return handleSyncPost(request, env);
      return jsonRes({ ok: false, error: 'method_not_allowed' }, 405);
    }

    return env.ASSETS.fetch(request);
  }
};
