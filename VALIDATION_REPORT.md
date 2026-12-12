# FABTRACE V2 Validation Report

**All results here are simulation-based.** They come from a synthetic six-tool, three-zone plant model. None of them is industrial validation or a measured saving.

## 1. How to reproduce
```powershell
node tools/bench.mjs
```
This runs 100 standard + 100 stress held-out scenarios × 11 arms, plus the detectability frontier (about 8 minutes). It writes `app/data/evidence.json` and prints the tables below.

```powershell
node tools/bench.mjs --dev
```
This runs the same thing on the development seeds.

```powershell
node --test tests/*.test.mjs
```
This runs the 46 tests.

- Engine version: git commit after "Fix: recovery pressure cut no longer overlaps zone isolation". Node v24.21.0. Results are deterministic except for runtime fields.
- **Paired design:** every arm runs on the same scenario: workload, hidden fault, noise and supply events.
- **Statistics:** 95 % Wilson intervals for rates and 95 % bootstrap intervals for paired differences.
- **Held-out discipline:** tuning used only development seeds (standard 5000+, stress 6000+). The held-out sets (standard 900000+, stress 810000+) were run after the engine was frozen.
  - The first held-out run exposed a bug: recovery pressure commands that overlapped a zone isolation were refused by the plant (17 refusals in 100 standard runs).
  - That was fixed as a bug fix, not a tuning change, and the held-out sets were run once more. Both runs are kept (`../bench-v2-heldout-run1.txt`, `../bench-v2-heldout.txt`). The fix changed mean loss by −5 L (standard) and −3 L (stress), and no outcome category.

### The two scenario suites
- **Standard** (the V1 generator): single step faults: in the held-out draw 39 tool, 29 leak, 15 meter bias, 17 none. Datasheet-accurate noise, no sensor faults. This generator shares the controller's assumptions.
- **Stress** (new, independent generator `stressScenario`):
  - fault mix: tool 30 %, leak 25 %, bias 10 %, multi-fault 10 %, none 25 %;
  - profiles: step, ramp, intermittent;
  - meter noise 0.7–1.6 × datasheet, draw drift, lot-to-lot variability, dropouts, spikes, passing valves;
  - leak exponent N1 0.5–1.8 (the controller assumes 1.2);
  - supply restrictions in 30 % of runs.

  It was built to break the controller's assumptions.

## 2. Main results

### 2.1 Standard suite (100 held-out scenarios; 83 faulty, 17 normal)

| Arm | Correct (of faulty) | Wrong | Unresolved | Mean avoidable loss | Water recovered vs no FABTRACE | Median time to locate | Lot delay (total min) |
|---|---|---|---|---|---|---|---|
| **FABTRACE V2 (active)** | **100 %** [96–100] | 0 % | 0 % | **226 L** | **344 L** [277–416] | 39 min | 325 |
| FABTRACE V1 settings | 99 % [93–100] | 1 % | 0 % | 243 L | 328 L | 41 min | 311 |
| Passive diagnosis | 64 % [53–73] | 0 % | 36 % | 398 L | 172 L | 53 min | 57 |
| Schedule-only experiments | 65 % | 0 % | 35 % | 376 L | 194 L | 44 min | 69 |
| Random experiments | 65 % | 0 % | 35 % | 388 L | 183 L | 53 min | 840 |
| Conventional alarm + pressure cut | 0 % | 0 % | 100 % | 552 L | 19 L | — | 0 |
| No FABTRACE (alarm ignored) | 0 % | 0 % | 100 % | 570 L | 0 | — | 0 |

- **Paired loss difference, active − passive:** −172 L per run [−240, −108]. Active is correct where passive is not in 30 runs, and the reverse in 0.
- Detection: 100 % of faults, median 2 min after onset. False alarms in 2 of 17 normal runs, both dismissed. No false identification.
- **Across all arms and all 1,100 standard runs:** 0 safety violations, 0 refused commands, 0 water-balance errors, 0 missed deadlines, 0 scrapped lots. All 4,300 lots of the active arm completed.
- **Diagnostic water:** active used 2,844 L of flush water over 100 runs (about 28 L per run). It is included in the comparison. Avoidable loss does not include it.
- **Recovery verdicts (active):** 59 verified, 11 mitigating (non-isolatable zone held at reduced pressure), 15 meter corrections applied.
- **V2 vs V1 on this suite:** −17 L per run [−33, −4], about the same correctness. This suite cannot show much improvement, because V1 was already near its ceiling here.

