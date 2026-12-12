# FABTRACE Frontend Integration Guide

This guide is for whoever builds the FABTRACE interface (Codex). The full field reference is in [ENGINE_CONTRACT.md](ENGINE_CONTRACT.md). This page explains how to wire the interface up and which screens the data supports.

## 1. Run the examples first (2 minutes)

```powershell
node examples/quickstart.mjs twins
```
This plays one shift in the terminal and approves every proposal.

```powershell
node tools/serve.mjs
```
Then open http://localhost:5173/examples/minimal.html. It is a deliberately plain page (about 120 lines) that drives the engine through the Web Worker. It shows the status headline, hypotheses, a meter chart, tools, the event log and approve/reject buttons.

Real JSON payloads for every state live in `examples/samples/`: monitoring, anomaly, approval for an experiment, experimenting, approval for a correction, verifying, end of shift, abstaining, truth, results and comparison. Design against these files. Regenerate them after any engine update:

```powershell
node examples/make-samples.mjs
```

There is no build step, no package and no server code. The engine is plain ES modules with no dependencies. Import it from any bundler or straight from a `<script type="module">`.

## 2. Two ways to call the engine

**Main thread** (simplest):
```js
import { createSession, getTopology, listScenarios } from '../engine/api.js';
const topo = getTopology();
const s = createSession({ scenario: { preset: 'twins' } });
s.step(1);
render(s.snapshot());
```

**Web Worker** (recommended for the real app, because `compare()` and benchmarks take seconds):
```js
import { EngineClient } from '../engine/client.js';
const eng = new EngineClient(new Worker(new URL('../engine/worker.js', import.meta.url), { type: 'module' }));
const s = await eng.createSession({ scenario: { preset: 'twins' } });
await s.step(3);
render(await s.snapshot());
```
The methods are identical. The worker versions return Promises.

## 3. The main loop

```js
let lastSeq = 0, playing = false, speed = 3;          // simulated minutes per tick
async function tick() {
  if (!playing) return;
  const r = await s.step(speed);                       // stops early if approval is needed
  const snap = await s.snapshot({ eventsSince: lastSeq });
  lastSeq = snap.lastEventSeq;
  render(snap);                                        // snap.events = only the new events
  if (r.stoppedBy === 'approval') { playing = false; showApproval(snap.pendingApproval); }
  else if (r.done) { playing = false; showEndOfShift(); }
  else setTimeout(tick, 100);
}
```

| Control | Call |
|---|---|
| Start / pause | toggle `playing` (the engine has no clock of its own) |
| Advance one minute | `s.step(1)` |
| Skip to the next thing that matters | `s.runToNextDecision()` |
| Reset | `s.reset()` |
| Select scenario | `createSession({ scenario: { preset: id } })` (list from `listScenarios()`) |
| Sealed random case | `{ scenario: { random: seed } }` or `{ stress: seed }` |
| Speed | the `n` you pass to `step` |

## 4. Approvals (operator in the loop)

Sessions are `approval: 'interactive'` by default. When FABTRACE wants to change anything in the plant, it raises a **proposal** and the session pauses.

```js
const p = snap.pendingApproval;   // { id, category: 'experiment'|'correction', title, summary, consequences, actions, expiresAt }
await s.approve(p.id, { operator: 'Shift lead', note: 'ok' });
await s.reject(p.id,  { operator: 'Shift lead', reason: 'tool needed for hot lot' });
```

- Show `consequences.delayMinutes`, `consequences.waterLitres`, `consequences.lotsAffected` and `consequences.production` next to the buttons.
- Label diagnostic experiments ("test to find out") and corrective actions ("fix") differently. They are separate on purpose.
- If the user lets time run past `expiresAt` with `step(n, { force: true })`, the proposal becomes `expired`.
- `approve()` may return `ok: false` with `reasons` (the plan became unsafe). Show the reason.
- `approval: 'auto'` exists for a non-interactive "autopilot" demo mode.

## 5. Screens the data supports

| Screen / panel | Source |
|---|---|
| Plant map (tanks, header, zones, tools, drains, reclaim) | `getTopology().nodes/pipes` for the layout; `snap.plant` for states; `snap.network.pipes` for flows |
| "Vanishing water" counter | `snap.network.pipes` `P_HEADER.unexplainedLpm`, `snap.water.unexplainedVolumeL` |
| Meter chart (observed vs expected, residual) | `snap.history` (`meter`, `expected`, `residual`, `validReading`) |
| Status banner | `snap.status.phase`, `headline`, `detail`, `confidence` |
| Hypothesis board | `snap.investigation.hypotheses` (probability, magnitude ± sd, location), `credibleSet`, `ambiguity` |
| Probability over time | `snap.investigation.probabilityHistory` |
| "Why this experiment" card | `snap.experiments[i].rationale`, `alternatives`, `rejectedOptions` |
| Prediction preview (two futures diverge) | `snap.experiments[i].preview.withoutChange` vs `withChange`; live version in `snap.traces` |
| Experiment result | `snap.experiments[i].outcome` (verdict, probabilities before/after) |
| Corrective action and recovery | `snap.corrections[i]` (status, `beforeAfter`, verdict) |
| Schedule / Gantt | `snap.lots` (planned vs scheduled vs actual start, hot, held, reassigned) |
| Tank and supply | `snap.plant.tanks`, `snap.plant.supply`, `snap.plant.allocation` |
| Sensor health | `snap.sensorHealth` (dropouts, outliers rejected, noise estimate vs datasheet, meter flagged) |
| Event feed | `snap.events` (`severity` maps to an icon/colour; `refs` link to the experiment, proposal or correction) |
| Judge view: hidden truth | `s.revealTruth()` (show a clear "judge view" marker) |
| Impact / with vs without | `s.results()`, `s.compare(['unmonitored','conventional','passive'])` (`lossSeries` for a cumulative-loss chart) |
| Benchmark evidence | `app/data/evidence.json` (written by `node tools/bench.mjs`) |

### Highlighting the suspect
Use `plant.tools[i].suspicion` and `plant.zones[k].leakSuspicion` (0–1) to tint equipment. The meter bias hypothesis `MB` points at sensor `M1`.

### Honest states the UI must show
- `phase: 'insufficient-evidence'` or `'no-model-fits'`: FABTRACE declines to guess. Show it as a valid outcome, not an error.
- Correction verdicts `partial`, `failed` and `unverified` reopen or qualify the result. Never show them as success.
- `sensorHealth.meterFlagged`: readings are being corrected for a meter gain error.

## 6. Rules

1. Do not import anything from `engine/` except `api.js`, `client.js` and `worker.js`. Do not compute diagnoses, probabilities or savings in the UI.
2. Before the judge view is opened, show nothing that reveals the fault. The snapshot is safe. `listScenarios({ judge: true })`, `revealTruth()`, `results()` and `compare()` are not.
3. Label all outcomes and money as **simulated**. Show `water.costStatus` next to any cost (placeholder prices).
4. Treat unknown future fields as optional. Check `contractVersion` starts with `2.`.

## 7. Existing V1 app

`app/` is the V1 interface. It still runs (`node tools/serve.mjs`, then open `/app/`) but reads engine internals. It is kept only as a reference until the new frontend replaces it.

## 8. Questions and changes

If the interface needs a field that is missing, ask for it to be added to `engine/api.js`. Do not reach into the controller. Field requests are cheap. Keeping the hidden-information boundary intact is the point.
