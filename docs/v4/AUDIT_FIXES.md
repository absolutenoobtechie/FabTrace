# V4 engine: fixes for the independent audit (12 Dec 2026)

Contract stays **2.2.0** (only additive fields). Algorithms, flows sent to the plant and the
lot plans chosen are unchanged.

## V4-ALLOC-STAGE-REPORTING (high) — fixed
`allocateFlows()` reported the scrubber stage from the *requested* reclaim (reading + 12 L sensor
margin), so with an empty reclaim tank a hard-infeasible minute showed `met: true` and the critical
`allocation.stage-infeasible` event never fired.

* Scrubber `allocatedLpm` now counts only deliverable water (reclaim up to the reading, plus fresh).
* Scrubber `met` is `!hardInfeasible` (guaranteed supply ≥ 15 L/min). The old request is kept as
  `requestedLpm`; `guaranteedLpm` is now also exposed in the snapshot stage.
* Effect measured on development seeds 7026, 7035, 7041, 7056: before, 77 / 21 / 7 / 26
  hard-infeasible minutes, all reported met, **0** critical events. After: all reported not met and
  the critical event fires.
* Cooling stage (soft) still reports allocation including the requested reclaim margin; this is
  required by the unmodified V4-1 brute-force test and is a soft warning only.

## V4-SCHED-INFEASIBLE-CERTIFICATE (high) — fixed
`planStarts()` now sets `optimalWithinModel = baseFeasible && objective ≤ lowerBound` and returns
`status: 'infeasible' | 'optimal-within-model' | 'best-found'`. When the base model is infeasible the
reported `lowerBound` is the trivial bound 0 and `gap` is `null` (the branch-and-bound search still
uses the relaxation internally, so the chosen plan is unchanged). The snapshot plan exposes
`baseFeasible`, `status` and a claim string that says no feasible plan exists.

## Regression tests
`tests/v4_audit_fixes.test.mjs` (5 tests): both audit reproducers, a 2 000-case property check of
stage met vs `hardInfeasible`, the controller event on seeds 7026/7035, and 300 random plans checking
that a certificate implies feasibility. The 76 original tests pass unmodified (81/81).

## Effect on benchmark evidence (not regenerated)
The 150-seed fresh shortage set (960000–960149) was re-run with the fixed engine into a scratch copy
and compared field by field with `evidence/evidence-v4-shortage.json`. Every outcome is identical:
violations 37 → 0, lateness, lots, shortfalls, water, diagnosis. The only change is the
certificate share: optimized 51.8 % → 21.4 %, plan-only 39.1 % → 24.2 %. The stored evidence JSON
was left as shipped; VALIDATION_REPORT_V4.md and PS09_TRACEABILITY.md carry an erratum.
The step-test benchmark does not use the optimized allocation and is unaffected.
