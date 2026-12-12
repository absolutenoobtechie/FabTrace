# FABTRACE V4 validation report (simulation only)

Engine commit for both fresh runs: `6a98a1e` (tag `v4-prereg`), the commit that also holds
`docs/v4/PREREGISTRATION.md`. Each fresh set was run once. Raw rows and summaries:
`evidence/evidence-v4-shortage.json`, `evidence/evidence-v4-steptest.json`; development
calibration: `evidence/evidence-v4-shortage-dev.json`. Regenerate with
`node tools/bench-v4.mjs --shortage` / `--steptest` (about 30 s and a few minutes).
`evidence/evidence-v3.json` and `app/data/evidence.json` are unchanged.

All numbers are from the synthetic plant. None is a measurement from a real fab.

## 1. Shortage benchmark (fresh seeds 960000–960149, 150 scenarios, paired)

How hard the set is under the V3 rule: 61 runs start at least one lot late, 16 leave a lot
unstarted at the end of the shift, 37 have a scrubber shortfall, and in 9 of those part of the
shortfall is physically unavoidable (supply plus reclaim below 15 L/min).

| Arm | Preventable hard violations | Scrubber shortfall L (unavoidable / preventable) | Mean weighted lateness | Hot lots late | Lots done / unstarted | Cooling short L | Net fresh L per lot done |
|---|---|---|---|---|---|---|---|
| V3 rule | **37** | 14 187 (1 373 / 12 815) | 503 | 100 | 6156 / 72 | 30 756 | 392.9 |
| **Optimized (V4)** | **0** | 5 278 (5 278 / 0) | 609 | 85 | 6110 / 110 | 27 730 | 397.2 |
| Plan only | 38 | 14 822 (1 552 / 13 270) | 465 | 84 | 6153 / 69 | 30 999 | 392.9 |
| Flows only | 0 | 5 354 (5 354 / 0) | 646 | 101 | 6111 / 113 | 27 059 | 397.2 |
| No admission control | 501 | 16 358 (1 824 / 14 534) | 0 | 0 | 5867 / 0 | 23 326 | 409.0 |

Preventable hard violations = runs with preventable scrubber shortfall + lots that ran dry after
the restriction began. "Unavoidable" scrubber litres rise under the optimized flows because the
V3 rule spends the reclaim tank on cooling and UPW earlier; the minutes where nothing could have
covered 15 L/min then come later and count as unavoidable. The total falls by 63 %.

**Primary endpoint 1 (safety): met.** Optimized has 0 preventable hard violations in 150 runs
(V3 rule: 37).

**Primary endpoint 2 (plan effect at equal flows): met.** Weighted lateness, optimized minus
flows-only: −37.6 (paired bootstrap 95 % CI −64.1 to −8.5); 30 scenarios better, 13 worse,
107 equal. The plan alone on V3 flows (plan-only minus V3): −38.4 (CI −81.2 to −0.4).

**Trade-off (reported, not a success criterion).** Against the V3 rule, optimized costs
production: weighted lateness +105 (CI +49 to +165), 0.31 fewer lots per run (CI 0.15 to 0.46),
and +5.9 L net fresh water per completed lot (CI +3.4 to +8.5). It improves safety and cooling:
scrubber shortfall −59 L per run (CI −80 to −40), cooling shortfall −20 L per run, hot lots late
100 → 85. In short: V4 stops the plant from running scrubbers below their minimum to keep
production going, and the lot plan wins back part of the production that costs.

**Certificates.** 6 512 plans; 52 % meet their lower bound (optimal within the planning model);
*Erratum 12 Dec 2026 (audit fix V4-SCHED-INFEASIBLE-CERTIFICATE): plans whose planning model
is infeasible are no longer certified. Re-running this benchmark with the corrected engine gives
21 % certified (optimized arm; plan-only 24 %, was 39 %). Every other number in this report,
including all outcome, water, lateness and shortfall figures, is bit-identical. The evidence
JSON was not regenerated; see docs/v4/AUDIT_FIXES.md.*
12 % of searches were exhaustive; the largest gap was 10 168 weighted minutes (a large shortage
with many lots, where the bound is weak). Slowest plan: 35 ms.

**Diagnosis is almost unaffected.** Correct identifications on the 80 faulty runs: V3 rule 80,
optimized 78, plan-only 79, flows-only 79. The two changes (seeds 960000 and 960070, tool
faults) became "uncertain", not wrong: holding lots changes which tools run together, which
changes the evidence. No arm made a wrong identification or a safety violation.

**What admission control is worth.** Without it, 468 lots run the UPW tank dry after the
restriction begins, 289 fewer lots complete, and water per completed lot is 16 L worse.

