# PineTree AUREUS APEX | Extended Hours Monitor v1.3.2

A personal market watchlist for Toronto / New York time. No trading or order placement.

## v1.3.2 Yahoo rate-limit recovery

A Yahoo 429 response triggers a best-effort 30-minute pause (per Worker instance/cache location). Existing valid cached quotes remain visible. No proxy rotation or rate-limit bypass. Yahoo might continue refusing cloud requests.

Optional Alpaca Basic feed: if eligible for a free paper account, generate the paper API credentials at https://app.alpaca.markets/. In Cloudflare Worker Settings > Variables and Secrets, create three Secret bindings: APCA_API_KEY_ID, APCA_API_SECRET_KEY, APEX_ACCESS_PASS (your own strong random dashboard password, distinct from both provider credentials). Deploy. On the dashboard click Alpaca access and enter only the personal dashboard password. The front end sends it only to the configured owner's workers.dev host, and stores it in sessionStorage; the Worker never returns provider secrets. The protected endpoint uses Alpaca IEX snapshots and eligible delayed overnight trades for US symbols only; it is not consolidated exchange coverage. The data feed is read-only in this app. Use only as authorized by the provider. Yahoo remains the source for non-US symbols, indices, metadata, and details; unavailable values remain blank. Alpaca snapshot daily bars are not exact regular close trades, so regular comparison columns can be blank. No paid feed is requested. No real account trading or deposit is needed. Do not publish credentials or share the personal password. Actual deployment and provider access require verification in the owner's account.

## Cloud Edition v1.3 — free plan only (recommended)

1. Sign in to https://dash.cloudflare.com/ and keep Workers Free. Do not select Workers Paid or buy a domain.
2. Open Workers & Pages > Create application > Import a repository (or Connect GitHub). Authorize Cloudflare to access WindTL/PineTree-AUREUS-APEX only.
3. Select the main production branch. Worker name: pinetree-aureus-apex (must match wrangler.jsonc). Root directory: repository root. Build command: leave blank. Deploy command: npx wrangler deploy.
4. Deploy and open the workers.dev URL actually shown in the Cloudflare dashboard. The Worker serves the existing HTML and API at the same origin; no desktop application is needed.
5. Verify the deployed URL with /api/health and /api/quotes?symbols=NVDA,VOO. Health only confirms the code is deployed; the quotes response must contain valid timestamped prices.
6. Optionally use the existing GitHub Pages website: expand Watchlist & data connection, paste the actual Worker HTTPS home address, and Save connection. Each browser saves its own endpoint.

Free-only design: no paid bindings, no purchased domain, no scheduled invocations, no billing upgrade code. The Worker handles up to eight symbols per request; browser refresh defaults to five minutes; per-symbol data is cached five minutes, errors back off two minutes, and historical data is retained on a best-effort basis (Cloudflare cache is evictable). A 92-symbol request including summary indices uses 12 Worker calls per refresh. Upstream Yahoo limits are independent of Cloudflare. The Worker is publicly reachable and is not authenticated; use only public symbols, not private holdings, and keep it within the free plan. CORS is not access control.

Cloud uses Yahoo's unofficial 1-day chart with 1-minute bars and extended-hours enabled, subject to Yahoo's terms and availability. Bar timestamps are interval starts, not exact trade timestamps. Latest Price uses the newest valid regular quote or bar. Overnight ATS is not guaranteed; the cloud adapter does not yet connect Alpaca. Dividend/earnings dates aren't supplied by the chart API and remain blank; dividend history is available on demand if the provider returns it. No secrets are needed or stored. Do not paste account credentials into GitHub or the app. Do not treat this as an execution feed.

Cloudflare authorization and deployment must be done in the account. Deployment, live Yahoo access from Cloudflare, browser compatibility, and full provider coverage are NOT verified. Mock checks passed for chart conversion, front-end batching, watchlist, column count and latest selection. Local Windows version is retained as backup.

Official docs: https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/ and https://developers.cloudflare.com/workers/platform/limits/

## Start on Windows (recommended for live data)

1. Install Node.js 22 or later from https://nodejs.org/ (LTS recommended).
2. Download this repository using Code > Download ZIP and extract it, or clone it with Git.
3. Double-click START_WINDOWS.bat. It installs the pinned dependency on first launch, starts the loopback-only quote service and opens the browser.
4. Open http://127.0.0.1:8787/ if the browser did not open. Keep the console running. Ctrl+C stops the service.

On Windows PowerShell use npm.cmd install and npm.cmd start in the repository folder. For an existing clone, stop the running service (Ctrl+C), run git pull, then npm.cmd start. No new dependencies were added in v1.1.

The local server uses yahoo-finance2 (unofficial Yahoo Finance client) for personal-use quote retrieval. Review Yahoo's data terms and use only as permitted. No quote data is committed to this public repo. No account password, cookies, brokerage access or trading functionality is requested.

## GitHub Pages (interface only unless connected to Worker)

Open https://github.com/WindTL/PineTree-AUREUS-APEX/settings/pages
Select Deploy from a branch > main > /(root) > Save.
Once deployed, the intended address is https://windtl.github.io/PineTree-AUREUS-APEX/

GitHub Pages is static. It does not run server.mjs. The hosted interface manages the local browser watchlist; live data requires a deployed compatible HTTPS backend implementing GET /api/quotes?symbols=NVDA,VOO and allowing the Pages origin. The v1.3 Worker supports this after deployment. The supplied local server deliberately listens only on 127.0.0.1 and does not allow cross-origin requests. Do not expose it directly to the internet or place API secrets in Pages or GitHub. Cloud deployment configuration is provided; no account deployment or authentication has been performed.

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
