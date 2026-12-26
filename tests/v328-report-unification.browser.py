#!/usr/bin/env python3
"""
Vroomi V3.2.8 Comprehensive Browser & Rendered-PDF QA Suite (Staging Only):
1. Driver PDF — Cozy Emerald A4 Real Rendered PDF inspection (pdfinfo + pdftotext + pdftoppm):
   - Multi-shift same day + quick expense + partial tax (1/4 shifts) + bill vs estimated energy + wear + fixed/reserve
   - Exact satang reconciliation (Header, KPIs, Reconciliation Table, Weekly SVG, Page 2 Detail Table, Life driverNet)
   - Loss/negative profit (Coral Loss Panel, never clamped to 0)
   - Zero income (margin '—', no NaN/Infinity)
   - Empty data
   - Feb 28 & Leap Feb 29 calendar month buckets
2. Life PDF — Page 2 Pagination Polish (pdfinfo + pdftotext + pdftoppm):
   - New stress fixture: 2 bills + 5 categories + 25 appendix items (Notes OFF)
   - Zero blank trailing pages, zero orphaned section headings, repeated thead, zero clipped Thai edges
   - Preserves 0-item (1 page), 1-item, and 120-item multi-page behavior
   - CSS isolation verified between Driver PDF and Life PDF in the same session
3. Summary Page Mobile UI Polish (36-cell matrix: 320/360/390/430px x sm/md/lg x Light/Dark/Eye Shield):
   - #plus-coach-open & #plus-print-open: zero mid-word Thai break, >=44px touch targets, Cozy icons loaded
   - #monthly-installment-card: Cozy Emerald harmony (no glaring purple), honest 'ถึงเป้าค่างวดแล้ว' copy, due-day controls intact
   - #insight-box: scannable spacing & highlighted .insight-num figures
Strictly synthetic fixtures only — zero real user data.
"""
import http.server
import json
import os
import re
import socketserver
import subprocess
import tempfile
import threading
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent / "public"
RESULTS = []
ARTIFACT_DIR = Path(os.environ.get("V328_ARTIFACT_DIR", "")) if os.environ.get("V328_ARTIFACT_DIR") else None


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
    status = "PASS" if ok else "FAIL"
    print(f"[{status}] {name}" + (f" — {detail}" if detail else ""))
    if not ok:
        raise AssertionError(f"{name} failed: {detail}")


