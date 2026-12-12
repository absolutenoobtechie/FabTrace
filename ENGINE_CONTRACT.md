# FABTRACE Engine Contract (v2.1.0)

This is the complete interface between the FABTRACE computational engine and any frontend. The frontend must use **only** what is described here. It must not import other `engine/` modules, read the simulator, or compute results of its own.

- Entry point (same thread): `engine/api.js`
- Entry point (Web Worker): `engine/worker.js` + `engine/client.js` (same methods, each returns a Promise)
- Real example payloads: `examples/samples/*.json` (regenerate with `node examples/make-samples.mjs`)
- Version: `CONTRACT_VERSION = '2.1.0'` (V3 engine; 2.1.0 only adds fields, see §10) (also `snapshot.contractVersion`). The major version changes only if a field is removed or changes meaning. New fields may be added in minor versions.

## 1. Architecture

```
 frontend (Codex)                 engine (this repo, zero dependencies, offline)
 ───────────────                  ───────────────────────────────────────────────
 UI clock / animation  ──calls──▶  api.js  FabtraceSession
   step(n), approve(), …               │  owns one Episode = Plant (hidden truth)
 ◀── JSON snapshot + events ───        │                     + Controller (blind)
                                       └─ worker.js / client.js (optional thread)
```

There is no server, no database and no network. The engine is deterministic: the same scenario, policy and sequence of operator commands always give the same result. The frontend owns the play/pause clock. "Play" means calling `step(k)` on a timer. "Pause" means stopping the calls.

Simulation time advances only when the frontend calls `step`, `runToNextDecision` or `runToEnd`. A 6-hour shift (360 minutes) runs in about 0.1–0.4 s in total.

## 2. Conventions

| Quantity | Unit / form |
|---|---|
| Time `t` | integer simulation minutes since shift start (0 … horizon, default 360) |
| Flow | L/min |
| Volume | L |
| Pressure | bar (nominal 4.0). Pressure commands are fractions of nominal (0.95 = 95 %). |
| Probability | 0–1 |
| Information | nats |
| Separation | σ = multiples of measurement noise. Values below 1 mean the two explanations cannot be told apart. |
| Meter-bias magnitude | fraction (0.06 = reads 6 % high) |
| Money | `COST_ASSUMPTIONS.currency`, **placeholder prices** (see §9) |

The numbers are rounded to 2–4 decimals. `null` means "not available" (for example a missing meter reading). Every payload is plain JSON.

**Identifiers** (stable across versions):

| Thing | IDs |
|---|---|
| Tools | `T1`…`T6` |
| Zones | `Z1`, `Z2`, `Z3` (Z2 may not be isolated) |
| Tanks | `UPW_TANK`, `RECLAIM_TANK` |
| Network nodes | `FRESH`, `UPW_PLANT`, `UPW_TANK`, `HEADER`, `Z1..Z3`, `T1..T6`, `RECLAIM_TANK`, `UTILITY`, `DRAIN` |
| Pipes | `P_FEED`, `P_PRODUCT`, `P_REJECT`, `P_HEADER`, `P_Z1..3`, `P_T1..6`, `P_Tn_DRAIN`, `P_Tn_RECLAIM`, `P_Zn_FLUSH`, `P_RECLAIM_UTIL`, `P_FRESH_UTIL`, `P_OVERFLOW` |
| Sensors | `M1` (shared header meter), `LT_UPW`, `FT_MAKEUP`, `PT_Z1..3`, `LT_RECLAIM`, `MES` |
| Hypotheses | `H0` normal, `T1..T6` tool over-consuming, `Z1..Z3` leak in zone, `MB` shared meter bias |
| Lots | `L101`, `L102`, … (`batchId` is the numeric internal id) |
| Proposals | `P1`, `P2`, … per session |
| Experiments | `1`, `2`, … per session (numbered when they start) |
| Corrections | `R1`, `R2`, … per session |
| Events | `seq` integer, strictly increasing |

