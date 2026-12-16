# AUREUS APEX v3.0 — Sovereign Flagship Command Center

帝金旗艦指揮中心 · See What Matters. Understand the Market. Stay Ahead.

A local Windows market dashboard with a shared quote snapshot, rule-based market intelligence, and V10.1 downloads. It keeps the original 90-symbol watchlist, all 13 legacy sortable columns, CSV import, browser quote cache, diagnostics, and the existing Node market-data engine. The default endpoint is `127.0.0.1:8787`. The upgrade adds no paid APIs, cloud services, or runtime dependencies.

The [v3.0 candidate notes](docs/V3_FLAGSHIP.md) list release gates, scoring and alert rules, verification, and rollback. Install the candidate only from `feature/v3.0-sovereign-flagship` while the release gates are pending.

## Run on Windows

Node.js 22 or later is required. Stop an older server with `Ctrl+C`, then either run `OPEN_AUREUS_APEX.bat` or:

```powershell
cd $HOME\PineTree-AUREUS-APEX
git pull --ff-only
npm.cmd install
npm.cmd start
```

Open <http://127.0.0.1:8787/>. The BAT checks Git and Node, installs missing dependencies, prevents a duplicate listener on port 8787, waits for `/api/health`, and opens the browser. It does not change Defender or PowerShell policy.

## Using the terminal

- **Market overview** shows the Eastern session clock, benchmark cards, VIX observation band, and current export readiness.
- **Smart summary, breadth, movers and heatmap** use the selected comparison session. Coverage belongs to the watchlist. Historical leaderboards identify their session and date.
- **Priority queue** shows information priority and individual score explanations. Use **Data Issues** for missing or suspect quotes. **Core Watch** is a personal observation tag.
- **Watchlist** combines text, group, and quick filters. Open a symbol, row, or heatmap tile for session prices, quote provenance, events, benchmarks, and on-demand historical charts.
- **Settings** offers five themes, four dashboards, Focus Mode, widget ordering, column presets and pins, groups, alert rules, and history retention. Browser notifications require browser permission. Local high-alert sound is off by default.
- **Event radar** displays Yahoo earnings estimates and available dividend payment dates with their confidence. To supply confirmed dates or verified 52-week ranges, use **Settings → Sourced events & verified ranges**. The evidence format and data limitations are in the [candidate notes](docs/V3_FLAGSHIP.md).
- **催化劑雷達**整理自選清單的 14 日消息與日曆，並將行情異動、公司公告、媒體報導和估計日期分開標示。代號情報卡顯示最近一筆及下一筆事件，點擊詳情可讀來源。使用「新增或管理本機消息」保存有來源的筆記。
- **波動候選**使用已驗證的當前時段報價。絕對漲跌達 8% 可顯示方向，近期重大事件或未來一週的重大日程可將門檻降至 3%。附條件的已公告事件可提前標為「條件式」，未得到價格訊號或適用條件的事件顯示雙向波動。百分比是觀察值。
- **選用 SEC 申報**在本機忽略追蹤的 .env 設定 AUREUS_SEC_USER_AGENT，值為應用名稱及真實聯絡電郵。服務以該聯絡資料作為 User-Agent 分批讀取公共 EDGAR，不需要 API 金鑰。涵蓋可對應發行人的指定 8-K 和定期申報。媒體消息由隨附事件或本機筆記補充。[SEC 公平存取規則](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data)

## Individual price email reminders

The Windows service can email you when a US or Canadian equity or ETF gains **more than** your threshold during the regular session. The calculation uses the validated change from the previous regular close. An equal return, an invalid baseline, or a stale or extended-hours quote does not trigger the rule. An already-triggering quote on the first check can send the daily reminder. Confirmed provider delays are labelled in the email.

1. After updating the code, run `npm.cmd install` once to install the pinned Nodemailer dependency. The local launcher and port stay the same.
2. Set the five `AUREUS_ALERT_*` fields shown in [.env.example](.env.example) in your local `.env`. Use a mailbox and SMTP credential you control. Use port 587 for STARTTLS or port 465 for implicit TLS. For Gmail, use `smtp.gmail.com` and a Google app password if your account permits app passwords.
3. Create the rule and verify your mailbox. Replace the example with your ticker and percentage.

```powershell
npm.cmd run price-alerts -- add NVDA 5
npm.cmd run price-alerts -- list
npm.cmd run price-alerts -- verify
```

`npm.cmd run price-alerts -- test-mail` sends one test message on demand. To stop the example rule, use `npm.cmd run price-alerts -- remove NVDA`. Rules reload on the next scan without restarting the dashboard. Restart `npm.cmd start` after editing SMTP settings. The **Alert center → Price email reminders** badge shows the service state without exposing your rules, SMTP credential or email address.

The service checks roughly once per minute during the regular session while Windows is awake. It continues when the browser closes. Up to 20 rules are stored under `%LOCALAPPDATA%\AUREUS APEX\price-alerts`, separate from Git and browser settings. The email sends through your configured provider. SMTP limits and delivery remain subject to your mailbox provider. A per-day delivery marker is recorded before sending. If delivery is uncertain, the service reports that status and preserves the marker to avoid a second send for the same symbol and trading date.

## Integrity model

