#!/usr/bin/env python3
"""
Targeted Browser QA Suite for Vroomi V3.2.7:
- Feature 01: Vroomi Life Export (Free CSV with UTF-8 BOM & Formula Guard + Plus A4 PDF สรุปชีวิตการเงิน)
- Feature 02: Privacy-First Share Cards (3 Free Inspiration Themes, Default Hide-Money, 4:5 & 9:16)
- Mobile 360px Light / Dark / Eye Shield layout & touch target verification
"""
import http.server
import json
import socketserver
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent / "public"
RESULTS = []


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def translate_path(self, path):
        clean = path.split("?", 1)[0]
        if clean == "/guide":
            return str(ROOT / "guide.html")
        return super().translate_path(path)

    def log_message(self, fmt, *args):
        pass


def start_server():
    class ReusableTCPServer(socketserver.TCPServer):
        allow_reuse_address = True

    srv = ReusableTCPServer(("127.0.0.1", 0), QuietHandler)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, f"http://127.0.0.1:{port}"


def record(name, ok, detail=""):
    RESULTS.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""))
    if not ok:
        raise AssertionError(f"{name} failed: {detail}")


def setup_mocks(page, plus_state="free"):
    api_calls = []

    def handle(route):
        url = route.request.url
        if "/api/" in url:
            api_calls.append(url)
        if "/api/me" in url:
            body = {
                "configured": True,
                "loggedIn": False,
                "trial": {"line": "https://lin.ee/759yQP1", "qr": ""},
            }
            if plus_state == "expired":
                body["trial"]["status"] = "expired"
            route.fulfill(status=200, content_type="application/json", body=json.dumps(body))
            return
        if "/api/oil-prices" in url:
            route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "prices": {}}))
            return
        if "/api/hotspots" in url:
            route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "items": []}))
            return
        route.continue_()

    page.route("**/*", handle)
    return api_calls


