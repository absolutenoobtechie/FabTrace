# FABTRACE V3 validation report (V3 vs V2 and baselines)

**Simulation only.** All numbers come from the synthetic plant in `engine/sim.js`. No real-world or industrial validation has been performed.

## 1. Protocol
- Seeds and primary metrics were pre-registered in `docs/v3/PREREGISTRATION.md` before any engine change (git history shows the order).
- All tuning used development seeds (stress 6000–6199, standard 5000–5099).
- The engine was frozen (tag `v3-frozen`; the benchmark ran on commit `bcdca57`, which adds only the runner) and then run on the fresh sets **once**. A 20-scenario smoke test of the runner on the same frozen engine preceded the full run; no engine change followed it.
- Every arm runs on the same scenarios (paired). Rates carry Wilson 95 % intervals; mean loss differences carry paired bootstrap 95 % intervals (2000 resamples).
- Reproduce: `node tools/bench-v3.mjs` (about 10 minutes on 12 cores). Output: `evidence/evidence-v3.json` (per-run rows, summaries, definitions).
- Arms: **V3** (`active`), **V2** (`v2` policy: identical to the tagged V2 engine), passive diagnosis, schedule-only experiments, random feasible experiments, conventional alarm, no FABTRACE (`unmonitored`), and six V3 ablations (one V3 change switched off each).

Definitions (also in the JSON): *correct* = first identification is a true component; *wrongAll* = every identification in a run that is not a true component (V2 reports counted only the first); *false identification* = any source named on a fault-free run; *unnecessary intervention* = maintenance, repair, mitigation or re-routing on a fault-free run or against a hypothesis that is not a true component (meter flags excluded); *avoidable loss* = UPW lost to the fault(s) and response, as defined in V2.

## 2. Headline: fresh stress set (850000–850149: 115 faulty, 35 fault-free)

| Metric | V3 | V2 | Difference |
|---|---|---|---|
| False identification on fault-free runs (primary 1) | **0/35** (0 %, CI 0–9.9 %) | 11/35 (31 %, CI 19–48 %) | −11 runs |
| Correct identification (primary 2) | **93/115** (80.9 %, CI 72.7–87.0 %) | 59/115 (51.3 %, CI 42.3–60.2 %) | +34 runs |
| Wrong identifications / all identifications (primary 3) | **7/122** (5.7 %, CI 2.8–11.4 %) | 35/130 (26.9 %, CI 20.0–35.1 %) | |
| Wrong first identification | 5 | 14 | |
| Mean avoidable loss (primary 4) | **311.8 L** | 359.8 L | **−47.9 L** (CI −76.3 to −23.2); V3 better on 39 runs, worse on 5, same on 106 |
| Unnecessary interventions (primary 5) | **7** of 97 | 31 of 89 | |
| Unresolved faulty runs | 17 | 42 | |
| Detected | 100/115 | 95/115 | |
| Intermittent faults identified | 13/20 | 3/20 | |
| Multi-fault components found | 19/40 | 11/40 | |
| Diagnostic water (mean) | 33.6 L | 31.2 L | +2.4 L |
| Maintenance flush water (mean) | 13.0 L | 12.4 L | +0.6 L |
| Lot delay (mean minutes) | 2.8 | 3.6 | |
| Healthy runs with an alarm left open (investigating, nothing named) | 12/35 | 12/35 | same |
| Safety, quality or mass-balance violations | 0 | 0 | |
| Runtime per shift (mean) | 1.8 s | 0.8 s | V3 is slower |

Against the other baselines (fresh stress, mean avoidable loss; difference to no FABTRACE with CI):

| Arm | Correct | FI | Loss | vs no FABTRACE |
|---|---|---|---|---|
| **V3** | 80.9 % | 0/35 | 311.8 L | −187.3 L (−231.2 to −149.0) |
| V2 | 51.3 % | 11/35 | 359.8 L | −139.4 L (−175.7 to −109.2) |
| Schedule-only experiments | 45.2 % | 0/35 | 408.9 L | −90.3 L |
| Random feasible experiments | 46.1 % | 1/35 | 421.9 L | −77.3 L |
| Passive diagnosis | 42.6 % | 1/35 | 427.1 L | −72.1 L |
| Conventional alarm | — | 0/35 | 481.8 L | −17.4 L |
| No FABTRACE | — | 0/35 | 499.2 L | — |

