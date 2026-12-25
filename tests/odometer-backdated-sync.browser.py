"""Loopback-only browser regression tests for Feedback #21: backdated odometer add/edit/delete/undo sync."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import sync_playwright

fixture = runpy.run_path(str(Path(__file__).with_name('browser-regression.py')))
odo_mod = runpy.run_path(str(Path(__file__).with_name('odometer-manual-sync.browser.py')))
boot = odo_mod['boot_non_plus']
save_shift = odo_mod['save_shift']
wait = fixture['wait_until_true']


def set_date(page, iso_date):
    page.evaluate("""iso => {
      const inp = document.getElementById('inp-date');
      inp.value = iso;
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    }""", iso_date)


def read_care_km(page):
    page.click('#tab-btn-tools')
    if not page.is_visible('#sub-btn-care'):
        page.click('#driver-vehicle-open')
    if not page.is_visible('#care-km-list'):
        page.click('#sub-btn-care')
    txt = page.locator('#care-total-km').text_content()
    page.click('#tab-btn-today')
    return txt


def delete_first_history_item(page, expected_remaining):
    page.click('#tab-btn-history')
    page.locator('[data-del]').first.click()
    page.wait_for_selector('#btn-confirm-ok:visible')
    page.click('#btn-confirm-ok')
    wait(page, f'JSON.parse(localStorage.getItem("vroomi_logs_v1") || "[]").length === {expected_remaining}')


def run_tests(browser, url):
    # 1-3) Backdated add (auto + bill), edit delta (up/down/payout-only), delete + 5s Undo
    p, errors = boot(browser, url, {
        'vroomi_cfg_v1': {
            'lastOdo': 50000,
            'lastOdoCalibratedDate': '2026-12-15',
            'lastOdoCalibratedAt': 1000,
            'fuelId': 'g95',
            'eff': 14,
            'price': 38.19,
        },
        'vroomi_carcare_v1': {
            'sc_vehicle': 'first',
            'sc_profile_first': {
                'km': 50000,
                'start': '2026-12-15',
                'updatedDate': '2026-12-15',
                'time': 1000,
                'updated': 1000,
                'anchors': {'oil': 48000, 'tire': 48000},
            },
        },
    })

    # (a1) Add backdated shift (2026-12-17, auto mode, 150 km)
    set_date(p, '2026-12-17')
    p.fill('#inp-payout', '1000')
    p.fill('#inp-km', '150')
    save_shift(p, 1)
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50150
    assert p.input_value('#inp-odo-start') == '50150'
    assert p.input_value('#cfg-last-odo') == '50150'
    assert read_care_km(p) == '50,150 กม.'

    # (a2) Add second backdated shift (2026-12-16, bill mode, 45.5 km)
    p.click('#mode-btn-bill')
    set_date(p, '2026-12-16')
    p.fill('#inp-payout', '600')
    p.fill('#inp-bill', '150')
    p.fill('#inp-bill-km', '45.5')
    save_shift(p, 2)
    p.click('#mode-btn-auto')
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50195.5
    assert p.input_value('#inp-odo-start') == '50195.5'
    assert read_care_km(p) == '50,195.5 กม.'
    print('PASS 1: Backdated add (auto + bill) updates lastOdo, UI, and Smart Car Care')

    # (b1) Edit 2026-12-17 shift km UP 150 -> 200 (delta = +50, zero double-counting)
    p.click('#tab-btn-history')
    p.locator('[data-edit]').first.click()
    p.wait_for_selector('#edit-banner:not(.hidden)')
    p.fill('#inp-km', '200')
    save_shift(p, 2)
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50245.5
    assert read_care_km(p) == '50,245.5 กม.'

    # (b2) Edit 2026-12-17 shift km DOWN 200 -> 120 (delta = -80)
    p.click('#tab-btn-history')
    p.locator('[data-edit]').first.click()
    p.wait_for_selector('#edit-banner:not(.hidden)')
    p.fill('#inp-km', '120')
    save_shift(p, 2)
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50165.5
    assert read_care_km(p) == '50,165.5 กม.'

    # (b3) Edit 2026-12-17 shift payout only (km unchanged -> delta = 0)
    p.click('#tab-btn-history')
    p.locator('[data-edit]').first.click()
    p.wait_for_selector('#edit-banner:not(.hidden)')
    p.fill('#inp-payout', '1150')
    save_shift(p, 2)
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50165.5
    assert read_care_km(p) == '50,165.5 กม.'
    print('PASS 2: Backdated edit applies exact delta (+50, -80, 0) with zero double-counting')

    # (c1) Delete 2026-12-17 shift (120 km) -> reverts to 50045.5
    delete_first_history_item(p, 1)
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50045.5

    # (c2) Undo delete within 5s -> restores 50165.5 cleanly
    undo_btn = p.locator('button:has-text("เลิกทำ")').first
    undo_btn.click()
    wait(p, 'JSON.parse(localStorage.getItem("vroomi_logs_v1") || "[]").length === 2')
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50165.5
    assert read_care_km(p) == '50,165.5 กม.'

    # (c3) Delete both backdated shifts -> back to exact baseline 50000
    delete_first_history_item(p, 1)
    delete_first_history_item(p, 0)
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50000
    assert read_care_km(p) == '50,000 กม.'
    assert not errors, errors
    p.context.close()
    print('PASS 3: Backdated delete + 5s Undo adjusts lastOdo and Smart Car Care cleanly')

    # 4) Non-negative guard on delete when lastOdo < deleted shift km
    p2, errors2 = boot(browser, url, {
        'vroomi_cfg_v1': {'lastOdo': 80, 'fuelId': 'g95', 'eff': 14, 'price': 38.19},
    })
    set_date(p2, '2026-12-17')
    p2.fill('#inp-payout', '500')
    p2.fill('#inp-km', '100')
    save_shift(p2, 1)
    assert fixture['state'](p2, 'vroomi_cfg_v1')['lastOdo'] == 180
    # Lower lastOdo directly below 100 without changing calibration timestamp to test clamp >= 0
    p2.evaluate("""() => {
      const cfg = JSON.parse(localStorage.getItem('vroomi_cfg_v1'));
      cfg.lastOdo = 40;
      localStorage.setItem('vroomi_cfg_v1', JSON.stringify(cfg));
    }""")
    p2.reload(wait_until='domcontentloaded')
    p2.wait_for_selector('#btn-save-today')
    p2.evaluate("() => document.querySelectorAll('.modal-backdrop, #modal-onboarding').forEach(el => el.classList.add('hidden'))")
    delete_first_history_item(p2, 0)
    assert fixture['state'](p2, 'vroomi_cfg_v1')['lastOdo'] == 0
    assert p2.input_value('#inp-odo-start') == ''
    assert p2.input_value('#cfg-last-odo') == ''
    assert not errors2, errors2
    p2.context.close()
    print('PASS 4: Delete clamps odometer cleanly at 0 (never negative)')

    # 5) Manual Settings calibration baseline protection (pre-calibration backdated shifts do NOT double-count)
    p3, errors3 = boot(browser, url, {
        'vroomi_cfg_v1': {'lastOdo': 50000, 'fuelId': 'g95', 'eff': 14, 'price': 38.19},
    })
    today_iso = p3.input_value('#inp-date')
    p3.click('#btn-open-vehicle')
    p3.wait_for_selector('#cfg-last-odo:visible')
    p3.fill('#cfg-last-odo', '60000')
    p3.click('#btn-save-vehicle')
    wait(p3, 'JSON.parse(localStorage.getItem("vroomi_cfg_v1") || "{}").lastOdo === 60000')
    assert fixture['state'](p3, 'vroomi_cfg_v1')['lastOdoCalibratedDate'] == today_iso

    # Backdated shift on 2026-12-17 (< calibration date) must NOT modify 60000 on add/edit/delete
    set_date(p3, '2026-12-17')
    p3.fill('#inp-payout', '800')
    p3.fill('#inp-km', '150')
    save_shift(p3, 1)
    assert fixture['state'](p3, 'vroomi_cfg_v1')['lastOdo'] == 60000

    p3.click('#tab-btn-history')
    p3.locator('[data-edit]').first.click()
    p3.wait_for_selector('#edit-banner:not(.hidden)')
    p3.fill('#inp-km', '220')
    save_shift(p3, 1)
    assert fixture['state'](p3, 'vroomi_cfg_v1')['lastOdo'] == 60000

    delete_first_history_item(p3, 0)
    assert fixture['state'](p3, 'vroomi_cfg_v1')['lastOdo'] == 60000

    # Shift on today_iso (>= calibration date) DOES update 60000 -> 60050
    p3.click('#tab-btn-today')
    set_date(p3, today_iso)
    p3.fill('#inp-payout', '600')
    p3.fill('#inp-km', '50')
    save_shift(p3, 1)
    assert fixture['state'](p3, 'vroomi_cfg_v1')['lastOdo'] == 60050
    assert not errors3, errors3
    p3.context.close()
    print('PASS 5: Manual Settings calibration baseline blocks pre-calibration double-counting')

    # 6) Existing user upgrade (lastOdo set without lastOdoCalibratedDate): backdated add/edit/delete works
    p4, errors4 = boot(browser, url, {
        'vroomi_cfg_v1': {'lastOdo': 40000, 'fuelId': 'g95', 'eff': 14, 'price': 38.19},
    })
    set_date(p4, '2026-12-17')
    p4.fill('#inp-payout', '900')
    p4.fill('#inp-km', '125')
    save_shift(p4, 1)
    assert fixture['state'](p4, 'vroomi_cfg_v1')['lastOdo'] == 40125

    p4.click('#tab-btn-history')
    p4.locator('[data-edit]').first.click()
    p4.wait_for_selector('#edit-banner:not(.hidden)')
    p4.fill('#inp-km', '160')
    save_shift(p4, 1)
    assert fixture['state'](p4, 'vroomi_cfg_v1')['lastOdo'] == 40160

    delete_first_history_item(p4, 0)
    assert fixture['state'](p4, 'vroomi_cfg_v1')['lastOdo'] == 40000
    assert not errors4, errors4
    p4.context.close()
    print('PASS 6: Legacy lastOdo without calibration date handles backdated add/edit/delete cleanly')

    # 7) Backdated shift with green box #inp-odo-end updates lastOdo + sets calibration date to that shift date
    p5, errors5 = boot(browser, url, {
        'vroomi_cfg_v1': {
            'lastOdo': 40000,
            'lastOdoCalibratedDate': '2026-12-15',
            'lastOdoCalibratedAt': 1000,
            'fuelId': 'g95',
            'eff': 14,
            'price': 38.19,
        },
    })
    set_date(p5, '2026-12-17')
    p5.click('#btn-toggle-odo')
    p5.fill('#inp-odo-end', '40180')
    p5.fill('#inp-payout', '1100')
    save_shift(p5, 1)
    cfg5 = fixture['state'](p5, 'vroomi_cfg_v1')
    assert cfg5['lastOdo'] == 40180
    assert cfg5['lastOdoCalibratedDate'] == '2026-12-17'

    # Shift on 2026-12-16 (< 2026-12-17 actual meter) must NOT double-count
    set_date(p5, '2026-12-16')
    p5.fill('#inp-payout', '700')
    p5.fill('#inp-km', '100')
    save_shift(p5, 2)
    assert fixture['state'](p5, 'vroomi_cfg_v1')['lastOdo'] == 40180
    assert not errors5, errors5
    p5.context.close()
    print('PASS 7: Backdated green-box #inp-odo-end updates lastOdo and anchors calibration date')


def main():
    with fixture['serve'](b'', b'') as (url, _state):
        with sync_playwright() as pw:
            chrome = os.getenv('VROOMI_CHROME') or ('/usr/bin/google-chrome' if Path('/usr/bin/google-chrome').exists() else None)
            browser = pw.chromium.launch(executable_path=chrome) if chrome else pw.chromium.launch()
            try:
                run_tests(browser, url)
            finally:
                browser.close()
    print('ALL BACKDATED ODOMETER REGRESSION TESTS PASSED')


if __name__ == '__main__':
    main()