### 2.2 Stress suite (100 held-out scenarios; 70 faulty, 30 normal)

| Arm | Correct | Wrong | Unresolved | Detected | Mean avoidable loss | Recovered vs no FABTRACE | Normal runs with a false identification |
|---|---|---|---|---|---|---|---|
| **FABTRACE V2 (active)** | **61 %** [50–72] | 3 % | 36 % | 79 % | **265 L** | **101 L** [65–139] | 12 / 30 |
| FABTRACE V1 settings | 27 % [18–39] | 16 % | 57 % | 54 % | 311 L | 56 L | 11 / 30 |
| Passive diagnosis | 40 % [29–52] | 0 % | 60 % | 77 % | 304 L | 62 L | 7 / 30 |
| Schedule-only | 41 % | 3 % | 56 % | 80 % | 296 L | 71 L | 12 / 30 |
| Random experiments | 41 % | 3 % | 56 % | 80 % | 299 L | 67 L | 10 / 30 |
| Conventional | 0 % | 0 % | 100 % | 57 % | 355 L | 12 L | 0 / 30 |
| No FABTRACE | 0 % | 0 % | 100 % | 57 % | 366 L | 0 | 0 / 30 |

- **V2 vs V1 settings:** correct 61 % vs 27 %, wrong 3 % vs 16 %. Paired loss −45 L per run [−80, −13]. V2 is correct where V1 is not in 25 runs, the reverse in 1.
- **Active vs passive:** −39 L per run [−65, −16]. Correct where passive is not in 15 runs, the reverse in 0.
- Still 0 safety violations, 0 refused commands, 0 balance errors, 0 scrapped lots.

**By fault type (active):**

| Fault | Result |
|---|---|
| tool step | 10/13 correct |
| tool ramp | 8/12 correct, 1 wrong |
| leak step | 8/10 correct |
| leak ramp | 5/9 correct, 1 wrong |
| meter bias (step and ramp) | 9/9 correct |
| **intermittent faults (tool and leak)** | **0/9 correct, all unresolved** |
| **multi-fault** | at least one component found in 3/7 runs; 5 of 16 components found overall |

**Recovery verdicts (active):** 31 verified, 13 failed, 1 partial, 9 mitigating, 35 meter corrections applied, 4 still verifying at the end of the shift. Every failed verification reopened the investigation.

### 2.3 What the stress suite shows honestly
1. **V1's 99 % depended on the simulator sharing its assumptions.** Under realistic mismatch V1 drops to 27 % correct with 16 % wrong calls. V2 is far more robust (61 % correct, 3 % wrong), but it is not a 99 % system under these conditions.
2. **False identifications on fault-free runs are the main weakness.** In 12 of 30 normal stress runs, V2 named a source after an alarm. The estimated sizes were small (about 0.5–1.4 L/min): tool or zone calls caused by unmodelled lot variability, drift and draw mismatch, and 2 meter-bias calls. Three of these led to maintenance that verification then reported as *failed*. In other words, the verification step catches the error, but only after a needless intervention.
   - **Next step (not done, to keep the held-out set honest):** a minimum actionable size and a lot-variability term in the noise model, tuned on development seeds only.
3. **Intermittent faults are not handled.** The hypotheses assume a constant excess after onset.
4. **Multiple faults are mostly unresolved.** There are no pair hypotheses.
5. **Detection drops to 79 %:** faint, slowly ramping or intermittent faults under heavier noise stay below the threshold for the whole shift.

## 3. Ablations: which components contribute

Each ablation is FABTRACE V2 with one component switched off, paired on the same scenarios.

