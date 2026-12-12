# Codex integration: FABTRACE V3 engine

For whoever owns the frontend. The V3 engine drops in under the existing frontend without any frontend change: contract 2.1.0 only adds fields. Nothing in this handover replaces or edits a frontend file.

## 1. How to integrate

1. Copy (or merge) the files in the manifest below into the repository, **replacing** the engine, test, tool and doc files of the same name. Do not copy anything into `app/`, `index.html` or `examples/minimal.html`; the handover contains no such file.
2. Run the checks:
   ```powershell
   # Bash-like shells may expand this glob directly:
   node --test tests/*.test.mjs
   # PowerShell/Windows portable form:
   $testFiles = Get-ChildItem tests -Filter '*.test.mjs' | ForEach-Object { $_.FullName }
   node --test $testFiles
   # Or use the repository script:
   npm test
   ```
   ```powershell
   node examples/quickstart.mjs twins
   ```
   Expect 56 passing tests and the twins scenario ending with T2 identified, maintained and verified.
3. If your frontend checks `contractVersion === '2.0.0'`, change it to a major-version check (`startsWith('2.')`). That is the only change a 2.0.0 client can need.
4. Optionally show the new information (see `docs/v3/API_COMPATIBILITY.md`, "New, optional information worth showing"). Design from `examples/samples-v3/*.json`.
5. The evidence panel: `app/data/evidence.json` is still the V2 held-out evidence and is not touched. V3 evidence is in `evidence/evidence-v3.json` (different layout, documented in `docs/v3/VALIDATION_REPORT_V3.md` §6). If the frontend should show V3 evidence, read it from there; do not overwrite the V2 file without updating the panel that reads it.
6. Performance: a V3 session costs more CPU during investigations (a few ms per simulated minute on average, occasional minutes of tens of ms). Keep the engine in a Web Worker and request light snapshots (`snapshot({ include: [] })`) every frame.

## 2. File manifest

### Engine (replace)
| File | Status | Notes |
|---|---|---|
| `engine/controller.js` | modified | lot model, lot-variance learning, intermittent switching check, lot robustness, intervention check, verification changes, `v2` policy, option flags |
| `engine/infer.js` | modified | posterior and separation generalised to extended dimension; sparse rows; `nonzeros()` |
| `engine/model.js` | modified | meter rows carry running lot ids (`batch`) |
| `engine/design.js` | modified | uses lot-marginalised design precision when available |
| `engine/api.js` | modified | contract 2.1.0; additive fields; new events in the decision set |
| `engine/explain.js` | modified | `deferred` mode → `correction-deferred` phase and narrative |
| `engine/scenarios.js` | modified | stress generator: supply event clamped to the shift (bug fix) |
| `engine/intermittent.js` | **new** | Markov-switching (HMM) analysis for on/off sources |
| `engine/decision.js` | **new** | "should we intervene now?" water balance and break-even economics |
| all other `engine/*.js` | unchanged | |

### Tests (replace / add)
| File | Status |
|---|---|
| `tests/v3.test.mjs` | **new** (10 tests) |
| `tests/diagnosis.test.mjs` | modified: the V2-specific experiment-gain figure is checked on the frozen `v2` policy; V3 is checked to choose the same experiment |
| `tests/v2.test.mjs` | modified: two V2 ablation tests run on the frozen `v2` policy, since V3 no longer makes those errors |

### Tools and examples (add)
| File | Status |
|---|---|
| `tools/bench-v3.mjs` | **new**: pre-registered V3 evaluation, writes `evidence/evidence-v3.json` |
| `tools/devbench.mjs`, `tools/devreport.mjs` | **new**: development benchmark (dev seeds only) |
| `examples/make-samples-v3.mjs` | **new** |
| `examples/samples/*.json` | regenerated with the V3 engine |
| `examples/samples-v3/*.json` | **new** |
| `evidence/evidence-v3.json` | **new** |

### Docs (replace / add)
| File | Status |
|---|---|
| `ENGINE_CONTRACT.md` | modified: v2.1.0, §8 performance, new §10 |
| `docs/v3/*.md` | **new**: pre-registration, root-cause analysis, engineering audit, methodology, validation report, API compatibility, this file, limitations, team summary, changed files |

### Not included (frontend, untouched)
`app/**`, `index.html`, `examples/minimal.html`, `app/data/evidence.json`.

## 3. Rolling back

The V2 engine is preserved in git: tag `v2-baseline` and branch `v2-fallback`. The V3 engine can also be run with V2 behaviour by selecting the `v2` policy (`createSession({ policy: 'v2' })`), which reproduces V2 minute for minute.
