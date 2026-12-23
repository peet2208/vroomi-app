import http.server
import json
import os
import pathlib
import socketserver
import threading
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
PUBLIC = ROOT / 'public'

SYNTHETIC_LIFE = {
    'version': 1,
    'scope': 'legacy',
    'revision': '11111111-1111-4111-8111-111111111111',
    'bills': [
        {
            'id': '22222222-2222-4222-8222-222222222222',
            'created': 1765780000000,
            'updated': 1765780000000,
            'versions': [
                {'name': 'ค่าเช่าห้อง', 'amount': 350000, 'day': 28, 'start': '2026-12', 'active': True, 'category': 'ที่พัก'}
            ]
        }
    ],
    'entries': [
        {
            'id': '33333333-3333-4333-8333-333333333333', 'created': 1765780000001, 'updated': 1765780000001,
            'kind': 'salary', 'name': 'เงินเดือน', 'amount': 500000, 'date': '2026-12-05',
            'note': '', 'category': '', 'bill': '', 'month': '', 'planned': 0
        },
        {
            'id': '44444444-4444-4444-8444-444444444444', 'created': 1765780000002, 'updated': 1765780000002,
            'kind': 'expense', 'name': 'ค่าข้าวส่วนตัว', 'amount': 100000, 'date': '2026-12-10',
            'note': '', 'category': 'ค่ากินอยู่', 'bill': '', 'month': '', 'planned': 0
        }
    ]
}

SYNTHETIC_CFG = {
    'dailyGoal': 1000,
    'goalOn': True,
    'lifeGoal': {'home': 3500, 'family': 5000, 'utilities': 1000, 'saving': 2000, 'days': 26}
}

SYNTHETIC_LOGS = [
    {
        'id': 1, 'isoDate': '2026-12-15', 'platform': 'Grab', 'mode': 'auto',
        'hours': 4, 'km': 50, 'unitPrice': 15, 'effUsed': 10,
        'payout': 1000, 'tip': 0, 'extra': 0, 'wearCost': 0,
        'energyCost': 100, 'cashFlow': 900, 'net': 900, 'fuelId': 'g95'
    }
]


def start_server():
    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(PUBLIC), **kwargs)

        def log_message(self, format, *args):
            pass

        def end_headers(self):
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header(
                'Content-Security-Policy',
                "connect-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; form-action 'none'"
            )
            super().end_headers()

        def do_GET(self):
            path = self.path.split('?', 1)[0]
            if path == '/api/me':
                body = json.dumps({'configured': False, 'loggedIn': False}).encode()
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(body)
                return
            if path == '/api/oil-prices':
                body = json.dumps({'ok': True, 'prices': {}, 'updatedAt': '2026-12-15T00:00:00Z'}).encode()
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(body)
                return
            if path == '/sw.js':
                body = b'// disabled in test'
                self.send_response(200)
                self.send_header('Content-Type', 'text/javascript')
                self.end_headers()
                self.wfile.write(body)
                return
            super().do_GET()

    server = socketserver.TCPServer(('127.0.0.1', 0), Handler)
    port = server.server_address[1]
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    return server, f'http://127.0.0.1:{port}'


def open_life_page(browser, url, width=375, height=812, seed=True, reduced_motion='no-preference', plus=False,
                   today='2026-12-15', logs=None):
    ctx = browser.new_context(
        viewport={'width': width, 'height': height},
        service_workers='block',
        reduced_motion=reduced_motion,
        has_touch=True,
        timezone_id='Asia/Bangkok'
    )
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    page.on('dialog', lambda d: (errors.append('unexpected dialog'), d.dismiss()))
    page.on('console', lambda m: errors.append(f'csp: {m.text}') if 'Content Security Policy' in m.text or 'integrity' in m.text.lower() else None)
    page.add_init_script("""
        const FIXED = Date.parse('2026-12-15T12:00:00+07:00');
        const OrigDate = Date;
        class MockDate extends OrigDate {
            constructor(...args) { super(...(args.length ? args : [FIXED])); }
            static now() { return FIXED; }
        }
        window.Date = MockDate;
    """.replace('2026-12-15', today))
    if today == '2027-01-03':  # Returning driver in the New Year window.
        page.add_init_script("localStorage.setItem('vroomi_ny2570_seen_v1', '1')")
    page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(url + '/') else r.abort())
    page.goto(url + ('/?plus=preview' if plus else '/'), wait_until='domcontentloaded')
    page.wait_for_selector('#tab-btn-life')
    if seed:
        page.evaluate(
            """([cfg, logs, life]) => {
                localStorage.setItem('vroomi_cfg_v1', JSON.stringify(cfg));
                localStorage.setItem('vroomi_logs_v1', JSON.stringify(logs));
                localStorage.setItem('vroomi_life_v1:legacy', JSON.stringify(life));
            }""",
            [SYNTHETIC_CFG, SYNTHETIC_LOGS if logs is None else logs, SYNTHETIC_LIFE]
        )
        page.reload(wait_until='domcontentloaded')
        page.wait_for_selector('#tab-btn-life')
    assert page.evaluate('''() => document.querySelector('#life-fonts').disabled &&
        !performance.getEntriesByType('resource').some(r => r.name.includes('fonts.googleapis.com'))''')
    page.click('#tab-btn-life')
    page.wait_for_selector('#vroomi-life .life-amount')
    assert page.evaluate('''() => {
        const link = document.querySelector('#life-fonts'), url = new URL(link.href);
        return !link.disabled && url.origin === 'https://fonts.googleapis.com'
            && url.searchParams.get('display') === 'swap'
            && url.searchParams.getAll('family').join('|') ===
                'IBM Plex Sans Thai:wght@400;500;600;700|Plus Jakarta Sans:wght@600;700;800';
    }''')
    page.evaluate('document.fonts.ready')
    return ctx, page, errors


def dispatch_swipe(page, selector, dx):
    page.evaluate(
        """([sel, dx]) => {
            const el = document.querySelector(sel);
            const r = el.getBoundingClientRect();
            const sx = r.left + r.width / 2;
            const sy = r.top + r.height / 2;
            const t1 = new Touch({ identifier: 1, target: el, clientX: sx, clientY: sy });
            const t2 = new Touch({ identifier: 1, target: el, clientX: sx + dx, clientY: sy + 4 });
            el.dispatchEvent(new TouchEvent('touchstart', { touches: [t1], targetTouches: [t1], changedTouches: [t1], bubbles: true }));
            el.dispatchEvent(new TouchEvent('touchend', { touches: [], targetTouches: [], changedTouches: [t2], bubbles: true }));
        }""",
        [selector, dx]
    )


