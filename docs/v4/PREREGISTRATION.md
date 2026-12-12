# V4 pre-registration (written and committed before any fresh V4 run)

Everything here is fixed before the fresh sets are run. The fresh sets are run once.
If a run fails for a technical reason (crash, not a bad result), the fix and the
rerun are recorded in VALIDATION_REPORT_V4.md.

## A. Shortage benchmark (allocation)

* **Generator.** `shortageScenario(seed)` in `engine/scenarios.js`. The ranges were tuned on the
  development seeds 7000–7099 only, until the V3 rule started at least one lot late in at least
  15 % of runs (it does in 32 %). The final ranges are `SHORTAGE_RANGES`: cap U(15, 45) L/min,
  with 15 % severe scenarios at U(6, 20); duration U(120, 300) min; start tank U(800, 2500) L.
* **Fresh set.** Seeds 960000–960149 (150 scenarios). Never used before.
* **Arms (same scenarios, paired).** Policy `active` in all arms:
  `v3Rule` (allocation v3-rule), `optimized`, `planOnly` (plan, V3 flows), `flowsOnly`
  (stage flows, V3 admission), `noAdmission` (every due lot starts; the reference for what
  admission control protects).
* **Primary endpoint 1 (safety).** Preventable hard violations = starved lots that started at
  or after the restriction began + runs with a preventable scrubber shortfall.
  Hypothesis: `optimized` has fewer than `v3Rule` and no more than 1 in 150 runs.
* **Primary endpoint 2 (production, plan effect).** Weighted lateness (hot lots x10; unstarted
  lots charged to the end of the shift plus 60 min), paired bootstrap 95 % CI of
  `optimized − flowsOnly` (same flows, plan vs V3 admission). Hypothesis: the CI is below 0.
* **Reported trade-off, not a success criterion.** `optimized − v3Rule` on weighted lateness,
  lots completed and water per completed lot. On the development seeds, protecting the scrubber
  minimum costs UPW refill, so this difference was +26 (CI −17 to +83). It is reported as a
  trade-off whatever its sign.
* **Secondary.** Scrubber shortfall split into unavoidable and preventable litres; cooling
  shortfall; lots completed and unstarted; net fresh water (intake minus tank inventory change)
  per completed lot; recycling rate; share of plans with a certificate (`optimalWithinModel`);
  largest plan gap; plan time; diagnosis accuracy (must not change).
* **Development results (for transparency, seeds 7000–7099).** Preventable hard violations:
  v3Rule 14, optimized 0, flowsOnly 0, planOnly 15, noAdmission 185. Weighted lateness,
  optimized − flowsOnly: −22.9 (CI −41.3 to −4.4).

## B. Conventional step-test baseline (diagnosis)

* **Fresh sets.** Standard `randomScenario` seeds 940000–940149; stress `stressScenario` seeds
  870000–870149. Never used before.
* **Arms.** `active` (FABTRACE V3, budget 4), `stepTest` (fixed cycle isolate Z1, isolate Z3,
  pressure Z2; budget 4), `scheduleOnly`, `passive`. **Sensitivity only:** `active8` and
  `stepTest8` (budget 8).
* **Primary comparison (equal budget).** `stepTest` vs `active`, both with 4 experiments:
  correct identification on faulty runs (Wilson 95 % CI, discordant pairs), avoidable loss
  (paired bootstrap CI), diagnostic water.
* **Secondary.** Per fault type; false identifications and unnecessary interventions on normal
  runs; production delay; experiments used. The budget-8 runs are reported in a separate table
  labelled sensitivity analysis.
* No result is dropped. If `stepTest` matches or beats `active` on a fault type, that is stated.

## C. Default mode decision

The default stays `v3-rule`. Switching to `optimized` is recommended only if endpoint 1 is met,
endpoint 2 is met, the full regression suite passes, and the frontend contract tests pass. Sam
decides.
