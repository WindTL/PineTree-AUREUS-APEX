# PineTree AUREUS APEX | Extended Hours Monitor v1.2

A personal market watchlist for Toronto / New York time. No trading or order placement.

## Start on Windows (recommended for live data)

1. Install Node.js 22 or later from https://nodejs.org/ (LTS recommended).
2. Download this repository using Code > Download ZIP and extract it, or clone it with Git.
3. Double-click START_WINDOWS.bat. It installs the pinned dependency on first launch, starts the loopback-only quote service and opens the browser.
4. Open http://127.0.0.1:8787/ if the browser did not open. Keep the console running. Ctrl+C stops the service.

On Windows PowerShell use npm.cmd install and npm.cmd start in the repository folder. For an existing clone, stop the running service (Ctrl+C), run git pull, then npm.cmd start. No new dependencies were added in v1.1.

The local server uses yahoo-finance2 (unofficial Yahoo Finance client) for personal-use quote retrieval. Review Yahoo's data terms and use only as permitted. No quote data is committed to this public repo. No account password, cookies, brokerage access or trading functionality is requested.

## GitHub Pages (interface only)

Open https://github.com/WindTL/PineTree-AUREUS-APEX/settings/pages
Select Deploy from a branch > main > /(root) > Save.
Once deployed, the intended address is https://windtl.github.io/PineTree-AUREUS-APEX/

GitHub Pages is static. It does not run server.mjs. The hosted interface can show the screenshot example and manage the local browser watchlist; live data requires an authorized private HTTPS backend implementing GET /api/quotes?symbols=NVDA,VOO and allowing the Pages origin. The supplied local server deliberately listens only on 127.0.0.1 and does not allow cross-origin requests. Do not expose it directly to the internet or place API secrets in Pages or GitHub. Remote deployment and authentication are not configured.

## Sessions and quote accuracy

All timestamps use Eastern time, including daylight saving. Normal US equity sessions: 04:00–09:30 pre-market, 09:30–16:00 regular, 16:00–20:00 after-hours, 20:00–04:00 overnight (Sunday evening through Friday morning). Holiday and early close schedules vary. The session clock is indicative, not an exchange calendar.

- Each quote displays its own provider timestamp; older quotes are marked historical / older.
- Yahoo sometimes reports overnight quotes using postMarket fields and PREPRE market state. We only classify as overnight when an eligible US stock/ETF has a valid timestamp in the overnight window AND an explicit overnight field or PREPRE evidence. Otherwise missing means missing, never zero.
- If Yahoo overwrites a prior after-hours field, the local process retains previously observed session quotes in memory (not durable history). It cannot reconstruct an unobserved price.
- Extended % uses matching regular close when verified or the provider's pre-market %; uncertain baselines are blank.
- Canadian ETFs, indices and currency pairs are not US overnight ATS securities. Exchange-specific coverage and data delays vary.
- VIX warning uses strictly greater than 25. This is an informational warning, not a buy or sell signal.

## Optional overnight data provider

Alpaca documents the free overnight feed as 15-minute delayed for latest trades and the BOATS feed for eligible paid plans. It is optional and no credentials are required to launch Yahoo mode. If eligible and authorized to use the API, set the following environment variables privately in a PowerShell session before npm start:
```powershell
$env:APCA_API_KEY_ID = "YOUR_KEY"
$env:APCA_API_SECRET_KEY = "YOUR_SECRET"
$env:ALPACA_OVERNIGHT_FEED = "overnight"
npm start
```
Use boats only if your subscription supports it. Prefer an authorized market-data-only credential if available; never publish keys. The service requests market data only. Provider documentation: https://docs.alpaca.markets/us/docs/245-trading-for-trading-api

## Watchlist

Defaults contain all 90 symbols, in original order, from the user's Yahoo CSV export. Only ticker symbols were committed; other CSV fields were not published. Existing browser-specific custom additions migrate once (up to 100 symbols). The index summary cards request additional indices separately where the request cap permits. They are not verified as your actual holdings. Add/remove symbols under Watchlist & data connection or use Yahoo's Download button to import a CSV with a Symbol or Ticker header. No direct login or private watchlist access. Browser settings are local to that browser/origin.

## v1.1 table
In v1.1 all 17 headers sorted both directions, with missing values last. Original order resets sorting. Day Range sorts by (high/low - 1); Day Chart sorts by first-to-last bar return. Day Chart and Div/Share use on-demand detail requests: click Load on an individual row or Load charts & dividends for the filtered watchlist. Chart shows latest available exchange-local date of actual 5-minute bars; distribution is the latest historical cash dividend event within roughly one year (ex-date), not the annual rate or a guaranteed future payment. Payment and earnings dates are quote provider fields. 90-symbol detail loading can be slow; provider throttling can leave blanks. Quote requests use batches of 25, details use batches of 4 in the browser. Local service must be restarted after updating; static Pages still requires a compatible HTTPS backend for live quotes and details.

## v1.2 Unified Latest Price
The 13-column table combines pre-market, after-hours and overnight into Latest Price and Latest Chg %. The newest valid timestamp wins, including regular quotes, and timestamped Yahoo extended fields with uncertain session classification. The extended change compares against the displayed regular price; when regular is newest, it shows the provider regular day change. Source and quote timestamp remain visible. The browser retains previously retrieved valid quotes across refreshes and restarts; saved quotes are historical, not guaranteed current. No new dependencies or remote service deployment. All 90 default symbols and sorting retained.

Mock checks passed for newest extended selection, regular fallback, percentage baseline, unclassified extended data, invalid timestamp exclusion, cache retention, 90-symbol list, 13 columns, sorting and rendering. Live provider connectivity remains unverified.

## Validation

v1.1 mocked checks passed: 90-symbol defaults plus custom migration, 17 headers, numeric ascending/descending, missing last in both directions, chart return sort, day range, quote metadata and latest chart date. Initial checks: dashboard script parsed in a JS runtime; normalization tests passed for a screenshot after-hours quote, early close, Friday overnight exclusion, Sunday overnight window, and Canadian ETF exclusion. Live Yahoo and Alpaca retrieval, installed dependency runtime, GitHub Pages deployment, and device/browser testing have not been verified. Do not use this monitor as an execution-price source until independently validated.

References:
- https://github.com/gadicc/yahoo-finance2/issues/993
- https://www.npmjs.com/package/yahoo-finance2
- https://docs.alpaca.markets/us/docs/245-trading-for-trading-api