def emerald_matrix(browser, url):
    ctx, page, errors = open_life_page(browser, url, width=320, reduced_motion='reduce')
    root = page.locator('#vroomi-life')
    hero = root.locator('.l-hero')
    amount = hero.locator('.life-amount')
    assert 'เงินเหลือใช้โดยประมาณ' in hero.inner_text()
    assert 'ตรงเงินจริง' not in hero.inner_text()
    assert hero.locator('.l-sf').is_visible()
    assert hero.locator('.life-amount.neg').is_visible()
    assert hero.locator('.l-rec > svg:first-child').count() == 1
    assert root.locator('.l-hero + .l-hft .l-local').inner_text() == 'เก็บในเครื่อง · ยังไม่ได้ซิงก์'
    assert hero.locator('.l-sf').evaluate("e => getComputedStyle(e).backgroundColor") == 'rgba(255, 156, 141, 0.15)'
    assert hero.locator('.l-dpill').inner_text() == 'ใช้ได้วันละ ฿0'
    assert hero.locator('.l-glass b').all_inner_texts() == ['฿4,900', '฿4,500', '฿2,000']
    assert root.locator('.l-fil').count() == 4
    assert root.locator('.l-blur').evaluate("""e => e.getAttribute('aria-hidden') === 'true'
        && getComputedStyle(e).filter.includes('blur(') && getComputedStyle(e).pointerEvents === 'none'
        && !e.querySelector('path[tabindex],button:not([tabindex="-1"])')""")

    # The fixture reserves ฿6,500. Exercise the real reconciliation form in satang.
    for cash, expected in [(None, '-฿1,600'), ('6500', '฿0'), ('156500.92', '฿150,000.92'),
                           ('1241067.89', '฿1,234,567.89')]:
        if cash:
            hero.locator('.l-rec').click()
            root.get_by_label('เงินสดที่มีอยู่จริงตอนนี้ (บาท)', exact=True).fill(cash)
            root.get_by_role('button', name='ยืนยันยอดจริง').click()
            amount.wait_for()
            assert '✓ ตรงเงินจริง' in hero.inner_text() and 'โดยประมาณ' not in hero.inner_text()
            assert not hero.locator('.l-sf').count()
        assert amount.inner_text() == expected
        assert amount.locator('small').inner_text() == (expected[-3:] if '.' in expected else '')
        for width in (320, 360, 375, 382, 390, 430):
            page.set_viewport_size({'width': width, 'height': 810})
            issues = root.evaluate("""root => {
                const html = document.documentElement, body = document.body, bad = [];
                const hero = root.querySelector('.l-hero'), value = hero.querySelector('.life-amount');
                const small = value.querySelector('small');
                for (const size of ['sm','md','lg']) for (const theme of ['light','dark','shield']) {
                    html.classList.toggle('vroomi-font-md', size === 'md');
                    html.classList.toggle('vroomi-font-lg', size === 'lg');
                    body.classList.toggle('dark-mode', theme !== 'light');
                    body.classList.toggle('eye-shield-on', theme === 'shield');
                    const fail = msg => bad.push([size, theme, msg]);
                    const css = el => getComputedStyle(el), dark = theme !== 'light';
                    const card = root.querySelector('.l-hft + .l-card'), negative = value.classList.contains('neg');
                    const pill = hero.querySelector('.l-dpill'), dot = hero.querySelector('.status-dot');
                    if (css(body).backgroundColor !== (dark ? 'rgb(13, 20, 17)' : 'rgb(248, 246, 240)')) fail('page theme');
                    if (css(card).backgroundColor !== (dark ? 'rgb(21, 31, 26)' : 'rgb(255, 255, 255)')
                        || css(card).padding !== '18px' || css(card).borderRadius !== '22px') fail('card');
                    if (!css(hero).backgroundImage.includes(dark ? 'rgb(27, 66, 48)' : 'rgb(28, 85, 58)')
                        || css(hero).borderRadius !== '28px' || css(hero).padding !== '20px'
                        || getComputedStyle(hero, '::before').width !== '190px') fail('gradient or glow');
                    if (css(dot).width !== '7px' || css(dot).backgroundColor !==
                        (negative ? 'rgb(255, 156, 141)' : 'rgb(108, 229, 164)')) fail('status');
                    if (css(pill).backgroundColor !== (negative ? 'rgba(255, 156, 141, 0.22)' :
                        dark ? 'rgb(236, 201, 127)' : 'rgb(230, 193, 116)')) fail('daily pill');
                    if (!css(value).fontFamily.includes('Plus Jakarta Sans') || !css(value).fontFamily.includes('IBM Plex Sans Thai')
                        || css(value).fontWeight !== '800' || css(value).fontVariantNumeric !== 'tabular-nums'
                        || css(small).opacity !== '0.66') fail('type');
                    if (css(root.querySelector('.l-trk')).height !== '10px') fail('budget bar');
                    const chip = css(hero.querySelector('.l-glass > div'));
                    if (chip.borderRadius !== '14px' || chip.textAlign !== 'left' ||
                        chip.backgroundColor !== (dark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(255, 255, 255, 0.1)') ||
                        chip.borderTopColor !== (dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(255, 255, 255, 0.16)'))
                        fail('glass tokens');
                    const plus = css(root.querySelector('.l-plus'));
                    if (!plus.backgroundImage.includes('160deg') || !plus.backgroundImage.includes(
                        dark ? 'rgba(224, 185, 109, 0.12)' : 'rgb(252, 245, 230)') ||
                        plus.borderColor !== (dark ? 'rgba(224, 185, 109, 0.28)' : 'rgb(238, 217, 172)'))
                        fail('Plus palette');
                    if (css(root.querySelector('.item-row')).borderRadius !== '16px' ||
                        !root.querySelector('.l-card > .l-seg')) fail('action card');
                    if (html.scrollWidth > innerWidth || root.scrollWidth > root.clientWidth) fail('page overflow');
                    if ([hero, ...hero.querySelectorAll('.l-glass > div')].some(
                        e => getComputedStyle(e).backdropFilter !== 'none')) fail('glass blur');
                    const ratio = parseFloat(getComputedStyle(small).fontSize) / parseFloat(getComputedStyle(value).fontSize);
                    if (Math.abs(ratio - .56) > .001 || getComputedStyle(small).verticalAlign !== 'baseline') fail('decimal');
                    if (value.offsetHeight > parseFloat(getComputedStyle(value).lineHeight)+1) fail('wrapped amount');
                    for (const el of root.querySelectorAll('button, .life-amount, .l-glass b, .l-dpill, .l-mlbl')) {
                        const r = el.getBoundingClientRect();
                        if (!r.width) continue;
                        if (el.matches('button') && (r.width < 44 || r.height < 44)) fail('target '+el.textContent);
                        if (r.left < 0 || r.right > innerWidth || el.scrollWidth > el.clientWidth+1
                            || getComputedStyle(el).textOverflow === 'ellipsis') fail('clip '+el.textContent);
                    }
                }
                return bad;
            }""")
            assert not issues, (width, expected, issues)
    page.emulate_media(contrast='more')
    assert amount.locator('small').evaluate("e => getComputedStyle(e).opacity") == '1'
    assert root.locator('.l-hft').evaluate("e => getComputedStyle(e).color") == 'rgb(242, 246, 243)'
    page.emulate_media(contrast='no-preference')
    prev = root.get_by_role('button', name='เดือนก่อน')
    nxt = root.get_by_role('button', name='เดือนถัดไป')
    assert nxt.is_disabled()
    prev.press('Enter')
    assert 'พฤศจิกายน 2569' in root.locator('.l-mlbl').inner_text()
    assert 'ยอดสุทธิของเดือน' in hero.inner_text()
    assert not hero.locator('.l-rec,.l-dpill,.l-glass').count()
    nxt.click()
    assert amount.inner_text() == expected and nxt.is_disabled()
    prev.click()
    root.get_by_role('button', name='กลับเดือนนี้').click()
    assert amount.inner_text() == expected
    root.get_by_role('button', name='ข้อมูลบนเครื่อง').press('Enter')
    assert root.get_by_role('button', name='สำรองเป็นไฟล์ JSON').is_visible()
    assert root.get_by_role('button', name='เลือกไฟล์สำรอง (.json)').is_disabled()
    root.get_by_role('button', name='‹ กลับ').click()
    assert amount.inner_text() == expected
    page.click('#tab-btn-today')
    assert page.evaluate('''() => document.querySelector('#life-fonts').disabled &&
        !document.body.classList.contains('life-open') &&
        getComputedStyle(document.body).backgroundColor === 'rgb(13, 20, 17)' ''')
    assert not errors, errors
    ctx.close()
    print('PASS 5: 216 currency/viewport/font/theme cases, Free blur, history, settings and reconciliation')


