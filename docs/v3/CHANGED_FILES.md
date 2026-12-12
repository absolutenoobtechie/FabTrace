# V3: modified and added files

Compared with tag `v2-baseline` (commit 641d585). Use `git diff v2-baseline --ignore-cr-at-eol` (some files changed line endings only).

## Engine
| File | Change |
|---|---|
| `engine/controller.js` | modified (lot model, lot-variance learning, intermittent check, lot robustness, intervention check, verification, `v2` policy, option flags) |
| `engine/infer.js` | modified (extended dimension, sparse rows, `nonzeros`) |
| `engine/model.js` | modified (lot ids on meter rows) |
| `engine/design.js` | modified (lot-marginalised design precision) |
| `engine/api.js` | modified (contract 2.1.0, additive fields and events) |
| `engine/explain.js` | modified (deferred mode) |
| `engine/scenarios.js` | modified (stress generator supply-end fix) |
| `engine/intermittent.js` | added |
| `engine/decision.js` | added |

## Tests
| File | Change |
|---|---|
| `tests/v3.test.mjs` | added |
| `tests/diagnosis.test.mjs` | modified (test 4 checks V2 figure on `v2` policy and V3 separately) |
| `tests/v2.test.mjs` | modified (V2-4 ablation and V2-6 run on `v2` policy) |

## Tools, examples, evidence
| File | Change |
|---|---|
| `tools/bench-v3.mjs` | added |
| `tools/devbench.mjs`, `tools/devreport.mjs` | added |
| `examples/make-samples-v3.mjs` | added |
| `examples/samples/*.json` | regenerated |
| `examples/samples-v3/*.json` | added |
| `evidence/evidence-v3.json` | added |

## Docs
| File | Change |
|---|---|
| `ENGINE_CONTRACT.md` | modified (v2.1.0, §8, §10) |
| `docs/v3/PREREGISTRATION.md` | added (before any engine change) |
| `docs/v3/ROOT_CAUSE_ANALYSIS.md` | added |
| `docs/v3/ENGINEERING_AUDIT_V3.md` | added |
| `docs/v3/SCIENTIFIC_METHODOLOGY_V3.md` | added |
| `docs/v3/VALIDATION_REPORT_V3.md` | added |
| `docs/v3/API_COMPATIBILITY.md` | added |
| `docs/v3/CODEX_INTEGRATION_V3.md` | added |
| `docs/v3/LIMITATIONS_V3.md` | added |
| `docs/v3/TEAM_SUMMARY.md` | added |
| `docs/v3/CHANGED_FILES.md` | added (this file) |

## Not modified
Frontend: `app/**` (including `app/data/evidence.json`), `index.html`, `examples/minimal.html`. Also unchanged: `engine/sim.js`, `engine/plant.js`, `engine/allocate.js`, `engine/constraints.js`, `engine/recover.js`, `engine/impact.js`, `engine/metrics.js`, `engine/bench.js`, `engine/episode.js`, the V2 docs.
