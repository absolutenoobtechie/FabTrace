# FABTRACE V3 engineering audit

Updates `ENGINEERING_AUDIT.md` (V2) for the V3 engine (tag `v3-frozen`). Everything below was checked by running code, not by reading it alone. The command for each check is given so it can be repeated.

## 1. Recoverability
| Check | Result |
|---|---|
| V2 preserved | Tag `v2-baseline` and branch `v2-fallback` point at the V2 commit (641d585). A V2 worktree was used for equivalence checks. |
| V1 preserved | Tag `v1-baseline` and the reference copy `../fabtrace-v1-ref` are untouched. |
| V2 behaviour inside V3 | Policy `v2` switches every V3 change off. On 60 paired runs (stress 6000–6039, standard 5000–5019) its full event feed and metrics equal the tagged V2 engine's: **0 differences**. Re-run after each V3 step. |
| No remote, no push | `git remote -v` is empty. Nothing was pushed. |

## 2. Integrity (the controller never sees the truth)
| Check | Result |
|---|---|
| Static scan of controller-side files for simulator imports or hidden-state access | `tests/integrity.test.mjs` (V2 files) and `tests/v3.test.mjs` V3-8 (`intermittent.js`, `decision.js`, `impact.js`): pass |
| Snapshots contain no truth | `tests/api.test.mjs`: pass |
| Evaluation-only truth comparisons | Only in `tools/bench-v3.mjs`, `tools/devbench.mjs` and `engine/metrics.js`, after a run has finished |
| Judge truth reveal | `revealTruth()`, `results()`, `compare()` unchanged |

## 3. Correctness and safety
| Check | Result |
|---|---|
| Tests | `node --test tests/*.test.mjs`: **56/56 pass** (46 V1/V2 + 10 V3). Two V2 tests that asserted a V2 *error* (an ablation that falsely blames the meter; an experiment-gain figure) now run on the frozen `v2` policy, with a comment; V3 is checked separately. |
| Plant safety, quality and balance | Zero constraint violations, rejected actions and mass-balance errors in every arm on every benchmark set (see the validation report). |
| Reclaim never to UPW users | Unchanged allocation code; enforced by the plant and audited every minute. |
| Determinism | Same seed and options → identical metrics and event feed (`tests/v3.test.mjs` V3-9). Counter-based RNG; the benchmark is paired. |
| Each V3 flag independently switchable | `tests/v3.test.mjs` V3-10 |
| Generator bug | Stress seed 6068 threw in V2 (supply event ending after the shift). Fixed; no previously valid seed changed. |

## 4. Bugs found and fixed during V3 development
1. **Lot-variance estimator biased toward zero**: it used the already-updated calibration, which had absorbed the lot. Fixed with a predictive residual against the calibration in force at the lot's start.
2. **Lot sd underestimated with few lots**: replaced the point estimate with an upper 80 % credible bound and deferred (rather than discarded) lots that overlap an open alarm.
3. **Crash in the held-diagnosis message** (`cc` null after a single-lot hold). Guarded.
4. **Meter-vs-tank imputation bias** (V2 bug, RC-2 in the root-cause analysis). Fixed.
5. **Renewed alarm during verification always meant "failed"** (V2 behaviour, RC-5). Fixed behind `verifyCheck`.

## 5. Performance
Measured on the development laptop (Node 24, Windows), with other load present: a 360-minute stress shift takes 1.6–3.4 s with the V3 engine (mean 4–9 ms per simulated minute; worst single minutes 45–56 ms during investigations), against about 0.8 s for V2 settings. Acceptable in a Web Worker; a 60 fps animation must not wait on `step()`.

## 6. Known weaknesses and risks (not fixed)
- **Open-ended alarms on healthy stress runs**: V3 keeps investigating instead of naming a small, lot-sized excess. On development seeds this raised open alarms (21 vs 12 of 51); on the fresh set it did not (12 vs 12 of 35); on the V2 held-out stress set it rose slightly (13 vs 10 of 30). Reported as `falseAlarmOpen`.
- **Intermittent model cost** grows with the product of its grid sizes (on-rate × duration × switch-on rate × hypotheses); it runs only when no constant model fits, and is cached every 3 minutes.
- **The intervention check rarely binds** in simulation because flush volumes are small (20–36 L). Its benefit is small and is reported as such.
- **Verification**: a few fixes are now reported as `unverified (insufficient data)` that V2 would have called verified or failed. That is more honest, but less decisive.
- **Thresholds** (CUSUM, P ≥ 0.95 constant / 0.99 intermittent, fit z 4.5, the 35 % verification precision, leave-one-lot-out P ≥ 0.5) were chosen on development seeds and are not validated on plant data.
- **Line endings**: some files were committed with CRLF line endings by the Windows toolchain; use `git diff --ignore-cr-at-eol` to see real changes against V2.
