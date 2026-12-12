# Handover to Codex (frontend)

**State:** the engine is ready for frontend work. Contract v2.0.0 is frozen for this round. Everything is in the local repository. There is no remote yet; GitHub will be set up separately by the team.

## Read in this order
1. [FRONTEND_INTEGRATION.md](FRONTEND_INTEGRATION.md): how to wire it up, the main loop, the screen-to-data map, the rules.
2. [ENGINE_CONTRACT.md](ENGINE_CONTRACT.md): every field, unit and ID.
3. `examples/samples/*.json`: real payloads for every state. Design from these.
4. `examples/minimal.html`: a working, deliberately plain integration (worker + approvals).

## Run
```powershell
node tools/serve.mjs
```
Then open http://localhost:5173/ (the completed V3 Living Blueprint), http://localhost:5173/reference/v1.html (the preserved V1 reference), or http://localhost:5173/examples/minimal.html (the plain contract integration).

```powershell
node examples/quickstart.mjs twins
```
```powershell
npm test
```

## What the V3 frontend makes visible
Ranked by how much it shows what FABTRACE does:
1. **The vanishing water:** header measured vs expected (`network.pipes[P_HEADER]`, `history`).
2. **Competing explanations:** the hypothesis board with probabilities, credible set and the "indistinguishable" pairs (`investigation`).
3. **Why this experiment:** the two predicted futures diverging (`experiments[].preview`, `traces`), with cost, alternatives and the options rejected for safety (`rationale`, `alternatives`, `rejectedOptions`).
4. **The operator decides:** the approval card with consequences (`pendingApproval`).
5. **Fix and prove it:** correction status and before/after (`corrections[].beforeAfter`, verdict).
6. **Honesty states:** insufficient evidence, no model fits, partial or failed recovery, meter flagged, sensor health.
7. **Judge view and impact:** truth reveal, with-vs-without comparison and cumulative-loss chart (`compare()`), the benchmark (`app/data/evidence.json`). Always label these "simulated"; money with "placeholder prices".

## V3 visualization seam

The root factory drawing is isolated in `app/v3-viz.js`. A future factory component can replace the SVG renderer through `renderFactory(svg, { topology, snapshot, selectedNode, onSelect })`; it must use public engine data only, preserve missing readings as missing, and never infer hidden fault truth.

## Non-negotiables
- Import only `engine/api.js`, `engine/client.js` or `engine/worker.js`.
- No diagnosis, probability or saving computed in the UI.
- Nothing from the hidden truth before the judge view is opened.
- Do not present simulated savings as real.

## Known engine behaviours the UI should handle
- `step()` returns `advanced: 0` while an approval is pending (interactive mode). Show the card. Do not loop.
- Some presets end without a diagnosis by design:
  - `frozen`: no experiment permitted;
  - `flicker`: intermittent leak, a modelled limitation;
  - `double`: two faults.
  Show this as a valid outcome.
- `history[].meter` can be `null` (dropout); `validReading: false` marks dropouts and rejected spikes.
- Event `seq` values are strictly increasing. Use `snapshot.lastEventSeq` with `eventsSince`.

## Asking for changes
Missing fields go into `engine/api.js` (an additive minor version). Send the request to the engine owner rather than reading engine internals.
