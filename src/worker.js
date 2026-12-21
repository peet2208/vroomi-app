import { isObject, mergeSyncPayload, readSyncInput } from './sync-merge.js';
import {
  AI_SCAN_DEFAULT_RATE_LIMIT,
  AI_SCAN_MAX_BODY_BYTES,
  AI_SCAN_MAX_IMAGES,
  acquireUserConcurrency,
  checkAiRateLimits,
  isAiScanEnabled,
  isPlusEntitled,
  processAiScanRequest,
  releaseUserConcurrency
} from './ai-scan.js';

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
const SESSION_COOKIE = '__Host-vroomi_session';
const STATE_COOKIE = '__Host-vroomi_oauth_state';
const OLD_SESSION_COOKIE = 'vroomi_session';
const OLD_STATE_COOKIE = 'vroomi_oauth_state';
const AUTH_DEFAULT_ORIGINS = ['https://vroomi.app', 'https://vroomi-app.peet2208.workers.dev'];
const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days
const GOOGLE_CALLBACK_PATH = '/auth/callback';
const PUBLIC_GUIDE_URL = 'https://vroomi.app/guide';

const FALLBACK_PRICES = {
  g95: 38.19,
  e85: 31.29,
  benzine95: 45.84,
  g95_premium: 46.84,
  diesel_b20: 39.34,
  diesel_premium: 45.84,
  e20: 29.60,
  g91: 37.82,
  diesel: 39.34,
  ngv: 21.00
};

const ZERO_DIFFS = Object.fromEntries(Object.keys(FALLBACK_PRICES).map((key) => [key, 0]));
const OIL_CACHE_VERSION = 'v251';
const SYNC_MAX_BODY_BYTES = 1_850_000;
const SYNC_MAX_ROW_BYTES = 1_900_000;
const SYNC_WRITE_ATTEMPTS = 6;
const utf8 = new TextEncoder();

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

export function mapProductToKey(product, provider) {
  const name = String(product || '').normalize('NFKC').toLowerCase();
  const compact = name.replace(/[\s_–—-]+/g, '');
  const premium = /พรีเมียม|พรีเมี่ยม|ซูเปอร์|ซุปเปอร์|premium|superpower|ไฮพรีเมียม/.test(compact);
  if (/ngv|เอ็นจีวี/.test(compact)) return 'ngv';
  if (/ดีเซล|diesel/.test(compact)) {
    if (/b20/.test(compact)) return 'diesel_b20';
    if (premium || /x99/.test(compact)) return 'diesel_premium';
    // Other explicit blends are never substituted for B7.
    return /b(?!7)\d+/.test(compact) ? null : 'diesel';
  }
  if (/e85(?!\d)/.test(compact)) return premium ? null : 'e85';
  if (/e20(?!\d)/.test(compact)) return premium ? null : 'e20';
  if (/(?:แก๊สโซฮอล์?|แกสโซฮอล์?|gasohol|gsh|g95)/.test(compact)) {
    if (/95(?!\d)/.test(compact)) return premium ? 'g95_premium' : 'g95';
    if (/91(?!\d)/.test(compact)) return premium ? null : 'g91';
    return null;
  }
  if (!premium && (/(?:เบนซิน|gasoline|benzine|benzin)95(?!\d)/.test(compact)
    || (provider === 'PTT' && compact === 'เบนซิน'))) return 'benzine95';
  return null;
}

function readOilPrice(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const price = Number(text);
  return price >= 5 && price <= 150 ? round2(price) : null;
}

function parsePttOilXml(rawSoapXml) {
  const resultMatch = rawSoapXml.match(/<CurrentOilPriceResult>([\s\S]*?)<\/CurrentOilPriceResult>/i);
  if (!resultMatch) return null;
  const innerXml = decodeXmlEntities(resultMatch[1]);
  const fuelBlocks = innerXml.match(/<FUEL>[\s\S]*?<\/FUEL>/gi);
  if (!fuelBlocks || fuelBlocks.length === 0) return null;

  const prices = {};
  for (const block of fuelBlocks) {
    const prodMatch = block.match(/<PRODUCT>([\s\S]*?)<\/PRODUCT>/i);
    const priceMatch = block.match(/<PRICE>([\s\S]*?)<\/PRICE>/i);
    if (!prodMatch || !priceMatch) continue;
    const key = mapProductToKey(prodMatch[1].trim(), 'PTT');
    const price = readOilPrice(priceMatch[1]);
    if (key && price !== null) prices[key] = price;
  }
  return Object.keys(prices).length > 0 ? prices : null;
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

  const prices = {};
  const tomorrowPrices = {};
  const tomorrowDiff = {};
  const yesterdayDiff = {};
  let forecastAvailable = false;

  for (const item of items) {
    if (!item) continue;
    const key = mapProductToKey(item.OilName);
    const todayPrice = readOilPrice(item.PriceToday);
    if (!key || todayPrice === null) continue;
    prices[key] = todayPrice;
    const tomorrowPrice = readOilPrice(item.PriceTomorrow);
    const yesterdayPrice = readOilPrice(item.PriceYesterday);
    if (tomorrowPrice !== null) forecastAvailable = true;
    tomorrowPrices[key] = tomorrowPrice ?? todayPrice;
    tomorrowDiff[key] = tomorrowPrice === null ? 0 : round2(tomorrowPrice - todayPrice);
    yesterdayDiff[key] = yesterdayPrice === null ? 0 : round2(todayPrice - yesterdayPrice);
  }
  if (Object.keys(prices).length === 0) return null;
  return {
    prices,
    tomorrowPrices,
    tomorrowDiff,
    yesterdayDiff,
    forecastAvailable,
    announcedDate: first && first.OilPriceDate ? String(first.OilPriceDate) : '',
    announcedTime: first && first.OilPriceTime ? String(first.OilPriceTime) : ''
  };
}