A hypothesis ID equals the ID of the thing it blames (`T2` means "tool T2 is over-consuming"). Use `hypothesis.location` = `{ type: 'tool'|'zone'|'sensor'|'none', id }` to highlight equipment.

## 3. Static functions

```js
import { getTopology, listScenarios, listPolicies, validateScenario, createSession, CONTRACT_VERSION } from './engine/api.js';
```

| Function | Returns |
|---|---|
| `getTopology()` | `Topology` (§5.1): tools, zones, nodes, pipes, sensors, tanks, recipes, hypotheses, water grades, flush procedure. Static, so fetch it once. |
| `listScenarios({ judge=false })` | `[{ id, name, category, description }]` (13 presets). Add `judge: true` to include `judgeNote`, which describes the hidden fault. Show it only in a judge view. |
| `listPolicies()` | `[{ id, label, experiments, localizes }]` |
| `validateScenario(spec)` | `{ ok, errors[] }` for a custom scenario spec (§4) |
| `createSession(config)` | `FabtraceSession` |

### Scenario categories
`core` (main demo), `operations` (supply shortage), `limits` (honest failure and abstention cases), `v2` (creeping fault, on-and-off leak, dirty data, passing valve).

### Policies
| id | Meaning |
|---|---|
| `active` | **FABTRACE**: detection, diagnosis and active experiments (default) |
| `passive` | Same maths, never experiments |
| `scheduleOnly` | Experiments limited to lot shifts (no pressure or isolation tests) |
| `random` | Random feasible experiments (ablation) |
| `conventional` | Alarm plus blanket pressure reduction, no localisation |
| `unmonitored` | Alarm ignored: the "without FABTRACE" counterfactual |
| `v1` | The V1 engine settings, for before/after comparison |

## 4. Session

```js
const s = createSession({
  scenario: { preset: 'twins' },          // or { random: seed } | { stress: seed } | { spec: {...}, name }
  policy: 'active',                        // default
  approval: 'interactive',                 // default; 'auto' approves everything (benchmarks)
});
```

Custom `spec` (all optional, validated; invalid input throws with a readable message):
```js
{ seed: 7, horizon: 360,
  fault: { type: 'none'|'tool'|'leak'|'bias'|'double'|'multi', target, magnitude, onset,
           profile: 'step'|'ramp'|'intermittent', rampMinutes, period, onMinutes,
           components: [ /* for multi: 1–3 faults of the shape above */ ] },
  noise: { meter: 0.35, level: 6, makeup: 0.2, pressure: 0.01 },   // datasheet values
  slack: 12, lockedFrac: 0.15, syncProb: 0.75, upwInitial: 4200,
  supply: { start, end, cap }, supplyEvents: [{ start, end, cap }],
  realism: { lotVar, driftPerHour, dropout, spikeProb, spikeSize, noiseScale, leakBy, mismatchSd, n1Range },
  flush: { zoneMinutes: 3, zoneRate: 12, toolMinutes: 2, toolRate: 10 } }
```
`target` is a tool index (0–5) for `tool` and a zone index (0–2) for `leak`. Build custom-scenario forms from the topology arrays.

### 4.1 Methods

