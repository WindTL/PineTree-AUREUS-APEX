"""Exercise the Windows terminal in Edge. Run with the local Node service started."""

import argparse
import json
import re
from datetime import date, datetime, timedelta
from pathlib import Path
from time import perf_counter
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import expect, sync_playwright


FIXED = "2026-12-03T19:30:00+00:00"
MOD_OVERNIGHT = "2026-12-07T04:00:00+00:00"
REFS = ["^GSPC", "^IXIC", "^VIX", "^VXN", "VOO", "TEC.TO", "NVDA", "USDCAD=X", "BTC-USD", "CADUSD=X"]


def fixture(symbol):
    prices = {"^GSPC": 7440, "^IXIC": 24910, "^VIX": 25, "^VXN": 32, "VOO": 681,
              "NVDA": 150, "DIS": 109, "SPMO": 115, "QQQ": 644, "VFV.TO": 145.25, "TEC.TO": 43.25, "CADUSD=X": .72, "BTC-USD": 52000}
    price = prices.get(symbol)
    if price is None:
        return {}
    index = symbol.startswith("^")
    fx = symbol.endswith("=X")
    crypto = symbol.endswith("-USD")
    canadian = symbol.endswith(".TO")
    currency = "CAD" if canadian else "USD"
    state = "FX" if fx else "CRYPTO_24_7" if crypto else "REGULAR"
    kind = "INDEX" if index else "FX" if fx else "CRYPTO" if crypto else "CA_EQUITY" if canadian else "US_EQUITY"
    reference = price / (1.06 if symbol == "NVDA" else .97 if symbol == "DIS" else 1.001)
    point = dict(symbol=symbol, price=price, currency=currency, session=state, source="Browser fixture",
                 sourceField="regularMarketPrice", quoteTimestamp="2026-12-03T19:29:30.000Z",
                 fetchedTimestamp="2026-12-03T19:30:00.000Z", tradingDate="2026-12-03",
                 referencePrice=reference, referenceTimestamp="2026-12-02T21:00:00.000Z",
                 referenceType="CONTINUOUS_PROVIDER_PREVIOUS_CLOSE" if fx or crypto else "PREVIOUS_REGULAR_CLOSE_PROVIDER",
                 freshnessStatus="REALTIME", validationStatus="VALID", changePercent=(price / reference - 1)*100,
                 quoteType="PROVIDER_PRICE_OBSERVATION", timestampMeaning="PROVIDER_OBSERVATION")
    return dict(symbol=symbol, currency="FX" if fx else "PTS" if index else currency,
                quoteType="INDEX" if index else "CURRENCY" if fx else "CRYPTOCURRENCY" if crypto else "EQUITY",
                profile=dict(kind=kind, zone="UTC" if crypto else "America/New_York",
                             calendar="INDEX" if index else "FX" if fx else "24/7" if crypto else "CA" if canadian else "US",
                             supportsExtended=kind == "US_EQUITY", supportsOvernight=kind == "US_EQUITY"),
                currentSession=state, currentSessionStatus="REALTIME", latest=point,
                regular=point if state == "REGULAR" else None, dayLow=price*.98, dayHigh=price*1.02)


def mod_overnight_fixture():
    quote = fixture("NVDA")
    point = dict(
        quote["latest"], symbol="MOD", price=221.6, currency="USD",
        session="OVERNIGHT", source="Yahoo Finance", sourceField="overnightMarketPrice",
        quoteTimestamp="2026-12-07T03:57:19.000Z", fetchedTimestamp=MOD_OVERNIGHT,
        tradingDate="2026-12-07", referencePrice=221.6 / 1.5541,
        referenceTimestamp="2026-12-04T21:00:00.000Z", referenceType="MOST_RECENT_REGULAR_CLOSE",
        freshnessStatus="DELAYED", delaySeconds=900, changePercent=55.41,
    )
    return dict(
        quote, symbol="MOD", currentSession="OVERNIGHT", currentSessionStatus="DELAYED",
        latest=point, overnight=point, regular=None, dayLow=None, dayHigh=None,
    )


