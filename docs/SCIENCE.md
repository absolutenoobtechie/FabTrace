# The science behind FABTRACE

Plain-language explanations first, equations second. Every claim here can be checked in the code (`engine/`) or reproduced with `node tools/bench.mjs`.

## 1. The modelled section

Time steps are one minute and a shift is 360 minutes. All numbers are synthetic.

| Element | Model |
|---|---|
| Tools | T1–T6, two per zone (Z1: T1 T2, Z2: T3 T4, Z3: T5 T6). Recipe A (30 min, 294 L) on T1–T3; recipe B (26 min, 280 L) on T4–T6. T3 and T4 are qualified for both recipes. |
| Workload | Lot releases every 44 min. Tools in a zone are usually loaded together (synchronised release, p = 0.75), which is what makes attribution hard. Each lot has an earliest start, latest start (= planned + slack, default 12 min) and deadline (= latest + duration). About 15% are hot lots with fixed start. |
| UPW | 8000 L tank, 600 L planning reserve. Production ≤ 90 L/min at 75% recovery from fresh water; the 25% reject goes to reclaim. |
| Reclaim | 2500 L tank. Receives the reject plus 60% of rinse-phase draw (chemical phases excluded); overflow goes to discharge. Serves utility users only. |
| Utility | 30 L/min of utility-grade demand, served from reclaim first, then from fresh water within the allowance. |
| Fresh allowance | 160 L/min, or reduced during a restriction. |
| Sensors | Shared header meter (σ = 0.35 L/min by default), tank level (σ = 6 L), make-up meter (σ = 0.2 L/min), zone pressure (σ = 0.01 bar), reclaim level, MES tool states. |

**Faults (hidden):**
- Tool over-draw: +δ L/min while the tool runs; the excess goes straight to drain.
- Zone leak: c·(p/p₀)^N₁ L/min continuously, zero while the zone is isolated. Hidden N₁ ∈ [1.05, 1.35].
- Meter bias: reading = (1+b)·true flow.
- Two simultaneous tool faults (outside the model).

The plant's real per-tool draws differ from nominal by ~2% (clipped to ±5%). The controller is not told these values.

**Water balance, checked independently every minute:**

fresh in = utility use + discharge + leakage + Δ(UPW stock) + Δ(reclaim stock)

Inventories are clamped by physics, not by bookkeeping. If demand exceeds what is in the tank plus production, every running lot receives less than its recipe and is scrapped; it can never "complete". The controller's admission control prevents this from happening.

## 2. Observation boundary

The controller receives the meter, tank level, make-up flow, pressures, reclaim level, fresh allowance, MES tool states and the public schedule. It never receives per-tool flows or any part of the fault.

Tests enforce this boundary:
- **5a** — controller modules do not import the simulator or mention hidden fields.
- **5b** — the observation's fields are whitelisted.
- **6** — identical observation streams give identical decisions, whatever the fault is labelled.

## 3. Detection

The schedule gives a nominal draw for each tool every minute (matrix A). The residual is r = meter − Σ nominal. Per-tool mismatch m has prior N(0, 0.03²) and is learned online from rows judged normal (a Gaussian posterior, μ and P). The detector is a two-sided CUSUM (k = 0.5, h = 9) on the standardised innovation:

z = (r − A·μ) / √(σ² + A P⁻¹ Aᵀ)

Rows enter calibration with a 3-minute lag, so a fresh anomaly is not absorbed before it is detected.

## 4. Explaining: eleven hypotheses

For every evidence row (each meter minute, plus a tank-balance row every 20 minutes):

r = θ_h · g_h(row) + A·m + e

| Hypothesis | Signature g on a meter row | On a tank row |
|---|---|---|
| H0 normal | 0 | 0 |
| T_i over-draw | 1 if tool i runs | minutes tool i ran |
| Z_z leak | (p_z/p₀)^1.2, 0 if isolated | sum over the window |
| MB meter bias | expected total flow | **0** — a biased meter does not change the tank balance |

