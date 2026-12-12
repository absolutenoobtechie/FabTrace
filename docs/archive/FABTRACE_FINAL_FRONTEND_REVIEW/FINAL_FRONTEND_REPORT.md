# FABTRACE V3 final frontend report

## Outcome

The final refinement keeps the existing Living Blueprint identity and scientific engine, but makes the operating story easier to read in the first minute:

> FABTRACE monitors ultrapure water in a simulated semiconductor line. When a shared meter detects waste but cannot locate its source, FABTRACE safely changes the production schedule to create the evidence needed to act.

The default investigation now has five engine-derived stages: **Observe → Investigate → Experiment → Diagnose → Recover**. The primary workspace keeps the factory, the current situation, and the next operator decision visible together.

## What changed

- Added a plain-language semiconductor/process-water proposition and a measured-versus-estimated legend.
- Clarified time controls: Play runs time, +1 minute advances exactly one minute, and Next decision runs until the engine requests a decision.
- Replaced the seven-label progress rail with a five-stage story derived from real event types and status phases.
- Added a sticky operator decision rail when an experiment or corrective proposal is pending.
- Added a schedule-as-sensor explanation directly beside the approval controls. It displays the actual lot, tool, old start, proposed start and engine deadline from the proposal; it does not invent a prediction before the engine provides one.
- Kept the real engine preview for approved experiments and added the plain-language explanation that a separated prediction is evidence, not proof.
- Added a live water-allocation strip from `snapshot.plant.allocation`, supply allowance and tank levels. It shows fresh allowance, ultrapure tank, process draw, reclaim tank and utility coverage, and states the reclaim quality boundary.
- Added definitions for UPW, lot, reclaim, credible set, sigma and information gain in the technical surface.
- Updated Judge comparison wording so the comparison column reports “Excess avoidable loss vs active reference” and does not ambiguously attribute savings.
- Added focused regression coverage for the five-stage story, control vocabulary, allocation surface and comparison wording.

## Visual direction

The implementation retains the warm paper, near-black editorial typography, restrained orange, teal water lines and industrial schematic. Reference review informed the refinement rather than copying any site: [Y Combinator](https://www.ycombinator.com/) reinforced concise proposition-first hierarchy; [Google Antigravity](https://antigravity.google/) reinforced purposeful motion and clear product surfaces; [Unseen Studio](https://unseen.co/) reinforced using motion and composition to invite exploration. FABTRACE remains an original industrial investigation interface.

## The innovation is now visible

The interface shows the innovation in the same place the operator acts:

1. A shared M1 reading is compared with the production plan.
2. Possible causes remain competing; a difference is explicitly labelled “not a diagnosis.”
3. The pending diagnostic proposal explains that changing a permitted lot schedule changes which tools draw together.
4. The real proposal displays the old and new schedule times and the engine’s expected separation and information gain.
5. After approval, the engine preview shows “without change · predictions overlap” and “with change · predictions separate.”
6. The updated confidence, recommendation, approval, execution and recovery verification remain separate states.

This tells the schedule-as-measurement story without requiring a first-time user to know Bayesian terminology.

## Scientific honesty retained

The frontend consumes the public worker/client contract. It does not import controller, simulator or truth internals. Per-tool water remains labelled as an engine estimate; M1 is the shared measured signal. Approval is not execution, execution is not proof, and partial, failed or unverified recovery remains representable. Judge truth and paired policy results remain behind the explicit Judge reveal.

All displayed benchmark and live values originate in the engine snapshot or stored benchmark JSON. Nothing in the new frontend layer fabricates observations, probabilities, prediction curves, costs or recovery outcomes.

## Modified files for this refinement

- `index.html` — proposition, five-stage-friendly controls, measured/estimated legend and allocation mount point.
- `app/v3-model.js` — five-stage event mapping and unambiguous comparison row.
- `app/v3-main.js` — decision copy, schedule-as-sensor panel, allocation rendering, technical definitions and method/glossary additions.
- `app/v3-style.css` — responsive decision rail, allocation strip, schedule instrument treatment and overflow-safe control help.
- `tests/v3_frontend.test.mjs` — regression assertions for the story, allocation surface and comparison wording.

The frozen engine, V2 fallback, benchmark JSON and public contract were not changed by this refinement.

## Remaining limitations

- Historical note: this frontend review predates the official PS09 text supplied for the final release. The current frontend-to-requirement mapping is in the root `PS09_TRACEABILITY.md`.
- The V3 handover evidence does not contain a new detectability frontier; Evidence therefore labels the displayed frontier as the unchanged V2 held-out record.
- The application is simulation-only. It is not validated in an actual semiconductor facility and uses placeholder economic assumptions.
- Browser screenshots were visually inspected through Computer Use but could not be persisted as local image files by the available browser bridge. A screenshot manifest and observed-state record are supplied in `screenshots/README.md`.

## Launch

From the project root run `npm start` (equivalently `node tools/serve.mjs`) and open `http://localhost:5173/`. Run `npm test` to execute the complete suite.