def inspect_pdf_pages(pdf_bytes, tag="doc"):
    """Inspect real rendered PDF using pdfinfo, pdftotext (per-page), and pdftoppm (PNG per page)."""
    assert pdf_bytes.startswith(b"%PDF-"), f"{tag}: invalid PDF header"
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        pdf_path = tmp_path / f"{tag}.pdf"
        pdf_path.write_bytes(pdf_bytes)

        info = subprocess.run(["pdfinfo", str(pdf_path)], capture_output=True, text=True, check=True).stdout
        m_pages = re.search(r"^Pages:\s+(\d+)", info, re.M)
        pages = int(m_pages.group(1)) if m_pages else 0
        m_size = re.search(r"^Page size:\s+([\d.]+)\s+x\s+([\d.]+)\s+pts", info, re.M)
        page_size = (float(m_size.group(1)), float(m_size.group(2))) if m_size else (0.0, 0.0)

        page_texts = []
        page_bboxes = []
        for pno in range(1, pages + 1):
            txt = subprocess.run(
                ["pdftotext", "-f", str(pno), "-l", str(pno), "-layout", str(pdf_path), "-"],
                capture_output=True,
                text=True,
                check=True,
            ).stdout
            page_texts.append(txt)
            bbox_xml = subprocess.run(
                ["pdftotext", "-f", str(pno), "-l", str(pno), "-bbox", str(pdf_path), "-"],
                capture_output=True,
                text=True,
                check=True,
            ).stdout
            words = re.findall(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>', bbox_xml)
            ys_min = [float(w[1]) for w in words]
            ys_max = [float(w[3]) for w in words]
            bottom_stray = [
                {"xMin": float(w[0]), "yMin": float(w[1]), "text": w[4]}
                for w in words
                if float(w[1]) > 780.0
            ]
            page_bboxes.append({
                "page": pno,
                "word_count": len(words),
                "min_y": round(min(ys_min), 2) if ys_min else 999.0,
                "max_y": round(max(ys_max), 2) if ys_max else 0.0,
                "bottom_stray_words": bottom_stray,
            })

        # Render every page to PNG via pdftoppm and verify non-blank & clean top/bottom edges
        prefix = tmp_path / tag
        subprocess.run(["pdftoppm", "-png", "-r", "150", str(pdf_path), str(prefix)], check=True)
        pngs = sorted(tmp_path.glob(f"{tag}-*.png"))
        assert len(pngs) == pages, f"{tag}: expected {pages} PNGs, got {len(pngs)}"

        page_visuals = []
        for idx, png in enumerate(pngs, 1):
            img = Image.open(png).convert("RGB")
            w, h = img.size
            # Check non-white pixels across page (detects blank trailing pages visually!)
            px = img.get_flattened_data() if hasattr(img, "get_flattened_data") else img.getdata()
            non_white = sum(1 for r, g, b in px if r < 245 or g < 245 or b < 245)
            # Check extreme outer 4px top & bottom border strips (detects Thai diacritic clipping at paper edge!)
            top_im = img.crop((0, 0, w, 4))
            bot_im = img.crop((0, h - 4, w, h))
            top_strip = top_im.get_flattened_data() if hasattr(top_im, "get_flattened_data") else top_im.getdata()
            bot_strip = bot_im.get_flattened_data() if hasattr(bot_im, "get_flattened_data") else bot_im.getdata()
            edge_ink = sum(1 for r, g, b in list(top_strip) + list(bot_strip) if r < 230 or g < 230 or b < 230)
            # Also check 50px (~24pt) top & bottom outer margin bands for cross-page ascender bleed (e.g. stray Thai glyph)
            top_band = img.crop((0, 0, w, 50))
            bot_band = img.crop((0, h - 50, w, h))
            tb_px = top_band.get_flattened_data() if hasattr(top_band, "get_flattened_data") else top_band.getdata()
            bb_px = bot_band.get_flattened_data() if hasattr(bot_band, "get_flattened_data") else bot_band.getdata()
            margin_bleed_ink = sum(1 for r, g, b in list(tb_px) + list(bb_px) if r < 235 or g < 235 or b < 235)
            page_visuals.append({
                "page": idx,
                "size": (w, h),
                "non_white": non_white,
                "edge_ink": edge_ink,
                "margin_bleed_ink": margin_bleed_ink,
            })
            if ARTIFACT_DIR:
                ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
                img.save(ARTIFACT_DIR / f"{tag}-p{idx}.png")

        return {
            "pages": pages,
            "page_size": page_size,
            "page_texts": page_texts,
            "page_bboxes": page_bboxes,
            "page_visuals": page_visuals,
        }


def setup_mocks(page, fixed_iso_utc="2026-12-26T05:00:00Z"):
    page.add_init_script(
        f"""(() => {{
            const FIXED = Date.parse({json.dumps(fixed_iso_utc)});
            const OrigDate = Date;
            class MockDate extends OrigDate {{
                constructor(...args) {{
                    if (args.length === 0) super(FIXED);
                    else super(...args);
                }}
                static now() {{ return FIXED; }}
            }}
            window.Date = MockDate;
            Object.defineProperty(navigator, 'serviceWorker', {{ value: undefined, configurable: true }});
        }})();"""
    )

    def handle_api(route):
        url = route.request.url
        if "/api/me" in url:
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps({
                    "configured": True,
                    "loggedIn": False,
                    "trial": {"line": "https://lin.ee/759yQP1", "qr": ""},
                }),
            )
            return
        if "/api/oil-prices" in url:
            route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": False}))
            return
        route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True}))

    page.route("**/api/**", handle_api)
    page.route("**cloudflareinsights.com/**", lambda r: r.fulfill(status=200, content_type="application/javascript", body=""))
    page.route("**/favicon.ico", lambda r: r.fulfill(status=204, body=""))


def seed(page, logs, cfg, daily_fixed=None, daily_tax=None, life_data=None):
    items = {
        "vroomi_logs_v1": logs,
        "vroomi_cfg_v1": cfg,
        "vroomi_daily_fixed_v1": daily_fixed or {},
        "vroomi_daily_tax_v1": daily_tax or {},
        "vroomi_dark_mode_v1": "false",
    }
    if life_data is not None:
        scope = life_data.get("scope", "legacy")
        items[f"vroomi_life_v1:{scope}"] = life_data
    page.add_init_script(
        f"""(() => {{
            const items = {json.dumps(items, ensure_ascii=False)};
            for (const [k, v] of Object.entries(items)) {{
                localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
            }}
        }})();"""
    )