def offline_routes(page, *, quote_overrides=None, annual_charts=None, fetched_at="2026-12-03T19:30:00.000Z"):
    calls = []
    series = dict(points=[140, 145, 144, 150], trend=7.14,
                  start="2026-12-03T14:30:00.000Z", end="2026-12-03T19:25:00.000Z")
    annual = dict(points=[100, 122, 80, 88], trend=-12,
                  start="2025-12-04T14:30:00.000Z", end="2026-12-03T14:30:00.000Z", currency="USD")
    five_year = dict(points=[100, 125, 95, 188], trend=88,
                     start="2021-12-06T14:30:00.000Z", end="2026-11-30T14:30:00.000Z", currency="USD")

    def handle(route):
        url = urlparse(route.request.url)
        params = parse_qs(url.query)
        syms = params.get("symbols", [""])[0].split(",")
        calls.append(url.path)
        if url.path == "/api/quotes":
            if params.get("references") == ["1"]:
                syms = list(dict.fromkeys(syms + REFS))
            values = {s: quote_overrides[s] if quote_overrides and s in quote_overrides else fixture(s) for s in syms}
            result = dict(version="3.0.0", quotes=values, fetchedAt=fetched_at,
                          provider=dict(status="AVAILABLE", paused=False), warning="",
                          priceAlerts=dict(state="MAIL_NOT_CONFIGURED", lastScan=None, lastSent=None, needsReview=False),
                          coverage=dict(requested=len(syms), returned=sum(bool(x) for x in values.values()),
                                        currentSession=sum(bool(x) for x in values.values())))
        elif url.path == "/api/details":
            result = {"details": {s: {"chart": series} for s in syms}}
        elif url.path == "/api/history":
            annual_chart = annual_charts.get(syms[0],annual) if annual_charts else annual
            chart_range = params.get("range",[""])[0]
            result = {"chart": {"1Y":annual_chart,"5Y":five_year}.get(chart_range,series)}
        elif url.path == "/api/catalysts":
            result = {"status": "disabled", "events": []}
        else:
            result = {"summary": {"apiConnectivity": "AVAILABLE"}, "symbols": {}}
        route.fulfill(json=result)

    page.route("**/api/**", handle)
    return calls


def ready(page, base, count):
    assert page.goto(base).ok
    expect(page.locator("#rows tr")).to_have_count(count)
    expect(page.locator("#status")).to_contain_text("Fetch ", timeout=90000)


def verify_download(page, expected):
    with page.expect_download() as download:
        page.locator("#downloadAureus").click()
    file = download.value
    assert re.fullmatch(r"AUREUS_APEX_Market_Prices_\d{4}-\d{2}-\d{2}_\d{6}_ET\.json", file.suggested_filename)
    value = json.loads(Path(file.path()).read_text(encoding="utf-8"))
    assert value["schema"] == "aureus_apex_market_snapshot" and value["schema_version"] == "1.0"
    assert len(value["quotes"]) == expected == value["coverage"]["requested"]
    assert value["intelligence"]["kind"] == "rule_derived"
    assert all(token not in file.suggested_filename for token in ("secret", "crumb"))
    return value


