# Release Gate Status

Status date: 2026-11-30 ET.

| Gate | Result | Evidence / blocker |
|---|---|---|
| SOURCE_AUDIT_PASS | PASS | v1.2.4 paths, Yahoo fields/library, Yahoo endpoints, Blue Ocean, and Alpaca capabilities audited |
| UNIT_TEST_PASS | PASS | 23/23 Node tests |
| INTEGRATION_TEST_PASS | PASS | Local v2 service, health/quote/diagnostic APIs, 90-symbol request, browser UI |
| LIVE_REGULAR_DATA_PASS | PASS | 18/18 timestamp-comparable Quote-vs-Chart checks within stated tolerances |
| LIVE_EXTENDED_DATA_PASS | PENDING | Audit occurred during regular market |
| LIVE_OVERNIGHT_DATA_PASS | PENDING | No current, explicitly sourced, entitlement-backed real-time BOATS observation |
| FULL_REGRESSION_PASS | PASS (automated scope) | Fixtures and retained features passed; live gates remain separate |
| WINDOWS_RUNTIME_PASS | PARTIAL | Node service verified on Windows loopback; BAT not launched on 8787 because v1.2.4 already occupied it |
| RELEASE_READY | NO | Extended/overnight and full BAT runtime gates remain incomplete |

## Delivery decision

The work belongs on `codex/v2.0-market-data-integrity`. It must not be merged to `main` or tagged as a production release yet. This is deliberate: the architecture and regular-session behavior are testable, while the requested overnight claim is not supported by current evidence.

## Known risks

- Yahoo endpoints are unofficial and can change schema, authentication, rate limits, regional behavior, or data entitlement without notice.
- Provider delay metadata can conflict with source labels; v2 chooses the conservative label.
- A free Alpaca account is optional and still does not supply free real-time executed BOATS trades.
- Exchange calendars are locally encoded for covered US/Canadian holidays and early-close rules; future exchange rule changes require maintenance.
- Cross-validation against another Yahoo endpoint is not an independent market-data audit.
