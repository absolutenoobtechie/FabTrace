# FABTRACE innovation and PS09 mapping

This document maps the observed website to the pre-release team brief and distinguishes visible product behavior from background engine capability. It predates the official PS09 text supplied for the final release; use the root `PS09_TRACEABILITY.md` and `FINAL_PS09_COMPLIANCE_REPORT.md` for current official mapping.

## The proposed innovation versus the implemented experience

### Proposed concept

Use permitted production changes as diagnostic instruments. If two sources produce the same shared-meter pattern under the original schedule, move a lot, step a pressure or isolate an idle zone so the candidate explanations make different predictions. Use the new observations to localize the problem, then verify the repair.

### What is implemented

The Twin tools run demonstrates the concept end to end:

1. T1 and T2 are indistinguishable at `0.0σ` on the evidence so far.
2. The engine proposes moving L112 on T1 from `92` to `90` minutes.
3. It predicts `0.0σ` separation without the change and `13.2σ` with it.
4. The operator approves the test.
5. The event log reports T1 probability `21% → 0%`, T2 `21% → 100%`, and uncertainty `1.79 → 0.00 nats`.
6. The engine recommends maintenance on T2 and verifies a fresh post-action window.

### How visible is the innovation?

The innovation is real and visible, but progressive rather than immediate. A judge who reads the diagnostic card or opens technical detail can understand it. The expanded “How FABTRACE creates evidence” panel contains a synchronized before/after prediction graphic with the actual engine values and labels “predictions overlap” and “predictions separate.” This is stronger than the main storyline alone.

What is missing is a first-screen plain-English bridge. The application does not immediately say: “The shared meter can detect excess water but cannot tell T1 from T2; a small schedule change creates the missing evidence.” The words `σ`, `nats`, lot windows and shared header arrive before the simplest explanation. The concept is therefore communicable in a demonstration, but not yet self-explanatory in three minutes for a completely new judge.

## PS09 requirement mapping

| PS09 need from the supplied brief | Implemented functionality | Where a judge sees it | Evidence observed | Visibility assessment |
|---|---|---|---|---|
| Intelligent water-consumption monitoring | Minute-by-minute schedule expectation versus shared M1 meter; estimated cumulative volume; tank and utility state | Investigate: live factory, four reading metrics, meter chart, plant-state panel | Twin tools: `41.3` measured vs `37.3` expected at t=51; `12 L` estimated volume | Clearly visible |
| Abnormal-usage detection | CUSUM-style anomaly event and status change to “Something is using more water than expected” | Investigate story, situation panel and lab log | Event: shared meter above expectation by `3.48 L/min` average since t=48; detection says something is wrong, not where | Clearly visible |
| Locate the responsible source | Bayesian possible causes, credible set, indistinguishable pairs and engine estimates | Possible causes panel and expanded “Why this is hard” section | MB/T1/T2/T4/T3 competing; probabilities and pairwise sigma gaps | Visible but technical |
| Schedule-as-instrument diagnosis | Engine-selected diagnostic proposal, predicted separation, information gain and approval | Operator decision card, expanded test panel, How it works | `0.0σ` before vs `13.2σ` after; L112 moved by 2 minutes; `0 L` diagnostic water | Visible and central, but requires reading |
| Protect production requirements | Permitted windows, deadlines, hot-lot restrictions, delay, affected lots, isolation rules and rejection explanations | Decision cards, situation text, Plant state, lab log, scenario cases | Frozen schedule rejected tests because lots had fixed starts; Twin tools correction showed `3 min` delay and running lots finish first | Partially visible; safety is not summarized in plain language |
| Optimize water allocation | Engine exposes fresh-water allowance, UPW tank, reclaim tank, utility shortfall, water-grade separation and allocation constraints | Plant State panel and factory nodes | Fresh allowance `160.0 L/min`; reclaim before fresh; utility loop uses `30.0 L/min` reclaim; constraints are included in Judge result | Mostly supplementary/background |
| Reclamation | Reclaim tank and utility loop are drawn; legend distinguishes reclaim; How it works states reclaim is utility-grade only | Factory visualization, Plant State, How it works | Reclaim tank values and “utility grade only”; no silent routing to UPW users | Visually present, conceptually under-explained |
| Reduce avoidable water loss | Judge reveal shows avoidable loss, tool excess, diagnostic/maintenance water; comparison runs active vs passive | Judge view and Evidence | Twin tools actual avoidable loss `240 L`; passive `840 L`; passive lost `600 L` more in paired comparison | Clearly visible after Judge reveal |
| Reduce unnecessary maintenance | V3 benchmark reports unnecessary-maintenance counts and limitations | Evidence metric and comparison tables | `7` V3 unnecessary jobs vs `31` V2 in fresh stress results | Visible, but the why is not explained plainly |
| Verify recovery | Separate scheduled/executing/verifying/measured states and recovery verdict | Investigate result card, lab log, Judge view | `verified`; `0.01 ± 0.46 L/min` after vs `3.77 L/min` before; `30/30` minutes observed | Clearly visible |
| Handle uncertainty honestly | Confidence, credible set, abstention/no experiment, partial/failed/unverified states | Situation panel, How it works, scenario outcomes, Evidence limitations | Frozen schedule stayed at low confidence with no experiment; Two at once retained nine causes after decline | Clearly visible to technical readers |

## Sustainability and event-theme alignment

The visible product supports the theme in four concrete ways:

- It makes water loss measurable against a production plan rather than treating all water as an undifferentiated alarm.
- It treats production schedule changes as controlled evidence gathering, reducing unnecessary maintenance decisions.
- It keeps UPW and reclaim water grades separate and exposes water/safety constraints.
- It reports simulated sustainability outcomes with caveats: `187 L` less loss per run than No FABTRACE in the Evidence page, `48 L` less than V2 in fresh stress scenarios, `7` unnecessary V3 maintenance jobs, `34 L` diagnostic water/run and `3 min` production delay/run.

The product does not prominently explain on the first screen why semiconductor processes require ultrapure water or how quality requirements are protected. That explanation is available on How it works and in the factory labels, but a judge could miss it. All sustainability numbers are simulation outputs; none is evidence of real-factory performance.

## Conventional passive monitoring comparison

The website communicates the advantage most clearly in Judge view: active FABTRACE correctly identified T2 and reached verified recovery, while the passive policy remained uncertain and accumulated `840 L` avoidable loss versus `240 L` active. The Evidence page gives broader benchmark comparisons and confidence intervals.

The comparison is not as immediate as the central diagnostic story. A first-time judge has to complete the run, reveal truth and run the comparison. A short plain-language callout on the main result screen would make the distinction from passive monitoring more memorable without changing the scientific logic.

## Gaps between engine and interface

- The engine contains rich allocation, grade and safety information, but the default interface mostly exposes it in technical sections.
- The engine returns honest recovery distinctions; the interface does a good job rendering verified/executing/verifying, but the final card does not show a compact “quality constraints protected” summary.
- The engine can handle many difficult scenarios; the scenario chooser lists them, but the main narrative does not preview what a judge will learn from each.
- The engine's predicted-signal comparison is present in the expanded test panel, not as a prominent synchronized visual in the first decision view.

