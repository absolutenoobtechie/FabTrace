# FABTRACE V3: limitations

Read with `docs/LIMITATIONS.md` (V2), which still applies.

## Evidence
- **Simulation only.** Every result comes from a synthetic six-tool, three-zone plant that the same team wrote. No real-world or industrial validation has been performed. The simulator's fault and noise models (including lot-to-lot variation, drift, dropouts, spikes, intermittent faults) are plausible, not measured.
- **The model and the simulator share assumptions.** V3's lot random-effect model matches how the stress generator creates lot variation (a multiplicative per-lot factor). On a real plant the variation could be structured differently (by recipe, by chemical batch, by time of day), and the gains could be smaller.
- **Historical publication note.** This V3 limitations report predates the official PS09 text supplied for the final release. Current traceability is in the root `PS09_TRACEABILITY.md`; the official statement does not change the simulation-only limitations below.
- **One fresh evaluation set** (150 standard + 150 stress scenarios). Confidence intervals are reported; small subgroups (intermittent, multi-fault) have wide intervals.
- **Thresholds were tuned on development seeds** (stress 6000–6199, standard 5000–5099). The fresh set was not used for tuning, but the generator is the same.

## Method
- Lot-to-lot variance is learnt only from lots that finish outside open alarms. Early in a shift, or during a long investigation, FABTRACE relies on its prior (1.2 %) and is cautious.
- The intermittent model assumes two states (on and off) with a constant on-rate. Gradual-and-intermittent or multi-level faults are approximated.
- Multiple simultaneous faults are still found one at a time; the second is investigated after the first is fixed.
- The intervention check weighs water only. Production delay, downtime and labour are reported but not traded off, because the prices are placeholders.
- Verification needs the repaired equipment to run again; a source that stays idle is reported as `unverified`.
- On some sets more healthy-plant alarms stay open (investigating without naming a source) than in V2, so operators can see more "investigating" time.

## Economics
- All prices in `engine/impact.js` are **illustrative placeholders**, unchanged from V2. At these prices most maintenance actions cost more money than the water they save (see the `economics` block and the break-even water price); this is reported as it is, not adjusted.

## Engineering
- V3 uses more CPU during investigations (a few ms per simulated minute on average, worst minutes around 50 ms on a laptop).
- Offline, dependency-free JavaScript. No database, no network, no machine-learning framework, no LLM.
