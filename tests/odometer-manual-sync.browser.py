"""Loopback-only browser tests for Free/Non-Plus odometer auto-update on manual km and green-box odo."""
import json
import os
import runpy
from pathlib import Path
from playwright.sync_api import sync_playwright

fixture = runpy.run_path(str(Path(__file__).with_name('browser-regression.py')))
wait = fixture['wait_until_true']


def boot_non_plus(browser, url, seed=None):
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(8000)
    fixture['clock'](page, (2026, 12, 18, 18, 0))
    page.goto(url, wait_until='domcontentloaded')
    if seed:
        page.evaluate("""items => {
          localStorage.clear();
          sessionStorage.clear();
          for (const [k, v] of Object.entries(items)) {
            localStorage.setItem(k, JSON.stringify(v));
          }
        }""", seed)
        page.reload(wait_until='domcontentloaded')
    page.wait_for_selector('#btn-save-today')
    page.evaluate("""() => {
      document.querySelectorAll('.modal-backdrop, #modal-onboarding').forEach(el => el.classList.add('hidden'));
    }""")
    return page, errors


def save_shift(page, expected_count):
    page.click('#btn-save-today')
    page.wait_for_timeout(200)
    if page.is_visible('#btn-confirm-ok'):
        page.click('#btn-confirm-ok')
    wait(page, f'JSON.parse(localStorage.getItem("vroomi_logs_v1") || "[]").length === {expected_count}')


def run_tests(browser, url):
    # 1) Non-Plus: green box (#inp-odo-end) updates lastOdo, #inp-odo-start, and #cfg-last-odo
    p, errors = boot_non_plus(browser, url, {'vroomi_cfg_v1': {'lastOdo': 50000, 'fuelId': 'g95', 'eff': 14, 'price': 38.19}})
    assert p.input_value('#inp-odo-start') == '50000', p.input_value('#inp-odo-start')
    p.click('#btn-toggle-odo')
    p.fill('#inp-odo-end', '50125')
    assert p.input_value('#inp-km') == '125', p.input_value('#inp-km')
    p.fill('#inp-payout', '1200')
    save_shift(p, 1)
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50125
    assert p.input_value('#inp-odo-start') == '50125'
    assert p.input_value('#inp-odo-end') == ''
    assert p.input_value('#cfg-last-odo') == '50125'
    assert not errors, errors
    print('PASS 1: Non-Plus green box (#inp-odo-end) updates lastOdo, #inp-odo-start, #cfg-last-odo')

    # 2) Non-Plus: manual #inp-km (without #inp-odo-end) increments lastOdo + updates #inp-odo-start + #cfg-last-odo
    p.fill('#inp-payout', '1000')
    p.fill('#inp-km', '140')
    save_shift(p, 2)
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50265
    assert p.input_value('#inp-odo-start') == '50265'
    assert p.input_value('#cfg-last-odo') == '50265'

    # 2b) Second manual shift on same day with decimal km
    p.fill('#inp-payout', '600')
    p.fill('#inp-km', '60.5')
    save_shift(p, 3)
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50325.5
    assert p.input_value('#inp-odo-start') == '50325.5'
    assert p.input_value('#cfg-last-odo') == '50326'

    # 2c) Bill mode manual #inp-bill-km also increments lastOdo
    p.click('#mode-btn-bill')
    p.fill('#inp-payout', '900')
    p.fill('#inp-bill', '300')
    p.fill('#inp-bill-km', '100')
    save_shift(p, 4)
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50425.5
    assert p.input_value('#inp-odo-start') == '50425.5'
    assert p.input_value('#cfg-last-odo') == '50426'
    p.click('#mode-btn-auto')
    assert not errors, errors
    print('PASS 2: Non-Plus manual km (auto + decimal + bill) increments lastOdo & UI')

    # 3) Non-Plus: backdated shift (yesterday) must NOT increment lastOdo
    p.evaluate("""() => {
      const inp = document.getElementById('inp-date');
      inp.value = '2026-12-17';
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    }""")
    p.fill('#inp-payout', '850')
    p.fill('#inp-km', '150')
    save_shift(p, 5)
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50425.5
    assert p.input_value('#inp-odo-start') == '50425.5'
    assert p.input_value('#cfg-last-odo') == '50426'
    assert not errors, errors
    print('PASS 3: Backdated shift does NOT modify lastOdo')

    # 4) Non-Plus: editing an existing shift for today must NOT double-add lastOdo
    p.click('#tab-btn-history')
    p.locator('[data-edit]').first.click()
    p.wait_for_selector('#edit-banner:not(.hidden)')
    p.fill('#inp-payout', '1050')
    save_shift(p, 5)
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50425.5
    assert p.input_value('#inp-odo-start') == '50425.5'
    assert not errors, errors
    print('PASS 4: Editing existing shift does NOT double-add lastOdo')

    # 5) Non-Plus: midday quick expense does NOT modify lastOdo
    p.click('#entry-kind-quick')
    p.click('#btn-midday-sub-exp')
    p.fill('#inp-quick-amt', '80')
    p.click('#btn-save-quick-exp')
    wait(p, 'JSON.parse(localStorage.getItem("vroomi_logs_v1") || "[]").length === 6')
    assert fixture['state'](p, 'vroomi_cfg_v1')['lastOdo'] == 50425.5
    assert not errors, errors
    p.context.close()
    print('PASS 5: Midday quick expense does NOT modify lastOdo')

    # 6) Non-Plus: when lastOdo is unset (0), manual #inp-km does NOT set lastOdo,
    #    but entering #inp-odo-end in green box DOES initialize lastOdo
    p2, errors2 = boot_non_plus(browser, url, {'vroomi_cfg_v1': {'fuelId': 'g95', 'eff': 14, 'price': 38.19}})
    p2.fill('#inp-payout', '800')
    p2.fill('#inp-km', '120')
    save_shift(p2, 1)
    assert not fixture['state'](p2, 'vroomi_cfg_v1').get('lastOdo')
    p2.click('#btn-toggle-odo')
    p2.fill('#inp-odo-start', '24150')
    p2.fill('#inp-odo-end', '24290')
    p2.fill('#inp-payout', '950')
    save_shift(p2, 2)
    assert fixture['state'](p2, 'vroomi_cfg_v1')['lastOdo'] == 24290
    assert p2.input_value('#inp-odo-start') == '24290'
    assert p2.input_value('#cfg-last-odo') == '24290'
    assert not errors2, errors2
    p2.context.close()
    print('PASS 6: Unset lastOdo stays unset on manual km, initializes on green-box #inp-odo-end')


def main():
    with fixture['serve'](b'', b'') as (url, _state):
        with sync_playwright() as pw:
            chrome = os.getenv('VROOMI_CHROME') or ('/usr/bin/google-chrome' if Path('/usr/bin/google-chrome').exists() else None)
            browser = pw.chromium.launch(executable_path=chrome) if chrome else pw.chromium.launch()
            try:
                run_tests(browser, url)
            finally:
                browser.close()
    print('ALL ODOMETER MANUAL SYNC BROWSER TESTS PASSED')


if __name__ == '__main__':
    main()
