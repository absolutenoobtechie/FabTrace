# FABTRACE V3 engine integration report

Date: 2026-12-11

## Outcome

The frozen Claude Code V3 engine handover is integrated into the existing V3 Living Blueprint frontend through the public contract `2.1.0`. The scientific engine was not rewritten or weakened. The frontend now exposes the new contract fields that matter to an operator: diagnostic uncertainty, sufficient evidence to act, intervention assessment, deferred action, and measured recovery verification.

The final working project is ready for offline launch and audit. All 67 Node tests pass, the documented compatibility suite passes when the test glob is expanded by PowerShell, and the integrated page was exercised in a live browser at the default size and at 1280×720.

## Safe preparation and scope control

- Existing project backup before integration: `C:\Users\Lenovo\Downloads\FABTRACE_V3_PRE_ENGINE_BACKUP.zip`.
- Engine handover scratch extraction: `C:\Users\Lenovo\AppData\Local\Temp\fabtrace-v3-engine-handover-10724335d5254e8ba122114ae0da0cb2\FABTRACE_V3_ENGINE_HANDOVER`.
- Read completely before copying: `docs/v3/CODEX_INTEGRATION_V3.md` and `docs/v3/TEAM_SUMMARY.md`.
- Only the handover manifest was copied. No handover file was copied into `app/**`, `index.html`, or `examples/minimal.html`.
- The preserved V2 fallback remains available through `policy: 'v2'` and the preserved V2 held-out evidence remains at `app/data/evidence.json`.
- No Git remote was configured and no Git history was rewritten.

## Engine files integrated from the manifest

Replaced: `engine/controller.js`, `engine/infer.js`, `engine/model.js`, `engine/design.js`, `engine/api.js`, `engine/explain.js`, and `engine/scenarios.js`.

Added: `engine/intermittent.js` and `engine/decision.js`.

Also copied only the documented handover additions/replacements for tests, tools, examples, `evidence/evidence-v3.json`, `ENGINE_CONTRACT.md`, and `docs/v3/**`. V3 evidence is kept separate from the V2 held-out benchmark.

## Targeted frontend changes

- `app/v3-model.js` maps the `correction-deferred` phase, V3 benchmark rows and paired-loss results without inventing values.
- `app/v3-main.js` loads both V2 and V3 evidence, uses the dynamic contract version, shows V3 assessment fields on corrective approvals, distinguishes possible/suspected/identified causes, renders deferred and terminal recovery states, and presents measured verification readings.
- The Evidence view now labels fresh V3 standard/stress simulations, V2 comparison rows, confidence intervals, unnecessary maintenance, diagnostic water, production delay, V2 held-out frontier status, and V3 limitations. The detectability frontier is explicitly labelled V2 because the V3 handover does not contain a replacement frontier.
- The factory renderer, Living Blueprint layout, typography, animation system, and V2 fallback modules were preserved. The final UI wording fix correctly says `100 / 115 faulted runs raised a signal` instead of pairing a faulted-run numerator with the 150-run suite denominator.
- `app/v3-style.css` adds compact assessment, cause-status, benchmark-note and warning treatments only; it does not introduce a new dashboard architecture.
- `tests/v3_frontend.test.mjs` adds behavioral coverage for V3 evidence mapping, contract 2.1.0, lot variability, intervention assessments, recovery verification and V2 policy availability.

## Verification results

### Automated tests

- `npm test`: 67 passing, 0 failing after the final frontend fix.
- Documented engine command: `node --test tests/*.test.mjs`. In PowerShell, the literal wildcard is passed to Node rather than expanded, so the equivalent documented suite was run with PowerShell-expanded test paths. Result: 67 passing, 0 failing.
- Targeted frontend/contract tests before the final evidence wording change: 11 passing, 0 failing.
- Syntax checks passed for `app/v3-main.js` and `app/v3-model.js`; the existing V3 visualization syntax check also passed.
- `node examples/quickstart.mjs twins` completed the expected Twin tools path: anomaly, diagnostic experiment proposal, T2 identification, maintenance approval, correction execution, verification and verified recovery.

### Engine and scenario checks

The handover engine suite covers healthy, single-fault, intermittent, multi-fault, noisy, missing-reading, meter-error, supply-shortage, frozen-schedule, uncertain-diagnosis and V2 fallback behavior. It also checks water balance, safety/quality constraints, public-observation boundaries, approvals, rejection, correction and recovery.

The V3 tests confirm that the controller can see contract `2.1.0` public fields without seeing hidden fault truth, that `policy: 'v2'` remains selectable, and that the V2-specific regression assertions run under the frozen V2 policy rather than being removed.

### Live browser verification

Using Computer Use against `http://localhost:5173/`:

