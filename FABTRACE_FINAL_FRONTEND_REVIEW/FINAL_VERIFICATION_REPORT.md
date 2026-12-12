# FABTRACE V3 final verification report

## Test results

The pre-refinement baseline was 67 passing tests. After the refinement, the complete command completed successfully:

```text
npm test
1..68
# tests 68
# pass 68
# fail 0
# cancelled 0
# skipped 0
```

The focused frontend file also passed independently: 9 tests, 9 passed. The new regression test covers the five-stage story, the decision-rail vocabulary, the allocation mount and comparison wording. `node --check app/v3-main.js` and `node --check app/v3-model.js` passed.

The existing engine and scientific tests were retained. The full suite still covers water balance, tank bounds, reclaim separation, production constraints, hidden-truth sealing, V2 preservation, V3 flags, intermittent and multi-fault cases, rejection, replay and deterministic comparison.

## Browser verification

The local development server was already running at `http://localhost:5173/`. The actual rendered app was inspected with Computer Use at these explicit viewports:

| Viewport | Result |
| --- | --- |
| 1280 × 720 | no horizontal overflow; factory and decision rail visible |
| 1366 × 768 | no horizontal overflow; primary layout stable |
| 1920 × 1080 | no horizontal overflow; factory visualization scales cleanly |
| 704 × 768 | no horizontal overflow; navigation, controls, story rail and factory remain usable |

Measured DOM checks reported `scrollWidth <= innerWidth` at all four sizes. The first 1280px check exposed a control-help flex overflow; the CSS was corrected and the subsequent check reported `scrollWidth: 1265` for `innerWidth: 1280` with no elements extending past the viewport.

## Complete Twin Tools walkthrough

The observed live flow used real engine values:

1. Initial t=0: live meter and plan were unavailable until the first observation; the operator story started at Observe.
2. Next decision advanced to t=51. M1 measured 41.3 L/min versus 37.3 L/min expected; unexplained difference was 4.1 L/min. The UI said this was not a diagnosis.
3. Next decision advanced to t=54 and paused for a diagnostic approval. The proposal moved lot L112 on T1 from 92 to 90 minutes, with a 134-minute deadline. It displayed 0.0σ without the change and 13.2σ with it, plus 0.095 nats and the engine-supplied cost.
4. Approve test returned a running test state. The primary panel stated that the schedule change was being used as a measurement instrument and displayed the real engine preview: predictions overlap without the change and separate with it.
5. The experiment was observed at t=93. A corrective proposal to maintain T2 for 15 minutes and flush 2 minutes was shown. The engine assessment displayed 555 L expected saved, 522 L cautious floor, 20 L action water and 3 minutes delay.
6. Approve fix entered a separate executing state. The UI explicitly said approval and execution were not verification.
7. Fresh readings entered verifying at t=140. The UI showed the action status as verifying.
8. Recovery reached the verified verdict at t=170: no renewed anomaly for 30 minutes, re-measured abnormal draw 0.01 ± 0.46 L/min versus 3.77 L/min before, and 30/30 readings in the planned verification window.
9. Judge view remained sealed until the explicit reveal. After reveal, the simulator truth showed T2, 240 L avoidable loss, 20 L maintenance water, verified recovery and zero constraint violations.
10. The paired passive comparison completed and displayed 240 L active loss versus 840 L passive loss, `+600 L vs active`, 3 minutes versus 0 minutes delay, and correct versus uncertain outcomes. The view labelled the comparison as simulated and not a verified saving.

## Other interaction checks

- Scenario dialog listed the full catalogue, including Twin tools, Frozen schedule, Dry spell, Too faint, Two at once, On-and-off leak and Dirty data.
- Scenario switching to Frozen schedule reset the clock to t=0 and sealed truth.
- Returning to Twin tools and declining the diagnostic proposal returned a live investigating state, recorded the operator decision, and stated that FABTRACE would not propose that exact action again in the incident.
- Play advanced the clock from 054 to 055 and pause stopped it. The pause-on-decision behavior stopped playback when a decision appeared.
- The +1 minute control is labelled and titled as one-minute stepping; the Next decision control is separately labelled as running to the next engine decision.
- No browser console `error` or `warn` entries were captured during the walkthrough.

## What was not verified

- The browser bridge displayed screenshots but did not expose a supported path to persist those captures as local image files. `screenshots/README.md` records the capture manifest and this limitation.
- No actual semiconductor factory, live sensor, external API or production safety system was available; all observed values are from the local simulator.
- Historical note: this verification report predates the official PS09 text supplied for the final release. Official compliance is audited in the root `PS09_TRACEABILITY.md` and `FINAL_PS09_COMPLIANCE_REPORT.md`.