| Method | Effect / returns |
|---|---|
| `s.t`, `s.done` | current minute, end of shift reached |
| `step(n=1, { stopOnDecision=false, stopOnApproval=true, force=false })` | Advances up to `n` minutes. Returns `StepResult`. |
| `runToNextDecision({ maxMinutes=400 })` | Advances until a decision event (§6) or an approval request |
| `runToEnd()` | Advances to the end of the shift. In interactive mode it stops at every approval request. |
| `snapshot({ include, eventsSince })` | `Snapshot` (§5.2). `include` ⊆ `['history','traces','lots','events']`, all by default. |
| `eventsSince(seq)` | `Event[]` with `seq > seq` |
| `pendingApproval()` | `Proposal` or `null` |
| `approve(id, { operator, note })` | `{ ok, reasons[], proposal }`. Approved actions run from the next minute. |
| `reject(id, { operator, reason })` | `{ ok, reasons[], proposal }` |
| `revealTruth()` | `Truth` (§5.7). **Judge view only**: it records an event and sets `snapshot.session.truthRevealed`. |
| `results({ assumptions })` | `{ available, metrics, impact }`. Available once the shift has ended or the truth has been revealed. |
| `compare(policies=['unmonitored','passive'], { assumptions })` | Same scenario under other policies (§5.8) |
| `exportReplay()` / `FabtraceSession.replay(rec)` | Records operator commands and replays them exactly |
| `reset()` | Restarts the same configuration from t = 0 |

`StepResult = { advanced, t, done, stoppedBy: 'count'|'decision'|'approval'|'end', events: Event[], pendingApproval: Proposal|null }`

**Approval flow.** In interactive mode, when FABTRACE wants to run an experiment or a corrective action, it creates a proposal and the session stops (`stoppedBy: 'approval'`). Until the operator acts, `step()` returns at once with `advanced: 0`. `step(n, { force: true })` lets time run anyway, and the proposal **expires** if its planned start passes. On `approve`, the engine re-checks the plan against the current schedule. If the plan is no longer safe, it becomes `invalidated` and nothing runs. On `reject`, that experiment is not proposed again during the same incident, and a rejected correction is proposed again after 30 minutes.

Protective lot holds during a supply shortage are automatic, because they only defer a start and never run a lot short. They are logged as events.

## 5. Data structures

### 5.1 Topology
`{ contractVersion, units, tools[{id,index,zone,homeRecipe,qualifiedRecipes}], zones[{id,index,tools,isolatable,note}], nodes[{id,kind,label,zone?}], pipes[{id,from,to,grade,sensor}], sensors[{id,kind,unit,location,label}], tanks[{id,capacity,reserve,unit,grade}], upwPlant{productCapLpm,recovery}, reclaim{rinseFraction,servesOnly}, utilityDemandLpm, freshAllowanceLpm, pressure{nominalBar,minFraction}, flushProcedure, recipes{A,B:{name,durationMin,totalL,phases[{name,minutes,drawLpm,reclaimable}]}}, hypotheses[{id,kind,label,location,magnitudeUnit}], waterGrades[] }`

### 5.2 Snapshot
| Field | Content |
|---|---|
| `contractVersion` | `'2.1.0'` |
| `session` | `{ scenario{source,id,name,description}, seed, policy, policyLabel, approval, truthRevealed }` |
| `clock` | `{ t, horizon, done, lastObservedMinute }` |
| `status` | `{ mode, phase, headline, detail, confidence, insufficientEvidence, insufficientReason, incident }` |
| `plant` | `{ tools[], zones[], tanks[], sensors{}, supply{}, allocation{} }` (§5.3) |
| `network` | `{ pipes[{id, expectedLpm, measuredLpm, unexplainedLpm?, basis}], note }` |
| `sensorHealth` | `{ meterNoiseDatasheet, meterNoiseEstimate, dropouts, outliersRejected, meterFlagged, meterCorrectionGain }` |
| `investigation` | §5.4 |
| `experiments` | `Experiment[]` (§5.5) |
| `proposals` | `Proposal[]` (all, any status) (§5.6) |
| `pendingApproval` | `Proposal` or `null` |
| `corrections` | `Correction[]` (§5.6) |
| `production` | `{ lotsTotal, lotsDone, lotsRunning, lotsPending, lotsHeld, lotsScrapped, lateStarts, missedDeadlines, startDelayMinutes, lotsMovedByFabtrace }` |
| `water` | FABTRACE's own estimates (no truth): `{ basis, meteredVolumeL, expectedVolumeL, unexplainedVolumeL, validMinutes, currentUnexplainedLpm, estimatedLossRateLpm, diagnosticWaterUsedL, costPerLitreLost, currency, costStatus }` |
| `lots` | `Lot[]`: `{ id, batchId, tool, recipe, status: pending|running|done|scrapped, hot, held, reassigned, plannedStart, scheduledStart, actualStart, finish, earliestStart, latestStart, deadline, durationMin, requiredL, shiftedByMinutes }` |
| `history` | one entry per elapsed minute: `{ t, meter, meterRaw, expected, residual, validReading, tankLevel, reclaimLevel, makeup, supplyCap, pressure[3], cusum, leading, leadingP }` |
| `traces` | `null`, or, during an investigation, `{ hypotheses[≤3], past[], future[] }` with each point `{ t, expected, observed, byHypothesis{ id: predicted meter } }` |
| `events` | `Event[]` since `eventsSince` |
| `lastEventSeq` | use it as the next `eventsSince` |

