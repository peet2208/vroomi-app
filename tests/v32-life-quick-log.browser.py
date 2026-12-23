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
            'kind': 'salary', 'name': 'เงินเดือน', 'amount': 1000000, 'date': '2026-12-05',
            'note': '', 'category': '', 'bill': '', 'month': '', 'planned': 0
        },
        {
            'id': '44444444-4444-4444-8444-444444444444', 'created': 1765780000002, 'updated': 1765780000002,
            'kind': 'expense', 'name': 'ค่าข้าวเดิม', 'amount': 100000, 'date': '2026-12-10',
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
                body = json.dumps({'configured': False, 'loggedIn': False, 'trial': {'qr': '', 'line': 'https://lin.ee/759yQP1'}}).encode()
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


def open_life_page(browser, url, width=375, height=812, reduced_motion='no-preference', plus=False, speech_mode='mock'):
    ctx = browser.new_context(
        viewport={'width': width, 'height': height},
        service_workers='block',
        reduced_motion=reduced_motion,
        has_touch=True,
        timezone_id='Asia/Bangkok'
    )
    ctx.route('**/*', lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    page.on('dialog', lambda d: (errors.append('unexpected dialog'), d.dismiss()))
    page.on('console', lambda m: errors.append(f'csp: {m.text}') if 'Content Security Policy' in m.text or 'integrity' in m.text.lower() else None)

    page.add_init_script("""
        const FIXED = Date.parse('2026-12-15T12:00:00+07:00');
        const RealDate = Date;
        class MockDate extends RealDate {
            constructor(...a) { super(...(a.length ? a : [FIXED])); }
            static now() { return FIXED; }
        }
        window.Date = MockDate;
    """)

    if speech_mode == 'mock':
        page.add_init_script("""
            window.__speechLog = { starts: 0, aborts: 0, last: null };
            class MockSpeechRecognition {
                constructor() {
                    this.lang = '';
                    this.continuous = false;
                    this.interimResults = false;
                    this.onstart = null;
                    this.onresult = null;
                    this.onerror = null;
                    this.onend = null;
                }
                start() {
                    window.__speechLog.starts++;
                    window.__speechLog.last = this;
                    this.onstart?.();
                }
                abort() {
                    window.__speechLog.aborts++;
                }
                emitFinal(transcript) {
                    const ev = {
                        resultIndex: 0,
                        results: Object.assign([Object.assign([{ transcript }], { isFinal: true })], { length: 1 })
                    };
                    this.onresult?.(ev);
                }
                emitError(code) {
                    this.onerror?.({ error: code });
                }
            }
            window.SpeechRecognition = MockSpeechRecognition;
            window.webkitSpeechRecognition = MockSpeechRecognition;
        """)
    elif speech_mode == 'none':
        page.add_init_script("""
            delete window.SpeechRecognition;
            delete window.webkitSpeechRecognition;
        """)

    page.goto(url + ('/?plus=preview' if plus else '/'), wait_until='domcontentloaded')
    page.wait_for_function("() => Boolean(localStorage.getItem('vroomi_trust_active_v1'))")
    page.evaluate("""([life, cfg, logs]) => {
        localStorage.setItem('vroomi_cfg_v1', JSON.stringify(cfg));
        localStorage.setItem('vroomi_logs_v1', JSON.stringify(logs));
        localStorage.setItem('vroomi_life_v1:legacy', JSON.stringify(life));
    }""", [SYNTHETIC_LIFE, SYNTHETIC_CFG, SYNTHETIC_LOGS])
    page.reload(wait_until='domcontentloaded')
    page.wait_for_selector('#tab-btn-life')
    if plus:
        page.evaluate("() => document.body.classList.add('vroomi-plus-active')")
    page.click('#tab-btn-life')
    page.wait_for_selector('#vroomi-life .life-amount')
    return ctx, page, errors


def test_fab_quick_log_close_undo_and_existing_tab(browser, url):
    ctx, page, errors = open_life_page(browser, url, width=375)
    try:
        root = page.locator('#vroomi-life')
        fab = root.locator('button.l-fab')
        assert fab.is_visible(), 'FAB must be visible on Life tab'
        assert fab.locator('svg.l-fab-ico').count() == 1, 'FAB must use inline SVG +'
        assert 'จดไว' in fab.inner_text()

        # FAB hides when leaving Life tab
        page.click('#tab-btn-today')
        assert not fab.is_visible(), 'FAB must hide outside Life tab'
        page.click('#tab-btn-life')
        page.wait_for_selector('#vroomi-life .life-amount')
        assert fab.is_visible()

        # Start below the Hero so the first save must scroll back to it.
        page.evaluate("() => window.scrollTo(0, 420)")
        y_before = page.evaluate("() => window.scrollY")
        assert y_before > 200
        before_hero = root.locator('.life-amount').inner_text()

        fab.click()
        dlg = root.locator('.l-ql[role="dialog"][aria-modal="true"]')
        dlg.wait_for(state='visible')
        assert not fab.is_visible(), 'FAB should hide while Quick-Log sheet is open'

        # 6 default presets with thin-stroke inline SVG icons
        presets = dlg.locator('.l-ql-pbtn')
        assert presets.count() == 6
        assert dlg.locator('.l-ql-pbtn svg.l-ql-ico').count() == 6
        assert [p.inner_text().strip() for p in presets.all()] == ['อาหาร', 'กาแฟ/น้ำ', 'ของใช้บ้าน', 'บัตร/ผ่อน', 'ออมเงิน', 'อื่นๆ']

        # Default expense chips
        assert [c.inner_text().strip() for c in dlg.locator('.l-ql-amt').all()] == ['฿40', '฿50', '฿80', '฿150']

        toast = root.locator('.l-toast')
        undo = toast.get_by_role('button', name='เลิกทำ', exact=True)

        def entries():
            return page.evaluate("JSON.parse(localStorage.getItem('vroomi_life_v1:legacy')).entries")

        def save_one(button, message):
            dlg.get_by_role('button', name=button, exact=True).click()
            toast.get_by_text(message, exact=True).wait_for()
            assert not dlg.count() and fab.is_visible()
            assert not page.locator('body.l-qg-lock').count()
            assert undo.evaluate('b => b === document.activeElement')
            assert toast.evaluate("""e => {
                const r = e.getBoundingClientRect(), style = getComputedStyle(e);
                return style.position === 'fixed' && style.backgroundImage.includes('linear-gradient')
                    && innerHeight - r.bottom <= 20 && r.right < document.querySelector('.l-fab').getBoundingClientRect().left;
            }""")

        before = entries()
        dlg.get_by_role('button', name='บันทึกจ่าย', exact=True).click()
        assert dlg.locator('.l-ql-err').is_visible() and entries() == before
        dlg.get_by_role('button', name='฿50', exact=True).click()
        save_one('บันทึกจ่าย', 'บันทึก อาหาร ฿50 แล้ว')
        assert root.locator('.l-delta').inner_text() == '-฿50'
        assert page.evaluate('scrollY') < y_before
        assert len(entries()) == len(before) + 1 and entries()[-1]['amount'] == 5000
        page.wait_for_function("() => document.querySelector('.life-amount').textContent === '฿3,350'")
        assert before_hero == '฿3,400'

        fab.click()
        dlg.get_by_role('button', name='ออมเงิน', exact=True).click()
        assert [c.inner_text().strip() for c in dlg.locator('.l-ql-amt').all()] == ['฿100', '฿500', '฿1,000', '฿2,000']
        dlg.get_by_role('button', name='฿500', exact=True).click()
        save_one('บันทึกออม', 'บันทึก ออมเงิน ฿500 แล้ว')
        assert root.locator('.l-delta').inner_text() == 'ออม +฿500'
        assert root.locator('.life-amount').inner_text() == '฿3,350'
        assert len(entries()) == len(before) + 2 and entries()[-1]['kind'] == 'deposit'

        fab.click()
        dlg.get_by_role('button', name='บัตร/ผ่อน', exact=True).click()
        assert 'รูดบัตรเป็นช่วยจำ' in dlg.inner_text()
        dlg.get_by_role('button', name='฿150', exact=True).click()
        keep = entries()
        save_one('บันทึกรูดบัตร', 'บันทึก บัตร/ผ่อน ฿150 แล้ว')
        assert entries()[-1]['kind'] == 'card'
        undo.click()
        toast.get_by_text('คืนรายการแล้ว').wait_for()
        assert entries() == keep and not undo.count()
        assert fab.evaluate('b => b === document.activeElement')

        fab.click()
        dlg.get_by_role('button', name='อื่นๆ', exact=True).click()
        dlg.get_by_label('ประเภทและหมวด').select_option('income')
        dlg.get_by_label('ชื่อรายการ').fill('งานพิเศษ')
        dlg.get_by_role('button', name='฿80', exact=True).click()
        save_one('บันทึกรับ', 'บันทึก งานพิเศษ ฿80 แล้ว')
        assert root.locator('.l-delta').inner_text() == '+฿80'
        assert entries()[-1]['kind'] == 'income' and entries()[-1]['category'] == ''
        page.wait_for_function("() => document.querySelector('.life-amount').textContent === '฿3,430'")
        undo.click()
        toast.get_by_text('คืนรายการแล้ว').wait_for()
        assert entries() == keep and root.locator('.l-delta').inner_text() == '-฿80'
        page.wait_for_function("() => document.querySelector('.life-amount').textContent === '฿3,350'")
        fab.click()

        # Focus trap check (Tab & Shift+Tab stay inside dialog)
        for _ in range(12):
            page.keyboard.press('Tab')
            assert page.evaluate("() => document.querySelector('.l-ql')?.contains(document.activeElement)")
        page.keyboard.press('Shift+Tab')
        assert page.evaluate("() => document.querySelector('.l-ql')?.contains(document.activeElement)")

        # Escape closes dialog and restores focus to FAB
        page.keyboard.press('Escape')
        dlg.wait_for(state='detached')
        assert fab.is_visible()
        assert page.evaluate("() => document.activeElement?.classList.contains('l-fab')")

        # Backdrop click also closes dialog
        fab.click()
        dlg.wait_for(state='visible')
        page.mouse.click(5, 5)
        dlg.wait_for(state='detached')

        # Existing จดรายจ่าย tab still works alongside Quick-Log
        root.get_by_role('tab', name='จดรายจ่าย', exact=True).click()
        root.locator('form input[inputmode="decimal"]').fill('35')
        root.get_by_role('button', name='บันทึกรายการ', exact=True).click()
        root.locator('.l-toast').get_by_text('฿35').wait_for()

        assert errors == [], f'Unexpected errors: {errors}'
    finally:
        ctx.close()


def test_custom_presets_edit_persist_xss_and_reset(browser, url):
    ctx, page, errors = open_life_page(browser, url, width=375)
    try:
        root = page.locator('#vroomi-life')
        # Zero writes before editing presets
        assert page.evaluate("() => localStorage.getItem('vroomi_life_presets_v1:legacy')") is None

        root.locator('button.l-fab').click()
        dlg = root.locator('.l-ql')
        dlg.wait_for(state='visible')
        dlg.get_by_role('button', name='ปรับปุ่มลัด', exact=True).click()

        icons = dlg.locator('.l-ql-ipick').first
        for width in (320, 375, 430):
            page.set_viewport_size({'width': width, 'height': 812})
            assert icons.evaluate('''e => {
                const r = Array.from(e.children, b => b.getBoundingClientRect());
                return r.length === 10 && new Set(r.map(x => x.top)).size === 2 &&
                    new Set(r.map(x => x.left)).size === 5 && r.every(x => x.width >= 44 && x.height >= 44)
                    && e.scrollWidth <= e.clientWidth;
            }''')
        # Edit slot 1: XSS string + emoji; slot 2: SVG bolt + น้ำไฟเน็ต
        dlg.get_by_label('ชื่อปุ่มที่ 1').fill('<img src=x onerror=alert(1)>')
        dlg.get_by_label('อิโมจิ ปุ่มที่ 1').fill('🍜')
        dlg.get_by_label('ชื่อปุ่มที่ 2').fill('ค่าเน็ตบ้าน')
        dlg.get_by_label('ประเภทและหมวด ปุ่มที่ 2').select_option('expense|น้ำไฟเน็ต')
        dlg.locator('.l-ql-edcard').nth(1).get_by_role('button', name='ไอคอน น้ำไฟเน็ต', exact=True).click()
        dlg.get_by_role('button', name='บันทึกปุ่มลัด', exact=True).click()

        assert dlg.locator('img').count() == 0, 'XSS markup must never execute'
        assert dlg.locator('.l-ql-pbtn').nth(0).inner_text().strip().startswith('🍜')
        assert dlg.locator('.l-ql-pbtn').nth(1).inner_text().strip() == 'ค่าเน็ตบ้าน'

        # Reload preserves custom presets
        page.reload(wait_until='domcontentloaded')
        page.wait_for_selector('#tab-btn-life')
        page.click('#tab-btn-life')
        page.wait_for_selector('#vroomi-life .life-amount')
        root.locator('button.l-fab').click()
        dlg = root.locator('.l-ql')
        assert dlg.locator('.l-ql-pbtn').nth(1).inner_text().strip() == 'ค่าเน็ตบ้าน'

        # Reset restores defaults and cleans localStorage key
        dlg.get_by_role('button', name='ปรับปุ่มลัด', exact=True).click()
        dlg.get_by_role('button', name='คืนค่าเริ่มต้น', exact=True).click()
        assert dlg.locator('.l-ql-pbtn').nth(0).inner_text().strip() == 'อาหาร'
        assert dlg.locator('.l-ql-pbtn').nth(1).inner_text().strip() == 'กาแฟ/น้ำ'
        assert page.evaluate("() => localStorage.getItem('vroomi_life_presets_v1:legacy')") is None
        assert errors == [], f'Unexpected errors: {errors}'
    finally:
        ctx.close()


def test_voice_preview_gating_abort_plus_and_fallback(browser, url):
    # 1. Free user: preview (no blind-save), errors don't deduct quota, 5/mo limit opens #trial-sheet, abort on leave
    ctx, page, errors = open_life_page(browser, url, width=375, plus=False, speech_mode='mock')
    try:
        root = page.locator('#vroomi-life')
        root.locator('button.l-fab').click()
        dlg = root.locator('.l-ql')
        assert 'ฟรีเหลือ 5/5 เดือนนี้' in dlg.inner_text()

        # Start listening -> coral live state -> no-speech error must NOT deduct quota
        mic = dlg.locator('button.l-vbtn')
        mic.click()
        assert 'l-vbtn-live' in (mic.get_attribute('class') or '')
        page.evaluate("() => window.__speechLog.last.emitError('no-speech')")
        assert 'ฟรีเหลือ 5/5 เดือนนี้' in dlg.inner_text(), 'Speech error must not consume free quota'

        # Start listening -> leave Life tab -> must abort mic cleanly
        mic.click()
        aborts_before = page.evaluate("() => window.__speechLog.aborts")
        page.keyboard.press('Escape')
        aborts_after = page.evaluate("() => window.__speechLog.aborts")
        assert aborts_after > aborts_before, 'Closing sheet while listening must abort SpeechRecognition'

        # Reopen -> speak Thai -> fills preview WITHOUT blind-saving
        root.locator('button.l-fab').click()
        entries_before = page.evaluate("() => JSON.parse(localStorage.getItem('vroomi_life_v1:legacy')).entries.length")
        dlg.locator('button.l-vbtn').click()
        page.evaluate("() => window.__speechLog.last.emitFinal('ซื้อกาแฟเย็น ร้อยยี่สิบ บาท')")
        assert 'ฟรีเหลือ 4/5 เดือนนี้' in dlg.inner_text()
        assert dlg.locator('.l-ql-fbinp').input_value() == 'ซื้อกาแฟเย็น ร้อยยี่สิบ บาท'
        assert 'พบ 1 รายการ' in dlg.inner_text()
        assert dlg.get_by_label('ชื่อรายการ').input_value() == 'กาแฟเย็น'
        assert dlg.get_by_label('จำนวนเงิน (บาท)').input_value() == '120'
        entries_mid = page.evaluate("() => JSON.parse(localStorage.getItem('vroomi_life_v1:legacy')).entries.length")
        assert entries_mid == entries_before, 'Voice must NEVER blind-save before user confirmation'

        # Confirm 1 tap -> saves entry
        dlg.get_by_role('button', name='✓ บันทึกทั้งหมด (1 รายการ)', exact=True).click()
        root.locator('.l-toast').get_by_text('บันทึกแล้ว 1 รายการ').wait_for()
        assert not dlg.count()
        root.locator('.l-fab').click()
        last = page.evaluate("JSON.parse(localStorage.getItem('vroomi_life_v1:legacy')).entries.at(-1)")
        assert last['name'] == 'กาแฟเย็น' and last['amount'] == 12000

        # Use remaining 4 free voice quota -> hits 5/5
        for text in ['ออมเงิน ห้าร้อย', 'ค่าไฟ 850', 'รูดบัตรซื้อเสื้อ 990', 'ข้าวเที่ยง 65 บาท']:
            dlg.locator('button.l-vbtn').click()
            page.evaluate("(t) => window.__speechLog.last.emitFinal(t)", text)

        assert 'ครบ 5/5 · ปลดล็อก Plus' in dlg.inner_text()
        # Tapping mic at 0 remaining closes Quick-Log Sheet first and opens #trial-sheet!
        dlg.locator('button.l-vbtn').click()
        dlg.wait_for(state='detached')
        page.wait_for_function("() => document.getElementById('trial-sheet')?.open === true")
        assert errors == [], f'Unexpected errors: {errors}'
    finally:
        ctx.close()

    # 2. Plus user: unlimited voice (>5 times) with Inline SVG Sparkle (zero emoji)
    ctx_p, page_p, errors_p = open_life_page(browser, url, width=375, plus=True, speech_mode='mock')
    try:
        root = page_p.locator('#vroomi-life')
        root.locator('button.l-fab').click()
        dlg = root.locator('.l-ql')
        assert 'Plus · ไม่จำกัด' in dlg.inner_text()
        assert '✨' not in dlg.locator('.l-ql-vbadge').inner_text(), 'Must use SVG sparkle instead of ✨ emoji'
        assert dlg.locator('.l-ql-vbadge svg.l-sico').count() == 1
        for i in range(6):
            dlg.locator('button.l-vbtn').click()
            page_p.evaluate("(n) => window.__speechLog.last.emitFinal('กาแฟ ' + n + '0 บาท')", i + 1)
        assert 'Plus · ไม่จำกัด' in dlg.inner_text()
        assert page_p.evaluate("() => localStorage.getItem('vroomi_life_voice_v1:legacy')") is None
        assert errors_p == [], f'Unexpected errors: {errors_p}'
    finally:
        ctx_p.close()

    # 3. Unsupported browser fallback (iOS Standalone PWA / no SpeechRecognition)
    ctx_f, page_f, errors_f = open_life_page(browser, url, width=375, plus=False, speech_mode='none')
    try:
        root = page_f.locator('#vroomi-life')
        root.locator('button.l-fab').click()
        dlg = root.locator('.l-ql')
        dlg.locator('button.l-vbtn').click()
        assert 'ไมค์บนคีย์บอร์ดมือถือ' in dlg.inner_text()
        assert 'ฟรีเหลือ 5/5 เดือนนี้' in dlg.inner_text(), 'Fallback must not consume quota'
        dlg.get_by_label('พิมพ์หรือใช้ไมค์คีย์บอร์ด').fill('ออมเงิน ห้าร้อย')
        dlg.get_by_role('button', name='แยกดู', exact=True).click()
        assert dlg.get_by_label('จำนวนเงิน (บาท)').input_value() == '500'
        assert errors_f == [], f'Unexpected errors: {errors_f}'
    finally:
        ctx_f.close()


def test_visual_polish_bank_statement_and_toast_clearance(browser, url):
    ctx, page, errors = open_life_page(browser, url, width=375, speech_mode='mock')
    try:
        root = page.locator('#vroomi-life')

        # 1. Verify Emerald-Gold tokens on Voice Bar, Mic Button, Plus Badge, Active Preset & Chips
        root.locator('button.l-fab').click()
        dlg = root.locator('.l-ql')
        dlg.wait_for(state='visible')
        style_check = page.evaluate("""() => {
            const dlg = document.querySelector('.l-ql');
            const vbar = getComputedStyle(dlg.querySelector('.l-ql-vbar'));
            const vbtn = getComputedStyle(dlg.querySelector('.l-vbtn'));
            const mico = getComputedStyle(dlg.querySelector('.l-vbtn .l-mico'));
            const vpill = getComputedStyle(dlg.querySelector('.l-ql-vpill'));
            const actP = getComputedStyle(dlg.querySelector('.l-ql-pbtn[aria-pressed="true"]'));
            const actIco = getComputedStyle(dlg.querySelector('.l-ql-pbtn[aria-pressed="true"] .l-ql-ico'));
            const chip = getComputedStyle(dlg.querySelector('.l-ql-amt'));
            return {
                vbarRadius: parseFloat(vbar.borderRadius),
                vbtnBg: vbtn.backgroundImage,
                micoColor: mico.color,
                vpillColor: vpill.color,
                actBg: actP.backgroundImage,
                actIcoColor: actIco.color,
                chipRadius: parseFloat(chip.borderRadius),
                sparkleCount: dlg.querySelectorAll('.l-ql-vbadge svg.l-sico').length
            };
        }""")
        assert style_check['vbarRadius'] == 16
        assert 'linear-gradient' in style_check['vbtnBg']
        assert style_check['micoColor'] == 'rgb(243, 209, 128)'  # #F3D180
        assert style_check['vpillColor'] == 'rgb(243, 209, 128)'
        assert 'linear-gradient' in style_check['actBg']
        assert style_check['actIcoColor'] == 'rgb(243, 209, 128)'
        assert style_check['chipRadius'] == 12
        assert style_check['sparkleCount'] == 1

        # Add 1 expense + 1 saving via Quick-Log
        dlg.get_by_role('button', name='฿80', exact=True).click()
        dlg.get_by_role('button', name='บันทึกจ่าย', exact=True).click()
        root.locator('.l-toast').get_by_text('฿80').wait_for()
        assert not dlg.count()
        root.locator('.l-fab').click()
        dlg.get_by_role('button', name='ออมเงิน', exact=True).click()
        dlg.get_by_role('button', name='฿500', exact=True).click()
        dlg.get_by_role('button', name='บันทึกออม', exact=True).click()
        root.locator('.l-toast').get_by_text('฿500').wait_for()
        assert not dlg.count()
        shown = page.evaluate('performance.now()')
        root.locator('.l-toast button').wait_for(state='detached', timeout=6500)
        assert 4700 <= page.evaluate('performance.now()') - shown < 6400
        assert not root.locator('.l-toast').is_visible()

        # Pay a bill so Bank Statement has all 3 types: expense, payment, deposit
        root.get_by_role('button', name='จ่ายบิล ค่าเช่าห้อง', exact=True).click()
        root.locator('.l-toast').get_by_text('จ่ายบิล ค่าเช่าห้อง แล้ว').wait_for()

        # 2. Toast sits cleanly beside FAB (no overlap!) and .life bottom padding >= 92px
        overlap = page.evaluate("""() => {
            const life = document.querySelector('#vroomi-life');
            const toast = life.querySelector('.l-toast');
            const fab = life.querySelector('.l-fab');
            return {
                fixed: getComputedStyle(toast).position === 'fixed' && getComputedStyle(toast).transform === 'none',
                clear: toast.getBoundingClientRect().right < fab.getBoundingClientRect().left,
                lifePadBottom: parseFloat(getComputedStyle(life).paddingBottom),
                fabHeight: fab.getBoundingClientRect().height
            };
        }""")
        assert overlap['fixed'] and overlap['clear'], overlap
        assert overlap['lifePadBottom'] >= 92, f'.life padding-bottom must be >=92px: {overlap}'

        # 3. Switch to จดรายจ่าย -> Bank Statement layout, filter pills, separated จ่าย/ออม day headers
        root.get_by_role('tab', name='จดรายจ่าย', exact=True).click()
        assert [b.inner_text().strip() for b in root.locator('.l-st-fpill').all()] == ['ทั้งหมด', 'รายจ่าย', 'จ่ายบิล', 'ฝากออม']
        assert root.locator('.l-st-row').count() == 4
        assert root.locator('.l-st-ico.is-exp').count() == 2
        assert root.locator('.l-st-ico.is-bill').count() == 1
        assert root.locator('.l-st-ico.is-sav').count() == 1
        st_text = root.locator('.l-st-wrap').inner_text()
        assert 'วันนี้ · 15 ธันวาคม 2569' in st_text
        assert '3 รายการ · จ่าย ฿3,580 · ออม ฿500' in st_text, f'Expected separated จ่าย/ออม summary, got: {st_text}'
        assert '10 ธันวาคม 2569' in st_text
        assert '1 รายการ · จ่าย ฿1,000' in st_text
        assert '+฿500' in root.locator('.l-st-amt.is-pos').first.inner_text()
        assert '-฿80' in st_text

        # Filter pills work cleanly
        root.locator('.l-st-fpill', has_text='จ่ายบิล').click()
        assert root.locator('.l-st-row').count() == 1
        assert '1 รายการ · จ่าย ฿3,500' in root.locator('.l-st-wrap').inner_text()
        assert root.locator('.l-st-row').get_by_role('button', name='ยกเลิกการจ่าย', exact=True).count() == 1

        root.locator('.l-st-fpill', has_text='ฝากออม').click()
        assert root.locator('.l-st-row').count() == 1
        assert '1 รายการ · ออม ฿500' in root.locator('.l-st-wrap').inner_text()
        assert root.locator('.l-st-row').get_by_role('button', name='แก้ไข', exact=True).count() == 1
        assert root.locator('.l-st-row').get_by_role('button', name='ลบ', exact=True).count() == 1

        root.locator('.l-st-fpill', has_text='ทั้งหมด').click()
        assert root.locator('.l-st-row').count() == 4

        # 4. Toast auto-hides cleanly within 5s (never stays stuck on screen)
        page.wait_for_function("() => document.querySelector('#vroomi-life .l-toast')?.textContent === ''", timeout=6500)
        assert not root.locator('.l-toast').is_visible(), '.l-toast must auto-hide after 5 seconds'

        # Check compact row icons & 44px touch targets at 320px + Dark + Eye Shield + 118%
        page.set_viewport_size({'width': 320, 'height': 812})
        page.evaluate("""() => {
            document.body.classList.add('dark-mode', 'eye-shield-on');
            document.documentElement.classList.add('vroomi-font-lg');
        }""")
        st_qa = page.evaluate("""() => {
            const bad = [];
            if (document.documentElement.scrollWidth > window.innerWidth) bad.push('st-doc-overflow');
            for (const b of document.querySelectorAll('.l-st-wrap button')) {
                const r = b.getBoundingClientRect();
                if (r.width < 44 || r.height < 44) bad.push('small:' + b.textContent.trim() + ':' + Math.round(r.width) + 'x' + Math.round(r.height));
                if (r.left < -1 || r.right > window.innerWidth + 1) bad.push('oob:' + b.textContent.trim());
            }
            return bad;
        }""")
        assert st_qa == [], f'Bank Statement 320px/118% QA failed: {st_qa}'
        assert errors == [], f'Unexpected errors: {errors}'
    finally:
        ctx.close()


def test_responsive_320_themes_eye_shield_and_reduced_motion(browser, url):
    for width in (320, 360, 390):
        for reduced in ('no-preference', 'reduce'):
            ctx, page, errors = open_life_page(browser, url, width=width, reduced_motion=reduced, speech_mode='mock')
            try:
                root = page.locator('#vroomi-life')
                for mode in ('light', 'dark', 'eyeshield'):
                    page.evaluate("""(m) => {
                        document.body.classList.toggle('dark-mode', m !== 'light');
                        document.body.classList.toggle('eye-shield-on', m === 'eyeshield');
                    }""", mode)
                    for scale_cls in ('', 'vroomi-font-md', 'vroomi-font-lg'):
                        page.evaluate("""(c) => {
                            document.documentElement.classList.remove('vroomi-font-md', 'vroomi-font-lg');
                            if (c) document.documentElement.classList.add(c);
                        }""", scale_cls)
                        ov_page = page.evaluate("""() => {
                            const bad = [];
                            if (document.documentElement.scrollWidth > window.innerWidth) bad.push('doc-overflow');
                            const fab = document.querySelector('#vroomi-life .l-fab');
                            const r = fab.getBoundingClientRect();
                            if (r.width < 44 || r.height < 44 || r.left < 0 || r.right > window.innerWidth) bad.push('fab-box');
                            return bad;
                        }""")
                        assert ov_page == [], f'{width}px {mode} {scale_cls}: {ov_page}'

                page.evaluate("""() => {
                    document.body.classList.add('dark-mode', 'eye-shield-on');
                    document.documentElement.classList.add('vroomi-font-lg');
                }""")
                root.locator('button.l-fab').click()
                dlg = root.locator('.l-ql')
                dlg.wait_for(state='visible')
                dlg.locator('button.l-vbtn').click()
                check = page.evaluate("""() => {
                    const bad = [];
                    const dlg = document.querySelector('.l-ql');
                    if (document.documentElement.scrollWidth > window.innerWidth) bad.push('sheet-doc-overflow');
                    if (dlg.scrollWidth > dlg.clientWidth + 1) bad.push('sheet-inner-overflow');
                    for (const b of dlg.querySelectorAll('button')) {
                        if (b.offsetParent === null) continue;
                        const r = b.getBoundingClientRect();
                        if (r.width < 44 || r.height < 44) bad.push('small:' + b.textContent.trim() + ':' + Math.round(r.width) + 'x' + Math.round(r.height));
                        if (r.left < -1 || r.right > window.innerWidth + 1) bad.push('oob:' + b.textContent.trim());
                    }
                    const micAnim = getComputedStyle(dlg.querySelector('.l-vbtn')).animationName;
                    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
                    if (micAnim !== (reduced ? 'none' : 'lMicPulse')) bad.push('mic-animation:' + micAnim);
                    return bad;
                }""")
                assert check == [], f'Sheet QA failed at {width}px reduced={reduced}: {check}'

                if reduced == 'reduce':
                    page.evaluate("() => document.body.classList.remove('dark-mode', 'eye-shield-on')")
                    anim = page.evaluate("() => getComputedStyle(document.querySelector('.l-ql .l-vbtn')).animationName")
                    assert anim == 'none', f'Reduced motion must disable mic pulse, got {anim}'

                page.keyboard.press('Escape')
                assert errors == [], f'Unexpected errors: {errors}'
            finally:
                ctx.close()


def test_batch_learning_and_undo(browser, url):
    ctx, page, errors = open_life_page(browser, url, width=320, reduced_motion='reduce')
    try:
        root = page.locator('#vroomi-life')
        dlg = root.locator('.l-ql')
        bar = dlg.get_by_label('พิมพ์หรือใช้ไมค์คีย์บอร์ด')
        rows = dlg.locator('.l-batch-row')
        save = dlg.locator('.l-batch-save')
        total = dlg.locator('.l-batch-total')

        def entries():
            return page.evaluate("JSON.parse(localStorage.getItem('vroomi_life_v1:legacy')).entries")

        def learned():
            return page.evaluate("localStorage.getItem('vroomi_life_cat_learn_v1:legacy')")

        def visuals():
            return (root.locator('.life-amount').inner_text(),
                    root.locator('.l-budgets .l-fil').evaluate_all('bars => bars.map(b => b.style.width)'))

        page.evaluate("""() => {
            window.scrollTo(0, 380);
            window.ledgerWrites = 0;
            const write = Storage.prototype.setItem;
            Storage.prototype.setItem = function(key, value) {
                if (key === 'vroomi_life_v1:legacy') {
                    if (window.failWrite) throw new DOMException('QuotaExceededError');
                    window.ledgerWrites++;
                }
                return write.call(this, key, value);
            };
        }""")
        y = page.evaluate('window.scrollY')
        before, initial = entries(), visuals()
        root.locator('.l-fab').click()
        bar.fill('ข้าวมันไก่ 60 กาแฟ 85 ค่าที่จอดรถ 80 บาท ออมเงิน 500 ผิด 99')
        bar.press('Enter')
        assert rows.count() == 5
        assert rows.locator('.l-batch-cut svg[stroke="currentColor"] path').count() == 5
        rows.last.locator('select').select_option('deposit|')
        rows.last.locator('button').click()
        assert 'พบ 4 รายการ · ตรวจแล้วกดบันทึกทีเดียว' in dlg.inner_text()
        assert total.inner_text() == 'จ่าย ฿225 · ออม ฿500'
        assert save.inner_text() == '✓ บันทึกทั้งหมด (4 รายการ)'
        rows.nth(1).locator('select').select_option('expense|บิล/ค่าบ้าน')
        rows.nth(1).locator('.l-batch-budget').select_option('น้ำไฟเน็ต')
        rows.nth(2).locator('select').select_option('card|')
        assert total.inner_text() == 'จ่าย ฿145 · ออม ฿500 · บัตร (ช่วยจำ) ฿80'
        assert entries() == before and learned() is None
        price = rows.first.get_by_label('จำนวนเงิน (บาท)')
        price.fill('0')
        assert save.is_disabled()
        price.fill('60.25')
        assert '฿145.25' in total.inner_text()
        assert page.evaluate("localStorage.getItem('vroomi_life_voice_v1:legacy')") is None

        page.evaluate('window.failWrite = true')
        save.click()
        dlg.locator('.l-ql-err').wait_for(state='visible')
        assert rows.count() == 4 and entries() == before and learned() is None
        page.evaluate('window.failWrite = false')
        save.click()
        # A click can return before the asynchronous ledger write has committed.
        undo = root.locator('.l-toast button')
        undo.wait_for()
        assert not dlg.count()
        assert page.evaluate('window.ledgerWrites') == 1
        assert [(r['name'], r['amount'], r['kind'], r['category']) for r in entries()[len(before):]] == [
            ('ข้าวมันไก่', 6025, 'expense', 'ค่ากินอยู่'), ('กาแฟ', 8500, 'expense', 'น้ำไฟเน็ต'),
            ('ค่าที่จอดรถ', 8000, 'card', 'บัตรเครดิต / ผ่อนของ'), ('ออมเงิน', 50000, 'deposit', '')]
        assert set(json.loads(learned())) == {'กาแฟ', 'ค่าที่จอดรถ'}
        hero, bars = visuals()
        assert hero != initial[0] and bars != initial[1]
        assert page.evaluate('window.scrollY') < y
        # The ฿85 utility and ฿500 deposit consume existing reserves. Only food changes free cash.
        assert root.locator('.l-delta').inner_text() == '-฿60.25'
        assert root.locator('.l-toast').evaluate('''e => e.getBoundingClientRect().right <
            document.querySelector('.l-fab').getBoundingClientRect().left &&
            getComputedStyle(e).backgroundImage.includes('linear-gradient')''')

        assert 'รับ ฿10,900 · จ่าย ฿1,145.25 · ออม ฿500' in root.locator('.l-flow').inner_text()

        # Check automatic suggestions on the next round without saving the second draft.
        root.locator('.l-fab').click()
        bar.fill('กาแฟ 40 ค่าที่จอดรถ 30')
        dlg.get_by_role('button', name='แยกดู').click()
        assert [s.input_value() for s in rows.locator('select').all()] == ['expense|บิล/ค่าบ้าน', 'น้ำไฟเน็ต', 'card|']
        dlg.locator('.l-batch .l-gho').click()
        page.keyboard.press('Escape')
        undo.click()
        root.locator('.l-toast').get_by_text('คืนรายการแล้ว').wait_for()
        assert entries() == before and visuals() == initial and learned() is None
        assert page.evaluate('window.ledgerWrites') == 2
        assert page.evaluate('window.scrollY') < y
        assert root.locator('.l-delta').inner_text() == '+฿60.25'
        root.locator('.l-fab').click()

        # One speech result, three items, one quota unit. Editing text invalidates stale rows.
        dlg.locator('.l-vbtn').click()
        page.evaluate("""() => {
            const speech = window.__speechLog.last;
            const results = ['กาแฟ 50', 'รูดบัตร 600', 'ออมเงิน ๕๐๐']
                .map(transcript => Object.assign([{transcript}], {isFinal: true}));
            speech.onresult({results, resultIndex: 0});
            speech.onend();
        }""")
        assert rows.count() == 3 and 'ฟรีเหลือ 4/5 เดือนนี้' in dlg.inner_text()
        rows.first.locator('select').select_option('deposit|')
        bar.fill('<img src=x onerror=alert()> 20')
        assert rows.count() == 0 and learned() is None
        bar.press('Enter')
        assert rows.count() == 1 and rows.locator('img').count() == 0
        rows.first.locator('button').click()
        assert rows.count() == 0 and entries() == before
        assert errors == [], errors
    finally:
        ctx.close()


def test_batch_layout(browser, url):
    ctx, page, errors = open_life_page(browser, url, reduced_motion='reduce')
    try:
        page.locator('.l-fab').click()
        bar = page.locator('.l-ql-fbinp')
        bar.fill('ข้าวมันไก่ 60 กาแฟ 85 ค่าที่จอดรถ 80 บาท ออมเงิน 500 รูดบัตร ๙๙๙.๙๙')
        bar.press('Enter')
        for width in (320, 360, 375, 382, 390, 430):
            page.set_viewport_size({'width': width, 'height': 740})
            for mode in ('light', 'dark', 'shield'):
                for scale in ('', 'vroomi-font-md', 'vroomi-font-lg'):
                    failures = page.evaluate("""([mode, scale]) => {
                        document.body.classList.toggle('dark-mode', mode !== 'light');
                        document.body.classList.toggle('eye-shield-on', mode === 'shield');
                        const html = document.documentElement;
                        html.classList.remove('vroomi-font-md', 'vroomi-font-lg');
                        if (scale) html.classList.add(scale);
                        const bad = [], dlg = document.querySelector('.l-ql');
                        for (const el of [html, dlg, ...dlg.querySelectorAll('div,button,select,input')]) {
                            const r = el.getBoundingClientRect();
                            if (!r.width) continue;
                            if (!el.matches('input') && el.scrollWidth > el.clientWidth + 1)
                                bad.push('overflow:' + el.className);
                            if (el.matches('button,select,input') &&
                                (r.width < 44 || r.height < 44 || r.left < 0 || r.right > innerWidth))
                                bad.push('target:' + el.className);
                        }
                        if (mode !== 'light') {
                            const primary = getComputedStyle(dlg.querySelector('.l-batch-save'));
                            if (primary.color !== 'rgb(9, 36, 25)' || !primary.backgroundImage.includes('rgb(87, 192, 141)'))
                                bad.push('dark contrast');
                            if (getComputedStyle(dlg.querySelector('.l-qg-body')).scrollbarColor === 'auto')
                                bad.push('scrollbar');
                        }
                        if (!getComputedStyle(dlg.querySelector('.l-batch-price input')).fontVariantNumeric.includes('tabular-nums'))
                            bad.push('digits');
                        return bad;
                    }""", [mode, scale])
                    assert failures == [], (width, mode, scale, failures)
        assert errors == [], errors
    finally:
        ctx.close()


def test_subcategories_and_insights(browser, url):
    ctx, page, errors = open_life_page(browser, url, width=390, reduced_motion='reduce', plus=True)
    try:
        page.set_default_timeout(5000)
        root = page.locator('#vroomi-life')
        card = root.locator('.l-plus')
        dlg = root.locator('.l-ql')
        bar = dlg.locator('.l-ql-fbinp')
        choices = dlg.locator('.l-batch-line select')
        root.locator('.l-fab').click()
        bar.fill('น้ำมัน 200 ออมเงิน 1000 ข้าวไก่ KFC 199 เบาะรองนั่ง 169')
        bar.press('Enter')
        assert choices.evaluate_all('els => els.map(e => e.value)') == [
            'expense|รถ/เดินทาง', 'deposit|', 'expense|ค่ากินอยู่', 'expense|ช้อปปิ้ง']
        assert dlg.locator('.l-batch-total').inner_text() == 'จ่าย ฿568 · ออม ฿1,000'
        dlg.locator('.l-batch-save').click()
        root.locator('.l-toast button').wait_for()
        root.locator('.l-fab').click()
        bar.fill('กาแฟ 60 กาแฟ 60 กาแฟ 60 ชา 50 ให้แม่ 500 ค่าไฟ 250 ตั๋ว 75 ของพิเศษ 25')
        bar.press('Enter')
        choices.last.select_option('expense|ครอบครัว/สุขภาพ')
        dlg.locator('.l-batch-save').click()
        dlg.locator('.l-batch').wait_for(state='detached')
        root.locator('.l-fab').click()
        bar.fill('ของพิเศษ 35')
        bar.press('Enter')
        assert choices.first.input_value() == 'expense|ครอบครัว/สุขภาพ'
        page.keyboard.press('Escape')
        root.get_by_role('tab', name='จดรายจ่าย').click()
        listing = root.locator('.l-st-wrap')
        for name, label in [('น้ำมัน', 'รถ/เดินทาง'), ('ข้าวไก่ KFC', 'ค่ากินอยู่'), ('เบาะรองนั่ง', 'ช้อปปิ้ง'),
                            ('ของพิเศษ', 'ครอบครัว/สุขภาพ'), ('ค่าไฟ', 'บิล/ค่าบ้าน'), ('ตั๋ว', 'อื่นๆ')]:
            assert label in listing.locator('.l-st-row', has_text=name).inner_text(), name
        assert 'vroomi:sub' not in listing.inner_text()
        # Editing the display group must round-trip the original ledger budget and note prefix.
        listing.locator('.l-st-row', has_text='น้ำมัน').locator('.l-st-ed').click()
        form = root.locator('form[data-m]')
        assert form.get_by_label('หมวดรายจ่าย').input_value() == 'รถ/เดินทาง'
        assert form.get_by_label('หมวดงบ').input_value() == 'อื่นๆ'
        form.get_by_label('ชื่อรายการ').fill('น้ำมันรถ')
        form.get_by_label('หมายเหตุ').fill('ทดสอบ')
        form.get_by_role('button', name='บันทึก', exact=True).click()
        listing.locator('.l-st-row', has_text='น้ำมันรถ').wait_for()
        item = page.evaluate("JSON.parse(localStorage.getItem('vroomi_life_v1:legacy')).entries.find(r=>r.name==='น้ำมันรถ')")
        assert item['category'] == 'อื่นๆ' and item['note'] == '[vroomi:sub=รถ/เดินทาง] ทดสอบ'
        assert 'รถ/เดินทาง' in listing.locator('.l-st-row', has_text='น้ำมันรถ').inner_text()
        assert card.locator('.leg-row').count() == card.locator('.l-darc').count() == 6
        assert card.locator('.l-dcen b').inner_text() == '฿2,648'
        food = card.locator('.leg-row', has_text='ค่ากินอยู่')
        food.tap()
        assert card.locator('.l-dcen b').inner_text() == '฿1,429'
        assert '54%' in card.locator('.l-dcen').inner_text()
        lines = card.locator('.l-top-line')
        assert lines.evaluate_all("els => els.map(e => [...e.children].map(c => c.textContent))") == [
            ['ค่าข้าวเดิม', '1 ครั้ง', '฿1,000'], ['ข้าวไก่ KFC', '1 ครั้ง', '฿199'], ['กาแฟ', '3 ครั้ง', '฿180']]
        before = page.evaluate('Object.entries(localStorage).sort()')
        for label in ('จ่ายไปกับอะไร', 'แบ่งเงินเดือนนี้'):
            if label == 'แบ่งเงินเดือนนี้':
                card.locator('.l-switch button').last.tap()
                assert lines.count() == 0
                assert card.locator('.leg-row span:last-child').all_inner_texts() == ['฿2,398', '฿250', '฿8,252']
                card.locator('.leg-row').last.tap()
            for width in (320, 360, 375, 382, 390, 430):
                page.set_viewport_size({'width': width, 'height': 810})
                for mode in ('light', 'dark', 'shield'):
                    for scale in ('', 'vroomi-font-md', 'vroomi-font-lg'):
                        problems = card.evaluate("""(card, [mode, scale]) => {
                            const html = document.documentElement;
                            html.classList.remove('vroomi-font-md','vroomi-font-lg');
                            if (scale) html.classList.add(scale);
                            document.body.classList.toggle('dark-mode', mode !== 'light');
                            document.body.classList.toggle('eye-shield-on', mode === 'shield');
                            const bad = [];
                            if (html.scrollWidth > innerWidth) bad.push('page');
                            const donut = card.querySelector('.l-donut').getBoundingClientRect();
                            if (donut.width !== 120 || donut.right > card.querySelector('.l-legend').getBoundingClientRect().left)
                                bad.push('horizontal chart');
                            for (const e of card.querySelectorAll('button,div,span,p,b')) {
                                const r = e.getBoundingClientRect();
                                if (r.left < -1 || r.right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 1 ||
                                    (e.matches('button') && (r.height < 44 || r.width < 44)))
                                    bad.push([e.className, e.textContent, r.width, e.scrollWidth]);
                            }
                            return bad;
                        }""", [mode, scale])
                        assert not problems, (label, width, mode, scale, problems)
        assert page.evaluate('Object.entries(localStorage).sort()') == before
        assert not errors, errors
    finally:
        ctx.close()

    free, page, errors = open_life_page(browser, url, width=320, plus=False)
    try:
        card = page.locator('.l-plus')
        assert 'หนักสุดที่ ค่ากินอยู่' in card.locator('.l-fact').inner_text()
        assert not card.locator('.l-switch,.l-darc,.l-top-line').count()
        assert card.locator('.l-blur[inert] .leg-row span:last-child').all_inner_texts() == ['฿4,200', '฿3,000', '฿2,800']
        assert card.locator('.l-blur').evaluate("e => getComputedStyle(e).filter.includes('blur')")
        card.locator('.l-gold').click()
        page.wait_for_function("() => document.getElementById('trial-sheet').open")
        assert not errors, errors
    finally:
        free.close()



def test_roll_save_and_undo(browser, url):
    for mode in ('normal', 'reduce', 'shield', 'shield-reduce'):
        ctx, page, errors = open_life_page(browser, url, width=320,
            reduced_motion='reduce' if 'reduce' in mode else 'no-preference')
        try:
            root = page.locator('#vroomi-life')
            page.evaluate("""shield => {
                document.body.classList.toggle('dark-mode', shield);
                document.body.classList.toggle('eye-shield-on', shield);
                scrollTo(0, document.body.scrollHeight);
            }""", 'shield' in mode)
            root.locator('.l-fab').click()
            text = root.locator('.l-ql-fbinp')
            text.fill('ข้าว 85.20 ค่าไฟ 100 ออมเงิน 500')
            text.press('Enter')
            # Freeze the animation clock only. Persistence, re-rendering and scroll remain real.
            page.evaluate("""() => {
                const jobs = new Map();
                let id = 0;
                performance.now = () => 1000;
                window.requestAnimationFrame = cb => { jobs.set(++id, cb); return id; };
                window.cancelAnimationFrame = key => jobs.delete(key);
                window.frameAt = ms => {
                    const run = Array.from(jobs.values());
                    jobs.clear();
                    run.forEach(cb => cb(1000 + ms));
                    return [...document.querySelectorAll('.life-amount,.l-dpill,.l-glass b')].map(e => e.textContent);
                };
                window.refreshHero = () => {
                    const old = document.querySelector('.life-amount');
                    document.querySelector('.l-seg [aria-selected=true]').click();
                    if (old.isConnected) throw Error('Expected a new Hero DOM');
                    return [...document.querySelectorAll('.life-amount,.l-dpill,.l-glass b')].map(e => e.textContent);
                };
                window.commit = selector => new Promise(resolve => {
                    const observer = new MutationObserver(() => {
                        observer.disconnect();
                        resolve(frameAt(0));
                    });
                    observer.observe(document.querySelector('.l-toast'), { childList: true });
                    document.querySelector(selector).click();
                });
            }""")
            start = ['฿3,400', 'ใช้ได้วันละ ฿200', '฿9,900', '฿4,500', '฿2,000']
            end = ['฿3,314.80', 'ใช้ได้วันละ ฿194', '฿9,214.80', '฿4,400', '฿1,500']
            rolling = 'reduce' not in mode
            assert page.evaluate("commit('.l-batch-save')") == (start if rolling else end)
            assert not root.locator('.l-ql').count()
            assert root.locator('.l-toast span').inner_text() == 'บันทึกแล้ว 3 รายการ'
            # The real browser scrolls. Keep the frame clock at zero until the Hero settles.
            page.wait_for_function('''() => {
                const hero = document.querySelector('.l-hero').getBoundingClientRect();
                const toast = document.querySelector('.l-toast').getBoundingClientRect();
                const stable = window.lastTop === hero.top;
                window.lastTop = hero.top;
                return stable && hero.top >= 0 && hero.bottom < toast.top &&
                    toast.right < document.querySelector('.l-fab').getBoundingClientRect().left;
            }''', polling=60, timeout=2500)
            def check_motion(old, new, badge):
                assert page.evaluate('frameAt(0)') == (old if rolling else new)
                assert page.evaluate('frameAt(259)') == (old if rolling else new)
                if rolling:
                    assert not root.locator('.l-delta').count()
                page.evaluate('frameAt(260)')
                assert root.locator('.l-delta').inner_text() == badge
                assert root.locator('.l-pulse').count() == (4 if rolling else 0)
                assert root.locator('.l-delta').evaluate("e => getComputedStyle(e).animationName !== 'none'") == rolling
                # easeOutExpo reaches 50% at 10% of 850 ms, in both directions.
                assert page.evaluate('frameAt(345)') == ([
                    '฿3,357.40', 'ใช้ได้วันละ ฿197', '฿9,557.40', '฿4,450', '฿1,750'] if rolling else new)
                if rolling:
                    mid = page.evaluate('refreshHero()')
                    assert mid[0] == '฿3,357.40'
                    assert page.evaluate('refreshHero()') == mid
                    assert page.evaluate('frameAt(430)')[0] == ('฿3,336.10' if old == start else '฿3,378.70')
                    assert page.evaluate('frameAt(1109)') != new
                assert page.evaluate('frameAt(1110)') == new
            check_motion(start, end, '-฿85.20')
            assert root.locator('.life-amount small').inner_text() == '.80'
            assert page.evaluate("commit('.l-toast button')") == (end if rolling else start)
            check_motion(end, start, '+฿85.20')
            if rolling:
                page.wait_for_function("() => !document.querySelector('.l-delta')", polling=50, timeout=2500)
            # Submit once and undo from the fixed toast, without manually closing the sheet.
            ledger = "JSON.parse(localStorage.getItem('vroomi_life_v1:legacy'))"
            before = page.evaluate(ledger)
            page.evaluate("""() => {
                document.querySelector('.l-fab').click();
                document.querySelectorAll('.l-ql-amt')[1].click();
            }""")
            single = ['฿3,350', 'ใช้ได้วันละ ฿197', '฿9,850', '฿4,500', '฿2,000']
            assert page.evaluate("commit('.l-ql-sub')") == (start if rolling else single)
            assert not root.locator('.l-ql-ov').count()
            assert root.locator('.l-toast button').inner_text() == 'เลิกทำ'
            assert len(page.evaluate(ledger)['entries']) == len(before['entries']) + 1
            for old, new, badge in ((start, single, '-฿50'), (single, start, '+฿50')):
                assert page.evaluate('frameAt(259)') == (old if rolling else new)
                if rolling:
                    assert not root.locator('.l-delta').count()
                page.evaluate('frameAt(260)')
                assert root.locator('.l-delta').inner_text() == badge
                assert root.locator('.life-amount.l-pulse').count() == int(rolling)
                assert root.locator('.l-delta').evaluate("e => getComputedStyle(e).animationName") == ('lDelta' if rolling else 'none')
                mid = page.evaluate('frameAt(345)')
                assert mid[0] == ('฿3,375' if rolling else new[0])
                assert page.evaluate('refreshHero()') == mid
                if rolling:
                    assert page.evaluate('frameAt(1109)') != new
                assert page.evaluate('frameAt(1110)') == new
                if new == single:
                    assert page.evaluate("commit('.l-toast button')") == (single if rolling else start)
            after = page.evaluate(ledger)
            assert after['entries'] == before['entries'] and after['bills'] == before['bills']
            assert not root.locator('.l-toast button').count()
            assert not errors, errors
        finally:
            ctx.close()


def test_ceo_mobile_qa(browser, url):
    ctx, page, errors = open_life_page(browser, url, width=320, plus=True, reduced_motion='reduce')
    try:
        page.set_default_timeout(5000)
        root = page.locator('#vroomi-life')
        assert page.locator('#btn-inline-goal-edit svg[stroke="currentColor"]').count() == 1
        assert '✎' not in page.locator('#goal-target-lbl').text_content()
        root.get_by_role('button', name='เดือนก่อน', exact=True).tap()
        assert 'ยังไม่มีบิล' in root.inner_text() and 'จ่ายครบแล้ว' not in root.inner_text()
        root.get_by_role('button', name='กลับเดือนนี้').tap()
        root.get_by_role('tab', name='จดรายจ่าย').tap()
        edit = root.locator('.l-st-ed').first
        edit.evaluate("e => e.scrollIntoView({block:'center', behavior:'instant'})")
        y = page.evaluate('scrollY')
        edit.click()
        form = root.locator('form')
        hint = 'รูดบัตรเป็นช่วยจำ นับเงินสดเมื่อจ่ายบิลจริง'
        assert hint not in form.inner_text()
        kind = form.locator('select').first
        assert kind.evaluate('e => parseFloat(getComputedStyle(e).paddingRight) >= 24')
        kind.select_option('card')
        assert hint in form.inner_text()
        kind.select_option('deposit')
        assert hint not in form.inner_text()
        form.get_by_role('button', name='ยกเลิก', exact=True).tap()
        assert y > 0 and abs(page.evaluate('scrollY') - y) <= 2

        card = root.locator('.l-plus')
        card.locator('.l-switch button').last.tap()
        arc = card.locator('.l-darc').first
        for theme in ('light', 'dark', 'shield'):
            page.evaluate("""theme => {
                document.body.classList.toggle('dark-mode', theme !== 'light');
                document.body.classList.toggle('eye-shield-on', theme === 'shield');
            }""", theme)
            if theme != 'light':
                assert page.evaluate("getComputedStyle(document.documentElement).colorScheme") == 'dark'
            # Begin each touch case outside the arc focused by the preceding keyboard test.
            card.locator(".l-pb").tap()
            arc.scroll_into_view_if_needed()
            box = card.locator('.l-donut').bounding_box()
            x, y = map(float, arc.get_attribute('data-mid').split(','))
            page.touchscreen.tap(box['x'] + x, box['y'] + y)
            assert arc.evaluate("""e => e.matches(':focus') && !e.matches(':focus-visible') &&
                getComputedStyle(e).outlineStyle === 'none' && getComputedStyle(e).fill.includes('life-slice') && getComputedStyle(e).stroke === 'none'""")
            assert arc.get_attribute('aria-pressed') == 'true'
            card.locator('.l-switch button').last.focus()
            page.keyboard.press('Tab')
            assert arc.evaluate("""e => e.matches(':focus-visible') && getComputedStyle(e).outlineStyle === 'none'
                && getComputedStyle(e).filter.includes('drop-shadow') && getComputedStyle(e).filter.includes('brightness')""")
            page.keyboard.press('Space')
            assert arc.get_attribute('aria-pressed') == 'false'
        # Remove reserves from this synthetic ledger to exercise the received/paid strip.
        page.evaluate("""() => {
            const key = 'vroomi_life_v1:legacy', data = JSON.parse(localStorage.getItem(key));
            data.bills = [];
            localStorage.setItem(key, JSON.stringify(data));
            localStorage.setItem('vroomi_cfg_v1', JSON.stringify({dailyGoal:1000,goalOn:true}));
        }""")
        page.reload(wait_until='domcontentloaded')
        page.click('#tab-btn-life')
        assert 'รับ ฿10,900 · จ่าย ฿1,000' in root.locator('.l-hft').inner_text()
        assert root.locator('.l-profit + .l-card .l-hd strong').inner_text() == '฿10,900'
        assert not errors, errors
    finally:
        ctx.close()


def main():
    html = (PUBLIC / 'index.html').read_text(encoding='utf-8')
    assert "'vroomi_life_presets_v1:'+ownerScope" in html, 'Missing presets key in TRUST-002 cleanup'
    assert "'vroomi_life_voice_v1:'+ownerScope" in html, 'Missing voice key in TRUST-002 cleanup'

    assert "'vroomi_life_cat_learn_v1:'+ownerScope" in html, 'Missing learned categories in TRUST-002 cleanup'
    server, url = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv('VROOMI_CHROME'))
            try:
                test_fab_quick_log_close_undo_and_existing_tab(browser, url)
                print('PASS 1/10: FAB, Quick-Log auto-close, scroll lock, 5s Undo, focus trap, existing tab')
                test_custom_presets_edit_persist_xss_and_reset(browser, url)
                print('PASS 2/10: Custom presets editor, SVG/emoji, XSS safety, reload persistence, reset')
                test_voice_preview_gating_abort_plus_and_fallback(browser, url)
                print('PASS 3/10: Voice preview (no blind-save), Free 5/mo -> Trial Sheet, Plus SVG sparkle, abort, iOS fallback')
                test_visual_polish_bank_statement_and_toast_clearance(browser, url)
                print('PASS 4/10: Emerald-Gold tokens, Bank Statement filter/group/compact rows, Toast beside FAB')
                test_responsive_320_themes_eye_shield_and_reduced_motion(browser, url)
                print('PASS 5/10: 320/360/390px x 100/110/118% x Light/Dark/Eye Shield/Reduced Motion')
                test_batch_learning_and_undo(browser, url)
                print('PASS 6/10: Batch preview, corrections, atomic save, rollback, quota and Undo')
                test_batch_layout(browser, url)
                print('PASS 7/10: 54 batch layouts, 320–430px, touch targets and tabular amounts')
                test_subcategories_and_insights(browser, url)
                print('PASS 8/10: Driver UAT, statement, two modes, Top 3, 108 layouts, Free gating')
                test_roll_save_and_undo(browser, url)
                print('PASS 9/10: 260ms delay + 850ms expo save/Undo, five Hero amounts, reduced motion, Eye Shield')
                test_ceo_mobile_qa(browser, url)
                print('PASS 10/10: Edit cancel, hints, empty bills, profit, SVG, touch and keyboard focus')
            finally:
                browser.close()
    finally:
        server.shutdown()
    print('ALL V3.2.1 PLAYWRIGHT TESTS PASSED (10/10 groups)')


if __name__ == '__main__':
    main()