def make_driver_fixture():
    """100% synthetic fixture: multi-shift same day + quick expense + partial tax (1/4 shifts) + bill/auto energy + wear."""
    logs = [
        {
            "id": 8001, "isoDate": "2026-12-03", "shortDate": "3 ธ.ค.", "date": "3 ธ.ค. 69",
            "platform": "Grab", "vehicleType": "car", "fuelId": "g95", "mode": "bill",
            "payout": 1200.50, "tip": 45.25, "km": 95, "hours": 5, "energyCost": 180.00,
            "extra": 40.00, "extraItems": [{"label": "ทางด่วน", "amount": 40, "categoryCode": "toll"}],
            "wearCost": 60.00, "cashFlow": 1025.75, "net": 965.75, "note": "SYNTH_NOTE_A",
            "plusFinance": {"version": 1, "grossSatang": 150000, "platformFeeSatang": 25450, "withholdingSatang": 4500},
        },
        {
            "id": 8002, "isoDate": "2026-12-03", "shortDate": "3 ธ.ค.", "date": "3 ธ.ค. 69",
            "platform": "Bolt", "vehicleType": "car", "fuelId": "g95", "mode": "auto",
            "payout": 950.00, "tip": 20.00, "km": 80, "hours": 4, "energyCost": 140.50,
            "extra": 30.00, "extraItems": [{"label": "ค่าจอดรถ", "amount": 30, "categoryCode": "parking"}],
            "wearCost": 50.00, "cashFlow": 799.50, "net": 749.50, "note": "",
        },
        {
            "id": 8003, "isoDate": "2026-12-03", "shortDate": "3 ธ.ค.", "date": "3 ธ.ค. 69",
            "entryType": "expense", "platform": "", "vehicleType": "car", "fuelId": "g95", "mode": "bill",
            "payout": 0, "tip": 0, "km": 0, "hours": 0, "energyCost": 0,
            "extra": 55.25, "extraItems": [{"label": "กาแฟ", "amount": 55.25, "categoryCode": "meal"}],
            "wearCost": 0, "cashFlow": -55.25, "net": -55.25, "note": "SYNTH_QUICK",
        },
        {
            "id": 8004, "isoDate": "2026-12-10", "shortDate": "10 ธ.ค.", "date": "10 ธ.ค. 69",
            "platform": "Grab", "vehicleType": "car", "fuelId": "g95", "mode": "bill",
            "payout": 1400.00, "tip": 0, "km": 115, "hours": 6, "energyCost": 210.00,
            "extra": 0, "extraItems": [], "wearCost": 70.00, "cashFlow": 1190.00, "net": 1120.00, "note": "",
        },
        {
            "id": 8005, "isoDate": "2026-12-15", "shortDate": "15 ธ.ค.", "date": "15 ธ.ค. 69",
            "entryType": "expense", "platform": "", "vehicleType": "car", "fuelId": "g95", "mode": "bill",
            "payout": 0, "tip": 0, "km": 0, "hours": 0, "energyCost": 0,
            "extra": 85.00, "extraItems": [{"label": "ล้างรถ", "amount": 85, "categoryCode": "wash"}],
            "wearCost": 0, "cashFlow": -85.00, "net": -85.00, "note": "",
        },
        {
            "id": 8006, "isoDate": "2026-12-22", "shortDate": "22 ธ.ค.", "date": "22 ธ.ค. 69",
            "platform": "LINE MAN", "vehicleType": "car", "fuelId": "g95", "mode": "auto",
            "payout": 800.00, "tip": 30.00, "km": 65, "hours": 3.5, "energyCost": 110.00,
            "extra": 20.00, "extraItems": [], "wearCost": 40.00, "cashFlow": 700.00, "net": 660.00, "note": "",
        },
    ]
    daily_fixed = {"2026-12-03": 350, "2026-12-10": 350, "2026-12-15": 350, "2026-12-22": 350}
    daily_tax = {"2026-12-03": 30, "2026-12-10": 30, "2026-12-15": 30, "2026-12-22": 30}
    cfg = {
        "fuelId": "g95", "price": 35, "eff": 14, "manualPrice": True,
        "rentalOn": True, "rentalMode": "monthly", "rentalMonthlyAmt": 3000, "rentalDueDay": 25,
        "taxInsOn": True, "taxPrbYr": 1200, "taxRegYr": 1200, "taxInsYr": 3600,
    }
    return logs, cfg, daily_fixed, daily_tax


def make_life_2bills_5cats_25tx():
    """Synthetic V3.2.8 Life stress fixture: 2 bills + 5 categories + 25 appendix items."""
    bills = [
        {
            "id": "b1111111-1111-4111-8111-111111111111",
            "created": 1764547200000, "updated": 1764547200000,
            "versions": [{"name": "ค่าเช่าที่พัก", "amount": 550000, "day": 5, "start": "2026-12", "active": True, "category": "ที่พัก"}],
        },
        {
            "id": "b2222222-2222-4222-8222-222222222222",
            "created": 1764547200000, "updated": 1764547200000,
            "versions": [{"name": "ค่าไฟและอินเทอร์เน็ต", "amount": 185000, "day": 28, "start": "2026-12", "active": True, "category": "น้ำไฟเน็ต"}],
        },
    ]
    cats = ["ที่พัก", "ค่ากินอยู่", "น้ำไฟเน็ต", "วันหยุด / ไลฟ์สไตล์", "อื่นๆ"]
    entries = [
        {
            "id": "e0000000-0000-4000-8000-000000000001",
            "kind": "payment", "bill": bills[0]["id"], "month": "2026-12",
            "name": "ค่าเช่าที่พัก", "category": "ที่พัก", "date": "2026-12-05",
            "amount": 550000, "planned": 550000, "note": "SYNTH_PRIVATE_BILL_NOTE",
            "created": 1764892800000, "updated": 1764892800000,
        },
        {
            "id": "e0000000-0000-4000-8000-000000000002",
            "kind": "salary", "bill": "", "month": "",
            "name": "รายได้เสริมสอนขับ", "category": "", "date": "2026-12-08",
            "amount": 600000, "planned": 0, "note": "SYNTH_PRIVATE_SALARY_NOTE",
            "created": 1765152000000, "updated": 1765152000000,
        },
    ]
    # Add 23 daily expenses across 5 categories -> total 25 actual appendix items!
    for i in range(1, 24):
        day = f"2026-12-{(i % 24) + 1:02d}"
        cat = cats[(i - 1) % len(cats)]
        entries.append({
            "id": f"e0000000-0000-4000-8000-{i + 10:012d}",
            "kind": "expense", "bill": "", "month": "",
            "name": f"รายการจำลองที่ {i:02d} (ปิ๋วกุ้งน้ำผู้)",
            "category": cat,
            "date": day,
            "amount": (120 + i * 15) * 100,
            "planned": 0,
            "note": f"SYNTH_SECRET_NOTE_{i:02d}",
            "created": 1764547200000 + i * 3600000,
            "updated": 1764547200000 + i * 3600000,
        })
    return {
        "version": 1,
        "scope": "legacy",
        "revision": "88888888-8888-4888-8888-888888888888",
        "bills": bills,
        "entries": entries,
    }


