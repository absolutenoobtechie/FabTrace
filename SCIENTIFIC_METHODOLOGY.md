# FABTRACE Scientific Methodology (V2)

This document explains what FABTRACE computes and why, and labels every modelling input as **research-supported** (a published source exists for the principle or range) or **synthetic** (chosen for the prototype; not sourced). The V1 derivations, which are unchanged, are in `docs/SCIENCE.md`. This file covers V2 and the provenance of the parameters.

Everything here is a simulation. No real plant data has been used and nothing has been validated industrially.

## 1. The problem as modelled

One production section has six wet benches (T1–T6) in three zones (Z1–Z3). They draw ultrapure water (UPW) from one tank through one header with **one flow meter (M1)**. The water can vanish in three ways:
- a tool draws more than its recipe requires;
- a branch leaks;
- the meter itself reads wrong (the water is not actually lost).

Tools that always run together produce identical meter signatures. Passive monitoring therefore cannot tell them apart, however long it waits.

## 2. Inference (unchanged from V1, summarised)

1. **Expected meter reading:** recipe draw profiles × the production schedule × per-tool calibration factors. The calibration is learnt online with a Gaussian posterior.
2. **Detection:** two-sided CUSUM on standardised innovations (k = 0.5, h = 9).
3. **Explanation:** 11 hypotheses (H0, T1–T6, Z1–Z3, MB). Each predicts a signature over time: a tool excess follows that tool's running state; a leak follows zone pressure with the FAVAD exponent; a meter bias scales the whole reading.
   - The magnitude θ and the onset τ are integrated out on grids.
   - The result is a posterior probability per hypothesis.
4. **Decision:**
   - Identify at P ≥ 0.95 with at least 10 meter rows.
   - Dismiss at P(H0) ≥ 0.95.
   - Abstain when the best model's residuals fail a χ² fit test (z > 4.5), or after 150 minutes without a decision.
5. **Experiment design:** among permitted changes, choose the one that maximises the expected information gain minus its cost, in nats.
   - Information gain is a lower bound on mutual information: the Kolchinsky–Tracey pairwise Bhattacharyya bound.
   - The permitted changes are: shift a non-hot lot within its window; lower a zone's pressure to 95 %; valve off an idle isolatable zone for 8 minutes.

## 3. V2 additions

| Component | Method | Why |
|---|---|---|
| Multi-horizon information | Expected gain averaged over 15, 30 and 60-minute observation horizons | favours experiments that pay off quickly; reduced mean loss 232 → 216 L on development seeds |
| Isolation flush | after any valve-off: zone flush 3 min × 12 L/min, tool flush 2 min × 10 L/min, to drain; production blocked until done | restarting a stagnant UPW branch needs flushing (principle research-supported, numbers synthetic) |
| Flush cost | 0.0005 nats per litre added to experiment cost; isolation fixed cost 0.03 nats | prices water used for diagnosis into the decision |
| Robust CUSUM | per-minute increments clipped at ±4σ | one corrupted reading cannot raise an alarm |
| Outlier rejection | Hampel test (5 robust σ against the median of neighbours), one-minute lag | spikes do not enter the posterior |
| Missing readings | skipped and counted | dropouts are common in real telemetry |
| Online noise learning | meter σ estimated from quiet minutes; datasheet value is the prior (30 pseudo-rows); clamped 0.5–3× datasheet | datasheet noise is optimistic; an underestimated σ turns random wander into "evidence" |
| Calibration-drift guard | alarm when the calibration of any tool moves by more than max(5 %, 4σ) from a reference taken ≥ 30 min after the last reset | slow faults otherwise hide inside the calibration |
| Meter–tank cross-check | a meter bias is accepted only if the meter's integrated volume disagrees with the tank-balance volume by ≥ 3σ | two independent instruments must disagree before an instrument is blamed |
| Verification | the remaining excess is estimated from post-action data with the diagnosed signature; verdict verified / partial / failed / unverified | recovery must be measured, not assumed |
| Operator approval | proposals with consequences (delay, water, lots, equipment); re-validated on approval; expire at their planned start | consequential interventions need a human decision |

## 4. Simulator realism (the "truth" side)

The plant simulator owns quantities the controller never sees. V2 adds:

| Realism feature | Model | Provenance |
|---|---|---|
| Fault profiles | step; linear ramp over `rampMinutes`; intermittent (on `onMinutes` of every `period`) | synthetic |
| Multiple faults | up to 3 simultaneous components of any type | synthetic |
| Hidden tool mismatch | each tool's true draw differs from its recipe by N(0, `mismatchSd`), default 2 %, clipped | synthetic |
| Draw drift | hourly random walk (`driftPerHour`), linearly interpolated | synthetic |
| Lot-to-lot variability | per-lot draw factor (`lotVar`) | synthetic |
| Meter noise misspecification | true σ = datasheet × `noiseScale` | synthetic |
| Dropouts and spikes | missing reading with probability `dropout`; ±`spikeSize`·σ spike with probability `spikeProb` | synthetic |
| Passing valve | an isolated zone still leaks `leakBy` × its leak | synthetic |
| Leak pressure exponent N1 | hidden per scenario, drawn from `n1Range` (default 1.05–1.35; stress 0.5–1.8). The controller assumes 1.2 | **research-supported range**: FAVAD studies report N1 ≈ 0.5 for rigid round holes and ≈ 1.5 or more for flexible pipes and longitudinal cracks, with overall field values around 0.5–2 [3–6] |
| Supply events | fresh-water allowance reduced for intervals | synthetic |

