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
