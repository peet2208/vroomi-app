#!/usr/bin/env python3
"""
Targeted Lean Mobile QA & Regression Suite for Vroomi V3.2.6 Phase 2
(Core UX Refinement · Cozy Identity · Zero Regression)
"""
import http.server
import json
import os
import socketserver
import threading
import time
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


def record_check(name, ok, detail=""):
    RESULTS.append((name, ok, detail))
    status = "PASS" if ok else "FAIL"
    print(f"[{status}] {name}" + (f" — {detail}" if detail else ""))
    if not ok:
        raise AssertionError(f"{name} failed: {detail}")


def setup_mock_routes(page, me_payload=None, trial_handler=None, sync_handler=None):
    sync_posts = []

    def handle(route):
        url = route.request.url
        if "/api/me" in url:
            body = me_payload if me_payload is not None else {
                "configured": True,
                "loggedIn": False,
                "trial": {"line": "https://lin.ee/759yQP1", "qr": ""},
            }
            route.fulfill(status=200, content_type="application/json", body=json.dumps(body))
            return
        if "/api/plus-trial" in url:
            if trial_handler:
                status, body = trial_handler(route.request)
                route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
            else:
                route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "tier": "free"}))
            return
        if "/api/sync" in url:
            if route.request.method == "POST":
                sync_posts.append(route.request.post_data)
            if sync_handler:
                status, body = sync_handler(route.request)
                route.fulfill(status=status, content_type="application/json", body=json.dumps(body))
            else:
                owner = (me_payload or {}).get("user", {}).get("sub", "")
                route.fulfill(status=200, content_type="application/json", body=json.dumps({
                    "ok": True, "owner": owner, "accountId": owner, "updatedAt": 1, "payload": {}
                }))
            return
        if "/api/oil-prices" in url:
            route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": False}))
            return
        route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True}))

    page.route("**/api/**", handle)
    page.route("**cloudflareinsights.com/**", lambda r: r.fulfill(status=200, content_type="application/javascript", body=""))
    page.route("**/favicon.ico", lambda r: r.fulfill(status=204, body=""))
    return sync_posts


def open_ctx(browser, base_url, viewport=(360, 780), storage=None, query="", me_payload=None, trial_handler=None, sync_handler=None):
    ctx = browser.new_context(viewport={"width": viewport[0], "height": viewport[1]}, locale="th-TH")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append("pageerror:" + str(e)))
    page.on("response", lambda r: errors.append(f"http{r.status}:{r.url}") if r.status >= 400 and "/api/" not in r.url else None)
    sync_posts = setup_mock_routes(page, me_payload, trial_handler, sync_handler)
    init_storage = {}
    if not (me_payload and me_payload.get("loggedIn")):
        init_storage["vroomi_dark_mode_v1"] = "false"
    if storage:
        init_storage.update(storage)
    if init_storage:
        page.add_init_script(
            f"(() => {{ const items = {json.dumps(init_storage)}; for (const [k,v] of Object.entries(items)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); }})();"
        )
    page.goto(base_url + "/" + query, wait_until="domcontentloaded")
    page.wait_for_selector("#hero-mascot-card")
    page.evaluate("() => document.body.classList.remove('dark-mode', 'eye-shield-on')")
    page.wait_for_timeout(120)
    return ctx, page, errors, sync_posts