def emerald_motion(browser, url):
    ctx, page, errors = open_life_page(browser, url, width=360, plus=True)
    root = page.locator('#vroomi-life')
    arc = root.locator('.l-darc').first
    assert not root.locator('.l-blur').count()
    assert arc.get_attribute('tabindex') == '0'
    assert arc.evaluate("e => getComputedStyle(e).transitionDuration") == '0.24s'
    normal = arc.get_attribute('d')
    assert arc.get_attribute('stroke') == 'none'
    arc.press('Enter')
    assert arc.get_attribute('d') != normal
    assert '100%' in root.locator('.l-dcen').inner_text()
    arc.press('Space')
    assert arc.get_attribute('d') == normal
    root.get_by_role('tab', name='จดรายจ่าย').click()

    # Freeze only the frame queue after startup. Real form submission still uses Web Locks.
    page.evaluate("""() => {
        const q = new Map(), root = document.querySelector('#vroomi-life');
        let id = 0, cancelled = 0;
        performance.now = () => 1000;
        window.requestAnimationFrame = cb => { q.set(++id, cb); return id; };
        window.cancelAnimationFrame = key => { if (q.delete(key)) cancelled++; };
        window.readFrame = ms => {
            if (ms != null) {
                const callbacks = Array.from(q.values());
                q.clear();
                for (const cb of callbacks) cb(1000 + ms);
            }
            return [root.querySelector('.life-amount')?.textContent,
                    root.querySelectorAll('.l-fil')[1]?.style.width, q.size, cancelled];
        };
        window.spend = () => new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(Error('Expense form did not save')), 5000);
            const form = root.querySelector('form');
            form.querySelector('input[inputmode="decimal"]').value = '500';
            const observer = new MutationObserver(() => {
                if (!form.isConnected) { clearTimeout(timeout); observer.disconnect(); resolve(readFrame()); }
            });
            observer.observe(root, {childList:true, subtree:true});
            form.requestSubmit();
        });
    }""")
    assert page.evaluate('spend()')[:3] == ['-฿1,600', '20%', 1]
    assert page.evaluate('readFrame(120)')[:3] == ['-฿2,037.50', '28.75%', 1]
    assert page.evaluate('readFrame(240)')[:3] == ['-฿2,100', '30%', 0]
    assert page.evaluate('spend()')[:3] == ['-฿2,100', '30%', 1]
    rerender = """() => { document.querySelector('.l-seg [aria-selected=true]').click(); return readFrame(); }"""
    assert page.evaluate(rerender) == ['-฿2,600', '40%', 0, 1]
    assert page.evaluate(rerender) == ['-฿2,600', '40%', 0, 1]
    assert page.evaluate('spend()')[:3] == ['-฿2,600', '40%', 1]
    assert page.evaluate("() => { document.querySelector('#tab-btn-today').click(); return readFrame(0); }")[2:] == [0, 2]
    assert page.evaluate("() => { document.querySelector('#tab-btn-life').click(); return readFrame(0); }")[:3] == ['-฿3,100', '50%', 0]
    assert page.evaluate('spend()')[2] == 1
    page.evaluate("document.body.classList.add('dark-mode','eye-shield-on')")
    assert page.evaluate('readFrame(120)')[:3] == ['-฿3,537.50', '58.75%', 1]
    assert page.evaluate('readFrame(240)')[:3] == ['-฿3,600', '60%', 0]
    assert page.evaluate('spend()')[:3] == ['-฿3,600', '60%', 1]
    assert arc.evaluate("e => getComputedStyle(e).transitionDuration") == '0.24s'
    page.emulate_media(reduced_motion='reduce')
    assert page.evaluate('readFrame(60)')[:3] == ['-฿4,100', '70%', 0]
    assert arc.evaluate("e => getComputedStyle(e).transitionDuration") == '0s'
    page.evaluate("document.body.classList.remove('eye-shield-on')")
    assert page.evaluate('spend()')[:3] == ['-฿4,600', '80%', 0]
    assert arc.evaluate("e => getComputedStyle(e).transitionDuration") == '0s'
    assert not errors, errors
    ctx.close()
    print('PASS 6: Plus donut keyboard, 240ms easing, prior bars, cancellation, Eye Shield and reduced motion')