The tank row uses outflow = level(start) − level(end) + Σ make-up, with σ² = 2σ_level² + W·σ_makeup². Consecutive windows skip one minute, so no two windows share a level reading and their errors stay independent.

**Integration.**
- m is integrated exactly. With whitened rows, Σ⁻¹ = I − Ã (P + ÃᵀÃ)⁻¹ Ãᵀ, so only 6×6 systems are solved.
- θ is integrated on a bounded grid (uniform prior): 0.25–12 L/min, or a ±1–15% gain error.
- The onset τ is integrated over every minute from the window start to the alarm (uniform prior). A fault that triggered the alarm must have begun before it.

**Priors after an alarm:** H0 0.2, each tool 0.06, each zone 0.08, meter bias 0.2 (normalised).

**Decision rules.**
- Identify when the top posterior ≥ 0.95, there are ≥ 10 meter rows, and the absolute fit passes. The fit test uses z = (Q_min − dof)/√(2·dof); fit fails above 4.5.
- Dismiss the alarm when P(H0) ≥ 0.95.
- Abstain when the fit fails ("no modelled explanation fits"), or when no conclusion is reached 150 minutes after the alarm.

The 95% credible set and pairwise separations between plausible hypotheses (in σ) are shown, so a user can see *why* two explanations remain tied.

## 5. Choosing an experiment

**Candidates**, each checked by the same validator the plant enforces:
- shift one pending, non-hot lot starting in the next 75 min by −6…+16 min, inside [earliest, latest], deadline kept, no overlap, no outage;
- 95% pressure for 15 min in an idle zone;
- isolate an idle, isolatable zone (Z1 or Z3) for 8 min.

**Scoring.** For the plausible hypotheses (weights w, magnitudes θ̂), predict the mean residual over the next 60 minutes under each plan, including future tank windows. Then compute:

I_LB = −Σᵢ wᵢ log Σⱼ wⱼ exp(−Dᵢⱼ),  Dᵢⱼ = ⅛ (μᵢ − μⱼ)ᵀ Σ⁻¹ (μᵢ − μⱼ)

Σ⁻¹ uses the mismatch posterior updated with the future rows. This is the Kolchinsky–Tracey pairwise lower bound on mutual information for Gaussian mixtures.

**Choice.** Net value = I_LB(plan) − I_LB(no change) − cost. Cost = 0.03 nats fixed (0.05 for isolation) + 0.01 nats per minute of delay. Run the best option only if its net value exceeds 0.04 nats. Budget: 4 experiments and 40 min of delay per incident. One experiment runs at a time, until its observation window closes.

**Explanation.** The pair of hypotheses whose confusability exp(−D) drops most (weighted by plausibility) is named, with its separation before and after — for example "0.0σ → 11.1σ". These numbers come from the same computation that chose the plan.

## 6. Recovery and verification

- **Tool:** a 15-minute maintenance window at the next idle point. Lots in the way are re-routed to a qualified tool or shifted within their window. Running lots finish first. Maintenance clears the fault only if that tool is really faulty.
- **Leak:** the zone goes to 95% pressure immediately, and is isolated and repaired for 25 minutes when a window exists. Otherwise the pressure stays reduced and the repair is escalated.
- **Meter bias:** flag the meter and correct its readings. No equipment action, and no water "saved".
- **Afterwards:** monitoring restarts on fresh data, and the abnormal draw is re-estimated from new rows. A renewed alarm reopens the case.

## 7. Allocation and shortage

Each minute the allocation follows a strict priority order — the closed-form optimum of the small linear programme:
1. UPW make-up from fresh water only;
2. utility demand from reclaim;
3. utility demand from the remaining fresh allowance;
4. any shortfall is reported.

Admission control projects the UPW tank over each due lot's duration at the current production cap. Lots that would cross the 600 L reserve wait, most urgent first. A late lot is logged as infeasible, never run short.

## 8. Evaluation and results (seeds 900000–900099, held out)

**Fairness.**
- Five policies share detection, inference, recovery and allocation code. Only experimentation differs.
- Each runs on the identical scenario and sees only its own measurements.
- Noise is indexed by (seed, stream, minute, channel).

