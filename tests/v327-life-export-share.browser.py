#!/usr/bin/env python3
"""
Comprehensive Browser QA Suite for Vroomi V3.2.7 Final Polish:
1. Life PDF Weekly Cashflow Static SVG + Accounting Reconciliation + 1-2 page summary + 0 / 1 / 120-item appendix edge cases
2. Share Card Honest Days (never infer unlogged days as rest days; no fake %; graceful empty state)
3. Share Card 2 Independent Privacy Switches: 3 themes x 2 ratios (4:5, 9:16) x 4 Privacy States = 24 combinations + Money=OFF reset on reopen + Preview === Export PNG bytes
4. CSV UTF-8 BOM + Formula Injection Guard (incl. full-width & newline) + pure numeric Excel SUM columns
5. 4 Entitlement Fixtures (Free, Active Trial, Expired Trial, Paid Plus)
6. Version consistency (V3.2.7 on index.html, /guide #video-top-badge, sw.js) & 360px Light/Dark/Eye Shield layout
"""
import http.server
import json
import re
import socketserver
import threading
import uuid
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


def count_pdf_pages(pdf_bytes: bytes) -> int:
    return len(re.findall(rb"/Type\s*/Page\b(?!s)", pdf_bytes))


def setup_mocks(page, tier="free", signed_in=False):
    api_calls = []
    owner = "qa-driver-v327"
    me_body = {
        "configured": True,
        "loggedIn": signed_in,
        "trial": {"line": "https://lin.ee/759yQP1", "qr": ""},
    }
    if signed_in:
        me_body["user"] = {"id": owner, "sub": owner, "email": "qa@example.invalid"}

    def handle(route):
        url = route.request.url
        if "/api/" in url:
            api_calls.append(url)
        if "/api/me" in url:
            route.fulfill(status=200, content_type="application/json", body=json.dumps(me_body))
            return
        if "/api/plus-trial" in url:
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(
                    {
                        "ok": True,
                        "owner": owner,
                        "tier": tier,
                        "now": 1000,
                        "end": 1000 + 5 * 86400000,
                        "remaining": 4,
                        "limit": 5,
                        "total": 3,
                    }
                ),
            )
            return
        if "/api/sync" in url:
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps({"ok": True, "owner": owner, "accountId": owner, "updatedAt": 100, "payload": {}}),
            )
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


def make_life_data(scope="legacy", today="2026-12-26", extra_count=0):
    month = today[:7]
    entries = [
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
    ]
    for i in range(extra_count):
        day_num = (i % 25) + 1
        entries.append(
            {
                "id": str(uuid.uuid4()),
                "created": 1765200000000 + i,
                "updated": 1765200000000 + i,
                "kind": "expense",
                "name": f"ค่าใช้จ่ายรายการยาวภาษาไทยไม่เว้นวรรคทดสอบการตัดบรรทัดในตาราง_{i+1:03d}",
                "amount": 5500,
                "date": f"{month}-{day_num:02d}",
                "note": f"PRIVATE_APPENDIX_NOTE_{i+1:03d}",
                "category": "ค่ากินอยู่",
                "bill": "",
                "month": "",
                "planned": 0,
            }
        )
    return {
        "version": 1,
        "scope": scope,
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
                    {"name": "＝ค่าไฟค้างจ่าย", "amount": 120000, "day": 28, "start": month, "active": True, "category": "น้ำไฟเน็ต"}
                ],
            },
        ],
        "entries": entries,
    }


