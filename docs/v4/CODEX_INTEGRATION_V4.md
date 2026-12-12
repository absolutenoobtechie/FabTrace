# Codex integration instructions for the V4 engine

Branch `v4-engine` in the local repo, final tag `v4-final`. Nothing was pushed.
Base: your archive FABTRACE_V3_PS09_FINAL.zip (SHA-256 6BE4FC69…83FC) at tag `v4-base`.

## 1. What changed (engine side only)

Changed: `engine/api.js`, `engine/controller.js`, `engine/design.js`, `engine/episode.js`,
`engine/metrics.js`, `engine/plant.js`, `engine/rng.js`, `engine/scenarios.js`, `engine/sim.js`.
New: `engine/scheduler.js`, `tests/v4.test.mjs`, `tools/bench-v4.mjs`,
`examples/make-samples-v4.mjs`, `examples/samples-v4/`, `evidence/evidence-v4-*.json`,
`docs/v4/*`. Updated: `PS09_TRACEABILITY.md` (allocation row and a V4 pointer).
Two tests changed only their version check: `tests/v3.test.mjs` V3-1 and
`tests/v3_frontend.test.mjs`.

**Not touched:** `app/`, `index.html`, CSS, assets, animations, `examples/minimal.html`,
`app/data/evidence.json`, `evidence/evidence-v3.json`, README.md.

## 2. Contract

See `docs/v4/API_CONTRACT_2.2.0.md` and `examples/samples-v4/`. It is additive: the current
frontend runs unchanged (all frontend contract tests pass).

## 3. Suggested UI work, in order of value

1. **Compare dropdown:** `stepTest` already appears. Label it "Conventional step test (same
   budget)".
2. **Allocation toggle** on the operations view: `listAllocationModes()`; recreate the session
   with `allocation: 'optimized'`. Keep `v3-rule` selected by default.
3. **Stage bars** from `snapshot.plant.allocation.stages`: scrubber (hard, red when not met),
   UPW, cooling. Show `hardInfeasible` as "supply too low for the scrubber minimum
   (unavoidable)".
4. **Plan panel** from `allocation.plan`: lots with scheduled vs planned start, hot lots
   marked, and `plan.claim` shown verbatim under it.
5. **Shortage comparison** card from `session.compareAllocation()` for the two allocation
   presets. Show lots done, weighted lateness, scrubber shortfall (unavoidable/preventable) and
   net fresh per lot side by side, including the columns where V3 wins.
6. **KPI strip** from `snapshot.kpis`: fresh intake, recycling rate (with its definition on
   hover), fresh per completed lot, diagnostic water.
7. **Evidence page:** a V4 section from `evidence/evidence-v4-shortage.json` and
   `evidence/evidence-v4-steptest.json` (`sets.*.summary`). Keep the V3 and V2 sections as they
   are. Use the wording in `docs/v4/CLAIMS.md`.

## 4. Commands

```
node --test tests/*.test.mjs          # 76 tests; `npm test` does not discover tests on Node 24/Windows
node examples/make-samples-v4.mjs     # regenerate samples
node tools/bench-v4.mjs --shortage    # about 30 s
node tools/bench-v4.mjs --steptest    # about 6 min
```

Suggest changing package.json `"test"` to `node --test tests/*.test.mjs` (your file, so not
changed here).

## 5. Suggested README paragraph (README is yours to edit)

> FABTRACE V4 adds an opt-in constrained water allocator for supply shortages. It protects a
> hard scrubber minimum and plans lot starts 90 minutes ahead to minimise weighted lateness
> under the UPW reserve, with a lower-bound certificate that says when a plan is optimal within
> its planning model. On 150 fresh simulated shortages it removed all 37 runs with preventable
> scrubber shortfalls, at a cost of about 0.3 lots per run. Against a conventional step test
> with the same four-experiment budget, FABTRACE was equally accurate on clean cases and more
> accurate on stressed cases (66.9 % vs 57.6 %), using far less diagnostic water. Simulation
> only.
