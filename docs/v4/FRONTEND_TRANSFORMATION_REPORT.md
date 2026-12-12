# FABTRACE V4 frontend transformation report

## Scope

This checkpoint is a presentation-layer upgrade of the authoritative `FABTRACE_V3_PS09_FINAL.zip`. The frozen scientific engine, public contract, stored evidence and existing regression tests remain unchanged. The new experience uses the same worker-backed snapshots, events, approvals, experiments, recovery verdicts and benchmark JSON as the V3 shell.

## What changed

- Added an immersive, keyboard-accessible entrance at `#entrance` with a dimensional SVG blueprint of the simulated plant.
- Added intent routes: Discover (`#discover`), Operate (`#investigate`), Challenge (`#challenge`) and Validate (`#validate`). Existing Evidence, How it works and Judge routes remain available.
- Added a Guided / Engineering switch to the live investigation. Guided mode puts the current situation, uncertainty and next action first; Engineering mode keeps the full telemetry, probability, plant and event details available.
- Added an engine-backed “schedule as a sensor” signature stage. It only renders when the current snapshot contains a pending or completed experiment and uses the proposal’s own schedule, separation and preview fields.
- Made the live water-allocation ribbon and grade boundary remain visible beside the factory visualization.
- Added a scenario catalogue route populated directly from `listScenarios()`. Starting a case creates a new real interactive session; no outcome is prerecorded.
- Added a validation room that links methodology, stored evidence and explicit Judge reveal while clearly separating live simulation from stored benchmark evidence.
- Added static-hosting preparation through `tools/build-static.mjs` and `deploy/static/`. The runtime surface contains no tests or documentation.

## Design decisions

The environment uses cream paper, near-black type, orange intervention accents, teal water and an industrial blueprint vocabulary. Motion is limited to directional water flow, hover depth and route context; it does not fabricate a fault, diagnosis or recovery. `prefers-reduced-motion` disables the new motion.

## Known scope boundary

The authoritative engine is contract 2.1.0. The frontend reads optional future fields only where present and does not invent 2.2.0 allocation, scheduling or quality values. See `INTEGRATION_2_2.md`.

## Verification record

The frozen V3 baseline passed 68/68 tests. The final working copy passes 71/71 with the three new frontend integration/regression tests included. `npm test` and the portable directory form `node --test tests` both pass. On Windows PowerShell, the literal command `node --test tests/*.test.mjs` is not expanded by Node and fails before test discovery; this is a shell portability issue, not a test failure. The exact result is recorded in the final handover report.

Browser verification at 1280×720 covered the immersive entrance, Discover, the complete engine scenario catalogue, Dry spell allocation, Validate, Evidence, the Twin tools experiment approval and recovery path, operator rejection, reset, sealed Judge view, explicit truth reveal and console logs. The browser reported no error or warning entries. Exact 1366×768/mobile viewport captures and a static-host preview were not available in this environment and remain explicit limitations.

