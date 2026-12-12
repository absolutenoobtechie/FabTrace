# UX and communication audit

## Overall judgment

The application is a credible scientific exhibit with a strong editorial/industrial visual identity. It is not a generic dashboard and the live factory, event log and truth boundary feel purposeful. The engine integration is strong: displayed values changed with the simulation, operator actions were recorded, approval was distinct from execution, and recovery was measured.

The communication experience is moderate rather than excellent for a first-time judge. The application answers “what is the meter doing?” quickly, but not “what is PS09?” or “why is the production schedule the innovation?” quickly enough. A presenter can make the story work in three minutes; a judge exploring alone will likely need the How it works page and technical expansion.

## What works well

### Visual hierarchy and identity

Warm cream backgrounds, near-black typography, orange attention states, blueprint linework, editorial headings and restrained motion give the product a clear identity. The factory is a coherent topology rather than a collection of generic cards. The Evidence page uses a credible report-like composition and keeps negative results visible.

### Truth and uncertainty

The `Truth sealed` indicator, explicit Judge reveal, possible-cause language and separate recovery states are excellent trust cues. The UI repeatedly says that unexplained water is not a diagnosis, confidence is not certainty, approval is not execution, and execution is not proof.

### Operator decisions

The Twin tools experiment and correction cards are the strongest parts of the product. They communicate action, reason, affected lot/equipment, delay, water cost, safety window, expiry, and approval controls. The rejection path also worked: after declining the Two at once test, the UI recorded the operator decision and said it would not propose that test again in the incident.

### Evidence honesty

Evidence clearly distinguishes V3 fresh simulations from the V2 held-out frontier. It reports confidence intervals, unresolved runs, wrong identifications, multi-fault limitations, diagnostic water, delay and placeholder economics. It does not claim real-factory validation.

## First-time-user friction

### 1. The first sentence is memorable but abstract

“Find the water the meter cannot explain” does not mention a semiconductor factory, ultrapure water, or the purpose of the tool. The first supporting sentence says “real plant observations,” but still does not explain the problem in ordinary language.

### 2. Technical terms appear before their meaning

UPW, M1, σ, nats, credible set, CUSUM, lot, model size, residuals, passive diagnosis and detectability frontier are accurate terms, but most are not explained at first use. How it works explains some of them, but only after a navigation choice.

### 3. The next action is not always spatially obvious

At a decision, the story says “Review the decision in the right-hand panel.” In the narrow browser layout observed during the audit, the decision card is below the factory in a vertical flow. The user must scroll. After some approvals, the page auto-scrolled to possible causes or a partial status instead of keeping the whole action/result in view.

### 4. `Advance` has surprising semantics

The initial story button “Advance” moved from `t=000` to `t=051`, because it is effectively a next-decision shortcut rather than a one-minute step. The nearby `+1 min` has different semantics. This is technically useful but not obvious to a novice.

### 5. The active comparison label is ambiguous

The Judge comparison label “WATER SAVED VS ACTIVE BASELINE” presents active `0 L` and passive `600 L`. The intended meaning is recoverable, but a judge can read the number as a saving attributed to the wrong policy. Use signed, policy-specific labels.

### 6. Water allocation is visually present but conceptually hidden

Fresh allowance, UPW tank, reclaim tank, utility shortfall and grade separation appear in the plant-state panel and factory. They are not framed as an explicit “water allocation protected” outcome. This makes a major PS09 capability look like infrastructure decoration.

### 7. Evidence is credible but numerically dense

The Evidence page is better than a raw table and has explanatory prose, yet the reader still needs statistical literacy to interpret CI, stress, false identification, unresolved, frontier and paired loss. A few callouts should translate each metric into one plain-English sentence.

## Component-by-component audit

| Component | What it communicates | What is difficult | Priority |
|---|---|---|---|
| Top navigation | Four major modes and sealed truth | Judge/Evidence destinations are not described | Medium |
| Simulation controls | Direct control of time and decisions | Advance/Next decision overlap; speed setting is technical | High |
| Story rail | Current stage and next action | “right-hand panel” mismatches vertical layout | High |
| Factory SVG | Actual topology and states | Labels are small/dense; process-grade rationale is not taught | Medium |
| Situation panel | Current status, confidence and explanation | Some paragraphs become long lists of rejected alternatives | Medium |
| Operator card | Concrete action and consequences | Below fold at narrow width; needs sticky prominence | High |
| Possible causes | Honest competing hypotheses | Codes like MB and T1 require context | Medium |
| Meter chart | Measured/expected/unexplained relationship | A new user may not know which line is decisive | Medium |
| Technical panels | Scientific depth and auditability | Discovery depends on clicking “Open technical detail” | Medium |
| Plant state | Tanks, supply, allocation and lots | Background calculations look secondary | High |
| Lab log | Durable chronological evidence | Useful only after the user already understands the story | Low |
| Evidence | Benchmark credibility and caveats | High numerical density | Medium |
| Judge view | Truth, outcome and paired policy comparison | Comparison wording is ambiguous | High |

## What looks impressive but may not communicate enough

The live factory is visually distinctive and useful for orientation, but a novice may focus on the machinery labels without understanding that only M1 is actually measured. The flow animation is meaningful, yet it does not by itself teach “schedule as sensor.” The dense hypothesis table demonstrates rigor, but can feel like a research report if the user has not first learned the plain-language narrative.

## Three-minute test

**Can a first-time user understand the problem?** Mostly yes: the anomaly card shows measured versus expected water and says the excess is not yet a diagnosis.

**Can they understand the innovation?** Partially: yes after reading the test card or How it works; not reliably from the first screen alone.

**Can they understand the result?** Yes after the full Twin tools run: correction, measured recovery and Judge comparison are explicit.

**Can they understand PS09 water allocation/reclamation?** Not confidently without opening Plant State or How it works.

## Browser and layout findings

The audit browser viewport was a narrow in-app layout, and full-page captures showed the page rendering coherently without obvious horizontal overflow or overlapping labels. The decision card becomes a vertical section below the factory, so the “right-hand panel” instruction is inaccurate in that responsive mode. Browser error/warning logs were empty after the interactions. A separate performance benchmark, assistive-technology audit and a persisted screenshot-file capture were not available through the current tool surface.

