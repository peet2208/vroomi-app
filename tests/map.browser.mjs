// npm install --no-save playwright leaflet@1.9.4 (or provide VROOMI_PLAYWRIGHT and LEAFLET_DIST)
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
const { chromium } = await import(process.env.VROOMI_PLAYWRIGHT || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.VROOMI_CHROME });
const origin = 'https://vroomi.fixture.invalid';
const raw = readFileSync('public/data/zones/sample-bkk.geojson', 'utf8');
async function run(width, theme, big) {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width, height: width === 320 ? 640 : 800 },
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(3500);
  const errs = [];
  let mode = 'normal',
    publicEnabled = true;
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === 'tile.openstreetmap.org')
      return r.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>',
      });
    if (u.hostname === 'unpkg.com')
      return r.fulfill({
        path: resolve(process.env.LEAFLET_DIST || 'node_modules/leaflet/dist', u.pathname.split('/').pop()),
        headers: { 'access-control-allow-origin': '*' },
      });
    if (u.href === origin + '/data/places/bkk.geojson' && r.request().method() === 'GET') {
      const data = JSON.parse(readFileSync('public/data/places/bkk.geojson', 'utf8'));
      if (!publicEnabled) data.enabled = false;
      return r.fulfill({ json: data });
    }
    if (
      u.origin !== origin ||
      u.search ||
      r.request().method() !== 'GET' ||
      !/^\/(map|fonts\/|icon-192|data\/zones)/.test(u.pathname)
    ) {
      errs.push(u.href);
      return r.abort();
    }
    if (u.pathname.endsWith('.geojson')) {
      const data = JSON.parse(raw);
      for (const { properties: p } of data.features) {
        p.effective_date = '2020-01-01';
        p.expires_at = mode === 'expired' ? '2021-01-01' : '2099-01-01';
      }
      if (mode === 'disabled') data.enabled = false;
      return r.fulfill({ json: data });
    }
    return r.fulfill({ path: 'public' + (u.pathname === '/map' ? '/map.html' : u.pathname) });
  });
  await page.addInitScript(
    ({ theme, big }) => {
      const now = new Date(Date.now() + 25200000),
        h = now.getUTCHours();
      localStorage.setItem(
        'vroomi_theme_override_v1',
        JSON.stringify({
          periodKey: now.toISOString().slice(0, 10) + (h < 8 || h >= 19 ? '-night' : '-day'),
          isDark: theme !== 'light',
        }),
      );
      localStorage.setItem('vroomi_eye_shield_v1', theme === 'shield' ? '1' : '0');
      localStorage.setItem('vroomi_cfg_v1', JSON.stringify({ fontScale: big ? 'lg' : 'sm' }));
      window.requests = 0;
      window.opens = [];
      window.open = (...a) => window.opens.push(a);
      Object.defineProperty(navigator, 'geolocation', {
        value: {
          getCurrentPosition(ok, fail) {
            window.requests++;
            window.respond = (code) =>
              code < 4
                ? fail({ code })
                : ok({ coords: { longitude: 100.52, latitude: 13.745, accuracy: code } });
          },
        },
      });
    },
    { theme, big },
  );
  const state = (s) => page.waitForSelector('#sheet[data-state="' + s + '"]');
  const tap = (s) => page.locator(s).tap();
  const escape = () => page.keyboard.press('Escape');
  async function check() {
    await page.waitForTimeout(50);
    const v = await page.evaluate(() => {
      const rect = (s) => document.querySelector(s).getBoundingClientRect();
      const m = rect('#map'),
        a = rect('.leaflet-control-attribution'),
        c = rect('.controls'),
        s = rect('#sheet');
      const bad = [...document.querySelectorAll('main,nav,button,dialog[open],#sheet,.row')]
        .filter((e) => e.scrollWidth > e.clientWidth + 2)
        .map((e) => e.id || e.outerHTML.slice(0, 70));
      return {
        w: document.documentElement.scrollWidth,
        h: document.documentElement.scrollHeight,
        screen: innerHeight,
        ratio: Math.round((m.height / innerHeight) * 100),
        clean:
          c.bottom <= a.top + 1 &&
          c.left >= rect('#platform').right &&
          a.bottom <= s.top + 1 &&
          m.bottom <= s.top + 1 &&
          a.right <= innerWidth + 1,
        warning: rect('.notice').height > 0,
        bad,
        controls: [...document.querySelectorAll('.controls button')].every(
          (b) => b.offsetWidth >= 44 && b.offsetHeight >= 44,
        ),
        dark: document.body.matches('.dark-mode'),
        shield: document.body.matches('.dark-mode.eye-shield-on'),
      };
    });
    assert.ok(
      v.w <= width &&
        v.h <= v.screen + 1 &&
        v.clean &&
        v.warning &&
        v.controls &&
        v.dark === (theme !== 'light') &&
        v.shield === (theme === 'shield') &&
        !v.bad.length,
      JSON.stringify({ width, theme, big, v }),
    );
    return v.ratio;
  }
  try {
    await page.goto(origin + '/map');
    await state('ready');
    const ratio = await check();
    const contrast = await page.evaluate(() => {
      function luminance(rgb) {
        const [r, g, b] = rgb
          .match(/\d+/g)
          .map(Number)
          .map((n) => n / 255)
          .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
      return Math.min(
        ...Array.from(document.querySelectorAll('#platform, #platform option'), (node) => {
          const css = getComputedStyle(node);
          const fg = luminance(css.webkitTextFillColor || css.color);
          const bg = luminance(css.backgroundColor);
          return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
        }),
      );
    });
    assert.ok(contrast >= 4.5, String(contrast));
    assert.equal(await page.innerText('#layers'), 'ชั้นข้อมูล');
    assert.equal(await page.innerText('#fit'), 'ดูทั้งโซน');
    assert.equal(await page.locator('.public-point').count(), 0);
    await tap('#near');
    await page.waitForSelector('#kinds button:not(:disabled)');
    assert.equal(await page.locator('#kinds [aria-pressed=true]').count(), 0);
    await check();
    for (const key of ['charge', 'parking', 'toilets', 'rest', 'fuel']) {
      await tap('[data-kind=' + key + ']');
      assert.equal(await page.locator('#kinds [aria-pressed=true]').count(), 1);
      assert.ok((await page.locator('#nearRows button').count()) > 0);
    }
    await tap('#nearRows button:first-child');
    assert.match(await page.innerText('#facts'), /OpenStreetMap/);
    await tap('#navPublic');
    await escape();
    assert.equal(await page.evaluate(() => window.opens.length), 0);
    await tap('#savePublic');
    await page.waitForSelector('#place[open]');
    assert.equal(await page.inputValue('#category'), 'fuel');
    await tap('#editor button');
    await page.waitForSelector('.row .type-tag');
    await tap('.row button:last-child');
    await tap('#confirmDelete');
    await escape();
    await tap('#near');
    await tap('[data-kind=fuel]');
    await escape();
    assert.equal(await page.locator('.public-point').count(), 0);
    await tap('#info');
    assert.doesNotMatch(await page.innerText('#privacy'), /D1|ระดับ D|unpkg|Leaflet|IP/);
    await tap('#privacy summary');
    assert.match(await page.innerText('#privacy'), /Leaflet/);
    await check();
    await escape();
    assert.equal(await page.evaluate(() => window.requests), 0);
    if (width === 320 && !big && theme === 'light') {
      const box = await page.locator('#map').boundingBox();
      const touch = await page.context().newCDPSession(page);
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: box.width / 2, y: box.y + box.height / 2 }],
      });
      await state('inside');
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else await tap('#map');
    await state('inside');
    await page.waitForSelector('#actions:visible');
    const marker = () => page.locator('.leaflet-overlay-pane path').last().getAttribute('d');
    const d = await marker();
    for (const name of ['LINE MAN', 'ShopeeFood', 'Bolt', 'Grab']) {
      await page.selectOption('#platform', name);
      assert.equal(await marker(), d);
      assert.match(await page.innerText('#detail'), new RegExp(name));
    }
    assert.match(await page.innerText('#detail'), /เผื่อ GPS คลาดเคลื่อน 50 ม./);
    await check();
    for (const height of [480, 568, 740]) {
      await page.setViewportSize({ width, height });
      await check();
      await tap('#toggle');
      await check();
      await tap('#toggle');
    }
    if (width === 320 && big) {
      await page.evaluate(() => {
        window.setOriginal = Storage.prototype.setItem;
        Storage.prototype.setItem = () => {
          throw new DOMException('Full', 'QuotaExceededError');
        };
      });
      await tap('#save');
      await page.fill('#label', 'ทดสอบ');
      await tap('#editor button');
      await page.waitForSelector('#problem:not(:empty)');
      await escape();
      await page.evaluate(() => (Storage.prototype.setItem = window.setOriginal));
    }
    await tap('#save');
    await page.fill('#label', '<img src=x onerror=alert(1)>');
    await page.selectOption('#category', 'charge');
    await page.fill('#note', 'a'.repeat(160));
    await tap('#editor button');
    await page.waitForSelector('.row');
    await check();
    assert.equal(await page.locator('.row img').count(), 0);
    await escape();
    await page.reload();
    await state('ready');
    await page.waitForSelector('.private-point');
    await tap('#places');
    await tap('.row button:nth-child(2)');
    await page.fill('#label', 'ทดสอบ');
    await tap('#editor button');
    await tap('.row button:last-child');
    await tap('#confirmDelete');
    await escape();
    assert.equal(await page.locator('.private-point').count(), 0);
    await tap('#calc');
    for (const [i, x] of ['12', '30', '3', '100', '20'].entries())
      await page.locator('#move input').nth(i).fill(x);
    assert.equal(await page.innerText('#total'), '106.00 บาท');
    await page.fill('#expected', '150');
    assert.match(await page.innerText('#summary'), /เหลือประมาณ 44 บาท/);
    await tap('#rates button:first-of-type');
    assert.equal(await page.getAttribute('#rates button:first-of-type', 'aria-pressed'), 'true');
    assert.equal(await page.innerText('#total'), '88.00 บาท');
    await tap('#rates button:last-of-type');
    assert.equal(await page.innerText('#total'), '106.00 บาท');
    await page.fill('#rate', '2');
    assert.equal(await page.innerText('#total'), '94.00 บาท');
    await tap('#memory summary');
    await tap('#rememberRate');
    await tap('#rememberHourly');
    await tap('#clear');
    assert.equal(await page.inputValue('#rate'), '');
    assert.equal(await page.innerText('#total'), '—');
    await check();
    await escape();
    await page.reload();
    await state('ready');
    await tap('#calc');
    await page.waitForSelector('#move[open]');
    assert.equal(await page.inputValue('#rate'), '2');
    assert.equal(await page.inputValue('#hourly'), '100');
    assert.equal(await page.inputValue('#expected'), '');
    await tap('#memory summary');
    await tap('#forget');
    await escape();
    assert.equal(await page.evaluate(() => localStorage.getItem('vroomi_map_rates_v1')), null);
    for (const [code, status] of [
      [1, 'denied'],
      [3, 'timeout'],
      [2, 'unavailable'],
      [201, 'unavailable'],
      [10, 'inside'],
    ]) {
      await tap('#gps');
      await state('locating');
      await page.evaluate((code) => window.respond(code), code);
      await state(status);
      await check();
    }
    await tap('#route');
    assert.equal(await page.evaluate(() => window.opens.length), 0);
    await tap('#go');
    assert.deepEqual(await page.evaluate(() => window.opens), [
      ['https://www.google.com/maps/dir/?api=1&destination=13.745%2C100.52', '_blank', 'noopener,noreferrer'],
    ]);
    await tap('#layers');
    await tap('#areas');
    await escape();
    assert.equal(await page.locator('.leaflet-overlay-pane path').count(), 2);
    await tap('#fit');
    await page.waitForSelector('.leaflet-overlay-pane path:nth-child(3)');
    const box = await page.locator('#toggle').boundingBox();
    await page.mouse.move(box.x + 30, box.y + 30);
    await page.mouse.down();
    await page.mouse.move(box.x + 30, box.y - 30);
    await page.mouse.up();
    await page.waitForSelector('#actions:visible');
    for (mode of ['expired', 'disabled']) {
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await state(mode);
      assert.equal(await page.locator('.leaflet-overlay-pane path').count(), 2);
    }
    await page.focus('#map');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'toggle');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#actions', { state: 'hidden' });
    await tap('#near');
    await page.waitForSelector('#kinds button:not(:disabled)');
    await tap('#locateNear');
    await state('locating');
    await page.evaluate(() => window.respond(10));
    assert.match(await page.innerText('#origin'), /GPS/);
    await tap('[data-kind=fuel]');
    await page.waitForSelector('.public-point');
    await tap('#nearRows button:first-child');
    await tap('#navPublic');
    await page.waitForSelector('#external[open]');
    publicEnabled = false;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForSelector('#external', { state: 'hidden' });
    assert.equal(await page.locator('.public-point').count(), 0);
    assert.equal(await page.locator('#placeCard[open]').count(), 0);
    assert.equal(await page.locator('#nearRows button').count(), 0);
    assert.deepEqual(errs, []);
    console.log('PASS', width, theme, big ? 'lg' : 'sm', ratio + '%', contrast.toFixed(2) + ':1');
  } catch (e) {
    console.error(width, theme, big, errs);
    throw e;
  } finally {
    await page.close();
  }
}
try {
  for (const theme of ['light', 'dark', 'shield'])
    for (const big of [false, true])
      await Promise.all([320, 360, 390, 430].map((width) => run(width, theme, big)));
} finally {
  await browser.close();
}
