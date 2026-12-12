# PS09 Traceability — FABTRACE V3

## Official problem statement

**Theme: Sustainable Technology**

**PS09 — The Vanishing Water**

> A semiconductor fabrication facility consumes enormous quantities of ultrapure water. Water is required in multiple manufacturing stages, including wafer cleaning and rinsing. A small leak, inefficient cleaning cycle or unexpected increase in water consumption can create substantial resource losses. However, water usage is distributed across multiple processes, making it difficult to identify exactly where the losses occur.
>
> Build an intelligent water management system capable of monitoring industrial water consumption, detecting abnormal usage and optimizing water allocation across a simulated semiconductor facility.
>
> The facility cannot simply reduce water consumption everywhere. Certain manufacturing stages require minimum water quality and quantity. Your optimization system must balance water conservation with operational requirements.

This text was supplied for the final release audit on 2026-12-11. Earlier V2/V3 reports that said the official statement was unavailable are historical records of their publication time; they are superseded for current compliance by this matrix and `FINAL_PS09_COMPLIANCE_REPORT.md`.

## Requirement matrix

| Exact official requirement | Implementation location | Algorithm or mechanism | Supporting automated test | Demonstration scenario | Known limitation | Compliance |
| --- | --- | --- | --- | --- | --- | --- |
| Monitor industrial water consumption | `engine/sim.js`, `engine/api.js`, `app/v3-main.js` | Minute-step shared M1 header meter, expected schedule draw, UPW/reclaim tank levels, supply allowance, zone pressure, tool state and sensor-health snapshots | `physics.test.mjs` tests 1, 10; `api.test.mjs`; `v3_frontend.test.mjs` | Twin tools at initial monitoring; Dry spell live allocation | Individual tool flow is an engine estimate, not an individual sensor; no live industrial hardware | Satisfied within the simulation |
| Detect abnormal usage | `engine/controller.js`, `engine/explain.js` | Innovation/residual monitoring with calibration guard, competing hypotheses, credible set and explicit abstention | `diagnosis.test.mjs`, `v2.test.mjs`, `v3.test.mjs` | Twin tools, Hidden leak, Lying meter, Too faint | Detection and diagnosis are bounded by modeled fault families and sensor assumptions | Satisfied within the simulation |
| Optimize water allocation across a simulated semiconductor facility | `engine/allocate.js`, `engine/controller.js`, `engine/sim.js`, `app/v3-main.js` | Strict-priority constrained allocator: UPW process make-up first, reclaim to compatible utility demand next, fresh utility water within allowance; shortfalls and caps are reported | `physics.test.mjs` tests 10–12; `integrity.test.mjs`; `v3_frontend.test.mjs` | Dry spell | This is a transparent priority-based per-minute allocator, not a general multi-period/global optimizer or user-configurable objective solver | Partially satisfied as a general optimization claim; satisfied for the stated model |
| Simulated semiconductor facility | `engine/plant.js`, `engine/sim.js`, `engine/scenarios.js`, factory SVG | Six tools in three zones, wet-process recipes, rinse phases, production lots, UPW plant/tank, reclaim tank, utility users and drain | `integrity.test.mjs`, `physics.test.mjs`, scenario tests | Twin tools, Dry spell, Frozen schedule | Synthetic topology and recipes; not a validated fab model | Satisfied as a simulation |
| Protect minimum water quality | `engine/plant.js`, `engine/constraints.js`, `engine/sim.js` | UPW is process grade; reclaim is utility grade only; reclaim-to-UPW allocations are rejected; isolation flush rules are enforced | `physics.test.mjs` test 11; `constraints.test.mjs` | Dry spell and recovery scenarios | Chemistry such as resistivity, TOC and particles is not simulated; “quality” means grade compatibility and flushing | Satisfied within the abstraction |
| Protect minimum water quantity | `engine/allocate.js`, `engine/controller.js`, `engine/sim.js` | Admission projects tank reserve over a lot; lots are held when supply cannot cover full demand; starvation and unmet demand are recorded | `physics.test.mjs` tests 10, 12; `production.test.mjs` | Dry spell, Frozen schedule | Deadlines can be at risk or lots can be scrapped under severe shortage; the system reports the consequence rather than guaranteeing continuity | Satisfied within the simulation |
| Balance conservation with operational requirements | `engine/constraints.js`, `engine/recover.js`, `engine/decision.js`, `engine/metrics.js` | Qualified tools, hot-lot windows, deadlines, isolation permissions, pressure limits, maintenance downtime, diagnostic water, delay, holds and recovery outcomes are tracked | `production.test.mjs`, `diagnosis.test.mjs`, `physics.test.mjs`, `v3.test.mjs` | Twin tools, Frozen schedule, Dry spell | Economic costs are placeholders; the intervention check is water-focused and does not solve a full production/economic optimization | Satisfied within the simulation; partial for real operations |

## FABTRACE innovation beyond the statement

The core investigation workflow is intentionally retained: monitor expected versus actual demand; compare possible causes; decide whether evidence is sufficient; design a permitted schedule experiment; request approval; execute; update confidence; recommend a correction; and verify recovery. The controller never receives the hidden fault. Judge truth is exposed only after an explicit reveal.

## Evidence and scenarios

- **Twin tools:** ambiguous shared-meter signal, schedule-as-sensor experiment, operator approval/rejection, correction and recovery verification.
- **Dry spell:** 18 L/min fresh cap; the live UI shows UPW process allocation, reclaim utility coverage, production cap and any utility shortfall/lot holds.
- **Frozen schedule:** all lots are hot/fixed; the engine declines unsafe experiments and keeps uncertainty visible.
- **Too faint:** low signal under high meter noise; no unsupported maintenance recommendation.
- **Quiet shift:** normal operation does not create an equipment diagnosis.

## Boundaries

The prototype is offline and simulation-only. It has no real sensors, real fab data, chemistry-quality model, external API, production control authority or industrial validation. Benchmark figures are paired synthetic results; costs are illustrative placeholders. See `SCIENTIFIC_METHODOLOGY.md`, `docs/v3/VALIDATION_REPORT_V3.md`, `docs/v3/LIMITATIONS_V3.md` and `FINAL_PS09_COMPLIANCE_REPORT.md`.
