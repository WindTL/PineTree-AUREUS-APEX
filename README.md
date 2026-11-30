# PineTree AUREUS APEX v1.2 — Local Edition

Personal Windows dashboard for market quotes. Cloud Edition is retired. No Cloudflare account, cloud API key, or paid service is required.

## Update an existing Windows clone

Stop the running server with Ctrl+C, then in PowerShell:

```powershell
cd $HOME\PineTree-AUREUS-APEX
git pull
npm.cmd start
```

Open http://127.0.0.1:8787/ and refresh with Ctrl+F5. Keep PowerShell open. If dependencies are missing, run npm.cmd install first. Node.js 22 or newer is required. The local server binds to loopback only.

## Features

90 default Yahoo watchlist tickers in original order; existing browser watchlist and historical price cache are retained on the same origin. All 13 headers sort in both directions. Latest Price selects the newest timestamped regular, pre-market, after-hours, overnight, or unclassified extended observation. Latest Chg % compares a newer extended observation with the displayed regular price; if regular is newest, the provider's regular day change is used. Quote timestamps and source are shown. Missing prices are not zero. Charts and latest historical distributions load on demand. VIX warning is strictly >25.

Yahoo Finance via the unofficial yahoo-finance2 client remains the local primary provider. Availability, delay and overnight coverage are not guaranteed. An optional local Alpaca data feed is retained, but credentials are not required. No paid feed is enabled. Live quote retrieval is not independently verified.

## Cloud retirement

The previous Cloudflare worker code remains in Git history. The current worker.mjs is a retirement stub returning HTTP 410, with no external data requests or secret reads, so the existing Git integration can deploy it safely. Disable the workers.dev Production URL in Cloudflare > Workers & Pages > pinetree-aureus-apex > Domains, disconnect automatic Git builds in Settings if desired, and remove unused secrets if any. Account-level changes are not performed by GitHub updates. The old cloud deployment remains active until the retirement deployment succeeds or you disable it. GitHub Pages is interface-only and no longer connects to an external endpoint.

## Validation

Rollback mock checks passed: 90 symbols, 13 columns, latest quote selection, legacy cloud endpoint ignored, and no cloud input/reference in the restored HTML. Live Yahoo connectivity and Cloudflare retirement deployment require verification.

## v1.2.2 Overnight diagnostics
During the overnight window, if the batch feed has no current-session price, the service checks up to six eligible symbols per refresh via Yahoo quoteSummary (price module), rotating across the entire watchlist, two at a time. A rate-limit response pauses the alternate feed for 30 minutes. Quote timestamps must be from the current overnight window and newer than the existing observation. The dashboard reports actual observed overnight coverage. Quote diagnostics displays price/time fields only, and never cookies or authentication tokens. No provider coverage is guaranteed. Five mock tests passed for alternate quote selection, old timestamp rejection and preserving regular price. Live retrieval on the user's computer is still unverified.

## v1.2.3 Explicit overnight fields and Yahoo page import
During overnight hours the existing Yahoo API request explicitly asks for regular and extended fields, preserves unvalidated provider results, and records request HTTP status and requested field names in Quote diagnostics. A 429 pauses both batch and alternate Yahoo requests for 30 minutes. The Yahoo web page itself was not accessible from the development environment (HTTP 429); the user's open browser page displayed an actual BOATS observation, which was used as a parser test fixture. No automated HTML scraping or restriction bypass is implemented. The local dashboard includes Import Yahoo quote: choose the symbol, select the Eastern date, copy the visible price, signed dollar change, signed percentage change and Overnight time with EST/EDT from the corresponding page, then import. Manual observations are labelled and saved in browser storage; newer provider timestamps supersede them. This fallback is per-symbol and user initiated, not a live market feed. The parser rejects invalid times, wrong overnight windows, mismatched time zones and future observations. Tests passed for the sample price and exact timestamp, change, invalid date and missing time. Automatic live overnight retrieval remains unverified; Yahoo may still omit BOATS data. No new dependencies, paid plan or cloud deployment.

## v1.2.4 Local streaming experiment
During the scheduled overnight window, one native Node 22+ WebSocket subscribes to the eligible US symbols already identified by Yahoo REST. It accepts timestamped extended-session observations only within the current overnight window, and labels BOATS only if the message identifies that venue; otherwise the source is extended, venue unconfirmed. Newer observations win; regular close and other columns are preserved. Connection errors back off for five minutes and the connection closes after three minutes without dashboard refresh activity or outside the overnight window. No new dependencies, no cloud or paid service. The unofficial stream may not deliver BOATS at all; actual access and data entitlements are unverified. The interface shows connection state, received messages, accepted updates, and current-session coverage. If accepted updates remain zero, the official optional free Alpaca feed (15-minute delayed latest trades) is the next supported alternative; credentials are required locally and must never be posted to GitHub. This remains an experiment, not a validated execution feed. Decoder and merge fixtures passed; live network testing remains outstanding.