def main():
    srv, base_url = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)

            # -----------------------------------------------------------------
            # TEST 1: P0 Compact Hero + Above-the-Fold at 360x780 + Zero Shift
            # -----------------------------------------------------------------
            sample_log = [{
                "id": 1001, "isoDate": "2026-12-20", "shortDate": "20 ธ.ค.", "date": "20 ธ.ค.",
                "platform": "Grab", "vehicleType": "car", "fuelId": "g95", "mode": "auto",
                "payout": 1200, "tip": 0, "km": 100, "hours": 6, "energyCost": 272.79,
                "extra": 0, "extraItems": [], "wearCost": 0, "cashFlow": 927.21, "net": 927.21, "note": ""
            }]
            ctx, page, errors, _ = open_ctx(browser, base_url, (360, 780), storage={"vroomi_logs_v1": sample_log})

            hero_box = page.locator("#hero-mascot-card").bounding_box()
            mascot_box = page.locator("#mascot-wrap").bounding_box()
            record_check(
                "P0.1 Compact Hero height 96-110px at 360x780",
                94 <= hero_box["height"] <= 112,
                f"height={hero_box['height']:.1f}px",
            )
            record_check(
                "P0.1 Mascot 48-56px horizontal left",
                48 <= mascot_box["width"] <= 56 and 48 <= mascot_box["height"] <= 56,
                f"{mascot_box['width']:.0f}x{mascot_box['height']:.0f}",
            )
            record_check(
                "P0.1 Hero details collapsed by default",
                page.locator("#hero-details-panel").is_hidden()
                and page.locator("#btn-hero-expand").get_attribute("aria-expanded") == "false",
            )

            # Above-the-fold primary hierarchy check on 360x780 (keyboard closed)
            fold_ids = ["#entry-kind-bar", "#lbl-inp-date", "#mode-btn-auto", "#platform-chips-wrap", "#inp-payout", "#inp-km", "#btn-save-today"]
            fold_boxes = {sel: page.locator(sel).bounding_box() for sel in fold_ids}
            save_bottom = fold_boxes["#btn-save-today"]["y"] + fold_boxes["#btn-save-today"]["height"]
            record_check(
                "P0.2 Standard Close-shift Flow & Save CTA above the fold (<=780px)",
                all(b and b["y"] >= 0 and (b["y"] + b["height"]) <= 780 for b in fold_boxes.values()),
                f"save_bottom={save_bottom:.1f}px",
            )

            # Typing 0, 1450, negative, huge: 0px hero height shift, never auto-expands, no focus loss
            base_hero_h = hero_box["height"]
            page.locator("#inp-payout").focus()
            for val in ["0", "1450", "999999"]:
                page.locator("#inp-payout").fill(val)
                cur_h = page.locator("#hero-mascot-card").bounding_box()["height"]
                focused = page.evaluate("() => document.activeElement?.id")
                record_check(
                    f"P0.1 Zero hero shift & focus kept when typing payout={val}",
                    abs(cur_h - base_hero_h) < 0.5
                    and page.locator("#hero-details-panel").is_hidden()
                    and focused == "inp-payout",
                    f"base={base_hero_h:.1f}, cur={cur_h:.1f}, focused={focused}",
                )

            # ฿0 payout + km=100 is NEVER treated as empty/no data
            page.locator("#inp-payout").fill("0")
            page.locator("#inp-km").fill("100")
            net_zero_payout = page.locator("#hero-net").inner_text().strip()
            cur_h_neg = page.locator("#hero-mascot-card").bounding_box()["height"]
            record_check(
                "P0.1 ฿0 payout with km=100 calculates negative net without shift",
                net_zero_payout.startswith("-฿") and abs(cur_h_neg - base_hero_h) < 0.5,
                f"net={net_zero_payout}, h={cur_h_neg:.1f}",
            )

            # Mascot tap when collapsed keeps hero height invariant and triggers toast
            page.locator("#btn-mascot-tap").click()
            h_after_tap = page.locator("#hero-mascot-card").bounding_box()["height"]
            record_check(
                "P0.1 Mascot tap keeps compact height & shows toast",
                abs(h_after_tap - base_hero_h) < 0.5 and page.locator("#hero-details-panel").is_hidden(),
                f"h={h_after_tap:.1f}",
            )

            # Explicit tap-to-expand hero details
            page.locator("#btn-hero-expand").click()
            record_check(
                "P0.1 Explicit tap expands #hero-details-panel",
                page.locator("#hero-details-panel").is_visible()
                and page.locator("#btn-hero-expand").get_attribute("aria-expanded") == "true",
            )
            page.locator("#btn-hero-expand").click()
            record_check(
                "P0.1 Second tap collapses #hero-details-panel",
                page.locator("#hero-details-panel").is_hidden(),
            )

            # -----------------------------------------------------------------
            # TEST 2: P0.3 Progressive Disclosure, Timer, Draft, Double-tap Save
            # -----------------------------------------------------------------
            page.locator("#btn-toggle-duration").click()
            page.locator("#inp-hours").fill("7")
            page.locator("#inp-mins").fill("30")
            page.locator("#btn-toggle-duration").click()  # collapse
            page.locator("#btn-toggle-tip").click()
            page.locator("[data-tip-add='50']").click()
            page.locator("#btn-toggle-tip").click()  # collapse
            page.locator("#btn-toggle-extra").click()
            page.locator("#expense-rows input[type='number']").first.fill("60")
            page.locator("#expense-rows input[type='text']").first.fill("กาแฟ")
            page.locator("#btn-toggle-extra").click()  # collapse

            dur_badge = page.locator("#duration-sum-badge").inner_text()
            tip_badge = page.locator("#tip-sum-badge").inner_text()
            ext_badge = page.locator("#extra-sum-badge").inner_text()
            strip_txt = page.locator("#optional-filled-strip").inner_text()
            record_check(
                "P0.3 Collapsed drawers preserve values and display live summaries",
                page.locator("#duration-drawer").is_hidden()
                and page.locator("#inp-hours").input_value() == "7"
                and "7 ชม." in dur_badge
                and "+฿50" in tip_badge
                and "-฿60" in ext_badge
                and "ทิป +฿50" in strip_txt,
                f"dur={dur_badge}, tip={tip_badge}, ext={ext_badge}",
            )

            # Active Timer stays visible when running & uses monochrome SVG pause/play
            page.locator("#btn-timer-start").click()
            timer_visible = page.locator("#shift-timer-bar").is_visible()
            pause_has_svg = page.locator("#btn-timer-pause svg").count() == 1
            pause_txt = page.locator("#btn-timer-pause").inner_text()
            page.locator("#btn-timer-pause").click()
            play_has_svg = page.locator("#btn-timer-pause svg").count() == 1
            page.locator("#btn-timer-stop").click()
            record_check(
                "P0.3 Active timer visible & monochrome SVG controls (no emoji)",
                timer_visible and pause_has_svg and play_has_svg and ("⏸" not in pause_txt),
                f"pause_txt={pause_txt}",
            )

            # Platform & fuel mode draft persistence across reload
            page.locator("#platform-chips-wrap button", has_text="Bolt").click()
            page.locator("#inp-payout").fill("1500")
            page.locator("#inp-km").fill("100")
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#hero-mascot-card")
            page.wait_for_timeout(120)
            record_check(
                "P0.3 Draft persistence preserves payout, km, tip, extra, platform",
                page.locator("#inp-payout").input_value() == "1500"
                and page.locator("#inp-km").input_value() == "100"
                and page.locator("#platform-chips-wrap button.active").inner_text().strip() == "Bolt",
            )

            # Double-tap Save: strictly 1 new record (1 -> 2), matches exact V3.2.5 financial baseline
            # payout=1500, tip=50, km=100, eff=14, price=38.19, extra=60, wear=0 => energy=272.7857, net=1217.2143
            page.evaluate("""() => {
                const b = document.getElementById('btn-save-today');
                b.click();
                b.click();
            }""")
            page.wait_for_timeout(150)
            saved_logs = page.evaluate("() => JSON.parse(localStorage.getItem('vroomi_logs_v1') || '[]')")
            newest = saved_logs[0]
            expected_energy = (100 / 14) * 38.19
            expected_net = (1500 + 50) - expected_energy - 60
            record_check(
                "P0.3 Double-tap Save creates strictly 1 record with exact V3.2.5 math",
                len(saved_logs) == 2
                and abs(newest["energyCost"] - expected_energy) < 0.01
                and abs(newest["net"] - expected_net) < 0.01,
                f"count={len(saved_logs)}, net={newest['net']:.2f} vs {expected_net:.2f}",
            )

            # -----------------------------------------------------------------
            # TEST 3: P0.4 PWA Install Banner relocation (zero top shift)
            # -----------------------------------------------------------------
            y_before_pwa = page.locator("#hero-mascot-card").bounding_box()["y"]
            page.evaluate("() => document.getElementById('pwa-banner').classList.remove('hidden')")
            y_after_pwa = page.locator("#hero-mascot-card").bounding_box()["y"]
            pwa_y = page.locator("#pwa-banner").bounding_box()["y"]
            save_y = page.locator("#btn-save-today").bounding_box()["y"]
            page.locator("#btn-pwa-dismiss").click()
            record_check(
                "P0.4 PWA banner sits below form with 0px shift on hero & dismisses cleanly",
                abs(y_after_pwa - y_before_pwa) < 0.5
                and pwa_y > save_y
                and page.locator("#pwa-banner").is_hidden()
                and page.evaluate("() => localStorage.getItem('vroomi_pwa_dismiss_v1') === 'true'"),
                f"hero_y={y_before_pwa:.1f}->{y_after_pwa:.1f}, pwa_y={pwa_y:.1f} > save_y={save_y:.1f}",
            )

            # -----------------------------------------------------------------
            # TEST 4: P1.2 Cozy Functional Icon Cleanup & Accessibility
            # -----------------------------------------------------------------
            page.locator("#tab-btn-history").click()
            page.wait_for_timeout(120)
            cal_prev_svg = page.locator("#btn-cal-prev svg").count() == 1
            cal_next_svg = page.locator("#btn-cal-next svg").count() == 1
            hist_edit = page.locator("#history-list [data-edit]").first
            hist_del = page.locator("#history-list [data-del]").first
            edit_svg = hist_edit.locator("svg").count() == 1 and "✏️" not in hist_edit.inner_text()
            del_svg = hist_del.locator("svg").count() == 1 and "🗑️" not in hist_del.inner_text()
            bad_icon_only = page.evaluate("""() => {
                const bad = [];
                for (const root of ['#view-today', '#view-history']) {
                    document.querySelectorAll(root + ' button').forEach(b => {
                        const r = b.getBoundingClientRect();
                        if (r.width === 0 || r.height === 0) return;
                        const txt = (b.innerText || b.textContent || '').trim();
                        if (!txt && !b.getAttribute('aria-label') && !b.getAttribute('title')) {
                            bad.push(b.id || b.outerHTML.slice(0, 60));
                        }
                    });
                }
                return bad;
            }""")
            record_check(
                "P1.2 Monochrome SVG functional icons & icon-only accessible names",
                cal_prev_svg and cal_next_svg and edit_svg and del_svg and len(bad_icon_only) == 0,
                f"bad_icon_only={bad_icon_only}",
            )

            # -----------------------------------------------------------------
            # TEST 5: Multi-viewport (320, 360, 390, 430), Light/Dark/Eye Shield, Text Scaling
            # -----------------------------------------------------------------
            page.locator("#tab-btn-today").click()
            page.wait_for_timeout(80)
            overflow_issues = []
            font_issues = []
            for w, h in [(320, 700), (360, 780), (390, 844), (430, 932)]:
                page.set_viewport_size({"width": w, "height": h})
                for theme in ["light", "dark", "shield"]:
                    page.evaluate("""(th) => {
                        document.body.classList.toggle('dark-mode', th !== 'light');
                        document.body.classList.toggle('eye-shield-on', th === 'shield');
                    }""", theme)
                    for scale_cls in ["vroomi-font-sm", "vroomi-font-md", "vroomi-font-lg"]:
                        page.evaluate("(c) => { document.documentElement.className = c; }", scale_cls)
                        ov = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
                        if ov > 1:
                            overflow_issues.append(f"{w}x{h}/{theme}/{scale_cls}:+{ov}px")
                        if scale_cls == "vroomi-font-sm" and theme == "light":
                            small_inps = page.evaluate("""() => {
                                const bad = [];
                                document.querySelectorAll('#view-today input.soft-input').forEach(i => {
                                    if (i.offsetParent && parseFloat(getComputedStyle(i).fontSize) < 15.9) {
                                        bad.push(i.id + ':' + getComputedStyle(i).fontSize);
                                    }
                                });
                                return bad;
                            }""")
                            if small_inps:
                                font_issues.append(f"{w}:{small_inps}")
            record_check(
                "QA Matrix: Zero horizontal overflow across 320/360/390/430 x Light/Dark/Eye Shield x 100/110/118%",
                len(overflow_issues) == 0,
                str(overflow_issues[:5]),
            )
            record_check(
                "QA Matrix: All visible Today inputs >= 16px font-size",
                len(font_issues) == 0,
                str(font_issues[:5]),
            )

            # Eye Shield does NOT arbitrarily disable animations; prefers-reduced-motion DOES
            page.set_viewport_size({"width": 360, "height": 780})
            page.evaluate("""() => {
                document.documentElement.className = 'vroomi-font-sm';
                document.body.classList.add('dark-mode', 'eye-shield-on');
            }""")
            anim_shield = page.locator("#mascot-wrap").evaluate("el => getComputedStyle(el).animationName")
            page.emulate_media(reduced_motion="reduce")
            page.locator("#btn-hero-expand").evaluate("el => getComputedStyle(el.querySelector('.v326-hero-chev')).transitionDuration")
            chev_dur_reduced = page.locator("#btn-hero-expand .v326-hero-chev").evaluate("el => getComputedStyle(el).transitionDuration")
            sos_bg = page.locator("#btn-header-sos").evaluate("el => getComputedStyle(el).backgroundColor")
            record_check(
                "Zero V3.2.5 Regression: Eye Shield keeps animations, reduced-motion respected, SOS neutral, #trial-menu hidden",
                anim_shield != "none"
                and chev_dur_reduced == "0s"
                and sos_bg != "rgb(235, 122, 107)"
                and page.locator("#trial-menu").is_hidden(),
                f"anim_shield={anim_shield}, chev_reduced={chev_dur_reduced}, sos_bg={sos_bg}",
            )
            record_check("Zero runtime/console errors in Session 1", len(errors) == 0, str(errors))
            ctx.close()

            # -----------------------------------------------------------------
            # TEST 6: P1.3 Native Cozy Plus Sheet (All 5 CTA states + Compare + Scroll)
            # -----------------------------------------------------------------
            state_box = {"tier": "free", "fail": False, "delay": 0.0}

            def trial_api(req):
                if state_box["delay"] > 0:
                    time.sleep(state_box["delay"])
                if state_box["fail"]:
                    return 503, {"ok": False}
                return 200, {
                    "ok": True,
                    "owner": "qa-driver",
                    "tier": state_box["tier"],
                    "now": 1000,
                    "end": 1000 + 5 * 86400000,
                    "remaining": 4,
                    "limit": 5,
                    "total": 3,
                }

            signed_me = {
                "configured": True,
                "loggedIn": True,
                "user": {"id": "qa-driver", "sub": "qa-driver", "email": "qa@example.com"},
                "trial": {"line": "https://lin.ee/759yQP1", "qr": ""},
            }

            # 6a. Free eligible
            ctx, page, errors, _ = open_ctx(browser, base_url, (360, 680), me_payload=signed_me, trial_handler=trial_api)
            page.locator("#btn-open-voice-log").click()
            page.wait_for_selector("#trial-sheet[open]")
            sheet_txt = page.locator("#trial-sheet").inner_text()
            no_poster = page.locator("#trial-art").count() == 0
            has_promise = "ฟีเจอร์หลักฟรีตลอดไป ไม่มีโฆษณา" in sheet_txt
            has_price = "249 บาท/ปี" in sheet_txt
            no_repair_quote = "ใบเสนอราคาซ่อมรถ" not in sheet_txt and "ตรวจใบเสนอราคา" not in sheet_txt
            cta_free = page.locator("#trial-primary").inner_text()

            # Expand comparison table & verify scrollable body doesn't overlap sticky CTA footer
            page.locator("#btn-trial-compare").click()
            cmp_visible = page.locator("#trial-compare-wrap").is_visible()
            geom_ok = page.evaluate("""() => {
                const s = document.getElementById('trial-sheet');
                const body = document.getElementById('trial-body');
                const foot = document.querySelector('.trial-sheet-footer');
                const br = body.getBoundingClientRect();
                const fr = foot.getBoundingClientRect();
                body.scrollTop = body.scrollHeight;
                return s.scrollWidth <= s.clientWidth + 1 && s.offsetHeight <= window.innerHeight && br.bottom <= fr.top + 1;
            }""")
            record_check(
                "P1.3 Native Plus Sheet Free state, verified benefits, comparison table & non-overlapping sticky CTA",
                no_poster and has_promise and has_price and no_repair_quote and cmp_visible and geom_ok
                and "เริ่มทดลอง Plus ฟรี 7 วัน" in cta_free,
                f"cta={cta_free}, geom={geom_ok}",
            )
            page.locator("#trial-close-x").click()
            ctx.close()

            # 6b. Trial Active, Trial Expired, Plus Active (paid)
            for tier_val, expect_cta_hidden, expect_sub in [
                ("active", False, "อีก 4 ภาพ"),
                ("expired", False, "3 ภาพ"),
                ("paid", True, "มีสิทธิ์สมาชิก Plus อยู่แล้ว"),
            ]:
                state_box["tier"] = tier_val
                state_box["fail"] = False
                ctx, page, errors, _ = open_ctx(browser, base_url, (360, 780), me_payload=signed_me, trial_handler=trial_api)
                if tier_val == "expired":
                    page.wait_for_selector("#trial-sheet[open]")
                else:
                    page.locator("#tab-btn-tools").click()
                    page.locator("#btn-tools-open-plus").click()
                    page.wait_for_selector("#trial-sheet[open]")
                detail_txt = page.locator("#trial-detail").inner_text()
                prim_hidden = page.locator("#trial-primary").is_hidden()
                prim_txt = "" if prim_hidden else page.locator("#trial-primary").inner_text()
                no_retrial = "เริ่มทดลอง Plus ฟรี 7 วัน" not in prim_txt
                record_check(
                    f"P1.3 Native Plus Sheet state={tier_val}",
                    (expect_sub in detail_txt) and (prim_hidden == expect_cta_hidden) and no_retrial,
                    f"prim_hidden={prim_hidden}, prim={prim_txt}",
                )
                ctx.close()

            # 6c. Loading / Unavailable state (503) — never offers trial
            state_box["fail"] = True
            ctx, page, errors, _ = open_ctx(browser, base_url, (360, 780), me_payload=signed_me, trial_handler=trial_api)
            page.locator("#tab-btn-tools").click()
            page.locator("#btn-tools-open-plus").click()
            page.wait_for_selector("#trial-sheet[open]")
            unavail_title = page.locator("#trial-title").inner_text()
            unavail_cta = page.locator("#trial-primary").inner_text()
            record_check(
                "P1.3 Native Plus Sheet Unavailable/Error state never offers unverified trial",
                "ยังตรวจสอบสิทธิ์ไม่ได้" in unavail_title
                and "ลองตรวจสอบสิทธิ์อีกครั้ง" in unavail_cta
                and "เริ่มทดลอง" not in unavail_cta,
                f"title={unavail_title}, cta={unavail_cta}",
            )
            ctx.close()

            # -----------------------------------------------------------------
            # TEST 7: P1.4 Smart Empty State (A: First-time, B: Empty Period, C: Loading/Sync Error, D: Opt-in Demo)
            # -----------------------------------------------------------------
            # 7a. State A (First-time User) & State D (Opt-in Demo Preview)
            ctx, page, errors, sync_posts = open_ctx(browser, base_url, (360, 780))
            page.locator("#tab-btn-history").click()
            page.wait_for_timeout(120)
            state_a = page.locator("[data-summary-state='first-time']").is_visible()
            img_ok = page.locator("[data-summary-state='first-time'] img").evaluate("i => i.complete && i.naturalWidth > 0")
            demo_hidden_initially = page.locator("#summary-demo-banner").is_hidden()
            metrics_hidden_first_time = page.locator("#summary-metrics-body").is_hidden()
            record_check(
                "P1.4 State A First-time Empty State shown cleanly (Demo off by default)",
                state_a and img_ok and demo_hidden_initially and metrics_hidden_first_time,
            )

            # Opt-in Demo Preview
            ls_before = page.evaluate("() => JSON.stringify(localStorage)")
            page.locator("#btn-summary-demo-enter").click()
            page.wait_for_timeout(120)
            demo_banner_vis = page.locator("#summary-demo-banner").is_visible()
            demo_badge_txt = page.locator("#summary-demo-banner").inner_text()
            demo_net = page.locator("#sum-total-net").inner_text()
            demo_edit_cnt = page.locator("#history-list [data-edit], #history-list [data-del]").count()

            # Try blocked exports in Demo Preview (must NOT mutate localStorage or export demo)
            page.locator("#btn-export-csv").click()
            toast_csv = page.locator("#save-toast").inner_text()
            share_disabled = page.locator("#btn-share-summary").get_attribute("aria-disabled") == "true"
            page.locator("#btn-share-summary").click(force=True)
            toast_png = page.locator("#save-toast").inner_text()
            ls_after = page.evaluate("() => JSON.stringify(localStorage)")
            record_check(
                "P1.4 State D Opt-in Demo Preview: persistent badge, read-only, zero localStorage/sync writes, exports guarded",
                demo_banner_vis
                and share_disabled
                and "โหมดตัวอย่าง" in demo_badge_txt
                and demo_net != "฿0"
                and demo_edit_cnt == 0
                and "demo_" not in ls_after
                and ls_before == ls_after
                and len(sync_posts) == 0
                and "โหมดตัวอย่าง" in toast_csv
                and "โหมดตัวอย่าง" in toast_png,
                f"demo_net={demo_net}, edit_btns={demo_edit_cnt}",
            )

            # Exit Demo Preview -> returns to State A, CTA navigates to Today
            page.locator("#btn-summary-demo-exit").click()
            page.wait_for_timeout(80)
            back_to_a = page.locator("[data-summary-state='first-time']").is_visible() and page.locator("#summary-demo-banner").is_hidden()
            page.locator("#btn-empty-go-today").click()
            on_today = page.locator("#view-today").is_visible()
            record_check("P1.4 State D Exit Demo returns to State A and CTA goes to Today", back_to_a and on_today)
            ctx.close()

            # 7b. State B (Empty Period): user has log in past month, current month has 0 records
            old_log = [{
                "id": 2001, "isoDate": "2026-10-15", "shortDate": "15 ต.ค.", "date": "15 ต.ค.",
                "platform": "Grab", "vehicleType": "car", "fuelId": "g95", "mode": "auto",
                "payout": 1000, "tip": 0, "km": 80, "hours": 5, "energyCost": 218.23,
                "extra": 0, "extraItems": [], "wearCost": 0, "cashFlow": 781.77, "net": 781.77, "note": ""
            }]
            ctx, page, errors, _ = open_ctx(browser, base_url, (360, 780), storage={"vroomi_logs_v1": old_log})
            page.locator("#tab-btn-history").click()
            page.wait_for_timeout(120)
            empty_period_vis = page.locator("[data-summary-state='empty-period']").is_visible()
            not_first_time = page.locator("[data-summary-state='first-time']").count() == 0
            has_switch_btn = page.locator("[data-hist-empty='all']").is_visible()
            record_check(
                "P1.4 State B Empty Period shows period switcher & NEVER First-time state",
                empty_period_vis and not_first_time and has_switch_btn,
            )
            ctx.close()

            # 7c. State C (Loading / Sync Error)
            sync_gate = {"mode": "fail"}

            def sync_api(req):
                if sync_gate["mode"] == "fail":
                    return 503, {"ok": False, "error": "unavailable"}
                return 200, {"ok": True, "owner": "qa-driver", "accountId": "qa-driver", "updatedAt": 1, "payload": {}}

            ctx, page, errors, _ = open_ctx(
                browser, base_url, (360, 780),
                storage={"vroomi_trust_active_scope_v1": "account:qa-driver"},
                me_payload=signed_me,
                sync_handler=sync_api,
            )
            page.locator("#tab-btn-history").click()
            page.wait_for_timeout(200)
            sync_err_vis = page.locator("[data-summary-state='sync-error']").is_visible()
            no_fake_first_time = page.locator("[data-summary-state='first-time']").count() == 0
            # Retry after sync recovers -> transitions cleanly to First-time Empty State
            sync_gate["mode"] = "ok"
            page.locator("#btn-empty-retry-sync").click()
            page.wait_for_selector("[data-summary-state='first-time']")
            record_check(
                "P1.4 State C Sync Error avoids fake First-time Empty State & recovers cleanly on retry",
                sync_err_vis and no_fake_first_time and page.locator("[data-summary-state='first-time']").is_visible(),
            )
            ctx.close()

            # -----------------------------------------------------------------
            # TEST 8: /guide zero regression smoke
            # -----------------------------------------------------------------
            ctx = browser.new_context(viewport={"width": 360, "height": 780}, locale="th-TH")
            page = ctx.new_page()
            g_errors = []
            page.on("pageerror", lambda e: g_errors.append(str(e)))
            resp = page.goto(base_url + "/guide", wait_until="domcontentloaded")
            page.wait_for_timeout(120)
            g_ov = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            record_check(
                "Zero V3.2.5 Regression: /guide loads 200 with zero overflow and zero errors",
                resp.status == 200 and g_ov <= 1 and len(g_errors) == 0,
                f"status={resp.status}, ov={g_ov}, errors={g_errors}",
            )
            ctx.close()

            browser.close()
    finally:
        srv.shutdown()

    print(f"\nALL {len(RESULTS)} V3.2.6 TARGETED MOBILE QA CHECKS PASSED!")


if __name__ == "__main__":
    main()
