# Recommended improvements

These are recommendations only. No application files were changed during this audit.

## Essential corrections before the hackathon

### 1. Add a one-sentence plain-language proposition

Place this immediately under the first heading:

> FABTRACE monitors ultrapure water in a simulated semiconductor line. When one shared meter finds waste but cannot locate it, FABTRACE safely changes the production schedule to create the evidence needed to act.

This would communicate the problem, setting and innovation before the user touches a control.

### 2. Make the decision rail unmissable

On laptop layouts, keep a compact operator-decision summary sticky or pinned while a proposal is waiting. Preserve the detailed card below, but keep the action, reason, water cost, delay and Approve/Decline controls within the first viewport. Change “right-hand panel” to a layout-aware instruction such as “Review the highlighted decision below.”

### 3. Clarify control semantics

Rename the initial story action to `Run to first change` or `Next decision` if it jumps to `t=51`. Keep `+1 min` explicitly labelled as a one-minute step. Add a small line under the controls: “Play runs time; Next decision runs until the engine needs an operator choice.”

### 4. Fix Judge comparison wording

Replace “WATER SAVED VS ACTIVE BASELINE” with two direct measures:

- `Avoidable loss in this policy`
- `Passive loss above active reference: 600 L`

Keep the active policy visually marked as the reference and display the signed difference in prose. This avoids attributing passive loss to active savings.

### 5. Explain the only-measured-signal boundary earlier

Add a small legend near the factory: “Measured: shared M1 header. Estimated: per-tool flows from the engine model.” Keep the existing detailed basis text, but make the distinction visible before the user interprets individual tool readings.

## High-impact usability improvements

### 6. Add first-use explanations for terms

Use brief inline explanations, not long tooltips:

- `UPW`: “ultrapure water used by the process”;
- `reclaim`: “utility-grade recovered water; not sent back to UPW users”;
- `σ`: “how far apart two predicted readings are relative to noise”;
- `nats`: “a measure of how much a test is expected to reduce uncertainty”;
- `credible set`: “causes still plausible given the evidence”;
- `lot`: “a production batch.”

### 7. Give the user a four-line story before the technical panels

Show a compact progression:

1. Meter is above the plan.
2. T1 and T2 look the same to the meter.
3. A small schedule change makes their predictions differ.
4. Fresh readings identify the cause and test the repair.

Populate each line from engine state; do not hardcode a successful sequence for other scenarios.

### 8. Promote water allocation and reclamation

Add a plain-language status line in the operator/result area: “Water-grade constraint: protected” or the engine's actual failed/unknown equivalent. Include fresh allowance, reclaim use, UPW tank and utility shortfall only when relevant, with a disclosure that reclaim never substitutes for process-grade UPW.

### 9. Surface experimental value without jargon

Keep `13.2σ` and `0.095 nats` for technical readers, but pair them with: “Before: the two causes predict the same meter pattern. After: the predictions separate enough for the meter to tell them apart.” The expanded chart already supplies the right visual; bring a compact version into the decision card.

### 10. Make difficult outcomes discoverable

When a scenario is selected, show one sentence such as “No experiment is allowed in Frozen schedule; FABTRACE may remain uncertain” or “Two at once can require repeated tests.” This sets expectations and makes unresolved outcomes feel intentional rather than broken.

### 11. Translate Evidence metrics

Under each headline metric, add one sentence:

- “Correct identification: how often the engine named the right source.”
- “Unresolved: the engine chose not to claim a source.”
- “Unnecessary maintenance: repairs proposed when the simulated source was not a real fault.”
- “Confidence interval: a range showing uncertainty in the benchmark estimate.”

Keep the numerical tables and full methodology.

## Optional visual improvements

- Add a small synchronized before/after prediction strip to the default test card, reusing the existing engine-driven technical chart.
- Use a single highlighted “measured” channel and a quieter “estimated” channel in the factory legend.
- Give selected equipment a short inline annotation explaining whether its value is measured, estimated or unavailable.
- On the Evidence page, add one simple paired bar chart for loss under Active, V2 and No FABTRACE before the detailed tables.
- Preserve the cream/orange/black blueprint language and avoid adding decorative motion.

## Features that should remain unchanged

- the living blueprint visual identity;
- the real topology and engine-driven factory state;
- truth sealing until explicit Judge reveal;
- explicit operator approval and rejection;
- the distinction between approval, execution and proof;
- visible uncertainty and negative/partial/failed outcomes;
- V3 versus V2 benchmark labelling;
- placeholder economics and simulation-only caveats;
- the V1 reference and V2 fallback;
- the scientific engine contract and public observation boundary.

## What not to do

Do not replace the workspace with a landing page, a generic dashboard, a fake terminal or an automatic cinematic sequence. Do not hide σ, probabilities, event logs or benchmark limitations; translate them progressively. Do not make a suspected fault look confirmed before the engine has sufficient evidence.

