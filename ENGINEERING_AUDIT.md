# FABTRACE Engineering Audit (V1 → V2)

This audit covers the FABTRACE V1 prototype as received (git tag `v1-baseline`, commit `0160c07`). It records what was checked, what was found, and what V2 changed. All results are simulation-based.

## 1. Baseline as received

| Item | Result |
|---|---|
| Structure | Zero-dependency ES modules: `engine/` (simulator, controller, inference, experiment design, recovery, allocation, metrics, benchmark), `app/` (V1 interface), `tools/`, `tests/`, `docs/` |
| Tests | 27/27 pass (`node --test tests/*.test.mjs`, Node v24) |
| Benchmark | `node tools/bench.mjs --n 100` reproduced the README exactly: active 99 % correct [93–100], 135 L avoidable loss; passive 63 %, 401 L; random 65 %, 394 L; schedule-only 64 %, 379 L; conventional 0 %, 552 L |
| Backups | tag `v1-baseline`, bundle `../fabtrace-v1-baseline.bundle`, reference worktree `../fabtrace-v1-ref` (used for regression comparison) |

The V1 design is sound. It has a closed water balance, a strict hidden-information boundary (enforced by `tests/integrity.test.mjs`), Bayesian comparison of 11 explicit hypotheses with a fit test and abstention, and information-based experiment design that respects production constraints. V2 keeps all of it.

## 2. Findings

### F1. Bug: leak pressure mitigation never reached the plant (fixed)
In V1, `startRecovery` rebuilt pressure actions without their `from` field. The simulator ignores a pressure command with no start time, so "lower Z2 pressure now" for a non-isolatable leak was logged but never applied. The plant ran at full pressure.
- **Effect in V1:** leak mitigation was cosmetic. On the development seeds it changed one result (seed 5029: 234 L → 222 L after the fix).
- **Fix:** `commit()` keeps `from` and rebases recovery pressure to `t + 1`.
- **Regression test:** `tests/v2.test.mjs` V2-7 checks that the Z2 pressure actually drops after mitigation.

### F2. The simulator and the controller shared too many assumptions
V1's 99 % result came from a generator in which:
- every fault is a step change;
- meter noise is exactly the datasheet value;
- tool draw is fixed apart from a constant hidden mismatch;
- there are no missing or corrupted readings;
- the isolation valves are perfectly tight;
- the leak pressure exponent lies in a narrow band;
- there is at most one fault.

The controller's model makes exactly those assumptions. A favourable benchmark under shared assumptions is weak evidence.
- **V2 response:**
  - An independent harder generator (`stressScenario`, separate RNG stream) breaks each assumption.
  - All arms are reported on both suites.
  - The V1 settings degrade sharply on the stress suite (see VALIDATION_REPORT.md).

### F3. Robustness gaps in the controller
| Gap in V1 | Consequence | V2 change |
|---|---|---|
| One spike could push the CUSUM over threshold | false alarms from single bad readings | CUSUM increments clipped at ±4σ; Hampel outlier check rejects spikes from the evidence |
| No handling of missing readings | not applicable in V1 (never happened) | missing rows are skipped and counted; posterior uses only valid rows |
| Noise σ taken from the datasheet | if the meter is noisier than specified, small random wander looks significant | noise learnt online from quiet periods (prior = datasheet worth 30 rows, clamped to 0.5–3× datasheet) |
| A slow fault is absorbed into the per-tool calibration | creeping faults can hide | calibration-drift guard compares current calibration with a reference and raises an alarm when it moves by more than max(5 %, 4σ) |
| A meter gain error was accepted on relative probability alone | under lot-to-lot variability and drift, small gain errors became the "best explanation" on normal runs (8 false meter calls in 60 dev stress runs) | meter bias is flagged only if the meter disagrees with the independent tank balance by ≥ 3σ (2 false calls remaining) |
| Bias hypothesis grid started at 1 % | ±1–3 % deviations explained by variability were called meter faults | grid restricted to actionable gains ≥ 2.5 % |

### F4. No operator in the loop
In V1, every experiment and correction ran automatically.
- **V2:** in interactive mode every consequential intervention is a proposal that can be approved, rejected, expired, withdrawn or invalidated. Approval re-checks safety against the current schedule.
- Protective holds during a supply shortage stay automatic. They only defer a lot start and never run a lot short.

### F5. Verification could not report partial or failed recovery
In V1, recovery was assumed to succeed once the maintenance ended.
- **V2:** the remaining excess is re-measured from new data after the action. Four verdicts:
  - **verified**: ≤ 25 % of the original remains, or the remainder is within 2σ of zero;
  - **partial**;
  - **failed**: reopens the investigation;
  - **unverified**: the repaired equipment never ran during the check.
- A deviation in the *opposite* direction after a successful fix is treated as a new incident, not a failed correction. This was found on the `dirtyData` preset.

### F6. Isolation tests used water that was not counted
Restarting a valved-off UPW branch needs a flush, because stagnant UPW degrades. V1 isolated zones for free.
- **V2:** each isolation is followed by a flush to drain. Defaults are 3 min at 12 L/min per zone and 2 min at 10 L/min per tool after maintenance. These values are synthetic assumptions.
- The flush is counted as diagnostic or maintenance water, costed in experiment design (0.0005 nats per litre), and blocks production in that zone until it ends.

### F7. Interface coupling
The V1 app reads controller internals directly (`ep.plant.ledger`, the controller log). A new frontend built that way would be tied to engine internals and could leak hidden truth.
- **V2:** `engine/api.js`, contract v2. JSON snapshots, typed events, approvals, a judge-only truth function. Tests check that snapshots never contain hidden fields (ENGINE_CONTRACT.md).

### F8. Missing metrics
V1 reported correctness, loss, delay and violations. It did not report:
- water recovered relative to doing nothing;
- diagnostic water;
- unresolved rate;
- recovery outcomes;
- multi-fault performance;
- costs.

**V2:** `engine/metrics.js`, `engine/impact.js` and the bench were extended. A new `unmonitored` policy serves as the "without FABTRACE" counterfactual.

## 3. Known remaining weaknesses (not fixed)
- **Intermittent faults:** the hypotheses model a constant excess after onset. On-and-off leaks are often misattributed to a tool, or left unresolved. The `flicker` preset ends unresolved.
- **Multiple simultaneous faults:** there are no pair hypotheses. Usually the result is "insufficient evidence", sometimes one component is found, and sometimes a wrong call that a failed verification then catches.
- **Lot-to-lot draw variability** is not in the controller's noise model. It produces small residual deviations (for example −0.9 L/min after a correct fix on `dirtyData`).
- **No-model-fits detection** can be triggered by realism alone (drift, lot variability). In those cases FABTRACE abstains rather than guessing, which is safe but costs water.
- The plant has only one flow meter on the UPW side. Every result depends on that design choice.

## 4. Verification of this audit
- `node --test tests/*.test.mjs`: 46 tests (27 V1, with 3 updated for V2 timing and flush semantics as noted in each test; 8 API contract; 11 V2 engine).
- **Regression vs V1:** with the V1 settings, flush off and the V1 isolation cost, V2 reproduces V1 outcomes on 39/40 development seeds. The single difference is F1.
- **Benchmarks:** VALIDATION_REPORT.md.
