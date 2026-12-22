"""Local New Year UAT with the real app, CSP, SRI and WebP."""
from datetime import datetime
import os
from pathlib import Path
import runpy
import struct

from playwright.sync_api import sync_playwright

start_server = runpy.run_path(str(Path(__file__).with_name('v32-life-quick-log.browser.py')))['start_server']
SEEN = 'vroomi_ny2570_seen_v1'
IMAGE = '/assets/ny2570-peet.webp'
EARLY = '2027-01-01T07:59:59.999+07:00'


def run(browser, url):
    errors = []

    def visit(time, preview=False, width=375):
        # Deliberately outside Bangkok. The campaign has a single worldwide start instant.
        ctx = browser.new_context(viewport={'width': width, 'height': 690}, has_touch=True,
                                  service_workers='block', timezone_id='America/Los_Angeles')
        ctx.route('https://static.cloudflareinsights.com/beacon.min.js',
                  lambda r: r.fulfill(content_type='application/javascript', body=''))
        page = ctx.new_page()
        page.set_default_timeout(6000)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' or
                'Content Security Policy' in m.text or 'integrity' in m.text.lower() else None)
        fetched = []
        page.on('request', lambda r: fetched.append(r.url[len(url):]) if r.url.startswith(url) else None)
        page.add_init_script("""window.chimes = 0;
            window.AudioContext = class extends AudioContext {
                constructor(...args) { super(...args); window.chimes++; }
            };""")
        page.clock.set_fixed_time(datetime.fromisoformat(time))
        page.goto(url + ('/?ny2570=1' if preview else '/'))
        return page, page.locator('#ny2570[open]'), fetched

    def seen(page):
        return page.evaluate('k => localStorage.getItem(k)', SEEN)

    def no_card(card, fetched):
        assert not card.count() and not any('ny2570' in path for path in fetched), fetched

    for time in (EARLY, '2027-01-04T00:00:00+07:00'):
        page, card, fetched = visit(time)
        no_card(card, fetched)
        assert seen(page) is None
        page.context.close()
    print('PASS 1: no seasonal requests before 08:00 ICT or after Jan 3')

    for time in ('2027-01-01T08:00:00+07:00', '2027-01-03T23:59:59.999+07:00'):
        page, card, fetched = visit(time)
        card.wait_for()
        assert IMAGE not in fetched and seen(page) == '1'
        card.locator('.ny-x').tap()
        card.wait_for(state='detached')
        fetched.clear()
        page.reload()
        no_card(card, fetched)
        page.goto(url + '/?ny2570=1')
        card.wait_for()
        page.keyboard.press('Escape')
        card.wait_for(state='detached')
        assert seen(page) == '1' and IMAGE not in fetched
        page.context.close()
    print('PASS 2: both inclusive boundaries, once per device, preview override, close and Escape')

    def layout(card):
        assert card.evaluate("""d => {
            const nodes = [d, ...d.querySelectorAll('.ny-scroll,.ny-paper,.ny-greeting span,.ny-back,.ny-actions')];
            return document.documentElement.scrollWidth <= innerWidth &&
                nodes.every(n => n.scrollWidth <= n.clientWidth + 1) &&
                [...d.querySelectorAll('button')].filter(b => b.offsetWidth).every(b =>
                    b.offsetWidth >= 44 && b.offsetHeight >= 44 &&
                    b.getBoundingClientRect().right <= innerWidth && b.getBoundingClientRect().left >= 0);
        }""")

    for width in (320, 360, 375, 382, 390, 430):
        page, card, fetched = visit(EARLY, True, width)
        card.wait_for()
        assert page.evaluate('chimes') == 0 and IMAGE not in fetched
        assert card.locator('img').get_attribute('loading') == 'lazy'
        modes = ('light', 'dark', 'shield', 'reduce')
        if width == 360:
            modes = ('shield', 'light', 'dark', 'reduce')
        for mode in modes:
            page.emulate_media(reduced_motion='reduce' if mode == 'reduce' else 'no-preference')
            page.evaluate("""mode => {
                document.body.classList.toggle('dark-mode', ['shield','dark'].includes(mode));
                document.body.classList.toggle('eye-shield-on', mode === 'shield');
                document.documentElement.classList.toggle('vroomi-font-lg', mode === 'shield');
            }""", mode)
            layout(card)
            still = mode in ('shield', 'reduce')
            duration = card.locator('.ny-flap').evaluate('e => getComputedStyle(e).transitionDuration')
            assert duration == ('0s' if still else '0.5s')
            count = page.evaluate('chimes')
            card.locator('.ny-open').tap()
            card.locator('.ny-letter').wait_for()
            assert page.evaluate('chimes') == count + 1
            assert card.locator('canvas').evaluate('e => e.width === 0') == still
            pic = card.locator('img')
            assert pic.evaluate('async e => {await e.decode(); return e.naturalWidth}') == 1536
            assert IMAGE in fetched
            card.locator('.ny-ticket').tap()
            card.locator('.ny-flipped').wait_for()
            back = card.locator('.ny-back')
            assert back.evaluate('e => getComputedStyle(e).transitionDuration') == ('0s' if still else '0.56s')
            first = back.text_content()
            card.locator('.ny-again').tap()
            chosen = back.text_content()
            assert first != chosen and len(chosen.splitlines()) == 2
            page.wait_for_timeout(600 if not still else 30)
            layout(card)
            if width == 320 and mode == 'light':
                page.evaluate("""() => {
                    const proto = CanvasRenderingContext2D.prototype;
                    window.lines = [];
                    const fill = proto.fillText;
                    proto.fillText = function(...args) {
                        if (this.canvas.width === 1080) lines.push(args[0]);
                        return fill.apply(this, args);
                    };
                }""")
                with page.expect_download() as download:
                    card.locator('.ny-save').tap()
                png = download.value.path().read_bytes()
                assert png.startswith(b'\x89PNG') and struct.unpack('>II', png[16:24]) == (1080, 1350)
                assert page.evaluate('lines.slice(-3)') == [*chosen.splitlines(), 'Dev.พีท · Vroomi']
            if mode != 'reduce':
                card.locator('.ny-replay').tap()
                card.locator('.ny-cover').wait_for()
            else:
                card.locator('.ny-close').tap()
                card.wait_for(state='detached')
        assert seen(page) is None and not errors, errors
        page.context.close()
        print(f'PASS {width}px: preview, open, image, chime, flip, redraw, replay, close, motion, layout')
    assert not errors, errors
    print('PASS: PNG 1080×1350 with selected wish, zero console/CSP/page errors')


if __name__ == '__main__':
    server, url = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.environ.get('VROOMI_CHROME'))
            run(browser, url)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