def seed_life_and_driver(page, today="2026-12-26"):
    """Seed realistic synthetic Driver + Life records including formula-injection payloads & PII traps."""
    month = today[:7]
    life_data = {
        "version": 1,
        "scope": "legacy",
        "revision": "11111111-1111-4111-8111-111111111111",
        "bills": [
            {
                "id": "22222222-2222-4222-8222-222222222221",
                "created": 1764547200000,
                "updated": 1764547200000,
                "versions": [
                    {"name": "ค่าเช่าห้อง", "amount": 450000, "day": 5, "start": month, "active": True, "category": "ที่พัก"}
                ],
            },
            {
                "id": "22222222-2222-4222-8222-222222222222",
                "created": 1764547200000,
                "updated": 1764547200000,
                "versions": [
                    {"name": "@ค่าไฟค้างจ่าย", "amount": 120000, "day": 28, "start": month, "active": True, "category": "น้ำไฟเน็ต"}
                ],
            },
        ],
        "entries": [
            {
                "id": "33333333-3333-4333-8333-333333333331",
                "created": 1764892800000,
                "updated": 1764892800000,
                "kind": "income",
                "name": "=CMD|\"/C calc\"!A0",
                "amount": 150000,
                "date": f"{month}-08",
                "note": "SECRET_LIFE_NOTE +1+1",
                "category": "",
                "bill": "",
                "month": "",
                "planned": 0,
            },
            {
                "id": "33333333-3333-4333-8333-333333333332",
                "created": 1764892800000,
                "updated": 1764892800000,
                "kind": "payment",
                "name": "ค่าเช่าห้อง",
                "amount": 450000,
                "date": f"{month}-05",
                "note": "",
                "category": "ที่พัก",
                "bill": "22222222-2222-4222-8222-222222222221",
                "month": month,
                "planned": 450000,
            },
            {
                "id": "33333333-3333-4333-8333-333333333333",
                "created": 1765065600000,
                "updated": 1765065600000,
                "kind": "expense",
                "name": "-ข้าวกลางวัน, กาแฟ",
                "amount": 18000,
                "date": f"{month}-10",
                "note": "[vroomi:sub=ค่ากินอยู่] SECRET_PERSONAL_NOTE",
                "category": "ค่ากินอยู่",
                "bill": "",
                "month": "",
                "planned": 0,
            },
            {
                "id": "33333333-3333-4333-8333-333333333334",
                "created": 1765152000000,
                "updated": 1765152000000,
                "kind": "deposit",
                "name": "ออมเงินฉุกเฉิน",
                "amount": 200000,
                "date": f"{month}-12",
                "note": "แยกเก็บแล้ว",
                "category": "",
                "bill": "",
                "month": "",
                "planned": 0,
            },
        ],
    }
    driver_logs = [
        {
            "id": 9001,
            "isoDate": f"{month}-05",
            "date": "5 ธ.ค. 69",
            "platform": "Grab",
            "payout": 1800,
            "tip": 100,
            "km": 120,
            "hours": 8,
            "energyCost": 300,
            "extra": 50,
            "wearCost": 50,
            "net": 1500,
            "cashFlow": 1550,
            "note": "Somchai secret@example.invalid กข9999",
            "fuelId": "g95",
        },
        {
            "id": 9002,
            "isoDate": f"{month}-10",
            "date": "10 ธ.ค. 69",
            "platform": "Bolt",
            "payout": 2200,
            "tip": 50,
            "km": 180,
            "hours": 9,
            "energyCost": 350,
            "extra": 0,
            "wearCost": 50,
            "net": 1850,
            "cashFlow": 1900,
            "note": "PRIVATE_PLATE กข9999",
            "fuelId": "g95",
        },
        {
            "id": 9003,
            "isoDate": today,
            "date": "26 ธ.ค. 69",
            "platform": "Grab",
            "payout": 1500,
            "tip": 0,
            "km": 95,
            "hours": 6,
            "energyCost": 250,
            "extra": 0,
            "wearCost": 50,
            "net": 1200,
            "cashFlow": 1250,
            "note": "driver@secret.test",
            "fuelId": "g95",
        },
    ]
    cfg = {
        "fuelId": "g95",
        "price": 35,
        "eff": 14,
        "manualPrice": True,
        "dailyGoal": 1000,
        "goalOn": True,
        "rentalOn": False,
        "wearOn": False,
        "taxInsOn": False,
        "lifeGoal": {"home": 4500, "family": 4000, "utilities": 1200, "saving": 4000},
        "restDays": {f"{month}-06": True, f"{month}-13": True},
    }
    page.add_init_script(
        f"""
        localStorage.setItem('vroomi_logs_v1', {json.dumps(json.dumps(driver_logs))});
        localStorage.setItem('vroomi_cfg_v1', {json.dumps(json.dumps(cfg))});
        localStorage.setItem('vroomi_life_v1:legacy', {json.dumps(json.dumps(life_data))});
        // Capture Canvas text calls for deterministic verification
        const _origFillText = CanvasRenderingContext2D.prototype.fillText;
        window.__v327Drawn = [];
        CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {{
            if (this.canvas && this.canvas.width === 1080) window.__v327Drawn.push(String(text));
            return _origFillText.call(this, text, ...args);
        }};
        """
    )