**`status.phase`** (use this to choose the visual state): `monitoring` · `investigating` · `experimenting` · `awaiting-approval` · `correcting` · `mitigating` · `verifying` · `resolved` · `insufficient-evidence` · `no-model-fits` · `correction-declined` · `alarm-only` (non-localising policies).

**`status.confidence`**: `none` | `low` (P < 0.7) | `moderate` (0.7–0.95) | `high` (≥ 0.95 or confirmed).

### 5.3 Plant
- `tools[]`: `{ id, zone, state: run|idle|maintenance|isolated|flushing, lot, recipe, phase, minuteInRecipe, recipeMinutes, nominalDrawLpm, expectedDrawLpm, calibration, flushRateLpm, suspicion }`. Here `suspicion` is the posterior probability that this tool is the fault (0 when no investigation is open).
- `zones[]`: `{ id, state: normal|isolated|flushing, pressureBar, commandedPressureFraction, isolatable, flushRateLpm, leakSuspicion }`
- `tanks[]`: `{ id, levelL, capacityL, reserveL?, setpointL?, measured }`
- `sensors`: latest reading per sensor id (`M1` is `null` when the reading is missing)
- `supply`: `{ freshAllowanceLpm, nominalLpm, restricted }`
- `allocation`: `{ upwProductionLpm, utilityFromReclaimLpm, utilityFromFreshLpm, utilityShortLpm, productionCapLpm, upwLimited }`

**Per-tool flow is never measured.** `expectedDrawLpm` is FABTRACE's model (schedule × learnt calibration). The only real water signal on the UPW side is `M1`. In the network view, `P_HEADER.unexplainedLpm` is measured minus expected. That number is the "vanishing water". Animate pipes from `expectedLpm` and show the header discrepancy explicitly.

### 5.4 Investigation
```
{ active, alarm: { raisedAt, changeEstimate, direction: above|below, meanExcessLpm, windowStart, source: cusum|drift|verification, incident } | null,
  hypotheses: [{ id, label, kind, location, probability, inCredibleSet, magnitude: {mean, sd, unit}|null, onsetEstimate }],   // sorted by probability
  credibleSet: [ids covering ≥ 95 %],
  ambiguity: [{ a, b, separationSigma, indistinguishable }],
  entropy, fit: { z, ok, threshold }, thresholds: { identifyAt, dismissAt, minMeterRows, abstainAfterMin },
  evidence: { meterRows, tankRows, windowStart },
  diagnosis: { hypothesis, label, location, probability, magnitude, onsetEstimate, identifiedAt, incident } | null,
  probabilityHistory: [{ t, entropy, p: { H0: …, T1: …, … } }] }
```
FABTRACE reaches a diagnosis only when the leading explanation has P ≥ 0.95, the fit test passes and, for a meter bias, the meter disagrees with the tank balance. Otherwise it keeps investigating. After 150 minutes, or when no explanation fits, it **abstains** (`status.insufficientEvidence = true`).

