# AUREUS APEX v2.0 — Market Data Integrity & Unified Price Engine

A local Windows market dashboard that prefers an honest `N/A` over an unverified price. The service binds to `127.0.0.1`, uses no paid API or cloud runtime, and keeps the original 90-symbol watchlist and 13 sortable columns.

## Run on Windows

Node.js 22 or later is required. Stop an older server with `Ctrl+C`, then either run `OPEN_AUREUS_APEX.bat` or:

```powershell
cd $HOME\PineTree-AUREUS-APEX
git pull --ff-only
npm.cmd install
npm.cmd start
```

Open <http://127.0.0.1:8787/>. The BAT checks Git and Node, installs missing dependencies, prevents a duplicate listener on port 8787, waits for `/api/health`, and opens the browser. It does not change Defender or PowerShell policy.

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
npm.cmd run audit:watchlist
npm.cmd run validate:live -- --out artifacts\live-validation.json
```

`validate:live` compares Yahoo Quote and Chart only when timestamps are within 120 seconds. It proves endpoint consistency, not independent exchange accuracy.

## API

- `GET /api/health`
- `GET /api/quotes?symbols=NVDA,TSLA`
- `GET /api/details?symbol=NVDA`
- `GET /api/diagnostics?symbols=NVDA,TSLA`
- `GET /api/diagnostics.csv?symbols=NVDA,TSLA`

## Reports

- [Root cause analysis](docs/ROOT_CAUSE_ANALYSIS.md)
- [Provider capability matrix](docs/PROVIDER_CAPABILITY_MATRIX.md)
- [Change percentage audit](docs/CHANGE_PERCENTAGE_AUDIT.md)
- [Overnight verification](docs/OVERNIGHT_VERIFICATION.md)
- [Test report](docs/TEST_REPORT.md)
- [Operations and rollback](docs/OPERATIONS.md)
- [Release status](docs/RELEASE_STATUS.md)

This branch is not release-ready until extended-hours and overnight live gates are observed in their actual sessions. Do not merge it to `main` solely because unit tests pass.

## One-click export for AUREUS APEX V10.1

Click **Download AUREUS V10.1** next to Refresh quotes. The local server runs its normal refresh path (including the existing 25-second cache, provider backoff, and request deduplication), then downloads one timestamped `AUREUS_APEX_Market_Prices_YYYY-MM-DD_HHMMSS_ET.json` file. Upload that file to the investment research project with today's holdings and activities. The export includes every requested watchlist symbol in original order, plus dashboard reference indices and USDCAD=X within the 100-symbol service cap; it ignores table filters and sort order. Missing symbols remain in the output with null values. Quote, fetch, and export timestamps are separate. Includes regular/pre/post/overnight/latest observations, reference price, percentage changes, provider metadata, export-time freshness checks, FX direction, and coverage. MIC stays null when unknown. Export does not guarantee a fresh trade or independently verified price; cached and historical data remain explicitly identifiable. No portfolio, order, or credential data is included. The file is a schema-aligned market-data input, not a validated trade recommendation. Endpoint: `/api/export/market-prices.json?symbols=NVDA,VOO,USDCAD=X`. Tests: `npm.cmd test` (includes `test/market-snapshot.test.mjs`). No additional dependency or BAT change is needed. Live Windows/browser download requires user verification.

## v2.0.1 Missing quote repair

Repeated snapshot merges retain continuous FX and crypto observations instead of discarding them when no equity session slot exists. FX and crypto use the provider previous-close reference when present; its exact time is unknown. VIX/VXN have a distinct 4:15 PM regular index closing window on ordinary sessions. Missing or wrong-date regular equity/index observations trigger bounded Yahoo Chart recovery (six symbols per refresh, five-minute per-symbol cooldown, backoff on rate limit). Chart recovery uses a valid timestamped provider observation or the final completed regular 5-minute bar, explicitly labelled as a bar with its start timestamp; it is not guaranteed to equal the official closing auction price. Retained regular references must match the expected trading date. Export preserves observation type and timestamp meaning. All prior watchlist and V10.1 download functions remain. Tests are fixture-based; live Windows Chart recovery and provider coverage remain unverified. No new dependency or paid provider.