**Scenario mix.** 39 tool faults (1.5–6 L/min), 29 leaks (1.5–6 L/min), 15 meter biases (±3–10%) and 17 normal runs. Meter noise was 0.25–0.70 L/min.

| Policy | Correct source (95% CI) | Wrong | Abstained | Median time to locate* | Mean avoidable loss |
|---|---|---|---|---|---|
| FABTRACE active | **99%** (93–100) | 1% | 0% | 34 min | **135 L** |
| Schedule-only active | 64% (53–73) | 1% | 35% | 44 min | 379 L |
| Random feasible experiments | 65% (54–74) | 2% | 33% | 54 min | 394 L |
| Passive diagnosis | 63% (52–72) | 1% | 36% | 63 min | 401 L |
| Conventional alarm | 0% (by design) | 0% | — | — | 552 L |

\* Minutes after onset. Unresolved runs are counted as the rest of the shift.

**Paired loss difference, active − passive:** −266 L per run, 95% bootstrap CI −352 to −187. Active lost less in 37 runs, more in 0, and tied in 63 (normal, bias and quickly resolved cases).

**Where the gain comes from:**
- **Leaks:** active localised 29/29; passive and schedule-only localised 0/29. Isolation step tests are decisive. Pressure steps alone are usually too weak (§5).
- **Tool faults:** correct in 38/39 (active) and 37/39 (passive). Active is faster (median 12 min sooner on runs both got right), which cut mean loss on tool faults from 210 L to 156 L.
- **Meter bias:** every policy except conventional got 15/15, from the tank cross-check. No experiment is needed, and FABTRACE ran none.

**Costs and safety:**
- Lot start delay totalled 517 min across 100 active runs (about 5 min per run), against 33 min for passive.
- Missed deadlines: 0. Lots completed: 4300/4300 for every policy. Constraint violations, rejected actions and water-balance errors: 0 for every policy.

**False alarms:** CUSUM fired in 2 of 17 normal runs, for every policy. Both alarms were dismissed by the posterior, with no equipment action. No normal run was wrongly identified as faulty.

**Precision of named sources (active):** 98.8% (Wilson 95% CI 93.5–99.8%) at the P ≥ 0.95 threshold. This is an empirical check on this synthetic distribution, not a per-case guarantee.

**Failure cases (reproducible):**
- Seed 900009: a 3.4 L/min T1 fault was identified as **meter bias** by every localising policy. While all six tools ran in near-lockstep, a tool excess and a proportional gain error made similar meter predictions, and the tank windows did not separate them before the threshold was crossed.
- Seed 900020 (random policy only): Z3 leak identified as Z2.

**Detectability frontier** (tool faults, FABTRACE active, 6 runs per cell):

| Fault \ noise σ | 0.2 | 0.4 | 0.8 | 1.2 |
|---|---|---|---|---|
| 5 L/min | 6/6 | 6/6 | 6/6 | 6/6 |
| 3 L/min | 6/6 | 6/6 | 6/6 | 6/6 |
| 2 L/min | 6/6 | 6/6 | 5/6 (1 wrong) | 6/6 |
| 1 L/min | 6/6 | 6/6 | 2/6 (1 wrong) | 1/6 |
| 0.5 L/min | 4/6 (2 wrong) | 3/6 | 0/6 | 0/6 (1 wrong) |

The table shows two expected trends. Below about 1 L/min, faults become comparable to the tools' own draw mismatch (2% of 10–15 L/min ≈ 0.2–0.3 L/min), and wrong calls appear. Higher noise mostly produces abstention rather than error.

**Runtime:** about 80 ms per simulated 6-hour shift (active, Node 22, one core). The full evaluation (500 episodes plus 120 frontier episodes) takes about 2 minutes.

## 9. What would change these numbers
Shorter schedule slack and more hot lots both reduce the room for experiments ("Frozen schedule" preset). So do larger meter noise and smaller faults (the frontier above), and zones that may not be isolated. A fab with fewer synchronised lot releases would make passive diagnosis stronger. All of these can be changed in the setup dialog and re-evaluated.
