/**
 * Vroomi — Cloudflare Worker Backend
 * 1. Serves static PWA assets from ./public
 * 2. Provides GET /api/oil-prices with 6-hour Edge Cache pulling live Bangkok retail prices from PTT OR
 */

const PTT_SOAP_URL = 'https://orapiweb.pttor.com/oilservice/OilPrice.asmx';
const CACHE_TTL_SECONDS = 60 * 60 * 6; // Cache 6 hours at Cloudflare Edge

// Verified Dec 5, 2026 fallback prices (in case upstream is temporarily unreachable)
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

function decodeXmlEntities(str) {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"');
}

function parsePttOilXml(rawSoapXml) {
  const resultMatch = rawSoapXml.match(/<CurrentOilPriceResult>([\s\S]*?)<\/CurrentOilPriceResult>/i);
  if (!resultMatch) return null;

  const innerXml = decodeXmlEntities(resultMatch[1]);
  const fuelBlocks = innerXml.match(/<FUEL>[\s\S]*?<\/FUEL>/gi);
  if (!fuelBlocks || fuelBlocks.length === 0) return null;

  const prices = { ...FALLBACK_PRICES };
  let priceDate = '';

  for (const block of fuelBlocks) {
    const prodMatch = block.match(/<PRODUCT>([\s\S]*?)<\/PRODUCT>/i);
    const priceMatch = block.match(/<PRICE>([\s\S]*?)<\/PRICE>/i);
    const dateMatch = block.match(/<PRICE_DATE>([\s\S]*?)<\/PRICE_DATE>/i);

    if (!prodMatch || !priceMatch) continue;
    const product = prodMatch[1].trim();
    const price = parseFloat(priceMatch[1].trim());
    if (!Number.isFinite(price) || price <= 0) continue;
    if (dateMatch && !priceDate) priceDate = dateMatch[1].trim();

    if (/แก๊สโซฮอล์\s*95/i.test(product) && !/พรีเมียม|ซูเปอร์|Super/i.test(product)) {
      prices.g95 = price;
    } else if (/E20/i.test(product) && !/พรีเมียม|Super/i.test(product)) {
      prices.e20 = price;
    } else if (/แก๊สโซฮอล์\s*91/i.test(product)) {
      prices.g91 = price;
    } else if (/ดีเซล/i.test(product) && !/B20|พรีเมียม|ซูเปอร์|Super/i.test(product)) {
      prices.diesel = price;
    } else if (/NGV/i.test(product)) {
      prices.ngv = price;
    }
  }

  return { prices, priceDate };
}

async function handleOilPrices(request, ctx) {
  const cache = caches.default;
  const cacheKey = new Request(new URL('/api/oil-prices', request.url).toString(), { method: 'GET' });

  const cached = await cache.match(cacheKey);
  if (cached) {
    return cached;
  }

  let payload = {
    ok: true,
    live: false,
    source: 'ราคาอ้างอิง ปตท. (Fallback)',
    updatedAt: new Date().toISOString(),
    prices: FALLBACK_PRICES
  };

  try {
    const res = await fetch(PTT_SOAP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        'SOAPAction': '"http://www.pttor.com/CurrentOilPrice"'
      },
      body: SOAP_BODY
    });

    if (res.ok) {
      const xmlText = await res.text();
      const parsed = parsePttOilXml(xmlText);
      if (parsed) {
        const thaiDate = new Date().toLocaleDateString('th-TH', {
          timeZone: 'Asia/Bangkok',
          day: 'numeric',
          month: 'short',
          year: '2-digit'
        });
        payload = {
          ok: true,
          live: true,
          source: `ปตท. อัปเดต ${thaiDate}`,
          priceDate: parsed.priceDate,
          updatedAt: new Date().toISOString(),
          prices: parsed.prices
        };
      }
    }
  } catch {
    // Gracefully fall back to verified prices if upstream fails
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

    // Serve static frontend files from ./public
    return env.ASSETS.fetch(request);
  }
};
