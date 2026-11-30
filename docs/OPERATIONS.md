# Windows Operations and Rollback

## Test this branch

Stop the current server with `Ctrl+C`, then:

```powershell
cd $HOME\PineTree-AUREUS-APEX
git fetch origin
git switch codex/v2.0-market-data-integrity
git pull --ff-only
.\OPEN_AUREUS_APEX.bat
```

The first run installs `yahoo-finance2` if required. Browser settings and the custom watchlist are restored from local storage on the same origin. The script refuses to start if another process already owns port 8787.

## Optional Alpaca overnight diagnostics

Set credentials in the local process environment only; never commit them:

```powershell
$env:APCA_API_KEY_ID = 'local-key-id'
$env:APCA_API_SECRET_KEY = 'local-secret'
npm.cmd start
```

The free provider is still labelled according to documented delay/indicative semantics. Absence of credentials does not affect Yahoo regular/pre/post operation.

## Export diagnostics

Use the dashboard buttons or open:

```text
http://127.0.0.1:8787/api/diagnostics?symbols=NVDA,AAOI,LUNR
http://127.0.0.1:8787/api/diagnostics.csv?symbols=NVDA,AAOI,LUNR
```

Exports contain sanitized quote fields, candidates, timestamps, references, rejection reasons, provider percentages, calculated percentages, and anomalies—but never Yahoo cookies/crumbs or Alpaca credentials.

## Roll back to v1.2.4

Stop v2 with `Ctrl+C`, then return to the existing main branch:

```powershell
git switch main
git pull --ff-only
npm.cmd install
npm.cmd start
```

For the exact audited base, create a recoverable branch rather than working detached:

```powershell
git switch -c rollback-v1.2.4 7e72c33
npm.cmd install
npm.cmd start
```

The v2 branch does not rewrite or delete browser history. Its cache namespace is separate and bounded.

## BAT conclusion

`OPEN_AUREUS_APEX.bat` required an update to meet the requested duplicate-start, Node-version, fast-forward pull, dependency, health-check, browser-open, and visible-error requirements. `START_WINDOWS.bat` remains as a compatibility wrapper. No Windows security setting is modified.