### 5.5 Experiment
```
{ id, incident, status: running|observed, proposedAt, startedAt, closedAt, observationEnds,
  plan: { kind: shift|pressure|isolate, description, lot?, tool?, zone?, fromMinute, toMinute, deltaMinutes?, deadline?, pressureFraction?, flushMinutes? },
  target: { pair: [hypA, hypB], labels },                        // the ambiguity it is designed to break
  rationale: { text, what, why, separationNowSigma, separationWithoutSigma, separationWithSigma,
               expectedInfoGainNats, costNats, netValueNats, costBreakdown{fixed,delay,water}, horizonsMin, delayMinutes, waterLitres },
  alternatives: [{ description, kind, infoGainNats, costNats, netNats, chosen }],
  rejectedOptions: [{ kind, lot, tool, zone, reason }],          // e.g. hot lot, zone busy, Z2 not isolatable
  preview: { hypotheses:[a,b], withoutChange:[{t,expected,a,b}], withChange:[{t,expected,a,b}] },   // predicted meter traces
  outcome: { verdict: separated|informative|inconclusive, summary, text, entropyBefore, entropyAfter, probabilityBefore{}, probabilityAfter{} } | null }
```
`preview` shows how the plan makes the two explanations predict *different* meter readings. This is the central visual of FABTRACE.

### 5.6 Proposal and Correction
```
Proposal { id, category: experiment|correction, status: pending|approved|rejected|expired|invalidated|withdrawn,
  title, summary, createdAt, expiresAt|null, decidedAt, decidedBy ('auto' or operator name), note, reasons[],
  consequences: { delayMinutes, waterLitres, lotsAffected[], equipment[], production },
  actions: [{ type: shift|reassign|pressure|isolation-test|maintenance|isolate-and-repair|flag-meter, …, text }],
  experiment: plan | null }

Correction { id, incident, kind: maintenance|repair|mitigate|avoid|flag, target, hypothesis,
  status: scheduled|executing|verifying|verified|partial|failed|unverified|mitigating|avoiding|applied,
  approvedAt, window{start,duration,flushMinutes}, completedAt, verifiedAt, summary, verdict,
  beforeAfter: { before, after, afterSd, unit, remainingFraction } }
```
Diagnostic experiments (`category: 'experiment'`) gather evidence. Corrective actions (`category: 'correction'`) fix things. Verification is measured from new data only. A `partial` or `failed` result reopens the investigation, and `unverified` means the repaired equipment never ran again during the check.

### 5.7 Truth (judge view)
`{ faultType, components[{ type, target, hypothesis, magnitude, unit, onset, profile, active, clearedAt, … }], ledger{ leakL, toolExcessL, avoidableLossL, freshInL, reclaimUsedL, dischargeL, diagnosticFlushL, maintenanceFlushL, utilityShortL }, hiddenPlant{ drawMismatch, leakExponent, realism, trueMeterNoise }, trueLossSeries[{ t, leakLpm, excessLpm, trueHeaderFlowLpm }] }`

### 5.8 Results and comparison (truth-based, simulation only)
`results().metrics` contains: `outcome` (correct | incorrect | uncertain | missed | quiet | dismissed | false-alarm | false-identification | alarm-only), `identified`, `identifiedAll[]`, `truthIds[]`, `componentsFound`, `detectDelay`, `localizeDelay`, `falseAlarms`, `avoidableLoss`, `leakLoss`, `excessDraw`, `diagnosticWater`, `maintenanceWater`, `freshIn`, `reclaimUsed`, `utilityShort`, `batchesTotal`, `batchesDone`, `scrapped`, `unfinished`, `missedDeadlines`, `lateStarts`, `delayMinutes`, `experiments`, `corrections`, `recoveryVerdicts[]`, `violations`, `rejectedActions`, `balanceErrors`.