async function handleOilPrices(request, ctx) {
  const cache = caches.default;
  const keyUrl = new URL('/api/oil-prices', request.url);
  keyUrl.searchParams.set('schema', OIL_CACHE_VERSION);
  const cacheKey = new Request(keyUrl);
  const cached = await cache.match(cacheKey).catch(() => null);
  if (cached) return cached;

  const ttl = getSmartOilCacheTTL();
  const now = new Date();
  const thaiDate = now.toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: '2-digit'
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

  const prices = { ...FALLBACK_PRICES, ...ptt, ...bcp?.prices };
  const tomorrowPrices = { ...prices, ...bcp?.tomorrowPrices };
  const tomorrowDiff = { ...ZERO_DIFFS, ...bcp?.tomorrowDiff };
  const yesterdayDiff = { ...ZERO_DIFFS, ...bcp?.yesterdayDiff };
  const providers = [ptt && 'PTT', bcp && 'Bangchak'].filter(Boolean);
  const live = providers.length > 0;
  const provider = live ? providers.join('+') : 'fallback';
  const priceMeta = Object.fromEntries(Object.keys(prices).map((key) => {
    const source = bcp?.prices[key] !== undefined ? 'Bangchak' : (ptt?.[key] !== undefined ? 'PTT' : 'fallback');
    return [key, { provider: source, live: source !== 'fallback' }];
  }));
  const payload = {
    ok: true, live, provider, schema: OIL_CACHE_VERSION,
    source: live ? `อัปเดต ${thaiDate} ${thaiTime} น. • แสดงราคาอ้างอิงเมื่อไม่มีราคาเผยแพร่` : 'ราคาอ้างอิง • เชื่อมต่อแหล่งราคาไม่ได้',
    updatedAt: now.toISOString(),
    cacheTtlSeconds: live ? ttl : 60,
    prices, priceMeta, tomorrowPrices, tomorrowDiff, yesterdayDiff,
    forecastAvailable: bcp?.forecastAvailable === true,
    hasTomorrowChange: Object.values(tomorrowDiff).some((diff) => Math.abs(diff) >= 0.01)
  };

  const response = new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${payload.cacheTtlSeconds}`,
      'Access-Control-Allow-Origin': '*'
    }
  });

  if (payload.live && ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
  }
  return response;
}

// ==========================================
// 2. Revocable D1 Sessions + Google OAuth with PKCE
// ==========================================
// TRUST-004: opaque, revocable server-side session. Cookie contains no profile or sub.
function getSigningSecret(env) {
  const secret = env && env.SESSION_SECRET;
  return typeof secret === 'string' && secret.length >= 32 &&
    secret !== env.GOOGLE_CLIENT_SECRET ? secret : '';
}
function isCloudConfigured(env) {
  return Boolean(env && env.DB && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && getSigningSecret(env));
}
function isAllowedAuthOrigin(request, env) {
  const url = new URL(request.url);
  if (url.protocol !== 'https:') return false;
  const extra = typeof env.AUTH_ALLOWED_ORIGINS === 'string' ? env.AUTH_ALLOWED_ORIGINS.split(',').map(x=>x.trim()) : [];
  return [...AUTH_DEFAULT_ORIGINS, ...extra].includes(url.origin);
}
function requestOriginOK(request, write = false) {
  const origin = request.headers.get('Origin');
  const site = request.headers.get('Sec-Fetch-Site');
  if (site && !['same-origin','none'].includes(site)) return false;
  const expected = new URL(request.url).origin;
  return write ? origin === expected : !origin || origin === expected;
}
function parseCookies(request) {
  const map = Object.create(null), seen = new Set();
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx < 1) continue;
    const key = part.slice(0,idx).trim();
    if (seen.has(key)) { delete map[key]; continue; }
    seen.add(key);
    try { map[key] = decodeURIComponent(part.slice(idx+1).trim()); } catch { /* malformed cookie is not trusted */ }
  }
  return map;
}
function toBase64Url(bytes) {
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function randomSecret() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}
async function hmacSign(message, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return toBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(message))));
}
async function sessionDigest(token, env) {
  const secret = getSigningSecret(env);
  if (!secret || typeof token !== 'string' || !/^v2\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return hmacSign('vroomi/session/v2:' + token, secret);
}
// TRUST-002: stable pseudonymous guard survives account deletion and secret rotation.
async function deletionSubjectDigest(sub) {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('vroomi/deletion/v1:'+sub))));
}
async function accountDeletionGeneration(sub,env) {
  const digest=await deletionSubjectDigest(sub);
  const row=await env.DB.prepare('SELECT generation, deleted_at FROM account_deletion_guard WHERE subject_digest = ?').bind(digest).first();
  return row ? row.generation : null;
}
async function createSessionToken(sub, request, env, issuedAt=Date.now()) {
  const token = 'v2.' + randomSecret();
  const sessionKey = await sessionDigest(token,env);
  if (!sessionKey) throw Error('session_not_configured');
  const origin = new URL(request.url).origin, now = Date.now();
  const oldKey = await sessionDigest(parseCookies(request)[SESSION_COOKIE],env);
  const statements = [];
  if (oldKey) statements.push(env.DB.prepare('DELETE FROM auth_sessions WHERE session_key = ? AND origin = ?').bind(oldKey,origin));
  const subjectDigest=await deletionSubjectDigest(sub);
  statements.push(env.DB.prepare('INSERT INTO auth_sessions (session_key, google_sub, origin, created_at, expires_at) SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM account_deletion_guard WHERE subject_digest = ? AND deleted_at >= ?)').bind(sessionKey,sub,origin,now,now+SESSION_MAX_AGE*1000,subjectDigest,issuedAt));
  const results = await env.DB.batch(statements);
  if (!results.every(r=>r.success) || results.at(-1)?.meta?.changes !== 1) throw Error('session_create_failed');
  return token;
}
async function verifySession(request, env) {
  if (!isCloudConfigured(env) || !isAllowedAuthOrigin(request,env)) return null;
  const token = parseCookies(request)[SESSION_COOKIE];
  const sessionKey = await sessionDigest(token,env);
  if (!sessionKey) return null;
  const origin = new URL(request.url).origin;
  const row = await env.DB.prepare(
    'SELECT s.google_sub AS sub, u.email, u.name, u.picture FROM auth_sessions s JOIN user_sync u ON u.google_sub = s.google_sub WHERE s.session_key = ? AND s.origin = ? AND s.expires_at > ?'
  ).bind(sessionKey,origin,Date.now()).first();
  return row ? {...row,sessionKey,origin} : null;
}
async function revokeSession(session, env) {
  const r = await env.DB.prepare('DELETE FROM auth_sessions WHERE session_key = ? AND origin = ?').bind(session.sessionKey,session.origin).run();
  if (!r.success) throw Error('session_revoke_failed');
}
function jsonRes(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',...extraHeaders}
  });
}
function cookieFlags() { return 'HttpOnly; Path=/; SameSite=Lax; Secure'; }
function clearCookie(name) { return name+'=; Max-Age=0; '+cookieFlags(); }
function authRedirect(request, path, cookies = []) {
  const headers = new Headers({'Location':new URL(path,request.url).toString(),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
  for (const cookie of cookies) headers.append('Set-Cookie',cookie);
  return new Response(null,{status:302,headers});
}
async function pkceChallenge(verifier) {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
}
async function handleAuthGoogle(request, env) {
  if (!isCloudConfigured(env)) return jsonRes({ok:false,error:'not_configured'},503);
  const url = new URL(request.url);
  const state = randomSecret(), verifier = randomSecret();
  const issuedAt=Date.now(), stateData=state+'.'+verifier+'.'+issuedAt;
  const stateSignature=await hmacSign('vroomi/oauth-state/v2:'+url.origin+':'+stateData,getSigningSecret(env));
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id',env.GOOGLE_CLIENT_ID);
  authUrl.searchParams.set('redirect_uri',new URL(GOOGLE_CALLBACK_PATH, url).href);
  authUrl.searchParams.set('response_type','code');
  authUrl.searchParams.set('scope','openid email profile');
  authUrl.searchParams.set('state',state);
  authUrl.searchParams.set('code_challenge',await pkceChallenge(verifier));
  authUrl.searchParams.set('code_challenge_method','S256');
  authUrl.searchParams.set('prompt','select_account');
  return authRedirect(request,authUrl.toString(),[STATE_COOKIE+'='+stateData+'.'+stateSignature+'; Max-Age=600; '+cookieFlags(),clearCookie(OLD_STATE_COOKIE)]);
}
async function handleAuthCallback(request, env) {
  const fail = code => authRedirect(request,'/?sync_error='+code,[clearCookie(STATE_COOKIE),clearCookie(OLD_STATE_COOKIE)]);
  if (!isCloudConfigured(env)) return fail('not_configured');
  const url = new URL(request.url);
  const code = url.searchParams.get('code'), state = url.searchParams.get('state');
  const stored = parseCookies(request)[STATE_COOKIE] || '';
  const [expected,verifier,issuedRaw,signature,...rest] = stored.split('.');
  const issuedAt=Number(issuedRaw), now=Date.now();
  if (!code || !state || state !== expected || rest.length ||
    !/^[A-Za-z0-9_-]{43}$/.test(expected || '') || !/^[A-Za-z0-9_-]{43}$/.test(verifier || '') ||
    !Number.isSafeInteger(issuedAt)||issuedAt>now||now-issuedAt>600000 ||
    signature!==await hmacSign('vroomi/oauth-state/v2:'+url.origin+':'+expected+'.'+verifier+'.'+issuedRaw,getSigningSecret(env))) return fail('invalid_state');
  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token',{
      method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({code,client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,
        redirect_uri:new URL(GOOGLE_CALLBACK_PATH, url).href,grant_type:'authorization_code',code_verifier:verifier})
    });
    if (!tokenRes.ok) throw Error('token_exchange_failed');
    const tokenData = await tokenRes.json();
    if (typeof tokenData.access_token !== 'string' || !tokenData.access_token) throw Error('invalid_token');
    const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo',{headers:{Authorization:'Bearer '+tokenData.access_token}});
    if (!userRes.ok) throw Error('userinfo_failed');
    const profile = await userRes.json();
    if (typeof profile.sub !== 'string' || !profile.sub) throw Error('invalid_subject');
    // Preserve existing account payload; only refresh identity columns.
    const upsert = await env.DB.prepare(
      "INSERT INTO user_sync (google_sub, email, name, picture, payload, updated_at) SELECT ?, ?, ?, ?, '{}', ? WHERE NOT EXISTS (SELECT 1 FROM account_deletion_guard WHERE subject_digest = ? AND deleted_at >= ?) ON CONFLICT(google_sub) DO UPDATE SET email = excluded.email, name = excluded.name, picture = excluded.picture"
    ).bind(profile.sub,profile.email||'',profile.name||'',profile.picture||'',Date.now(),await deletionSubjectDigest(profile.sub),issuedAt).run();
    if (!upsert.success || upsert.meta?.changes !== 1) throw Error('profile_write_failed');
    const sessionToken = await createSessionToken(profile.sub,request,env,issuedAt);
    return authRedirect(request,'/?synced=1',[SESSION_COOKIE+'='+sessionToken+'; Max-Age='+SESSION_MAX_AGE+'; '+cookieFlags(),clearCookie(STATE_COOKIE),clearCookie(OLD_SESSION_COOKIE),clearCookie(OLD_STATE_COOKIE)]);
  } catch { return fail('oauth_failed'); }
}

// TRUST-003: bind each request to the account selected by the client.
function checkExpectedOwner(request, session) {
  const expected = request.headers.get('X-Vroomi-Owner');
  // Even a pre-TRUST-004 expired legacy client needs the upgrade signal.
  if (!expected) return 428;
  if (!session) return 401;
  return expected === session.sub ? 0 : 409;
}

function ownerError(status) {
  if (status === 428) return jsonRes({
    ok: false, error: 'owner_required', updateRequired: true,
    minimumClient: 'trust003-v2', message: 'กรุณาอัปเดต Vroomi ก่อนซิงก์ ข้อมูลที่จดในเครื่องยังอยู่'
  }, 428, { 'X-Vroomi-Update-Required': 'trust003-v2' });
  return jsonRes({ ok: false, error: status === 401 ? 'unauthorized' : 'account_changed' }, status);
}

async function checkAccountGeneration(request,session,env) {
  const generation=await accountDeletionGeneration(session.sub,env);
  return generation===null ? !request.headers.get('X-Vroomi-Generation') : request.headers.get('X-Vroomi-Generation')===generation;
}
// BEGIN TRUST006 CONSENT
const MARKETING_VERSION='marketing-email-v1';
const MARKETING_WORDING="ฉันยินยอมให้ Vroomi ใช้อีเมลบัญชี Google ของฉันเพื่อส่งข่าวสาร เคล็ดลับ สิทธิประโยชน์ และข้อเสนอผลิตภัณฑ์หรือบริการเสริมสำหรับคนขับ (เช่น บริการดูแลรถและประกันภัย) จาก Vroomi ทางอีเมล ฉันถอนความยินยอมได้ทุกเมื่อ การไม่ยินยอมไม่มีผลต่อการใช้ Vroomi ฟรี";
function marketingState(row) {
  return {granted:Boolean(row && row.granted===1 && row.wording_version===MARKETING_VERSION),
    lastEventId:row&&row.id||0,updatedAt:row&&row.created_at||null,version:MARKETING_VERSION,wording:MARKETING_WORDING};
}
async function handlePrivacy(request,env) {
  const session=await verifySession(request,env);
  const ownerStatus=checkExpectedOwner(request,session);
  if(ownerStatus)return ownerError(ownerStatus);
  if(!await checkAccountGeneration(request,session,env))return ownerError(409);
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))return jsonRes({ok:false,error:'invalid_content_type'},415);
  const raw=await request.text();
  if(raw.length>2048)return jsonRes({ok:false,error:'payload_too_large'},413);
  let body;try{body=JSON.parse(raw)}catch{return jsonRes({ok:false,error:'invalid_json'},400)}
  if(!body||typeof body!=='object'||Array.isArray(body))return jsonRes({ok:false,error:'invalid_payload'},400);
  const live=[session.sessionKey,session.sub,session.origin,Date.now()];
  if(body.action==='set'){
    if(typeof body.granted!=='boolean'||!Number.isSafeInteger(body.expectedEventId)||body.expectedEventId<0||
      (body.granted&&body.version!==MARKETING_VERSION))return jsonRes({ok:false,error:'invalid_consent'},400);
    // Compare-and-append: delayed stale grants cannot overwrite a withdrawal.
    const result=await env.DB.prepare(
      "INSERT INTO marketing_consent_events (google_sub,granted,wording_version,wording,source,created_at) SELECT ?,?,?,?,'privacy_center',? WHERE EXISTS (SELECT 1 FROM auth_sessions WHERE session_key=? AND google_sub=? AND origin=? AND expires_at>?) AND COALESCE((SELECT MAX(id) FROM marketing_consent_events WHERE google_sub=?),0)=?"
    ).bind(session.sub,body.granted?1:0,MARKETING_VERSION,MARKETING_WORDING,live[3],...live,session.sub,body.expectedEventId).run();
    if(!result.success)return jsonRes({ok:false,error:'consent_write_failed'},503);
    if(result.meta?.changes!==1)return jsonRes({ok:false,error:'consent_changed'},409);
    if(!Number.isSafeInteger(result.meta.last_row_id)||result.meta.last_row_id<=0)return jsonRes({ok:false,error:'consent_write_unconfirmed'},503);
    return jsonRes({ok:true,owner:session.sub,consent:marketingState({id:result.meta.last_row_id,granted:body.granted?1:0,wording_version:MARKETING_VERSION,created_at:live[3]})});
  }
  if(body.action==='read'||body.action==='history'){
    const before=body.action==='history'?body.before:Number.MAX_SAFE_INTEGER;
    if(!Number.isSafeInteger(before)||before<=0)return jsonRes({ok:false,error:'invalid_cursor'},400);
    const result=await env.DB.prepare(
      "SELECT e.id,e.granted,e.wording_version,e.wording,e.source,e.created_at FROM auth_sessions s LEFT JOIN marketing_consent_events e ON e.google_sub=s.google_sub AND e.id<? WHERE s.session_key=? AND s.google_sub=? AND s.origin=? AND s.expires_at>? ORDER BY e.id DESC LIMIT 26"
    ).bind(before,...live).all();
    if(!result.success)return jsonRes({ok:false,error:'consent_read_failed'},503);
    if(!result.results?.length)return ownerError(401);
    const rows=result.results.filter(row=>row.id!==null&&row.id!==undefined);
    const events=rows.slice(0,25);
    return jsonRes({ok:true,owner:session.sub,consent:body.action==='read'?marketingState(events[0]):undefined,events,nextBefore:rows.length>25?events.at(-1).id:null});
  }
  return jsonRes({ok:false,error:'invalid_action'},400);
}
// END TRUST006 CONSENT

async function handleAccountDelete(request,env) {
  const session=await verifySession(request,env);
  const ownerStatus=checkExpectedOwner(request,session);
  if(ownerStatus)return ownerError(ownerStatus);
  if(!await checkAccountGeneration(request,session,env))return ownerError(409);
  const raw=await request.text();
  if(raw.length>1024)return jsonRes({ok:false,error:'payload_too_large'},413);
  let body;try{body=JSON.parse(raw)}catch{return jsonRes({ok:false,error:'invalid_json'},400)}
  if(!body||typeof body!=='object'||Array.isArray(body)||body.confirm!=='DELETE_VROOMI_ACCOUNT')return jsonRes({ok:false,error:'confirmation_required'},400);
  const digest=await deletionSubjectDigest(session.sub), generation=randomSecret(), now=Date.now();
  const live=[session.sessionKey,session.sub,session.origin,now];
  // Both writes run atomically. Foreign key CASCADE revokes all devices/origins.
  const result=await env.DB.batch([
    env.DB.prepare('INSERT INTO account_deletion_guard (subject_digest, generation, deleted_at) SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM auth_sessions WHERE session_key = ? AND google_sub = ? AND origin = ? AND expires_at > ?) ON CONFLICT(subject_digest) DO UPDATE SET generation=excluded.generation, deleted_at=excluded.deleted_at').bind(digest,generation,now,...live),
    env.DB.prepare('DELETE FROM user_sync WHERE google_sub = ? AND EXISTS (SELECT 1 FROM auth_sessions WHERE session_key = ? AND google_sub = ? AND origin = ? AND expires_at > ?)').bind(session.sub,...live)
  ]);
  if(!result.every(r=>r.success))return jsonRes({ok:false,error:'delete_failed'},503);
  if(result.some(r=>r.meta?.changes!==1))return ownerError(401);
  // Do not clear cookies here: a concurrently completed login of another account
  // must not be logged out by a late response. All deleted-account credentials are invalid in D1.
  return jsonRes({ok:true,deleted:true,owner:session.sub});
}
async function readStoredSync(env, session) {
  const row = await env.DB.prepare(
    'SELECT u.payload, u.updated_at FROM user_sync u JOIN auth_sessions s ON s.google_sub = u.google_sub WHERE u.google_sub = ? AND s.session_key = ? AND s.origin = ? AND s.expires_at > ?'
  ).bind(session.sub, session.sessionKey, session.origin, Date.now()).first();
  if (!row) return null;
  const payload = JSON.parse(row.payload);
  if (!isObject(payload)) throw new Error('invalid_stored_payload');
  return { payload, updatedAt: Number(row.updated_at) };
}

async function handleSyncGet(request, env) {
  const session = await verifySession(request, env);
  const ownerStatus = checkExpectedOwner(request, session);
  if (ownerStatus) return ownerError(ownerStatus);
  if (!await checkAccountGeneration(request, session, env)) return ownerError(409);
  try {
    const stored = await readStoredSync(env, session);
    if (!stored) return ownerError(401);
    return jsonRes({ ok: true, owner: session.sub, accountId: session.sub, ...stored });
  } catch {
    return jsonRes({ ok: false, error: 'sync_storage_unavailable' }, 503);
  }
}

async function readSyncBody(request) {
  const declaredLength = Number(request.headers.get('Content-Length'));
  if (declaredLength > SYNC_MAX_BODY_BYTES) throw new Error('payload_too_large');
  if (!request.body) throw new Error('invalid_payload');
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > SYNC_MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error('payload_too_large');
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

async function handleSyncPost(request, env) {
  const session = await verifySession(request, env);
  const ownerStatus = checkExpectedOwner(request, session);
  if (ownerStatus) return ownerError(ownerStatus);
  if (!await checkAccountGeneration(request, session, env)) return ownerError(409);

  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return jsonRes({ ok: false, error: 'unsupported_media_type' }, 415);
  }
  let input;
  const now = Date.now();
  try {
    input = readSyncInput(await readSyncBody(request), now);
  } catch (error) {
    const tooLarge = error.message === 'payload_too_large';
    return jsonRes({ ok: false, error: tooLarge ? 'payload_too_large' : 'invalid_payload' }, tooLarge ? 413 : 400);
  }
  if (input.modern && input.accountId !== session.sub) return jsonRes({ ok: false, error: 'account_changed' }, 409);

  try {
    for (let attempt = 0; attempt < SYNC_WRITE_ATTEMPTS; attempt++) {
      const stored = await readStoredSync(env, session);
      if (!stored) return ownerError(401);
      if (input.modern && stored.updatedAt !== input.baseUpdatedAt) {
        return jsonRes({ ok: false, error: 'stale_revision', owner: session.sub, ...stored }, 409);
      }
      const merged = mergeSyncPayload(stored.payload, input, now);
      if (!merged.changed) {
        const reply = input.modern ? { ...stored, conflicts: merged.conflicts } : { updatedAt: stored.updatedAt };
        return jsonRes({ ok: true, owner: session.sub, ...reply });
      }
      const output = JSON.stringify(merged.payload);
      if (utf8.encode(output).byteLength > SYNC_MAX_ROW_BYTES) {
        return jsonRes({ ok: false, error: 'sync_storage_limit' }, 413);
      }
      const updatedAt = Math.max(Date.now(), stored.updatedAt + 1);
      // Compare the revision and recheck the session in the same statement.
      // OAuth creates the account row. Sync must never recreate a deleted row.
      const result = await env.DB.prepare(
        'UPDATE user_sync SET payload = ?, updated_at = ? WHERE google_sub = ? AND updated_at = ? AND EXISTS (SELECT 1 FROM auth_sessions WHERE session_key = ? AND google_sub = ? AND origin = ? AND expires_at > ?)'
      ).bind(output, updatedAt, session.sub, stored.updatedAt, session.sessionKey, session.sub, session.origin, Date.now()).run();
      if (!result.success) return jsonRes({ ok: false, error: 'sync_storage_unavailable' }, 503);
      if (result.meta?.changes === 1) {
        return jsonRes(input.modern
          ? { ok: true, owner: session.sub, updatedAt, payload: merged.payload, conflicts: merged.conflicts }
          : { ok: true, owner: session.sub, updatedAt });
      }
    }
    return jsonRes({ ok: false, error: 'sync_busy' }, 409);
  } catch (error) {
    if (error.message === 'trip_conflict') return jsonRes({ ok: false, error: 'trip_conflict' }, 409);
    return jsonRes({ ok: false, error: 'sync_storage_unavailable' }, 503);
  }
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
      created_at INTEGER NOT NULL,
      owner_sub TEXT REFERENCES user_sync(google_sub) ON DELETE CASCADE
    )`
  ).run();
  feedbackTableReady = true;
}

