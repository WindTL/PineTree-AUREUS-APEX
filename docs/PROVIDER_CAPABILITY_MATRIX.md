# Market Data Provider Capability Matrix

| Source | Regular | Pre/Post | Overnight/BOATS | Timestamp | Change/reference semantics | Decision |
|---|---|---|---|---|---|---|
| Yahoo Quote through `yahoo-finance2` | Yes; delay flag varies by instrument | Often available | Candidate fields requested, but no reliable BOATS value observed | Regular/pre/post timestamps available | `regularMarketPreviousClose` usable for regular; `fullday*` proved ambiguous | Primary unofficial source with strict validation |
| Yahoo QuoteSummary `price` | Regular/pre/post schema | Sometimes | Current library schema has no verified overnight field | Field-dependent | No stronger semantics than Quote | Diagnostics only; no parallel polling |
| Yahoo Chart | Regular bars and session windows | `includePrePost` bars | No overnight trading period observed | Actual bar/meta timestamps | `previousClose` usable for synchronized cross-check | Cross-validation and history |
| Yahoo WebSocket | Timestamped stream ticks | Extended marker possible | Generic extended marker is not BOATS proof | Message timestamp | Reference not supplied | Disabled by default; explicit BOATS venue required |
| Yahoo Watchlist/page | Human-visible labelled data | Visible when available | Page may display “BOATS Real Time Price” | Visible in UI | Field mapping is undocumented and may differ from APIs | Human comparison only; no scraping or access-control bypass |
| Blue Ocean ATS direct | BOATS venue, 20:00–04:00 ET Sun–Thu | N/A | Authoritative venue | Vendor-dependent | Entitlement-dependent | No direct free retail API established |
| Alpaca Basic regular | Real-time IEX only, not full SIP | Plan/endpoint dependent | Free `feed=overnight`: indicative latest quotes; latest trades are 15-minute delayed | API timestamps | Asset eligibility available as `overnight_tradable` | Optional local account; delayed/unverified labels enforced |
| Local history cache | Last accepted observation | Preserved | Preserved only | Original quote timestamp retained | Original reference retained | Recovery only; never promoted to current |

## Evidence and restrictions

- Blue Ocean describes BOATS as 8 PM–4 AM ET Sunday through Thursday and states that direct subscribers are broker-dealers; retail users receive access through participating brokers/vendors: <https://www.blueocean-tech.io/wp-content/uploads/2025/01/Blue-Ocean-Technologies-FAQ_compressed-1.pdf>
- Alpaca documents free overnight `feed=overnight`, real-time indicative latest quotes, and 15-minute-delayed latest trades, while paid Algo uses `feed=boats`: <https://docs.alpaca.markets/us/docs/245-trading-for-trading-api>
- Alpaca Basic real-time equity coverage is IEX rather than the full SIP: <https://docs.alpaca.markets/us/v1.1/docs/about-market-data-api>
- Yahoo's API is unofficial in this project. `yahoo-finance2` source and release history are the closest inspectable contracts: <https://github.com/gadicc/yahoo-finance2/blob/dev/src/modules/quote.ts> and <https://github.com/gadicc/yahoo-finance2/releases>

Capabilities can vary by symbol, region, entitlement, and time. An HTTP 200 or populated symbol count is never treated as proof of current-session coverage.