def main():
    srv, base_url = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()

            # ===== TEST GROUP 1: FREE USER — LIFE CSV EXPORT + PLUS PDF GATE =====
            ctx = browser.new_context(viewport={"width": 360, "height": 780}, accept_downloads=True)
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            api_calls = setup_mocks(page, plus_state="expired")
            seed_life_and_driver(page)

            page.goto(base_url, wait_until="networkidle")
            page.click("#tab-btn-life")
            page.wait_for_selector("#life-btn-export-csv")

            # Verify Free CSV button text and accessibility
            csv_label = page.locator("#life-btn-export-csv").inner_text().strip()
            record(
                "Life Free CSV button label",
                csv_label == "ดาวน์โหลด CSV (เปิดใน Excel ได้)",
                csv_label,
            )

            before_api_count = len(api_calls)
            with page.expect_download() as dl_info:
                page.click("#life-btn-export-csv")
            dl = dl_info.value
            raw_bytes = Path(dl.path()).read_bytes()
            after_api_count = len(api_calls)
            csv_text = raw_bytes.decode("utf-8-sig")

            record(
                "Life CSV UTF-8 BOM + zero API calls",
                raw_bytes.startswith(b"\xef\xbb\xbf") and after_api_count == before_api_count,
                f"filename={dl.suggested_filename}, bytes={len(raw_bytes)}, api_delta={after_api_count - before_api_count}",
            )
            record(
                "Life CSV Formula Injection Guard & real data",
                ("\"'=CMD|\"\"/C calc\"\"!A0\"" in csv_text)
                and ("\"'-ข้าวกลางวัน, กาแฟ\"" in csv_text)
                and ("\"'@ค่าไฟค้างจ่าย\"" in csv_text)
                and ("\"ออมเงินฉุกเฉิน\"" in csv_text)
                and ("[vroomi:sub=" not in csv_text),
                "Neutralized =, -, @ and exported all real Life categories",
            )

            # Verify Free user clicking PDF opens Native Cozy Plus Sheet without blocking CSV
            pdf_label = page.locator("#life-btn-print-pdf").inner_text().strip()
            record("Life PDF button label", pdf_label == "พิมพ์สรุปชีวิตการเงิน (PDF)", pdf_label)
            page.click("#life-btn-print-pdf")
            page.wait_for_selector("#trial-sheet[open]")
            record(
                "Life PDF Plus gate opens Native Cozy Plus Sheet politely",
                page.locator("#trial-sheet[open]").is_visible()
                and page.locator("#life-btn-export-csv").is_enabled(),
                "Native Cozy Plus sheet opened; CSV button remains enabled",
            )
            page.click("#trial-close-x")

            # ===== TEST GROUP 2: 360px LIGHT / DARK / EYE SHIELD QA ON LIFE EXPORT =====
            for theme in ("light", "dark", "shield"):
                page.evaluate(
                    """(theme) => {
                        document.body.classList.toggle('dark-mode', theme !== 'light');
                        document.body.classList.toggle('eye-shield-on', theme === 'shield');
                    }""",
                    theme,
                )
                metrics = page.evaluate(
                    """() => {
                        const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
                        const csvBox = document.getElementById('life-btn-export-csv').getBoundingClientRect();
                        const pdfBox = document.getElementById('life-btn-print-pdf').getBoundingClientRect();
                        const chk1 = document.querySelector('label[for="life-pdf-opt-tx"]').getBoundingClientRect();
                        const chk2 = document.querySelector('label[for="life-pdf-opt-notes"]').getBoundingClientRect();
                        return { overflow, minH: Math.min(csvBox.height, pdfBox.height, chk1.height, chk2.height) };
                    }"""
                )
                record(
                    f"Life Export 360px {theme} layout & >=44px touch targets",
                    (not metrics["overflow"]) and metrics["minH"] >= 44,
                    f"overflow={metrics['overflow']}, minH={metrics['minH']:.1f}px",
                )

            # ===== TEST GROUP 3: PRIVACY-FIRST SHARE CARDS (3 FREE THEMES, FREE USER) =====
            page.click("#tab-btn-history")
            page.wait_for_selector("#btn-open-story-card-summary")
            page.evaluate("window.__v327Drawn.length = 0")
            page.click("#btn-open-story-card-summary")
            page.wait_for_selector("#vroomi-poster-backdrop.open")
            page.wait_for_selector("#vps-btn-download:enabled")

            story_switch = page.locator("#vps-tog-story-money")
            record(
                "Share Card Story mode default hides all money (switch OFF)",
                story_switch.is_visible() and story_switch.get_attribute("aria-checked") == "false",
                f"aria-checked={story_switch.get_attribute('aria-checked')}",
            )

            expected_themes = [
                ("builder", "วัยรุ่นสร้างตัว", "อาจไม่ได้รวยในวันนี้ แต่ทุกวันกำลังสร้างอนาคต"),
                ("kilometers", "ทุกกิโลเมตรมีความหมาย", "ทุกเส้นทาง คืออีกหนึ่งก้าวของชีวิต"),
                ("worklife", "ทำงานเพื่อใช้ชีวิต", "หาเงินให้เต็มที่ พักผ่อนให้เต็มใจ"),
            ]
            for tid, title, quote in expected_themes:
                page.evaluate("window.__v327Drawn.length = 0")
                page.click(f'[data-vps-story-theme="{tid}"]')
                page.wait_for_selector("#vps-btn-download:enabled")
                drawn = " ".join(page.evaluate("window.__v327Drawn"))
                has_money = "฿" in drawn
                has_pii = any(bad in drawn for bad in ("Somchai", "secret@example", "กข9999", "driver@secret", "249", "Plus"))
                has_watermark = "vroomi.app · สมุดจดยอดคนขับ" in drawn
                has_quote = all(word in drawn for word in quote.split(" "))
                record(
                    f"Share Card theme '{title}' default privacy + quote + watermark (4:5)",
                    (title in drawn) and has_quote and (not has_money) and (not has_pii) and has_watermark,
                    f"money={has_money}, pii_or_upsell={has_pii}, watermark={has_watermark}",
                )

            # Verify 9:16 Story ratio & download filename
            page.click("#vps-tog-ratio")
            page.wait_for_selector("#vps-btn-download:enabled")
            nat_h = page.locator("#vps-preview-img").evaluate("img => img.naturalHeight")
            with page.expect_download() as story_dl:
                page.click("#vps-btn-download")
            record(
                "Share Card 9:16 Story PNG export",
                nat_h == 1920 and story_dl.value.suggested_filename == "vroomi-story-worklife.png",
                f"height={nat_h}, filename={story_dl.value.suggested_filename}",
            )

            # Verify voluntary opt-in show-money switch
            page.evaluate("window.__v327Drawn.length = 0")
            page.click("#vps-tog-story-money")
            page.wait_for_selector("#vps-btn-download:enabled")
            opt_in_drawn = " ".join(page.evaluate("window.__v327Drawn"))
            record(
                "Share Card opt-in switch shows baht amounts when user turns it ON",
                story_switch.get_attribute("aria-checked") == "true" and ("฿" in opt_in_drawn),
                "Voluntary show-money switch enabled baht display",
            )

            # Verify 360px Light / Dark / Eye Shield inside Story Share Card Studio
            for theme in ("light", "dark", "shield"):
                page.evaluate(
                    """(theme) => {
                        document.body.classList.toggle('dark-mode', theme !== 'light');
                        document.body.classList.toggle('eye-shield-on', theme === 'shield');
                    }""",
                    theme,
                )
                sheet_m = page.evaluate(
                    """() => {
                        const s = document.getElementById('vroomi-poster-sheet');
                        const overflow = s.scrollWidth > s.clientWidth;
                        const btns = [...s.querySelectorAll('button')].filter(b => b.offsetParent !== null);
                        const minH = Math.min(...btns.map(b => b.getBoundingClientRect().height));
                        return { overflow, minH, count: btns.length };
                    }"""
                )
                record(
                    f"Share Card Studio 360px {theme} layout & >=44px touch targets",
                    (not sheet_m["overflow"]) and sheet_m["minH"] >= 44,
                    f"overflow={sheet_m['overflow']}, minH={sheet_m['minH']:.1f}px, buttons={sheet_m['count']}",
                )

            record("Free flow zero console/page errors", len(errors) == 0, str(errors))
            ctx.close()

            # ===== TEST GROUP 4: PLUS USER — LIFE A4 PDF TEMPLATE & 2 PRIVACY CHECKBOXES =====
            ctx2 = browser.new_context(viewport={"width": 360, "height": 780})
            page2 = ctx2.new_page()
            errors2 = []
            page2.on("pageerror", lambda e: errors2.append(str(e)))
            setup_mocks(page2)
            seed_life_and_driver(page2)

            page2.goto(base_url + "/?plus=preview", wait_until="networkidle")
            page2.evaluate("window.__printCount = 0; window.print = () => { window.__printCount++; };")
            page2.click("#tab-btn-life")
            page2.wait_for_selector("#life-btn-print-pdf")

            tx_default = page2.locator("#life-pdf-opt-tx").is_checked()
            note_default = page2.locator("#life-pdf-opt-notes").is_checked()
            record(
                "Life PDF 2 checkboxes default OFF for privacy",
                (not tx_default) and (not note_default),
                f"tx={tx_default}, notes={note_default}",
            )

            # Print with both OFF
            page2.click("#life-btn-print-pdf")
            sheet_text = page2.locator("#life-print-sheet").inner_text()
            has_svg = page2.locator("#life-print-sheet svg.lp-svg-chart").count() == 1
            body_has_cls = page2.evaluate("document.body.classList.contains('vroomi-life-print')")

            record(
                "Life PDF A4 default layout (title, KPIs, 1-line bridge, SVG chart, disclaimer, no private notes/tx)",
                body_has_cls
                and has_svg
                and ("Vroomi Life · สรุปชีวิตการเงิน" in sheet_text)
                and ("รายงานทางบัญชี" not in sheet_text)
                and ("รายรับเข้าชีวิตทั้งหมด" in sheet_text)
                and ("บิลประจำที่จ่ายแล้ว" in sheet_text)
                and ("ค่ากินอยู่ประจำวัน" in sheet_text)
                and ("เงินออมที่แยกเก็บแล้ว" in sheet_text)
                and ("กำไรสุทธิจากการขับรถ" in sheet_text)
                and ("บิลค้างจ่ายไม่ถือเป็นเงินจ่ายออกจริง" in sheet_text)
                and ("ไม่ใช่ Statement ธนาคาร เอกสารรับรองรายได้ หรือหลักฐานการยื่นภาษีอย่างเป็นทางการ" in sheet_text)
                and ("ตารางรายการรับ–จ่ายทั้งหมดในเดือน" not in sheet_text)
                and ("SECRET_PERSONAL_NOTE" not in sheet_text)
                and ("SECRET_LIFE_NOTE" not in sheet_text),
                "All 6 A4 sections present; zero personal notes & zero transaction appendix when unchecked",
            )

            # Generate real Chromium A4 PDF bytes
            pdf_bytes = page2.pdf(prefer_css_page_size=True, display_header_footer=False)
            record(
                "Life PDF generates valid A4 PDF bytes via Chromium @media print",
                pdf_bytes.startswith(b"%PDF-") and len(pdf_bytes) > 5000,
                f"pdf_bytes={len(pdf_bytes)}",
            )

            # Cleanup via afterprint
            page2.evaluate("window.dispatchEvent(new Event('afterprint'))")
            record(
                "Life PDF cleans up print sheet on afterprint",
                not page2.evaluate("document.body.classList.contains('vroomi-life-print')")
                and page2.locator("#life-print-sheet").inner_text().strip() == "",
                "Cleaned up cleanly",
            )

            # Print with BOTH checkboxes checked ON
            page2.check("#life-pdf-opt-tx")
            page2.check("#life-pdf-opt-notes")
            page2.click("#life-btn-print-pdf")
            full_text = page2.locator("#life-print-sheet").inner_text()
            record(
                "Life PDF with both checkboxes ON appends full transaction table and personal notes",
                ("ตารางรายการรับ–จ่ายทั้งหมดในเดือน" in full_text)
                and ("SECRET_PERSONAL_NOTE" in full_text)
                and ("SECRET_LIFE_NOTE" in full_text)
                and ("[vroomi:sub=" not in full_text),
                "Transaction appendix & cleaned personal notes included",
            )
            page2.evaluate("window.dispatchEvent(new Event('afterprint'))")

            record("Plus PDF flow zero console/page errors", len(errors2) == 0, str(errors2))
            ctx2.close()
            browser.close()
    finally:
        srv.shutdown()

    print(f"\nALL {len(RESULTS)} V3.2.7 TARGETED BROWSER QA CHECKS PASSED!")


if __name__ == "__main__":
    main()
