# Test Report — 2026-11-30

## Automated regression

`npm test`: 23 tests passed, 0 failed.

Covered scenarios include regular/pre-market/after-hours/overnight, Sunday evening, midnight rollover, US and Canadian holidays, early close, DST, weekend, crypto 24/7, FX, index handling, missing/invalid/future/stale timestamps, AAOI/LUNR reference reconstruction, change mismatch, split/dividend fixtures, old-snapshot protection, request timeout, HTTP 429 backoff, circuit breaking, explicit BOATS venue enforcement, CSV import, 90-symbol preservation, 13 bidirectional sorts, and BAT compatibility.

`npm run audit:watchlist`: exactly 90 unique default symbols and 13 columns.

Node syntax checks passed for server/provider/engine modules and the inline dashboard script.

## Live regular-session evidence

At 2026-11-30 10:18 ET, the 18 priority symbols were requested from Yahoo Quote and compared with Yahoo Chart only when their timestamps differed by no more than 120 seconds. All 18 comparisons were within 0.10% price and 0.10 percentage-point change tolerances. The detailed result is `artifacts/live-regular-2026-11-30.json`.

This is same-vendor endpoint consistency evidence, not independent consolidated-tape certification. Yahoo responses that combined a real-time source label with `exchangeDataDelayedBy=15` were conservatively marked `DELAYED`.

The Windows service was also run on loopback test port 8788. A full 90-symbol request returned 90 normalized entries, the health endpoint responded, and the UI rendered 90 rows. A later browser refresh correctly exposed transient provider misses rather than claiming 90/90 current-session coverage.

## Browser QA

The dashboard rendered five top cards and 90 table rows, sorted Latest Price in both directions, expanded diagnostics, and produced no browser console errors. The diagnostics displayed provider status, quote coverage, missing/stale counts, rate limit state, WebSocket state, response time, and per-symbol data quality.

## Unexecuted live gates

- Extended hours: pending because the audit window was regular session.
- Overnight: pending because the audit window was not overnight and no entitlement-backed real-time BOATS feed was demonstrated.
- End-to-end launch of the BAT on port 8787: not executed because the user's v1.2.4 service was already running there. The v2 Node runtime and health path were tested on 8788; BAT syntax/logic was inspected.