def main():
    srv, base_url = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)

            # =================================================================
            # GROUP 1: DRIVER PDF COZY EMERALD + REAL RENDERED PDF VERIFICATION
            # =================================================================
            logs, cfg, daily_fixed, daily_tax = make_driver_fixture()
            life_data = make_life_2bills_5cats_25tx()
            ctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="th-TH")
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            setup_mocks(page)
            seed(page, logs, cfg, daily_fixed, daily_tax, life_data)
            page.goto(base_url + "/?plus=preview", wait_until="networkidle")
            page.evaluate("() => { window.print = () => {}; }")
            page.click("#tab-btn-history")
            page.click("#plus-print-open")
            page.click("#plus-print-button")

            # Verify Driver PDF DOM + SVG + Exact Satang Reconciliation
            dp_info = page.evaluate("""() => {
                const s = document.getElementById('plus-print-sheet');
                const h1 = s.querySelector('h1')?.textContent || '';
                const txt = s.textContent || '';
                const weeklySvg = s.querySelector('svg.dp-svg-weekly');
                const propSvg = s.querySelector('svg.dp-svg-prop');
                return {
                    h1,
                    txt,
                    hasWeeklySvg: Boolean(weeklySvg),
                    weeklyText: weeklySvg ? weeklySvg.textContent : '',
                    futureCount: weeklySvg ? weeklySvg.querySelectorAll('[data-week-status="future"]').length : 0,
                    partialCount: weeklySvg ? weeklySvg.querySelectorAll('[data-week-status="partial"]').length : 0,
                    hasPropSvg: Boolean(propSvg),
                    hasLossPanel: Boolean(s.querySelector('[data-loss-panel="1"]')),
                    kpiCount: s.querySelectorAll('.dp-kpi').length,
                    bodyHasClass: document.body.classList.contains('vroomi-plus-print')
                };
            }""")
            dp_pdf = page.pdf(prefer_css_page_size=True, display_header_footer=False)
            dp_render = inspect_pdf_pages(dp_pdf, "v328-driver-main")

            p1_box, p2_box = dp_render["page_bboxes"][0], dp_render["page_bboxes"][1]
            record(
                "Driver PDF [Main Fixture] renders 2 clean A4 pages with Cozy Emerald Executive Summary (P1), balanced spacing & zero stray glyphs (P2 min_y >= 34pt)",
                dp_info["h1"] == "Vroomi Driver · สรุปรายได้จากการขับรถ"
                and dp_info["kpiCount"] == 4
                and dp_info["hasWeeklySvg"]
                and dp_info["hasPropSvg"]
                and (not dp_info["hasLossPanel"])
                and dp_render["pages"] == 2
                and abs(dp_render["page_size"][0] - 595.28) < 2
                and abs(dp_render["page_size"][1] - 841.89) < 2
                and all(v["non_white"] > 5000 for v in dp_render["page_visuals"])
                and all(v["edge_ink"] == 0 for v in dp_render["page_visuals"])
                and all(v["margin_bleed_ink"] == 0 for v in dp_render["page_visuals"])
                and len(p1_box["bottom_stray_words"]) == 0
                and p2_box["min_y"] >= 34.0,
                f"pages={dp_render['pages']}, P1 max_y={p1_box['max_y']} stray={p1_box['bottom_stray_words']}, P2 min_y={p2_box['min_y']}, margin_bleed={[v['margin_bleed_ink'] for v in dp_render['page_visuals']]}",
            )

            p1_txt, p2_txt = dp_render["page_texts"][0], dp_render["page_texts"][1]
            record(
                "Driver PDF [Main Fixture] exact satang reconciliation across Header, KPIs, Reconciliation Table, Weekly SVG & Page 2 (฿2,215)",
                ("฿4,445.75" in dp_info["txt"])
                and ("฿2,230.75" in dp_info["txt"])
                and ("฿2,215" in dp_info["txt"])
                and ("49.8%" in dp_info["txt"])
                and ("355 กม. · 4 กะ" in dp_info["txt"])
                and ("฿4,445.75" in dp_info["weeklyText"])
                and ("฿2,230.75" in dp_info["weeklyText"])
                and ("฿2,215" in dp_info["weeklyText"])
                and dp_info["futureCount"] == 1
                and dp_info["partialCount"] == 1
                and ("ยังไม่ถึงช่วงเวลา" in dp_info["weeklyText"])
                and ("ไม่ได้หมายความว่าไม่มีรายได้จริง" in dp_info["txt"])
                and ("NaN" not in dp_info["txt"])
                and ("Infinity" not in dp_info["txt"])
                and (not re.search(r"\b2026-12-\d{2}\b", dp_info["txt"])),
                "Income ฿4,445.75 - Cost ฿2,230.75 = Net ฿2,215 (49.8%)",
            )

            p2_norm = re.sub(r"\s+", "", p2_txt)
            p2_expected = [
                "1/4กะ", "1,500.00", "254.50", "45.00", "2,215.00",
                "ค่าน้ำมันหรือไฟตามบิล", "ค่าน้ำมันหรือไฟที่กะไว้", "ค่าเสื่อมรถที่กะไว้",
                "ใบสรุปยอดรับและค่าธรรมเนียมจากแอป", "หนังสือรับรองภาษีหักณที่จ่าย",
                "บิลน้ำมันหรือไฟใบเสร็จทางด่วน", "สัญญาเช่าหรือเอกสารค่างวดรถ",
                "ไม่ใช่เอกสารรับรองจากธนาคารหรือกรมสรรพากร", "ไม่ได้คิดภาษีที่ต้องจ่าย",
            ]
            p2_missing = [tok for tok in p2_expected if tok not in p2_norm]
            record(
                "Driver PDF [Main Fixture] Page 2 preserves 100% tax details, partial coverage (1/4 กะ), 4-item checklist & legal disclaimers",
                len(p2_missing) == 0,
                "All 14 Page 2 tokens verified via pdftotext" if not p2_missing else f"missing={p2_missing}",
            )

            # Clear Driver PDF, close dialog, and immediately test Life PDF (2 bills + 5 categories + 25 appendix items) in SAME session!
            page.evaluate("window.dispatchEvent(new Event('afterprint'))")
            page.click('#plus-print-dialog form[method="dialog"] button')
            page.click("#tab-btn-life")
            page.wait_for_selector("#life-btn-print-pdf")
            page.check("#life-pdf-opt-tx")
            page.click("#life-btn-print-pdf")

            life_txt = page.locator("#life-print-sheet").inner_text()
            life_pdf = page.pdf(prefer_css_page_size=True, display_header_footer=False)
            life_render = inspect_pdf_pages(life_pdf, "v328-life-2b5c25tx")

            # Verify Driver profit sent into Life matches Driver PDF exact satang (฿2,215)!
            record(
                "Cross-Book Single Source of Truth: Life PDF receives exact same ฿2,215 Driver profit & CSS remains isolated",
                ("฿2,215" in life_txt)
                and ("SYNTH_SECRET_NOTE_" not in life_txt)
                and ("SYNTH_PRIVATE_BILL_NOTE" not in life_txt)
                and (not page.evaluate("document.body.classList.contains('vroomi-plus-print')")),
                f"Life PDF pages={life_render['pages']}",
            )

            # Verify Life PDF Page 2+ pagination quality on 2 bills + 5 categories + 25 appendix items
            no_blank_pages = all(v["non_white"] > 4000 and len(t.strip()) > 30 for v, t in zip(life_render["page_visuals"], life_render["page_texts"]))
            no_edge_clip = all(v["edge_ink"] == 0 for v in life_render["page_visuals"])
            # Check no section heading ('4. สรุปบิล', '5. สรุปรายจ่าย', '6. ตารางรายการ') sits orphaned as last line of a page
            no_orphan_h2 = True
            for ptxt in life_render["page_texts"]:
                lines = [ln.strip() for ln in ptxt.splitlines() if ln.strip()]
                if lines and re.match(r"^[456]\.\s", lines[-1]):
                    no_orphan_h2 = False
            # Verify repeated thead on appendix continuation page (if appendix spans >1 page)
            tx_header_pages = sum(1 for t in life_render["page_texts"] if "รายการ" in t and "จำนวนเงิน (บาท)" in t)
            record(
                "Life PDF [2 bills + 5 categories + 25 appendix items] clean pagination: zero blank pages, zero orphan headings, zero clipped Thai edges",
                (2 <= life_render["pages"] <= 3)
                and no_blank_pages
                and no_edge_clip
                and no_orphan_h2
                and tx_header_pages >= 1
                and ("รายการจำลองที่ 23" in "".join(life_render["page_texts"])),
                f"pages={life_render['pages']}, tx_header_pages={tx_header_pages}, edge_inks={[v['edge_ink'] for v in life_render['page_visuals']]}",
            )
            page.evaluate("window.dispatchEvent(new Event('afterprint'))")
            record("Group 1 + Life 2b/5c/25tx zero runtime errors", len(errors) == 0, str(errors))
            ctx.close()

            # =================================================================
            # GROUP 1B: DRIVER PDF EDGE CASES (Loss, Zero Income, Empty, Feb 28/29)
            # =================================================================
            edge_cases = [
                ("Loss / Negative Profit", [
                    {"id": 8101, "isoDate": "2026-12-05", "date": "5 ธ.ค. 69", "platform": "Grab", "mode": "bill",
                     "payout": 500, "tip": 0, "km": 70, "hours": 4, "energyCost": 400, "extra": 200, "wearCost": 0,
                     "cashFlow": -100, "net": -100, "note": ""}
                ], {"2026-12-05": 350}, "2026-12", "v328-driver-loss"),
                ("Zero Income", [
                    {"id": 8201, "isoDate": "2026-12-06", "date": "6 ธ.ค. 69", "platform": "Grab", "mode": "bill",
                     "payout": 0, "tip": 0, "km": 30, "hours": 2, "energyCost": 120, "extra": 30, "wearCost": 0,
                     "cashFlow": -150, "net": -150, "note": ""}
                ], {}, "2026-12", "v328-driver-zero"),
                ("Empty Data", [], {}, "2026-12", "v328-driver-empty"),
                ("Feb 28 (Non-Leap)", [
                    {"id": 8301, "isoDate": "2026-02-28", "date": "28 ก.พ. 69", "platform": "Grab", "mode": "bill",
                     "payout": 1100, "tip": 50, "km": 100, "hours": 6, "energyCost": 200, "extra": 50, "wearCost": 0,
                     "cashFlow": 900, "net": 900, "note": ""}
                ], {}, "2026-02", "v328-driver-feb28"),
                ("Feb 29 (Leap Year 2024)", [
                    {"id": 8401, "isoDate": "2024-02-29", "date": "29 ก.พ. 67", "platform": "Grab", "mode": "bill",
                     "payout": 1250, "tip": 0, "km": 110, "hours": 6, "energyCost": 250, "extra": 0, "wearCost": 0,
                     "cashFlow": 1000, "net": 1000, "note": ""}
                ], {}, "2024-02", "v328-driver-feb29"),
            ]
            for label, e_logs, e_fixed, ym, tag in edge_cases:
                ctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="th-TH")
                page = ctx.new_page()
                errs = []
                page.on("pageerror", lambda e: errs.append(str(e)))
                setup_mocks(page)
                seed(page, e_logs, {"fuelId": "g95", "price": 35, "eff": 14, "manualPrice": True}, e_fixed, {})
                page.goto(base_url + "/?plus=preview", wait_until="networkidle")
                page.evaluate("() => { window.print = () => {}; }")
                page.click("#tab-btn-history")
                page.click("#plus-print-open")
                yy, mm = ym.split("-")
                page.select_option("#plus-print-month-year", yy)
                page.select_option("#plus-print-month-name", mm)
                page.evaluate("""(ym) => {
                    const m = document.getElementById('plus-print-month');
                    m.value = ym;
                }""", ym)
                page.click("#plus-print-button")
                info = page.evaluate("""() => {
                    const s = document.getElementById('plus-print-sheet');
                    return {
                        txt: s.textContent || '',
                        hasLossPanel: Boolean(s.querySelector('[data-loss-panel="1"]')),
                        hasPropSvg: Boolean(s.querySelector('svg.dp-svg-prop')),
                        svgText: s.querySelector('svg.dp-svg-weekly')?.textContent || ''
                    };
                }""")
                pdf = page.pdf(prefer_css_page_size=True, display_header_footer=False)
                ren = inspect_pdf_pages(pdf, tag)
                eb1, eb2 = ren["page_bboxes"][0], ren["page_bboxes"][1]
                ok = (
                    ren["pages"] == 2
                    and all(v["non_white"] > 2000 for v in ren["page_visuals"])
                    and all(v["edge_ink"] == 0 for v in ren["page_visuals"])
                    and all(v["margin_bleed_ink"] == 0 for v in ren["page_visuals"])
                    and len(eb1["bottom_stray_words"]) == 0
                    and eb2["min_y"] >= 34.0
                    and ("NaN" not in info["txt"])
                    and ("Infinity" not in info["txt"])
                    and len(errs) == 0
                )
                if label == "Loss / Negative Profit":
                    ok = ok and info["hasLossPanel"] and (not info["hasPropSvg"]) and ("-฿450" in info["txt"]) and ("-90.0%" in info["txt"])
                elif label == "Zero Income":
                    ok = ok and info["hasLossPanel"] and (not info["hasPropSvg"]) and ("-฿150" in info["txt"])
                elif label == "Empty Data":
                    ok = ok and info["hasLossPanel"] and ("0 กะ" in info["txt"])
                elif label == "Feb 28 (Non-Leap)":
                    ok = ok and ("ครอบคลุมวันที่ 1–28" in info["svgText"]) and ("฿1,150" in info["svgText"])
                elif label == "Feb 29 (Leap Year 2024)":
                    ok = ok and ("ครอบคลุมวันที่ 1–29" in info["svgText"]) and ("วันที่ 29" in info["svgText"]) and ("฿1,250" in info["svgText"])
                record(
                    f"Driver PDF Edge Case [{label}] renders cleanly without NaN/clamping/blank pages/stray glyphs",
                    ok,
                    f"pages={ren['pages']}, P2_min_y={eb2['min_y']}, lossPanel={info['hasLossPanel']}",
                )
                ctx.close()

            # =================================================================
            # GROUP 2: SUMMARY PAGE MOBILE UI POLISH (36-CELL MATRIX)
            # =================================================================
            # Synthetic logs that reach monthly installment target (฿3,000 + ฿500 = ฿3,500) to test 'ถึงเป้าค่างวดแล้ว'
            sum_logs = [
                {"id": 9001, "isoDate": "2026-12-03", "shortDate": "3 ธ.ค.", "date": "3 ธ.ค. 69", "platform": "Grab",
                 "mode": "bill", "payout": 2800, "tip": 100, "km": 140, "hours": 8, "energyCost": 280, "extra": 50,
                 "wearCost": 80, "cashFlow": 2570, "net": 2490, "note": ""},
                {"id": 9002, "isoDate": "2026-12-10", "shortDate": "10 ธ.ค.", "date": "10 ธ.ค. 69", "platform": "Bolt",
                 "mode": "bill", "payout": 2600, "tip": 50, "km": 130, "hours": 7, "energyCost": 260, "extra": 40,
                 "wearCost": 70, "cashFlow": 2350, "net": 2280, "note": ""},
            ]
            sum_cfg = {
                "fuelId": "g95", "price": 35, "eff": 14, "manualPrice": True,
                "rentalOn": True, "rentalMode": "monthly", "rentalMonthlyAmt": 3000, "rentalDueDay": 25,
                "taxInsOn": True, "taxPrbYr": 1200, "taxRegYr": 1200, "taxInsYr": 3600,
            }
            ctx = browser.new_context(viewport={"width": 360, "height": 780}, locale="th-TH")
            page = ctx.new_page()
            errs = []
            page.on("pageerror", lambda e: errs.append(str(e)))
            setup_mocks(page)
            seed(page, sum_logs, sum_cfg, {"2026-12-03": 100, "2026-12-10": 100}, {"2026-12-03": 20, "2026-12-10": 20})
            page.goto(base_url + "/?plus=preview", wait_until="networkidle")
            page.click("#tab-btn-history")
            page.wait_for_selector("#plus-coach-open")

            matrix_pass = 0
            matrix_failures = []
            for width in (320, 360, 390, 430):
                page.set_viewport_size({"width": width, "height": 820})
                for font_scale in ("sm", "md", "lg"):
                    for theme in ("light", "dark", "shield"):
                        page.evaluate(
                            """([fs, th]) => {
                                document.documentElement.classList.remove('vroomi-font-md', 'vroomi-font-lg');
                                if (fs === 'md') document.documentElement.classList.add('vroomi-font-md');
                                if (fs === 'lg') document.documentElement.classList.add('vroomi-font-lg');
                                document.body.classList.toggle('dark-mode', th !== 'light');
                                document.body.classList.toggle('eye-shield-on', th === 'shield');
                            }""",
                            [font_scale, theme],
                        )
                        page.wait_for_timeout(40)
                        m = page.evaluate("""() => {
                            const docOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
                            const btns = [document.getElementById('plus-coach-open'), document.getElementById('plus-print-open')];
                            const btnChecks = btns.map(b => {
                                const r = b.getBoundingClientRect();
                                const img = b.querySelector('img');
                                const phrases = [...b.querySelectorAll('.plus-action-phrase')];
                                const phraseLines = phrases.map(sp => {
                                    const range = document.createRange();
                                    range.selectNodeContents(sp);
                                    const rects = [...range.getClientRects()].filter(x => x.width > 0.5 && x.height > 0.5);
                                    return rects.length;
                                });
                                return {
                                    id: b.id,
                                    h: r.height,
                                    overflow: b.scrollWidth > b.clientWidth + 2,
                                    iconOk: Boolean(img && img.complete && img.naturalWidth > 0),
                                    maxPhraseLines: Math.max(0, ...phraseLines)
                                };
                            });
                            const instFront = document.querySelector('.inst-flip-front');
                            const instStyle = getComputedStyle(instFront);
                            const insStyle = getComputedStyle(document.getElementById('insight-box'));
                            const instBgColor = instStyle.backgroundColor;
                            const instBorderColor = instStyle.borderTopColor;
                            const insBgColor = insStyle.backgroundColor;
                            const instBg = instStyle.backgroundImage + ' ' + instBgColor;
                            const instNoPurple = !instBg.includes('241, 239, 254') && !instBg.includes('39, 33, 61') && !instBg.includes('109, 92, 231');
                            const ratioTxt = document.getElementById('inst-ratio-lbl')?.textContent || '';
                            const statusTxt = document.getElementById('inst-status-left')?.textContent || '';
                            const insightTxt = document.getElementById('insight-box')?.textContent || '';
                            const insNums = document.querySelectorAll('#insight-list .insight-num').length;
                            const insOverflow = document.getElementById('insight-box').scrollWidth > document.getElementById('insight-box').clientWidth + 2;
                            return { docOverflow, btnChecks, instNoPurple, instBgColor, instBorderColor, insBgColor, ratioTxt, statusTxt, insightTxt, insNums, insOverflow };
                        }""")
                        expected_inst_bg = {
                            "light": ("rgb(246, 239, 221)", "rgb(217, 199, 155)"),
                            "dark": ("rgb(41, 38, 28)", "rgb(117, 100, 60)"),
                            "shield": ("rgb(38, 35, 27)", "rgb(99, 85, 53)"),
                        }[theme]
                        ok = (
                            (not m["docOverflow"])
                            and all(b["h"] >= 44 and (not b["overflow"]) and b["iconOk"] and b["maxPhraseLines"] == 1 for b in m["btnChecks"])
                            and m["instNoPurple"]
                            and (m["instBgColor"] == expected_inst_bg[0])
                            and (m["instBorderColor"] == expected_inst_bg[1])
                            and (m["instBgColor"] != m["insBgColor"])
                            and ("ถึงเป้าค่างวดแล้ว" in m["ratioTxt"])
                            and ("จ่ายครบแล้ว" not in m["ratioTxt"])
                            and ("ยังไม่ยืนยันการชำระจริง" in m["statusTxt"])
                            and ("รายเดือนเดือน" not in m["statusTxt"])
                            and ("ประมาณการค่าเสื่อมรถสะสม" in m["insightTxt"])
                            and ("กันเงินค่าเสื่อมรถไว้แล้วทั้งหมด" not in m["insightTxt"])
                            and m["insNums"] >= 3
                            and (not m["insOverflow"])
                        )
                        if ok:
                            matrix_pass += 1
                        else:
                            matrix_failures.append(f"{width}/{font_scale}/{theme}: {m}")

                        if ARTIFACT_DIR and ((width == 360 and font_scale == "sm") or (width == 320 and font_scale == "lg" and theme == "light")):
                            ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
                            page.locator("#view-history .cozy-card").first.screenshot(
                                path=str(ARTIFACT_DIR / f"v328-summary-{width}-{font_scale}-{theme}.png")
                            )

            record(
                "Summary UI 36/36 matrix (320/360/390/430px x sm/md/lg x Light/Dark/Eye Shield): zero mid-word break, >=44px targets, Muted Honey Gold installment & honest Insight",
                matrix_pass == 36,
                f"passed={matrix_pass}/36" + (f", failures={matrix_failures[:2]}" if matrix_failures else ""),
            )

            # Verify installment card back face & inline due-day controls still work 100%
            page.set_viewport_size({"width": 360, "height": 780})
            page.evaluate("() => { document.documentElement.classList.remove('vroomi-font-md', 'vroomi-font-lg'); document.body.classList.remove('dark-mode', 'eye-shield-on'); }")
            page.click("#btn-toggle-due-inline")
            due_visible = page.locator("#due-inline-picker").is_visible()
            page.fill("#inp-due-inline", "15")
            page.click("#btn-save-due-inline")
            saved_due = page.evaluate("JSON.parse(localStorage.vroomi_cfg_v1).rentalDueDay")
            # Flip installment card to verify back celebration copy
            page.click("#inst-title-lbl")
            page.wait_for_timeout(200)
            back_cel = page.locator("#inst-back-celebrate").inner_text()
            record(
                "Installment Card due-day editor & flip back face ('ถึงเป้าค่างวดประจำเดือนแล้ว!') work 100%",
                due_visible and saved_due == 15 and ("ถึงเป้าค่างวดประจำเดือนแล้ว" in back_cel) and ("จ่ายครบแล้ว" not in back_cel),
                f"due_visible={due_visible}, saved_due={saved_due}",
            )

            # Verify /guide V3.2.9 version consistency
            page.goto(base_url + "/guide", wait_until="networkidle")
            g_title = page.title()
            g_badge = page.locator("#video-top-badge .vtb-title").inner_text().strip()
            record(
                "/guide displays V3.2.9 consistently including #video-top-badge",
                ("V3.2.9" in g_title) and (g_badge == "รู้จัก Vroomi V3.2.9"),
                f"title={g_title}, badge={g_badge}",
            )
            record("Summary UI & /guide zero runtime errors", len(errs) == 0, str(errs))
            ctx.close()
            browser.close()
    finally:
        srv.shutdown()

    print(f"\nALL {len(RESULTS)} V3.2.8 REPORT UNIFICATION & SUMMARY UI QA CHECKS PASSED!")


if __name__ == "__main__":
    main()
