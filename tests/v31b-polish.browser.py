import http.server
import json
import pathlib
import socketserver
import threading
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
PUBLIC = ROOT / 'public'


def start_server(trial_payload_ref):
    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(PUBLIC), **kwargs)

        def log_message(self, format, *args):
            pass

        def do_GET(self):
            path = self.path.split('?', 1)[0]
            if path == '/api/me':
                body = json.dumps(trial_payload_ref.get('me', {
                    'loggedIn': False,
                    'trial': {'line': 'https://lin.ee/759yQP1', 'qr': ''}
                })).encode()
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(body)
                return
            if path == '/api/plus-trial':
                body = json.dumps(trial_payload_ref['trial']).encode()
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(body)
                return
            if path == '/api/sync':
                body = json.dumps({'ok': False, 'error': 'fixture_only'}).encode()
                self.send_response(503)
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
            super().do_GET()

    server = socketserver.TCPServer(('127.0.0.1', 0), Handler)
    port = server.server_address[1]
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    return server, f'http://127.0.0.1:{port}'


def main():
    state = {'me': {'loggedIn': False, 'trial': {'line': 'https://lin.ee/759yQP1', 'qr': ''}}, 'trial': {'ok': True, 'tier': 'free'}}
    server, url = start_server(state)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()

            # 1. Late-night Bangkok 23:43 +07:00 test (even if browser TZ is UTC)
            ctx = browser.new_context(viewport={'width': 375, 'height': 812}, timezone_id='UTC')
            page = ctx.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            # Freeze Date.now() to 2026-12-15T23:43:00+07:00 (= 2026-12-15T16:43:00Z)
            page.add_init_script("""
                const FIXED = Date.parse('2026-12-15T23:43:00+07:00');
                const OrigDate = Date;
                class MockDate extends OrigDate {
                    constructor(...args) { super(...(args.length ? args : [FIXED])); }
                    static now() { return FIXED; }
                }
                window.Date = MockDate;
            """)
            page.goto(url, wait_until='domcontentloaded')
            page.wait_for_selector('#inp-payout')
            assert page.locator('#inp-date').input_value() == '2026-12-15', page.locator('#inp-date').input_value()
            page.fill('#inp-payout', '1200')
            page.fill('#inp-km', '80')
            page.click('#btn-save-today')
            logs = page.evaluate("() => JSON.parse(localStorage.getItem('vroomi_logs_v1') || '[]')")
            assert len(logs) == 1 and logs[0]['isoDate'] == '2026-12-15', logs
            assert '15 ธ.ค.' in logs[0]['date'] and '23:43' in logs[0]['date'], logs[0]['date']
            assert not errors, errors
            ctx.close()
            print('PASS 1: Late-night 23:43 +07:00 saves as 2026-12-15 23:43 (never day 14)')

            # 2. Cross-month & >7-day Edit/Delete + Calendar multi-shift & expense actions + Undo
            ctx = browser.new_context(viewport={'width': 375, 'height': 812}, timezone_id='Asia/Bangkok')
            page = ctx.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            seed_logs = [
                {'id': 201, 'isoDate': '2026-11-10', 'payout': 900, 'km': 60, 'energyCost': 120, 'extra': 0, 'wearCost': 60, 'cashFlow': 780, 'net': 720, 'platform': 'Grab', 'mode': 'auto', 'unitPrice': 38, 'effUsed': 19, 'wearRate': 1},
                {'id': 202, 'isoDate': '2026-11-10', 'payout': 600, 'km': 40, 'energyCost': 80, 'extra': 0, 'wearCost': 40, 'cashFlow': 520, 'net': 480, 'platform': 'Bolt', 'mode': 'auto', 'unitPrice': 38, 'effUsed': 19, 'wearRate': 1},
                {'id': 203, 'isoDate': '2026-11-10', 'entryType': 'expense', 'payout': 0, 'km': 0, 'energyCost': 0, 'extra': 50, 'extraItems': [{'label': 'กาแฟ/น้ำ', 'amount': 50}], 'wearCost': 0, 'cashFlow': -50, 'net': -50, 'platform': 'รายจ่าย', 'mode': 'expense'},
            ]
            for d in range(1, 11):
                iso = f'2026-12-{d:02d}'
                seed_logs.append({'id': 300 + d, 'isoDate': iso, 'payout': 1000, 'km': 80, 'energyCost': 160, 'extra': 0, 'wearCost': 80, 'cashFlow': 840, 'net': 760, 'platform': 'Grab', 'mode': 'auto', 'unitPrice': 38, 'effUsed': 19, 'wearRate': 1})
            page.add_init_script(f"""
                const FIXED = Date.parse('2026-12-15T12:00:00+07:00');
                const OrigDate = Date;
                class MockDate extends OrigDate {{
                    constructor(...args) {{ super(...(args.length ? args : [FIXED])); }}
                    static now() {{ return FIXED; }}
                }}
                window.Date = MockDate;
                localStorage.setItem('vroomi_logs_v1', {json.dumps(json.dumps(seed_logs))});
            """)
            page.goto(url, wait_until='domcontentloaded')
            page.click('#tab-btn-history')
            # Verify >7 days load-more button in Dec (10 days -> 7 shown, 3 remaining)
            expect(page.locator('#btn-history-more')).to_be_visible()
            expect(page.locator('#btn-history-more')).to_contain_text('เหลืออีก 3 วัน')
            page.click('#btn-history-more')
            expect(page.locator('[data-toggle-day="2026-12-01"]')).to_be_visible()
            # Navigate to previous month via #history-period-nav
            page.locator('#history-period-nav [data-hist-nav="prev-month"]').click()
            expect(page.locator('[data-toggle-day="2026-11-10"]')).to_be_visible()
            # Multi-shift day 2026-11-10: verify clear Edit & Delete buttons inside history list
            if not page.locator('#history-list [data-edit="201"]').is_visible():
                page.locator('[data-toggle-day="2026-11-10"]').click()
            expect(page.locator('#history-list [data-edit="201"]')).to_contain_text('แก้ไข')
            expect(page.locator('#history-list [data-del="201"]')).to_contain_text('ลบ')
            expect(page.locator('#history-list [data-del="203"]')).to_contain_text('ลบ')
            # Also verify Calendar day detail on multi-shift + expense day 2026-11-10
            page.locator('#cal-grid [data-iso="2026-11-10"]').click()
            expect(page.locator('#cal-day-detail [data-edit="201"]')).to_be_visible()
            expect(page.locator('#cal-day-detail [data-del="203"]')).to_be_visible()
            # Edit cross-month record id=201 -> payout 950 -> save -> verify updated
            page.locator('#cal-day-detail [data-edit="201"]').click()
            assert page.locator('#inp-date').input_value() == '2026-11-10'
            page.fill('#inp-payout', '950')
            page.click('#btn-save-today')
            updated_logs = page.evaluate("() => JSON.parse(localStorage.getItem('vroomi_logs_v1') || '[]')")
            rec201 = next(r for r in updated_logs if r['id'] == 201)
            assert rec201['payout'] == 950 and rec201['isoDate'] == '2026-11-10', rec201
            # Delete cross-month expense id=203 with confirm + Undo
            page.click('#tab-btn-history')
            page.locator('#history-list [data-del="203"]').click()
            expect(page.locator('#modal-confirm')).to_be_visible()
            page.click('#btn-confirm-ok')
            expect(page.locator('#vroomi-undo-msg')).to_contain_text('เลิกทำ')
            after_del = page.evaluate("() => JSON.parse(localStorage.getItem('vroomi_logs_v1') || '[]')")
            assert all(r['id'] != 203 for r in after_del)
            page.click('#btn-vroomi-undo')
            expect(page.locator('#vroomi-undo-msg')).to_contain_text('กู้คืน')
            after_undo = page.evaluate("() => JSON.parse(localStorage.getItem('vroomi_logs_v1') || '[]')")
            assert any(r['id'] == 203 for r in after_undo)
            assert not errors, errors
            ctx.close()
            print('PASS 2: Cross-month & >7-day Edit/Delete + Calendar multi-shift/expense + Confirm/Undo')

            # 3. Vroomi Life savings hides category + Wear rate soft warning
            ctx = browser.new_context(viewport={'width': 375, 'height': 812}, timezone_id='Asia/Bangkok')
            page = ctx.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.goto(url, wait_until='domcontentloaded')
            # 3A: Vroomi Life -> จดรายจ่าย -> + 🐷 ออมเงิน hides หมวดรายจ่าย
            page.click('#tab-btn-life')
            page.wait_for_selector('#vroomi-life [role="tab"]:has-text("จดรายจ่าย")')
            page.click('#vroomi-life [role="tab"]:has-text("จดรายจ่าย")')
            cat_label = page.locator('#vroomi-life label:has-text("หมวดรายจ่าย")')
            expect(cat_label).to_be_visible()
            page.click('#vroomi-life button:has-text("+ 🐷 ออมเงิน")')
            expect(cat_label).to_be_hidden()
            expect(page.locator('#vroomi-life')).to_contain_text('เก็บออมไม่นับเป็นรายจ่าย')
            # Switch back to expense -> visible again; switch select to deposit -> hidden again
            type_sel = page.locator('#vroomi-life label:has-text("ประเภท") select')
            type_sel.select_option('expense')
            expect(cat_label).to_be_visible()
            type_sel.select_option('deposit')
            expect(cat_label).to_be_hidden()

            # 3B: Wear rate soft warning (>5 baht/km) without blocking save
            page.click('#tab-btn-today')
            page.click('#btn-open-vehicle')
            page.wait_for_selector('#cfg-wear')
            if not page.locator('#cfg-wear').is_checked():
                page.click('#cfg-wear')
            page.fill('#cfg-wear-rate', '300')
            expect(page.locator('#cfg-wear-warn')).to_be_visible()
            expect(page.locator('#cfg-wear-warn')).to_contain_text('ต่อ 1 กม.')
            expect(page.locator('#cfg-wear-warn')).to_contain_text('30,000')
            # Preset ฿1 clears warning
            page.click('.cfg-wear-preset[data-wear-preset="1"]')
            expect(page.locator('#cfg-wear-warn')).to_be_hidden()
            # Re-enter 20 and verify save is NOT blocked
            page.fill('#cfg-wear-rate', '20')
            expect(page.locator('#cfg-wear-warn')).to_be_visible()
            page.click('#btn-save-vehicle')
            if page.locator('#wear-dialog[open]').count() > 0:
                page.click('#wear-confirm')
            expect(page.locator('#modal-vehicle')).to_be_hidden()
            cfg = page.evaluate("""() => {
                const k = Object.keys(localStorage).find(x => x.endsWith('vroomi_cfg_v1'));
                return k ? JSON.parse(localStorage.getItem(k) || '{}') : {};
            }""")
            assert cfg.get('wearRate') == 20, cfg
            assert not errors, errors
            ctx.close()
            print('PASS 3: Vroomi Life hides category on ออมเงิน + Wear rate soft warning (non-blocking)')

            # 4. Trial -> First AI Scan Nudge (trial + ai_total_count === 0 -> 1-Tap AI Scan + dismissible; hidden if ai_total_count > 0)
            now_ms = 1797331200000
            state['owner'] = 'sub-trial-0'
            state['me'] = {
                'configured': True,
                'loggedIn': True,
                'user': {'id': 'sub-trial-0', 'sub': 'sub-trial-0', 'name': 'Driver Test', 'email': 'driver@example.com'},
                'trial': {'line': 'https://lin.ee/759yQP1', 'qr': ''}
            }
            state['trial'] = {
                'ok': True, 'owner': 'sub-trial-0', 'tier': 'active',
                'plan_status': 'trial', 'ai_total_count': 0, 'total': 0,
                'remaining': 5, 'limit': 5, 'now': now_ms, 'end': now_ms + 7 * 86400000
            }
            ctx = browser.new_context(viewport={'width': 375, 'height': 812}, timezone_id='Asia/Bangkok')
            page = ctx.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.goto(url, wait_until='domcontentloaded')
            expect(page.locator('#trial-first-scan-nudge')).to_be_visible(timeout=5000)
            # 1-Tap opens AI Scan modal immediately
            page.click('#btn-trial-first-scan')
            expect(page.locator('#modal-ai-scan')).to_be_visible()
            page.click('#btn-ai-scan-x')
            # Dismiss hides it and persists across reload
            page.click('#btn-trial-first-scan-dismiss')
            expect(page.locator('#trial-first-scan-nudge')).to_be_hidden()
            page.reload(wait_until='domcontentloaded')
            page.wait_for_selector('#inp-payout')
            page.wait_for_timeout(400)
            expect(page.locator('#trial-first-scan-nudge')).to_be_hidden()
            assert not errors, errors
            ctx.close()

            # Verify hidden when ai_total_count > 0
            state['owner'] = 'sub-trial-1'
            state['me']['user']['id'] = 'sub-trial-1'
            state['me']['user']['sub'] = 'sub-trial-1'
            state['trial'] = {
                'ok': True, 'owner': 'sub-trial-1', 'tier': 'active',
                'plan_status': 'trial', 'ai_total_count': 1, 'total': 1,
                'remaining': 4, 'limit': 5, 'now': now_ms, 'end': now_ms + 7 * 86400000
            }
            ctx = browser.new_context(viewport={'width': 375, 'height': 812}, timezone_id='Asia/Bangkok')
            page = ctx.new_page()
            page.goto(url, wait_until='domcontentloaded')
            page.wait_for_selector('#trial-menu:has-text("เหลือ 7 วัน")')
            expect(page.locator('#trial-first-scan-nudge')).to_be_hidden()
            ctx.close()
            print('PASS 4: Trial First AI Scan Nudge shows at 0 scans, 1-Tap opens AI Scan, dismisses cleanly, hidden at >=1 scan')

            browser.close()
    finally:
        server.shutdown()


if __name__ == '__main__':
    main()