`results().impact` has the form `{ avoidableLossL, freshFeedForLossL, diagnosticWaterL, costs{ waterLoss, diagnosticWater, interventions, production, total }, assumptions }`.

`compare(policies)` returns `{ reference: { policy, metrics, impact, lossSeries[{t, cumulativeLossL}] }, others: [{ policy, label, metrics, impact, lossSeries, versusReference: { waterRecoveredL, netWaterSavedL, extraDelayMin, lotsCompleted, estimatedNetSaving, caveat } }] }`. The reference run is auto-approved so that the comparison is like for like.

## 6. Events

`Event = { seq, t, type, severity: info|warning|critical|action|success, title, text, refs{ hypothesis?, experiment?, proposal?, correction?, lot? }, data{} }`

| type | When |
|---|---|
| `anomaly.detected` | CUSUM, the calibration-drift guard, or a failed verification raised an alarm (`data.source`) |
| `anomaly.dismissed` | the evidence says normal operation (false alarm) |
| `experiment.none` | no worthwhile or permitted experiment (lists the rejected options) |
| `approval.requested` | a proposal needs the operator (`refs.proposal`) |
| `experiment.approved` / `correction.approved` | the operator approved |
| `experiment.rejected` / `correction.rejected` | the operator rejected |
| `approval.expired` / `approval.invalidated` / `approval.withdrawn` | the proposal did not run, and why |
| `experiment.started` / `experiment.observed` | an experiment began / its window closed with an outcome |
| `diagnosis.identified` | a source was named (`data.h`, `data.p`, `data.theta`) |
| `diagnosis.held` | the best explanation was not accepted (for example, the meter and the tank agree) |
| `diagnosis.abstained` | insufficient evidence or no model fits (`data.reason`) |
| `correction.started` / `correction.executing` | a corrective plan was committed / the equipment is out of service |
| `correction.none` | counterfactual policy: the alarm was ignored |
| `recovery.verifying` / `recovery.verified` / `recovery.partial` / `recovery.failed` / `recovery.unverified` | verification results |
| `supply.restricted` / `supply.restored` | the fresh-water allowance changed |
| `allocation.hold` / `allocation.release` / `allocation.infeasible` | protective holds during a shortage |
| `sensor.dropout` / `sensor.outlier` | a missing reading (throttled) / a rejected one-minute spike |
| `judge.truth_revealed` | `revealTruth()` was called |

"Decision events" (the ones that stop `runToNextDecision`) are all of these types except `sensor.*`, `allocation.hold`, `allocation.release`, the `*.approved` types and `judge.*`.

## 7. Hidden-information rule

Snapshots, events, proposals and experiments contain only what the controller knows: sensors, MES states, the public schedule, its own model and its own estimates. They never contain the fault type, location, size, onset, the true per-tool flows or the true loss. Those are available only through `revealTruth()`, `results()` and `compare()`, which are judge and evaluation tools. A test (`tests/api.test.mjs`) checks this.

## 8. Determinism and performance

- Same config plus the same commands gives an identical snapshot (`exportReplay` / `replay`).
- One `step(1)` usually takes under 1 ms. During an investigation the posterior is recomputed every minute. In V3 this costs more (lot random effects and the intermittent model): a full 360-minute stress shift takes about 1–3 s on a laptop, i.e. a few ms per minute on average, with occasional minutes of a few tens of ms. Run sessions in a Web Worker (as `app/worker.js` already does).
- A full snapshot is about 40–200 kB. For 60 fps animation, request `snapshot({ include: [] })` every frame and the full snapshot only when `lastEventSeq` changes or every few minutes of simulated time.

## 9. Assumptions you must display honestly

- Everything is a **simulation** of a synthetic six-tool, three-zone section. Show "simulated" wherever results appear.
- `water.*` contains FABTRACE's estimates. `results()` and `compare()` contain simulator truth.
- Costs use `COST_ASSUMPTIONS`, which are **illustrative placeholder prices**. Show `costStatus` next to any money figure, and never present savings as verified.

