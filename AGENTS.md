# AUREUS APEX repository guidance

## Scope

This repository contains two separate concerns:

- the existing local market-data website and price engine;
- the AUREUS APEX v10 investment-research workflow under `research/` and `workflow/`.

Do not modify the market website, server, providers, or price engine for an investment-research request unless the user explicitly asks for a software change. The default market input is the user-provided `AUREUS_APEX_Market_Prices_*.json` file in the selected inbox. Do not access localhost unless the user explicitly requests the read-only fallback.

## Flagship maintenance and upgrades

For AUREUS APEX v3.0 dashboard maintenance, UI changes, and VIP upgrades, read [Codex flagship instructions](docs/CODEX_FLAGSHIP_INSTRUCTIONS.md) and [Codex flagship project detail](docs/CODEX_FLAGSHIP_PROJECT_DETAIL.md). Use the current source, tests, and applicable release notes as evidence.

## Investment-research instructions

For AUREUS v10 investment-research work, read these in order:

1. `research/AUREUS_APEX_v10_Master_Prompt.md`;
2. all four files under `research/legacy/`;
3. `workflow/DAILY_RUNBOOK.md`;
4. the selected run's `run_manifest.json`, stage handoffs, and raw input receipts.

The selected run and snapshot must be named explicitly. Never use chat memory as the source of portfolio facts.

## Hard rules

- All orders are proposals for manual review only. Never place, change, or cancel a real order.
- Never access broker trading permissions or expose the local service publicly.
- Never upload holdings or private account data to an external quote site.
- Preserve raw inputs. Create a new snapshot instead of silently replacing values.
- Unknown values are `null + reason`, never zero.
- Keep owners, accounts, currencies, trading sessions, and tax treatments separate until verified.
- Do not mix artifacts from different `run_id` or `snapshot_id` values.
- S4 remains blocked unless research, account math, activities, open orders, price, FX, event, and thesis gates pass.
- Respond and write investment reports in Chinese unless the user requests otherwise.

## Stage workflow

Run `S0 → S1A → S1B → S1C → S1D → S2 → S3 → S4 → S5`.

Before advancing, read the manifest, verify required outputs, write a quality receipt, and update stage status. For a gap, use `REPAIR Sx <gap-id>`. For changed holdings, prices, orders, activities, or FX, use `REFRESH SNAPSHOT` and rerun affected downstream stages.

## Daily commands

```powershell
.\workflow\RUN_AUREUS_DAILY.ps1 -Action new-day
.\workflow\RUN_AUREUS_DAILY.ps1 -Action preflight
.\workflow\RUN_AUREUS_DAILY.ps1 -Action status
.\workflow\RUN_AUREUS_DAILY.ps1 -Action validate
```

## Verification

For workflow code changes, run:

```powershell
node --test workflow\test\aureus-workflow.test.mjs
```

For market-engine changes explicitly requested by the user, also run the existing project test suite. Do not claim a stage or workflow is complete solely because files exist; validate their content and hashes.
