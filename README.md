# FABTRACE — Active Water Forensics

**METANOIA 2026 · PS09 "The Vanishing Water"**

A shared water meter can tell you that a semiconductor production section is wasting water. It usually cannot tell you *where*. When two tools always run together, "Tool A is leaking" and "Tool B is leaking" produce the same meter reading. Waiting longer does not help.

FABTRACE closes that gap by **using the production schedule as a measurement instrument**. When the evidence cannot separate two explanations, it looks for a *permitted* change to future operations that makes them predict different readings. Examples: start one lot two minutes earlier, or valve off an idle zone for eight minutes. It runs that change, watches the result, updates its beliefs, and then acts — or abstains if it still cannot justify a conclusion.

Everything runs on a working simulation of a six-tool, three-zone section with hidden faults, sensor noise and real water accounting. Nothing in the interface is scripted.

## Official PS09 problem and solution

PS09 — **The Vanishing Water**, under the **Sustainable Technology** theme, asks for an intelligent water-management system that monitors industrial water consumption, detects abnormal usage and optimizes water allocation across a simulated semiconductor facility. The facility cannot simply reduce water everywhere: manufacturing stages have minimum water-quality and water-quantity requirements, so conservation must be balanced with operational requirements.

FABTRACE implements this as an offline, simulation-based prototype. It compares the measured shared header meter with schedule-based expected demand, keeps competing causes separate from the anomaly itself, and can use a permitted production-schedule change as a diagnostic measurement instrument. Its water allocator reserves fresh water for the process-grade UPW loop, uses reclaimed water for compatible utility demand before fresh utility water, and holds production lots when the projected UPW reserve would be breached. These are model-scoped capabilities, not claims of real-fab validation or a general-purpose industrial optimizer.

The central innovation is **active water forensics**: when passive monitoring cannot distinguish two possible sources, FABTRACE proposes a safe, operator-approved operational change, observes the new signal, updates confidence and then recommends or defers maintenance. Recovery is measured after execution; approval is never treated as proof of success.

The current root experience integrates the **V4 computational engine (contract `2.2.0`)**, the **3D Digital Twin** (Three.js with automatic 2D SVG fallback), the **With vs Without FABTRACE** side-by-side split-view & 2-minute story demo, and the **Living Blueprint** frontend (`Discover`, `Operate`, `With vs Without`, `Challenge`, `Validate`). The frozen V2 diagnostic policy remains selectable (`policy: 'v2'`), the V3 priority allocation rule remains the default allocation mode (`v3-rule`) with V4 constrained optimization opt-in (`optimized`), and the V1 reference remains at `/reference/v1.html`.

---

## Run it

Requirements: **Node.js 18 or newer.** No packages to install, no internet, no GPU.

```bash
cd fabtrace
node tools/serve.mjs          # or: npm start
# open http://localhost:5173/
```

If Node is unavailable: `python3 -m http.server 5173` from the `fabtrace` folder also works. The app uses ES modules, so it must be served over http:// — it will not run by double-clicking `index.html`.

| Task | Command |
|---|---|
| Run the app | `node tools/serve.mjs` |
| Unit, engine and frontend contract tests | `npm test` |
| Build the static runtime package | `node tools/build-static.mjs` |
| Browser end-to-end demo test | `python3 tests/e2e_demo.py` (needs Python Playwright and Chrome/Chromium) |
| Full evaluation (100 standard + 100 stress held-out scenarios, 11 arms, frontier, ~8 min) | `node tools/bench.mjs` |
| Quicker evaluation | `node tools/bench.mjs --n 30` |

The V2 held-out evaluation writes `app/data/evidence.json`; the integrated V3 benchmark is stored at `evidence/evidence-v3.json`. The **Evidence** view keeps them explicitly labelled and the browser never fabricates benchmark values.

## Using the interface

