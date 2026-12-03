"""Exercise the Windows terminal in Edge. Run with the local Node service started."""

import argparse
import json
import re
from datetime import datetime
from pathlib import Path
from time import perf_counter
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import expect, sync_playwright


FIXED = "2026-12-03T19:30:00+00:00"
REFS = ["^GSPC", "^IXIC", "^VIX", "^VXN", "VOO", "NVDA", "USDCAD=X", "BTC-USD", "CADUSD=X"]


def fixture(symbol):
    prices = {"^GSPC": 7440, "^IXIC": 24910, "^VIX": 25, "^VXN": 32, "VOO": 681,
              "NVDA": 150, "DIS": 109, "SPMO": 115, "QQQ": 644, "CADUSD=X": .72, "BTC-USD": 52000}
    price = prices.get(symbol)
    if price is None:
        return {}
    index = symbol.startswith("^")
    fx = symbol.endswith("=X")
    crypto = symbol.endswith("-USD")
    state = "FX" if fx else "CRYPTO_24_7" if crypto else "REGULAR"
    kind = "INDEX" if index else "FX" if fx else "CRYPTO" if crypto else "US_EQUITY"
    reference = price / (1.06 if symbol == "NVDA" else .97 if symbol == "DIS" else 1.001)
    point = dict(symbol=symbol, price=price, currency="USD", session=state, source="Browser fixture",
                 sourceField="regularMarketPrice", quoteTimestamp="2026-12-03T19:29:30.000Z",
                 fetchedTimestamp="2026-12-03T19:30:00.000Z", tradingDate="2026-12-03",
                 referencePrice=reference, referenceTimestamp="2026-12-02T21:00:00.000Z",
                 referenceType="CONTINUOUS_PROVIDER_PREVIOUS_CLOSE" if fx or crypto else "PREVIOUS_REGULAR_CLOSE_PROVIDER",
                 freshnessStatus="REALTIME", validationStatus="VALID", changePercent=(price / reference - 1)*100,
                 quoteType="PROVIDER_PRICE_OBSERVATION", timestampMeaning="PROVIDER_OBSERVATION")
    return dict(symbol=symbol, currency="FX" if fx else "PTS" if index else "USD",
                quoteType="INDEX" if index else "CURRENCY" if fx else "CRYPTOCURRENCY" if crypto else "EQUITY",
                profile=dict(kind=kind, zone="UTC" if crypto else "America/New_York",
                             calendar="INDEX" if index else "FX" if fx else "24/7" if crypto else "US",
                             supportsExtended=kind == "US_EQUITY", supportsOvernight=kind == "US_EQUITY"),
                currentSession=state, currentSessionStatus="REALTIME", latest=point,
                regular=point if state == "REGULAR" else None, dayLow=price*.98, dayHigh=price*1.02)


def offline_routes(page):
    calls = []
    series = dict(points=[140, 145, 144, 150], trend=7.14,
                  start="2026-12-03T14:30:00.000Z", end="2026-12-03T19:25:00.000Z")

    def handle(route):
        url = urlparse(route.request.url)
        params = parse_qs(url.query)
        syms = params.get("symbols", [""])[0].split(",")
        calls.append(url.path)
        if url.path == "/api/quotes":
            if params.get("references") == ["1"]:
                syms = list(dict.fromkeys(syms + REFS))
            values = {s: fixture(s) for s in syms}
            result = dict(version="3.0.0", quotes=values, fetchedAt="2026-12-03T19:30:00.000Z",
                          provider=dict(status="AVAILABLE", paused=False), warning="",
                          coverage=dict(requested=len(syms), returned=sum(bool(x) for x in values.values()),
                                        currentSession=sum(bool(x) for x in values.values())))
        elif url.path == "/api/details":
            result = {"details": {s: {"chart": series} for s in syms}}
        elif url.path == "/api/history":
            result = {"chart": series}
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


def fixture_test(browser, base):
    context = browser.new_context(viewport={"width": 1440, "height": 900})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.clock.install(time=datetime.fromisoformat(FIXED))
    calls = offline_routes(page)
    ready(page, base, 90)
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
    assert calls.count("/api/quotes") == 1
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
    expect(page.locator("#rows tr")).to_have_count(14)
    page.locator("#groupFilter").select_option("all")
    quotes_before = calls.count("/api/quotes")
    page.locator("#heatmap [data-symbol=NVDA]").click()
    expect(page.locator("#drawer")).to_be_visible()
    expect(page.locator("#drawerTitle")).to_have_text("NVDA")
    expect(page.locator(".drawer-chart")).to_be_visible()
    page.locator('[data-chart="1M"]').click()
    expect(page.locator(".drawer-chart")).to_be_visible()
    assert "/api/details" in calls and "/api/history" in calls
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
        "buffer":json.dumps({"version":1,"theme":"platinum","groups":[{"id":"local","name":"<b>Safe label</b>","symbols":["NVDA"]}]}).encode()})
    expect(page.locator("#settingsStatus")).to_contain_text("Import saved")
    expect(page.locator('#settingsBody [data-group-name="local"]')).to_have_value("<b>Safe label</b>")
    page.locator("#doneSettings").click()
    expect(page.locator("#groupFilter option[value=local]")).to_have_text("<b>Safe label</b>")
    page.locator("#quickFilter").select_option("all")
    page.locator("#search").fill("NVDA")
    downloaded = verify_download(page, 93)
    assert downloaded["quotes"][0]["symbol"] == "^VIX"
    assert downloaded["quotes"][4]["symbol"] == "TEC.TO" and downloaded["quotes"][4]["latest"] is None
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
    assert len(verify_download(page, 109)["quotes"]) == 109
    assert not errors, errors
    context.close()
    print("Fixture browser checks passed (sorts, filters, chart, drawer, settings, download, CSV and cap).")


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
    args.add_argument("--live", action="store_true")
    args.add_argument("--screenshots", type=Path)
    args = args.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="msedge", headless=True)
        fixture_test(browser, args.base)
        if args.live:
            live_test(browser, args.base, args.screenshots)
        browser.close()