def fixture_test(browser, base, shots=None):
    context = browser.new_context(viewport={"width": 1440, "height": 900})
    context.add_init_script("""if (!localStorage.getItem('apex-terminal-settings')) {
        localStorage.setItem('apex-terminal-settings', JSON.stringify({version:1,autoPullbacks:false}));
    }""")
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.clock.install(time=datetime.fromisoformat(FIXED))
    calls = offline_routes(page)
    ready(page, base, 90)
    assert "/api/history" not in calls
    expect(page.locator("#sectorFilterSummary")).to_have_text("分類覆蓋 90/90 · 未分類 0")
    expect(page.locator("#sectorChips [data-sector=semiconductors] small")).to_contain_text("· 20")
    expect(page.locator("#sectorChips [data-sector=ungrouped] small")).to_contain_text("· 0")
    expect(page.locator("#heatmapBody .group-strength-row")).to_have_count(15)
    expect(page.locator("#heatmapBody .group-strength-row").filter(has_text="半導體與 AI 硬件")).to_contain_text("vs SMH")
    heatmap_box = page.locator("#heatmap").bounding_box()
    priority_box = page.locator("#priority").bounding_box()
    assert heatmap_box["width"] > priority_box["width"] * 1.8, "Group strength must use the full dashboard row"
    expect(page.locator("#dataHealthTone")).to_have_text("DEGRADED")
    if shots:
        page.screenshot(path=shots / "v3-flagship-command-center.png", animations="disabled")
    mod = page.locator("#rows .symbol-button[data-symbol=MOD]")
    card = page.locator("#securityPopover")
    mod.scroll_into_view_if_needed()
    mod.hover()
    assert mod.evaluate("(button) => button.matches(':hover')"), errors
    expect(card).to_be_visible()
    expect(card).to_contain_text("Modine Manufacturing")
    trend = card.locator(".security-trend")
    expect(trend.get_by_role("img", name="供應商週線價格走勢")).to_be_visible()
    expect(trend).to_contain_text("5 年價格走勢")
    expect(trend).to_contain_text("2021-12-06")
    expect(trend).to_contain_text("2026-11-30")
    expect(trend).to_contain_text("100.00")
    expect(trend).to_contain_text("188.00")
    expect(trend).to_contain_text("+88.00%")
    expect(card).to_contain_text("護城河")
    expect(card).to_contain_text("近期發生")
    expect(card).to_contain_text("即將發生")
    expect(card).to_contain_text("資料中心散熱專業供應商")
    expect(card.locator(".security-risk")).to_contain_text("/100")
    card.hover()
    expect(card).to_be_visible()
    assert calls.count("/api/quotes") == 1 and "/api/details" not in calls
    if shots:
        page.screenshot(path=shots / "v3-security-hover-card.png", animations="disabled")
    page.mouse.move(1400, 80)
    expect(card).to_be_hidden()
    nvda_profile = page.locator("#rows .symbol-button[data-symbol=NVDA]")
    nvda_profile.hover()
    expect(card).to_contain_text("細分市場龍頭")
    expect(trend.locator("svg")).to_be_visible()
    expect(card).to_be_visible()
    page.keyboard.press("Escape")
    expect(card).to_be_hidden()
    nvda_profile.focus()
    expect(card).to_be_visible()
    expect(nvda_profile).to_have_attribute("aria-describedby", "securityPopover")
    expect(trend.locator("svg")).to_be_visible()
    assert calls.count("/api/history") == 2
    page.keyboard.press("Escape")
    expect(card).to_be_hidden()
    mod.click()
    expect(page.locator("#drawer .security-profile")).to_contain_text("Modine 季報")
    expect(page.locator("#drawer .security-profile a")).to_have_attribute("href", re.compile(r"^https://www\.sec\.gov/"))
    page.keyboard.press("Escape")
    expect(page.locator("#catalystBody").get_by_text("Broadcom 季度及全年財報", exact=True).first).to_be_visible()
    page.locator("#catalystDirection").select_option("downside")
    expect(page.locator("#catalystBody .catalyst-column").last).to_contain_text("目前沒有符合")
    page.locator("#catalystDirection").select_option("all")
    page.locator("#catalysts .catalyst-entry > summary").click()
    form = page.locator("#catalystForm")
    form.locator("[name=symbol]").fill("MOD")
    form.locator("[name=date]").fill("2026-12-03")
    form.locator("[name=title]").fill("驗收：本機消息")
    form.locator("[name=sourceName]").fill("驗收來源")
    form.locator("[name=sourceUrl]").fill("https://example.test/news")
    form.get_by_role("button", name="儲存消息").click()
    expect(page.locator("#catalystFormStatus")).to_have_text("已儲存 MOD 的消息。")
    expect(page.locator("#catalystBody .catalyst-column").first).to_contain_text("驗收：本機消息")
    page.reload()
    expect(page.locator("#status")).to_contain_text("Fetch ")
    expect(page.locator("#catalystBody .catalyst-column").first).to_contain_text("驗收：本機消息")
    page.locator("#catalysts .catalyst-entry > summary").click()
    page.locator("#catalystLocalList button").click()
    expect(page.locator("#catalystBody .catalyst-column").first).not_to_contain_text("驗收：本機消息")
    page.locator("#catalysts .catalyst-entry > summary").click()
    initial_quote_calls = calls.count("/api/quotes")
    expect(page.locator("#priceEmailStatus")).to_have_text("SMTP setup needed")
    mover = page.locator("#moversBody .mover-line").filter(has=page.locator("[data-symbol=NVDA]"))
    expect(mover.locator(".latest-price")).to_have_text("US$150.00")
    expect(mover).to_contain_text("+6.00%")
    expect(page.locator("#heatmapBody [data-symbol='VFV.TO'] .latest-price")).to_have_text("C$145.25")
    expect(page.locator("#heatmapBody [data-symbol='^VIX']")).to_contain_text("25.00")
    expect(page.locator("#heatmapBody [data-symbol='^VIX']")).to_contain_text("N/A")
    expect(page.locator("#heatmapBody [data-symbol=CEV] .latest-price")).to_have_text("—")
    start = perf_counter()
    browser_perf = page.evaluate("""() => {
      const start = performance.now();
      const input = document.querySelector('#search');
      input.value = 'NVDA';
      input.dispatchEvent(new Event('input', {bubbles:true}));
      return performance.now()-start;
    }""")
    expect(page.locator("#rows tr")).to_have_count(2)
    print(f"Fixture filter synchronous measurement: {browser_perf:.1f} ms (automation wall {(perf_counter()-start)*1000:.1f} ms)")
    page.locator("#search").fill("")
    page.wait_for_timeout(100)
    perf = page.evaluate("""() => {
      const start = performance.now();
      document.querySelector('[data-sort=latestPrice]').click();
      return performance.now()-start;
    }""")
    print(f"Fixture sort synchronous measurement: {perf:.1f} ms")
    updates = page.evaluate("""() => {
      const node = document.querySelector('#comparisonSession');
      return Array.from({length:12},(_,i)=>{
        const start=performance.now();
        node.value=i%2?'LATEST':'REGULAR';
        node.dispatchEvent(new Event('change',{bubbles:true}));
        return performance.now()-start;
      });
    }""")
    print(f"Fixture widget + table update median: {sorted(updates)[len(updates)//2]:.1f} ms, max: {max(updates):.1f} ms")
    for cell in page.locator("#headers [data-sort]").all():
        cell.click()
        cell.click()
        expect(cell.locator("xpath=..")).to_have_attribute("aria-sort", re.compile("ascending|descending"))
    page.locator("#headers [data-sort=latestPrice]").click()
    assert page.locator("#rows tr").first.locator("td").nth(1).inner_text() != "—"
    assert page.locator("#rows tr").last.locator("td").nth(1).inner_text() == "—"
    assert calls.count("/api/quotes") == initial_quote_calls
    page.locator("#order").click()
    expect(page.locator("#rows tr").first).to_contain_text("^VIX")
    before, after = page.evaluate("""() => {
      const wrap = document.querySelector('.table-wrap');
      wrap.scrollTop = 400;
      const before = wrap.scrollTop;
      document.querySelector('[data-sort=latestPrice]').click();
      return [before,wrap.scrollTop];
    }""")
    assert before > 0 and before == after
    page.locator("#groupFilter").select_option("semiconductors")
    expect(page.locator("#rows tr")).to_have_count(20)
    page.locator("#groupFilter").select_option("all")
    expect(page.locator("#sectorChips [data-sector=all]")).to_have_attribute("aria-pressed", "true")
    page.locator("#sectorChips [data-sector=semiconductors]").click()
    expect(page.locator("#rows tr")).to_have_count(20)
    page.locator("#sectorChips [data-sector=infrastructure]").click()
    expect(page.locator("#sectorFilterSummary")).to_contain_text("2 個已選")
    expect(page.locator("#rows tr")).to_have_count(29)
    page.reload()
    expect(page.locator("#sectorChips [data-sector=semiconductors]")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#sectorChips [data-sector=infrastructure]")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#rows tr")).to_have_count(29)
    page.locator("#sectorChips [data-sector=all]").click()
    page.locator("#sectorChips [data-sector=ungrouped]").click()
    expect(page.locator("#rows tr")).to_have_count(0)
    page.locator("#sectorChips [data-sector=all]").click()
    page.locator("#sectorChips [data-sector=semiconductors]").click()
    page.locator("#search").fill("NVDA")
    page.locator("#headers [data-sort=latestPct]").click()
    page.locator("#viewName").fill("AI leaders")
    page.locator("#saveView").click()
    expect(page.locator("#viewStatus")).to_contain_text("已儲存：AI leaders")
    page.locator("#sectorChips [data-sector=all]").click()
    page.locator("#search").fill("")
    page.locator("#savedView").select_option(label="AI leaders")
    expect(page.locator("#search")).to_have_value("NVDA")
    expect(page.locator("#sectorChips [data-sector=semiconductors]")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#rows tr")).to_have_count(2)
    expect(page.locator("#headers th").filter(has=page.locator("[data-sort=latestPct]"))).to_have_attribute("aria-sort", "descending")
    page.locator("#manageGroups").click()
    expect(page.locator("#settingsTitle")).to_have_text("板塊與主題分類")
    autonomy_group = page.locator("#settingsBody [data-group-name=autonomy]")
    expect(autonomy_group).to_be_attached()
    autonomy_group.locator("xpath=ancestor::details").locator("summary").click()
    expect(autonomy_group).to_be_visible()
    expect(autonomy_group).to_have_value("Robotics, EV & Autonomy")
    page.locator("#doneSettings").click()
    quotes_before = calls.count("/api/quotes")
    page.locator("#heatmap [data-symbol=NVDA]").click()
    expect(page.locator("#drawer")).to_be_visible()
    expect(page.locator("#drawerTitle")).to_have_text("NVDA")
    expect(page.locator(".drawer-chart")).to_be_visible()
    history_before = calls.count("/api/history")
    page.locator('[data-chart="1M"]').click()
    expect(page.locator(".drawer-chart")).to_be_visible()
    assert "/api/details" in calls and calls.count("/api/history") == history_before + 1
    page.locator("#toggleCore").click()
    page.keyboard.press("Escape")
    expect(page.locator("#drawer")).to_be_hidden()
    page.locator("#quickFilter").select_option("core")
    expect(page.locator("#rows tr")).to_have_count(1)
    nvda_alert=page.locator(".alert-card").filter(has_text="REGULAR 6.00%")
    expect(nvda_alert).to_have_count(1)
    nvda_alert.get_by_role("button",name="Acknowledge").click()
    expect(nvda_alert).to_contain_text("acknowledged")
    page.locator("#settingsOpen").click()
    page.locator("[data-setting=theme]").select_option("platinum")
    page.locator("[data-setting=interval]").select_option("0")
    page.locator("#doneSettings").click()
    expect(page.locator("html")).to_have_attribute("data-theme", "platinum")
    page.locator("#dashboardMode").select_option("overnight")
    expect(page.locator("#comparisonSession")).to_have_value("OVERNIGHT")
    page.locator("#comparisonSession").select_option("REGULAR")
    page.locator("#dashboardMode").select_option("command")
    page.locator("#dashboardMode").select_option("overnight")
    expect(page.locator("#comparisonSession")).to_have_value("REGULAR")
    page.locator("#focusMode").click()
    expect(page.locator("#overview")).to_be_hidden()
    expect(page.locator("#watchlist")).to_be_visible()
    page.locator("#focusMode").click()
    page.locator("#overview [data-collapse]").click()
    expect(page.locator("#cards")).to_be_hidden()
    page.locator("#overview [data-collapse]").click()
    page.locator("#columnsOpen").click()
    page.locator("[data-preset=scan]").click()
    page.locator("[data-pin=latestPrice]").click()
    page.locator("#doneSettings").click()
    expect(page.locator("#headers th")).to_have_count(5)
    assert calls.count("/api/quotes") == quotes_before
    page.reload()
    expect(page.locator("#rows tr")).to_have_count(1)
    expect(page.locator("html")).to_have_attribute("data-theme", "platinum")
    expect(page.locator("#interval")).to_have_value("0")
    expect(page.locator("#headers th.pinned")).to_have_count(2)
    page.get_by_role("link",name="Alerts",exact=True).click()
    expect(nvda_alert).to_contain_text("acknowledged")
    page.locator("#settingsOpen").click()
    page.locator("#settingImport").set_input_files({"name":"settings.json","mimeType":"application/json",
        "buffer":json.dumps({"version":1,"theme":"platinum","autoPullbacks":False,
                             "groups":[{"id":"local","name":"<b>Safe label</b>","symbols":["NVDA"]}]}).encode()})
    expect(page.locator("#settingsStatus")).to_contain_text("Import saved")
    expect(page.locator('#settingsBody [data-group-name="local"]')).to_have_value("<b>Safe label</b>")
    page.locator("#doneSettings").click()
    expect(page.locator("#groupFilter option[value=local]")).to_have_text("<b>Safe label</b>")
    page.locator("#quickFilter").select_option("all")
    page.locator("#search").fill("NVDA")
    downloaded = verify_download(page, 93)
    assert downloaded["quotes"][0]["symbol"] == "^VIX"
    assert downloaded["quotes"][4]["symbol"] == "TEC.TO"
    assert next(x for x in downloaded["quotes"] if x["symbol"] == "COST")["latest"] is None
    assert next(x for x in downloaded["quotes"] if x["symbol"] == "NVDA")["latest"]["quote_timestamp_meaning"] == "PROVIDER_OBSERVATION"
    assert abs(next(x for x in downloaded["fx_usd_cad"] if x["symbol"] == "CADUSD=X")["usd_cad"]-1/.72) < 1e-9
    page.locator("#quickFilter").select_option("all")
    page.locator("#search").fill("")
    page.locator("#csv").set_input_files({"name": "watchlist.csv", "mimeType": "text/csv", "buffer": b'Symbol,Name\r\n"NVDA","Nvidia"\r\n"DIS","Disney"\r\n'})
    expect(page.locator("#rows tr")).to_have_count(2)
    page.locator("#csv").set_input_files({"name": "oversized.csv", "mimeType": "text/csv", "buffer": b"A" * 262145})
    expect(page.locator("#status")).to_contain_text("256 KB")
    page.locator("details").filter(has_text="Watchlist & data connection").locator("summary").click()
    page.locator("#symbols").fill(" ".join(f"TEST{i}" for i in range(100)))
    page.locator("#save").click()
    expect(page.locator("#rows tr")).to_have_count(100)
    page.locator("#search").fill("TEST23")
    expect(page.locator("#rows tr")).to_have_count(1)
    custom_download = verify_download(page, 110)
    assert sum(row["symbol"] == "TEC.TO" for row in custom_download["quotes"]) == 1
    tec = page.locator("#cards [data-symbol='TEC.TO']")
    expect(tec.locator("strong")).to_have_text("C$43.25")
    page.set_viewport_size({"width":390,"height":844})
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "Page overflow at 390px"
    expect(page.locator(".saved-view-bar")).to_be_visible()
    expect(page.locator(".group-strength")).to_be_visible()
    assert not errors, errors
    context.close()
    print("Fixture browser checks passed (sorts, filters, chart, drawer, settings, download, CSV and cap).")


def catalyst_card_test(browser, base, shots=None):
    clock = datetime.fromisoformat(MOD_OVERNIGHT)
    overrides = {"MOD": mod_overnight_fixture()}

    def check_mod_card(card):
        news = card.locator(".security-catalyst-news")
        expect(news).to_contain_text("150 億美元")
        expect(news).to_contain_text("媒體報導 · 未確認")
        expect(news).not_to_contain_text("+55.41%")
        followup = card.locator(".security-catalyst-followup")
        expect(followup).to_contain_text("下一步觀察")
        expect(followup).to_contain_text("日期未定")
        expect(followup).to_contain_text(re.compile("協議|正式公告"))
        move = card.locator(".security-catalyst-move")
        expect(move).to_contain_text("+55.41%")
        expect(move).to_contain_text("DELAYED")

    desktop = browser.new_page(viewport={"width": 1440, "height": 900})
    desktop.clock.install(time=clock)
    offline_routes(desktop, quote_overrides=overrides, fetched_at=MOD_OVERNIGHT)
    ready(desktop, base, 90)
    desktop.locator("#search").fill("MOD")
    desktop.locator("#rows .symbol-button[data-symbol=MOD]").hover()
    popover = desktop.locator("#securityPopover")
    expect(popover).to_be_visible()
    check_mod_card(popover)
    if shots:
        popover.screenshot(path=shots / "v3-mod-followup.png", animations="disabled")
        desktop.locator("#catalysts").screenshot(path=shots / "v3-catalyst-radar.png", animations="disabled")
    desktop.close()

    touch = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    mobile = touch.new_page()
    mobile.clock.install(time=clock)
    offline_routes(mobile, quote_overrides=overrides, fetched_at=MOD_OVERNIGHT)
    ready(mobile, base, 90)
    mobile.locator("#catalystDirection").select_option("downside")
    expect(mobile.locator("#catalystBody .catalyst-column").last).to_contain_text("QNT")
    expect(mobile.locator("#catalystBody .catalyst-column").last).to_contain_text("條件式")
    mobile.locator("#catalystDirection").select_option("upside")
    expect(mobile.locator("#catalystBody .catalyst-column").last).to_contain_text("CBRS")
    mobile.locator("#search").fill("MOD")
    mobile.locator("#rows .symbol-button[data-symbol=MOD]").tap()
    profile = mobile.locator("#drawer .security-profile")
    expect(profile).to_contain_text("Modine Manufacturing")
    check_mod_card(profile)
    source = profile.locator(".security-catalyst-news a").filter(has_text="Bloomberg News")
    expect(source).to_have_attribute("href", re.compile(r"^https://news\.bloomberglaw\.com/"))
    expect(profile.locator(".security-catalyst-followup a")).to_have_attribute(
        "href", re.compile(r"^https://investors\.modexussolutions\.com/")
    )
    expect(mobile.locator("#securityPopover")).to_be_hidden()
    mobile.get_by_role("button", name="52 週", exact=True).tap()
    expect(mobile.locator("#drawerChart .drawer-chart")).to_be_visible()
    expect(mobile.locator("#drawerChart")).to_contain_text("-12.00%")
    mobile.get_by_role("button", name="5 年", exact=True).tap()
    expect(mobile.locator("#drawerChart").get_by_role("img",name="供應商週線價格走勢")).to_be_visible()
    expect(mobile.locator("#drawerChart")).to_contain_text("+88.00%")
    if shots:
        mobile.locator("#drawer").screenshot(path=shots / "v3-mobile-catalysts.png", animations="disabled")
    touch.close()
    print("MOD catalyst context, pending follow-up and delayed move checks passed on hover and 390 px touch.")


def pullback_watchlist_test(browser, base):
    context = browser.new_context(viewport={"width":1440,"height":900})
    context.add_init_script("""if (!localStorage.getItem('apex-symbols-v11')) {
        localStorage.setItem('apex-symbols-v11', JSON.stringify(['NVDA','DIS']));
    }""")
    page = context.new_page()
    page.clock.install(time=datetime.fromisoformat(FIXED))
    errors = []
    page.on("pageerror",lambda error:errors.append(str(error)))
    def adjusted(symbol, price):
        quote = fixture(symbol)
        point = dict(quote["regular"],price=price,referencePrice=80,changePercent=(price/80-1)*100)
        regular_range = dict(low=69 if symbol=="DIS" else 85,high=112 if symbol=="NVDA" else 81,currency="USD",
                             tradingDate=point["tradingDate"],quoteTimestamp=point["quoteTimestamp"])
        return dict(quote,latest=point,regular=point,regularRange=regular_range)
    def annual(early_low):
        daily = []
        today = date.fromisoformat("2026-12-03")
        for offset in range(378,0,-1):
            day = (today-timedelta(days=offset)).isoformat()
            close = 80 if day in ("2026-12-01","2026-12-02") else 100
            daily.append(dict(date=day,close=close,low=early_low if day=="2026-02-03" else close,high=110))
        return dict(currency="USD",daily=daily,splits=[])
    calls = offline_routes(page,quote_overrides={"NVDA":adjusted("NVDA",88),"DIS":adjusted("DIS",72)},
                           annual_charts={"NVDA":annual(50),"DIS":annual(70)})
    ready(page,base,2)
    panel=page.locator("#pullbackPanel")
    expect(page.locator("#pullbackStatus")).to_contain_text("日線可比 2 檔")
    expect(page.locator("#autoPullbacks")).to_be_checked()
    expect(page.locator("#pullbackRows .pullback-row")).to_have_count(2)
    assert calls.count("/api/history")==2
    selector=page.locator("#pullbackFilter")
    for signal,symbol in (("drop52","DIS"),("yearLow","DIS"),("yearHigh","NVDA")):
        chip=page.locator(f"#pullbackSignals [data-signal={signal}]")
        expect(chip.locator("strong")).to_have_text("1")
        chip.click()
        expect(panel.locator(".pullback-row")).to_have_count(1)
        expect(panel.locator(f".pullback-row button[data-symbol={symbol}]")).to_be_visible()
    selector.select_option("rebound")
    expect(panel.locator(".pullback-row")).to_have_count(1)
    nvda=panel.locator(".pullback-row").filter(has=page.locator("button[data-symbol=NVDA]"))
    for expected in ("+10.00%", "-12.00%", "4.0 成", "跌前收盤 100.00 USD", "護城河 · 待覆核"):
        expect(nvda).to_contain_text(expected)
    for choice in ("low180","low52"):
        selector.select_option(choice)
        expect(panel.locator(".pullback-row")).to_have_count(1)
        expect(panel.locator(".pullback-row button[data-symbol=DIS]")).to_be_visible()
    selector.select_option("rebound")
    nvda.get_by_role("button",name="編輯 NVDA 覆核").click()
    review=page.locator("#pullbackReview")
    review.locator("[name=date]").fill("2026-11-29")
    review.locator("[name=moat]").select_option("stable")
    review.locator("[name=low]").fill("85")
    review.locator("[name=high]").fill("95")
    review.locator("[name=source]").fill("https://example.com/filing")
    review.locator("[name=note]").fill("測試的覆核依據")
    review.get_by_role("button",name="儲存覆核").click()
    expect(nvda).to_contain_text("待重估")
    nvda.get_by_role("button",name="編輯 NVDA 覆核").click()
    review.locator("[name=date]").fill("2026-12-03")
    review.get_by_role("button",name="儲存覆核").click()
    expect(nvda).to_contain_text("覆核區間內")
    expect(nvda).to_contain_text("護城河 · 維持")
    page.reload()
    expect(page.locator("#status")).to_contain_text("Fetch ")
    expect(page.locator("#pullbackStatus")).to_contain_text("日線可比 2 檔")
    assert calls.count("/api/history")==2
    selector.select_option("all")
    expect(nvda).to_contain_text("測試的覆核依據")
    page.set_viewport_size({"width":390,"height":844})
    expect(nvda.get_by_role("button",name="編輯 NVDA 覆核")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors,errors
    context.close()
    print("Watchlist pullbacks, low filters, saved reviews, and 390 px layout passed.")


def live_test(browser, base, shots):
    desktop = browser.new_page(viewport={"width": 1440, "height": 1050})
    errors = []
    desktop.on("pageerror", lambda error: errors.append(str(error)))
    ready(desktop, base, 90)
    print(desktop.locator("#status").inner_text())
    value = verify_download(desktop, 93)
    assert value["coverage"]["with_latest"] > 0
    if shots:
        desktop.screenshot(path=shots / "v3-command-center.png", animations="disabled")
    desktop.locator("#cards [data-symbol=NVDA]").click()
    expect(desktop.locator("#drawerTitle")).to_have_text("NVDA")
    expect(desktop.locator("#drawerChart")).not_to_contain_text("Loading chart", timeout=45000)
    if shots:
        desktop.screenshot(path=shots / "v3-quick-detail.png", animations="disabled")
    desktop.keyboard.press("Escape")
    cdp = desktop.context.new_cdp_session(desktop)
    cdp.send("Network.setCacheDisabled", {"cacheDisabled": True})
    desktop.reload()
    expect(desktop.locator("#rows tr")).to_have_count(90)
    for width, height in [(3840, 2160), (2560, 1080), (1920, 1080), (1440, 900), (1024, 768), (768, 1024), (390, 844)]:
        desktop.set_viewport_size({"width":width, "height":height})
        assert desktop.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"Page overflow at {width}px"
    desktop.locator("#cards [data-symbol=NVDA]").click()
    assert int(desktop.locator("#drawer").bounding_box()["width"]) == 390
    desktop.keyboard.press("Escape")
    if shots:
        desktop.evaluate("document.activeElement.blur(); document.querySelector('#cards').scrollLeft=0; window.scrollTo(0,0)")
        desktop.mouse.move(0,0)
        desktop.screenshot(path=shots / "v3-mobile.png", animations="disabled")
    assert not errors, errors
    desktop.close()
    print("Live Windows Edge checks passed (download, responsive widths and full-width mobile drawer).")


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--base", default="http://127.0.0.1:8787/")
    args.add_argument("--channel", default="msedge", choices=("msedge", "chrome"),
                      help="Installed Chromium browser channel used by Playwright.")
    args.add_argument("--live", action="store_true")
    args.add_argument("--screenshots", type=Path)
    args = args.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel=args.channel, headless=True)
        fixture_test(browser, args.base, args.screenshots)
        catalyst_card_test(browser, args.base, args.screenshots)
        pullback_watchlist_test(browser, args.base)
        if args.live:
            live_test(browser, args.base, args.screenshots)
        browser.close()
