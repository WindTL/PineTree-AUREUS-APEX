# Overnight Data Verification Report

Status on 2026-11-30: `LIVE_OVERNIGHT_DATA_PASS = PENDING`.

## What was verified

- Yahoo authenticated Quote requests explicitly included `overnightMarket*`, `extendedMarket*`, and `fullday*` candidates.
- Yahoo QuoteSummary and Chart were inspected for the priority symbols.
- `yahoo-finance2` 4.0.6 schema/source and release history were inspected for field transformation/removal.
- The former Yahoo WebSocket path was audited. Connection success and generic extended-hours messages are not BOATS evidence.
- Blue Ocean and Alpaca documented capabilities were researched.

## What was not verified

The audit occurred during the regular market session. No current, eligible, explicitly sourced BOATS trade was captured. The historical NVDA values supplied in the issue description were never inserted into production data or used as current quotes.

Yahoo's public/unofficial endpoints did not demonstrate the same BOATS value visible on the quote page. Blue Ocean does not provide an established direct free retail API. Alpaca's free overnight trade feed is documented as 15-minute delayed, while the real-time free output is an indicative quote rather than an executed trade. Those facts prevent a truthful real-time overnight pass.

## Required pass procedure

During 20:00–04:00 America/New_York on a valid US trading night:

1. Run `npm.cmd run validate:live -- --out artifacts\live-overnight.json`.
2. Confirm the symbol is eligible for overnight trading and the venue/source field is explicit.
3. Confirm quote timestamp is inside the current overnight trading date and is newer than the regular/after-hours observations.
4. Confirm reference is the most recent completed regular close.
5. Cross-check the same timestamp/price definition against a documented provider or visible Yahoo page, recording any refresh-time difference.
6. Require at least one accepted current-session update; connection or HTTP status alone is insufficient.

Until those conditions are met the dashboard must show historical/no-current-overnight status, not “updated now.”