def compact_rows(browser, url):
    ctx, page, errors = open_life_page(browser, url, width=320, plus=True, reduced_motion='reduce')
    root = page.locator('#vroomi-life')
    row = root.locator('.item-row')
    check = row.locator('.l-chk')
    edit = row.locator('.l-edit')
    assert edit.locator('svg').count() == 1
    assert row.locator('.l-pill').inner_text() == 'รอจ่าย'
    edit.press('Enter')
    assert root.get_by_role('heading', name='แก้ไขบิล').is_visible()
    root.get_by_role('button', name='ยกเลิก', exact=True).click()
    check.tap()
    row.locator('[aria-pressed=true]').wait_for()
    assert row.locator('.l-pill').inner_text() == 'จ่ายแล้ว'
    edit.tap()
    assert root.get_by_role('button', name='แก้ไขรายละเอียดบิลประจำ').is_visible()
    root.get_by_role('button', name='ยกเลิก', exact=True).click()
    check.press('Space')
    root.get_by_role('button', name='ยืนยันยกเลิกการจ่าย').click()
    row.locator('[aria-pressed=false]').wait_for()
    row.get_by_role('button', name='จ่ายระบุยอด').tap()
    root.get_by_label('ยอดจ่ายจริง (บาท)').fill('3500.92')
    root.get_by_role('button', name='ยืนยันจ่ายแล้ว').click()
    assert row.locator('.l-value strong').inner_text() == '฿3,500.92'
    root.get_by_role('tab', name='รายได้หลายทาง').click()
    assert row.locator('.l-desc strong').inner_text() == 'เงินเดือน'
    edit.tap()
    assert root.get_by_role('heading', name='แก้ไขรายการ').is_visible()
    root.get_by_role('button', name='ยกเลิก', exact=True).click()
    assert row.get_by_role('button', name='ลบ', exact=True).is_visible()

    # Stress the actual chart, not just the cash counter. Values are integer satang.
    page.evaluate("""() => {
        const key = 'vroomi_life_v1:legacy', data = JSON.parse(localStorage.getItem(key));
        data.entries.find(e => e.kind === 'expense').amount = 123456789;
        data.entries.find(e => e.kind === 'payment').amount = 123456789;
        localStorage.setItem(key, JSON.stringify(data));
    }""")
    page.reload()
    page.click('#tab-btn-life')
    root.locator('.l-donut').wait_for()
    assert row.locator('.l-value strong').inner_text() == '฿1,234,567.89'
    assert root.locator('.l-dcen b').inner_text() == '฿2,469,135.78'
    assert root.locator('.l-plus .l-split').is_visible()
    legend = root.locator('.leg-row')
    assert legend.count() == 2  # Only categories with actual spending.
    legend.nth(1).tap()
    assert root.locator('.l-dcen b').inner_text() == '฿1,234,567.89'
    assert legend.nth(1).get_attribute('aria-pressed') == 'true'
    legend.nth(1).press('Enter')
    assert root.locator('.l-dcen b').inner_text() == '฿2,469,135.78'
    for width in (320, 360, 390, 430):
        page.set_viewport_size({'width': width, 'height': 800})
        issues = root.evaluate("""root => {
            const bad = [], q = s => root.querySelector(s).getBoundingClientRect();
            for (const large of [true, false]) for (const mode of ['light','dark','shield']) {
                document.documentElement.classList.toggle('vroomi-font-lg', large);
                document.body.classList.toggle('dark-mode', mode !== 'light');
                document.body.classList.toggle('eye-shield-on', mode === 'shield');
                const donut = q('.l-donut'), legend = q('.l-legend');
                const dots = Array.from(root.querySelectorAll('.leg-row .l-dot'), e => getComputedStyle(e).backgroundColor);
                const expected = ['rgb(48, 176, 135)','rgb(222, 182, 104)'];
                const arcs = Array.from(root.querySelectorAll('.l-darc'), e => {
                    const stops = document.getElementById(e.getAttribute('fill').split('#')[1].split(')')[0]).children;
                    return getComputedStyle(stops[1]).stopColor;
                });
                if (dots.join() !== expected.slice(0,2).join() || arcs.join() !== dots.join()) bad.push('donut palette');
                if (donut.width !== 120 || donut.right > legend.left || donut.top > legend.bottom || donut.bottom < legend.top)
                    bad.push('donut beside legend');
                if (document.documentElement.scrollWidth > innerWidth) bad.push('overflow');
                for (const e of root.querySelectorAll('.item-row button,.item-row strong,.leg-row,.leg-row span,.l-dcen b')) {
                    const r = e.getBoundingClientRect();
                    if (r.left < 0 || r.right > innerWidth || e.scrollWidth > e.clientWidth + 1 ||
                        (e.matches('button') && (r.height < 44 || r.width < 44)))
                        bad.push([mode,large,e.textContent,r.width,e.scrollWidth]);
                }
            }
            return bad;
        }""")
        assert not issues, (width, issues)
    assert not errors, errors
    ctx.close()
    print('PASS 7: Compact rows, pay/undo/edit, custom payment and horizontal Plus chart with million-baht amounts')