## 10. V3 additions (contract 2.1.0)

Every V2 field keeps its name, type and meaning. V3 only **adds** the fields and events below. A V2 frontend keeps working unchanged; it simply does not show the new information. Full migration notes: `docs/v3/API_COMPATIBILITY.md`.

### 10.1 Policies
`listPolicies()` gains `{ id: 'v2', label: 'FABTRACE V2 engine settings' }`: the active policy with every V3 change switched off. It reproduces the tagged V2 engine (`v2-baseline`) minute for minute. Use it for side-by-side comparisons.

### 10.2 Snapshot
| Path | Type | Meaning |
|---|---|---|
| `sensorHealth.lotVariability` | `{ relativeSd, lotsMeasured, note } \| null` | Learnt lot-to-lot variation of tool draw (fraction, upper 80 % credible bound). `null` when the V3 lot model is off (e.g. `v2` policy). |
| `investigation.diagnosis.profile` | `'constant' \| 'intermittent'` | Shape of the diagnosed source. |
| `investigation.diagnosis.intermittent` | `{ rateWhenOn, rateWhenOnSd, dutyCycle, episodes, meanOnMinutes, meanOffMinutes } \| null` | For an on/off source. `magnitude.mean` is then the **average** excess (rate when on × duty cycle). |
| `investigation.diagnosis.intervention` | `Intervention \| null` | The latest "should we intervene now?" assessment (below). |
| `proposals[].assessment` / `pendingApproval.assessment` | `Intervention \| null` | The same assessment attached to a correction proposal. |
| `corrections[].verification` | `{ plannedMinutes, maxMinutes, minutesObserved, readings, profile, reason } \| null` | How the fix was (or could not be) verified. `reason`: `null`, `'insufficient-data'` or `'not-resumed'`. |

**Intervention** = `{ option: 'act-now' | 'defer' | 'mitigate', reason, confidence, expectedWaterSavedL, expectedWaterSavedLowL, interventionWaterL, netWaterL, activeMinutesAfterFix, delayMinutes, downtimeMinutes, economics, alternatives[] }`. `economics` = `{ status, currency, waterSavedValue, interventionWaterValue, interventionFixed, productionCost, net, breakEvenWaterCostPerM3, currentWaterCostPerM3, note }`, computed with the **placeholder** prices. Show `status` next to any money figure. The decision itself uses water, not money.

### 10.3 Modes, phases and statuses
- New controller mode `deferred` → `status.phase = 'correction-deferred'`: a source is identified, but the fix would not save more water than it uses (for example the faulty tool is not scheduled to run again). FABTRACE keeps monitoring and re-assesses every 15 minutes.
- `corrections[].status` can now be `'unverified'` also when there was **too little data** to judge the fix (`verification.reason = 'insufficient-data'`), not only when the equipment never ran again.
- `corrections[].status = 'partial'` can now also follow a renewed alarm during verification.

### 10.4 Events
| Type | When | `data` |
|---|---|---|
| `investigation.pattern` | The evidence fits an on/off (intermittent) source much better than any constant one. Once per incident. | `{ h, p, thetaOn, duty, episodes, fitZ }` (`h` is a hypothesis id such as `T6`) |
| `diagnosis.held` (existing type) | New reason `'single-lot'`: a small excess on a tool rests on one production lot and could be ordinary lot-to-lot variation. | `{ reason: 'single-lot', ... }` |
| `correction.deferred` | A correction was not proposed because it would not pay back in water. | `{ option, expectedWaterSavedL, interventionWaterL, activeMinutesAfterFix }` |
| `recovery.verified` / `recovery.unverified` / `recovery.partial` | Existing types; may now carry `data.reason = 'insufficient-data'`. | |
| `diagnosis.identified` | Existing type; `data.profile` added. | |