- **Discover** — a plain-language introduction to process-grade water, shared-meter ambiguity and the schedule-as-sensor idea.
- **Operate** — the live blueprint shows the fresh feed, UPW plant, tanks, shared header, zones, tools, reclaim and drain. Values and animated flows come from the current engine snapshot. Guided mode keeps the story concise; Engineering mode exposes the full telemetry and event history.
- **Challenge** — the complete engine scenario catalogue, including shortage, frozen schedule, faint signal, multiple-fault, dirty-data and intermittent cases. Starting a case creates a new live session.
- **Validate** — links to the methodology, stored V2/V3 evidence and explicit Judge reveal. Stored benchmark numbers are never presented as live plant measurements.
- **Competing explanations** — the investigation rail shows engine probabilities, credible sets, ambiguity, fit context and the actual event log. A residual is kept separate from a diagnosis.
- **Next decision** (N) runs the simulation to the next point where FABTRACE decides something. **Play** (Space) runs continuously; with *pause on decisions* ticked it stops at each one. **+1 min** (→) steps one minute.
- **Scenario → change** opens the complete engine scenario catalogue: core, operations, limits and V2 stress cases. Starting a new case resets the session and keeps truth sealed.
- **Approvals** — diagnostic experiments and corrective actions pause in the rail until the operator approves or rejects them. Approval, execution and proof remain separate.
- **Truth sealed / revealed** (T) opens Judge view only after an explicit reveal. It exposes simulator truth and the simulated ledger, never to the controller.
- **Judge view** runs the paired comparison under another engine policy with the same scenario and noise stream. The delta row is labeled as a comparison against the active reference; prices are explicitly placeholders.
- **Evidence** — the benchmark results. **Method** — how it works, in one page.

## What is in the box

```
index.html            the V3 Living Blueprint shell
app/                  V3 interface, preserved V2 modules, V1 assets, fonts/ (OFL), data/evidence.json
reference/v1.html     preserved V1 reference entry point
engine/               simulation, controller and evaluation — plain ES modules, shared by app, tests and CLI
  plant.js            static model: recipes, tools, zones, tanks, scenario & workload generation
  sim.js              the plant simulator (the only code that knows the hidden fault)
  constraints.js      independent validator used by controller, plant and audit
  model.js            controller's nominal model: schedule → expected meter
  infer.js            Bayesian comparison of 11 hypotheses (mismatch, magnitude and onset integrated out)
  design.js           experiment candidates, constraint checks, expected-information scoring
  controller.js       detection, diagnosis, experiment choice, recovery, verification, allocation
  recover.js          maintenance / repair / isolation planning
  allocate.js         water allocation by grade; admission control under shortage
  episode.js          joins plant and controller one minute at a time
  metrics.js bench.js outcome metrics, paired benchmark, frontier
  rng.js linalg.js    counter-based randomness; 6×6 linear algebra
tests/                node:test suites + Playwright end-to-end demo
tools/                serve.mjs (static server), bench.mjs (evaluation CLI)
docs/                 SCIENCE.md, DEMO.md, DECISIONS.md, LIMITATIONS.md
```

## Engine and frontend contracts

| Document | Content |
|---|---|
| [ENGINE_CONTRACT.md](ENGINE_CONTRACT.md) | Base frontend interface (contract 2.1.0): session API, snapshots, events, approvals |
| [docs/v4/API_CONTRACT_2.2.0.md](docs/v4/API_CONTRACT_2.2.0.md) | Additive V4 contract 2.2.0: allocation modes, scheduler plans, `compareAllocation()`, shortage presets |
| [docs/v4/ALLOCATION_METHOD.md](docs/v4/ALLOCATION_METHOD.md) | V4 constrained water-allocation optimizer and lot-start scheduler |
| [docs/v4/VALIDATION_REPORT_V4.md](docs/v4/VALIDATION_REPORT_V4.md) | V4 shortage & step-test paired simulation benchmarks |
| [SCIENTIFIC_METHODOLOGY.md](SCIENTIFIC_METHODOLOGY.md) | Methods, parameter provenance (research-supported vs synthetic), references |
| [VALIDATION_REPORT.md](VALIDATION_REPORT.md) | Historical V2 held-out results on two suites, baselines, ablations, impact |
| [PS09_TRACEABILITY.md](PS09_TRACEABILITY.md) | Official PS09 requirement matrix, evidence, scenarios and limitations |
| [docs/archive/](docs/archive/) | Archived V1–V3 engineering audits, handover notes, frontend reviews and compliance reports |

The V2 engine adds:
- gradual, intermittent and multiple faults;
- sensor dropouts and spikes, noise misspecification, drift and lot variability, passing valves;
- UPW flushing after isolation;
- an independent stress-scenario generator;
- robust evidence handling;
- operator approval of every intervention;
- measured recovery verification (verified / partial / failed / unverified);
- a judge-safe session API.

