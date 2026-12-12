# V3 root-cause analysis of V2 weaknesses

Scope: the FABTRACE V2 engine (tag `v2-baseline`), its published figures and the failure cases found on development seeds. Everything here is simulation evidence. Nothing has been validated on a real plant.

## 1. The V2 figures, re-checked

All V2 figures in `VALIDATION_REPORT.md` were recomputed from `app/data/evidence.json` (V2 held-out seeds: standard 900000–900099, stress 810000–810099). They reproduce exactly:

| Set | Figure | V2 report | Recomputed |
|---|---|---|---|
| Standard | correct identification | 83/83 | 83/83 |
| Standard | false identification on normal runs | 0/17 | 0/17 |
| Standard | mean avoidable loss, V2 vs unmonitored | 226.3 vs 570.5 L | same |
| Stress | correct identification | 43/70 (61.4 %) | same |
| Stress | incorrect / uncertain | 2 / 25 | same |
| Stress | detected | 55/70 (79 %) | same |
| Stress | false identification on normal runs | 12/30 | same |
| Stress | mean avoidable loss, V2 vs unmonitored | 265.4 vs 366.4 L | same |

Two **definition problems** make the V2 stress numbers look better than they are:

- **D-1. "Incorrect" counted only the first identification.** Later wrong calls in the same run were invisible (for example a run reported as correct with identifications `MB, T1`, where `T1` was wrong and led to needless maintenance). V3 reports `wrongAll`, every identification that is not a true component, next to the V2 figure.
- **D-2. "Uncertain" mixed two things:** runs where FABTRACE abstained after a real detection, and runs whose only alarm was a false alarm *before* the fault began. V3 keeps the V2 outcome labels for comparability but reports detection and unresolved counts separately.

The 12/30 false identifications on fault-free stress runs (40 %) were the most serious weakness. On V3 development seeds the frozen V2 settings give 16/51.

## 2. Root causes

### RC-1. The "normal" model had no lot-to-lot variability (main cause of false identifications)

V2's normal-operation model treats each tool's draw as a fixed calibration factor learnt online. The stress generator, like a real fab, adds a random per-lot deviation (a few per cent) and slow drift. A lot that draws 4 % more than calibration on a 10 L/min tool is a 0.4 L/min excess for 30 minutes, with exactly the signature of a small tool fault. V2's posterior was overconfident because its calibration uncertainty shrank as if every minute were independent evidence, while the real uncertainty is dominated by *how many lots* have been seen. Result: small tool calls (0.5–1 L/min) on healthy plants, and needless maintenance.

Evidence: dev seeds 6105, 6146, 6187, 6192 and others: V2 names a tool at 0.5–1 L/min with P > 0.99 on a fault-free run; the excess is confined to one or two lots.

Fix (V3): hierarchical lot random effects. Each running lot gets its own column in the evidence matrix with prior N(0, σ_lot²·draw²), and σ_lot is learnt online from completed lots by a predictive method-of-moments estimate (using the calibration in force when the lot started, with an overlap correction), reported as an upper 80 % credible bound so that few lots mean caution. A tool excess that rests on a single lot is held (`diagnosis.held`, reason `single-lot`) until a leave-one-lot-out check shows it does not depend on that lot.

### RC-2. Biased meter-versus-tank imputation (false meter-bias calls)

The independent check for a meter-bias hypothesis (`MB`) compares the shared meter with the UPW tank balance. When meter minutes were missing (dropouts), V2 filled the gap by scaling the observed total by `W/n`. That is biased whenever the missing minutes are not typical (for example a dropout during a high-draw phase), so the meter and the tank "disagreed" when they did not. Dev seed 6050: a healthy plant, z = 13, `MB` identified.

Fix (V3): missing minutes are imputed from the model (`y0 + A·μ`) and the imputation's own variance (meter noise plus lot and calibration uncertainty) is added to the test's variance.

### RC-3. No model for intermittent faults (detected, then abstained)

V2 compares *constant* hypotheses. An on/off valve fault (for example 12 minutes on, 12 off) is detected, but every constant model misfits (fit z of 7 to 600), so V2 correctly refuses to name anything and the loss continues. Dev stress: V2 identified 5 of 32 intermittent faults.

Fix (V3): a two-state Markov-switching (hidden Markov) model per hypothesis, with on-rate, switching rates and onset integrated over grids, compared against the constant family and H0. It is only used when no constant model fits, and an intermittent identification needs P ≥ 0.99, at least two separate on-episodes, at least two lots (for tools), and an on-rate clearly above what one unusual lot could cause.

### RC-4. A correct diagnosis was treated as a reason to intervene

V2 proposed maintenance as soon as a source was identified, even when the faulty tool would not run again before the end of the planning horizon (so the fix saves no water but its flush uses some). Fix (V3): `engine/decision.js` compares the water the fix is expected to save (using the cautious size estimate θ − 1 sd and the scheduled run time of the source after the fix) with the water the fix uses, and defers when it does not pay. Economics are reported with a break-even water price, never used to drive the decision. On simulation this check rarely changes anything (flush volumes are small); its effect is small and is reported as such.

### RC-5. Recovery verification ignored lot noise and data quantity

After a fix, V2 re-measured the remaining excess with an uncertainty that ignored lot-to-lot variability, and any renewed alarm during verification was reported as "the fix failed". One unusual lot right after a successful repair produced a false "failed" verdict. On dev stress, 28 of 96 executed repairs that had actually removed the fault (and left nothing else behind) were reported as failed or partial. V2 could also declare "verified" when the remaining-excess estimate was so uncertain that it was also consistent with the fault still being there.

Fix (V3): the verification estimate includes lot variance (correlated within a lot); a verdict needs the estimate's sd ≤ 35 % of the original size, otherwise the status is `unverified` with reason `insufficient-data`; a renewed alarm whose signature does not match the repaired source is a new incident, not a failed fix; intermittent sources are watched for at least two of their observed on/off cycles.

### RC-6. Stress generator bug

`engine/scenarios.js` could create a supply restriction that ended after the shift. V2 seed 6068 threw "Invalid scenario: restriction end". Fixed by clamping the end to the shift. No previously valid seed changes; both the V2 held-out and the V3 fresh stress seeds are valid.

## 3. What was deliberately not changed

- Detection thresholds (CUSUM), identification threshold (P ≥ 0.95 for constant sources; the new intermittent rule uses 0.99), and the χ² misfit rule are unchanged. False identifications were reduced by fixing the model, not by raising thresholds.
- Placeholder prices in `engine/impact.js` are unchanged.
- The simulator's physics and the standard scenario generator are unchanged.
