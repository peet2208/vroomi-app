"""Local browser regressions. No production host, database or OAuth access.

Install Playwright for Python and run from the patched repo. Pass the V2.4 file
paths exported from the baseline commit to exercise the real upgrade path.
Use --v252-index/--v252-sw and --v253-index/--v253-sw, --v254-index/--v254-sw with the corresponding
release files for monthly-summary and two-tab upgrade checks. Use --rc1-index/--rc1-sw and --rc2-index/--rc2-sw for V3 RC1 and RC2.
For --v301-index/--v301-sw pass --v301-ev from the same release to match its pinned EV script.
"""
import argparse
import csv
from contextlib import contextmanager
from datetime import datetime, timezone
import json
import re
from pathlib import Path
import struct
import socket
from threading import Thread
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / 'public'
CSS = 'safe-area-inset-bottom'
K = 'vroomi_'
ACCOUNT = 'vroomi_trust_scope_v1:account:fixture-account:' + K
SAMPLES = {'live': False, 'prices': {'g95': 38.19}, 'priceMeta': {'g95': {'live': False}}}


@contextmanager
def serve(legacy_html, legacy_sw, legacy_ev=None):
    state = {'release': '25', 'broken_shell': False, 'private_requests': []}
    current_html = (PUBLIC / 'index.html').read_bytes()
    current_sw = (PUBLIC / 'sw.js').read_bytes()
    icon = (PUBLIC / 'apple-touch-icon.png').read_bytes()
    manifest = (PUBLIC / 'manifest.json').read_bytes()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if state.get('disconnect'):
                self.close_connection = True
                self.connection.shutdown(socket.SHUT_RDWR)
                return
            path = self.path.split('?')[0]
            status = 200
            headers = {}
            if path in ('/', '/index.html'):
                data, mime = ((legacy_html if state['release'] == '24' else current_html), 'text/html; charset=utf-8')
                if state['broken_shell']:
                    status, data = 503, b'<p>fixture unavailable</p>'
            elif path == '/sw.js':
                data, mime = (legacy_sw if state['release'] == '24' else current_sw), 'application/javascript'
            elif path == '/api/me':
                state['private_requests'].append(path)
                owner = state.get('owner', 'fixture-account')
                user = {'id':owner,'sub':owner,'email':owner+'@example.invalid'} if state.get('cloud') else None
                data, mime = json.dumps({'configured': True, 'loggedIn': bool(user), 'user': user}).encode(), 'application/json'
            elif path == '/api/sync' and state.get('cloud'):
                state['private_requests'].append(path)
                owner = state.get('owner', 'fixture-account')
                if self.headers.get('X-Vroomi-Owner') != owner:
                    status = 409 if self.headers.get('X-Vroomi-Owner') else 428
                    data = b'{"ok":false}'
                    if status == 428:
                        headers['X-Vroomi-Update-Required'] = 'trust003-v2'
                else:
                    data = json.dumps({'ok': True,'accountId':owner,'owner':owner,
                        'updatedAt':state['cloud_revision'],'payload':state['cloud_payload']}).encode()
                mime = 'application/json'
            elif path == '/api/oil-prices':
                status = state.get('oil_status', 200)
                data, mime = json.dumps(state.get('oil_prices', SAMPLES)).encode(), 'application/json'
            elif path == '/manifest.json':
                data, mime = manifest, 'application/manifest+json'
            elif path == '/ev-charge-calc.js':
                data = legacy_ev if state['release'] == '24' and legacy_ev is not None else (PUBLIC / 'ev-charge-calc.js').read_bytes()
                mime = 'application/javascript'
                if state.get('broken_module'):
                    data = b'// wrong release'
                    state['module_mismatch_seen'] = True
            elif path == '/styles.css':
                data, mime = (PUBLIC / 'styles.css').read_bytes(), 'text/css'
            elif path.startswith(('/illustrations/', '/fonts/', '/icons/', '/assets/')) and (PUBLIC / path.lstrip('/')).is_file():
                asset = PUBLIC / path.lstrip('/')
                data, mime = asset.read_bytes(), {'.woff2': 'font/woff2', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png'}[asset.suffix]
            elif path.endswith(('.jpg', '.png', '.ico')):
                data, mime = icon, 'image/png'
            elif path in ('/guide', '/privacy'):
                data, mime = b'<h1>fixture guide</h1>', 'text/html'
            else:
                status, data, mime = 404, b'unknown fixture route', 'text/plain'
            if state.get('next_release') and path in ('/', '/index.html', '/sw.js'):
                if b'v3.2.9' in data:
                    data = data.replace(b'v3.2.9-r1', b'v3.2.10-r1').replace(b'v3.2.9', b'v3.2.10', 1).replace(b'v3.2.8', b'v3.2.9')
                else:
                    data = data.replace(b'v3.2.0', b'v3.2.1').replace(b'v3.2.1', b'v3.2.2', 1)
            self.send_response(status)
            self.send_header('Content-Type', mime)
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(data)))
            for key, value in headers.items():
                self.send_header(key, value)
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            if self.path.split('?')[0] != '/api/sync' or not state.get('cloud'):
                self.send_error(404)
                return
            request = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            state['sync_requests'].append(request)
            owner = state.get('owner', 'fixture-account')
            assert self.headers.get('X-Vroomi-Owner') == owner
            assert request['syncVersion']==2 and request['accountId']==owner
            if state.get('force_conflict'):
                state['force_conflict']=False
                state['cloud_revision']+=1
            result = {'owner':owner,'updatedAt':state['cloud_revision'],'payload':state['cloud_payload']}
            if request['baseUpdatedAt'] != state['cloud_revision']:
                status=409
                result.update(ok=False,error='stale_revision')
            else:
                status=200
                state['cloud_revision']+=1
                state['cloud_payload']=request['payload']
                result.update(ok=True,updatedAt=state['cloud_revision'],payload=state['cloud_payload'],conflicts=[])
            content=json.dumps(result).encode()
            self.send_response(status)
            self.send_header('Content-Type','application/json')
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Length',str(len(content)))
            self.end_headers()
            self.wfile.write(content)

    http = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    thread = Thread(target=http.serve_forever, daemon=True)
    thread.start()
    try:
        yield f'http://127.0.0.1:{http.server_port}/', state
    finally:
        http.shutdown()
        http.server_close()
        thread.join()