- Every selected observation carries quote time, fetch time, trading date, session, provider field, venue, delay, reference, validation, and freshness metadata.
- Quote time is never replaced by fetch/display time.
- Latest Price is the newest timestamped candidate that passes price, timestamp, asset, and session validation—not the largest number and not a `marketState` guess.
- Regular, pre-market, after-hours, and overnight changes use explicit reference rules. If the reference cannot be verified, change is `N/A`.
- Yahoo `fullday*` values are diagnostic-only because live evidence showed inconsistent implied baselines and no independent timestamp.
- An older snapshot cannot overwrite a newer accepted observation.
- Diagnostics expose accepted/rejected candidates and sanitized raw quote fields. Cookies, crumbs, and credentials are excluded.

## Providers

Yahoo Finance through `yahoo-finance2` 4.0.6 is the default unofficial local provider. The service batches requests, deduplicates concurrent refreshes, times out, backs off on 429, opens a circuit after repeated failures, and uses a bounded cache. Provider labels and delay flags are preserved; `REALTIME` is not claimed when the evidence conflicts.

Optional Alpaca credentials may be placed only in a local `.env`/environment as `APCA_API_KEY_ID` and `APCA_API_SECRET_KEY`. The free overnight path is treated as a delayed trade/indicative quote capability, not paid real-time BOATS. No key is required for normal operation.

The former unofficial Yahoo WebSocket experiment is disabled by default. Set `AUREUS_ENABLE_UNOFFICIAL_STREAM=1` only for diagnostics; a generic extended-hours tick is rejected as overnight unless the message explicitly identifies BOATS.

## Commands

```powershell
npm.cmd test
npm.cmd run audit:groups
python scripts\test_terminal_ui.py --offline
npm.cmd run audit:watchlist
npm.cmd run validate:live -- --out artifacts\live-validation.json
python scripts\test_terminal_ui.py --live --screenshots artifacts
```

`npm test` verifies server startup and browser module imports without opening a port. For the offline UI suite, install Microsoft Edge and run `python -m pip install playwright==1.65.2`. The suite renders the server's static responses with fixture quotes. It requires no running service or API keys. GitHub Actions runs these checks on pull requests targeting `main`, merge queue candidates, and pushes to `main` and `feature/v3.0-sovereign-flagship`.

`validate:live` compares Yahoo Quote with Chart metadata within 120 seconds for regular observations. During extended and overnight sessions it compares the validated observation with the matching one-minute chart bar's price range. This tests Yahoo endpoint consistency. Python is unnecessary for running the dashboard.

## API

- `GET /api/health`
- `GET /api/quotes?symbols=NVDA,TSLA`
- `GET /api/details?symbols=NVDA`
- `GET /api/history?symbols=NVDA&range=3M`
- `GET /api/diagnostics?symbols=NVDA,TSLA`
- `GET /api/diagnostics.csv?symbols=NVDA,TSLA`
- `GET /api/export/market-prices.json?symbols=NVDA,VOO&references=1`

## Reports

- [Root cause analysis](docs/ROOT_CAUSE_ANALYSIS.md)
- [Provider capability matrix](docs/PROVIDER_CAPABILITY_MATRIX.md)
- [Change percentage audit](docs/CHANGE_PERCENTAGE_AUDIT.md)
- [Overnight verification](docs/OVERNIGHT_VERIFICATION.md)
- [Test report](docs/TEST_REPORT.md)
- [Operations and rollback](docs/OPERATIONS.md)
- [Release status](docs/RELEASE_STATUS.md)

The v3.0 candidate release decision is recorded separately from historical v2.0 reports. See [v3.0 release gates](docs/V3_FLAGSHIP.md#release-gates).

## One-click export for AUREUS APEX V10.1

Click **Download AUREUS V10.1** next to Refresh. The download shares the in-flight refresh or invokes the normal cached refresh path, then uses the same schema builder as the server endpoint. It includes up to 100 watchlist symbols in original order plus supplemental market references, including `TEC.TO`. Filters, sort order, and hidden columns have no effect on export scope. Unknown prices remain null. The filename is `AUREUS_APEX_Market_Prices_YYYY-MM-DD_HHMMSS_ET.json`.

Schema `aureus_apex_market_snapshot` version `1.0` preserves the existing quote, session, timestamp, baseline, validation, FX, provenance, and coverage fields. The optional `intelligence` object contains rule-derived information and readiness. You can download `READY WITH WARNINGS` and `INCOMPLETE` snapshots. Upload the JSON to the research project with the Holdings Report CSV and Activities Export CSV. Holdings, activities, broker credentials, and order details stay outside the dashboard.

## v2.0.1 Missing quote repair

Repeated snapshot merges retain continuous FX and crypto observations instead of discarding them when no equity session slot exists. FX and crypto use the provider previous-close reference when present; its exact time is unknown. VIX/VXN have a distinct 4:15 PM regular index closing window on ordinary sessions. Missing or wrong-date regular equity/index observations trigger bounded Yahoo Chart recovery (six symbols per refresh, five-minute per-symbol cooldown, backoff on rate limit). Chart recovery uses a valid timestamped provider observation or the final completed regular 5-minute bar, explicitly labelled as a bar with its start timestamp; it is not guaranteed to equal the official closing auction price. Retained regular references must match the expected trading date. Export preserves observation type and timestamp meaning. All prior watchlist and V10.1 download functions remain. Tests are fixture-based; live Windows Chart recovery and provider coverage remain unverified. No new dependency or paid provider.
