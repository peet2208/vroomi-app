"""Loopback only. Check active vehicle, committed odometers and offline service history."""
import os
from pathlib import Path
import runpy
from playwright.sync_api import expect, sync_playwright

fixture = runpy.run_path(str(Path(__file__).with_name('browser-regression.py')))
save_shift = runpy.run_path(str(Path(__file__).with_name('odometer-manual-sync.browser.py')))['save_shift']


def run(browser, url):
    p, errors = fixture['boot'](browser, url, {
        'vroomi_cfg_v1': {'lastOdo': 50000, 'fuelId': 'g95', 'eff': 14, 'price': 38.19},
        'vroomi_fuel_logs_v1': [{'id': 11, 'isoDate': '2026-12-11', 'odo': 50100}]
    }, mobile=True)
    fixture['wait_until_true'](p, '!!navigator.serviceWorker.controller')
    root = p.locator('#care-km-list')
    dialog = p.locator('.sc-sheet[open]')

    def enter():
        p.click('#tab-btn-tools')
        if not p.is_visible('#sub-btn-care'):
            p.click('#driver-vehicle-open')
        if not root.is_visible():
            p.click('#sub-btn-care')

    def submit():
        dialog.locator('[type=submit]').click()
        expect(dialog).to_have_count(0)

    enter()
    root.get_by_text('ใช้เลขหน้าปัด').click()
    dialog.get_by_text('ใช้เลขจากสมุดเติม', exact=False).click()
    expect(dialog.locator('input').first).to_have_value('50100')
    for i in [1, 2]:
        dialog.locator('input[type=number]').nth(i).fill('48000')
    submit()
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50000
    p.click('#tab-btn-today')
    p.fill('#inp-payout', '900')
    p.fill('#inp-km', '40')
    save_shift(p, 1)
    enter()
    expect(p.locator('#care-total-km')).to_have_text('50,140 กม.')
    expect(p.locator('#sc-source')).to_contain_text('ประมาณ')
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50040
    p.click('#tab-btn-today')
    p.click('#btn-toggle-odo')
    p.fill('#inp-odo-end', '50200')
    p.fill('#inp-payout', '1500')
    save_shift(p, 2)
    enter()
    expect(p.locator('#care-total-km')).to_have_text('50,200 กม.')
    expect(p.locator('#sc-source')).to_contain_text('หน้าปัด')
    root.get_by_text('อัปเดตเลขไมล์').click()
    dialog.locator('input').first.fill('3000')
    dialog.locator('[type=submit]').click()
    expect(dialog.locator('[role=alert]')).to_contain_text('น้อยกว่า')
    dialog.get_by_text('ยกเลิก').click()
    p.context.set_offline(True)
    root.get_by_text('ทำแล้ว', exact=True).first.click()
    dialog.locator('input[type=text]').fill('เปลี่ยนที่อู่')
    submit()
    p.reload(wait_until='domcontentloaded')
    enter()
    p.click('#sc-tab-docs')
    docs = p.locator('#sc-docs')
    expect(docs.locator('img[src="/icons/icon-warranty-shield.webp"]').first).to_have_js_property('complete', True)
    assert docs.locator('img[src="/icons/icon-warranty-shield.webp"]').first.evaluate('i=>i.naturalWidth>0')
    p.click('#sc-tab-history')
    history = p.locator('#sc-history')
    history.get_by_text('เปลี่ยนรถ', exact=True).click()
    history.get_by_text('เริ่มดูแลรถคันใหม่').click()
    for i, value in enumerate(['100', '0', '0']):
        dialog.locator('input[type=number]').nth(i).fill(value)
    submit()
    expect(p.locator('#care-total-km')).to_have_text('100 กม.')
    expect(history.get_by_text('เปลี่ยนที่อู่')).to_be_visible()
    expect(history).to_contain_text('รถคันก่อน')
    p.click('#sc-tab-service')
    expect(root).to_contain_text('เหลืออีก 9,900 กม.')
    assert not errors, errors
    print('PASS manual, meter, fuel separation, offline history, shield, vehicle switch')


if __name__ == '__main__':
    with fixture['serve'](b'', b'') as (url, _), sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('VROOMI_CHROME'))
        run(browser, url)
        browser.close()