| Component removed | Standard: Δ loss vs V2 | Stress: correct / wrong | Stress: Δ loss vs V2 | Verdict |
|---|---|---|---|---|
| Robust evidence (spike rejection, clipped CUSUM, meter–tank check) | +4 L [−5, +18] | 47 % / **20 %** (V2: 61 % / 3 %) | +9 L [−12, +30] | Main effect is fewer wrong calls under dirty data |
| Online noise learning | 0 | 43 % / 4 %; detection 69 % (V2: 79 %) | **+31 L** [+6, +59] | Clear contribution under noise misspecification |
| Calibration-drift guard | 0 | identical | 0 | **No measurable contribution on either suite.** The creeping-fault preset is also solved without it. Kept because it costs nothing; claimed as no benefit |
| Multi-horizon experiment scoring (15/30/60 min) | +9 L [+1, +20] | 63 % / 4 % | −6 L [−23, +8] | Small gain on standard; neutral on stress |
| All V2 changes (V1 settings) | +17 L [+4, +33] | 27 % / 16 % | +45 L [+13, +80] | V2 changes together matter mainly under realism |

Active experimentation is the central contribution of FABTRACE. Comparing active, passive, schedule-only and random experiments isolates it:
- Choosing experiments by expected information beats random feasible experiments: correct 100 % vs 65 % (standard) and 61 % vs 41 % (stress).
- It also causes far less disruption than random experiments: 325 vs 840 minutes of lot delay (standard).

## 4. Detectability frontier (tool faults, active, 6 runs per cell)

Correct identifications out of 6:

| Fault size ↓ / meter noise → | 0.2 | 0.4 | 0.8 | 1.2 L/min |
|---|---|---|---|---|
| 0.5 L/min | 6 | 2 | 1 | 1 |
| 1 L/min | 6 | 6 | 3 | 1 |
| 2 L/min | 6 | 6 | 6 | 6 |
| 3 L/min | 6 | 6 | 6 | 6 |
| 5 L/min | 6 | 6 | 6 | 6 |

Below roughly fault size ≈ 1.5 × noise, FABTRACE mostly abstains rather than guessing.

## 5. Impact (simulation, placeholder prices)

**Water.** Per 6-hour simulated shift, compared with the same scenarios without FABTRACE:

| Suite | Avoidable loss recovered | Fresh feed water avoided (÷ RO recovery 0.75) | Flush water spent on diagnosis |
|---|---|---|---|
| Standard | 344 L | about 459 L | about 28 L |
| Stress | 101 L | about 135 L | about 29 L |

These figures are truncated at the end of the shift. In a real plant an unlocated fault continues until someone finds it, so per-shift numbers understate the effect of finding it.

**Money: an honest negative result under the placeholder prices.** `engine/impact.js` uses illustrative prices: 5 per m³ of UPW, 1.5 per m³ of feed, 3 per m³ of wastewater, 25 per intervention, 2 per minute of lot delay. Under them, per shift:
- the water saved is worth about 3.4 (standard);
- the interventions, at about 47, and the delay, at about 19, cost more;
- **the estimated net per shift is therefore negative (about −62 standard, −73 stress).**

The water at these prices is cheap compared with the assumed labour and delay costs, and the shift horizon truncates the benefit. Whether FABTRACE pays off depends on:
1. real site prices, including what an hour of a tool is worth;
2. how long a fault would otherwise persist.

As an illustration only: a 4 L/min fault left for one day is 5,760 L, about 58 at these prices. This prototype makes no savings claim. The cost model exists so that a site can enter its own numbers.

## 6. Threats to validity
- **Synthetic plant:** all recipes, sizes and noise levels are synthetic (see SCIENTIFIC_METHODOLOGY.md §5).
- **Both generators were written by the same team as the controller.** The stress generator reduces this risk but does not remove it.
- **Horizon:** one 6-hour shift per run.
- **The FAVAD exponent and flush parameters are not calibrated to any plant.**
- **Sample sizes:** 100 per suite. The confidence intervals above are the honest precision.
