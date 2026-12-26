"""Loopback-only Smart Shift integration tests. Set VROOMI_CHROME, optionally SSA_SHOTS."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

fixture = runpy.run_path(str(Path(__file__).with_name('browser-regression.py')))
wait = fixture['wait_until_true']
timer = 'vroomi_shift_timer_v1'
shots = os.getenv('SSA_SHOTS')


def check(page, errors):
    def state(key=timer):
        return fixture['state'](page, key) or {}

    def now(hour, minute=0):
        fixture['clock'](page, (2026, 12, 18, hour, minute))

    def shot(name):
        if shots:
            page.evaluate('window.scrollTo({top:0,behavior:"instant"})')
            page.wait_for_timeout(250)
            page.screenshot(path=Path(shots)/(name+'.png'))

    def layout(phase):
        for width in (430, 360, 320, 390):
            page.set_viewport_size({'width':width,'height':844})
            for dark in (True, False):
                page.evaluate("""d=>{
                  document.body.classList.toggle('dark-mode',d)
                  document.body.classList.toggle('eye-shield-on',d)
                }""",dark)
                assert page.evaluate("""()=>{
                  const r=document.querySelector('#smart-row')
                  const bs=[...r.querySelectorAll('button')].filter(b=>!b.hidden)
                  return document.documentElement.scrollWidth<=innerWidth && bs.every(b=>
                    b.offsetHeight>=44 && b.offsetWidth>=44 && b.scrollWidth<=b.clientWidth+1
                    && b.getBoundingClientRect().right<=innerWidth) &&
                    (bs.length===2 || (innerWidth<=360 ?
                    bs[1].offsetTop>=bs[0].offsetTop+bs[0].offsetHeight && bs[1].offsetWidth===r.offsetWidth :
                    bs[0].offsetTop===bs[2].offsetTop))
                }"""), (phase,width,dark)
                if phase in ('active','paused','closing'):
                    status=page.locator('#smart-status')
                    dot=status.evaluate('''b=>{
                      const css=getComputedStyle(b.firstElementChild,'::before')
                      return [css.backgroundColor,css.boxShadow,css.content,getComputedStyle(b).borderTopStyle]
                    }''')
                    assert dot[3]=='solid'
                    if phase=='active':
                        assert dot[0]=='rgb(34, 197, 94)' and '3px' in dot[1]
                    elif phase=='paused':
                        assert dot[0]=='rgb(245, 158, 11)'
                    else:
                        assert dot[2]=='none'
                if (phase,width,dark) in [('idle',390,False),('active',390,False),('paused',390,True),
                                          ('closing',390,False),('active',320,False),('closing',320,True)]:
                    shot(f"{phase}-{width}-"+('dark' if dark else 'light'))

    click = page.click
    value = page.input_value
    def fail_write(key):
        page.evaluate("""key=>{
          const write=Storage.prototype.setItem
          Storage.prototype.setItem=function(k,v){
            if(k===key)throw new DOMException('full','QuotaExceededError')
            return write.call(this,k,v)
          }
          window.repair=()=>Storage.prototype.setItem=write
        }""",key)

    def save():
        click('#btn-save-today')
        page.wait_for_timeout(250)
        if page.is_visible('#btn-confirm-ok'):
            click('#btn-confirm-ok')
        page.wait_for_timeout(150)

    page.emulate_media(reduced_motion='reduce')
    now(13)
    layout('idle')
    for _ in range(3):
        click('#smart-action')
        page.keyboard.press('Escape')
        expect(page.locator('#smart-action')).to_be_focused()
    assert not state().get('shiftId')
    click('#smart-action')
    page.fill('#ss-input','50000')
    shot('open-390-light')
    fail_write(timer)
    click('#ss-primary')
    expect(page.locator('#ss-error')).not_to_be_empty()
    assert not state().get('shiftId')
    page.evaluate('void repair()')
    page.reload()
    click('#smart-action')
    page.fill('#ss-input','50000')
    click('#ss-primary')
    expect(page.locator('#smart-status')).to_be_visible()
    assert state()['startOdo']==50000
    calls=[]
    page.on('request', lambda r:calls.append(r.url))
    initial=page.locator('#smart-status').bounding_box()['width']
    now(15,35)
    expect(page.locator('#smart-status')).to_contain_text('02:35')
    assert page.locator('#smart-status').bounding_box()['width']==initial
    assert not calls, calls
    layout('active')
    page.evaluate("document.documentElement.classList.add('vroomi-font-lg')")
    layout('large')
    page.evaluate("document.documentElement.classList.remove('vroomi-font-lg')")
    click('#smart-status')
    click('#ss-primary')
    expect(page.locator('#smart-status')).to_contain_text('พักกะ')
    layout('paused')
    now(16,5)
    page.reload()
    click('#smart-status')
    click('#ss-primary')
    expect(page.locator('#smart-status')).to_contain_text('กำลังวิ่ง')
    page.fill('#inp-payout','1234')
    click('#btn-toggle-extra')
    if not page.locator('[data-exp-amt]').count():
        click('#btn-add-expense-row')
    page.fill('[data-exp-amt]','75')
    page.fill('#inp-note','fixture')
    fixture['change'](page,'inp-tip',80)
    page.evaluate("window.dates=0;document.querySelector('#inp-date').onchange=()=>window.dates++;void 0")
    now(19)
    click('#smart-action')
    page.fill('#ss-input','49000')
    click('#ss-primary')
    expect(page.locator('#ss-error')).not_to_be_empty()
    page.fill('#ss-input','50250')
    shot('close-390-light')
    click('#ss-primary')
    expect(page.locator('#smart-status')).to_contain_text('รอสรุปกะ')
    assert page.evaluate('dates')==0
    assert [value('#inp-'+x) for x in ('date','km','hours','mins','payout','note','tip')]==[
        '2026-12-18','250','5','30','1234','fixture','80']
    assert value('[data-exp-amt]')=='75' and not state('vroomi_logs_v1')
    layout('closing')
    page.fill('#inp-km','240')
    now(21)
    page.reload()
    click('#smart-action')
    assert value('#inp-km')=='240' and value('#inp-payout')=='1234'
    assert state()['accMs']==330*60000
    fail_write('vroomi_logs_v1')
    save()
    assert state()['endedAt'] and not state('vroomi_logs_v1')
    page.evaluate('void repair()')
    save()
    expect(page.locator('#btn-vroomi-undo')).to_be_visible()
    row, = state('vroomi_logs_v1')
    assert (row['km'],row['hours'],row['payout'],row['extra'],row['tip'])==(240,5.5,1234,75,80)
    click('#btn-vroomi-undo')
    expect(page.locator('#smart-status')).to_contain_text('รอสรุปกะ')
    assert not state('vroomi_logs_v1') and value('#inp-payout')=='1234'
    assert not errors, errors
    print('PASS lifecycle, quota and retry, editable overnight draft, Undo, layouts, console')


def boot(browser, url, data=None):
    ctx = browser.new_context(viewport={'width':390,'height':844},is_mobile=True,
                              has_touch=True,timezone_id='America/Los_Angeles')
    ctx.route('https://**/*', lambda route: route.abort())
    # Isolate analytics without emitting an artificial failed resource in the console.
    ctx.route('https://static.cloudflareinsights.com/beacon.min.js',
              lambda r:r.fulfill(body='',content_type='application/javascript',headers={'Access-Control-Allow-Origin':'*'}))
    page=ctx.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda msg: errors.append((msg.text,msg.location)) if msg.type=='error' else None)
    page.on('dialog',lambda d:(errors.append(d.type),d.dismiss()))
    page.set_default_timeout(7000)
    fixture['clock'](page,(2026,12,18,13))
    if data:
        import json
        page.add_init_script('if(!sessionStorage.seeded){sessionStorage.seeded=1;for(const [k,v] of Object.entries('+
                             json.dumps(data)+'))localStorage.setItem(k,JSON.stringify(v))}')
    page.goto(url)
    wait(page,"document.querySelector('#inp-date')?.value")
    return page,errors


def odo(p, km):
    p.click('#smart-action')
    p.fill('#ss-input',str(km))
    p.click('#ss-primary')
    expect(p.locator('#smart-sheet')).not_to_be_visible()


def recover(browser, phase):
    with fixture['serve'](b'',b'') as (url,fx):
        p,errors=boot(browser,url+'?plus=preview',{'vroomi_cfg_v1':{'lastOdo':49998}})
        wait(p,'Boolean(navigator.serviceWorker.controller)')
        p.click('#smart-action')
        assert p.input_value('#ss-input')=='49998'
        p.click('#ss-back')
        odo(p,50000)
        fixture['clock'](p,(2026,12,18,15))
        p.fill('#inp-payout','987')
        if phase=='paused':
            p.click('#smart-status')
            p.click('#ss-primary')
            expect(p.locator('#smart-status')).to_contain_text('พักกะ')
        if phase=='closing':
            odo(p,50200)
        before=fixture['state'](p,timer)
        fx['next_release']=True
        p.evaluate('navigator.serviceWorker.getRegistration().then(r=>r.update()).then(()=>true)')
        wait(p, 'navigator.serviceWorker.getRegistration().then(r=>!!r.waiting)')
        with p.expect_navigation(wait_until='domcontentloaded',timeout=18000):
            p.click('#vroomi-update-now')
        expect(p.locator('#inp-payout')).to_have_value('987')
        assert p.locator('meta[name="vroomi-release"]').get_attribute('content')=='v3.2.10'
        assert before==fixture['state'](p,timer)
        assert not errors, errors
        p.context.set_offline(True)
        p.reload(wait_until='domcontentloaded')
        expect(p.locator('#inp-payout')).to_have_value('987')
        assert p.evaluate("""async()=>{for(const k of ['start','end']){
          const img=new Image(); img.src='/icons/icon-shift-'+k+'.webp'
          await img.decode(); if(img.naturalWidth!==256||img.naturalHeight!==256)return false
        }return true}""")
        # A real offline boot rejects the existing account probe. No cached identity.
        for err in errors:
            assert isinstance(err,tuple) and 'ERR_INTERNET_DISCONNECTED' in err[0] and err[1]['url'].endswith('/api/me'),errors
        print('Offline probe diagnostics:',len(errors))
        errors.clear()
        with p.expect_navigation(wait_until='load'):
            p.context.set_offline(False)
        # Main exposes only preview. Remove preview to simulate losing entitlement.
        p.goto(url)
        expect(p.locator('#smart-action')).to_be_visible()
        if phase!='closing':
            odo(p,50200)
        assert p.input_value('#inp-km')=='200'
        p.click('#btn-save-today')
        expect(p.locator('#smart-action')).not_to_be_visible()
        assert len(fixture['state'](p,'vroomi_logs_v1'))==1
        expect(p.locator('#btn-timer-start')).to_be_visible()
        assert not errors,errors
        p.context.close()
        print('PASS update, offline icons and preview expiry',phase)


def fuel(browser,url,ev):
    p,errors=boot(browser,url+'?plus=preview',{'vroomi_cfg_v1':{'fuelId':'ev_dc' if ev else 'g95','lastOdo':49000}})
    odo(p,50000)
    if ev:
        expect(p.locator('#btn-today-fuel')).to_contain_text('ชาร์จ')
    for mileage in (50010,50065):
        p.click('#btn-today-fuel')
        p.fill('#inp-fl-baht','350')
        p.fill('#inp-fl-odo',str(mileage))
        p.click('#btn-fl-part')
        p.click('#btn-fl-save')
        expect(p.locator('#fl-form-wrap')).not_to_be_visible()
        assert fixture['state'](p,timer)['startOdo']==50000
        p.click('#tab-btn-today')
    p.click('#btn-today-fuel')
    p.click('#btn-fl-cancel')
    if not ev:
        p.locator('[data-fl-edit]').first.click()
        p.fill('#inp-fl-baht','360')
        p.click('#btn-fl-save')
    p.locator('[data-fl-del]').first.click()
    p.click('#btn-confirm-ok')
    p.click('#btn-vroomi-undo')
    wait(p,'JSON.parse(localStorage.vroomi_fuel_logs_v1).length===2')
    assert fixture['state'](p,'vroomi_cfg_v1')['lastOdo']==49000
    p.click('#tab-btn-today')
    p.click('#mode-btn-bill')
    p.fill('#inp-bill','456')
    p.fill('#inp-payout','1000')
    fixture['clock'](p,(2026,12,18,14))
    odo(p,50250)
    assert p.input_value('#inp-bill-km')=='250' and p.input_value('#inp-bill')=='456'
    p.click('#btn-save-today')
    wait(p,'!!localStorage.vroomi_logs_v1')
    row,=fixture['state'](p,'vroomi_logs_v1')
    assert row['energyCost']==456 and row['km']==250
    assert row['net']==544 and row['hours']==1 and row['net']/row['km']==2.176
    p.click('#tab-btn-history')
    p.locator('[data-edit]').first.click()
    p.click('#smart-action')
    expect(p.locator('#smart-sheet')).not_to_be_visible()
    assert p.input_value('#inp-payout')=='1000'
    p.click('#btn-cancel-edit')
    assert not errors,errors
    print('PASS two fills, delete/undo, bill, edit protection, EV=', ev)
    p.context.close()


def history_edit(browser, url):
    for phase in ('idle', 'active', 'closing'):
        rows = [dict(id=7333333333333300 + day, isoDate=f'2026-12-{day}', platform='Grab',
                     mode='auto', hours=2, km=30, unitPrice=35, effUsed=14, energyCost=75,
                     payout=500 + day, tip=0, extra=0, wearCost=0, cashFlow=425 + day,
                     net=425 + day, note=f'รอบ {day}') for day in (23, 20)]
        p, errors = boot(browser, url + '?plus=preview', {'vroomi_logs_v1': rows})
        p.clock.set_fixed_time('2026-12-24T11:00:00+07:00')
        p.reload()
        p.wait_for_selector('#inp-payout')
        p.evaluate("""() => {
            window.violations = [];
            document.addEventListener('securitypolicyviolation', e => violations.push(e.effectiveDirective));
        }""")
        if phase != 'idle':
            odo(p, 50000)
            p.fill('#inp-payout', '1234')
            p.tap('#btn-toggle-extra')
            p.fill('#inp-note', 'กะที่ค้าง')
            if phase == 'closing':
                p.clock.set_fixed_time('2026-12-24T13:00:00+07:00')
                odo(p, 50150)
        before = fixture['state'](p, timer)
        for day in (23, 20):
            p.tap('#tab-btn-history')
            iso = f'2026-12-{day}'
            key = 7333333333333300 + day
            if day == 23:
                p.tap(f'#cal-grid [data-iso="{iso}"]')
                btn = p.locator('#btn-cal-edit-shift')
            else:
                btn = p.locator(f'#history-list [data-edit="{key}"]')
                if not btn.is_visible():
                    p.tap(f'#history-list [data-toggle-day="{iso}"]')
            expect(btn).to_be_visible()
            # A redraw can replace the button, including an icon nested in it.
            if phase == 'idle':
                btn.evaluate("""b => {
                    const fresh = b.cloneNode();
                    fresh.append(document.createElement('span'));
                    fresh.firstChild.textContent = b.textContent;
                    b.replaceWith(fresh);
                }""")
                btn.locator('span').tap()
            else:
                btn.tap()
            expect(p.locator('#view-today #edit-banner')).to_be_visible()
            assert p.input_value('#inp-payout') == str(500 + day)
            assert p.input_value('#inp-date') == iso and p.input_value('#inp-km') == '30'
            assert p.input_value('#inp-note') == f'รอบ {day}'
            p.fill('#inp-payout', str(700 + day))
            p.tap('#btn-save-today')
            expect(p.locator('#edit-banner')).not_to_be_visible()
            saved = fixture['state'](p, 'vroomi_logs_v1')
            assert len(saved) == 2 and [r['id'] for r in saved] == [r['id'] for r in rows]
            record = next(r for r in saved if r['id'] == key)
            assert (record['isoDate'], record['payout'], record['net']) == (iso, 700 + day, 625 + day)
            assert fixture['state'](p, timer) == before
            if phase != 'idle':
                assert p.input_value('#inp-payout') == '1234' and p.input_value('#inp-note') == 'กะที่ค้าง'
                assert p.input_value('#inp-date') == '2026-12-24'
                if phase == 'closing':
                    assert p.input_value('#inp-km') == '150' and p.input_value('#inp-hours') == '2'
                p.tap('#tab-btn-history')
                p.tap(f'#history-list [data-edit="{key}"]')
                assert p.input_value('#inp-payout') == str(700 + day)
                p.tap('#btn-cancel-edit')
                assert p.input_value('#inp-payout') == '1234' and fixture['state'](p, timer) == before
        assert not errors and not p.evaluate('violations'), (errors, p.evaluate('violations'))
        p.context.close()
        print('PASS history and calendar edit, same IDs, no console/CSP errors, shift:', phase)


def rapid_close(browser,url):
    p,errors=boot(browser,url+'?plus=preview')
    odo(p,50000)
    fixture['clock'](p,(2026,12,18,14))
    # Keep input and click in one task, ahead of the queued autosave.
    p.evaluate("""()=>{
        const field=document.querySelector('#inp-payout');
        field.value='1234';
        field.dispatchEvent(new Event('input',{bubbles:true}));
        document.querySelector('#smart-action').click();
    }""")
    expect(p.locator('#smart-sheet')).to_be_visible()
    assert fixture['state'](p,timer)['draft']['values']['inp-payout']=='1234'
    for width in (320,360,390,430,540):
        p.set_viewport_size({'width':width,'height':844})
        assert p.locator('#smart-sheet').evaluate('''sheet=>{
          const box=sheet.getBoundingClientRect()
          return Math.abs(box.bottom-innerHeight)<1 && box.width===Math.min(480,innerWidth)
            && getComputedStyle(sheet,'::backdrop').backdropFilter==='blur(4px)'
            && getComputedStyle(sheet,'::before').height==='4px'
        }'''),width
    # A second local draft write while the dialog is already open changes object identity.
    fixture['change'](p,'inp-note','keep this draft')
    p.fill('#ss-input','50250')
    p.click('#ss-primary')
    expect(p.locator('#ss-error')).to_be_empty()
    expect(p.locator('#smart-status')).to_contain_text('รอสรุปกะ')
    assert p.input_value('#inp-payout')=='1234' and p.input_value('#inp-note')=='keep this draft'
    assert p.input_value('#inp-km')=='250'
    assert not errors,errors
    p.context.close()
    print('PASS immediate close and pending local autosave')


def isolation(browser,url,fx):
    p,errors=boot(browser,url)
    expect(p.locator('#smart-action')).not_to_be_visible()
    p.click('#btn-timer-start')
    old=fixture['state'](p,timer)
    p.goto(url+'?plus=preview')
    expect(p.locator('#smart-action')).not_to_be_visible()
    assert fixture['state'](p,timer)==old
    assert not errors,errors
    p.context.close()

    p,errors=boot(browser,url+'?plus=preview')
    odo(p,50000)
    p.click('#btn-open-vehicle')
    p.uncheck('#smart-enabled')
    p.click('#btn-close-vehicle')
    expect(p.locator('#smart-action')).to_be_visible()
    p.click('#entry-kind-quick')
    for name,amt in [('Grab',900),('Bolt',800)]:
        p.click('[data-tplat="'+name+'"]')
        p.fill('#inp-trip-amt',str(amt))
        p.click('#btn-add-live-trip')
    p.click('#btn-merge-trips-to-shift')
    expect(p.locator('#inp-payout')).to_have_value('1700')
    fixture['clock'](p,(2026,12,18,15))
    odo(p,50250)
    assert p.input_value('#inp-payout')=='1700'
    p.click('#btn-save-today')
    if p.is_visible('#btn-confirm-ok'):
        p.click('#btn-confirm-ok')
    expect(p.locator('#smart-action')).not_to_be_visible()
    row,=fixture['state'](p,'vroomi_logs_v1')
    assert row['payout']==1700 and row['hours']==2 and len(row['tripItems'])==2
    assert all(t['closedShiftId']==row['id'] for t in fixture['state'](p,'vroomi_live_trips_v1'))
    assert not errors,errors
    p.context.close()
    print('PASS manual timer, toggle, merge two trips and close exactly once')

    p,errors=boot(browser,url+'?plus=preview')
    other=p.context.new_page()
    other.on('pageerror',lambda e:errors.append(str(e)))
    other.goto(p.url)
    other.click('#smart-action')
    odo(p,100)
    expect(other.locator('#smart-sheet')).not_to_be_visible()
    expect(other.locator('#smart-action')).to_have_text('ปิดกะ')
    other.click('#smart-action')
    other.fill('#ss-input','220')
    p.click('#smart-status')
    p.click('#ss-primary')
    expect(other.locator('#smart-sheet')).not_to_be_visible()
    expect(other.locator('#smart-status')).to_contain_text('พักกะ')
    assert not fixture['state'](p,timer).get('endedAt')
    p.click('#smart-status')
    p.click('#ss-primary')
    expect(other.locator('#smart-status')).to_contain_text('กำลังวิ่ง')
    p.fill('#inp-payout','1500')
    expect(other.locator('#inp-payout')).to_have_value('1500')
    fixture['clock'](p,(2026,12,18,14))
    odo(p,200)
    expect(other.locator('#smart-status')).to_contain_text('รอสรุปกะ')
    p.locator('#btn-save-today').evaluate('b=>{b.click();b.click()}')
    wait(p,'!!localStorage.vroomi_logs_v1')
    expect(other.locator('#smart-status')).not_to_be_visible()
    assert len(fixture['state'](p,'vroomi_logs_v1'))==1
    other.close()
    odo(p,200)
    p.fill('#inp-payout','1600')
    fixture['clock'](p,(2026,12,18,16))
    odo(p,300)
    p.click('#btn-save-today')
    if p.is_visible('#btn-confirm-ok'):
        p.click('#btn-confirm-ok')
    wait(p,'JSON.parse(localStorage.vroomi_logs_v1).length===2')
    assert not errors,errors
    p.context.close()
    print('PASS two tabs, double submit and second shift same day')

    fx.update(cloud=True,cloud_revision=1,cloud_payload={},sync_requests=[])
    p,errors=boot(browser,url+'?plus=preview')
    odo(p,50000)
    p.fill('#inp-payout','910')
    fx['owner']='fixture-other'
    p.reload()
    expect(p.locator('#smart-action')).to_have_text('เปิดกะ')
    assert not p.input_value('#inp-payout')
    fx['owner']='fixture-account'
    p.reload()
    expect(p.locator('#smart-action')).to_have_text('ปิดกะ')
    assert p.input_value('#inp-payout')=='910'
    p.click('#smart-status')
    p.click('#ss-discard')
    p.click('#ss-primary')
    expect(p.locator('#smart-status')).not_to_be_visible()
    assert p.input_value('#inp-payout')=='910'
    assert not errors,errors
    p.context.close()
    fx['cloud']=False
    print('PASS account A → B → A, no shift leakage')


if __name__=='__main__':
    with sync_playwright() as pw, fixture['serve'](b'',b'') as (url,fx):
        browser=pw.chromium.launch(executable_path=os.environ.get('VROOMI_CHROME'))
        history_edit(browser, url)
        rapid_close(browser,url)
        isolation(browser,url,fx)
        page,errors=boot(browser,url+'?plus=preview')
        check(page,errors)
        page.context.close()
        for ev in (False,True):
            fuel(browser,url,ev)
        for phase in ('active','paused','closing'):
            recover(browser,phase)
        browser.close()
