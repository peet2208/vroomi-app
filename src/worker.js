/**
 * Vroomi — Cloudflare Worker Backend (Hardened for High Scale)
 * 1. Serves static PWA assets from ./public
 * 2. Provides GET /api/oil-prices with:
 *    - 6-hour Cloudflare Edge Cache
 *    - 4.5s timeout protection (never hangs)
 *    - Primary source: PTT OR SOAP Web Service
 *    - Secondary fallback: Bangchak JSON API
 *    - Final fallback: verified retail prices
 */

const PTT_SOAP_URL = 'https://orapiweb.pttor.com/oilservice/OilPrice.asmx';
const BANGCHAK_API_URL = 'https://oil-price.bangchak.co.th/ApiOilPrice2/th';
const CACHE_TTL_SECONDS = 60 * 60 * 6; // 6 hours at Cloudflare Edge
const FETCH_TIMEOUT_MS = 4500;

const FALLBACK_PRICES = {
  g95: 38.19,
  e20: 29.60,
  g91: 37.82,
  diesel: 39.34,
  ngv: 21.00
};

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
      prices[key] = price;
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
  const xmlText = await res.text();
  return parsePttOilXml(xmlText);
}

async function fetchFromBangchak() {
  const res = await fetchWithTimeout(BANGCHAK_API_URL, {
    method: 'GET',
    headers: { 'Accept': 'application/json' }
  });
  if (!res.ok) return null;
  const raw = await res.json();
  const listStr = Array.isArray(raw) && raw[0] && raw[0].OilList ? raw[0].OilList : null;
  const items = typeof listStr === 'string' ? JSON.parse(listStr) : (Array.isArray(listStr) ? listStr : null);
  if (!Array.isArray(items)) return null;

  const prices = { ...FALLBACK_PRICES };
  let matched = 0;
  for (const item of items) {
    const name = String(item.OilName || '');
    const price = parseFloat(item.PriceToday);
    const key = mapProductToKey(name);
    if (key && Number.isFinite(price) && price > 0) {
      prices[key] = price;
      matched++;
    }
  }
  return matched >= 2 ? prices : null;
}

async function handleOilPrices(request, ctx) {
  const cache = caches.default;
  const cacheKey = new Request(new URL('/api/oil-prices', request.url).toString(), { method: 'GET' });

  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  const thaiDate = new Date().toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: '2-digit'
  });

  let payload = {
    ok: true,
    live: false,
    provider: 'fallback',
    source: 'ราคาอ้างอิง ปตท. (Fallback)',
    updatedAt: new Date().toISOString(),
    prices: FALLBACK_PRICES
  };

  try {
    const pttPrices = await fetchFromPTT();
    if (pttPrices) {
      payload = {
        ok: true,
        live: true,
        provider: 'PTT',
        source: `ปตท. อัปเดต ${thaiDate}`,
        updatedAt: new Date().toISOString(),
        prices: pttPrices
      };
    }
  } catch { /* fall through to Bangchak */ }

  if (!payload.live) {
    try {
      const bcpPrices = await fetchFromBangchak();
      if (bcpPrices) {
        payload = {
          ok: true,
          live: true,
          provider: 'Bangchak',
          source: `บางจาก อัปเดต ${thaiDate}`,
          updatedAt: new Date().toISOString(),
          prices: bcpPrices
        };
      }
    } catch { /* keep verified fallback */ }
  }

  const response = new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}`,
      'Access-Control-Allow-Origin': '*'
    }
  });

  if (payload.live && ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }

  return response;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/oil-prices') {
      return handleOilPrices(request, ctx);
    }
    return env.ASSETS.fetch(request);
  }
};