def profit_chart(browser, url):
    # A cross-year week, two shifts on one day, a loss, gaps, and a future record.
    rows = [('2026-06-30', 999), ('2026-07-01', 1234567.89), ('2026-09-30', -58.07),
            ('2026-12-27', 4.70), ('2026-12-28', 120.54), ('2026-12-28', 29.47),
            ('2026-12-30', -50.05), ('2026-12-31', 990.90), ('2027-01-01', 200),
            ('2027-01-03', 699.95), ('2027-01-04', 270)]
    logs = [dict(SYNTHETIC_LOGS[0], id=i, isoDate=d, cashFlow=n+10, wearCost=10,
                 payout=n+110, net=n) for i, (d, n) in enumerate(rows, 1)]
    ctx, page, errors = open_life_page(browser, url, width=320, today='2027-01-03', logs=logs)
    root = page.locator('#vroomi-life')
    chart = root.locator('.l-hero + .l-hft + .l-profit')
    bars = chart.locator('.bar-chart .bar-col')
    tooltip = chart.locator('.chart-tooltip')
    week, month = [chart.get_by_role('button', name=t, exact=True) for t in ('สัปดาห์', 'เดือน')]
    initial = page.evaluate('Object.entries(localStorage).sort()')
    hero = root.locator('.life-amount').inner_text()
    assert chart.locator('h2').inner_text() == 'กำไรขับรถสุทธิ'
    assert chart.locator('.l-sub').inner_text() == 'แตะแท่งกราฟเพื่อดูยอดจริง'
    assert bars.count() == 7 and root.locator('.l-blur').count() == 1
    assert week.get_attribute('aria-pressed') == 'true'

    def check(index, date, amount):
        assert bars.nth(index).get_attribute('aria-pressed') == 'true'
        assert chart.locator('.bar-col[aria-pressed=true]').count() == 1
        assert date in tooltip.locator('span').inner_text(), tooltip.inner_text()
        assert tooltip.locator('strong').inner_text() == amount, tooltip.inner_text()

    check(6, 'วันนี้', '+฿699.95')
    assert chart.locator('.l-period-total').inner_text() == 'รวม 7 วัน: +฿1,990.81'
    assert bars.nth(1).locator('.bar-fill').evaluate("e => e.style.height") == '12%'
    for i, date, value in [(0, '28 ธ.ค. 2569', '+฿150.01'), (1, '29 ธ.ค.', '฿0'),
                           (2, '30 ธ.ค.', '-฿50.05'), (4, '1 ม.ค. 2570', '+฿200')]:
        bars.nth(i).tap()
        check(i, date, value)
    page.evaluate("document.body.classList.remove('dark-mode','eye-shield-on')")
    def observe_motion(page):
        page.evaluate("""() => {
            window.motion = [];
            for (const type of ['transitionrun', 'animationstart']) {
                document.addEventListener(type, e => {
                    if (!e.target.matches('.bar-fill')) return;
                    const style = getComputedStyle(e.target);
                    if (e.propertyName === 'height') motion.push(['height', style.transitionDuration, style.transitionTimingFunction]);
                    if (e.animationName === 'lBarRise') motion.push(['rise', style.animationDuration, style.animationTimingFunction]);
                });
            }
        }""")

    def animated_tap(page, control):
        page.evaluate("motion.length = 0")
        control.tap()
        plot = page.locator('.bar-chart.l-rise')
        delays = plot.locator('.bar-fill').evaluate_all("""els => els.map(e => {
            const css = getComputedStyle(e);
            return [css.animationName, Math.round(parseFloat(css.animationDelay) * 1000)];
        })""")
        count = page.locator('.l-profit .bar-col').count()
        assert count in (6, 7) and delays == [['lBarRise', i * 15] for i in range(count)], delays
        page.wait_for_function('n => motion.length >= n', arg=count, timeout=2000)
        assert page.evaluate('motion') == [['rise', '0.32s', 'cubic-bezier(0.22, 1, 0.36, 1)']] * count

    observe_motion(page)
    animated_tap(page, month)
    check(5, 'มกราคม 2570', '+฿899.95')
    assert chart.locator('.bar-col > span:last-child').all_inner_texts() == [
        'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.', 'ม.ค.']
    total = chart.locator('.l-period-total')
    assert total.inner_text() == 'รวม 6 เดือน: +฿1,937.44'
    bars.nth(4).press('Enter')
    check(4, 'ธันวาคม 2569', '+฿1,095.56')
    bars.nth(1).press('Space')
    check(1, 'กันยายน 2569', '-฿58.07')
    bars.nth(2).tap()
    check(2, 'ตุลาคม 2569', '฿0')
    assert bars.nth(2).evaluate('''b => [b.firstChild, b.lastChild].every(e => getComputedStyle(e).boxShadow !== 'none')''')
    older = chart.get_by_role('button', name='6 เดือนก่อน', exact=True)
    newer = chart.get_by_role('button', name='6 เดือนถัดไป', exact=True)
    assert newer.is_disabled()
    animated_tap(page, older)
    check(5, 'กรกฎาคม 2569', '+฿1,234,567.89')
    assert total.inner_text() == 'รวม 6 เดือน: +฿1,235,566.89'
    animated_tap(page, older)
    assert total.inner_text() == 'รวม 6 เดือน: ฿0'
    animated_tap(page, newer)
    animated_tap(page, newer)
    assert newer.is_disabled() and bars.count() == 6
    check(5, 'มกราคม 2570', '+฿899.95')
    for width in (320, 360, 390, 430):
        page.set_viewport_size({'width': width, 'height': 840})
        page.evaluate("document.documentElement.classList.add('vroomi-font-lg')")
        for mode in ('light', 'dark', 'shield'):
            result = chart.evaluate("""(el, mode) => {
                document.body.classList.toggle('dark-mode', mode !== 'light');
                document.body.classList.toggle('eye-shield-on', mode === 'shield');
                const active = el.querySelector('[aria-pressed=true] .bar-fill');
                const rects = [...el.querySelectorAll('.bar-col')].map(e => e.getBoundingClientRect());
                return [getComputedStyle(active).backgroundImage, getComputedStyle(active).transitionDuration,
                    rects.every((r,i) => r.width >= 44 && r.left >= 0 && r.right <= innerWidth &&
                        (!i || r.left >= rects[i-1].right)),
                    el.querySelector('.chart-tooltip').scrollWidth <= el.querySelector('.chart-tooltip').clientWidth,
                    document.documentElement.scrollWidth <= innerWidth];
            }""", mode)
            assert all(result[2:]), (width, mode, result)
            assert ('rgb(36, 120, 81)' if mode == 'light' else 'rgb(114, 209, 162)') in result[0]
            assert result[1] == '0s'
    page.evaluate("document.body.classList.remove('eye-shield-on')")
    animated_tap(page, week)
    animated_tap(page, month)
    page.evaluate("document.body.classList.add('eye-shield-on')")
    animated_tap(page, week)
    animated_tap(page, month)
    animated_tap(page, week)
    check(6, 'วันนี้', '+฿699.95')
    assert chart.locator('.l-period-total').inner_text() == 'รวม 7 วัน: +฿1,990.81'
    page.emulate_media(reduced_motion='reduce')
    page.evaluate("motion.length = 0")
    month.press('Enter')
    assert bars.first.locator('.bar-fill').evaluate("e => getComputedStyle(e).animationName") == 'none'
    assert not chart.locator('.l-rise').count()
    page.evaluate("document.body.classList.remove('eye-shield-on')")
    check(5, 'มกราคม 2570', '+฿899.95')
    assert bars.first.locator('.bar-fill').evaluate("e => getComputedStyle(e).transitionDuration") == '0s'
    root.get_by_role('button', name='เดือนก่อน', exact=True).tap()
    check(5, 'ธันวาคม 2569', '+฿1,095.56')
    assert chart.locator('.l-week').is_visible() and newer.is_disabled()
    assert chart.locator('.bar-col > span:last-child').all_inner_texts()[-1] == 'ธ.ค.'
    bars.first.tap()
    root.get_by_role('button', name='กลับเดือนนี้').tap()
    check(5, 'มกราคม 2570', '+฿899.95')
    assert root.locator('.life-amount').inner_text() == hero
    assert page.evaluate('motion') == []
    assert page.evaluate('Object.entries(localStorage).sort()') == initial
    assert not errors, errors
    ctx.close()

    # Tuesday in Bangkok: even a future record must remain an empty placeholder.
    future = dict(SYNTHETIC_LOGS[0], isoDate='2026-12-23')
    ctx, page, errors = open_life_page(browser, url, today='2026-12-22', logs=[future])
    chart = page.locator('.l-profit')
    bars = chart.locator('.bar-col')
    assert chart.locator('.bar-col > span:last-child').all_inner_texts() == ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.']
    assert chart.locator('.chart-tooltip span').inner_text() == 'วันนี้ (อ. 22 ธ.ค.)'
    assert bars.nth(1).get_attribute('aria-current') == 'date'
    assert bars.nth(1).get_attribute('aria-pressed') == 'true'
    assert bars.first.is_enabled() and bars.nth(1).is_enabled()
    for i in range(2, 7):
        future_bar = bars.nth(i)
        assert future_bar.is_disabled() and '฿' not in future_bar.get_attribute('aria-label')
        assert future_bar.locator('.bar-fill').evaluate('e => e.style.height') == '0%'
    bars.first.tap()
    assert chart.locator('.chart-tooltip span').inner_text() == '21 ธ.ค. 2569'
    chart.locator('.seg-mini button').last.tap()
    assert chart.locator('.bar-col:disabled').count() == 0
    chart.locator('.seg-mini button').first.tap()
    assert bars.nth(1).get_attribute('aria-pressed') == 'true'
    back = chart.get_by_role('button', name='สัปดาห์ก่อน', exact=True)
    forward = chart.get_by_role('button', name='สัปดาห์ถัดไป', exact=True)
    span = chart.locator('.l-week span')
    assert forward.is_disabled() and span.inner_text() == '21–27 ธ.ค.'
    page.evaluate("document.body.classList.remove('dark-mode','eye-shield-on')")
    observe_motion(page)
    animated_tap(page, back)
    assert forward.is_enabled() and span.inner_text() == '14–20 ธ.ค.'
    assert chart.locator('.bar-col:disabled').count() == 0
    page.wait_for_timeout(350)
    animated_tap(page, forward)
    assert forward.is_disabled() and bars.nth(1).get_attribute('aria-pressed') == 'true'
    animated_tap(page, page.get_by_role('button', name='เดือนก่อน', exact=True))
    assert span.inner_text() == '30 พ.ย.–6 ธ.ค.'
    assert chart.locator('.chart-tooltip span').inner_text() == '30 พ.ย. 2569'
    animated_tap(page, back)
    assert span.inner_text() == '23–29 พ.ย.'
    animated_tap(page, back)
    assert span.inner_text() == '16–22 พ.ย.'
    animated_tap(page, page.get_by_role('button', name='กลับเดือนนี้'))
    assert span.inner_text() == '21–27 ธ.ค.' and forward.is_disabled()
    assert chart.locator('.chart-tooltip span').inner_text() == 'วันนี้ (อ. 22 ธ.ค.)'
    assert not errors, errors
    ctx.close()

    # Day 31 must not cause February to roll into March.
    ctx, page, errors = open_life_page(browser, url, today='2027-03-31', logs=[], plus=True)
    page.locator('.seg-mini button').last.tap()
    assert page.locator('.bar-col > span:last-child').all_inner_texts()[-3:] == ['ม.ค.', 'ก.พ.', 'มี.ค.']
    assert page.locator('.chart-tooltip strong').inner_text() == '฿0'
    assert page.locator('.bar-fill').evaluate_all("els => els.length === 6 && els.every(e => e.style.height === '12%')")
    assert not errors, errors
    ctx.close()
    ctx, page, errors = open_life_page(browser, url, seed=False, plus=True, width=320)
    card = page.locator('.l-plus')
    assert 'ยังไม่มีรายจ่าย' in card.locator('.l-fact').inner_text()
    assert card.locator('.l-darc').count() == 0
    card.locator('.l-switch button').last.tap()
    assert 'ยังไม่มีเงินเข้า' in card.locator('.l-fact').inner_text()
    assert card.locator('.leg-row span:last-child').all_inner_texts() == ['฿0', '฿0', '฿0']
    assert 'NaN' not in card.inner_text() and 'Infinity' not in card.inner_text()
    assert not errors, errors
    ctx.close()
    print('PASS 9: Bangkok calendar week, future placeholders, monthly driver profit, signed satang, cross-year/month-end, touch, keyboard, motion and no writes')


