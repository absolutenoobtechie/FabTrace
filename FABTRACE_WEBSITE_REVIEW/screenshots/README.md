# Screenshot capture manifest

The screenshots named below were captured from the live FABTRACE V3 page with Computer Use during this audit. The browser tool displayed full-page images in the audit transcript, including the actual factory, decision cards, charts, Judge view, Evidence page and How it works page. Its supported API did not expose a local file-writing operation for the returned screenshot bytes, so image files could not be persisted without switching to an unsupported browser automation path or fabricating captures.

This limitation is repeated in the reports and is intentionally not hidden. The references are retained so a reviewer can match each explanation to the corresponding live capture in the audit transcript.

| Reference | Observed state |
|---|---|
| `01-fresh-twin-tools.png` | Twin tools at t=000, truth sealed, normal baseline |
| `02-t51-anomaly.png` | t=051, 41.3 measured vs 37.3 expected, 4.1 unexplained |
| `03-t54-diagnostic-proposal.png` | T1 lot shift proposal, 0.0σ vs 13.2σ |
| `04-test-approved.png` | Diagnostic test approved/running |
| `05-t92-correction-proposal.png` | T2 identified, corrective proposal |
| `06-fix-approved-executing.png` | Corrective action scheduled/executing |
| `07-t123-executing.png` | Corrective action executing, verification pending |
| `08-t140-verifying.png` | T2 back in service, recovery verifying |
| `09-t170-verified-recovery.png` | Verified recovery, 30/30 minutes |
| `10-judge-truth-sealed.png` | Judge view before explicit reveal |
| `11-judge-truth-revealed.png` | Simulator truth and ledger revealed |
| `12-judge-comparison.png` | Active versus passive paired comparison |
| `13-evidence-full-page.png` | Full Evidence page, V3/V2 benchmark views |
| `14-how-it-works.png` | Methodology and schedule-as-sensor page |
| `15-scenario-catalogue.png` | All 13 scenario descriptors |
| `16-frozen-schedule.png` | Constrained scenario: hot lots, no experiment |
| `17-two-at-once.png` | Multiple-fault diagnostic proposal |
| `18-rejection-recorded.png` | Operator decline recorded and next-best-option text |
| `19-fresh-reset.png` | Reset Twin tools state at t=000 |

