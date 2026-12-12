# V3 evaluation pre-registration

Written on 2026-12-11, **before any V3 engine change or tuning**, and committed to git so the order can be checked (`git log -- docs/v3/PREREGISTRATION.md`).

## Seed sets
| Purpose | Standard generator | Stress generator | Status |
|---|---|---|---|
| V1/V2 development (tuning) | 5000–5099 | 6000–6059 | used for tuning in V1/V2 |
| V3 development (tuning) | 5000–5099 | 6000–6199 | may be used freely while developing V3 |
| V2 held-out (published in V2 VALIDATION_REPORT) | 900000–900099 | 810000–810099 | **already inspected**: from now on historical regression evidence only, never a headline V3 result |
| **V3 fresh evaluation** | **930000–930149** | **850000–850149** | run only after the V3 engine is frozen; not used for any tuning decision |

## Primary metrics (fixed in advance)
1. False identification on fault-free stress runs (normal runs on which any source is named).
2. Correct identification of faulty stress runs (first identification equals a true component).
3. Incorrect identifications counted over **every** identification in a run, not only the first.
4. Mean avoidable water loss and paired difference versus V2 (bootstrap 95 % CI).
5. Unnecessary interventions: corrective actions executed on fault-free runs or against a hypothesis that is not a true component.

Secondary: detection rate and delay, unresolved rate, intermittent and multi-fault results, diagnostic and maintenance water, lot delay, safety, quality and balance violations, recovery verdicts, cost under the placeholder prices, runtime.

## Rules
- Arms on the fresh set: V3 active, V2 active (frozen V2 code, `v2` policy), passive, schedule-only, random feasible, conventional, unmonitored, plus V3 ablations.
- The fresh set is run once on the frozen engine. If a bug (not a tuning change) is found from it, the fix and both runs are reported, as was done in V2.
