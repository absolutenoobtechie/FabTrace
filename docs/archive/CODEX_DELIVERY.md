# FABTRACE V3 frontend delivery

## Outcome

The root application is now the V3 Living Blueprint frontend: a simplified, operator-first water-forensics workspace built on the existing FABTRACE V2 simulation engine. It keeps the V1 reference implementation at `/reference/v1.html`, preserves the public engine contract, and makes the normal demonstration understandable without prior semiconductor or Bayesian knowledge.

The frontend does not replace the scientific engine. It imports only the public `engine/api.js`, `engine/client.js` and worker contract, and renders observations, proposals, probabilities, events, benchmark values and recovery verdicts returned by that engine.

## What changed

- Replaced the root V2 shell with a V3 editorial/industrial workspace in `index.html`.
- Added `app/v3-main.js`, the single UI controller for session lifecycle, progressive disclosure, approvals, playback guards, scenario switching, truth sealing and view rendering.
- Added `app/v3-viz.js`, a modular SVG factory visualization driven by topology and live snapshots. It includes fresh supply, UPW treatment, tank, shared header, three zones, six tools, reclaim, utility, drain, flow direction, tank levels and measured/estimated state cues.
- Added `app/v3-model.js` for presentation-only mapping of engine snapshots, events, evidence and paired-comparison results.
- Added `app/v3-style.css` for the warm cream, near-black, orange, teal and sage Living Blueprint visual system, responsive layouts and reduced-motion behavior.
- Added `tests/v3_frontend.test.mjs` with real worker-backed behavioral coverage for approvals, rejection, reset, comparison labels, flat frontier data and all scenario presets.
- Updated `tests/frontend_contract.test.mjs` to assert the V3 root while preserving V2 public-contract checks and the V1 reference.
- Updated `README.md` and this report with V3 launch, integration and verification guidance.

The subsequent V3 engine handover integration replaced only the manifest engine modules and added the documented V3 engine modules. No scientific algorithm was rewritten for frontend work; the V2 fallback, assumptions, Git history and V1 reference remain intact. See [CODEX_INTEGRATION_V3_REPORT.md](CODEX_INTEGRATION_V3_REPORT.md) for the manifest and verification record.

## User experience

The default flow is a single investigation story:

1. Observe one minute of real plant readings.
2. Notice the shared meter diverging from the production plan.
3. See possible causes without mistaking residual water for proof.
4. Approve or reject a permitted production change as a test.
5. See the engine's updated confidence and experiment result.
6. Approve or reject a corrective action with water, delay, lot and safety consequences.
7. Watch execution and the separate recovery-verification state.
8. Open the Judge view explicitly to reveal simulator truth and run the paired comparison.

Secondary scientific detail remains available through technical, evidence, plant-state and event-log disclosures. Evidence, Method and Judge views are separate views in the same application rather than a second application.

## Integration interface

### Engine upgrade contract

Keep the frontend on the frozen public session contract documented in `ENGINE_CONTRACT.md` and `FRONTEND_INTEGRATION.md`:

- Create sessions with `EngineClient` and a scenario preset.
- Read `snapshot`, `events`, `pendingApproval`, `investigation`, `history`, `network`, `plant` and `impact` from engine responses.
- Use event sequence numbers and `eventsSince` for incremental event-log updates.
- Treat `approval: 'interactive'` as a real operator gate. Approval is not execution and execution is not proof.
- Keep truth sealed. The controller receives no hidden fault truth; `revealTruth()` is called only after an explicit Judge-view action.
- Do not recalculate probabilities, diagnostic value, recovery verdicts, benchmark statistics or savings in the browser.

The V3 controller deliberately guards asynchronous actions with a busy flag and session epoch. It checks returned `ok` values from approvals, rejects stale responses, prevents playback/manual-step concurrency and keeps correction/recovery status ahead of experiment copy when both are present.

### External factory visualization component