def app_palette(browser, url):
    ctx, page, errors = open_life_page(browser, url, width=320, reduced_motion='reduce')
    ratios = []
    for mode in ('light', 'dark', 'shield'):
        page.evaluate("""mode => {
            document.body.classList.toggle('dark-mode', mode !== 'light');
            document.body.classList.toggle('eye-shield-on', mode === 'shield');
        }""", mode)
        for tab in ('today', 'history', 'tools', 'life'):
            page.click('#tab-btn-' + tab)
            page.wait_for_selector('#tab-btn-' + tab + '.active')
            page.wait_for_function("""() => [...document.querySelectorAll('header nav button,#btn-open-vehicle')]
                .every(e => !e.getAnimations().length)""")
            report = page.evaluate("""mode => {
                const css = s => getComputedStyle(document.querySelector(s)), body = css('body');
                const colors = [body.backgroundColor,css('#btn-open-vehicle').backgroundColor,
                    body.getPropertyValue('--bg-soft').trim(),css('header nav').backgroundColor,
                    body.color,css('#pill-eff-line').color];
                const expected = mode === 'light' ? 'rgb(248, 246, 240)' : 'rgb(13, 20, 17)';
                for (const el of [document.documentElement,document.body,document.querySelector('body > .max-w-md'),
                        document.querySelector('#vroomi-life')]) {
                    const style = getComputedStyle(el);
                    if (style.backgroundColor !== expected || style.backgroundImage !== 'none')
                        throw Error(el.tagName + ' ' + el.id + ' background: ' + style.background);
                }
                const active = css('header nav .liquid-indicator').backgroundColor;
                if (active !== colors[1]) throw Error('active tab surface: ' + active);
                const channel = v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4;
                const lum = rgb => rgb.match(/[0-9]+/g).slice(0,3).reduce((sum,c,i) => {
                    const v = mode === 'shield' ? c*.84 + [48,28,10][i]*.16 : +c;
                    return sum + [.2126,.7152,.0722][i]*channel(v/255);
                }, .05);
                const ratio = (a,b) => Math.max(lum(a),lum(b))/Math.min(lum(a),lum(b));
                const ratios = [ratio(colors[0],colors[4]),ratio(colors[1],colors[5]),
                    ratio(colors[0],colors[5]),ratio(colors[3],css('header nav button:not(.active)').color),
                    ratio(active,css('header nav .active').color)];
                return {colors, min:Math.min(...ratios), overflow:document.documentElement.scrollWidth > innerWidth};
            }""", mode)
            expected = (['rgb(248, 246, 240)', 'rgb(255, 255, 255)', '#F1EEE6', 'rgb(232, 228, 217)',
                         'rgb(21, 36, 28)', 'rgb(94, 110, 100)'] if mode == 'light' else
                        ['rgb(13, 20, 17)', 'rgb(21, 31, 26)', '#1C2923', 'rgb(34, 49, 42)',
                         'rgb(242, 246, 243)', 'rgb(159, 178, 167)'])
            ratios.append(report['min'])
            assert report['colors'] == expected and report['min'] >= 4.5 and not report['overflow'], (mode, tab, report)
    assert not errors, errors
    ctx.close()
    print(f'PASS 8: All four tabs, shared palette, minimum text/navigation contrast {min(ratios):.2f}:1 across three modes')