V3 adds the simplified operator-first workspace, modular factory SVG renderer, progressive disclosure, browser-safe playback guards, dynamic benchmark mapping, honest recovery presentation and behavioral frontend regression tests. V4 (`contract 2.2.0`) adds constrained water-allocation optimization (`engine/scheduler.js`), allocation comparison (`compareAllocation()`), additional shortage scenarios (`severeDrySpell`, `scrubberSqueeze`), Three.js 3D campus & factory digital twin (`app/v3-3d.js`) with automatic 2D fallback, and the **With vs Without FABTRACE** split-view comparison (`app/x/split.js`). Archived V3 handover reports are in [docs/archive/CODEX_DELIVERY.md](docs/archive/CODEX_DELIVERY.md) and [docs/archive/CODEX_INTEGRATION_V3_REPORT.md](docs/archive/CODEX_INTEGRATION_V3_REPORT.md).

| Task | Command |
|---|---|
| Tests | `npm test` |
| Headless walkthrough | `node examples/quickstart.mjs twins` |
| Integration example | `node tools/serve.mjs`, then open `/examples/minimal.html` |
| Full held-out evaluation (standard + stress, 11 arms, ~8 min) | `node tools/bench.mjs` |

## Validation results (simulated; details in `docs/v3/VALIDATION_REPORT_V3.md`)

The integrated V3 handover was evaluated on fresh paired synthetic scenarios. On the fresh stressed set, V3 correctly identified 93/115 faulty runs (80.9%, Wilson 95% CI 72.7–87.0%), made 0/35 false identifications on fault-free runs, recorded 7 unnecessary interventions, and averaged 311.8 L avoidable loss versus 359.8 L for the frozen V2 policy and 499.2 L with no FABTRACE. The standard set was 117/118 correct for both V3 and V2 (99.2%). These are simulation results, not industrial validation; unresolved cases, false calls, multi-fault limitations, diagnostic water, delay and unverified recoveries remain visible in Evidence.

The preserved V2 results below remain as historical baseline records and are not a V3 claim.

| | FABTRACE V2 | V1 settings | Passive diagnosis | No FABTRACE |
|---|---|---|---|---|
| Standard suite: correct source named | **100 %** [96–100] | 99 % | 64 % | 0 % |
| Standard suite: mean avoidable loss per shift | **226 L** | 243 L | 398 L | 570 L |
| Stress suite: correct / wrong | **61 % / 3 %** | 27 % / 16 % | 40 % / 0 % | 0 % |
| Stress suite: mean avoidable loss per shift | **265 L** | 311 L | 304 L | 366 L |
| Safety violations / water-balance errors (all runs) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |

Known weaknesses, measured on the stress suite:
- false identifications in 12 of 30 fault-free runs;
- intermittent faults stay unresolved;
- multiple faults are mostly unresolved.

Under the placeholder prices, the per-shift money estimate is negative. See the validation report.

The V1 results in `docs/SCIENCE.md` (99 %, 135 L) were measured without flush water and under the V1 assumptions. They remain reproducible from tag `v1-baseline`.

## Honesty notes

FABTRACE is a software prototype on a simulated section. It does not claim real-fab deployment, real hardware, industrial validation, guaranteed identification or guaranteed savings. All parameters are synthetic and documented. See `docs/LIMITATIONS.md`.

The historical requirement-level audit is in [docs/archive/FINAL_PS09_COMPLIANCE_REPORT.md](docs/archive/FINAL_PS09_COMPLIANCE_REPORT.md), the archived judge demo guide is in [docs/archive/FINAL_JUDGE_DEMO.md](docs/archive/FINAL_JUDGE_DEMO.md), and the current V4 limitations and claims are in [docs/v4/LIMITATIONS_V4.md](docs/v4/LIMITATIONS_V4.md) and [docs/v4/CLAIMS.md](docs/v4/CLAIMS.md). The official PS09 wording is recorded verbatim in [PS09_TRACEABILITY.md](PS09_TRACEABILITY.md).

Fonts: Archivo Black, Source Sans 3 and Crimson Text, all SIL Open Font License (licences in `app/fonts/`).