**Independent stress generator.** `stressScenario(seed)` draws all of the above from a separate RNG stream:
- fault mix: tool 30 %, leak 25 %, bias 10 %, multi 10 %, none 25 %;
- profiles: step 50 %, ramp 30 %, intermittent 20 %;
- noise scale 0.7–1.6, N1 range 0.5–1.8, plus realism up to the limits listed in the code.

It was designed to break the controller's assumptions, not to flatter them.

## 5. Parameter provenance

| Parameter | Value | Label | Source / note |
|---|---|---|---|
| Recipes A/B (phases, draw L/min) | see topology | synthetic | shaped like wet-bench sequences (chemical, rinse, dry); not vendor data |
| Fab water split | not used numerically | research-supported context | Singapore PUB guide: ≈ 73 % process, 12 % cooling towers, 11 % scrubbers; ≥ 50 % recycling achievable [1] |
| Water per wafer | not used numerically | research-supported context (vendor figure) | Veolia: ≈ 8,300 L per 300 mm wafer, ≈ 5,700 L of it UPW [2] |
| Rinse share reclaimable (0.6) | 0.6 | synthetic | No rinse-specific figure was found. Consistent in direction with recycling rates in [1] |
| UPW plant recovery (0.75) | 0.75 | synthetic | typical-looking RO recovery; not sourced |
| Tank sizes, header capacity, fresh allowance | see topology | synthetic | |
| Isolation flush durations and rates | 3 min × 12 L/min (zone), 2 min × 10 L/min (tool) | **synthetic** | Stagnation and dead legs degrade UPW quality, so flushing after isolation is standard practice [7–9]. **No source found gives a minimum flush time or velocity.** UPW quality targets are set by SEMI F63 and ASTM D5127 [9] |
| Pressure floor 95 % | 0.95 | synthetic | |
| Meter noise 0.35 L/min | 0.35 | synthetic | |
| FAVAD N1 assumed by controller | 1.2 | research-supported range [3–6] | |
| Detection / decision thresholds | k 0.5, h 9, P 0.95, fit 4.5, 150 min | synthetic, tuned on development seeds only | |
| Costs (`engine/impact.js`) | e.g. 5.0 per m³ UPW | **placeholder** | illustrative only; must be replaced with site data |

## 6. Evaluation protocol
- **Paired design:** every arm (policy or ablation) runs on the identical scenario, with the same workload, fault and noise stream. Differences are attributable to the policy.
- **Seeds:**
  - development 5000+ (standard) and 6000+ (stress) were used for tuning;
  - held-out 900000+ (standard) and 810000+ (stress) were run once, after the engine was frozen.
- **Statistics:** Wilson intervals for rates; bootstrap (2,000 resamples) for paired mean differences.
- **Counterfactual:** "without FABTRACE" is the `unmonitored` policy (the alarm exists but nobody acts). It sees the same faults and data.
- **Ablations:** FABTRACE with one V2 component switched off (robust evidence, noise learning, drift guard, multi-horizon), plus the complete V1 settings.
- Results: VALIDATION_REPORT.md.

## 7. Limits of the method
- The hypothesis set is closed. Anything outside it can only be detected, not explained. In that case the fit test makes FABTRACE abstain.
- Intermittent and simultaneous faults violate the constant-excess, single-fault hypotheses (see ENGINEERING_AUDIT §3).
- The information bound is a lower bound. Experiment ranking is approximate.
- The thresholds are tuned in simulation. A real deployment would need site calibration and a shadow period.

## References
Descriptions say what each source is cited for. Titles were not re-verified for this document: check them before quoting.

1. PUB Singapore water-efficiency guide for wafer fabrication and semiconductor plants (v2): fab water-use split and recycling. https://info.pub.gov.sg/Documents/Water_Efficiency_Wafer_Fabrication_Semiconductor_v2.pdf
2. Veolia microelectronics page (vendor source): water per 300 mm wafer. https://www.veolia.com/en/industries/microelectronics-industry-powering-sustainable-manufacturing.md
3. *Water* (MDPI) 14(13):2067: leakage exponent N1 / FAVAD. https://mdpi.com/2073-4441/14/13/2067
4. Autodesk InfoWater Pro user guide: pressure-dependent leakage, FAVAD N1. https://help.autodesk.com/cloudhelp/ENU/INFWP-UserGuide/files/GUID-C33F20D8-17A4-4D10-9883-FF8D91DF9D04.htm
5. University of Cape Town (OpenUCT) thesis: leakage exponents. https://open.uct.ac.za/bitstreams/52c274e5-4cc8-44c7-b304-335c4d891f70/download
6. Marzola et al. 2021 (University of Ferrara repository): pressure–leakage behaviour. https://iris.unife.it/retrieve/e309ade4-bcf4-3969-e053-3a05fe0a2c94/2021_Water_Marzola.pdf
7. PubMed 11916667: background on stagnation in high-purity water systems. https://pubmed.ncbi.nlm.nih.gov/11916667/
8. MKS Instruments overview of semiconductor UPW (vendor source). https://www.mks.com/n/semiconductor-ultrapure-water
9. SEMI standards document on UPW quality (SEMI F63 context). https://downloads.semi.org/web/wstdsbal.nsf/0/61a812c7e75a26fd882580c7001ee39b/$FILE/6129.pdf
10. Further context on fab water use: https://mdpi.com/2073-4441/18/3/429 · https://semiengineering.com/how-semiconductor-fabs-use-water/ · https://spectrum.ieee.org/amp/fabs-cut-back-water-use-2656442051