def main():
    server, url = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv('VROOMI_CHROME'))

            # 1. Full functional flow: button, 4 steps, swipe, reopen reset, focus trap, Escape, zero mutation
            ctx, page, errors = open_life_page(browser, url, width=375, height=812, seed=True)
            root = page.locator('#vroomi-life')

            # Never auto-opens
            assert root.locator('[role="dialog"]').count() == 0, 'Quick Guide must not auto-open'

            # Header button checks
            assert root.locator('h1.l-title').inner_text().replace('\n', ' ').strip() == '🌱 ชีวิต Beta'
            help_btn = root.locator('button.l-help')
            assert help_btn.inner_text().strip() == 'วิธีใช้'
            assert help_btn.locator('svg.l-hico').count() == 1
            hb = help_btn.bounding_box()
            assert hb['width'] >= 44 and hb['height'] >= 44, f'Touch target too small: {hb}'

            # Snapshot real balance & localStorage before guide
            before_balance = root.locator('.life-amount').inner_text()
            before_storage = page.evaluate("() => Object.entries(localStorage).sort()")

            # Open -> Step 1/4
            help_btn.click()
            dlg = root.locator('[role="dialog"]')
            dlg.wait_for()
            assert dlg.get_attribute('aria-modal') == 'true'
            assert dlg.locator('#l-qg-title').inner_text() == 'วิธีใช้สมุดชีวิต · 1/4'
            assert dlg.locator('.l-qg-dot').count() == 4
            assert dlg.locator('.l-qg-dot').nth(0).get_attribute('aria-current') == 'step'
            assert dlg.get_by_role('button', name='ย้อนกลับ').is_disabled()
            assert dlg.get_by_role('button', name='ถัดไป →').is_visible()

            s1 = dlg.inner_text()
            for expected in [
                'ตัวอย่าง',
                'มีเงินอยู่ ทำไมยังติดลบ?',
                'เงินที่มี', '฿3,000',
                'บิลที่ต้องกันไว้', '฿3,500',
                'เป้าออมที่ยังขาด', '฿500',
                'ยังขาดอีก', '−฿1,000',
                'Vroomi ช่วยกันเงินไว้จ่ายบิลและเก็บออมตามเป้า ถ้ายอดติดลบ แปลว่ายังหาเงินไม่ครบตามแผนเดือนนี้',
                'เงินยังอยู่ในมือ แต่มีส่วนที่ต้องเก็บไว้ใช้แล้วนะ',
            ]:
                assert expected in s1, f'Missing Step 1 copy: {expected}'
            assert 'กันไว้ = บิล' not in s1, 'Must not hardcode reserve formula'

            # Step 2/4 via Next button
            dlg.get_by_role('button', name='ถัดไป →').click()
            assert dlg.locator('#l-qg-title').inner_text() == 'วิธีใช้สมุดชีวิต · 2/4'
            assert not dlg.get_by_role('button', name='ย้อนกลับ').is_disabled()
            s2 = dlg.inner_text()
            for expected in [
                'ตัวอย่าง',
                'จดตรงไหน เงินถึงไม่หักซ้ำ?',
                '🚗 จดวันนี้', 'ค่าน้ำมัน', 'ค่างวดรถที่หักแล้ว', 'ค่าดูแลรถ',
                '🌱 ชีวิต', 'ค่าเช่าห้อง', 'ค่ากินอยู่ส่วนตัว', 'ผ่อนประกันส่วนตัว',
                'เงินก้อนเดียว จดแค่ครั้งเดียว',
                'กำไรจากการขับรถส่งมาหน้าชีวิตให้อัตโนมัติแล้ว จดเพิ่มเฉพาะค่าใช้จ่ายส่วนตัวที่ยังไม่เคยหัก',
                'ค่าข้าวระหว่างวิ่ง ถ้าจดในหน้าแรกแล้ว ไม่ต้องจดที่นี่อีก',
            ]:
                assert expected in s2, f'Missing Step 2 copy: {expected}'

            # Step 3/4 via Next button
            dlg.get_by_role('button', name='ถัดไป →').click()
            assert dlg.locator('#l-qg-title').inner_text() == 'วิธีใช้สมุดชีวิต · 3/4'
            assert dlg.locator('.l-qg-bars .l-trk').count() == 4
            s3 = dlg.inner_text()
            for expected in [
                'ตัวอย่าง',
                'หลอดงบขยับยังไง?',
                'ที่พัก', '฿3,000/3,000 (100%)',
                'ค่ากินอยู่', '฿1,500/5,000 (30%)',
                'น้ำไฟเน็ต', '฿400/1,000 (40%)',
                'เงินออมเป้าหมาย', '฿500/2,000 (25%)',
                'ตั้งเป้าออม ≠ ออมแล้ว',
                'งบมาจากหน้าวางแผนเป้าหมายชีวิต เมื่อจดรายจ่ายหรือจ่ายบิล หลอดหมวดนั้นจะเพิ่มขึ้น ส่วนเงินออมต้องจดเมื่อเก็บเงินจริง',
                'เก็บเงินแล้ว กด จดรายจ่าย → + 🐷 ออมเงิน เพื่อให้หลอดออมขยับ',
            ]:
                assert expected in s3, f'Missing Step 3 copy: {expected}'

            # Step 4/4 via touch swipe left
            dispatch_swipe(page, '.l-qg-body', -90)
            assert dlg.locator('#l-qg-title').inner_text() == 'วิธีใช้สมุดชีวิต · 4/4'
            assert dlg.get_by_role('button', name='เข้าใจแล้ว ✓').is_visible()
            s4 = dlg.inner_text()
            for expected in [
                'ตัวอย่าง',
                'ใช้ทุกวัน ง่ายแค่นี้',
                '🚗 หลังเลิกวิ่ง', 'จดยอดหน้าแรก กำไรเข้าชีวิตอัตโนมัติ',
                '☀️ ระหว่างวัน', 'กดจดรายจ่ายส่วนตัว',
                '🧾 วันบิลออก', 'เพิ่มบิลจริง จ่ายแล้วกดยืนยันจ่ายแล้ว',
                '💰 เงินเดือนเข้า', 'กดรายได้หลายทางแล้วบันทึกรับแล้ว',
                '🌱 วันที่เก็บเงิน', 'กดออมเงินตามยอดจริง',
                'จดตามจังหวะชีวิต แล้วเปิดดูว่าวันนี้ยังใช้เงินได้อีกเท่าไร',
                'สร้างบิลไว้แล้ว ให้กดจ่ายที่บิลเดิม ไม่ต้องจดรายจ่ายซ้ำ',
            ]:
                assert expected in s4, f'Missing Step 4 copy: {expected}'

            # Touch swipe right -> back to Step 3/4
            dispatch_swipe(page, '.l-qg-body', 90)
            assert dlg.locator('#l-qg-title').inner_text() == 'วิธีใช้สมุดชีวิต · 3/4'

            # Back button -> Step 2/4
            dlg.get_by_role('button', name='ย้อนกลับ').click()
            assert dlg.locator('#l-qg-title').inner_text() == 'วิธีใช้สมุดชีวิต · 2/4'

            # Jump to Step 4 and close with เข้าใจแล้ว ✓
            dlg.locator('.l-qg-dot').nth(3).click()
            assert dlg.locator('#l-qg-title').inner_text() == 'วิธีใช้สมุดชีวิต · 4/4'
            dlg.get_by_role('button', name='เข้าใจแล้ว ✓').click()
            assert root.locator('[role="dialog"]').count() == 0
            assert page.evaluate("() => document.activeElement?.classList.contains('l-help')") is True

            # Reopen always starts at Step 1/4
            help_btn.click()
            dlg.wait_for()
            assert dlg.locator('#l-qg-title').inner_text() == 'วิธีใช้สมุดชีวิต · 1/4'

            # Focus trap: Tab cycles inside dialog & Shift+Tab wraps to last
            for _ in range(12):
                page.keyboard.press('Tab')
                assert page.evaluate("() => Boolean(document.querySelector('.l-qg')?.contains(document.activeElement))") is True
            page.evaluate("() => document.querySelector('.l-qg-cls').focus()")
            page.keyboard.press('Shift+Tab')
            assert page.evaluate("() => document.activeElement?.textContent === 'ถัดไป →'") is True

            # Escape closes and restores focus to ? วิธีใช้
            page.keyboard.press('Escape')
            assert root.locator('[role="dialog"]').count() == 0
            assert page.evaluate("() => document.body.classList.contains('l-qg-lock')") is False
            assert page.evaluate("() => document.activeElement?.classList.contains('l-help')") is True

            # Real balances and localStorage untouched (no new keys!)
            assert root.locator('.life-amount').inner_text() == before_balance
            assert page.evaluate("() => Object.entries(localStorage).sort()") == before_storage
            assert not errors, errors
            ctx.close()
            print('PASS 1: Quick Guide 4 steps, swipe, focus trap, Escape, reopen reset, zero mutation')

            # 2. All 4 Anti-Double-Count Micro-copy hints + typography & 2-line fit at 320px
            ctx, page, errors = open_life_page(browser, url, width=320, height=700, seed=True)
            root = page.locator('#vroomi-life')

            def check_hint(text, expect_pb=False, hero_footer=False):
                loc = root.locator('.l-hint', has_text=text)
                assert loc.count() == 1, f'Expected hint: {text}'
                assert loc.locator('svg.l-iico').count() == 1, f'Missing info icon for: {text}'
                metrics = loc.evaluate("""el => {
                    const cs = getComputedStyle(el);
                    const fs = parseFloat(cs.fontSize);
                    const lh = parseFloat(cs.lineHeight);
                    const pb = parseFloat(cs.paddingBottom);
                    const r = el.getBoundingClientRect();
                    return { fs, lh, pb, h: r.height - pb, right: r.right, iw: window.innerWidth };
                }""")
                if hero_footer:
                    assert metrics['fs'] == 11, metrics
                else:
                    assert 12.0 <= metrics['fs'] <= 13.5, f'Font size out of 12-13px range: {metrics}'
                assert metrics['h'] <= metrics['lh'] * 2.35, f'Wrapped beyond 2 lines at 320px: {text} -> {metrics}'
                assert metrics['right'] <= metrics['iw'] + 1, f'Hint overflow at 320px: {metrics}'
                if expect_pb:
                    assert 6.0 <= metrics['pb'] <= 8.5, f'P3-01 spacing out of 6-8px range: {metrics}'
                else:
                    assert metrics['pb'] == 0, f'Non-expense hint must not have extra bottom padding: {text} -> {metrics}'

            check_hint('เงินที่เตรียมไว้จ่ายบิลและออมให้ถึงเป้า', hero_footer=True)
            check_hint('เก็บเงินจริงแล้ว กด + ออมเงิน')
            check_hint('เพิ่มเฉพาะบิลส่วนตัวที่ยังไม่ได้หักในหน้าจดวันนี้')
            root.get_by_role('tab', name='จดรายจ่าย', exact=True).click()
            check_hint('จดเฉพาะยอดที่ยังไม่ได้หักในจดวันนี้หรือบิลจริง', expect_pb=True)

            # P3-02: Inline SVG pencil on ปรับยอด and sparkle on Life Insight · Plus (no ✎ or ✦)
            p302 = root.evaluate("""node => {
                const rec = node.querySelector('.l-rec');
                const pb = node.querySelector('.l-pb');
                const gold = node.querySelector('.l-gold');
                const checkIcon = (parent, cls) => {
                    const svg = parent?.querySelector('svg.' + cls);
                    if (!svg) return { ok: false, reason: 'missing ' + cls };
                    const r = svg.getBoundingClientRect();
                    const cs = getComputedStyle(svg);
                    const pcs = getComputedStyle(parent);
                    const pr = parent.getBoundingClientRect();
                    return {
                        ok: true,
                        ariaHidden: svg.getAttribute('aria-hidden'),
                        w: r.width, h: r.height,
                        shrink: cs.flexShrink,
                        align: pcs.alignItems,
                        display: pcs.display,
                        centered: Math.abs((r.top + r.height / 2) - (pr.top + pr.height / 2)) <= 3,
                        text: parent.innerText.trim()
                    };
                };
                return {
                    rec: checkIcon(rec, 'l-pico'),
                    pb: checkIcon(pb, 'l-sico'),
                    gold: checkIcon(gold, 'l-sico'),
                    hasOldGlyphs: /[✎✦]/.test(node.innerText)
                };
            }""")
            assert p302['hasOldGlyphs'] is False, f'Found legacy ✎/✦ glyphs: {p302}'
            for key in ('rec', 'pb', 'gold'):
                info = p302[key]
                assert info['ok'] and info['ariaHidden'] == 'true', f'P3-02 {key} invalid: {info}'
                assert 14 <= info['w'] <= 16 and 14 <= info['h'] <= 16, f'P3-02 {key} size out of 14-16px: {info}'
                assert info['shrink'] == '0' and info['align'] == 'center' and info['centered'], f'P3-02 {key} alignment invalid: {info}'
            assert not errors, errors
            ctx.close()
            print('PASS 2: All 4 micro-copy hints + P3-01 scoped spacing + P3-02 SVG pencil/sparkle verified')

            # 3. Viewport matrix (320, 360, 390, 430) x Themes (Light, Dark, Eye Shield) x reduced motion
            for width in [320, 360, 390, 430]:
                ctx, page, errors = open_life_page(browser, url, width=width, height=740, seed=True)
                root = page.locator('#vroomi-life')
                for mode in ['light', 'dark', 'eye-shield']:
                    page.evaluate(
                        """m => {
                            document.body.classList.toggle('dark-mode', m !== 'light');
                            document.body.classList.toggle('eye-shield-on', m === 'eye-shield');
                        }""",
                        mode
                    )
                    assert page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth"), f'Main overflow {width}/{mode}'
                    root.locator('button.l-help').click()
                    dlg = root.locator('[role="dialog"]')
                    dlg.wait_for()
                    # Measure after the sheet settles; fractional translateY can distort a 44px DOMRect.
                    dlg.evaluate("el => Promise.all(el.getAnimations().map(a => a.finished)).then(() => true)")
                    for step in range(4):
                        box = dlg.bounding_box()
                        assert box['height'] <= 740 * 0.85 + 2, f'Sheet exceeds 85dvh at {width}/{mode} step {step+1}: {box}'
                        assert page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth"), f'Sheet overflow {width}/{mode} step {step+1}'
                        issues = dlg.evaluate("""node => {
                            const bad = [];
                            for (const b of node.querySelectorAll('button')) {
                                const r = b.getBoundingClientRect();
                                if (r.width < 44 || r.height < 44 || r.left < -1 || r.right > window.innerWidth + 1) {
                                    bad.push(b.textContent.trim() + ':' + r.width + 'x' + r.height);
                                }
                            }
                            return bad;
                        }""")
                        assert issues == [], f'Touch/clip issues at {width}/{mode} step {step+1}: {issues}'
                        if mode == 'eye-shield':
                            anim = dlg.evaluate("el => getComputedStyle(el).animationName")
                            assert anim == 'lQgUp', f'Eye Shield must preserve the sheet animation, got {anim}'
                            shield_ok = page.evaluate("""() => {
                                const sh = document.getElementById('vroomi-night-shield');
                                const ov = document.querySelector('.l-qg-ov');
                                return sh && ov && Number(getComputedStyle(sh).zIndex) > Number(getComputedStyle(ov).zIndex) && getComputedStyle(sh).pointerEvents === 'none';
                            }""")
                            assert shield_ok, 'Eye shield overlay must sit above sheet without blocking clicks'
                        if step < 3:
                            dlg.get_by_role('button', name='ถัดไป →').click()
                    dlg.get_by_role('button', name='เข้าใจแล้ว ✓').click()
                assert not errors, errors
                ctx.close()
            print('PASS 3: Zero overflow, <=85dvh, >=44px targets across 320-430px and Light/Dark/Eye Shield')

            # 4. Font scale 118% (vroomi-font-lg) + prefers-reduced-motion check at 360px
            ctx, page, errors = open_life_page(browser, url, width=360, height=740, seed=True, reduced_motion='reduce')
            page.evaluate("() => document.documentElement.classList.add('vroomi-font-lg')")
            root = page.locator('#vroomi-life')
            assert page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth")
            root.locator('button.l-help').click()
            dlg = root.locator('[role="dialog"]')
            dlg.wait_for()
            assert dlg.evaluate("el => getComputedStyle(el).animationName") == 'none'
            for step in range(4):
                assert page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth"), f'118% font overflow step {step+1}'
                if step < 3:
                    dlg.get_by_role('button', name='ถัดไป →').click()
            dlg.get_by_role('button', name='เข้าใจแล้ว ✓').click()
            assert not errors, errors
            ctx.close()
            print('PASS 4: 118% font scale + prefers-reduced-motion verified with 0 overflow and 0 CSP errors')

            emerald_matrix(browser, url)
            emerald_motion(browser, url)
            compact_rows(browser, url)
            app_palette(browser, url)
            profit_chart(browser, url)
            browser.close()
    finally:
        server.shutdown()


if __name__ == '__main__':
    main()
