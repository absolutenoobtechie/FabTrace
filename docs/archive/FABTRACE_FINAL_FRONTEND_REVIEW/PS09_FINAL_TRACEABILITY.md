# PS09 final traceability — historical frontend review

This file records the frontend review completed before the official PS09 statement was supplied. The current official requirement matrix is the root `PS09_TRACEABILITY.md`; this historical file remains useful for the observed UI evidence and must be read with the final compliance report.

| Supplied requirement | Implemented evidence | Where a judge can see it | Assessment |
| --- | --- | --- | --- |
| Intelligent water monitoring | The engine exposes M1 shared-header readings, expected schedule draw, unexplained difference, tank levels, supply, pressure, production and sensor health. | Investigate: Current water readings, shared-meter chart, plant state, factory schematic. How it works explains measured M1 versus estimated tool flow. | Clearly visible |
| Abnormal usage detection | The controller compares measured M1 with expected water and emits anomaly events. The UI separates abnormal usage from equipment diagnosis. | Investigate after the first decision: “Something is using more water than expected,” 41.3 vs 37.3 L/min and 4.1 L/min unexplained. | Clearly visible |
| Distinguishing ambiguous causes | The active experiment changes a permitted lot schedule so predictions separate. | Pending diagnostic approval and the live experiment preview. In the observed Twin Tools run, L112 on T1 moved 92→90 min and separation changed from 0.0σ to 13.2σ. | Clearly visible after one decision |
| Operator-in-the-loop action | Proposals expose consequences, reasons, affected lot/equipment, approval and decline. The engine response `ok` is checked before the UI reports success. | Sticky operator rail in Investigate. | Clearly visible |
| Maintenance recommendation | Contract 2.1.0 assessment fields display expected saving, cautious floor, action water, delay and illustrative economics. | Correction approval card after the experiment. | Clearly visible |
| Recovery verification | Contract recovery verdicts and verification readings are rendered separately from approval and execution. Verified, partial, failed and unverified outcomes remain distinct. | Recovery outcome card and Judge outcome table. | Clearly visible |
| Water allocation optimization | `plant.allocation` is rendered live: UPW production, fresh/reclaim utility flows, shortfall, production cap and `upwLimited`. | Live water allocation strip under the factory; plant-state technical panel; How it works allocation section. | Visible, but operationally supplementary rather than an independent optimization control |
| Reclamation | Reclaim tank and utility loop are visible in the topology. The UI states reclaim is utility-grade and cannot replace UPW users. | Factory visualization, allocation strip and How it works glossary. | Visible and scientifically bounded |
| Production protection | The engine proposal includes production consequences, deadlines, lot windows and action reasons. Supply restrictions can hold lots rather than running them short. | Proposal technical detail, plant-state detail, Frozen/Dry spell scenarios, engine tests. | Partially visible in the default flow; clearer in challenging scenarios |
| Ultrapure-water context | The proposition names a simulated semiconductor line and process-grade water. UPW is defined in How it works. | Initial story header and glossary. | Clearly visible |
| Sustainability outcome | Evidence reports simulated water-loss comparisons, diagnostic water, delay, unnecessary maintenance and recovery outcomes with confidence intervals and caveats. | Evidence and Judge views. | Clearly visible as simulation evidence, not real-world benefit |
| Honest limitations | Unresolved runs, wrong identifications, multi-fault coverage, placeholder costs and V2 frontier provenance are explicit. | Evidence callout, How it works “What stays honest,” Judge caveat. | Clearly visible |

## Engine-to-interface boundaries

- M1 is the measured shared signal. Individual tool flow is an engine estimate and is labelled as such.
- The operator view does not receive hidden fault components or simulator truth.
- Truth is obtained only through the explicit Judge reveal.
- Allocation and reclamation are real engine snapshot fields, not frontend mock controls.
- The V3 Evidence view uses `evidence/evidence-v3.json`; the frontier is labelled as the preserved V2 held-out record because the V3 handover does not include a new frontier.

## Remaining traceability gaps

The current public contract exposes allocation decisions and protective constraints rather than a user-configurable optimization objective. This is a meaningful engine capability, but the website should not claim that it offers an independent global optimizer control. Real industrial validation data remain unavailable.
