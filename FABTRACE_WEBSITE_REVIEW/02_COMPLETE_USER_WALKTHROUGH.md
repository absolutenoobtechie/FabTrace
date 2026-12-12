# FABTRACE complete live walkthrough

This walkthrough records the actual Twin tools interaction observed in the browser. Values below are observed engine/UI values, not illustrative data. Screenshot names refer to live Computer Use captures listed in `screenshots/README.md`; the available browser tool displayed them in the audit session but did not provide a supported way to persist its returned image bytes as local files. That limitation is recorded explicitly rather than presenting reconstructed images as screenshots.

## 1. Fresh start — normal plant

**Reference:** `01-fresh-twin-tools.png` (live capture displayed in the audit session)

- **What is happening?** Time is `000 / 360 min`, truth is sealed, and the controller has not observed a minute yet.
- **What did the engine calculate?** No measured or expected meter value is available; estimated volume is `0 L` and valid minutes are `0`.
- **What should the user understand?** FABTRACE is waiting to build a baseline from real simulation observations. No fault is visible or implied.
- **What should the user do next?** Use `Advance`, `+1 min`, or `Play`.

The factory visualization shows the complete network but uses dashes/“reading unavailable” until observations exist. This preserves missingness instead of silently turning it into zero.

## 2. First abnormal reading

**Reference:** `02-t51-anomaly.png`

The `Advance` story control took the simulation from `t=0` to the next decision at `t=51`, rather than one minute. The simulation then displayed:

- M1 measured `41.3 L/min`;
- plan expected `37.3 L/min`;
- unexplained difference `4.1 L/min`;
- estimated volume `12 L` over `51` valid minutes;
- possible causes led by shared meter bias at `44.9%`, with T1/T2/T4 at `13.8%` and T3 at `10.1%`.

The UI correctly said that detection shows something is wrong, not where. It also explained that MB and T3 still looked alike and that the shared meter needed a permitted test.

## 3. Diagnostic decision

**Reference:** `03-t54-diagnostic-proposal.png`

At `t=54`, the status became “A decision is waiting for you.” The proposal was:

> Experiment: move lot L112 on T1 -2 min

The UI explained that T1 and T2 were `0.0σ` apart on current evidence. It proposed moving L112 from `92` to `90` minutes, within the permitted start window and before its deadline at `134`. Without the change, predictions would remain `0.0σ` apart; with it, the engine expected `13.2σ` separation. The card showed `0 min` delay, `0 L` extra water, lot `L112`, equipment `T1`, expected information gain `0.095 nats`, cost `0.05`, and expiry `t=89`.

The operator controls were `Approve test` and `Decline`. The consequence summary was clear, although the card sits below the main story/factory at the narrow audit viewport and the story says “right-hand panel” even when the layout is effectively a vertical page.

## 4. Diagnostic approval and execution

**Reference:** `04-test-approved.png`

After `Approve test`, the status reported “Approved — execution is separate from proof.” The situation changed to “A small schedule change is separating the possible causes.” The test was marked running, separation after change was `13.2σ`, and water used was `0 L`.

This wording is scientifically honest: approval is not proof. The visible progress rail moved to Test, and the page retained the possible-cause context.

## 5. Identification and corrective proposal

**Reference:** `05-t92-correction-proposal.png`

At `t=92`, the engine reported the experiment result and identified T2 with `100%` confidence. The event log recorded T1 changing from `21%` to `0%`, T2 from `21%` to `100%`, and uncertainty from `1.79` to `0.00 nats`.

The correction card proposed:

> Maintain T2 for 15 min from 122 min, then flush 2 min; L118 → 139 min. Running lots finish first.

The card showed expected save `555 L`, cautious floor `522 L`, `20 L` action water, `3 min` delay, lot `L118`, equipment `T2`, the recommendation “Act now,” and a placeholder break-even water price of `89.8 USD/m³`. It explicitly stated that water safety, not money, controls the decision. The operator could `Approve fix` or `Decline`.

This is the clearest screen in the product because it answers what to do, why, who/what is affected, water cost, delay and expiry in one place.

## 6. Corrective execution

**Reference:** `06-fix-approved-executing.png`, `07-t123-executing.png`

After `Approve fix`, the status again said approval is separate from proof. The action moved through scheduled and executing states. During execution the card showed before `4 L/min`, after-so-far `—`, and explained that verification remained separate. At `t=123`, the header was `8.6 L/min` measured versus `8.8 L/min` expected, with `-0.2 L/min` unexplained.

The interface did not claim success while the fix was running.

## 7. Recovery verification

**Reference:** `08-t140-verifying.png`, `09-t170-verified-recovery.png`

At `t=140`, the situation was “Did the fix work? Fresh readings are checking.” The action status was `verifying`, T2 was back in service, and the interface explicitly said that approval and execution were complete but verification was still separate.

At `t=170`, the final measured result was:

- no renewed anomaly for 30 minutes;
- re-measured abnormal draw `0.01 ± 0.46 L/min`;
- pre-action abnormal draw `3.77 L/min`;
- verdict `verified`;
- before `4 L/min`, after `0 L/min`;
- `30` readings over a planned `30` minute window.