## 2. Conventional step-test baseline (equal budget of 4 experiments)

`stepTest` isolates zones in a fixed cycle (Z1, Z3, then a pressure test on Z2, which cannot be
isolated) and makes no schedule shifts. It uses the same detector, inference, approval and
recovery code as FABTRACE, so the only difference is how experiments are chosen. Both arms have
a budget of 4 experiments. Fresh seeds; 150 scenarios per set.

### Standard set (randomScenario 940000–940149: 125 faulty, 25 fault-free)

| Policy | Correct | Wrong | Unresolved | Leaks | Tools | False ID | Mean avoidable loss L | Diagnostic water L | Experiments |
|---|---|---|---|---|---|---|---|---|---|
| FABTRACE (active) | 125 (100 %, CI 97–100) | 0 | 0 | 44/44 | 61/61 | 0/25 | 217 | 26 | 1.00 |
| Step test | 125 (100 %, CI 97–100) | 0 | 0 | 44/44 | 61/61 | 0/25 | 244 | 53 | 1.55 |
| Schedule only | 81 (65 %) | 0 | 44 | 0/44 | 61/61 | 0/25 | 378 | 0 | 0.39 |
| Passive | 81 (65 %) | 0 | 44 | 0/44 | 61/61 | 0/25 | 400 | 0 | 0 |

On clean cases the step test is **as accurate** as FABTRACE. FABTRACE needs fewer experiments
and half the diagnostic water: paired differences (step test minus FABTRACE) are +26.8 L
avoidable loss (CI +11.2 to +41.1) and +26.9 L diagnostic water (CI +19.2 to +35.5).

### Stress set (stressScenario 870000–870149: 118 faulty, 32 fault-free)

| Policy | Correct | Wrong | Unresolved | Tools | Leaks | Multi | False ID | Unneeded jobs | Mean loss L | Diag. water L | Experiments |
|---|---|---|---|---|---|---|---|---|---|---|---|
| FABTRACE (active) | 79 (66.9 %, CI 58.0–74.8) | 12 | 27 | 36/47 | 27/44 | 7/17 | 1/32 | 15 | 348 | 40 | 1.61 |
| Step test | 68 (57.6 %, CI 48.6–66.2) | 11 | 39 | 23/47 | 29/44 | 7/17 | 2/32 | 15 | 361 | 105 | 3.32 |
| Schedule only | 47 (39.8 %) | 10 | 61 | 36/47 | 0/44 | 2/17 | 1/32 | 12 | 451 | 0 | 0.66 |
| Passive | 35 (29.7 %) | 10 | 73 | 24/47 | 0/44 | 2/17 | 1/32 | 12 | 471 | 0 | 0 |

* Correct identifications, FABTRACE vs step test: 15 runs only FABTRACE got right, 4 only the
  step test got right (paired).
* The step test is **slightly better on leaks** (29/44 vs 27/44) and much worse on tool faults
  (23/47 vs 36/47): isolating whole zones cannot separate tools that share a zone, while a
  schedule shift can.
* Avoidable loss: step test minus FABTRACE +13.4 L (CI −6.9 to +35.7), so **no clear
  difference** in water lost. Diagnostic water: +65.3 L per run (CI +56.6 to +74.2), about 2.6
  times as much.
* Median time to the correct answer: FABTRACE 63 min, step test 52 min (on the runs each got
  right). The step test is faster when it works, because it tests immediately.
* Step test: 2 runs (870050, 870103) where the plant's safety guard refused a recovery pressure
  reduction in a zone the test still had isolated. Nothing unsafe happened; the action was
  rejected and logged. FABTRACE had none.

These stress numbers are lower than the V3 report's (80.9 %) because this is a different, fresh
seed set. Both are reported; neither replaces the other.

### Sensitivity: budget 8 (not the primary comparison)

| Set | FABTRACE 8 correct | Step test 8 correct | Step test 8 diagnostic water |
|---|---|---|---|
| Standard | 125/125 | 125/125 | 54 L |
| Stress | 81/118 (68.6 %) | 70/118 (59.3 %) | 113 L (FABTRACE 8: 41 L) |

Doubling the budget adds 2 correct runs to each policy on the stress set. FABTRACE usually
stops after one or two experiments; the step test runs 3.3 of its 4 on average and 3.7 with 8.
The gap between them does not close.

### What the gain is made of

Against passive monitoring on the stress set, FABTRACE gets 44 more runs right; the schedule-
only arm gets 12 more. So about a quarter of the gain comes from schedule shifts and the rest
from isolation and pressure experiments. Leaks are 0/44 for passive and schedule-only: only an
experiment can find them.