## 3. Fresh standard set (930000–930149: 118 faulty, 32 fault-free)

V3 and V2 are practically identical: 117/118 correct (99.2 %, CI 95.4–99.9 %), 0/32 false identifications, no wrong identifications, mean loss 184.6 vs 184.1 L (V3 − V2 = +0.5 L, CI 0.0 to +1.3; V3 worse on 5 runs, by a few litres each), against 550.9 L with no FABTRACE. Passive 66.1 %, schedule-only 66.9 %, random 72.9 % correct. **V3 gives no improvement on the standard generator, and a very small loss increase.**

## 4. Recovery verification (fresh stress, executed repairs and maintenance)

| Verdict vs truth | V3 | V2 | V3 without `verifyCheck` |
|---|---|---|---|
| Verified, and the fault on that target was really cleared | 53 | 36 | 51 |
| Verified, but nothing real was fixed | 2 | 9 | 1 |
| Failed/partial, although the fix worked | 9 | 12 | 20 |
| Failed/partial, and the fix really did not work | 2 | 13 | 4 |
| Unverified (too little data or not run again) | 10 | 0 | 0 |

The `verifyCheck` change roughly halves false "fix failed" verdicts (20 → 9) at the price of 10 fixes reported as unverified instead of judged.

## 5. Ablations (fresh stress; one V3 change off at a time)

| Switched off | Correct | FI | wrongAll | Loss | What it shows |
|---|---|---|---|---|---|
| nothing (V3) | 93 | 0 | 7 | 311.8 | |
| `lotEffects` | 70 | 4 | 22 | 353.6 | **The lot model is the main source of the gain.** |
| `intermittent` | 81 | 0 | 5 | 323.3 | Intermittent identifications 13 → 4; small loss gain. |
| `xcheckFix` | 93 | 1 | 8 | 311.8 | Prevents one false meter-bias call. |
| `lotRobust` | 93 | 0 | 7 | 311.2 | **No measurable benefit** on the fresh set (0.6 L better without it). Kept because it prevented false calls on development seeds; it is a candidate for removal. |
| `interventionCheck` | 93 | 0 | 7 | 311.3 | 3 deferrals; **0.5 L more loss with the check than without.** Water use is unchanged within noise. The check does not pay off in this simulation. |
| `verifyCheck` | 93 | 0 | 7 | 311.8 | Identification unaffected; affects verdicts only (§4). |

## 6. Historical regression: V2 held-out sets (already inspected, not headline evidence)

- Standard 900000–900099: the `v2` policy reproduces the published V2 figures exactly (83/83 correct, 0/17 FI, 226.3 L vs 570.5 L). V3: 83/83 correct, 0/17 FI, 226.3 L, but **one later wrong identification** (1/84) leading to **one unnecessary intervention**, which V2 did not make.
- Stress 810000–810099: V3 51/70 correct (72.9 %) vs V2 43/70 (61.4 %); false identification 0/30 vs 12/30; wrongAll 3/73 vs 20/94; loss 252.7 vs 265.4 L (−12.7 L, CI −29.6 to +7.6: **not significant**); open alarms on healthy runs 13 vs 10 (V3 slightly worse).

Evidence layout: `evidence/evidence-v3.json` → `sets[name]` = `{ suite, seeds, role, arms, summary: { per[arm], pairedLoss }, rows[] }`. `app/data/evidence.json` (V2) is unchanged.

## 7. Honest reading
- On stressed scenarios (lot variation, drift, dirty data, intermittent and multiple faults) V3 clearly reduces false identifications and needless maintenance and identifies more faults, and this held on fresh seeds.
- On clean scenarios V3 adds nothing and costs a little runtime.
- Three of the six V3 changes (single-lot robustness, intervention check, the cross-check fix beyond one run) show no or negligible effect on the fresh set. The intervention check slightly increased loss.
- 22 of 115 stressed faults are still not correctly identified first, 5 are first identified wrongly, and the multi-fault recall is below half (19/40).
- The simulator generates lot variation the way V3 models it. A real plant may not.