The estimated cumulative volume at the end was `243 L` over `170` valid minutes. The recovery card said the engine verified the repair from fresh readings.

## 8. Judge view — truth sealed

**Reference:** `10-judge-truth-sealed.png`

Judge view first opens with `TRUTH SEALED`. It explains that the hidden fault stays hidden and that the operator view receives observations, possible causes, decisions and measured recovery, not the simulator answer. The user must explicitly click `Reveal simulator truth`.

This is a strong trust boundary. The sealed state remained visible until the explicit reveal.

## 9. Judge reveal and comparison

**Reference:** `11-judge-truth-revealed.png`, `12-judge-comparison.png`

After the reveal, the Judge view showed:

- actual hidden component `T2`, tool/step, `4.0 L/min`, onset `t=36`;
- avoidable loss `240 L`;
- tool excess `240 L`;
- diagnostic flush `20 L`;
- maintenance flush `0 L`;
- recovery verified;
- production delay `3 min`;
- constraint violations `0`.

The paired comparison against `Passive diagnosis` showed active avoidable loss `240 L` and passive `840 L`; the passive policy therefore lost `600 L` more in this run. Active identified T2 and was correct; passive remained uncertain. Both completed `42` lots. The chart is correctly labelled as a simulation estimate on a synthetic plant with placeholder prices and not a verified industrial saving.

The label “WATER SAVED VS ACTIVE BASELINE” is still ambiguous because the active reference column displays `0 L` while the passive column displays `600 L`. A judge can infer the intended comparison, but the phrasing should be changed to “Passive loss above active reference” or “Active saved 600 L versus passive.”

## 10. Evidence page

**Reference:** `13-evidence-full-page.png`

The Evidence page is a complete editorial benchmark view with explicit caveats:

- V3 fresh simulated standard/stress scenarios;
- V2 frozen comparison;
- neither is real-factory measurement or validation;
- contract `2.1.0`;
- generated timestamp observed during the audit.

Observed metric band:

- V3 stress correct `80.9%`, 95% CI `72.7–87.0%`, fresh 150-run set;
- false identification `0` runs;
- unnecessary maintenance `7` jobs;
- `48 L` less loss than V2, CI `23–76 L`.

Fresh standard comparison: V3 and V2 each showed `99.2%`, one unresolved run, and mean loss around `185 L`; No FABTRACE showed `0%` and `551 L`. Fresh stress comparison: V3 `80.9%`, false ID `0`, needless maintenance `7`, mean loss `312 L`; V2 `51.3%`, false ID `11`, needless maintenance `31`, mean loss `360 L`; No FABTRACE `0%`, mean loss `499 L`.

The page also displayed V3's `17` unresolved stress runs, `7` wrong identifications across named components, and `19 of 40` multi-fault components found. The detectability frontier was clearly labelled as the V2 held-out record, not a new V3 benchmark.

## 11. How it works page

**Reference:** `14-how-it-works.png`

The page opens with “The schedule becomes a sensor.” It explains the loop: observe the meter, notice a change, compare possible causes, design a safe test, operator decides, remeasure, fix or abstain, verify. It clarifies that M1 is the shared measured signal, individual tool flow is a model expectation, UPW is process-grade, reclaim is utility-grade, and the engine returns probabilities, credible sets, test value, intervention assessments and recovery verdicts.

The page is the best conceptual explanation but is a secondary navigation destination. A first-time user is unlikely to discover it before operating the main simulation.

## 12. Scenario catalogue and difficult paths

The case dialog displayed all 13 safe descriptors: Twin tools, Hidden leak, Leak behind a valve, Lying meter, Quiet shift, Dry spell, Frozen schedule, Too faint, Two at once, Creeping fault, On-and-off leak, Dirty data and Passing valve. It also said that the controller sees sensor and production observations only and that the fault remains sealed until Judge view.

Observed Frozen schedule behavior: every lot is hot and no experiment is allowed. At `t=51`, the anomaly was visible (`41.3` measured vs `37.3` expected, `4.1` unexplained) but no decision was waiting. The engine explained that pressure tests were rejected because the relevant lots had fixed starts; the best option gained only `0.004 nats` for a cost of `0.03`, so it was not worth doing.

Observed Two at once behavior: at `t=53`, nine causes remained credible and FABTRACE proposed isolating idle Z3 for eight minutes, followed by a three-minute flush. It showed `36 L` extra water, `0 min` delay, and predicted `42.3σ` separation with the test. After clicking `Decline`, the UI recorded the decision and said the same test would not be proposed again in the incident while it searched for the next safe option.

## 13. Controls and diagnostics

`+1 min` advanced from `000` to `001`; `Play` changed to `Pause` and advanced at the selected `3 simulation minutes per second`; clicking `Pause` returned the status “Paused by operator.”; Reset returned to `000` and truth sealed. Browser diagnostics after the audit returned no warnings or errors from the available log surface.