def boot(browser, url, data=None, when=(2026, 12, 11, 15), mobile=False, blocked_storage=False):
    context = browser.new_context(
        viewport={'width': 390, 'height': 844}, is_mobile=mobile, has_touch=True,
        timezone_id='America/Los_Angeles', ignore_https_errors=False
    )
    # Production provider calls are intercepted at the HTTP fixture. Third-party assets
    # from the legacy HTML are stalled locally using offline isolation via the browser.
    context.route('https://**/*', lambda route: route.abort())
    page = context.new_page()
    page.set_default_timeout(9000)
    page.set_default_navigation_timeout(22000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    if data:
        page.add_init_script('''(() => {
          if (sessionStorage.getItem('fixture-seeded')) return;
          for (const [key,val] of Object.entries('''+json.dumps(data)+''')) {
            localStorage.setItem(key, JSON.stringify(val));
          }
          sessionStorage.setItem('fixture-seeded','1');
        })()''')
    if blocked_storage:
        page.add_init_script("""Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked fixture', 'SecurityError'); } });""")
    clock(page, when)
    page.goto(url, wait_until='domcontentloaded')
    wait_until_true(page, "document.querySelector('#inp-date')?.value")
    return page, errors


def clock(page, value):
    page.clock.set_fixed_time(datetime(*value, tzinfo=timezone.utc))


def state(page, key):
    return page.evaluate('key => JSON.parse(localStorage.getItem(key))', key)


def wait_until_true(page, expression):
    # Playwright's in-page wait_for_function can use eval on retry under a strict CSP.
    for _ in range(250):
        if page.evaluate(expression):
            return
        page.wait_for_timeout(100)
    raise AssertionError(expression)


def click(page, id):
    page.locator('#' + id).click()


def change(page, id, value):
    page.locator('#' + id).evaluate('''(input,value) => {
      input.value=String(value);
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
    }''', value)


def run_safety_tests(browser, legacy_html, legacy_sw, mobile):
    with serve(legacy_html, legacy_sw) as (url, fixtures):
        icon = (PUBLIC / 'apple-touch-icon.png').read_bytes()
        assert icon[:8] == b'\x89PNG\r\n\x1a\n' and struct.unpack('>II', icon[16:24]) == (180, 180)
        assert CSS in (PUBLIC / 'index.html').read_text()

        page, errors = boot(browser,url,{
            K+'cfg_v1':{'fuelId':'g95','price':35,'eff':14,'manualPrice':True,'rentalOn':True,'rentalAmt':240},
            K+'carcare_v1':{'taxDate':'2026-12-28'}
        },mobile=mobile)
        assert page.locator('meta[name="viewport"]').get_attribute('content').endswith('viewport-fit=cover')
        assert page.locator('link[rel="apple-touch-icon"]').get_attribute('sizes') == '180x180'
        expect(page.locator('#inp-date')).to_have_value('2026-12-11')
        click(page,'btn-care-home-dismiss')
        assert state(page,K+'care_home_dismiss_v1') == '2026-12-05'
        click(page,'btn-timer-start')
        click(page,'btn-toggle-tip')
        change(page,'inp-tip',25.25)
        click(page,'btn-tip-add-custom')
        clock(page,(2026,12,11,19))
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
        assert page.locator('#inp-date').input_value() == '2026-12-11'
        assert page.locator('#care-home-banner').get_attribute('data-week-key') == '2026-12-12'
        assert page.locator('#care-home-banner').is_visible()
        click(page,'btn-timer-stop')
        assert page.locator('#inp-hours').input_value() == '4'
        assert state(page,K+'tip_draft_v1')['byDate']['2026-12-11'] == [25.25]
        change(page,'inp-payout',650)
        change(page,'inp-km',80)
        page.reload(wait_until='domcontentloaded')
        assert page.locator('#inp-date').input_value() == '2026-12-11'
        assert page.locator('#inp-payout').input_value() == '650'
        click(page,'btn-save-today')
        row=state(page,K+'logs_v1')[0]
        assert row['isoDate']=='2026-12-11' and row['hours']==4 and row['tip']==25.25, row
        assert state(page,K+'daily_fixed_v1')=={'2026-12-11':240}
        assert state(page,K+'tip_draft_v1')['byDate']=={}
        assert page.locator('#inp-date').input_value() == '2026-12-11'
        assert not errors,errors
        page.context.close()
        print('PASS Bangkok Friday 22:00 to Saturday 02:00, draft reload, 4h, tips, fixed cost and Saturday banner',flush=True)

        probe = '<b data-vroomi-probe="text">กรุงเทพ & กะดึก</b>'
        record = {'id':100,'isoDate':'2026-12-11','shortDate':'11 ธ.ค.','date':probe,
                  'platform':probe,'payout':500,'km':30,'hours':4,'unitPrice':35,'effUsed':14,
                  'extra':30,'extraItems':[{'label':probe,'amount':30}],'note':probe,
                  'energyCost':75,'cashFlow':395,'net':395}
        refuels = [{'id':200+i,'isoDate':'2026-12-11','fuelId':'g95','fuelKind':'main','unit':probe,
                    'brand':probe,'odo':1000+i*100,'baht':120,'liters':8,'price':15,'fullTank':True} for i in range(2)]
        page, errors=boot(browser,url,{K+'logs_v1':[record],K+'fuel_logs_v1':refuels},mobile=mobile)
        click(page,'tab-btn-history')
        assert page.locator('#history-list').text_content().count(probe)>=2
        expect(page.locator('[data-toggle-day="2026-12-11"]')).to_contain_text('11 ธ.ค. 2569')
        assert page.locator('[data-vroomi-probe]').count()==0
        page.locator('[data-edit="100"]').click()
        assert page.locator('#inp-note').input_value()==probe
        assert page.locator('[data-exp-lbl]').first.input_value()==probe
        click(page,'tab-btn-tools')
        click(page,'driver-vehicle-open')
        click(page,'sub-btn-fuellog')
        assert probe in page.locator('#fl-history-list').text_content()
        assert page.locator('[data-vroomi-probe]').count()==0
        assert not errors,errors
        page.context.close()
        print('PASS untrusted note/platform/date/expense/brand/unit remain plain text in history, edit and fuel views',flush=True)


def run_stage2_preview(browser, legacy_html, legacy_sw, mobile):
    with serve(legacy_html, legacy_sw) as (url, _):
        # Inert sentinels make attribute or element injection observable even
        # when the app's CSP blocks script execution.
        label = 'ทางด่วน" data-restore-probe="attribute"><span id="restore-probe">fixture</span>'
        backup = {'app':'Vroomi','logs':[{
            'id':815,'isoDate':'2026-12-11','date':'11 ธ.ค.','platform':'Grab','payout':500,
            'km':30,'hours':2,'unitPrice':35,'effUsed':14,'mode':'auto','energyCost':75,
            'extra':30,'cashFlow':395,'net':395,
            'extraItems':[{'label':label,'amount':30,'categoryCode':'toll'}],
            'plusFinance':{'version':1,'grossSatang':60000,'platformFeeSatang':10000,'withholdingSatang':0},
            'plusShiftPeriod':'morning'
        }]}
        for query in ['', '?plus=preview']:
            page, errors = boot(browser,url+query,mobile=mobile)
            finance = page.locator('#plus-finance-panel')
            assert finance.is_visible() == bool(query)
            assert not finance.evaluate('(panel) => panel.open')
            page.locator('#inp-restore-json').set_input_files({
                'name':'untrusted-fixture.json','mimeType':'application/json',
                'buffer':json.dumps(backup).encode()
            })
            click(page,'btn-confirm-ok')
            click(page,'tab-btn-history')
            page.locator('[data-edit="815"]').click()
            expect(page.locator('[data-exp-lbl]').first).to_have_value(label)
            expect(page.locator('[data-exp-amt]').first).to_have_value('30')
            assert page.locator('#restore-probe, [data-restore-probe]').count()==0
            if query:
                expect(page.get_by_label('หมวดค่าใช้จ่าย (ไม่บังคับ)')).to_have_value('toll')
                finance.locator('summary').click()
                expect(page.locator('#plus-gross')).to_have_value('600.00')
                expect(page.locator('#plus-shift-period')).to_have_value('morning')
            change(page,'inp-note','ทดสอบบันทึกหลังเปิดแก้ไข')
            click(page,'btn-save-today')
            if page.locator('#btn-confirm-ok').is_visible():
                click(page,'btn-confirm-ok')
            wait_until_true(page, "JSON.parse(localStorage.getItem('vroomi_logs_v1'))?.[0]?.note === 'ทดสอบบันทึกหลังเปิดแก้ไข'")
            row=state(page,K+'logs_v1')[0]
            assert row['extraItems'][0]=={'label':label,'amount':30,'categoryCode':'toll'}
            assert row['plusFinance']['withholdingSatang']==0 and row['plusShiftPeriod']=='morning'
            click(page,'tab-btn-history')
            assert page.locator('#plus-coach-open').is_visible()==bool(query)
            assert not page.locator('#plus-coach').is_visible()
            if query:
                page.evaluate("window.print = () => { window.printed = document.body.classList.contains('vroomi-plus-print'); }")
                click(page,'plus-print-open')
                click(page,'plus-print-button')
                assert page.evaluate('window.printed') is True
                expect(page.locator('#plus-print-sheet h1')).to_have_text('Vroomi | สรุปรายได้และค่าใช้จ่าย')
                pdf = page.pdf(prefer_css_page_size=True)
                assert pdf.startswith(b'%PDF-') and len(pdf)>5000
                assert re.search(rb'/MediaBox\s*\[0 0 59[456]\.[0-9]+ 84[012]\.[0-9]+\]',pdf)
                page.evaluate("window.dispatchEvent(new Event('afterprint'))")
                assert page.locator('#plus-print-sheet').inner_html()==''
            assert not errors, errors
            page.context.close()
    print('PASS JSON restore edit stays plain text with Preview OFF and ON, Plus fields persist, and Chrome generates A4 PDF',flush=True)


def run_cloud_client(browser, legacy_html, legacy_sw, mobile):
    with serve(legacy_html,legacy_sw) as (url, fixtures):
        fixtures.update(cloud=True,cloud_revision=101,cloud_payload={'config':{'eff':14},'logs':[]},
                        sync_requests=[],force_conflict=True)
        page,errors=boot(browser,url,mobile=mobile)
        expect(page.locator('#header-sync-dot')).to_be_visible()
        expect(page.locator('#first-log-example')).to_be_visible()
        click(page, 'first-log-example')
        click(page, 'first-log-example')
        assert fixtures['sync_requests']==[] and not fixtures['cloud_payload']['logs']
        change(page,'inp-payout',625.5)
        change(page,'inp-km',35)
        click(page,'btn-save-today')
        key = ACCOUNT+'meta_v1'
        wait_until_true(page, f'JSON.parse(localStorage.getItem("{key}"))?.lastBackupAt')
        assert [post['baseUpdatedAt'] for post in fixtures['sync_requests'][:2]]==[101,102]
        assert [r['payout'] for r in fixtures['cloud_payload']['logs']] == [625.5]
        expect(page.locator('#first-log-guide')).to_be_hidden()
        # A browser already bound to another Google account cannot post its local data.
        count=len(fixtures['sync_requests'])
        other,e=boot(browser,url,{K+'sync_settings_v2':{'owner':'different-account','edits':{}},
            K+'logs_v1':[{'id':9001,'isoDate':'2026-12-11','payout':999}]},mobile=mobile)
        expect(other.locator('#header-sync-dot')).to_be_visible()
        wait_until_true(other, f'JSON.parse(localStorage.getItem("{ACCOUNT}logs_v1"))?.length === 1')
        expect(other.locator('#first-log-guide')).to_be_hidden()
        click(other,'btn-header-sync')
        expect(other.locator('#trust-recover-legacy')).to_be_hidden()
        assert len(fixtures['sync_requests'])==count and state(other,K+'logs_v1')[0]['payout']==999
        assert not errors and not e,(errors,e)
        other.context.close()
        page.context.close()
        print('PASS guarded revision sync retries 409 and rejects import of legacy data bound to another account',flush=True)


def run_safe_update(browser, html, sw, legacy_ev=None):
    run_upgrade(browser, html, sw, True, '3.0.1', legacy_ev)
    # Start on the candidate and offer another release to exercise its own UI.
    with serve(html, sw) as (url, fixtures):
        page, errors = boot(browser, url, mobile=True)
        wait_until_true(page, 'Boolean(navigator.serviceWorker.controller)')
        page.evaluate("""async () => {
          localStorage.setItem('fixture-pending','untouched');
          await new Promise((resolve,reject) => {
            const req=indexedDB.open('ledger',1);
            req.onupgradeneeded=()=>req.result.createObjectStore('rows').put('saved',1);
            req.onsuccess=()=>{req.result.close();resolve()};
            req.onerror=reject;
          });
        }""")
        click(page, 'btn-timer-start')
        timer = state(page, K+'shift_timer_v1')
        assert timer['status']=='running'
        fixtures.update(next_release=True, broken_module=True)
        page.evaluate('navigator.serviceWorker.getRegistration().then(r=>r.update()).then(()=>true,()=>false)')
        wait_until_true(page,'navigator.serviceWorker.getRegistration().then(r=>!r.installing && !r.waiting)')
        assert fixtures.get('module_mismatch_seen')
        assert page.evaluate("fetch('/ev-charge-calc.js').then(r=>r.text()).then(s=>s.length>1000)")
        page.context.set_offline(True)
        wait_until_true(page, '!navigator.onLine')
        fixtures['broken_module'] = False
        page.context.set_offline(False)
        expect(page.locator('#vroomi-update-now')).to_be_visible(timeout=15000)
        for width in (320,360,390,430):
            page.set_viewport_size({'width':width,'height':740})
            assert page.locator('#vroomi-update-banner').evaluate(
                'el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().right<=innerWidth')
        click(page,'vroomi-update-later')
        page.evaluate("window.dispatchEvent(new Event('online'))")
        expect(page.locator('#vroomi-update-banner')).to_be_hidden()
        other = page.context.new_page()
        other.goto(url, wait_until='domcontentloaded')
        wait_until_true(other, "document.querySelector('#inp-date')?.value")
        other.on('pageerror',lambda error:errors.append(str(error)))
        assert other.locator('meta[name=vroomi-release]').get_attribute('content')=='v3.2.1'
        change(other, 'inp-payout', 379)
        other.evaluate("document.getElementById('modal-feedback').classList.remove('hidden')")
        other.evaluate("document.getElementById('vroomi-update-now').click()")
        assert other.evaluate("navigator.serviceWorker.getRegistration().then(r=>!!r.waiting)")
        other.evaluate("document.getElementById('modal-feedback').classList.add('hidden')")
        change(other, 'fb-message', 'unsaved fixture')
        click(other, 'vroomi-update-now')
        assert other.locator('#fb-message').input_value()=='unsaved fixture'
        assert other.evaluate("navigator.serviceWorker.getRegistration().then(r=>!!r.waiting)")
        change(other, 'fb-message', '')
        navigations = []
        other.on('framenavigated', lambda f: navigations.append(f.url) if f==other.main_frame else None)
        with other.expect_navigation(wait_until='domcontentloaded'):
            click(other, 'vroomi-update-now')
        wait_until_true(other, "document.querySelector('#inp-date')?.value")
        assert other.locator('#inp-payout').input_value()=='379'
        assert state(other,K+'shift_timer_v1')==timer
        assert other.evaluate("localStorage.getItem('fixture-pending')")=='untouched'
        assert other.evaluate("""() => new Promise(resolve=>{
          const req=indexedDB.open('ledger');
          req.onsuccess=()=>{
            const row=req.result.transaction('rows').objectStore('rows').get(1);
            row.onsuccess=()=>resolve(row.result);
          };
        })""")=='saved'
        assert page.locator('meta[name=vroomi-release]').get_attribute('content')=='v3.2.1'
        assert other.locator('meta[name=vroomi-release]').get_attribute('content')=='v3.2.2'
        other.context.set_offline(True)
        assert other.evaluate("fetch('/ev-charge-calc.js').then(r=>r.ok)")
        assert len(navigations)==1 and not errors, (navigations, errors)
        page.context.close()
        print('PASS online retry, defer, modal guard, single reload, timer, IndexedDB and offline EV')


def run_upgrade(browser, legacy_html, legacy_sw, mobile, source='2.4', legacy_ev=None):
    with serve(legacy_html, legacy_sw, legacy_ev) as (url, fixtures):
        fixtures['release']='24'
        old, errors=boot(browser,url,mobile=mobile)
        wait_until_true(old, 'Boolean(navigator.serviceWorker.controller)')
        if source in ('3.0.1', '3.0.2', '3.0.3'):
            click(old, 'btn-timer-start')
            original_timer = state(old, K+'shift_timer_v1')
        change(old,'inp-payout',555.25)
        assert old.locator('#inp-payout').input_value()=='555.25'
        old.evaluate("window.legacyDocumentIsAlive = true")

        # A partial rollout cannot install a worker whose release shell is unavailable.
        fixtures['release']='25'
        fixtures['broken_shell']=True
        old.evaluate('navigator.serviceWorker.getRegistration().then(r => r.update()).then(() => true, () => false)')
        wait_until_true(old, 'navigator.serviceWorker.getRegistration().then(r => !r.installing && !r.waiting)')
        assert old.evaluate('window.legacyDocumentIsAlive') is True
        assert old.locator('#inp-payout').input_value()=='555.25'
        fixtures['broken_shell']=False
        old.evaluate('navigator.serviceWorker.getRegistration().then(r => r.update()).then(() => true, () => false)')
        wait_until_true(old, 'navigator.serviceWorker.getRegistration().then(r => Boolean(r.waiting))')
        assert old.locator('#inp-payout').input_value()=='555.25'

        new=old.context.new_page()
        new_errors=[]
        new.on('pageerror',lambda error:new_errors.append(str(error)))
        new.set_default_navigation_timeout(22000)
        new.goto(url,wait_until='domcontentloaded')
        new.wait_for_selector('#vroomi-update-now')
        assert new.locator('meta[name="vroomi-release"]').get_attribute('content')==('v'+source if source in ('3.0.1','3.0.2','3.0.3') else 'v3.2.1')
        change(new,'inp-payout',712.35)
        change(new,'inp-km',70)
        new.evaluate('Promise.all(["vroomi-shell-v2.5.0-rc1", "vroomi-assets-v2.5.0-rc4", "vroomi-assets-v2.5.1", "vroomi-assets-v2.5.4", "vroomi-assets-v3.2.0", "vroomi-assets-v3.2.2", "unrelated-cache"].map(k => caches.open(k)))')
        with new.expect_navigation(wait_until='domcontentloaded',timeout=18000):
            click(new,'vroomi-update-now')
        wait_until_true(new, "document.querySelector('#inp-date')?.value")
        assert new.locator('#inp-payout').input_value()=='712.35'
        assert new.locator('#inp-km').input_value()=='70'
        if source in ('3.0.1', '3.0.2', '3.0.3'):
            assert state(new, K+'shift_timer_v1') == original_timer
            expect(new.locator('#btn-timer-pause')).to_be_visible()
        assert old.evaluate('window.legacyDocumentIsAlive') is True
        assert old.locator('#inp-payout').input_value()=='555.25'
        names = set(new.evaluate('caches.keys()'))
        if source in ('3.0.1','3.0.2','3.0.3'):
            assert 'vroomi-shell-v'+source not in names
        elif source in ('2.5.3', '2.5.4', '3.0.0-rc1', '3.0.0-rc2'):
            assert 'vroomi-shell-v' + source not in names
        else:
            assert 'vroomi-static-v2.4.0' in names
        assert {"vroomi-shell-v3.2.1", "vroomi-assets-v3.2.0",
                "vroomi-assets-v3.2.2", "unrelated-cache"}.issubset(names), names
        assert names.isdisjoint({"vroomi-assets-v2.5.4", "vroomi-shell-v2.5.0-rc1", "vroomi-assets-v2.5.0-rc4", "vroomi-assets-v2.5.1"}), names
        fixtures['disconnect'] = True
        if mobile:
            old.context.set_offline(True)
        new.reload(wait_until='domcontentloaded')
        wait_until_true(new, "document.querySelector('#inp-date')?.value")
        assert new.locator('meta[name="vroomi-release"]').get_attribute('content')=='v3.2.1'
        assert new.locator('#inp-payout').input_value()=='712.35'
        for level in ('empty','low','medium','full'):
            asset = '/illustrations/pocket-jar-' + level + '.webp'
            assert new.evaluate("""async path => {
                const cache = await caches.open('vroomi-assets-v3.2.1');
                const hit = await cache.match(path);
                const img = new Image();
                img.src = path;
                await img.decode();
                return hit?.ok && img.naturalWidth === 384 && img.naturalHeight === 384;
            }""", asset)
        assert new.evaluate("""async () => {
            const cache = await caches.open('vroomi-assets-v3.2.1');
            const hit = await cache.match('/assets/vroomi-plus-optin-card.webp');
            return Boolean(hit && hit.ok);
        }""")
        # Guarded requests bypass the worker. Legacy probes get an explicit,
        # non-cacheable failure when the origin is offline.
        assert new.evaluate('''async () => {
            const checks = [
                fetch('/api/me', {headers:{'X-Vroomi-Client':'trust003-v2'}}),
                fetch('/api/sync', {headers:{'X-Vroomi-Owner':'fixture-account'}}),
                fetch('/auth/google')
            ];
            const blocked = await Promise.all(checks.map(p => p.then(() => false, () => true)));
            const legacy = await Promise.all(['/api/me','/api/sync'].map(path => fetch(path)));
            return blocked.every(Boolean) && legacy.every(r =>
                r.status === 503 && r.headers.get('Cache-Control') === 'no-store');
        }''')
        assert not errors and not new_errors,(errors,new_errors)
        old.context.close()
        print(f'PASS real V{source} → V3.2.1 SW failure, waiting, opt-in, two tabs, draft + offline shell and no private cache',flush=True)


def run_monthly_summary(browser, base_html, base_sw, mobile, downloads):
    dates = ['2026-11-30', *[f'2026-12-0{i}' for i in range(1, 7)]]
    rows = [
        dict(id=100 + i, isoDate=iso, date='วันเก่า 08:15', shortDate='วันเก่า',
             platform='Grab', payout=500 + i * 10, km=40, hours=2,
             fuelId='g95', unitPrice=35, effUsed=14, energyCost=100,
             extra=0, cashFlow=400 + i * 10, net=400 + i * 10)
        for i, iso in enumerate([*dates, dates[0]])
    ]
    fixed = {iso: 50 for iso in dates}
    tax = {iso: 10 for iso in dates}
    config = dict(fuelId='g95', price=35, eff=14, manualPrice=True,
                  rentalOn=False, taxInsOn=False, confirmBeforeSave=False)
    data = {K+'cfg_v1': config, K+'logs_v1': rows, K+'daily_fixed_v1': fixed,
            K+'daily_tax_v1': tax}

    def totals(page):
        return [page.locator('#'+id).text_content() for id in
                ['sum-total-net', 'sum-cash-sub', 'sum-count', 'sum-days-count', 'sum-avg', 'sum-km']]

    def select(page, mode):
        page.locator(f'[data-filter="{mode}"]').click()

    def upgrade(page):
        page.evaluate('navigator.serviceWorker.getRegistration().then(r => r.update())')
        expect(page.locator('#vroomi-update-now')).to_be_visible()
        with page.expect_navigation(wait_until='domcontentloaded'):
            click(page, 'vroomi-update-now')
        wait_until_true(page, "document.querySelector('#inp-date')?.value")
        expect(page.locator('meta[name="vroomi-release"]')).to_have_attribute('content', 'v3.2.1')
        wait_until_true(page, "caches.keys().then(keys => keys.includes('vroomi-shell-v3.2.1') && !keys.includes('vroomi-shell-v2.5.2'))")

    def verify_month(page, label, expected_dates):
        expect(page.locator('#cal-month-title')).to_have_text(label)
        expect(page.locator('#cal-month-title svg use')).to_have_attribute('href', '#v-calendar')
        expect(page.locator('#sum-period-lbl')).to_contain_text(label)
        assert page.locator('#history-list [data-toggle-day]').evaluate_all(
            '(rows) => rows.map(row => row.dataset.toggleDay)') == list(reversed(expected_dates))
        assert page.locator('#cal-grid .has-data').count() == len(expected_dates)
        expect(page.locator('#sum-days-count')).to_contain_text(f'{len(expected_dates)} วัน')
        expect(page.locator('#cal-month-sum')).to_contain_text(page.locator('#sum-total-net').text_content())

    def verify_png(page, period, filename, evidence=None):
        page.evaluate('''() => {
            window.summaryText = [];
            if (window.summarySpy) return;
            window.summarySpy = true;
            const draw = CanvasRenderingContext2D.prototype.fillText;
            CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
                window.summaryText.push(String(text));
                return draw.call(this, text, ...args);
            };
        }''')
        expected_net = page.locator('#sum-total-net').text_content()
        with page.expect_download() as result:
            click(page, 'btn-share-summary')
        assert result.value.suggested_filename.startswith(filename)
        text = page.evaluate('window.summaryText')
        assert any(period in line for line in text), text
        assert expected_net in text, (expected_net, text)
        if downloads:
            result.value.save_as(downloads / f'{evidence or filename}.png')

    with serve(base_html, base_sw) as (url, fixtures):
        fixtures['release'] = '24'
        guest, errors = boot(browser, url, data, mobile=mobile)
        guest.emulate_media(reduced_motion='reduce')
        click(guest, 'tab-btn-history')
        dec = totals(guest)
        select(guest, 'all')
        all_totals = totals(guest)
        wait_until_true(guest, 'Boolean(navigator.serviceWorker.controller)')

        fixtures['release'] = '25'
        upgrade(guest)
        click(guest, 'tab-btn-history')
        assert totals(guest) == dec
        verify_month(guest, 'ธันวาคม 2569', dates[1:])
        expect(guest.locator('#btn-cal-current')).not_to_be_visible()
        click(guest, 'btn-cal-prev')
        verify_month(guest, 'พฤศจิกายน 2569', dates[:1])
        nov = totals(guest)
        expect(guest.locator('#sum-count')).to_have_text('2 กะ')
        if downloads:
            guest.locator('#view-history > .cozy-card').first.screenshot(path=downloads / 'vroomi-november-summary.png')
            guest.locator('#viz-cal-panel').screenshot(path=downloads / 'vroomi-november-calendar.png')
        expect(guest.locator('#insight-box')).not_to_be_visible()
        click(guest, 'viz-btn-chart')
        expect(guest.locator('#weekly-compare-title')).to_contain_text('พ.ย. 2569')
        click(guest, 'viz-btn-cal')
        verify_png(guest, 'พฤศจิกายน 2569', 'vroomi-summary-2026-11')
        for _ in range(3):
            click(guest, 'btn-cal-prev')
        expect(guest.locator('#btn-cal-current')).to_be_visible()
        assert guest.locator('#btn-cal-current').bounding_box()['height'] >= 44
        click(guest, 'btn-cal-current')
        verify_month(guest, 'ธันวาคม 2569', dates[1:])

        select(guest, '7d')
        expect(guest.locator('#sum-period-lbl')).to_contain_text('7–13 ธ.ค. 2569')
        click(guest, 'btn-week-prev')
        verify_png(guest, '30 พ.ย. – 6 ธ.ค. 2569', 'vroomi-summary-week-2026-11-30')
        clock(guest, (2026, 12, 6, 15))
        select(guest, '7d')
        expect(guest.locator('#sum-period-lbl')).to_contain_text('30 พ.ย. – 6 ธ.ค. 2569')
        assert totals(guest) == all_totals
        verify_png(guest, '30 พ.ย. – 6 ธ.ค. 2569', 'vroomi-summary-week-2026-11-30', 'vroomi-summary-7d-cross-month')
        clock(guest, (2027, 1, 1, 15))
        select(guest, '7d')
        expect(guest.locator('#sum-period-lbl')).to_contain_text('28 ธ.ค. 2569 – 3 ม.ค. 2570')
        clock(guest, (2026, 12, 11, 15))
        select(guest, 'all')
        assert totals(guest) == all_totals
        expect(guest.locator('#sum-period-lbl')).to_contain_text('30 พ.ย. – 6 ธ.ค. 2569')
        select(guest, 'month')
        click(guest, 'btn-cal-prev')
        assert totals(guest) == nov

        old_day = guest.locator('[data-toggle-day="2026-11-30"]')
        if not guest.locator('[data-edit="100"]').is_visible():
            old_day.click()
        guest.locator('[data-edit="100"]').click()
        assert guest.locator('#inp-date').input_value() == dates[0]
        change(guest, 'inp-payout', 650)
        click(guest, 'btn-save-today')
        click(guest, 'tab-btn-history')
        expect(guest.locator('#cal-month-title')).to_contain_text('พฤศจิกายน 2569')
        assert state(guest, K+'daily_fixed_v1') == fixed
        assert state(guest, K+'daily_tax_v1') == tax
        edited = totals(guest)
        assert edited[0] != nov[0]
        guest.locator('[data-del="100"]').click()
        click(guest, 'btn-confirm-ok')
        expect(guest.locator('#sum-count')).to_have_text('1 กะ')
        expect(guest.locator('#vroomi-undo-bar')).to_have_class(re.compile(r'\bshow\b'))
        guest.locator('#vroomi-undo-bar').get_by_role('button', name=re.compile('เลิกทำ')).click()
        expect(guest.locator("#sum-count")).to_have_text("2 กะ")
        assert totals(guest) == edited
        assert state(guest, K+'daily_fixed_v1') == fixed
        assert state(guest, K+'daily_tax_v1') == tax
        assert not errors, errors
        guest.context.close()
        print('PASS Guest upgrade, December 6/November 1, Thai month and weekly PNGs, shortcut, old multi-shift edit/delete/Undo', flush=True)

        # Compare legacy device amounts with the matching V3 account after upgrade.
        # Never permit a legacy client to bypass Trust's owner checks.
        fixtures.update(release='24', cloud=False, cloud_revision=101, sync_requests=[],
                        cloud_payload={'config': config, 'logs': rows, 'dailyFixed': fixed, 'dailyTax': tax})
        devices = [boot(browser, url, data, mobile=mobile) for _ in range(2)]
        for page, errors in devices:
            page.emulate_media(reduced_motion='reduce')
            wait_until_true(page, 'Boolean(navigator.serviceWorker.controller)')
            wait_until_true(page, f'JSON.parse(localStorage.getItem("{K}logs_v1") || "[]").length === 8')
            click(page, 'tab-btn-history')
            assert totals(page) == dec
            select(page, 'all')
            assert totals(page) == all_totals
        fixtures.update(release='25', cloud=True)
        for page, errors in devices:
            upgrade(page)
            wait_until_true(page, f'JSON.parse(localStorage.getItem("{ACCOUNT}logs_v1") || "[]").length === 8')
            expect(page.locator('#trust-import-modal')).to_be_visible()
            click(page, 'trust-import-defer')
            assert fixtures['sync_requests'] == []
            click(page, 'tab-btn-history')
            assert totals(page) == dec
            click(page, 'btn-cal-prev')
            assert totals(page) == nov
            select(page, 'all')
            assert totals(page) == all_totals
            assert state(page, ACCOUNT+'daily_fixed_v1') == fixed
            assert state(page, ACCOUNT+'daily_tax_v1') == tax
            assert state(page, K+'daily_fixed_v1') == fixed
            assert state(page, K+'daily_tax_v1') == tax
            assert not errors, errors
            page.context.close()
        print('PASS two independent simulated Google Sync clients match amounts and daily snapshots before and after upgrade', flush=True)


def run_shift_features(browser, legacy_html, legacy_sw, mobile, downloads):
    with serve(legacy_html, legacy_sw) as (url, _):
        page, errors = boot(browser, url, {
            K+'cfg_v1': {'fuelId': 'g95', 'price': 35, 'eff': 14, 'manualPrice': True,
                         'lastPlatform': 'Taxi', 'taxInsOn': True, 'taxPrbYr': 7300,
                         'taxRegYr': 0, 'taxInsYr': 0, 'rentalOn': False, 'wearOn': False,
                         'confirmBeforeSave': True},
        }, mobile=mobile)
        day = '2026-12-11'
        ledger_key, trips_key = K+'logs_v1', K+'live_trips_v1'
        poster = page.locator('#vroomi-poster-backdrop')
        click(page, 'btn-share-card')
        expect(poster).not_to_be_visible()
        expect(page.locator('#save-toast')).to_contain_text('กรอกยอดหรือบันทึกกะวันนี้ก่อน')

        def add_trip(platform, amount):
            page.locator(f'[data-tplat="{platform}"]').click()
            change(page, 'inp-trip-amt', amount)
            click(page, 'btn-add-live-trip')

        click(page, 'entry-kind-quick')
        click(page, 'btn-midday-sub-exp')
        change(page, 'inp-quick-amt', 20)
        click(page, 'btn-save-quick-exp')
        click(page, 'btn-midday-sub-trip')
        for platform, amount in [('Grab', 100), ('Bolt', 100), ('LINE MAN', 200), ('Grab', 200)]:
            add_trip(platform, amount)
        click(page, 'btn-merge-trips-to-shift')
        assert page.locator('#inp-payout').input_value() == '600'
        assert page.locator('#platform-chips-wrap .active').count() == 0
        expect(page.locator('#save-toast')).to_contain_text('ดึงยอดรวมหลายแอปแล้ว')

        # A trip written after the pull remains open. Undo restores only the deleted trip.
        click(page, 'entry-kind-quick')
        add_trip('Bolt', 77)
        newest = state(page, trips_key)[-1]['id']
        page.locator(f'[data-del-trip="{newest}"]').click()
        click(page, "btn-confirm-ok")
        add_trip('Bolt', 88)
        click(page, 'btn-vroomi-undo')
        assert sorted(t['amount'] for t in state(page, trips_key)) == [77, 88, 100, 100, 200, 200]
        click(page, 'entry-kind-shift')
        click(page, 'mode-btn-bill')
        change(page, 'inp-bill', 100)
        change(page, 'inp-hours', 6)
        click(page, 'btn-toggle-tip')
        page.locator('[data-tip-add="10"]').click()
        change(page, 'inp-tip', 10)
        click(page, 'btn-tip-add-custom')
        card = page.evaluate("__VROOMI_GET_POSTER_DATA__('shift')")
        assert card['source'] == 'form' and card['platform'] == 'หลายแอป'
        assert card['netProfit'] == 480 and card['tip'] == 20, card

        # Reproduce a full local store at the ledger write and make sure the draft and trips survive.
        page.evaluate('''() => {
            window.realSetItem = Storage.prototype.setItem;
            Storage.prototype.setItem = function(key, value) {
              if (key === 'vroomi_logs_v1') throw new DOMException('local fixture', 'QuotaExceededError');
              return window.realSetItem.call(this, key, value);
            };
        }''')
        click(page, 'btn-save-today')
        click(page, 'btn-confirm-ok')
        expect(page.locator('#save-toast')).to_contain_text('ข้อมูลยังอยู่ในฟอร์ม')
        assert page.locator('#inp-payout').input_value() == '600'
        assert all(t['closedShiftId'] is None for t in state(page, trips_key))
        assert not (state(page, K+'daily_tax_v1') or {}).get(day)
        page.evaluate('() => { Storage.prototype.setItem = window.realSetItem; }')
        click(page, 'btn-save-today')
        click(page, 'btn-confirm-ok')
        expect(page.locator('#hero-net-title')).to_have_text('กำไรสุทธิที่บันทึกในวันที่เลือก')
        expect(page.locator('#hero-net')).to_have_text('฿480')
        assert page.locator('#hero-net').bounding_box()['y'] < 650
        assert page.locator('#inp-payout').input_value() == ''
        assert page.locator('#inp-date').input_value() == day
        row = next(r for r in state(page, ledger_key) if r['payout'] == 600)
        assert row['hours'] == 6 and row['tipItems'] == [10, 10] and row['platform'] == '', row
        assert sorted(t['amount'] for t in row['tripItems']) == [100, 100, 200, 200]
        assert sorted(t['amount'] for t in state(page, trips_key) if t['closedShiftId'] is None) == [77, 88]
        card = page.evaluate("__VROOMI_GET_POSTER_DATA__('shift')")
        assert card['source'] == 'day' and card['netProfit'] == 480 and card['taxCost'] == 20, card

        page.evaluate("""() => {
          window.posterText = [];
          const fillText = CanvasRenderingContext2D.prototype.fillText;
          CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
            if (this.canvas.width === 1080) window.posterText.push(String(text));
            return fillText.call(this, text, ...args);
          };
        }""")
        click(page, 'btn-share-card')
        expect(poster).to_be_visible()
        themes = ['dark', 'light', 'special']
        assert page.locator('[data-vps-theme]').count() == len(themes)
        assert page.locator('[data-shift-style], #vps-quote-controls').count() == 0
        previews = set()
        for theme in themes:
            page.evaluate('window.posterText.length = 0')
            selector = page.locator(f'[data-vps-theme="{theme}"]')
            selector.click()
            expect(selector).to_have_attribute('aria-pressed', 'true')
            expect(page.locator('#vps-btn-download')).to_be_enabled()
            previews.add(page.locator('#vps-preview-img').get_attribute('src'))
            drawn = page.evaluate('window.posterText')
            assert set(['+฿480', '฿620', '฿80', '-฿100', '-฿20']).issubset(drawn), drawn
            if downloads:
                with page.expect_download() as result:
                    click(page, 'vps-btn-download')
                assert result.value.suggested_filename == f'vroomi-shift-{theme}.png'
                result.value.save_as(downloads / f'{theme}.png')
        assert len(previews) == 3
        page.evaluate('window.posterText.length = 0')
        click(page, 'vps-tog-privacy')
        expect(page.locator('#vps-btn-download')).to_be_enabled()
        drawn = page.evaluate('window.posterText')
        assert 'โหมดซ่อนยอดเงินสำหรับแชร์' in drawn and not any('฿' in word for word in drawn), drawn
        click(page, 'vps-tog-privacy')
        click(page, 'vps-tog-ratio')
        expect(page.locator('#vps-btn-download')).to_be_enabled()
        assert page.locator('#vps-preview-img').evaluate('(img) => img.naturalHeight') == 1920
        if downloads:
            with page.expect_download() as result:
                click(page, 'vps-btn-download')
            result.value.save_as(downloads / 'special-story.png')
        click(page, 'vps-close')

        click(page, 'tab-btn-history')
        click(page, 'viz-btn-time')
        # Timed run rate excludes the daily tax. (600 + 20 tips - 100 fuel - 20 expense) / 6 h.
        expect(page.locator('#time-day-bars')).to_contain_text('฿83/ชม.')
        expect(page.locator('#time-rate-badge')).to_contain_text('฿83/ชม.')
        platforms = page.locator('#time-plat-grid > div')
        expect(platforms).to_have_count(1)
        expect(platforms).to_contain_text('Bolt + Grab + LINE MAN')
        expect(platforms).to_contain_text('฿83/ชม.')
        if downloads:
            with page.expect_download() as result:
                click(page, 'btn-export-csv')
            with open(result.value.path(), encoding='utf-8-sig', newline='') as csv_file:
                selected = next(r for r in csv.DictReader(csv_file) if r['รายรับรวมทิป'] == '620.00')
            assert selected['ทิป'] == '20.00', selected

        click(page, 'btn-open-donate')
        expect(page.locator('#modal-donate')).to_contain_text('0958122450')
        expect(page.locator('#donate-qr-img')).to_have_attribute('src', '/donate-qr.png')
        click(page, 'btn-close-donate')
        click(page, 'tab-btn-today')
        click(page, 'entry-kind-quick')
        click(page, 'btn-midday-sub-trip')
        click(page, 'btn-merge-trips-to-shift')
        expect(page.locator('#platform-chips-wrap [data-plat="Bolt"]')).to_have_class(re.compile(r'\bactive\b'))
        assert page.locator('#inp-payout').input_value() == '165'
        assert not errors, errors
        page.context.close()

    print('PASS multi-app merge, selective trip close and Undo, quota-failure rollback, saved tally, three card themes, privacy, time and tip CSV', flush=True)


def run_rating_milestone(browser, legacy_html, legacy_sw, mobile):
    with serve(legacy_html, legacy_sw) as (url, _):
        old_days = ['01', '02', '03', '04', '05', '05']
        records = [dict(id=700 + i, isoDate=f'2026-12-{day}', payout=100, cashFlow=100, net=100, km=0)
                   for i, day in enumerate(old_days)]
        records.append(dict(id=799, isoDate='2026-12-06', entryType='expense', extra=20, net=-20, cashFlow=-20))
        page, errors = boot(browser, url, {
            K+'logs_v1': records, K+'cfg_v1': {'confirmBeforeSave': True},
        }, mobile=mobile)
        rating = page.locator('#modal-rate-7d')
        rating_key = K+'7d_rated_v1'

        def fill_shift(day, payout, bill):
            change(page, 'inp-date', f'2026-12-{day}')
            click(page, 'mode-btn-bill')
            change(page, 'inp-payout', payout)
            change(page, 'inp-bill', bill)
            click(page, 'btn-save-today')

        fill_shift('11', 500, 100)
        click(page, 'btn-confirm-ok')
        page.wait_for_timeout(800)
        expect(rating).not_to_be_visible()  # Only six distinct driving days, despite the expense and repeated date.

        fill_shift('12', 100, 180)
        click(page, 'btn-confirm-ok')
        page.wait_for_timeout(800)
        expect(rating).not_to_be_visible()  # The seventh day was saved at a loss.
        assert state(page, rating_key) is None

        fill_shift('12', 500, 100)
        click(page, 'btn-confirm-cancel')
        expect(rating).not_to_be_visible()
        fill_shift('12', 500, 100)
        click(page, 'btn-confirm-ok')
        expect(rating).to_be_visible()
        page.locator('#vrate-stars-row [data-star="4"]').click()
        expect(page.locator('#vrate-branch-happy')).to_be_visible()
        click(page, 'btn-rate-happy-skip')
        assert state(page, rating_key)['stars'] == 4
        page.reload()
        fill_shift('13', 500, 100)
        click(page, 'btn-confirm-ok')
        page.wait_for_timeout(800)
        expect(rating).not_to_be_visible()
        assert state(page, rating_key)['stars'] == 4
        assert not errors, errors
        page.context.close()

    print('PASS seven distinct driving days, delayed on loss, no prompt on cancelled save, and four stars survive dismissal', flush=True)


def run_staging_ui(browser, legacy_html, legacy_sw, mobile):
    with serve(legacy_html, legacy_sw) as (url, _):
        denied, errors = boot(browser, url, mobile=mobile, blocked_storage=True)
        expect(denied.locator('body')).to_have_class(re.compile(r'\beye-shield-on\b'))
        assert denied.evaluate("typeof window.__VROOMI_OPEN_7D_RATE__") == 'function'
        change(denied, 'inp-payout', 111)
        click(denied, 'btn-save-today')
        expect(denied.locator('#save-toast')).to_contain_text('ข้อมูลยังอยู่ในฟอร์ม')
        assert denied.locator('#inp-payout').input_value() == '111'
        expect(denied.locator('#btn-save-today')).not_to_have_class(re.compile(r'\bmorph-success\b'))
        assert not errors, errors
        denied.context.close()

        page, errors = boot(browser, url, {K+'cfg_v1':{'confirmBeforeSave': True}}, mobile=mobile)
        button = page.locator('#btn-save-today')
        change(page,'inp-payout',200)
        click(page,'btn-save-today')
        click(page,'btn-confirm-ok')
        expect(button).to_have_class(re.compile(r'\bmorph-success\b'))
        row = state(page,K+'logs_v1')[0]
        click(page,'tab-btn-history')
        page.locator(f'[data-edit="{row["id"]}"]').click()
        expect(button).to_have_text('บันทึกการแก้ไข')
        expect(button).not_to_have_class(re.compile(r'\bmorph-success\b'))
        change(page,'inp-payout',250)
        click(page,'btn-save-today')
        click(page,'btn-confirm-ok')
        expect(button).to_have_class(re.compile(r'\bmorph-success\b'))
        expect(button).not_to_have_class(re.compile(r'\bmorph-success\b'))
        expect(button).to_have_text('บันทึกกะวันนี้')
        assert state(page,K+'logs_v1')[0]['payout']==250

        page.evaluate("""() => {
          const original = HTMLCanvasElement.prototype.toBlob;
          let pending, paused = true;
          HTMLCanvasElement.prototype.toBlob = function (...args) {
            if (!paused) return original.apply(this, args);
            pending = () => original.apply(this, args);
          };
          window.resumePoster = () => { paused = false; pending?.(); };
          Object.defineProperty(navigator, 'canShare', { value: ({files}) => files[0].type === 'image/png' });
          Object.defineProperty(navigator, 'share', { value: async ({files, url}) => { window.sharedName = files[0].name; window.sharedUrl = url; } });
        }""")
        click(page, 'btn-share-card')
        expect(page.locator('#vps-preview-status')).to_have_text('กำลังสร้างภาพการ์ด…')
        expect(page.locator('#vps-preview-img')).not_to_be_visible()
        expect(page.locator('#vps-btn-download')).to_be_disabled()
        page.evaluate('window.resumePoster()')
        expect(page.locator('#vps-preview-img')).to_be_visible()
        expect(page.locator('#vps-btn-download')).to_be_enabled()
        expect(page.locator('#vps-btn-share-file')).to_be_visible()
        click(page, 'vps-btn-share-file')
        assert re.fullmatch(r'vroomi-shift-(dark|light)\.png', page.evaluate('window.sharedName'))
        assert page.evaluate('window.sharedUrl') == 'https://vroomi.app/guide'
        click(page, 'vps-close')
        expect(page.locator('#vps-preview-img')).not_to_be_visible()
        page.locator('#inp-date + .vroomi-date-trigger').click()
        sheet = page.locator('#vroomi-dp-sheet')
        expect(sheet).to_be_visible()
        assert not sheet.evaluate("(el) => getComputedStyle(el).backgroundColor.startsWith('rgba')")
        assert not errors, errors
        page.context.close()

    print('PASS blocked storage, save and edit confirmation, PNG progress, file sharing and opaque date picker',flush=True)


def run_oil_price_sources(browser, legacy_html, legacy_sw, mobile):
    ptt = {'provider': 'PTT', 'live': True}
    bangchak = {'provider': 'Bangchak', 'live': True}
    fallback = {'provider': 'fallback', 'live': False}
    fresh = {
        'schema': 'v251', 'live': True, 'updatedAt': '2026-12-11T14:59:00Z', 'cacheTtlSeconds': 3600,
        'prices': {'benzine95': 47.68, 'e85': 31.38, 'e20': 29.6, 'ngv': 21},
        'priceMeta': {'benzine95': ptt, 'e85': bangchak, 'e20': bangchak, 'ngv': fallback},
        'yesterdayDiff': {'e85': .75}, 'forecastAvailable': True, 'hasTomorrowChange': False,
    }
    with serve(legacy_html, legacy_sw) as (url, fixtures):
        fixtures['oil_prices'] = fresh
        old_cache = {'fetchedAt': 1999999999999, 'data': {'live': True, 'prices': {'benzine95': 45.84},
            'source': 'ปตท./บางจาก ล่าสุด'}}
        page, errors = boot(browser, url, {
            K+'oil_cache_v2': old_cache,
            K+'cfg_v1': {'fuelId': 'e20', 'price': 28.99, 'eff': 13.5, 'manualPrice': True},
        }, mobile=mobile)
        click(page, 'tab-btn-tools')
        click(page, 'driver-vehicle-open')
        click(page, 'sub-btn-oil')
        benzine = page.locator('[data-oil-fuel="benzine95"]')
        e85 = page.locator('[data-oil-fuel="e85"]')
        ngv = page.locator('[data-oil-fuel="ngv"]')
        expect(benzine).to_contain_text('47.68')
        expect(benzine).to_contain_text('ปตท.')
        expect(e85).to_contain_text('บางจาก')
        expect(e85).to_contain_text('+0.75 เทียบรอบก่อน')
        expect(ngv).to_contain_text('ราคาอ้างอิง')
        expect(page.locator('#oil-tomorrow-status')).to_contain_text('บางจากยังไม่แสดงการปรับราคาพรุ่งนี้')
        assert state(page, K+'cfg_v1')['price'] == 28.99

        fixtures['oil_prices'] = {**fresh, 'prices': {**fresh['prices'], 'benzine95': 45.84},
            'priceMeta': {**fresh['priceMeta'], 'benzine95': fallback}}
        click(page, 'btn-refresh-oil')
        expect(benzine).to_contain_text('ราคาที่บันทึกไว้ · ปตท.')
        expect(benzine).to_contain_text('47.68')
        expect(e85).to_contain_text('+0.75 เทียบรอบก่อน')
        page.reload(wait_until='domcontentloaded')
        click(page, 'tab-btn-tools')
        click(page, 'driver-vehicle-open')
        click(page, 'sub-btn-oil')
        expect(benzine).to_contain_text('ราคาที่บันทึกไว้ · ปตท.')

        fixtures['oil_status'] = 503
        click(page, 'btn-refresh-oil')
        expect(e85).to_contain_text('ราคาที่บันทึกไว้ · บางจาก')
        expect(e85).not_to_contain_text('+0.75')
        expect(page.locator('#oil-tomorrow-status')).to_contain_text('ยังเช็กประกาศราคาพรุ่งนี้ไม่ได้')
        assert state(page, K+'cfg_v1')['price'] == 28.99
        assert not errors, errors
        page.context.close()
    print('PASS per-fuel providers, old cache migration, partial quotes, offline labels and manual price', flush=True)


def run_domain_notice(browser, mobile):
    html = (PUBLIC / 'index.html').read_bytes()
    legacy = 'https://vroomi-app.peet2208.workers.dev/'
    canonical = 'https://vroomi.app/'
    with browser.new_context(service_workers='block', is_mobile=mobile, viewport={'width':390,'height':844}) as context:
        for main in (legacy, canonical):
            context.route(main, lambda route: route.fulfill(body=html, content_type='text/html; charset=utf-8'))
            context.route(main+'api/me', lambda route: route.fulfill(json={'configured':False,'loggedIn':False}))
            context.route(main+'api/oil-prices', lambda route: route.fulfill(json=SAMPLES))
        context.route('**/*', lambda route: route.fallback() if route.request.url in (
            legacy, canonical, legacy+'api/me', canonical+'api/me', legacy+'api/oil-prices', canonical+'api/oil-prices') else route.abort())
        page = context.new_page()
        page.goto(legacy, wait_until='domcontentloaded')
        notice = page.locator('#vroomi-domain-notice')
        expect(notice).to_be_visible()
        expect(notice).to_contain_text('สำรองไฟล์ JSON')
        assert page.url == legacy
        page.evaluate("localStorage.setItem('vroomi_logs_v1', '[{\"id\":73,\"isoDate\":\"2026-12-11\",\"payout\":250}]')")
        with context.expect_page() as opened:
            notice.get_by_role('link').click()
        new_page = opened.value
        new_page.wait_for_load_state('domcontentloaded')
        assert new_page.url == canonical and page.url == legacy
        expect(new_page.locator('#vroomi-domain-notice')).not_to_be_visible()
        expect(new_page.locator('link[rel="canonical"]')).to_have_attribute('href', canonical)
        assert state(new_page, K+'logs_v1') in (None, [])
        new_page.close()
        click(page, 'btn-dismiss-domain-notice')
        expect(notice).not_to_be_visible()
        page.reload(wait_until='domcontentloaded')
        expect(notice).not_to_be_visible()
        assert state(page, K+'logs_v1')[0]['payout'] == 250
    print('PASS domain notice persists dismissal, keeps guest history, and opens the canonical origin by click', flush=True)


def run_hotfix_dates(browser, mobile, downloads):
    dates = [('2026-11-30', '30 พ.ย. 2569'), ('2026-12-01', '1 ธ.ค. 2569'), ('2027-01-01', '1 ม.ค. 2570')]
    rows = [dict(id=i+1, isoDate=day, payout=500, km=40, unitPrice=35, effUsed=14,
                 energyCost=100, cashFlow=400, net=400, mode='auto') for i, (day, _) in enumerate(dates)]
    data = {K+'logs_v1': rows, K+'cfg_v1': dict(fuelId='lpg', manualPrice=True, price=20, eff=10)}
    with serve(None, None) as (url, _):
        page, errors = boot(browser, url, data, when=(2027, 1, 5, 7), mobile=mobile)
        page.set_viewport_size(dict(width=390 if mobile else 1280, height=844))
        for i, (day, label) in enumerate(dates):
            click(page, 'tab-btn-history')
            page.locator('[data-filter="all"]').click()
            edit = page.locator(f'#history-list [data-edit="{i+1}"]')
            if not edit.is_visible():
                page.locator(f'[data-toggle-day="{day}"]').click()
            edit.click()
            trigger = page.locator('#inp-date + .vroomi-date-trigger')
            expect(trigger).to_contain_text(label)
            trigger.click()
            expect(page.locator('#vdp-btn-clear')).to_be_hidden()
            expect(page.locator('.vdp-day.selected')).to_have_attribute('data-vdp-iso', day)
            if downloads and not i:
                page.screenshot(path=downloads / f'edit-{page.viewport_size["width"]}.png')
            click(page, 'vdp-next-mo')
            click(page, 'vdp-btn-cancel')
            expect(trigger).to_contain_text(label)
            assert page.locator('#inp-date').input_value() == day
            change(page, 'inp-payout', 600+i)
            click(page, 'btn-save-today')
            page.reload(wait_until='domcontentloaded')
            saved = sorted(state(page, K+'logs_v1'), key=lambda r: r['id'])
            assert [r['isoDate'] for r in saved] == [day for day, _ in dates]
            assert [r['payout'] for r in saved] == [600+j if j <= i else 500 for j in range(3)]
            assert all(r['energyCost'] == 100 for r in saved)
        click(page, 'tab-btn-tools')
        click(page, 'driver-vehicle-open')
        click(page, 'sub-btn-care')
        click(page, 'sc-tab-docs')
        for field in ['prb', 'tax', 'ins', 'gas']:
            inp = page.locator(f'#care-{field}-date')
            trigger = page.locator(f'#care-{field}-date + .vroomi-date-trigger')
            trigger.click()
            page.locator('[data-vdp-add="25"]').click()
            click(page, 'vdp-btn-confirm')
            assert inp.input_value() == '2027-01-30'
            for action in ['close', 'cancel', 'escape', 'backdrop', 'clear']:
                trigger.click()
                expect(page.locator('#vdp-btn-clear')).to_be_visible()
                if action == 'escape':
                    page.locator('[data-vdp-iso="2027-01-29"]').click()
                    page.keyboard.press('Escape')
                elif action == 'backdrop':
                    page.mouse.click(4, 4)
                else:
                    click(page, 'vdp-btn-'+action)
                expect(page.locator('#vroomi-dp-backdrop')).to_be_hidden()
                expect(page.locator('#vdp-btn-clear')).to_be_hidden()
                expect(trigger).to_be_focused()
                assert page.evaluate("getComputedStyle(document.body).overflowY !== 'hidden'")
                assert inp.input_value() == ('' if action == 'clear' else '2027-01-30')
            expect(trigger).to_contain_text('ตั้งวันหมดอายุ')
        assert not errors, errors
        page.context.close()
    print('PASS edit dates, saved snapshots, picker focus and all Car Care close paths', 'mobile' if mobile else 'desktop', flush=True)


def contrast_ratios(buttons):
    return buttons.evaluate_all(r"""buttons => {
        const shield = getComputedStyle(document.querySelector('#vroomi-night-shield'));
        const rgb = s => s.match(/[\d.]+/g).map(Number);
        const overlay = rgb(shield.backgroundColor);
        const alpha = overlay[3] * Number(shield.opacity);
        if (shield.pointerEvents !== 'none') throw Error('shield blocks taps');
        function luminance(css) {
            const color = rgb(css);
            if (color.length !== 3) throw Error('expected opaque color: ' + css);
            return color.reduce((sum, value, i) => {
                const v = (value * (1-alpha) + overlay[i] * alpha) / 255;
                const linear = v <= .04045 ? v / 12.92 : ((v+.055)/1.055)**2.4;
                return sum + linear * [.2126, .7152, .0722][i];
            }, 0);
        }
        return buttons.map(button => {
            const style = getComputedStyle(button);
            let surface = button;
            if (button.matches('.history-track.liquid-ready .filter-pill')) {
                surface = button.classList.contains('active')
                    ? button.parentElement.querySelector('.liquid-indicator') : button.parentElement;
            }
            const a = luminance(style.color), b = luminance(getComputedStyle(surface).backgroundColor);
            return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
        });
    }""")


def run_first_log(browser, mobile, downloads):
    with serve(None, None) as (url, _):
        page, errors = boot(browser, url, when=(2026, 12, 31, 18), mobile=mobile)
        controls = page.locator('#first-log-banner, #first-log-hint, #first-log-example')
        assert controls.count() == 3 and all(c.is_visible() for c in controls.all())
        click(page, 'first-log-yesterday')
        expect(page.locator('#inp-date')).to_have_value('2026-12-31')
        expect(page.locator('#inp-date + button')).to_contain_text('31 ธ.ค. 2569')
        change(page, 'inp-date', '2027-01-01')
        click(page, 'first-log-example')
        expect(page.locator('#inp-payout')).to_have_value('600')
        expect(page.locator('#inp-km')).to_have_value('100')
        expect(page.locator('#inp-payout')).not_to_be_editable()
        expect(page.locator('#first-log-result')).to_contain_text('กำไรสุทธิตัวอย่าง 327 บาท')
        expect(page.locator('#btn-save-today')).to_be_hidden()
        assert page.evaluate('window.__VROOMI_GET_POSTER_DATA__()') is None
        page.evaluate("document.querySelector('#btn-save-today').click()")
        assert not state(page, K+'logs_v1')
        assert page.evaluate("sessionStorage.getItem('vroomi_shift_form_v2')") is None
        if downloads:
            page.locator('#shift-entry-panel').screenshot(path=downloads / 'first-log-preview.png')
        click(page, 'first-log-example')
        for name in ['inp-payout', 'inp-km']:
            expect(page.locator('#'+name)).to_have_value('')
            expect(page.locator('#'+name)).to_be_editable()
        assert not page.evaluate('window.__VROOMI_LAST_CALC__.hasInput')
        change(page, 'inp-payout', 813)
        click(page, 'first-log-yesterday')
        expect(page.locator('#inp-date')).to_have_value('2027-01-01')
        click(page, 'first-log-example')
        page.reload(wait_until='domcontentloaded')
        expect(page.locator('#inp-payout')).to_have_value('813')
        expect(page.locator('#inp-km')).to_have_value('')
        assert not state(page, K+'logs_v1')
        change(page, 'inp-km', 40)
        click(page, 'btn-save-today')
        assert all(c.is_hidden() for c in controls.all())
        assert [r['payout'] for r in state(page, K+'logs_v1')] == [813]
        page.reload(wait_until='domcontentloaded')
        wait_until_true(page, "document.querySelector('#inp-date')?.value")
        assert all(c.is_hidden() for c in controls.all())
        print('PASS first log, Bangkok year boundary, draft reload, sample isolation, clear and real save', flush=True)

        warning = page.locator('#fuel-mode-warning')
        expect(warning.locator('.vroomi-fuel-hint-body')).to_have_text('แนะนำเลือกใช้วิธีใดวิธีหนึ่งต่อเนื่อง ไม่สลับข้ามวัน เพื่อป้องกันการนับค่าน้ำมันซ้ำซ้อน')
        page.set_viewport_size(dict(width=320, height=780))
        page.evaluate("document.documentElement.className='vroomi-font-lg'")
        ratios = []
        for mode, button in [('light','mode-btn-auto'), ('shield','mode-btn-bill')]:
            click(page, button)
            page.evaluate("""dark => {
                document.body.classList.toggle('dark-mode', dark);
                document.body.classList.toggle('eye-shield-on', dark);
            }""", mode == 'shield')
            page.wait_for_timeout(550)
            expect(warning).to_be_visible()
            assert warning.evaluate('el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight')
            ratios.extend(contrast_ratios(warning))
            if downloads:
                warning.screenshot(path=downloads / f'fuel-warning-{mode}.png')
        assert min(ratios) >= 4.5, ratios
        assert not errors, errors
        page.context.close()
        print(f'PASS fuel mode warning at 320px, light + Eye Shield min {min(ratios):.2f}:1', flush=True)


def run_hotfix_controls(browser, mobile, downloads):
    with serve(None, None) as (url, _):
        row = dict(id=1, isoDate='2026-12-11', payout=500, km=40, energyCost=100, cashFlow=400, net=400)
        page, errors = boot(browser, url, {K+'logs_v1': [row]}, mobile=mobile)
        click(page, 'tab-btn-history')
        page.evaluate("document.documentElement.className='vroomi-font-lg'")
        buttons = page.locator('#view-history .filter-pill')
        assert buttons.count() == 6
        ratios = []
        for mode in ['light', 'dark', 'shield']:
            page.evaluate("""mode => {
                document.body.classList.toggle('dark-mode', mode !== 'light');
                document.body.classList.toggle('eye-shield-on', mode === 'shield');
            }""", mode)
            page.wait_for_timeout(530)
            for index in [0, 1, 2, 4, 5, 3]:
                buttons.nth(index).click()
                expect(buttons.nth(index)).to_have_class(re.compile(r'\bactive\b'))
                ratios.extend(contrast_ratios(buttons))
            if downloads:
                page.locator('#view-history > .cozy-card').first.screenshot(path=downloads / f'controls-{mode}.png')
        assert min(ratios) >= 7, min(ratios)
        page.locator('#cal-grid .has-data').click()
        for width in [320, 360, 390, 1280]:
            page.set_viewport_size(dict(width=width, height=844))
            for selector in ['#cal-day-detail', '#history-list']:
                pair = page.locator(selector+' .shift-actions button')
                expect(pair).to_have_text(['แก้ไข', 'ลบ'])
                left, right = [pair.nth(i).bounding_box() for i in range(2)]
                assert left['y'] == right['y'] and left['x']+left['width']+10 <= right['x'], (width, left, right)
                assert left['x'] >= 0 and right['x']+right['width'] <= width
                assert min(left['height'], right['height'], left['width'], right['width']) >= 44
            assert buttons.evaluate_all('(bs) => bs.every(b => b.clientWidth >= b.scrollWidth && b.offsetHeight >= 48 && b.offsetWidth >= 48)')
            if downloads and width == 320:
                page.locator('#cal-day-detail').screenshot(path=downloads / 'calendar-320.png')
            click(page, 'btn-cal-delete-shift')
            expect(page.locator('#btn-confirm-cancel')).to_be_focused()
            page.keyboard.press('Tab')
            expect(page.locator('#btn-confirm-ok')).to_be_focused()
            if downloads and width == 320:
                page.screenshot(path=downloads / 'confirm-320.png')
            page.keyboard.press('Escape')
            expect(page.locator('#btn-cal-delete-shift')).to_be_focused()
        click(page, 'btn-cal-edit-shift')
        expect(page.locator('#inp-date + button')).to_contain_text('11 ธ.ค. 2569')
        assert not errors, errors
        page.context.close()
        print(f'PASS six controls, light/dark/shield contrast min {min(ratios):.2f}:1, 320/360/390/1280px actions, keyboard', flush=True)


def run_hotfix_delete(browser, mobile, downloads):
    day = '2026-12-11'
    row = dict(id=10, isoDate=day, payout=525.5, km=10, energyCost=25, cashFlow=500.5, net=500.5)
    expense = dict(id=11, isoDate=day, entryType='expense', extra=20, cashFlow=-20, net=-20)
    fixed = {day: 100, '2026-12-10': 60}
    trip = dict(id=21, isoDate=day, amount=525.5, closedShiftId=10)
    data = {K+'logs_v1': [row, expense, dict(expense, id=12, isoDate='2026-12-10')],
            K+'daily_fixed_v1': fixed, K+'live_trips_v1': [trip]}
    with serve(None, None) as (url, fixtures):
        page, errors = boot(browser, url, data, mobile=mobile)
        wait_until_true(page, 'Boolean(navigator.serviceWorker.controller)')
        click(page, 'tab-btn-history')
        with page.expect_download() as dl:
            click(page, 'btn-backup-json')
        fresh, other_errors = boot(browser, url, mobile=mobile)
        fresh.locator('#inp-restore-json').set_input_files(dict(
            name='backup.json', mimeType='application/json', buffer=dl.value.path().read_bytes()))
        click(fresh, 'btn-confirm-ok')
        assert state(fresh, K+'daily_fixed_v1') == fixed
        assert len(state(fresh, K+'logs_v1')) == 3 and state(fresh, K+'live_trips_v1') == [trip]
        assert not other_errors, other_errors
        wait_until_true(fresh, 'Boolean(navigator.serviceWorker.controller)')
        fresh.context.close()
        second = page.context.new_page()
        second.on('pageerror', lambda err: errors.append(str(err)))
        second.goto(url, wait_until='domcontentloaded')
        click(second, 'tab-btn-history')
        delete = '#history-list [data-del="10"]'
        expect(page.locator('#history-list .shift-actions')).to_have_count(1)
        before = state(page, K+'logs_v1')
        page.locator(delete).click()
        for label in ['11 ธ.ค. 2569', 'กะที่ 1', '525.5', 'ลบแล้วกดเลิกทำได้ภายใน 5 วินาที', 'ไม่รับประกัน']:
            expect(page.locator('#confirm-desc')).to_contain_text(label)
        click(page, 'btn-confirm-cancel')
        assert state(page, K+'logs_v1') == before
        page.evaluate("""() => {
            const write = Storage.prototype.setItem;
            Storage.prototype.setItem = function(k, v) {
                if (k === 'vroomi_meta_v1' && window.failWrite) throw new DOMException('fixture', 'QuotaExceededError');
                return write.call(this, k, v);
            };
            window.failWrite = true;
        }""")
        page.locator(delete).click()
        click(page, 'btn-confirm-ok')
        expect(page.locator('#vroomi-undo-msg')).to_contain_text('บันทึกการเปลี่ยนแปลงไม่ได้')
        assert state(page, K+'logs_v1') == before and state(page, K+'live_trips_v1') == [trip]
        page.evaluate('window.failWrite = false')
        second.locator(delete).click()
        if mobile:
            page.context.set_offline(True)
        else:
            fixtures['disconnect'] = True
        page.locator(delete).click()
        click(page, 'btn-confirm-ok')
        expect(page.locator('#vroomi-undo-msg')).to_contain_text('เลิกทำ')
        assert state(page, K+'logs_v1') == before[1:]
        assert state(page, K+'live_trips_v1')[0]['closedShiftId'] is None
        deleted = state(page, K+'meta_v1')['deletedIds']['10']
        click(second, 'btn-confirm-ok')
        expect(second.locator('#vroomi-undo-msg')).to_contain_text('อีกแท็บ')
        second.close()
        click(page, 'btn-vroomi-undo')
        expect(page.locator('#vroomi-undo-msg')).to_contain_text('กู้คืน')
        assert state(page, K+'meta_v1')['restoredIds']['10'] == deleted
        assert state(page, K+'live_trips_v1')[0]['closedShiftId'] == 10
        assert state(page, K+'daily_fixed_v1') == fixed
        page.locator('#cal-grid .has-data').last.click()
        click(page, 'btn-cal-delete-shift')
        click(page, 'btn-confirm-ok')
        expect(page.locator('#vroomi-undo-msg')).to_contain_text('เลิกทำ')
        expect(page.locator('#cal-day-detail .shift-actions')).to_have_count(0)
        expect(page.locator('#vroomi-undo-bar')).not_to_have_class(re.compile(r'\bshow\b'), timeout=6500)
        page.locator('#btn-vroomi-undo').evaluate('btn => btn.click()')
        page.reload(wait_until='domcontentloaded')
        assert {r['id'] for r in state(page, K+'logs_v1')} == {11, 12}
        assert state(page, K+'meta_v1')['deletedIds']['10'] > deleted
        assert state(page, K+'daily_fixed_v1') == {'2026-12-10': 60}  # Final shift deleted, only the other day's snapshot survives.
        assert not errors, errors
        page.context.close()
        print('PASS backup/restore, cancellation, failed delete rollback, stale tab, offline Undo, trips, expenses, expiry', flush=True)

    with serve(None, None) as (url, fixtures):
        fixtures.update(cloud=True, cloud_revision=10, sync_requests=[],
                        cloud_payload=dict(logs=[row, expense], dailyFixed=fixed, liveTrips=[trip]))
        page, errors = boot(browser, url, mobile=mobile)
        wait_until_true(page, f'JSON.parse(localStorage.getItem("{ACCOUNT}logs_v1") || "[]").length === 2')
        assert state(page, K+'logs_v1') is None
        click(page, 'tab-btn-history')
        fixtures['force_conflict'] = True
        page.locator(delete).click()
        click(page, 'btn-confirm-ok')
        expect(page.locator("#vroomi-undo-msg")).to_contain_text("เลิกทำ")
        for _ in range(30):
            page.wait_for_timeout(100)
            if fixtures['cloud_payload'].get('deletedIds', {}).get('10'):
                break
        assert fixtures['cloud_payload']['deletedIds']['10']
        click(page, 'btn-vroomi-undo')
        expect(page.locator('#vroomi-undo-msg')).to_contain_text('กู้คืน')
        for _ in range(40):
            if fixtures['cloud_payload'].get('restoredIds', {}).get('10'):
                break
            page.wait_for_timeout(100)
        payload = fixtures['cloud_payload']
        assert payload['restoredIds']['10'] and '10' not in payload['deletedIds']
        assert payload['liveTrips'][0]['closedShiftId'] == 10 and len(payload['logs']) == 2
        assert state(page, ACCOUNT+'meta_v1')['restoredIds']['10'] == payload['restoredIds']['10']
        assert state(page, ACCOUNT+'daily_fixed_v1') == {day: fixed[day]}  # Sync retains only dates with active shifts.
        assert all(state(page, K+k) is None for k in ['logs_v1', 'meta_v1', 'live_trips_v1'])
        assert not errors, errors
        page.context.close()
        print('PASS simulated Google Sync delete conflict, tombstone and linked trip restoration', flush=True)


def run_hotfix_ticker(browser, mobile, downloads):
    with serve(None, None) as (url, _):
        page, errors = boot(browser, url, mobile=mobile)
        click(page, 'mode-btn-bill')
        change(page, 'inp-bill', 100)
        change(page, 'inp-payout', 50)
        expect(page.locator('#hero-net')).to_have_text('-฿50')
        click(page, 'btn-toggle-tip')
        change(page, 'inp-tip', 50)
        expect(page.locator('#hero-net')).to_have_text('฿0')
        for amount in [1, 12, 123, 1234, 12345]:
            change(page, 'inp-payout', amount)
            page.wait_for_timeout(25)
            assert page.locator('#hero-net').text_content() == ('-' if amount < 50 else '') + f'฿{abs(amount-50):,}'
        page.evaluate("""() => {
            const hero = document.getElementById('hero-net');
            window.ticks = [];
            new MutationObserver(() => ticks.push(hero.textContent)).observe(hero, { childList:true });
        }""")
        click(page, 'btn-save-today')
        click(page, "btn-confirm-ok")
        page.wait_for_timeout(400)
        expect(page.locator('#hero-net')).to_have_text('฿12,295')
        ticks = page.evaluate('ticks')
        assert '฿0' in ticks and ticks[-1] == '฿12,295', ticks
        assert state(page, K+'logs_v1')[0]['net'] == 12295
        for selector in ['#hero-net', '#sum-total-net', '#fl-sum-baht']:
            el = page.locator(selector)
            for value in ['+฿1,234', '-฿9,876', '฿0']:
                el.evaluate('(el, value) => el.textContent = value', value)
                page.wait_for_timeout(35)
                assert el.text_content() == value
        page.evaluate("""() => {
            const hero = document.getElementById('hero-net');
            hero.classList.add('vroomi-net-just-saved');
            hero.textContent = '฿2,000';
            requestAnimationFrame(() => { hero.textContent = '—'; });
        }""")
        page.wait_for_timeout(200)
        expect(page.locator('#hero-net')).to_have_text('—')
        # Supply timestamps for a saved value without depending on the machine's frame rate.
        assert page.evaluate("""async () => {
            const hero = document.getElementById('hero-net');
            const raf = window.requestAnimationFrame, now = performance.now();
            const frames = [];
            window.requestAnimationFrame = cb => frames.push(cb);
            try {
                hero.classList.add('vroomi-net-just-saved');
                hero.textContent = '-฿8,000';
                await Promise.resolve();
                const first = hero.textContent;
                frames.shift()(now + 80);
                const halfway = hero.textContent;
                frames.shift()(now + 165);
                return first === '฿0' && halfway.startsWith('-฿') && halfway !== '-฿8,000'
                    && hero.textContent === '-฿8,000' && !frames.length;
            } finally { window.requestAnimationFrame = raf; }
        }""")
        page.emulate_media(reduced_motion='reduce')
        page.evaluate("""() => {
            window.ticks = [];
            const hero = document.getElementById('hero-net');
            hero.classList.add('vroomi-net-just-saved');
            hero.textContent = '-฿3,200';
        }""")
        page.wait_for_timeout(200)
        assert page.evaluate('ticks') == ['-฿3,200']
        click(page, 'entry-kind-quick')
        click(page, 'btn-midday-sub-exp')
        change(page, 'inp-quick-amt', 50)
        click(page, 'btn-save-quick-exp')
        assert any(r.get('entryType') == 'expense' and r['extra'] == 50 for r in state(page, K+'logs_v1'))
        assert not errors, errors
        page.context.close()
        print('PASS rapid payout, bill, tip, save effect, interrupted ticker, reduced motion, quick expense', flush=True)


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--legacy-index',type=Path,required=True)
    parser.add_argument('--legacy-sw',type=Path,required=True)
    parser.add_argument('--chromium',type=Path)
    parser.add_argument('--v301-index', type=Path)
    parser.add_argument('--v301-sw', type=Path)
    parser.add_argument('--v301-ev', type=Path)
    parser.add_argument('--v252-index', type=Path)
    parser.add_argument('--v252-sw', type=Path)
    parser.add_argument('--v253-index', type=Path)
    parser.add_argument('--v253-sw', type=Path)
    parser.add_argument('--v254-index', type=Path)
    parser.add_argument('--v254-sw', type=Path)
    parser.add_argument('--rc1-index', type=Path)
    parser.add_argument('--rc1-sw', type=Path)
    parser.add_argument('--rc2-index', type=Path)
    parser.add_argument('--rc2-sw', type=Path)
    parser.add_argument('--summary-only', action='store_true')
    parser.add_argument('--webkit',action='store_true')
    parser.add_argument('--downloads',type=Path)
    parser.add_argument('--features-only',action='store_true')
    args=parser.parse_args()
    with sync_playwright() as pw:
        if args.webkit:
            browser=pw.webkit.launch()
        else:
            browser=pw.chromium.launch(executable_path=args.chromium,args=['--no-sandbox','--disable-dev-shm-usage'])
        previous=(args.legacy_index.read_bytes(),args.legacy_sw.read_bytes())
        if args.downloads:
            args.downloads.mkdir(parents=True, exist_ok=True)
        if args.v301_index and args.v301_sw:
            run_safe_update(browser, args.v301_index.read_bytes(), args.v301_sw.read_bytes(),
                            args.v301_ev.read_bytes() if args.v301_ev else None)
        if args.v252_index and args.v252_sw:
            run_monthly_summary(browser, args.v252_index.read_bytes(), args.v252_sw.read_bytes(),
                                mobile=not args.webkit, downloads=args.downloads)
        if args.summary_only:
            browser.close()
            raise SystemExit()
        if not args.features_only:
            run_safety_tests(browser,*previous,mobile=not args.webkit)
            run_cloud_client(browser,*previous,mobile=not args.webkit)
            run_upgrade(browser,*previous,mobile=not args.webkit)
            if not args.webkit:
                run_stage2_preview(browser,*previous,mobile=True)
            if args.v253_index and args.v253_sw:
                run_upgrade(browser, args.v253_index.read_bytes(), args.v253_sw.read_bytes(),
                            mobile=not args.webkit, source='2.5.3')
            if args.v254_index and args.v254_sw:
                run_upgrade(browser, args.v254_index.read_bytes(), args.v254_sw.read_bytes(),
                            mobile=not args.webkit, source='2.5.4')
            if args.rc1_index and args.rc1_sw:
                run_upgrade(browser, args.rc1_index.read_bytes(), args.rc1_sw.read_bytes(),
                            mobile=not args.webkit, source='3.0.0-rc1')
            if args.rc2_index and args.rc2_sw:
                run_upgrade(browser, args.rc2_index.read_bytes(), args.rc2_sw.read_bytes(),
                            mobile=not args.webkit, source='3.0.0-rc2')
        run_first_log(browser, mobile=not args.webkit, downloads=args.downloads)
        run_hotfix_dates(browser, mobile=False, downloads=args.downloads)
        if not args.webkit:
            run_hotfix_dates(browser, mobile=True, downloads=args.downloads)
        run_hotfix_controls(browser, mobile=not args.webkit, downloads=args.downloads)
        run_hotfix_delete(browser, mobile=not args.webkit, downloads=args.downloads)
        run_hotfix_ticker(browser, mobile=not args.webkit, downloads=args.downloads)
        run_shift_features(browser,*previous,mobile=not args.webkit,downloads=args.downloads)
        run_rating_milestone(browser,*previous,mobile=not args.webkit)
        run_staging_ui(browser,*previous,mobile=not args.webkit)
        run_oil_price_sources(browser,*previous,mobile=not args.webkit)
        run_domain_notice(browser,mobile=not args.webkit)
        browser.close()
