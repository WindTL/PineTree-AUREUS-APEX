# Root Cause Analysis

Audit base: v1.2.4 commit `7e72c33`. Audit date: 2026-11-30 ET.

## Overnight price

The failure was not one missing `if` statement. v1.2.4 combined four unsupported assumptions:

1. REST fields such as `overnightMarketPrice` were requested but not proven to exist in the authenticated response. During the audit, Yahoo Quote, QuoteSummary, and Chart returned regular/pre/post fields but no usable BOATS observation. Chart exposed pre/regular/post trading periods, not an overnight period.
2. `night-stream.mjs` accepted Yahoo stream messages with generic `marketHours === 3` as overnight. That value identifies extended trading, not a proven BOATS venue. A connected socket or received message therefore did not establish overnight coverage.
3. The engine used `marketState` and field priority as proxies for chronology. Field names without valid quote timestamps cannot establish the newest trade.
4. The UI could show a Friday after-hours value with a current fetch/display time. That made a historical quote look freshly updated even though the actual quote timestamp had not advanced.

v2 rejects missing/future/session-inconsistent timestamps, requires explicit venue evidence before a stream tick is treated as BOATS, and exposes `NO_QUOTE`, `HISTORICAL`, or `SESSION_NOT_SUPPORTED` instead of inventing coverage.

## Change percentage

v1.2.4 did not retain `regularMarketPreviousClose` as an authoritative reference. The browser recomputed an extended-hours percent against the displayed regular price while regular percent came from the provider. Price, percentage, and reference could therefore come from different snapshots or definitions.

A synchronized live capture at about 09:58 ET reproduced the discrepancy:

| Symbol | Regular price | Previous regular close | Independently calculated regular % | Yahoo `fulldayChangePercent` |
|---|---:|---:|---:|---:|
| AAOI | 42.985 | 40.90 | 5.10% | 10.318746% |
| LUNR | 10.995 | 10.00 | 9.95% | 9.299774% |

`fulldayPrice` matched the regular price in these responses but had no `fulldayTime`; its change and percent could imply a different baseline. The values are therefore not safely interchangeable with regular day change. v2 retains them only as raw diagnostic evidence.

## Corrective architecture

`YahooProvider` collects raw observations. `unified-price-engine.mjs` normalizes and validates candidates, `market-time.mjs` determines sessions/trading dates, the reference stage computes change independently, and the server merges only chronologically newer snapshots. The dashboard consumes the server's unified result and never recomputes a second definition.

Relevant implementation files:

- `lib/yahoo-provider.mjs`
- `lib/alpaca-provider.mjs`
- `lib/market-time.mjs`
- `lib/unified-price-engine.mjs`
- `server.mjs`
- `night-stream.mjs`

## Remaining limitation

No free, documented, entitlement-backed source of real-time BOATS trades was demonstrated. v2 therefore does not claim that overnight is fixed. The live overnight gate remains pending until a timestamped observation is captured during an eligible overnight session and its source/venue is verified.