// TRUST-001: notification accepts only server-generated case metadata, never a feedback record.
async function notifyTelegramFeedback(env, id, category, createdAt) {
  if (!env || !env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(createdAt) ||
      createdAt <= 0 || createdAt > 8640000000000000) return;
  const catLabel = Object.hasOwn(FEEDBACK_CATEGORIES, category) ? FEEDBACK_CATEGORIES[category] : FEEDBACK_CATEGORIES.other;
  const timeStr = new Date(createdAt).toLocaleString('th-TH', {
    timeZone:'Asia/Bangkok', dateStyle:'medium', timeStyle:'short'
  });
  const text = '📣 Vroomi Feedback #' + id + '\nประเภท: ' + catLabel + '\nเวลา: ' + timeStr;
  const tgUrl = 'https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/sendMessage';
  await fetchWithTimeout(tgUrl, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({chat_id:env.TELEGRAM_CHAT_ID,text})
  });
}

async function handleFeedbackPost(request, env, ctx) {
  if (request.method !== 'POST') {
    return jsonRes({ ok: false, error: 'method_not_allowed' }, 405);
  }

  // Keep Guest feedback available. Reject explicit cross-origin submissions.
  if (!requestOriginOK(request)) return jsonRes({ok:false,error:'origin_not_allowed'},403);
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

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonRes({ ok: false, error: 'invalid_payload' }, 400);
  }

  // Honeypot field for simple bot filtering
  if (typeof body.website === 'string' && body.website.trim().length > 0) {
    return jsonRes({ ok: true, id: 0 });
  }

  const category = typeof body.category === 'string' && Object.hasOwn(FEEDBACK_CATEGORIES, body.category)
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

  let feedbackSession = null;
  try {
    const session = await verifySession(request, env);
    if (session && request.headers.get('X-Vroomi-Owner') === session.sub) feedbackSession=session;
  } catch { /* ignore session errors for guest feedback */ }

  const createdAt = Date.now();
  // D1 is the source of truth. Never substitute Telegram for a failed durable write.
  if (!env || !env.DB) return jsonRes({ok:false,error:'feedback_not_configured'},503);
  let insertedId;
  try {
    await ensureFeedbackTable(env.DB);
    // Link only a live, verified owner. A concurrently revoked/deleted account
    // cannot acquire an attributable support record after deletion.
    const live=feedbackSession?[feedbackSession.sessionKey,feedbackSession.sub,feedbackSession.origin,createdAt]:['','','',createdAt];
    const result = await env.DB.prepare(
      `INSERT INTO feedback (category, message, contact, meta, user_email, created_at, owner_sub)
       VALUES (?, ?, ?, ?, COALESCE((SELECT substr(u.email,1,160) FROM user_sync u JOIN auth_sessions s ON s.google_sub=u.google_sub WHERE s.session_key=? AND s.google_sub=? AND s.origin=? AND s.expires_at>?),''), ?, (SELECT google_sub FROM auth_sessions WHERE session_key=? AND google_sub=? AND origin=? AND expires_at>?))`
    ).bind(category,message,contact,metaJson,...live,createdAt,...live).run();
    insertedId = result?.meta?.last_row_id;
    if (!result?.success || !Number.isSafeInteger(insertedId) || insertedId <= 0) throw Error('feedback_write_failed');
  } catch {
    feedbackTableReady = false;
    return jsonRes({ok:false,error:'db_error'},503);
  }
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    const task = notifyTelegramFeedback(env,insertedId,category,createdAt).catch(()=>{});
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(task);
    else await task;
  }
  return jsonRes({ok:true,id:insertedId});
}

