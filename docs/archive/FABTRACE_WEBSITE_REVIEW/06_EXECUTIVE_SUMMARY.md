# Executive summary

## Bottom line

FABTRACE V3 is a functioning, scientifically honest interactive simulation and a visually distinctive industrial exhibit. The live application genuinely integrates the engine: it detects the shared-meter anomaly, keeps competing causes visible, proposes and executes a real schedule experiment, records operator approval/rejection, identifies a cause from the new evidence, recommends maintenance, verifies recovery from fresh readings, seals truth, and produces a simulation-ground-truth comparison.

The central innovation is implemented and can be demonstrated. It is not yet communicated with the same simplicity as the concept statement. A judge can understand it after reading the diagnostic card, opening technical detail or visiting How it works. A judge exploring alone for three minutes may understand “there is unexplained water” and “FABTRACE recommends a fix,” but may not immediately understand that a production schedule change is being used as a measurement instrument.

## Strongest observed evidence

Twin tools live run:

- `t=51`: `41.3 L/min` measured vs `37.3 L/min` expected, `4.1 L/min` unexplained;
- T1/T2 initially `0.0σ` apart;
- approved L112 shift: `0.0σ` without change vs `13.2σ` with change;
- T2 identified at `100%` after the experiment;
- correction recommendation estimated `555 L` saving, `20 L` action water and `3 min` delay;
- recovery result `0.01 ± 0.46 L/min` after vs `3.77 L/min` before;
- `verified` after all `30/30` verification minutes;
- Judge reveal: actual hidden fault T2, avoidable loss `240 L`, recovery verified, zero constraint violations;
- passive comparison: `840 L` avoidable loss vs `240 L` active in the paired simulation.

These values are simulation outputs, not real semiconductor-factory measurements.

## Hackathon-judge assessment

| Dimension | Assessment |
|---|---|
| Functional completeness | Strong for the observed paths |
| Scientific honesty | Strong |
| Visual distinctiveness | Strong |
| First-time clarity | Moderate |
| Innovation visibility | Moderate; strong after technical expansion |
| PS09 water-monitoring visibility | Strong |
| PS09 allocation/reclamation visibility | Partial; mostly plant-state/background |
| Three-minute self-explanation | Not reliable without narration |
| Evidence credibility | Strong, with high numerical density |

## Most important communication gap

The product currently makes the user operate a sophisticated simulator before it fully explains the problem. The first screen should name the semiconductor/ultrapure-water context and state the innovation in ordinary language. The action card should remain visible while a decision is waiting. The schedule experiment should be shown as “making the causes predict different readings” before introducing σ and nats.

## Essential recommendation set

1. Add the plain-language proposition under the main heading.
2. Make the pending decision rail sticky/first-viewport on laptop layouts.
3. Clarify `Advance` versus `+1 min` versus `Next decision`.
4. Add a compact real-data before/after experiment visual to the decision card.
5. Correct the paired-comparison saving label.
6. Promote measured-versus-estimated and water-grade constraints.
7. Add first-use definitions for UPW, reclaim, lot, σ, nats and credible set.

## What remains honest and should be protected

The application explicitly says it is simulated, not real-factory validation. It keeps V3 fresh results separate from the V2 held-out frontier, reports unresolved and wrong-identification outcomes, exposes placeholder economics, keeps the fault sealed until Judge reveal, and does not equate approval or execution with proof. These are strengths, not clutter to remove.

## Items not verified in this audit

- This website review predates the official PS09 text. The final release maps the official statement in `PS09_TRACEABILITY.md` and audits it in `FINAL_PS09_COMPLIANCE_REPORT.md`.
- The audit used the live in-app browser viewport available through Computer Use. A separate persisted 1280×720 and 1366×768 screenshot set was not produced in this documentation run.
- Browser error/warning logs were empty, but no dedicated long-duration performance benchmark or assistive-technology audit was performed.
- The browser tool displayed full-page captures during the investigation but did not expose a supported local file-writing API for its screenshot bytes. The `screenshots/` folder therefore contains a capture manifest and references rather than fabricated image files; this is the principal deliverable limitation.
- No real semiconductor facility, sensor, water allocation system or financial model was validated.

