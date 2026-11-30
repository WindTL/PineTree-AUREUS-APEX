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