1. Loaded the integrated application and inspected the rendered Living Blueprint at the default browser size and at 1280×720.
2. Confirmed the factory SVG shows fresh feed, UPW plant, tank, shared header/meter, three zones, six tools, reclaim, utility and drain with engine-driven readings and state changes.
3. Twin tools walkthrough: advanced from monitoring to anomaly, reviewed the diagnostic test, approved it, observed the schedule-test state, reached the T2 identification, reviewed the intervention assessment, approved the fix, observed executing and verifying states, and saw a measured `verified` recovery with before/after readings and a 30-minute verification window.
4. Reset and repeated the decision path far enough to decline the diagnostic test. The UI recorded the operator rejection and continued with the engine’s next investigation state.
5. Opened the scenario catalogue, switched to Frozen schedule, confirmed the case reset to time 000, then returned to a freshly sealed Twin tools case.
6. Opened Evidence and confirmed V3 stress metrics, V3/V2/No FABTRACE rows, intervals, placeholder-cost disclosure, V2 held-out frontier labelling, and the corrected `100 / 115 faulted runs raised a signal` text.
7. Opened How it works and confirmed contract `2.1.0`.
8. Opened Judge view and confirmed simulator truth remained sealed until the explicit reveal control. After revealing, hidden T2 truth and the paired comparison controls appeared.
9. Browser console inspection returned no error or warning entries for the integrated tab.

### Archive verification

`C:\Users\Lenovo\Downloads\FABTRACE_V3_INTEGRATED.zip` contains 120 normalized entries. Required launch, engine, frontend, test, evidence, documentation and reference files are present; `.git`, `node_modules`, caches, temporary files and credential/secret-named files are absent. The ZIP was extracted to a disposable directory, the extracted project passed all 67 tests, and its extracted `tools/serve.mjs` returned HTTP 200 with the expected FABTRACE title on port 5181. The disposable directory was removed afterward.

## Benchmark interpretation

All benchmark values are stored simulation results, not industrial validation. In the fresh V3 stress set, the active policy reports 80.9% correct identification with a 72.7–87.0% interval, 0 false-identification runs, 7 unnecessary maintenance jobs, and mean avoidable loss of about 312 L. The paired active-minus-V2 loss difference is about 48 L lower with the stored interval. The UI also exposes unresolved runs, wrong identifications, multi-fault coverage, diagnostic water, delays and unverified recoveries rather than hiding them.

The preserved detectability frontier is V2 held-out data. It is not presented as a V3 benchmark. Cost figures remain illustrative placeholders and are not used as proof of financial benefit.

## Modified files and reasons

Engine contract integration: the nine manifest engine files listed above, plus `ENGINE_CONTRACT.md` and `docs/v3/**` from the handover.

Engine regression/evaluation assets: `tests/diagnosis.test.mjs`, `tests/v2.test.mjs`, `tests/v3.test.mjs`, `tools/bench-v3.mjs`, `tools/devbench.mjs`, `tools/devreport.mjs`, `examples/make-samples-v3.mjs`, regenerated `examples/samples/*.json`, added `examples/samples-v3/*.json`, and `evidence/evidence-v3.json`.

Frontend integration: `app/v3-main.js`, `app/v3-model.js`, `app/v3-style.css`, and `tests/v3_frontend.test.mjs`.

Documentation: this report. Existing V3 delivery, handover, methodology, validation, traceability, reference implementation and V2 modules remain in the project.

## Launch instructions

```powershell
cd C:\Users\Lenovo\Downloads\FABTRACE_V2_Codex_Ready\fabtrace
npm start
```

Open `http://localhost:5173/`. For the full test suite in PowerShell, use `npm test`; if invoking Node directly, expand the test files first because PowerShell does not expand `tests/*.test.mjs` as a shell glob.

## Remaining limitations and unverified items

- This remains an offline simulator. No claim is made that FABTRACE has been validated in a real semiconductor factory.
- Historical note: this integration report was written before the official PS09 wording was supplied. The final release audit now maps the supplied statement in `PS09_TRACEABILITY.md` and `FINAL_PS09_COMPLIANCE_REPORT.md`.
- The V3 evidence handover does not contain a new detectability frontier; the UI correctly keeps the preserved V2 held-out frontier labelled as such.
- Browser verification used Computer Use and the available browser console-log API. I did not run a separate Playwright package or a full pixel-diff/performance benchmark.
- The 1280×720 layout was inspected. A separate 1366×768 pass was not captured in this final integration turn, although the responsive CSS and prior V3 checks remain in the project.
- Some frozen-schedule and unresolved outcomes are represented by the engine’s actual lack of readings or evidence; they are not converted into synthetic success states.
