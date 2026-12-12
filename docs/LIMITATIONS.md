# Limitations and what is (not) implemented

## What FABTRACE is
A software prototype that runs on a **synthetic** model of a six-tool, three-zone wet-process section. It demonstrates a mechanism — creating diagnostic evidence through permitted operational changes — and evaluates it under documented assumptions.

## What it does not claim
- No real fab deployment, real equipment, real sensors or proprietary data.
- No industrial certification, regulatory compliance or validated hydraulic model.
- No guaranteed fault identification, savings, safety or superiority. Results are simulated.
- Pressure limits (95–100%), water grades, the reclaim fraction, recipe profiles, tank sizes, maintenance/repair durations and the "Z2 may not be isolated" rule are modelling assumptions, not specifications.

## Implemented
- Minute-step simulation with a closed water balance checked every step (UPW plant, UPW tank, reclaim tank, utility users, discharge, leakage).
- Hidden faults: tool over-consumption, pressure-dependent zone leak, multiplicative meter bias, none, and two simultaneous tool faults (outside the model).
- Plant-model mismatch: per-tool draw ±2% (clipped to ±5%) and a leak exponent of 1.05–1.35, both unknown to the controller.
- CUSUM detection on innovations; Bayesian comparison of 11 hypotheses with mismatch, magnitude and onset integrated out; absolute fit test; credible sets.
- Experiments: schedule shifts, pressure steps and isolation step tests, ranked by expected information minus cost, with full constraint validation and logged rejections.
- Recovery: maintenance with lot re-routing or shifting, zone pressure reduction plus isolation and repair, meter flagging. Effects are verified from new data, and cases reopen if the anomaly persists.
- Grade-aware allocation, admission control during shortages, infeasibility reporting.
- Five policies; paired seeded benchmark with bootstrap CIs; detectability frontier; 27 automated tests plus a browser end-to-end test.

## Not implemented / known limitations
- **One fault at a time** is the modelled set. Simultaneous faults are detected as "no model fits" and lead to abstention, not separate localisation.
- **Gradual drifts, intermittent faults and leaks that switch on and off** are not modelled hypotheses.
- **Hydraulics are simplified.** Tools are assumed to have flow controllers, so their draw does not depend on header pressure. Pressure dynamics and transients are not simulated.
- **Water quality** is represented by grade rules (UPW vs utility-grade reclaim), not by conductivity or TOC.
- **The schedule is fixed apart from controller actions:** no new lot arrivals and no rescheduling optimiser beyond the moves FABTRACE makes.
- **Forecasting under shortage assumes the current supply limit persists.** A restriction that lifts early can leave lots held longer than necessary.
- **The 0.95 identification threshold is not a calibrated guarantee.** The Evidence view reports the empirical precision of identifications on held-out runs; it applies to this synthetic distribution only. No conformal coverage is claimed.
- **Frontier cells use 6 scenarios each.** Read them as indicative patterns, not precise rates.
- **False alarms:** CUSUM fires occasionally on normal runs (see the Evidence view for the count). These alarms are usually dismissed by the posterior. Such dismissals cost investigation time but no equipment action.
- **Diagnostic water cost is zero by construction** (shifts and pressure/isolation tests draw no extra water). Their cost appears as lot start delay, which is reported. A real step test might have other operational costs.

## What real deployment would need
Equipment-specific constraints and recipe-level flow data. Calibrated, qualified instruments (including a verified tank level and make-up meter). Integration with the MES/scheduler and facility monitoring and control systems. Change-control rules for schedule and valve actions. Hydraulic validation of pressure and isolation tests. Process qualification. Validation on real historical data.