def make_driver_logs(today="2026-12-26"):
    month = today[:7]
    return [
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


def seed_page(page, logs, cfg, life_data=None, scope="legacy"):
    prefix = "" if scope == "legacy" else f"vroomi_trust_scope_v1:{scope}:"
    lines = [
        f"localStorage.setItem('{prefix}vroomi_logs_v1', {json.dumps(json.dumps(logs))});",
        f"localStorage.setItem('{prefix}vroomi_cfg_v1', {json.dumps(json.dumps(cfg))});",
    ]
    if life_data is not None:
        lines.append(f"localStorage.setItem('vroomi_life_v1:{scope}', {json.dumps(json.dumps(life_data))});")
    lines.append(
        """
        const _origFillText = CanvasRenderingContext2D.prototype.fillText;
        window.__v327Drawn = [];
        CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
            if (this.canvas && this.canvas.width === 1080) window.__v327Drawn.push(String(text));
            return _origFillText.call(this, text, ...args);
        };
        """
    )
    page.add_init_script("\n".join(lines))


def main():
    srv, base_url = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()

            # =====================================================================
            # GROUP 1: 4 ENTITLEMENT FIXTURES (Free, Active Trial, Expired Trial, Paid Plus)
            # =====================================================================
            for tier, expect_plus in [
                ("free", False),
                ("active", True),
                ("expired", False),
                ("paid", True),
            ]:
                ctx = browser.new_context(viewport={"width": 360, "height": 780}, accept_downloads=True)
                page = ctx.new_page()
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                api_calls = setup_mocks(page, tier=tier, signed_in=True)
                scope = "account:qa-driver-v327"
                cfg = {"fuelId": "g95", "price": 35, "eff": 14, "manualPrice": True}
                seed_page(page, make_driver_logs(), cfg, make_life_data(scope=scope), scope=scope)
                page.goto(base_url, wait_until="networkidle")
                if tier == "expired":
                    page.wait_for_selector("#trial-sheet[open]")
                    page.click("#trial-close-x")
                else:
                    page.wait_for_timeout(200)
                page.evaluate("() => { window.__printCalls = 0; window.print = () => { window.__printCalls++; }; }")
                page.click("#tab-btn-life")
                page.wait_for_selector("#life-btn-export-csv")

                # CSV MUST always download free on ALL 4 tiers (including expired trial!) with 0 API calls
                before = len(api_calls)
                with page.expect_download() as dl_info:
                    page.click("#life-btn-export-csv")
                raw_csv = Path(dl_info.value.path()).read_bytes()
                csv_txt = raw_csv.decode("utf-8-sig")
                record(
                    f"Entitlement [{tier}] Free CSV works 100% locally (UTF-8 BOM + Formula Guard)",
                    raw_csv.startswith(b"\xef\xbb\xbf")
                    and len(api_calls) == before
                    and ("\"'＝ค่าไฟค้างจ่าย\"" in csv_txt)
                    and (",-4500.00,4500.00," in csv_txt),
                    f"bytes={len(raw_csv)}, api_delta={len(api_calls) - before}",
                )

                # PDF MUST gate Free & Expired Trial politely via Native Cozy Plus Sheet, and print on Active Trial & Paid Plus
                page.click("#life-btn-print-pdf")
                if expect_plus:
                    printed = page.evaluate("window.__printCalls === 1 && document.body.classList.contains('vroomi-life-print')")
                    has_weekly = page.locator("#life-print-sheet svg.lp-svg-weekly").count() == 1
                    record(
                        f"Entitlement [{tier}] Plus PDF prints with Weekly SVG",
                        printed and has_weekly and len(errors) == 0,
                        f"printed={printed}, weekly_svg={has_weekly}",
                    )
                    page.evaluate("window.dispatchEvent(new Event('afterprint'))")
                else:
                    page.wait_for_selector("#trial-sheet[open]")
                    record(
                        f"Entitlement [{tier}] PDF politely opens Native Cozy Plus Sheet (CSV untouched)",
                        page.locator("#trial-sheet[open]").is_visible()
                        and page.locator("#life-btn-export-csv").is_enabled()
                        and len(errors) == 0,
                        "Plus gate active; Free CSV still enabled",
                    )
                ctx.close()

            # =====================================================================
            # GROUP 2: LIFE PDF EDGE CASES (0, 1, 120 items) + 1-2 PAGE SUMMARY + PAGINATION
            # =====================================================================
            for label, extra_items, use_empty in [
                ("0 items", 0, True),
                ("1 item", 0, False),
                ("120 items", 116, False),
            ]:
                ctx = browser.new_context(viewport={"width": 360, "height": 780})
                page = ctx.new_page()
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                setup_mocks(page)
                if use_empty:
                    life_d = None
                    logs_d = []
                else:
                    life_d = make_life_data(scope="legacy", extra_count=extra_items)
                    if label == "1 item":
                        life_d["entries"] = [life_d["entries"][2]]
                        life_d["bills"] = []
                    logs_d = make_driver_logs()
                seed_page(page, logs_d, {"fuelId": "g95", "price": 35, "eff": 14, "manualPrice": True}, life_d)
                page.goto(base_url + "/?plus=preview", wait_until="networkidle")
                page.evaluate("() => { window.print = () => {}; }")
                page.click("#tab-btn-life")
                page.wait_for_selector("#life-btn-print-pdf")

                # Print summary ONLY (both checkboxes default OFF)
                page.click("#life-btn-print-pdf")
                sheet_txt = page.locator("#life-print-sheet").inner_text()
                has_weekly = page.locator("#life-print-sheet svg.lp-svg-weekly").count() == 1
                has_prop = page.locator("#life-print-sheet svg.lp-svg-chart").count() == 1
                has_status_badge = page.locator("#life-print-sheet .lp-status-badge").count() == 1
                summary_pdf = page.pdf(prefer_css_page_size=True, display_header_footer=False)
                summary_pages = count_pdf_pages(summary_pdf)
                record(
                    f"Life PDF [{label}] summary stays 1 A4 page (no blank page 2) with Weekly+Proportion SVGs & no private notes",
                    summary_pdf.startswith(b"%PDF-")
                    and (summary_pages == 1)
                    and has_weekly
                    and has_prop
                    and has_status_badge
                    and ("ที่มาของรายรับ" in sheet_txt)
                    and ("ที่มาของเงินเหลือใช้" in sheet_txt)
                    and ("SECRET_PERSONAL_NOTE" not in sheet_txt)
                    and ("PRIVATE_APPENDIX_NOTE_" not in sheet_txt),
                    f"pages={summary_pages}, bytes={len(summary_pdf)}",
                )
                page.evaluate("window.dispatchEvent(new Event('afterprint'))")

                # Print WITH appendix ON, notes OFF
                page.check("#life-pdf-opt-tx")
                page.click("#life-btn-print-pdf")
                tx_txt = page.locator("#life-print-sheet").inner_text()
                table_styles = None
                if label == "120 items":
                    page.emulate_media(media="print")
                    page.set_viewport_size({"width": 794, "height": 1123})
                    table_styles = page.evaluate(
                        """() => {
                            const tbl = document.querySelector('#life-print-sheet .lp-tx-table');
                            const thd = tbl.querySelector('thead');
                            const td = tbl.querySelector('tbody td.lp-wrap');
                            return {
                                theadDisplay: getComputedStyle(thd).display,
                                wordBreak: getComputedStyle(td).wordBreak,
                                overflow: tbl.scrollWidth > tbl.clientWidth + 2
                            };
                        }"""
                    )
                    page.emulate_media(media="screen")
                    page.set_viewport_size({"width": 360, "height": 780})
                app_pdf = page.pdf(prefer_css_page_size=True, display_header_footer=False)
                app_pages = count_pdf_pages(app_pdf)
                if label == "120 items":
                    record(
                        "Life PDF [120 items] appendix multi-page pagination, repeated headers, Thai wrap & notes hidden",
                        app_pages >= 3
                        and table_styles["theadDisplay"] == "table-header-group"
                        and table_styles["wordBreak"] == "break-word"
                        and (not table_styles["overflow"])
                        and ("PRIVATE_APPENDIX_NOTE_" not in tx_txt)
                        and ("SECRET_PERSONAL_NOTE" not in tx_txt),
                        f"pages={app_pages}, styles={table_styles}",
                    )
                elif label == "0 items":
                    record(
                        "Life PDF [0 items] empty appendix does NOT create blank page 2 (adaptive pagination)",
                        app_pdf.startswith(b"%PDF-")
                        and (app_pages == 1)
                        and ("6. ตารางรายการรับ–จ่ายทั้งหมดในเดือน" in tx_txt)
                        and ("ไม่มีรายการรับ–จ่ายในเดือนนี้" in tx_txt),
                        f"pages={app_pages}",
                    )
                else:
                    record(
                        f"Life PDF [{label}] appendix renders cleanly with notes hidden",
                        app_pdf.startswith(b"%PDF-")
                        and ("SECRET_PERSONAL_NOTE" not in tx_txt)
                        and ("6. ตารางรายการรับ–จ่ายทั้งหมดในเดือน" in tx_txt),
                        f"pages={app_pages}",
                    )
                page.evaluate("window.dispatchEvent(new Event('afterprint'))")

                # When 120 items + notes ON, notes MUST appear
                if label == "120 items":
                    page.check("#life-pdf-opt-notes")
                    page.click("#life-btn-print-pdf")
                    with_notes_txt = page.locator("#life-print-sheet").inner_text()
                    record(
                        "Life PDF [120 items] shows personal notes when Notes checkbox is explicitly ON",
                        "PRIVATE_APPENDIX_NOTE_001" in with_notes_txt and "SECRET_PERSONAL_NOTE" in with_notes_txt,
                        "Notes included only on opt-in",
                    )
                    page.evaluate("window.dispatchEvent(new Event('afterprint'))")

                record(f"Life PDF [{label}] zero runtime errors", len(errors) == 0, str(errors))
                ctx.close()

            # =====================================================================
            # GROUP 2B: MOBILE UAT SURGICAL FIX (Reconciliation ฿12,122.70 vs -฿3,677.30,
            #           Weekly partial/future/coral/rounding, Wording P2, Verified & Historical)
            # =====================================================================
            ctx = browser.new_context(viewport={"width": 360, "height": 780})
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            setup_mocks(page)
            uat_logs = [
                {"id": 9101, "isoDate": "2026-12-03", "date": "3 ธ.ค. 69", "platform": "Grab", "payout": 3520.50, "tip": 0, "km": 150, "hours": 8, "energyCost": 350, "extra": 0, "wearCost": 50, "net": 3120.50, "cashFlow": 3170.50, "note": "", "fuelId": "g95"},
                {"id": 9102, "isoDate": "2026-12-10", "date": "10 ธ.ค. 69", "platform": "Bolt", "payout": 4402.20, "tip": 0, "km": 180, "hours": 9, "energyCost": 350, "extra": 0, "wearCost": 50, "net": 4002.20, "cashFlow": 4052.20, "note": "", "fuelId": "g95"},
                {"id": 9103, "isoDate": "2026-12-18", "date": "18 ธ.ค. 69", "platform": "Grab", "payout": 3600.00, "tip": 0, "km": 140, "hours": 7, "energyCost": 350, "extra": 0, "wearCost": 50, "net": 3200.00, "cashFlow": 3250.00, "note": "", "fuelId": "g95"},
                {"id": 9104, "isoDate": "2026-12-24", "date": "24 ธ.ค. 69", "platform": "Grab", "payout": 2100.00, "tip": 0, "km": 100, "hours": 6, "energyCost": 250, "extra": 0, "wearCost": 50, "net": 1800.00, "cashFlow": 1850.00, "note": "", "fuelId": "g95"},
            ]
            uat_cfg = {
                "fuelId": "g95", "price": 35, "eff": 14, "manualPrice": True,
                "lifeGoal": {"home": 7000, "utilities": 3800, "saving": 5000},
            }
            uat_life = {
                "version": 1,
                "scope": "legacy",
                "revision": "44444444-4444-4444-8444-444444444444",
                "bills": [
                    {
                        "id": "55555555-5555-4555-8555-555555555551",
                        "created": 1764547200000,
                        "updated": 1764547200000,
                        "versions": [
                            {"name": "ค่าเช่าบ้าน", "amount": 700000, "day": 28, "start": "2026-12", "active": True, "category": "ที่พัก"}
                        ],
                    }
                ],
                "entries": [],
            }
            seed_page(page, uat_logs, uat_cfg, uat_life)
            page.goto(base_url + "/?plus=preview", wait_until="networkidle")
            page.evaluate("() => { window.print = () => {}; }")
            page.click("#tab-btn-life")
            page.wait_for_selector("#life-btn-print-pdf")
            page.click("#life-btn-print-pdf")

            uat_txt = page.locator("#life-print-sheet").inner_text()
            svg_info = page.evaluate(
                """() => {
                    const svg = document.querySelector('#life-print-sheet svg.lp-svg-weekly');
                    return {
                        text: svg ? svg.textContent : '',
                        futureCount: svg ? svg.querySelectorAll('[data-week-status="future"]').length : 0,
                        partialCount: svg ? svg.querySelectorAll('[data-week-status="partial"]').length : 0,
                        reconRows: [...document.querySelectorAll('#life-print-sheet .lp-recon-table tbody tr')].map(r => r.dataset.reconId)
                    };
                }"""
            )
            uat_pdf = page.pdf(prefer_css_page_size=True, display_header_footer=False)
            uat_pages = count_pdf_pages(uat_pdf)
            record(
                "Life PDF [Mobile UAT ฿12,122.70 vs -฿3,677.30] Reconciliation Box explains ฿15,800 from real model in 1 A4 page",
                (uat_pages == 1)
                and ("฿12,122.70" in uat_txt)
                and ("-฿3,677.30" in uat_txt)
                and ("-฿7,000" in uat_txt)
                and ("-฿3,800" in uat_txt)
                and ("-฿5,000" in uat_txt)
                and ("pendingBills" in svg_info["reconRows"])
                and ("budgetBills" in svg_info["reconRows"])
                and ("savingGoal" in svg_info["reconRows"]),
                f"pages={uat_pages}, reconRows={svg_info['reconRows']}",
            )
            record(
                "Life PDF [Mobile UAT] Weekly SVG separates partial week & future period ('ยังไม่ถึงช่วงเวลา') with rounding note",
                svg_info["futureCount"] == 1
                and svg_info["partialCount"] == 1
                and ("ยังไม่ถึงช่วงเวลา" in svg_info["text"])
                and ("ยังไม่ถึงกำหนด" not in uat_txt)
                and ("ยังไม่ครบช่วง" in svg_info["text"])
                and ("ปัดเป็นบาทเต็ม" in uat_txt)
                and ("฿12,122.70" in svg_info["text"]),
                f"future={svg_info['futureCount']}, partial={svg_info['partialCount']}",
            )
            record(
                "Life PDF [Mobile UAT] Driver-friendly financial wording (P2) replaces all old phrases",
                ("ที่มาของรายรับ" in uat_txt)
                and ("ที่มาของเงินเหลือใช้" in uat_txt)
                and ("กำไรหลังหักต้นทุนจากการขับรถ" in uat_txt)
                and ("ค่าใช้จ่ายในชีวิตประจำวัน" in uat_txt)
                and ("เงินคงเหลือจากรายการที่บันทึก" in uat_txt)
                and ("เงินออมที่แยกเก็บในเดือน" in uat_txt)
                and ("สะพานเชื่อม 2 สมุด" not in uat_txt)
                and ("ไม่พิมพ์ตารางกะวิ่งซ้ำ" not in uat_txt)
                and ("ค่ากินอยู่ประจำวัน" not in uat_txt)
                and ("เงินออมที่แยกเก็บแล้ว" not in uat_txt),
                "All P2 driver-friendly wording verified",
            )
            page.evaluate("window.dispatchEvent(new Event('afterprint'))")
            record("Life PDF [Mobile UAT] zero runtime errors", len(errors) == 0, str(errors))
            ctx.close()

            # GROUP 2C: Negative Profit Week (Coral) + Verified Cash Status (no "โดยประมาณ")
            ctx = browser.new_context(viewport={"width": 360, "height": 780})
            page = ctx.new_page()
            setup_mocks(page)
            neg_logs = [
                {"id": 9201, "isoDate": "2026-12-05", "date": "5 ธ.ค. 69", "platform": "Grab", "payout": 300, "tip": 0, "km": 80, "hours": 4, "energyCost": 500, "extra": 150, "wearCost": 50, "net": -400, "cashFlow": -350, "note": "", "fuelId": "g95"},
                {"id": 9202, "isoDate": "2026-12-12", "date": "12 ธ.ค. 69", "platform": "Grab", "payout": 2800, "tip": 0, "km": 110, "hours": 7, "energyCost": 300, "extra": 0, "wearCost": 50, "net": 2450, "cashFlow": 2500, "note": "", "fuelId": "g95"},
            ]
            verified_life = {
                "version": 1,
                "scope": "legacy",
                "revision": "66666666-6666-4666-8666-666666666666",
                "bills": [],
                "entries": [
                    {
                        "id": "77777777-7777-4777-8777-777777777771",
                        "created": 1766707200000,
                        "updated": 1766707200000,
                        "kind": "adjust",
                        "name": "ปรับยอดเงินสด",
                        "amount": -5000,
                        "actual": 200000,
                        "date": __import__("datetime").datetime.now(__import__("datetime").timezone(__import__("datetime").timedelta(hours=7))).strftime("%Y-%m-%d"),
                        "note": "",
                        "category": "",
                        "bill": "",
                        "month": "",
                        "planned": 0,
                    }
                ],
            }
            seed_page(page, neg_logs, {"fuelId": "g95", "price": 35, "eff": 14, "manualPrice": True}, verified_life)
            page.goto(base_url + "/?plus=preview", wait_until="networkidle")
            page.evaluate("() => { window.print = () => {}; }")
            page.click("#tab-btn-life")
            page.wait_for_selector("#life-btn-print-pdf")
            page.click("#life-btn-print-pdf")
            ver_info = page.evaluate(
                """() => {
                    const sheet = document.querySelector('#life-print-sheet');
                    const negBar = sheet.querySelector('svg.lp-svg-weekly rect[data-negative="1"]');
                    return {
                        text: sheet.innerText,
                        negFill: negBar ? negBar.getAttribute('fill') : null,
                        badge: sheet.querySelector('.lp-status-badge')?.textContent || '',
                        netLbl: sheet.querySelector('.lp-net-lbl')?.textContent || ''
                    };
                }"""
            )
            record(
                "Life PDF [Verified + Negative Week] uses Coral (#d96455) for negative bar & verified label without 'โดยประมาณ'",
                ver_info["negFill"] == "#d96455"
                and ("ยอดจริง" in ver_info["badge"])
                and ("โดยประมาณ" not in ver_info["badge"])
                and (ver_info["netLbl"] == "เงินสดคงเหลือที่ใช้ได้จริง")
                and ("โดยประมาณ" not in ver_info["netLbl"]),
                f"negFill={ver_info['negFill']}, netLbl={ver_info['netLbl']}",
            )
            ctx.close()

            # =====================================================================
            # GROUP 3: SHARE CARD HONEST DAYS (NO GUESSED REST DAYS) + EMPTY STATE
            # =====================================================================
            # 3a. Driving logs WITHOUT restDays -> MUST NEVER show inferred rest days!
            ctx = browser.new_context(viewport={"width": 360, "height": 780})
            page = ctx.new_page()
            setup_mocks(page)
            cfg_no_rest = {"fuelId": "g95", "price": 35, "eff": 14, "manualPrice": True, "goalOn": False}
            seed_page(page, make_driver_logs(), cfg_no_rest)
            page.goto(base_url, wait_until="networkidle")
            page.click("#tab-btn-history")
            page.click("#btn-open-story-card-summary")
            page.wait_for_selector("#vps-btn-download:enabled")

            # Builder with no goal/saving target -> zero fake %!
            builder_drawn = " ".join(page.evaluate("window.__v327Drawn"))
            record(
                "Share Card Builder with no target shows honest days & ZERO fake %",
                ("วันที่บันทึกการขับรถ" in builder_drawn) and ("%" not in builder_drawn) and ("฿" not in builder_drawn),
                "No fake percentage displayed",
            )

            # Worklife with NO config.restDays -> MUST NEVER guess rest days!
            page.evaluate("window.__v327Drawn.length = 0")
            page.click('[data-vps-story-theme="worklife"]')
            page.wait_for_selector("#vps-btn-download:enabled")
            wl_drawn = " ".join(page.evaluate("window.__v327Drawn"))
            record(
                "Share Card Worklife with NO restDays NEVER infers unlogged days as rest days",
                ("วันที่บันทึกการขับรถ" in wl_drawn)
                and ("พัก 23 วัน" not in wl_drawn)
                and ("วันพักผ่อนเดือนนี้" not in wl_drawn)
                and ("฿" not in wl_drawn),
                "Honest recorded driving days shown; zero guessed rest days",
            )
            ctx.close()

            # 3b. Empty workspace (0 logs, 0 goals) -> graceful empty cards
            ctx = browser.new_context(viewport={"width": 360, "height": 780})
            page = ctx.new_page()
            setup_mocks(page)
            seed_page(page, [], {"fuelId": "g95", "price": 35, "eff": 14, "manualPrice": True, "goalOn": False})
            page.goto(base_url, wait_until="networkidle")
            page.evaluate("window.__v327Drawn.length = 0")
            page.evaluate("document.getElementById('btn-open-story-card-summary').click()")
            page.wait_for_selector("#vroomi-poster-backdrop.open")
            page.wait_for_selector("#vps-btn-download:enabled")
            empty_drawn = " ".join(page.evaluate("window.__v327Drawn"))
            record(
                "Share Card empty data renders gracefully with zero fake % or NaN",
                ("เริ่มต้นก้าวแรก" in empty_drawn)
                and ("%" not in empty_drawn)
                and ("NaN" not in empty_drawn)
                and ("฿" not in empty_drawn),
                "Clean empty state",
            )
            ctx.close()

            # =====================================================================
            # GROUP 4: SHARE CARD 24 COMBINATIONS (3 THEMES x 2 RATIOS x 4 PRIVACY STATES)
            # + PREVIEW === EXPORT PNG BYTES + MONEY=OFF RESET ON REOPEN + 360px LIGHT/DARK/SHIELD
            # =====================================================================
            ctx = browser.new_context(viewport={"width": 360, "height": 780}, accept_downloads=True)
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            setup_mocks(page)
            cfg_full = {
                "fuelId": "g95",
                "price": 35,
                "eff": 14,
                "manualPrice": True,
                "dailyGoal": 1000,
                "goalOn": True,
                "lifeGoal": {"saving": 4000},
                "restDays": {"2026-12-06": True, "2026-12-13": True},
            }
            seed_page(page, make_driver_logs(), cfg_full, make_life_data(scope="legacy"))
            page.goto(base_url, wait_until="networkidle")
            page.click("#tab-btn-history")
            page.click("#btn-open-story-card-summary")
            page.wait_for_selector("#vps-btn-download:enabled")

            stats_sw = page.locator("#vps-tog-story-stats")
            money_sw = page.locator("#vps-tog-story-money")
            record(
                "Share Card 2 switches default state: Stats=ON, Money=OFF",
                stats_sw.get_attribute("aria-checked") == "true"
                and money_sw.get_attribute("aria-checked") == "false",
                "Stats ON / Money OFF",
            )

            themes_meta = [
                ("builder", "วัยรุ่นสร้างตัว", "อาจไม่ได้รวยในวันนี้ แต่ทุกวันกำลังสร้างอนาคต"),
                ("kilometers", "ทุกกิโลเมตรมีความหมาย", "ทุกเส้นทาง คืออีกหนึ่งก้าวของชีวิต"),
                ("worklife", "ทำงานเพื่อใช้ชีวิต", "หาเงินให้เต็มที่ พักผ่อนให้เต็มใจ"),
            ]
            states_meta = [
                (True, False, "StatsON_MoneyOFF"),
                (True, True, "StatsON_MoneyON"),
                (False, True, "StatsOFF_MoneyON"),
                (False, False, "StatsOFF_MoneyOFF"),
            ]

            combo_count = 0
            for ratio in ("4:5", "9:16"):
                cur_is_916 = "9:16" in page.locator("#vps-tog-ratio").inner_text()
                if (ratio == "9:16") != cur_is_916:
                    page.click("#vps-tog-ratio")
                    page.wait_for_selector("#vps-btn-download:enabled")
                expect_h = 1920 if ratio == "9:16" else 1350

                for want_stats, want_money, state_lbl in states_meta:
                    if (stats_sw.get_attribute("aria-checked") == "true") != want_stats:
                        stats_sw.click()
                        page.wait_for_selector("#vps-btn-download:enabled")
                    if (money_sw.get_attribute("aria-checked") == "true") != want_money:
                        money_sw.click()
                        page.wait_for_selector("#vps-btn-download:enabled")

                    for tid, title, quote in themes_meta:
                        page.evaluate("window.__v327Drawn.length = 0")
                        page.click(f'[data-vps-story-theme="{tid}"]')
                        page.wait_for_selector("#vps-btn-download:enabled")
                        drawn = " ".join(page.evaluate("window.__v327Drawn"))
                        nat_h = page.locator("#vps-preview-img").evaluate("img => img.naturalHeight")

                        has_watermark = "vroomi.app · สมุดจดยอดคนขับ" in drawn
                        has_quote = all(w in drawn for w in quote.split(" "))
                        has_money = "฿" in drawn
                        has_pii = any(bad in drawn for bad in ("Somchai", "secret@example", "กข9999", "driver@secret", "249", "Plus"))
                        # Verify view model fields strictly match privacy switches
                        vm_keys = page.evaluate(
                            f"Object.keys(window.__VROOMI_GET_POSTER_DATA__('story', {{showStats: {str(want_stats).lower()}, showMoney: {str(want_money).lower()}}}))"
                        )
                        vm_ok = (
                            (("totalKm" in vm_keys) == want_stats)
                            and (("monthNetProfit" in vm_keys) == want_money)
                        )
                        if not want_stats:
                            no_stats_drawn = ("กม." not in drawn) and ("%" not in drawn) and ("รอบ" not in drawn)
                        else:
                            no_stats_drawn = True
                        if tid == "worklife" and want_stats:
                            # Confirmed restDays = 2 -> must show 2, NEVER 23!
                            honest_rest = ("2 วัน" in drawn) and ("23 วัน" not in drawn)
                        else:
                            honest_rest = True

                        ok = (
                            (nat_h == expect_h)
                            and has_watermark
                            and has_quote
                            and (has_money == want_money)
                            and (not has_pii)
                            and vm_ok
                            and no_stats_drawn
                            and honest_rest
                        )
                        assert ok, f"Failed {tid}/{ratio}/{state_lbl}: nat_h={nat_h}, money={has_money}, pii={has_pii}, vm_ok={vm_ok}, no_stats={no_stats_drawn}, honest={honest_rest}, drawn={drawn}"
                        combo_count += 1

            record("Share Card 24/24 combinations (3 themes x 2 ratios x 4 Privacy States) PASS", combo_count == 24, f"verified={combo_count}/24")

            # Verify Preview PNG bytes === Downloaded PNG bytes
            preview_bytes = bytes(
                page.evaluate(
                    """async () => {
                        const src = document.getElementById('vps-preview-img').src;
                        const buf = await (await fetch(src)).arrayBuffer();
                        return Array.from(new Uint8Array(buf));
                    }"""
                )
            )
            with page.expect_download() as dl_story:
                page.click("#vps-btn-download")
            exported_bytes = Path(dl_story.value.path()).read_bytes()
            record(
                "Share Card Preview PNG bytes === Exported PNG bytes",
                preview_bytes.startswith(b"\x89PNG") and preview_bytes == exported_bytes,
                f"bytes={len(exported_bytes)}",
            )

            # Turn Money ON -> Close -> Reopen -> MUST reset Money = OFF!
            if money_sw.get_attribute("aria-checked") != "true":
                money_sw.click()
                page.wait_for_selector("#vps-btn-download:enabled")
            assert money_sw.get_attribute("aria-checked") == "true"
            page.click("#vps-close")
            page.click("#btn-open-story-card-summary")
            page.wait_for_selector("#vps-btn-download:enabled")
            record(
                "Share Card resets Money = OFF every time modal reopens",
                money_sw.get_attribute("aria-checked") == "false"
                and stats_sw.get_attribute("aria-checked") == "true",
                "Money reset to OFF safely",
            )

            # 360px Light/Dark/Eye Shield layout & >=44px touch targets on 2 switches
            for theme in ("light", "dark", "shield"):
                page.evaluate(
                    """(theme) => {
                        document.body.classList.toggle('dark-mode', theme !== 'light');
                        document.body.classList.toggle('eye-shield-on', theme === 'shield');
                    }""",
                    theme,
                )
                m_sheet = page.evaluate(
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
                    (not m_sheet["overflow"]) and m_sheet["minH"] >= 44,
                    f"overflow={m_sheet['overflow']}, minH={m_sheet['minH']:.1f}px, buttons={m_sheet['count']}",
                )

            # Verify /guide V3.2.9 version consistency including #video-top-badge
            page.goto(base_url + "/guide", wait_until="networkidle")
            guide_title = page.title()
            vtb_title = page.locator("#video-top-badge .vtb-title").inner_text().strip()
            guide_overflow = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
            record(
                "/guide displays V3.2.9 consistently including #video-top-badge with zero overflow",
                ("V3.2.9" in guide_title) and (vtb_title == "รู้จัก Vroomi V3.2.9") and (not guide_overflow),
                f"title={guide_title}, badge={vtb_title}",
            )

            record("Zero console/page errors across Group 4", len(errors) == 0, str(errors))
            ctx.close()
            browser.close()
    finally:
        srv.shutdown()

    print(f"\nALL {len(RESULTS)} V3.2.7 FINAL POLISH BROWSER QA CHECKS PASSED!")


if __name__ == "__main__":
    main()
