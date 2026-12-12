# FABTRACE V3: scientific methodology (changes since V2)

Read `SCIENTIFIC_METHODOLOGY.md` first. It still describes the core: a blind controller predicts the shared UPW meter minute by minute from the public production schedule, detects excess with CUSUM, compares 11 hypotheses (H0, tools T1–T6, zone leaks Z1–Z3, meter bias MB) by Bayesian model comparison with per-tool calibration integrated out, designs experiments (schedule shifts, pressure steps, isolation tests) by expected information gain, and verifies corrective actions on fresh data. This document describes only what V3 adds or changes. All of it is deterministic, closed-form or grid-based JavaScript. There is no machine learning, no LLM and no external service.

Every V3 change is behind an option flag (`engine/controller.js`, `V3_FLAGS`) so it can be ablated. The `v2` policy switches all of them off and reproduces the tagged V2 engine minute for minute (checked on 60 paired runs, zero differences).

## 1. Lot-to-lot variability (flag `lotEffects`)

**Model.** Tool i running lot b at minute k draws `d_ik · (1 + m_i + u_b)`, where `d_ik` is the recipe's nominal draw, `m_i` the tool's calibration offset (as in V2) and `u_b ~ N(0, σ_lot²)` a per-lot random effect. In the evidence matrix every lot that ran inside the analysis window gets its own column. The prior for the tool block is the learnt calibration, widened by `σ_lot² / (lots seen on that tool)` (the uncertainty of a tool's mean when only a few lots have been seen); the lot block has precision `1/σ_lot²`. The fault magnitude θ is then compared across hypotheses with *both* integrated out (the V2 Woodbury marginalisation, generalised to dimension NT + number of lots). Rows store their non-zero indices so the extended model stays fast and, with no lot columns, is bitwise identical to V2.

**Learning σ_lot.** When a lot finishes outside any open alarm, its factor `d̂ = Σ A·e / Σ A²` is computed against the calibration **in force when the lot started** (a predictive residual; using the updated calibration would already have absorbed the lot and biases σ_lot toward zero). Method of moments: `σ̂² = (n₀s₀² + Σ(d̂² − σ_m²/ΣA²)) / (n₀ + Σ(1 + 1/n_prior + Σc²))`, where `c` corrects for other lots overlapping in time and `n_prior` is the number of earlier lots on that tool. Prior: s₀ = 1.2 %, weight n₀ = 3. The value used is the **upper 80 % credible bound** (Wilson–Hilferty χ² approximation), clamped to [0.3 %, 8 %]. With few lots the bound is wide, so FABTRACE is cautious; it converges to the estimate as lots accumulate. Lots that overlap an open alarm are deferred and used only if the alarm is dismissed.

**Design.** Experiment design uses the precision of the tool block after marginalising the lot block (`designPrecision`), so information gains account for lot noise.

**Leave-one-lot-out (flag `lotRobust`).** For a tool hypothesis whose size is small relative to lot noise (`mean − 2sd < 3·σ_lot·peak draw`), the posterior is recomputed with each of that tool's lots removed in turn (meter rows and tank windows containing it). The tool is identified only if it still leads and keeps P ≥ 0.5 without its most influential lot; otherwise `diagnosis.held` (reason `single-lot`) and FABTRACE waits for another lot.

## 2. Meter-versus-tank cross-check (flag `xcheckFix`)

The tank balance gives an independent measure of UPW drawn over a window. V2 compared it with the meter total after scaling the observed meter minutes by `W/n` for missing minutes, which is biased when the missing minutes are atypical. V3 imputes each missing minute with the model prediction `y0 + A·μ` and adds its variance `σ_m² + ΣA²(σ_lot² + 0.03²)` to the test variance. A meter-bias identification still needs the independent 3σ disagreement, as in V2.

## 3. Intermittent sources (flag `intermittent`)

**When.** Only when at least 20 meter rows exist and no constant model fits (χ² fit z > 4.5) or the investigation is already in the "no model fits" state.

**Model.** For each tool and zone hypothesis h, the residual `e_k = r_k − A_k·μ` is modelled as `s_k·θ·g_hk + noise`, where `s_k ∈ {off, on}` is a two-state Markov chain and `g_hk` the hypothesis signature (tool activity or leak pressure factor). The noise variance per minute is `σ_m² + aPa + σ_lot²·ΣA²`. The forward algorithm (log-sum-exp) gives the marginal likelihood, integrated over grids of on-rate θ (0.5–8 L/min), mean on-duration (3–25 min) and switch-on rate (1/10–1/90 per min). The constant family (θ fixed on) and H0 are scored on the same residuals, and the intermittent and constant families each get half the prior weight of the hypothesis. Backward smoothing gives P(on) per minute, from which on-episodes, duty cycle and mean on/off durations are read.

**Identification rule.** All of: posterior ≥ 0.99; at least 2 separate on-episodes (each ≥ 3 active rows); for tools, on-episodes in at least 2 different lots; and `θ_on − 2·sd ≥ max(0.5, 2·σ_lot·peak draw)` (one unusual lot cannot fake it). The reported magnitude is the average excess `θ_on × duty`; the on-rate and duty are reported separately.

## 4. Intervention decision (flag `interventionCheck`)

`engine/decision.js`. For a proposed fix: expected water saved = P(diagnosis) × max(0, θ − sd) × minutes the source would be active between the end of the fix and the planning horizon (tool: its scheduled run minutes; leak: all minutes). Cost = flush water of the fix. Act now if the cautious saving exceeds the cost; mitigate (pressure reduction or re-routing) when no window exists; otherwise defer, keep monitoring and re-assess every 15 minutes. A meter flag costs no water and is always applied. Money does not drive the decision: the placeholder prices would encode an invented economy. Instead the assessment reports value at placeholder prices, production cost (lot delay, tool downtime), net value and the **break-even water price** at which the intervention pays for itself, with every other price fixed.

## 5. Recovery verification (flag `verifyCheck`)

- The remaining-excess estimate after a fix includes lot variance (correlated within each lot, `σ_lot²·Σ_lots(Σ g·A)² / (Σg²)²`).
- A verdict needs sd(remaining) ≤ 35 % of the original size. Otherwise FABTRACE keeps watching up to 90 minutes and then reports `unverified` (`insufficient-data`), never a success.
- A renewed alarm during verification: if the diagnosed source's signature has gone (remaining ≤ max(25 % θ₀, 2 sd)) with enough precision, the fix is `verified` and the new deviation is a new incident; with too little data, `unverified`; if reduced but not gone, `partial`; otherwise `failed`. Failed and partial reopen the investigation, as in V2.
- Intermittent sources are watched for at least two of their observed on/off cycles (capped at 90 minutes).

## 6. Unchanged

CUSUM detection and its thresholds, the constant-source identification threshold (P ≥ 0.95), the χ² misfit and abstention rule, the experiment candidate set and safety checks, admission and allocation (reclaimed water is never routed to UPW users; the boundary mass balance is audited every minute), the simulator physics and the placeholder prices.

## 7. Evaluation protocol

Pre-registered in `docs/v3/PREREGISTRATION.md` before any engine change. Development seeds (stress 6000–6199, standard 5000–5099) were used for all tuning. The engine was frozen (tag `v3-frozen`) and then run once on fresh seeds (standard 930000–930149, stress 850000–850149) with all arms paired on identical scenarios. The V2 held-out seeds are reported only as historical regression evidence. Rates carry Wilson 95 % intervals; paired loss differences carry bootstrap 95 % intervals. See `VALIDATION_REPORT_V3.md`.
