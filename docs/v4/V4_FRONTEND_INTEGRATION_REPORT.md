# V4 engine integrated into the redesigned frontend (12 Dec 2026)

Base: FABTRACE_REDESIGN_FINAL_SOURCE.zip (kept unchanged as fallback).
Engine: FABTRACE_V4_ENGINE_HANDOVER.zip (contract 2.2.0) plus the two audit fixes
(docs/v4/AUDIT_FIXES.md) and two worker/client pass-throughs (`listAllocationModes`,
`compareAllocation`). No algorithm, flow or plan choice was changed.

## What the frontend now does
- **Handshake:** the engine version is read from `version()`; no hardcoded 2.1.0 status text.
  Allocation modes come from `listAllocationModes()` (feature-detected; an older engine just runs the V3 rule).
- **Allocation mode:** V3 priority rule is the default. V4 constrained allocation is opt-in from
  Challenge, the Engineering allocation panel or the Experience note. Switching restarts the case at
  minute 0 and is remembered across reload; the mode is passed explicitly to `createSession`.
- **Live V4 panel (Engineering):** three stages (scrubbers hard minimum, UPW for production, cooling),
  a hard-stage alarm guarded on `hardInfeasible` OR `guaranteedLpm < minLpm` (even if a payload says met),
  the lot-start plan marked FORECAST, and KPIs with raw fresh intake labelled "not inventory-adjusted".
- **Certificate wording:** "Optimal within the planning model" only when `optimalWithinModel` is true and
  the plan is feasible; "No feasible plan" for infeasible models; otherwise "Best plan found", no claim.
- **Experience mode:** a short plain-language note during a shortage (mode, alarm, plan status, switch).
- **Judge (after the explicit reveal only):** "Compare allocation modes" replays this case under both
  modes and shows protection and cost rows together (preventable/unavoidable scrubber shortfall, cooling,
  lots completed, weighted lateness, hot lots late, net fresh per lot (inventory-adjusted), raw fresh intake).
- **Evidence:** new V4 sections from `evidence/evidence-v4-shortage.json` and `evidence-v4-steptest.json`,
  labelled stored simulations: 37 → 0 preventable violations, −59 L scrubber shortfall/run, +105 min
  weighted lateness/run, 46 fewer lots, +5.9 L net fresh per lot, with CIs; step test at equal 4-experiment budget.
- **Copy:** “unavoidable under the model's restriction rule”, “grade separation, not chemistry”,
  certificate share ~21% after the audit fix (stored file predates it and shows 52%).

## Verification
- `npm test`: 100/100 (93 existing incl. the V4 handover's 76 engine tests + 5 audit regression tests,
  plus 7 new integration tests in `tests/x_v4_integration.test.mjs`). Only change to existing tests: the
  V4 handover's own copies of v3.test.mjs / v3_frontend.test.mjs (contract assertion 2.1.0 → 2.x).
- Static zip unzipped into an empty folder, served by `http-server`, driven in headless Chrome at
  1280×720 and 1366×768: entrance shows engine 2.2.0; Twins (V3 default) to "Recovery verified";
  V4 Severe dry spell with plan; reload keeps minute, mode and seal; Judge stays sealed until the click;
  allocation comparison; V4 evidence; Frozen, Too faint and Dry spell to end of shift. 0 console errors,
  0 failed requests, no horizontal overflow, no absolute paths.
- Not verified: a real Netlify deploy; human usability testing.

## QA follow-up (Codex QA of the V3 redesign, three low bugs)
1. Refresh no longer shows blank `—` placeholders: Experience mode shows "Connecting to the simulation…" with a note that the case is being restored and the fault stays sealed; speed defaults to 3 min/s.
2. Method → "Allocation in this live case" shows a waiting note until the first engine reading, instead of `—` values.
3. The header indicator names the case it applies to ("Revealed: Severe dry spell"), with a tooltip that starting or restarting a case seals it again.
Re-checked: 100/100 tests; fresh-unzip headless Chrome run at 1280×720 and 1366×768, 0 console errors, no overflow.