The factory drawing is intentionally isolated in `app/v3-viz.js`. A future visualization can replace the SVG renderer without rebuilding the workspace if it accepts the same adapter inputs:

```js
renderFactory(svg, {
  topology,
  snapshot,
  selectedNode,
  onSelect
});
```

`topology` is the engine topology returned by the session. `snapshot` is the current public snapshot. The renderer may select equipment through `onSelect(nodeId)`, but it must not infer hidden truth or synthesize readings. The current component distinguishes measured header readings from per-tool model estimates and renders missing readings as missing rather than zero.

## Verification

### Automated

```text
npm test
55 tests passed, 0 failed
```

The suite includes all existing engine tests plus V3 behavioral tests for:

- public worker contract and V3 shell
- flat benchmark frontier mapping and dynamic sample counts
- Twin tools interactive experiment and correction approvals through `recovery.verified`
- rejection and reset behavior
- active-baseline comparison labeling and lots-completed values
- all 13 scenario presets initializing and running without runtime failures

Additional syntax checks passed for `app/v3-main.js`, `app/v3-viz.js` and `app/v3-model.js`.

### Browser

The served root was inspected in Chrome through Computer Use at a laptop-class viewport of approximately 1530×844. The browser pass visibly verified:

- fresh Twin tools session with truth sealed and a recognizable factory visualization;
- live `+1 min` readings, animated flow styling and `Next decision` progression;
- diagnostic approval, execution-as-separate-from-proof state and rejection-capable operator rail;
- corrective approval with actual lot, tool, extra-water and delay consequences;
- execution, verifying and measured recovery outcome;
- Judge truth remaining sealed until the explicit reveal;
- revealed truth, actual ledger, active-vs-passive comparison and caveat labeling;
- Evidence values and detectability-frontier cells rendered from stored benchmark JSON rather than dashes;
- the complete scenario catalogue and a fresh Frozen schedule case;
- the Too faint limits case ending honestly at shift end without a fabricated diagnosis;
- the How it works page's plain-language explanation that the schedule becomes a measurement instrument;
- the browser left on a fresh Twin tools session at 000 minutes for manual inspection.

No visible runtime error occurred during the pass. A browser DevTools console capture was not separately collected through the available Computer Use surface; automated worker-backed tests and the rendered workflow were used instead.

## Launch

From the `fabtrace` directory:

```powershell
npm start
```

Open [http://localhost:5173/](http://localhost:5173/). The app must be served over HTTP because it starts an ES-module worker. `node tools/serve.mjs` is equivalent. No external service, paid API, GPU or network connection is required.

For the command-line engine walkthrough:

```powershell
node examples/quickstart.mjs twins
```

For the full test suite:

```powershell
npm test
```

## Preserved V2 checkpoint

Before V3 edits, the working V2 state was archived and verified as:

```text
C:\Users\Lenovo\Downloads\FABTRACE_V2_COMPLETED.zip
SHA256 976F37A3A6C97DEF51CDD11DB4F4395B4AAC97A5DF3774F668FCC1995BECF608
```

The V1 reference remains in `reference/`. No GitHub push was performed.

## Limitations

- This is an offline prototype over a synthetic plant, not a validated semiconductor-factory deployment.
- Benchmark results and recovery outcomes are simulation results. Financial values are placeholder assumptions and are labeled as such.
- Historical note: this V3 delivery report predates the official PS09 text supplied for the final release. Current requirement mapping is in `PS09_TRACEABILITY.md`; the Method view now states the official problem and its simulation-scoped limits.
- Challenging cases such as intermittent and multiple faults can legitimately remain uncertain, partial or unresolved. The frontend preserves those outcomes rather than forcing a successful story.
- The V3 factory visualization is dimensional 2D SVG, not full 3D.
- The browser inspection used a laptop-class viewport; an exact 1280×720 screenshot and a separate DevTools performance/console audit were not captured in this environment.