// TRUST-001 admin reader: explicit Google subject allowlist; never authorize by email.
function feedbackAdminSubjects(env) {
  return new Set(typeof env.ADMIN_GOOGLE_SUBS === 'string' ?
    env.ADMIN_GOOGLE_SUBS.split(',').map(s=>s.trim()).filter(Boolean) : []);
}
const ADMIN_LIVE_SESSION = 'EXISTS (SELECT 1 FROM auth_sessions WHERE session_key = ? AND google_sub = ? AND origin = ? AND expires_at > ?)';
function adminResponse(body,status=200) {
  return jsonRes(body,status,{'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'});
}
function feedbackAdminPage(status=200, reason='') {
  const nonce = randomSecret();
  const denied = status !== 200;
  const hint = status===401 ? 'เข้าสู่ระบบ Google ใน Vroomi ด้วยบัญชีแอดมิน แล้วกลับมาเปิดหน้านี้อีกครั้ง' :
    status===403 ? 'บัญชีนี้ไม่มีสิทธิ์เข้าถึง Feedback' : 'ระบบแอดมินยังไม่พร้อมใช้งาน';
  const shell = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Vroomi — Feedback Inbox</title><style nonce="NONCE">*{box-sizing:border-box}body{font:16px system-ui,sans-serif;background:#faf7f2;color:#2e261f;margin:0;padding:20px}main{max-width:760px;margin:auto}h1{font-size:1.5rem}a{color:#276348}button{font:inherit;padding:12px;border:1px solid #ddd4c6;border-radius:12px;background:white;color:#2e261f;cursor:pointer}button:disabled{opacity:.5}input{font:inherit;width:min(160px,100%);padding:12px;border:1px solid #ddd4c6;border-radius:12px}section{background:white;border:1px solid #ece4d8;border-radius:20px;padding:16px;margin:12px 0}#cases{display:grid;gap:8px}#cases button{text-align:left;overflow-wrap:anywhere}#detail{white-space:pre-wrap;overflow-wrap:anywhere}small{color:#75685c}nav{display:flex;gap:12px;align-items:center;flex-wrap:wrap}#findCase{margin-top:12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}[hidden]{display:none!important}</style></head><body><main><a href="/">← กลับ Vroomi</a><h1>Feedback Inbox</h1><small>เฉพาะผู้ดูแลระบบ · ห้ามส่งต่อข้อมูลส่วนบุคคล</small>BODY</main></body></html>`;
  const content = denied ? '<section><p>'+hint+'</p>'+(status===401?'<a href="/auth/google">เข้าสู่ระบบ Google</a>':'')+'</section>' :
    `<section><nav><button id="refresh">รีเฟรชรายการ</button><button id="more" hidden>รายการก่อนหน้า</button><button id="closeDetail" hidden>ปิดรายละเอียด</button></nav><form id="findCase"><label for="caseId">เลขเคส</label> <input id="caseId" type="number" min="1" step="1" inputmode="numeric" required placeholder="เช่น 105"> <button type="submit">เปิดเคส</button></form><p id="status" role="status">กำลังโหลด…</p><div id="cases"></div></section><section id="detail" hidden></section><script nonce="NONCE">
    (()=>{'use strict';
      const el=id=>document.getElementById(id), list=el('cases'), detail=el('detail'), status=el('status'), more=el('more'), close=el('closeDetail');
      let cursor=null,busy=false,generation=0,controller=null;
      const categories={bug:'แจ้งปัญหา',feature:'เสนอฟีเจอร์',other:'ติชมทั่วไป'};
      const date=t=>new Date(t).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'});
      function clearDetail(){detail.textContent='';detail.hidden=true;close.hidden=true;}
      function clearAll(){generation++;if(controller)controller.abort();controller=null;busy=false;list.replaceChildren();clearDetail();el('caseId').value='';cursor=null;more.hidden=true;el('refresh').disabled=false;}
      function expired(){clearAll();status.textContent='หมดสิทธิ์เข้าถึงหรือระบบไม่พร้อม กรุณาเข้าสู่ระบบและเปิดหน้านี้ใหม่';}
      async function api(body,signal){
        const res=await fetch('/api/admin/feedback',{method:'POST',credentials:'same-origin',cache:'no-store',signal,headers:{'Content-Type':'application/json','X-Vroomi-Admin':'feedback-v1'},body:JSON.stringify(body)});
        if(!res.ok){if([401,403,503].includes(res.status)){expired();throw Error('access');}throw Error('request');}
        return res.json();
      }
      async function load(append=false){
        if(busy)return;busy=true;el('refresh').disabled=true;more.disabled=true;const run=++generation;controller=new AbortController();
        if(!append){list.replaceChildren();clearDetail();cursor=null;}status.textContent='กำลังโหลด…';
        try{const data=await api(cursor?{action:'list',before:cursor}:{action:'list'},controller.signal);if(run!==generation)return;
          for(const r of data.items){const button=document.createElement('button');button.type='button';button.textContent='#'+r.id+' · '+(categories[r.category]||categories.other)+' · '+date(r.created_at);button.addEventListener('click',()=>openCase(r.id));list.append(button);}
          cursor=data.nextBefore;more.hidden=!cursor;status.textContent=list.childElementCount?'พบ '+list.childElementCount+' รายการ':'ยังไม่มี Feedback';
        }catch(e){if(run===generation&&e.message!=='access')status.textContent='โหลดไม่สำเร็จ กรุณาลองใหม่';}
        finally{if(run===generation){busy=false;el('refresh').disabled=false;more.disabled=false;}}
      }
      async function openCase(id){
        if(busy)return;busy=true;const run=++generation;controller=new AbortController();clearDetail();status.textContent='กำลังเปิดเคส #'+id+'…';
        try{const d=(await api({action:'detail',id},controller.signal)).item;if(run!==generation)return;
          // Untrusted free text is never interpreted as HTML or links.
          detail.textContent=['เคส #'+d.id,'ประเภท: '+(categories[d.category]||categories.other),'เวลา: '+date(d.created_at),'','ข้อความ:',d.message,'','ช่องทางติดต่อ: '+(d.contact||'-'),'อีเมลบัญชี: '+(d.user_email||'-'),'','ข้อมูลเทคนิค:',d.meta||'{}'].join('\\n');
          detail.hidden=false;close.hidden=false;status.textContent='เปิดเคส #'+id+' แล้ว';detail.scrollIntoView({block:'start'});
        }catch(e){if(run===generation&&e.message!=='access')status.textContent='เปิดรายละเอียดไม่สำเร็จ';}
        finally{if(run===generation)busy=false;}
      }
      el('refresh').addEventListener('click',()=>load());more.addEventListener('click',()=>load(true));close.addEventListener('click',clearDetail);
      el('findCase').addEventListener('submit',event=>{event.preventDefault();const id=Number(el('caseId').value);if(Number.isSafeInteger(id)&&id>0)openCase(id);else status.textContent='กรุณากรอกเลขเคสที่ถูกต้อง';});
      // Prevent stale sensitive contents on back/forward cache, tab switch or screen lock.
      window.addEventListener('pagehide',clearAll);window.addEventListener('pageshow',e=>{if(e.persisted){clearAll();load();}});
      document.addEventListener('visibilitychange',()=>{if(document.hidden)clearAll();else load();});
      load();
    })();</script>`;
  return new Response(shell.replace('BODY',content).replaceAll('NONCE',nonce),{status,headers:{
    'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store, max-age=0',
    'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'
  }});
}
async function handleFeedbackAdmin(request, env, path) {
  const page = path === '/admin/feedback';
  const fail = (status,error)=>page?feedbackAdminPage(status,error):adminResponse({ok:false,error},status);
  if (!isAllowedAuthOrigin(request,env)) return fail(403,'origin_not_allowed');
  if (request.method !== (page?'GET':'POST')) return fail(405,'method_not_allowed');
  // The HTML shell contains zero case data. All sensitive reads use POST to bypass even old service workers.
  if (!page && (!requestOriginOK(request,true) || request.headers.get('X-Vroomi-Admin')!=='feedback-v1' ||
      !(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))) return fail(403,'origin_not_allowed');
  const allowed = feedbackAdminSubjects(env);
  if (!isCloudConfigured(env) || allowed.size===0) return fail(503,'admin_not_configured');
  try {
    const session = await verifySession(request,env);
    if (!session) return fail(401,'unauthorized');
    if (!allowed.has(session.sub)) return fail(403,'forbidden');
    if (page) return feedbackAdminPage();
    const raw = await request.text();
    if (raw.length>1024) return fail(413,'payload_too_large');
    let body;try{body=JSON.parse(raw);}catch{return fail(400,'invalid_json');}
    if (!body || typeof body!=='object' || Array.isArray(body)) return fail(400,'invalid_payload');
    const live = [session.sessionKey,session.sub,session.origin,Date.now()];
    if (body.action==='list') {
      const before=body.before===undefined?Number.MAX_SAFE_INTEGER:body.before;
      if(!Number.isSafeInteger(before)||before<=0)return fail(400,'invalid_cursor');
      const result=await env.DB.prepare('SELECT id, category, created_at FROM feedback WHERE id < ? AND '+ADMIN_LIVE_SESSION+' ORDER BY id DESC LIMIT 26').bind(before,...live).all();
      if(!result?.success||!Array.isArray(result.results))return fail(503,'db_error');
      const items=result.results.slice(0,25);
      return adminResponse({ok:true,items,nextBefore:result.results.length>25?items[items.length-1].id:null});
    }
    if (body.action==='detail') {
      if(!Number.isSafeInteger(body.id)||body.id<=0)return fail(400,'invalid_case_id');
      const row=await env.DB.prepare('SELECT id, category, message, contact, meta, user_email, created_at FROM feedback WHERE id = ? AND '+ADMIN_LIVE_SESSION).bind(body.id,...live).first();
      if(!row)return fail(404,'not_found');
      return adminResponse({ok:true,item:row});
    }
    return fail(400,'invalid_action');
  } catch {return fail(503,'admin_service_unavailable');}
}

// ==========================================
// BEGIN TRUST005 RETENTION
// No public endpoint, no cron configured. Explicit environment approval required.
// Fixed allowlist only; never deletes or rewrites user_sync, consent events or deletion guards.
const RETENTION_BATCH=100;
const RETENTION_DAY=86400000;
async function runRetention(env,now=Date.now()){
  const mode=env.RETENTION_MODE;
  if(!['dry-run','apply'].includes(mode)||env.RETENTION_APPROVED!=='yes'||env.RETENTION_HOLD!=='off')return {mode:'disabled'};
  if(!Number.isSafeInteger(now)||now<=365*RETENTION_DAY||!env.DB)throw Error('retention_config_invalid');
  const cutoff=now-365*RETENTION_DAY;
  // Feedback is eligible only when explicitly reviewed closed and hold cleared.
  // Unreviewed, open rights requests, disputes and legal holds are retained.
  const sessionSelect='SELECT session_key FROM auth_sessions WHERE expires_at<=? ORDER BY expires_at,session_key LIMIT ?';
  const feedbackSelect='SELECT r.feedback_id FROM feedback_retention_review r JOIN feedback f ON f.id=r.feedback_id WHERE r.hold=0 AND r.closed_at<=? AND r.reviewed_at<=? AND f.created_at<=r.closed_at ORDER BY r.closed_at,r.feedback_id LIMIT ?';
  if(mode==='dry-run'){
    const rows=await env.DB.batch([
      env.DB.prepare('SELECT COUNT(*) AS n FROM ('+sessionSelect+')').bind(now,RETENTION_BATCH),
      env.DB.prepare('SELECT COUNT(*) AS n FROM ('+feedbackSelect+')').bind(cutoff,now,RETENTION_BATCH)
    ]);
    if(!rows.every(r=>r.success))throw Error('retention_read_failed');
    return {mode,expiredSessions:rows[0].results[0].n,closedFeedback:rows[1].results[0].n,limit:RETENTION_BATCH};
  }
  // Atomic batch. Predicate applied at deletion, not to stale IDs from a previous dry run.
  const rows=await env.DB.batch([
    env.DB.prepare('DELETE FROM auth_sessions WHERE session_key IN ('+sessionSelect+') AND expires_at<=?').bind(now,RETENTION_BATCH,now),
    env.DB.prepare('DELETE FROM feedback WHERE id IN ('+feedbackSelect+')').bind(cutoff,now,RETENTION_BATCH)
  ]);
  if(!rows.every(r=>r.success))throw Error('retention_write_failed');
  return {mode,expiredSessions:rows[0].meta.changes,closedFeedback:rows[1].meta.changes,limit:RETENTION_BATCH};
}
// END TRUST005 RETENTION


function countCampaignClick(request, env, ctx, code) {
  const isPrefetch = ['Sec-Purpose', 'Purpose', 'X-Purpose', 'X-Moz'].some((header) => /\b(?:prefetch|prerender)\b/i.test(request.headers.get(header) || ''));
  if (request.method === 'GET' && !isPrefetch && env.DB && ctx?.waitUntil) {
    const now = Date.now();
    const countClick = async () => {
      await env.DB.prepare(
        `INSERT INTO campaign_clicks (code, click_count, last_clicked_at)
         VALUES (?, 1, ?)
         ON CONFLICT(code) DO UPDATE SET
           click_count = campaign_clicks.click_count + 1,
           last_clicked_at = MAX(campaign_clicks.last_clicked_at, excluded.last_clicked_at)`
      ).bind(code, now).run();
    };
    ctx.waitUntil(countClick().catch(() => {
      console.warn('Vroomi campaign click could not be counted.');
    }));
  }
}

function handleCampaignLink(request, env, ctx, pathname) {
  const match = pathname.match(/^\/go\/([a-z0-9][a-z0-9_-]{0,63})\/?$/i);
  if (!match) return new Response('Not found', { status: 404 });
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  countCampaignClick(request, env, ctx, match[1].toLowerCase());
  return new Response(null, {
    status: 302,
    headers: { Location: PUBLIC_GUIDE_URL, 'Cache-Control': 'no-store' }
  });
}

// ==========================================
// 3B. Live Hotspots (IMPACT / QSNCC / BITEC) & Open-Meteo Weather + PM2.5 (฿0)
// ==========================================
const HOTSPOTS_CACHE_TTL = 21600; // 6 hours
const WEATHER_CACHE_TTL = 1800; // 30 minutes
const EXTERNAL_FETCH_TIMEOUT_MS = 5000;
const HOTSPOTS_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36';

const DEFAULT_AIRPORTS = [
  {
    id: 'BKK',
    name: 'สุวรรณภูมิ',
    peaks: ['07:00–10:00', '15:00–18:00', '21:00–00:00'],
    location: 'Suvarnabhumi Airport, Bang Phli, Samut Prakan, Thailand',
    mapsUrl: 'https://www.google.com/maps/dir/?api=1&destination=Suvarnabhumi%20Airport%2C%20Bang%20Phli%2C%20Samut%20Prakan%2C%20Thailand&travelmode=driving&dir_action=navigate',
    liveFlightUrl: 'https://suvarnabhumi.airportthai.co.th/flight'
  },
  {
    id: 'DMK',
    name: 'ดอนเมือง',
    peaks: ['06:00–09:00', '12:00–15:00', '19:00–22:00'],
    location: 'Don Mueang International Airport, Don Mueang, Bangkok, Thailand',
    mapsUrl: 'https://www.google.com/maps/dir/?api=1&destination=Don%20Mueang%20International%20Airport%2C%20Don%20Mueang%2C%20Bangkok%2C%20Thailand&travelmode=driving&dir_action=navigate',
    liveFlightUrl: 'https://donmueang.airportthai.co.th/flight'
  }
];

const WEATHER_CITIES = {
  bkk: { label: 'กรุงเทพฯ', short: 'กทม.', lat: 13.7563, lon: 100.5018 },
  cnx: { label: 'เชียงใหม่', short: 'เชียงใหม่', lat: 18.7883, lon: 98.9853 },
  pty: { label: 'พัทยา/ชลบุรี', short: 'พัทยา', lat: 12.9236, lon: 100.8825 },
  hkt: { label: 'ภูเก็ต', short: 'ภูเก็ต', lat: 7.8804, lon: 98.3923 },
  kkc: { label: 'ขอนแก่น', short: 'ขอนแก่น', lat: 16.4419, lon: 102.8359 },
  hdy: { label: 'หาดใหญ่', short: 'หาดใหญ่', lat: 7.0086, lon: 100.4747 }
};

const THAI_MONTH_MAP = {
  'มกราคม': 1, 'ม.ค.': 1, 'ม.ค': 1,
  'กุมภาพันธ์': 2, 'ก.พ.': 2, 'ก.พ': 2,
  'มีนาคม': 3, 'มี.ค.': 3, 'มี.ค': 3,
  'เมษายน': 4, 'เม.ย.': 4, 'เม.ย': 4,
  'พฤษภาคม': 5, 'พ.ค.': 5, 'พ.ค': 5,
  'มิถุนายน': 6, 'มิ.ย.': 6, 'มิ.ย': 6,
  'กรกฎาคม': 7, 'ก.ค.': 7, 'ก.ค': 7,
  'สิงหาคม': 8, 'ส.ค.': 8, 'ส.ค': 8,
  'กันยายน': 9, 'ก.ย.': 9, 'ก.ย': 9,
  'ตุลาคม': 10, 'ต.ค.': 10, 'ต.ค': 10,
  'พฤศจิกายน': 11, 'พ.ย.': 11, 'พ.ย': 11,
  'ธันวาคม': 12, 'ธ.ค.': 12, 'ธ.ค': 12
};

function bangkokDateISO(offsetDays = 0, nowMs = Date.now()) {
  const ms = nowMs instanceof Date ? nowMs.getTime() : Number(nowMs);
  const d = new Date((Number.isFinite(ms) ? ms : Date.now()) + 7 * 3600000 + offsetDays * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function formatIsoYMD(year, month, day) {
  const y = Number(year), m = Number(month), d = Number(day);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toISOString().slice(0, 10) === iso ? iso : null;
}

function normalizeGregorianYear(y) {
  const n = Number(y);
  if (!Number.isFinite(n)) return NaN;
  return n >= 2400 ? n - 543 : n;
}

function decodeHtmlText(raw) {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\s+/g, ' ')
    .trim();
}

function buildGoogleMapsUrl(destination) {
  return 'https://www.google.com/maps/dir/?' + new URLSearchParams({
    api: '1',
    destination,
    travelmode: 'driving',
    dir_action: 'navigate'
  }).toString();
}

function matchTodayOrTomorrow(startIso, endIso, today, tomorrow) {
  if (!startIso) return null;
  const end = endIso && endIso >= startIso ? endIso : startIso;
  if (startIso <= today && today <= end) return { date: today, dayTag: 'วันนี้' };
  if (startIso <= tomorrow && tomorrow <= end) return { date: tomorrow, dayTag: 'พรุ่งนี้' };
  return null;
}

function parseThaiDateRange(label) {
  const txt = decodeHtmlText(label).replace(/[–—]/g, '-');
  const monthPat = Object.keys(THAI_MONTH_MAP).map((k) => k.replace(/\./g, '\\.')).join('|');
  // Case 1: "28 ธันวาคม 2569 - 02 มกราคม 2570"
  const fullRange = new RegExp(`(\\d{1,2})\\s*(${monthPat})\\s*(\\d{4})\\s*-\\s*(\\d{1,2})\\s*(${monthPat})\\s*(\\d{4})`);
  let m = txt.match(fullRange);
  if (m) {
    return {
      startIso: formatIsoYMD(normalizeGregorianYear(m[3]), THAI_MONTH_MAP[m[2]], m[1]),
      endIso: formatIsoYMD(normalizeGregorianYear(m[6]), THAI_MONTH_MAP[m[5]], m[4])
    };
  }
  // Case 2: "28 พฤศจิกายน - 02 ธันวาคม 2569"
  const crossMonth = new RegExp(`(\\d{1,2})\\s*(${monthPat})\\s*-\\s*(\\d{1,2})\\s*(${monthPat})\\s*(\\d{4})`);
  m = txt.match(crossMonth);
  if (m) {
    const endY = normalizeGregorianYear(m[5]);
    const sm = THAI_MONTH_MAP[m[2]], em = THAI_MONTH_MAP[m[4]];
    const startY = sm > em ? endY - 1 : endY;
    return { startIso: formatIsoYMD(startY, sm, m[1]), endIso: formatIsoYMD(endY, em, m[3]) };
  }
  // Case 3: "02-13 ธันวาคม 2569" or "19 ธันวาคม 2569"
  const sameMonth = new RegExp(`(\\d{1,2})(?:\\s*-\\s*(\\d{1,2}))?\\s*(${monthPat})\\s*(\\d{4})`);
  m = txt.match(sameMonth);
  if (m) {
    const y = normalizeGregorianYear(m[4]);
    const mo = THAI_MONTH_MAP[m[3]];
    const startIso = formatIsoYMD(y, mo, m[1]);
    const endIso = m[2] ? formatIsoYMD(y, mo, m[2]) : startIso;
    return { startIso, endIso };
  }
  return { startIso: null, endIso: null };
}

function isoTimestampToBangkok(ts) {
  if (!ts || typeof ts !== 'string') return { iso: null, hhmm: null };
  const parsed = Date.parse(ts);
  if (!Number.isFinite(parsed)) return { iso: null, hhmm: null };
  const bkk = new Date(parsed + 7 * 3600000).toISOString();
  return { iso: bkk.slice(0, 10), hhmm: bkk.slice(11, 16) };
}

async function fetchExternalWithTimeout(url, ms = EXTERNAL_FETCH_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': HOTSPOTS_USER_AGENT, Accept: 'text/html,application/json;q=0.9,*/*;q=0.8' }
    });
  } finally {
    clearTimeout(timer);
  }
}

function parseImpactEvents(html, today, tomorrow) {
  const venue = 'อิมแพ็ค เมืองทองธานี';
  const mapsUrl = buildGoogleMapsUrl('IMPACT Arena, Popular Road, Ban Mai, Pak Kret, Nonthaburi 11120, Thailand');
  const blocks = html.split(/<div class="eb-category-\d+\s+eb-event-\d+[^"]*">/);
  const events = [];
  for (let i = 1; i < blocks.length; i++) {
    const chunk = blocks[i].slice(0, 3500);
    const titleMatch = chunk.match(/<a[^>]*class="eb-event-title"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
      || chunk.match(/<a[^>]*href="([^"]+)"[^>]*class="eb-event-title"[^>]*>([\s\S]*?)<\/a>/i);
    if (!titleMatch) continue;
    const href = titleMatch[1];
    const title = decodeHtmlText(titleMatch[2]);
    const dateMatch = chunk.match(/<div class="eb-event-date-time"[^>]*>([\s\S]*?)<\/div>/i);
    const locMatch = chunk.match(/<div class="eb-event-location"[^>]*>([\s\S]*?)<\/div>/i);
    const dateLabel = decodeHtmlText(dateMatch ? dateMatch[1] : '');
    const hall = decodeHtmlText(locMatch ? locMatch[1] : '');
    const { startIso, endIso } = parseThaiDateRange(dateLabel);
    const match = matchTodayOrTomorrow(startIso, endIso, today, tomorrow);
    if (!title || !match) continue;
    let sourceUrl = 'https://www.impact.co.th/th/visitors/event-calendar';
    try { sourceUrl = new URL(href, 'https://www.impact.co.th').href; } catch {}
    events.push({
      title,
      venue,
      hall,
      date: match.date,
      dayTag: match.dayTag,
      dateLabel: dateLabel || match.date,
      endTime: null,
      timeNote: match.dayTag === 'วันนี้' ? 'จัดวันนี้ • ตรวจเวลาที่เว็บผู้จัด' : 'จัดพรุ่งนี้ • ตรวจเวลาที่เว็บผู้จัด',
      sourceName: 'IMPACT',
      sourceUrl,
      mapsUrl,
      verified: true
    });
  }
  return events;
}

function parseQsnccEvents(html, today, tomorrow) {
  const venue = 'ศูนย์ฯ สิริกิติ์ (QSNCC)';
  const mapsUrl = buildGoogleMapsUrl('Queen Sirikit National Convention Center, 60 Ratchadaphisek Road, Bangkok 10110, Thailand');
  const m = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!m) throw Error('qsncc_next_data_missing');
  const nextData = JSON.parse(m[1]);
  const results = nextData?.props?.pageProps?.calendarEvents?.results;
  if (!Array.isArray(results)) throw Error('qsncc_results_missing');
  const events = [];
  for (const item of results) {
    const d = item?.data;
    const title = decodeHtmlText(d?.title || '');
    if (!title) continue;
    const start = isoTimestampToBangkok(d?.startDate2);
    const end = isoTimestampToBangkok(d?.endDate2);
    const match = matchTodayOrTomorrow(start.iso, end.iso, today, tomorrow);
    if (!match) continue;
    const hasReliableTime = d?.timeInfoVisibility === true && Boolean(end.hhmm) && end.hhmm !== '00:00';
    const endTime = hasReliableTime ? end.hhmm : null;
    const timeNote = endTime
      ? `ปิดประมาณ ${endTime} น. (ตามเว็บผู้จัด)`
      : (match.dayTag === 'วันนี้' ? 'จัดวันนี้ • ตรวจเวลาที่เว็บผู้จัด' : 'จัดพรุ่งนี้ • ตรวจเวลาที่เว็บผู้จัด');
    const dateLabel = start.iso === end.iso || !end.iso ? start.iso : `${start.iso} – ${end.iso}`;
    const sourceUrl = item?.uid
      ? `https://www.qsncc.com/th/whats-on/event-calendar/${encodeURIComponent(item.uid)}/`
      : 'https://www.qsncc.com/th/whats-on/event-calendar/';
    events.push({
      title,
      venue,
      hall: decodeHtmlText(d?.location || ''),
      date: match.date,
      dayTag: match.dayTag,
      dateLabel,
      endTime,
      timeNote,
      sourceName: 'QSNCC',
      sourceUrl,
      mapsUrl,
      verified: true
    });
  }
  return events;
}

function parseBitecEvents(data, today, tomorrow) {
  const venue = 'ไบเทค บางนา (BITEC)';
  const mapsUrl = buildGoogleMapsUrl('BITEC, 88 Debaratna Road, Bang Na Tai, Bangkok 10260, Thailand');
  const list = data?.events;
  if (!Array.isArray(list)) throw Error('bitec_events_missing');
  const events = [];
  for (const item of list) {
    const title = decodeHtmlText(item?.title || '');
    const fg = item?.eventFieldGroup || {};
    const startStr = String(fg.eventStartdate || '').trim();
    const endStr = String(fg.eventEnddate || '').trim();
    const startIso = /^\d{4}-\d{2}-\d{2}/.test(startStr) ? startStr.slice(0, 10) : null;
    const endIso = /^\d{4}-\d{2}-\d{2}/.test(endStr) ? endStr.slice(0, 10) : startIso;
    const match = matchTodayOrTomorrow(startIso, endIso, today, tomorrow);
    if (!title || !match) continue;
    const endTimeMatch = endStr.match(/\b([01]\d|2[0-3]):([0-5]\d)/);
    const endHHmm = endTimeMatch ? `${endTimeMatch[1]}:${endTimeMatch[2]}` : null;
    const endTime = endHHmm && endHHmm !== '00:00' ? endHHmm : null;
    const timeNote = endTime
      ? `ปิดประมาณ ${endTime} น. (ตามเว็บผู้จัด)`
      : (match.dayTag === 'วันนี้' ? 'จัดวันนี้ • ตรวจเวลาที่เว็บผู้จัด' : 'จัดพรุ่งนี้ • ตรวจเวลาที่เว็บผู้จัด');
    const dateLabel = startIso === endIso || !endIso ? startIso : `${startIso} – ${endIso}`;
    const sourceUrl = item?.slug
      ? `https://www.bitec.co.th/th/event/${encodeURIComponent(item.slug)}`
      : 'https://www.bitec.co.th/th/whats-on';
    events.push({
      title,
      venue,
      hall: decodeHtmlText(fg.eventHall || ''),
      date: match.date,
      dayTag: match.dayTag,
      dateLabel,
      endTime,
      timeNote,
      sourceName: 'BITEC',
      sourceUrl,
      mapsUrl,
      verified: true
    });
  }
  return events;
}

async function loadFallbackAirports(request, env) {
  try {
    if (env?.ASSETS && typeof env.ASSETS.fetch === 'function') {
      const assetRes = await env.ASSETS.fetch(new Request(new URL('/data/hotspots.json', request.url).toString()));
      if (assetRes.ok) {
        const base = await assetRes.json();
        if (Array.isArray(base?.airports) && base.airports.length) {
          return base.airports.map((a) => {
            const def = DEFAULT_AIRPORTS.find((d) => d.id === a.id);
            return { ...def, ...a, liveFlightUrl: a.liveFlightUrl || def?.liveFlightUrl || null };
          });
        }
      }
    }
  } catch {}
  return DEFAULT_AIRPORTS;
}

async function handleHotspotsApi(request, env, ctx) {
  if (request.method !== 'GET') return jsonRes({ ok: false, error: 'method_not_allowed' }, 405);
  const today = bangkokDateISO(0);
  const tomorrow = bangkokDateISO(1);
  const url = new URL(request.url);
  const bypass = url.searchParams.get('refresh') === '1';
  const cache = typeof caches !== 'undefined' && caches?.default ? caches.default : null;
  const cacheKey = new Request(`https://vroomi-hotspots-cache.internal/v1?day=${today}`);

  if (cache && !bypass) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  const airportsPromise = loadFallbackAirports(request, env);
  const [impactRes, qsnccRes, bitecRes] = await Promise.allSettled([
    (async () => {
      const r = await fetchExternalWithTimeout('https://www.impact.co.th/th/visitors/event-calendar');
      if (!r.ok) throw Error(`http_${r.status}`);
      return parseImpactEvents(await r.text(), today, tomorrow);
    })(),
    (async () => {
      const r = await fetchExternalWithTimeout('https://www.qsncc.com/th/whats-on/event-calendar/');
      if (!r.ok) throw Error(`http_${r.status}`);
      return parseQsnccEvents(await r.text(), today, tomorrow);
    })(),
    (async () => {
      const r = await fetchExternalWithTimeout('https://www.bitec.co.th/api/content/events?mode=filtered&language=th&page=1&perPage=24');
      if (!r.ok) throw Error(`http_${r.status}`);
      return parseBitecEvents(await r.json(), today, tomorrow);
    })()
  ]);

  const sourcesStatus = {
    IMPACT: impactRes.status === 'fulfilled'
      ? { ok: true, count: impactRes.value.length }
      : { ok: false, count: 0, error: String(impactRes.reason?.message || 'fetch_failed').slice(0, 48) },
    QSNCC: qsnccRes.status === 'fulfilled'
      ? { ok: true, count: qsnccRes.value.length }
      : { ok: false, count: 0, error: String(qsnccRes.reason?.message || 'fetch_failed').slice(0, 48) },
    BITEC: bitecRes.status === 'fulfilled'
      ? { ok: true, count: bitecRes.value.length }
      : { ok: false, count: 0, error: String(bitecRes.reason?.message || 'fetch_failed').slice(0, 48) }
  };

  const events = [
    ...(impactRes.status === 'fulfilled' ? impactRes.value : []),
    ...(qsnccRes.status === 'fulfilled' ? qsnccRes.value : []),
    ...(bitecRes.status === 'fulfilled' ? bitecRes.value : [])
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.endTime || '99:99').localeCompare(b.endTime || '99:99') || a.venue.localeCompare(b.venue, 'th'));

  const anySourceOk = Object.values(sourcesStatus).some((s) => s.ok);
  const ttl = anySourceOk ? HOTSPOTS_CACHE_TTL : 300;
  const airports = await airportsPromise;
  const payload = {
    ok: true,
    today,
    tomorrow,
    airports,
    events,
    sourcesStatus,
    updatedAt: new Date().toISOString()
  };

  const response = new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${ttl}`,
      'Referrer-Policy': 'no-referrer'
    }
  });
  if (cache && anySourceOk && ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
  }
  return response;
}

function mapWmoWeather(code) {
  const c = Number(code);
  if (c === 0) return { icon: '☀️', label: 'ฟ้าโปร่ง' };
  if (c === 1 || c === 2) return { icon: '⛅', label: 'มีเมฆบางส่วน' };
  if (c === 3) return { icon: '☁️', label: 'มีเมฆมาก' };
  if (c === 45 || c === 48) return { icon: '🌫️', label: 'มีหมอก' };
  if (c >= 51 && c <= 57) return { icon: '🌦️', label: 'ฝนปรอย' };
  if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return { icon: '🌧️', label: 'ฝนตก' };
  if (c >= 95 && c <= 99) return { icon: '⛈️', label: 'ฝนฟ้าคะนอง' };
  return { icon: '🌤️', label: 'อากาศปกติ' };
}

function classifyPm25Thai(pm25) {
  if (typeof pm25 !== 'number' || !Number.isFinite(pm25) || pm25 < 0) return null;
  if (pm25 <= 15) return 'ดีมาก';
  if (pm25 <= 25) return 'ดี';
  if (pm25 <= 37.5) return 'ปานกลาง';
  if (pm25 <= 75) return 'เริ่มมีผลกระทบ';
  return 'มีผลต่อสุขภาพ';
}

async function handleWeatherApi(request, ctx) {
  if (request.method !== 'GET') return jsonRes({ ok: false, error: 'method_not_allowed' }, 405);
  const url = new URL(request.url);
  const rawCity = String(url.searchParams.get('city') || 'bkk').toLowerCase().trim();
  const city = Object.prototype.hasOwnProperty.call(WEATHER_CITIES, rawCity) ? rawCity : 'bkk';
  const info = WEATHER_CITIES[city];
  const bypass = url.searchParams.get('refresh') === '1';
  const cache = typeof caches !== 'undefined' && caches?.default ? caches.default : null;
  const cacheKey = new Request(`https://vroomi-weather-cache.internal/v1?city=${city}`);

  if (cache && !bypass) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  const wxUrl = `https://api.open-meteo.com/v1/forecast?latitude=${info.lat}&longitude=${info.lon}&current=temperature_2m,weather_code&hourly=precipitation_probability,precipitation&forecast_days=2&timezone=Asia%2FBangkok`;
  const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${info.lat}&longitude=${info.lon}&current=pm2_5&timezone=Asia%2FBangkok`;

  const [wxRes, aqRes] = await Promise.allSettled([
    (async () => {
      const r = await fetchExternalWithTimeout(wxUrl);
      if (!r.ok) throw Error(`wx_http_${r.status}`);
      return r.json();
    })(),
    (async () => {
      const r = await fetchExternalWithTimeout(aqUrl);
      if (!r.ok) throw Error(`aq_http_${r.status}`);
      return r.json();
    })()
  ]);

  if (wxRes.status !== 'fulfilled' || !wxRes.value?.current) {
    return jsonRes({ ok: false, error: 'weather_unavailable', city, cityLabel: info.label, source: 'Open-Meteo' }, 503);
  }

  const wx = wxRes.value;
  const tempC = typeof wx.current.temperature_2m === 'number' && Number.isFinite(wx.current.temperature_2m)
    ? Math.round(wx.current.temperature_2m * 10) / 10 : null;
  const wmo = mapWmoWeather(wx.current.weather_code);
  const curHourKey = typeof wx.current.time === 'string' && wx.current.time.length >= 13
    ? wx.current.time.slice(0, 13) + ':00'
    : new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 13) + ':00';

  const times = Array.isArray(wx.hourly?.time) ? wx.hourly.time : [];
  const probs = Array.isArray(wx.hourly?.precipitation_probability) ? wx.hourly.precipitation_probability : [];
  let curIdx = times.indexOf(curHourKey);
  if (curIdx < 0) {
    curIdx = times.findIndex((t) => t >= curHourKey);
  }
  const rainProbNow = curIdx >= 0 && typeof probs[curIdx] === 'number' ? Math.round(probs[curIdx]) : 0;
  let peakRainProb6h = rainProbNow;
  let peakRainHour = curIdx >= 0 && times[curIdx] ? times[curIdx].slice(11, 16) : null;
  if (curIdx >= 0) {
    for (let i = curIdx + 1; i <= Math.min(curIdx + 6, times.length - 1); i++) {
      const p = typeof probs[i] === 'number' ? Math.round(probs[i]) : 0;
      if (p > peakRainProb6h || (i === curIdx + 1 && peakRainHour === times[curIdx]?.slice(11, 16) && p >= peakRainProb6h)) {
        peakRainProb6h = p;
        peakRainHour = times[i] ? times[i].slice(11, 16) : peakRainHour;
      }
    }
  }

  const rawPm = aqRes.status === 'fulfilled' ? aqRes.value?.current?.pm2_5 : null;
  const pm25 = typeof rawPm === 'number' && Number.isFinite(rawPm) ? Math.round(rawPm * 10) / 10 : null;
  const pm25LevelTh = classifyPm25Thai(pm25);

  const payload = {
    ok: true,
    city,
    cityLabel: info.label,
    tempC,
    weatherIcon: wmo.icon,
    weatherTh: wmo.label,
    rainProbNow,
    peakRainProb6h,
    peakRainHour,
    pm25,
    pm25LevelTh,
    source: 'Open-Meteo',
    updatedAt: new Date().toISOString()
  };

  const response = new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${WEATHER_CACHE_TTL}`,
      'Referrer-Policy': 'no-referrer'
    }
  });
  if (cache && ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
  }
  return response;
}

// ==========================================
// 3C. Vroomi Plus Phase 1 — Zero-Fixed-Cost AI Scan Endpoint
// ==========================================
function aiJsonRes(body, status = 200) {
  return jsonRes(body, status, {
    'Cache-Control': 'private, no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow'
  });
}

const PLUS_TRIAL_DURATION_MS = 168 * 3600000;
const PLUS_DEFAULT_LINE_OA_URL = 'https://lin.ee/759yQP1';

function trialEnabled(env) {
  return String(env?.PLUS_TRIAL_OPTIN_ENABLED || '') === '1';
}

function bangkokDateKey(nowMs = Date.now()) {
  return bangkokDateISO(0, nowMs);
}

function parseEntitlementTime(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const text = String(raw).trim();
  if (!text) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(text)
    ? text.replace(' ', 'T') + 'Z'
    : text;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
}

function parseNonNegIntConfig(value, fallback) {
  const n = value === undefined || value === null || value === '' ? fallback : Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw Error('Invalid limits');
  return n;
}

function trialUiConfig(env) {
  const lineCandidates = [env?.PLUS_LINE_OA_URL, env?.TRIAL_TEST_LINE_URL];
  const line = lineCandidates.find(v => typeof v === 'string' && /^https:\/\/lin\.ee\/[a-zA-Z0-9_-]+$/.test(v.trim()))?.trim()
    || PLUS_DEFAULT_LINE_OA_URL;
  const qrCandidates = [env?.PLUS_PROMPTPAY_QR_PATH, env?.TRIAL_TEST_LINE_QR];
  const qr = qrCandidates.find(v => typeof v === 'string' && /^\/(?:assets\/)?[a-zA-Z0-9._-]+\.(?:webp|png|jpg)$/.test(v.trim()))?.trim()
    || '';
  return { line, qr };
}

function evaluatePlusEntitlement(row, session, env, nowMs) {
  const paidMap = env?.PLUS_PAID_UNTIL_JSON ? JSON.parse(env.PLUS_PAID_UNTIL_JSON) : {};
  const paidFixtureUntil = paidMap && typeof paidMap === 'object' ? paidMap[session.sub] : null;
  const isPaidFixture = Number.isSafeInteger(paidFixtureUntil) && paidFixtureUntil > nowMs;

  const plusExpiresMs = parseEntitlementTime(row?.plus_expires_at);
  const trialStartedMs = parseEntitlementTime(row?.trial_started_at);
  const trialExpiresMs = parseEntitlementTime(row?.trial_expires_at);
  const isPaidD1 = row?.plan_status === 'plus' && plusExpiresMs !== null && plusExpiresMs > nowMs;
  const isPaid = isPaidD1 || isPaidFixture;
  const isPreview = isPlusEntitled(session, env);
  const isTrialActive = trialStartedMs !== null && trialExpiresMs !== null && trialExpiresMs > nowMs;
  const isExpired = (trialStartedMs !== null && (trialExpiresMs === null || trialExpiresMs <= nowMs))
    || (row?.plan_status === 'plus' && plusExpiresMs !== null && plusExpiresMs <= nowMs);

  let tier = 'free';
  let end = null;
  if (isPaid) {
    tier = 'paid';
    end = isPaidD1 ? plusExpiresMs : paidFixtureUntil;
  } else if (isPreview) {
    tier = 'preview';
  } else if (isTrialActive) {
    tier = 'active';
    end = trialExpiresMs;
  } else if (isExpired) {
    tier = 'expired';
    end = trialExpiresMs ?? plusExpiresMs ?? null;
  }

  const limit = parseNonNegIntConfig(env?.PLUS_TRIAL_IMAGES, 5);
  const today = bangkokDateKey(nowMs);
  const usedToday = row?.ai_daily_date === today ? Math.max(0, Number(row.ai_daily_count) || 0) : 0;
  const total = Math.max(0, Number(row?.ai_total_count) || 0);
  const remaining = Math.max(0, limit - usedToday);
  const plan_status = isPaid ? 'plus' : (isTrialActive ? 'trial' : (row?.plan_status || 'free'));

  return { tier, plan_status, ai_total_count: total, now: nowMs, end, total, remaining, limit };
}

// D1-backed 168-hour opt-in trial & Supporter Plus entitlement reader/starter.
// Never trusts client-supplied timestamps, tiers, owners, or image counts.
async function readPlusEntitlement(env, session, { start = false } = {}) {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const today = bangkokDateKey(nowMs);
  const live = [session.sessionKey, session.sub, session.origin, nowMs];

  if (start && !isPlusEntitled(session, env)) {
    const paidMap = env?.PLUS_PAID_UNTIL_JSON ? JSON.parse(env.PLUS_PAID_UNTIL_JSON) : {};
    const paidFixtureUntil = paidMap && typeof paidMap === 'object' ? paidMap[session.sub] : null;
    const isPaidFixture = Number.isSafeInteger(paidFixtureUntil) && paidFixtureUntil > nowMs;
    if (!isPaidFixture) {
      const expiresIso = new Date(nowMs + PLUS_TRIAL_DURATION_MS).toISOString();
      const startRes = await env.DB.prepare(
        `INSERT INTO plus_entitlements (
           google_sub, plan_status, trial_started_at, trial_expires_at,
           ai_daily_count, ai_daily_date, ai_total_count, updated_at
         )
         SELECT ?, 'trial', ?, ?, 0, ?, 0, ?
         WHERE EXISTS (
           SELECT 1 FROM auth_sessions
           WHERE session_key = ? AND google_sub = ? AND origin = ? AND expires_at > ?
         )
         ON CONFLICT(google_sub) DO UPDATE SET
           plan_status = 'trial',
           trial_started_at = excluded.trial_started_at,
           trial_expires_at = excluded.trial_expires_at,
           updated_at = excluded.updated_at
         WHERE plus_entitlements.trial_started_at IS NULL
           AND NOT (
             plus_entitlements.plan_status = 'plus'
             AND plus_entitlements.plus_expires_at IS NOT NULL
             AND julianday(plus_entitlements.plus_expires_at) > julianday(excluded.updated_at)
           )`
      ).bind(session.sub, nowIso, expiresIso, today, nowIso, ...live).run();
      if (!startRes.success) throw Error('trial_write_failed');
    }
  }

  const row = await env.DB.prepare(
    `SELECT s.google_sub AS live_sub,
            e.plan_status, e.trial_started_at, e.trial_expires_at, e.plus_expires_at,
            e.ai_daily_count, e.ai_daily_date, e.ai_total_count
     FROM auth_sessions s
     LEFT JOIN plus_entitlements e ON e.google_sub = s.google_sub
     WHERE s.session_key = ? AND s.google_sub = ? AND s.origin = ? AND s.expires_at > ?`
  ).bind(...live).first();
  if (!row) return { unauthorized: true };
  return evaluatePlusEntitlement(row, session, env, nowMs);
}

// Atomic D1 daily image quota charge in UTC+7 (Asia/Bangkok) with global safety cap.
async function chargePlusAiQuota(env, session, status, count) {
  if (!Number.isSafeInteger(count) || count < 1) throw Error('Invalid batch');
  const limit = parseNonNegIntConfig(env?.PLUS_TRIAL_IMAGES, 5);
  const globalCap = parseNonNegIntConfig(env?.PLUS_GLOBAL_IMAGES, 100);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const today = bangkokDateKey(nowMs);
  const live = [session.sessionKey, session.sub, session.origin, nowMs];
  const isPrivileged = status.tier === 'paid' || status.tier === 'preview';

  if (!isPrivileged && status.tier !== 'active') {
    return { ok: false, status: 403, error: 'trial_expired', message: 'ครบเวลาทดลองแล้ว' };
  }

  if (isPrivileged) {
    const ensureRes = await env.DB.prepare(
      `INSERT OR IGNORE INTO plus_entitlements (
         google_sub, plan_status, ai_daily_count, ai_daily_date, ai_total_count, updated_at
       ) VALUES (?, 'free', 0, ?, 0, ?)`
    ).bind(session.sub, today, nowIso).run();
    if (!ensureRes.success) throw Error('quota_ensure_failed');

    const updateRes = await env.DB.prepare(
      `UPDATE plus_entitlements
       SET
         ai_daily_count = CASE WHEN ai_daily_date = ? THEN ai_daily_count + ? ELSE ? END,
         ai_daily_date = ?,
         ai_total_count = ai_total_count + ?,
         updated_at = ?
       WHERE google_sub = ?
         AND EXISTS (
           SELECT 1 FROM auth_sessions
           WHERE session_key = ? AND google_sub = ? AND origin = ? AND expires_at > ?
         )
         AND COALESCE((SELECT SUM(ai_daily_count) FROM plus_entitlements WHERE ai_daily_date = ?), 0) + ? <= ?`
    ).bind(today, count, count, today, count, nowIso, session.sub, ...live, today, count, globalCap).run();
    if (!updateRes.success) throw Error('quota_write_failed');
    if (updateRes.meta?.changes === 1) return null;
  } else {
    const updateRes = await env.DB.prepare(
      `UPDATE plus_entitlements
       SET
         ai_daily_count = CASE WHEN ai_daily_date = ? THEN ai_daily_count + ? ELSE ? END,
         ai_daily_date = ?,
         ai_total_count = ai_total_count + ?,
         updated_at = ?
       WHERE google_sub = ?
         AND EXISTS (
           SELECT 1 FROM auth_sessions
           WHERE session_key = ? AND google_sub = ? AND origin = ? AND expires_at > ?
         )
         AND trial_expires_at IS NOT NULL
         AND julianday(trial_expires_at) > julianday(?)
         AND (CASE WHEN ai_daily_date = ? THEN ai_daily_count ELSE 0 END) + ? <= ?
         AND COALESCE((SELECT SUM(ai_daily_count) FROM plus_entitlements WHERE ai_daily_date = ?), 0) + ? <= ?`
    ).bind(today, count, count, today, count, nowIso, session.sub, ...live, nowIso, today, count, limit, today, count, globalCap).run();
    if (!updateRes.success) throw Error('quota_write_failed');
    if (updateRes.meta?.changes === 1) return null;
  }

  // Atomic check failed — inspect live session, expiry, and caps to return an exact status.
  const latest = await readPlusEntitlement(env, session);
  if (latest.unauthorized) {
    return { ok: false, status: 401, error: 'unauthorized', message: 'กรุณาเข้าสู่ระบบใหม่อีกครั้ง' };
  }
  if (!isPrivileged && latest.tier !== 'active') {
    return { ok: false, status: 403, error: 'trial_expired', message: 'ครบเวลาทดลองแล้ว' };
  }
  const globalRow = await env.DB.prepare(
    'SELECT COALESCE(SUM(ai_daily_count), 0) AS total_today FROM plus_entitlements WHERE ai_daily_date = ?'
  ).bind(today).first();
  const globalUsed = Math.max(0, Number(globalRow?.total_today) || 0);
  if (globalUsed + count > globalCap) {
    return {
      ok: false, status: 429, error: 'global_limit',
      message: 'จำนวนภาพเกินโควตารวมวันนี้ ลองลดจำนวนภาพหรือจดเองได้เลย'
    };
  }
  return {
    ok: false, status: 429, error: 'trial_limit',
    message: 'จำนวนภาพเกินโควตาวันนี้ ลองลดจำนวนภาพหรือจดเองได้เลย'
  };
}

async function handleAiScan(request, env, path) {
  const trial = trialEnabled(env);
  const trialRoute = path === '/api/plus-trial';
  const isStatus = path === '/api/ai-scan/status' || (trialRoute && request.method === 'GET');
  if (!isAllowedAuthOrigin(request, env)) return aiJsonRes({ ok: false, error: 'origin_not_allowed' }, 403);
  if (request.method !== (isStatus ? 'GET' : 'POST')) return aiJsonRes({ ok: false, error: 'method_not_allowed' }, 405);
  if (!requestOriginOK(request, !isStatus)) return aiJsonRes({ ok: false, error: 'origin_not_allowed' }, 403);

  if (!isStatus) {
    if (request.headers.get('X-Vroomi-AI') !== 'scan-v1' ||
        !(request.headers.get('Content-Type') || '').toLowerCase().startsWith('application/json')) {
      return aiJsonRes({ ok: false, error: 'invalid_request_headers' }, 403);
    }
  }

  if (!isCloudConfigured(env)) return aiJsonRes({ ok: false, error: 'not_configured', mode: 'DISABLED' }, 503);

  let session;
  try {
    session = await verifySession(request, env);
  } catch {
    return aiJsonRes({ ok: false, error: 'session_service_unavailable' }, 503);
  }

  const ownerStatus = checkExpectedOwner(request, session);
  if (ownerStatus) return ownerError(ownerStatus);
  try {
    if (!await checkAccountGeneration(request, session, env)) return ownerError(409);
  } catch {
    return aiJsonRes({ ok: false, error: 'session_service_unavailable' }, 503);
  }

  let entitled = isPlusEntitled(session, env);
  let trialStatus = null;
  if (trial) {
    try {
      trialStatus = await readPlusEntitlement(env, session, { start: trialRoute && !isStatus });
      if (trialStatus.unauthorized) return ownerError(401);
      if (trialRoute) return aiJsonRes({ ok: true, ...trialStatus, owner: session.sub });
      entitled = ['active', 'paid', 'preview'].includes(trialStatus.tier);
      if (env.STAGING_GEMINI_API_KEY) {
        env = { ...env, GEMINI_API_KEY: env.STAGING_GEMINI_API_KEY };
      }
    } catch {
      return aiJsonRes({ ok: false, error: 'trial_unavailable' }, 503);
    }
  }
  const enabledState = isAiScanEnabled(env);

  if (isStatus) {
    return aiJsonRes({
      ok: true,
      enabled: enabledState.ok,
      mode: enabledState.mode,
      reason: enabledState.ok ? null : enabledState.error,
      entitled,
      ...(trialStatus ? {
        tier: trialStatus.tier,
        remaining: trialStatus.remaining,
        limit: trialStatus.limit,
        total: trialStatus.total
      } : {}),
      model: enabledState.ok ? enabledState.model : null,
      maxImages: AI_SCAN_MAX_IMAGES,
      rateLimitPerMin: Math.max(1, Math.min(30, Number(env?.AI_SCAN_RATE_LIMIT_PER_MIN) || AI_SCAN_DEFAULT_RATE_LIMIT)),
      provider: 'Google Gemini API'
    }, 200);
  }

  if (!entitled) {
    return aiJsonRes({ ok: false, error: 'plus_entitlement_required', message: 'ฟีเจอร์นี้เปิดเฉพาะสิทธิ์ Vroomi Plus Preview เท่านั้น' }, 403);
  }

  if (!enabledState.ok) {
    return aiJsonRes({
      ok: false,
      error: enabledState.error,
      mode: enabledState.mode,
      message: 'ระบบสแกน AI ปิดใช้งานชั่วคราว กรุณากรอกยอดเองตามปกติ'
    }, 503);
  }

  const clientIp = (request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || '').split(',')[0].trim();
  const rl = await checkAiRateLimits(env, session.sub, clientIp);
  if (!rl.allowed) {
    const status = rl.reason === 'rate_limit_not_configured' ? 503 : 429;
    return aiJsonRes({
      ok: false,
      error: rl.reason === 'rate_limit_not_configured' ? 'ai_rate_limit_not_configured' : 'rate_limit_exceeded',
      message: status === 429 ? 'สแกนถี่เกินกำหนด กรุณารอสักครู่แล้วลองใหม่ หรือกรอกยอดเอง' : 'ระบบสแกน AI ยังไม่พร้อมใช้งาน'
    }, status);
  }

  if (!acquireUserConcurrency(session.sub)) {
    return aiJsonRes({ ok: false, error: 'too_many_concurrent_requests', message: 'กำลังสแกนรายการอื่นอยู่ กรุณารอสักครู่' }, 429);
  }

  try {
    const contentLength = Number(request.headers.get('Content-Length') || 0);
    if (contentLength > AI_SCAN_MAX_BODY_BYTES) {
      return aiJsonRes({ ok: false, error: 'payload_too_large', message: 'ขนาดไฟล์รวมเกินกำหนด กรุณาลดจำนวนหรือขนาดภาพ' }, 413);
    }
    const raw = await request.text();
    if (utf8.encode(raw).length > AI_SCAN_MAX_BODY_BYTES) {
      return aiJsonRes({ ok: false, error: 'payload_too_large', message: 'ขนาดไฟล์รวมเกินกำหนด กรุณาลดจำนวนหรือขนาดภาพ' }, 413);
    }
    let body;
    try { body = JSON.parse(raw); } catch { return aiJsonRes({ ok: false, error: 'invalid_json', message: 'ข้อมูลคำขอไม่ถูกต้อง' }, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return aiJsonRes({ ok: false, error: 'invalid_payload', message: 'ข้อมูลคำขอไม่ถูกต้อง' }, 400);
    }
    const charge = trial ? (count => chargePlusAiQuota(env, session, trialStatus, count)) : null;
    try {
      const result = await processAiScanRequest({
        mode: body.mode,
        images: body.images,
        targetIsoDate: typeof body.targetIsoDate === 'string' ? body.targetIsoDate : null,
        charge,
        env
      });
      return aiJsonRes(result, result.status || (result.ok ? 200 : 400));
    } catch (error) {
      if (!trial) throw error;
      return aiJsonRes({ ok: false, error: 'trial_unavailable' }, 503);
    }
  } finally {
    releaseUserConcurrency(session.sub);
  }
}

// ==========================================
// 4. Main Worker Router
// ==========================================
async function routeRequest(request, env, ctx, url) {
  if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/guide')) {
    const refs = url.searchParams.getAll('ref');
    if (refs.length === 1 && /^[a-zA-Z0-9_-]{1,32}$/.test(refs[0]) &&
        !request.cf?.botManagement?.verifiedBot &&
        !/bot|crawler|spider|slurp|facebookexternalhit|facebot|whatsapp|preview|headlesschrome/i.test(request.headers.get('User-Agent') || '')) {
      countCampaignClick(request, env, ctx, refs[0].toLowerCase());
    }
  }

  if (env.APP_ENV === 'staging' && url.pathname === '/robots.txt') {
    return new Response('User-agent: *\nDisallow: /\n', {
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }

  if (url.pathname === '/api/plus-trial') {
    if (!trialEnabled(env)) return aiJsonRes({ ok: false, error: 'trial_disabled' }, 404);
    return handleAiScan(request, env, url.pathname);
  }

  if (url.pathname === '/api/ai-scan' || url.pathname === '/api/ai-scan/status') {
    return handleAiScan(request, env, url.pathname);
  }

  if (url.pathname === '/api/oil-prices') {
    return handleOilPrices(request, ctx);
  }

  if (url.pathname === '/api/hotspots') {
    return handleHotspotsApi(request, env, ctx);
  }

  if (url.pathname === '/api/weather') {
    return handleWeatherApi(request, ctx);
  }

  if (url.pathname === '/api/feedback') {
    return handleFeedbackPost(request, env, ctx);
  }

  if (url.pathname.startsWith('/go/')) {
    return handleCampaignLink(request, env, ctx, url.pathname);
  }

  if (url.pathname === '/admin/feedback' || url.pathname === '/admin/feedback/' || url.pathname === '/api/admin/feedback') {
    return handleFeedbackAdmin(request, env, url.pathname === '/admin/feedback/' ? '/admin/feedback' : url.pathname);
  }

  if (['/auth/google',GOOGLE_CALLBACK_PATH,'/auth/logout','/api/me','/api/sync','/api/account/delete','/api/account/privacy'].includes(url.pathname)) {
    if (!isAllowedAuthOrigin(request,env)) return jsonRes({ok:false,error:'origin_not_allowed'},403);
    const path = url.pathname, method = request.method;
    const allowed = path === '/api/sync' ? ['GET','POST'] : ['/auth/logout','/api/account/delete','/api/account/privacy'].includes(path) ? ['POST'] : ['GET'];
    if (!allowed.includes(method)) return jsonRes({ok:false,error:'method_not_allowed'},405);
    // OAuth callback is intentionally cross-site; it requires state + PKCE.
    if (path !== GOOGLE_CALLBACK_PATH && !requestOriginOK(request,method==='POST')) return jsonRes({ok:false,error:'origin_not_allowed'},403);
    try {
      if (path === '/auth/google') return await handleAuthGoogle(request,env);
      if (path === GOOGLE_CALLBACK_PATH) return await handleAuthCallback(request,env);
      if (!isCloudConfigured(env)) return jsonRes({ok:false,error:'not_configured'},503);
      if (path === '/api/account/privacy') return await handlePrivacy(request,env);
      if (path === '/api/account/delete') return await handleAccountDelete(request,env);
      if (path === '/auth/logout') {
        const session = await verifySession(request,env);
        const ownerStatus = checkExpectedOwner(request,session);
        if (ownerStatus) return ownerError(ownerStatus);
        if (!await checkAccountGeneration(request,session,env)) return ownerError(409);
        await revokeSession(session,env);
        return new Response(JSON.stringify({ok:true}),{status:200,headers:[
          ['Content-Type','application/json; charset=utf-8'],['Cache-Control','no-store'],
          ['Set-Cookie',clearCookie(SESSION_COOKIE)],['Set-Cookie',clearCookie(OLD_SESSION_COOKIE)]
        ]});
      }
      if (path === '/api/me') {
        const cookies = parseCookies(request);
        if ((cookies[SESSION_COOKIE] || cookies[OLD_SESSION_COOKIE]) &&
            request.headers.get('X-Vroomi-Client') !== 'trust003-v2') return ownerError(428);
        const session = await verifySession(request,env);
        const generation=session?await accountDeletionGeneration(session.sub,env):null;
        if(generation && request.headers.get('X-Vroomi-Account-Epoch')!=='1')return ownerError(428);
        return jsonRes({configured:true,loggedIn:Boolean(session),
          ...(trialEnabled(env) ? { trial: trialUiConfig(env) } : {}),
          reauthRequired:!session&&Boolean(cookies[SESSION_COOKIE]||cookies[OLD_SESSION_COOKIE]),
          user:session?{id:session.sub,sub:session.sub,name:session.name,email:session.email,picture:session.picture,generation}:null});
      }
      return method==='GET' ? await handleSyncGet(request,env) : await handleSyncPost(request,env);
    } catch { return jsonRes({ok:false,error:'session_service_unavailable'},503); }
  }

  return env.ASSETS.fetch(request);
}

export default {
  async scheduled(controller,env,ctx){
    // Only scheduled invocation can run cleanup. Log counts only, no IDs/PII.
    try { const result=await runRetention(env); console.log('vroomi_retention',JSON.stringify(result)); }
    catch { console.error('vroomi_retention_failed'); throw Error('retention_failed'); }
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const routed = await routeRequest(request, env, ctx, url);
    const response = new Response(routed.body, routed);
    response.headers.set('X-Content-Type-Options', 'nosniff');
    response.headers.set('X-Frame-Options', 'DENY');
    if (!response.headers.has('Referrer-Policy')) response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (url.protocol === 'https:') response.headers.set('Strict-Transport-Security', 'max-age=31536000');
    if (env.APP_ENV === 'staging') response.headers.set('X-Robots-Tag', 'noindex, nofollow');
    return response;
  }
};
