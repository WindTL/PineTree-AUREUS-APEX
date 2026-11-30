# Change Percentage Calculation Audit

## Definitions implemented

| Selected session | Reference |
|---|---|
| Regular | `regularMarketPreviousClose`; reference date derived from the exchange calendar |
| Pre-market | Observed most recent completed regular quote |
| After-hours | Observed same-trading-day regular quote |
| Overnight | Observed most recent completed regular quote |

The engine calculates `(price / referencePrice - 1) × 100`. Provider change and percentage are retained separately. A difference above 0.10 percentage point sets `validationStatus=CHANGE_MISMATCH`; an unverified reference sets `REFERENCE_UNVERIFIED` and the displayed percent becomes `N/A`.

## Why `fulldayChangePercent` is not selected

On 2026-11-30 live Yahoo responses for AAOI and LUNR showed that `fulldayPrice` could equal `regularMarketPrice` while `fulldayChangePercent` implied a different reference and no `fulldayTime` was present. The field may represent a Yahoo page/watchlist definition, but the API response did not provide enough timestamp/reference evidence to combine it with the regular quote.

The diagnostics record:

- the raw provider full-day price/change/percent;
- the implied full-day reference;
- the independently calculated value;
- a `FULLDAY_PRICE_HAS_NO_INDEPENDENT_TIMESTAMP` anomaly;
- whether provider and independent percentages differ beyond tolerance.

## Corporate actions and calendars

The engine does not substitute adjusted historical close for the provider's previous regular close. Split/dividend fixtures verify that materially inconsistent provider percentages are flagged rather than silently accepted. Trading-date calculation accounts for US/Canadian holidays, early closes, weekends, DST, and overnight rollover.

This design intentionally allows a value to differ from a Yahoo Watchlist full-day percentage when the latter's reference cannot be verified. Matching an opaque number is lower priority than preserving a reproducible definition.
