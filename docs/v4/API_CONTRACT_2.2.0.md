# FABTRACE engine contract 2.2.0 (V4): additive changes for the frontend

Contract 2.2.0 only adds things. Every 2.1.0 field, event and method is unchanged.
A frontend written for 2.1.0 keeps working with no edits. Sample payloads are in
`examples/samples-v4/` (regenerate with `node examples/make-samples-v4.mjs`).

Run the tests with `node --test tests/*.test.mjs`. The `npm test` script
(`node --test tests`) fails to discover tests on Node 24 for Windows.

## 1. New and changed functions

| Call | What is new |
|---|---|
| `createSession({ ..., allocation })` | Optional `allocation`: `'v3-rule'` (default) or `'optimized'`. Unknown values throw. |
| `listAllocationModes()` | New. Returns `[{ id, label, default, description }]` for the two modes. `v3-rule` has `default: true`. |
| `listPolicies()` | Each entry gains `baseline: boolean`. The new policy `stepTest` ("Conventional step test (fixed cycle)") has `baseline: true`, as do `passive`, `scheduleOnly`, `conventional`, `unmonitored` and `random`. |
| `listScenarios()` | Two new presets in category `allocation`: `severeDrySpell` and `scrubberSqueeze`. |
| `getTopology()` | Gains `utilityStages: [{ id: 'scrubber', label, minLpm: 15, hard: true }, { id: 'cooling', label, minLpm: 15, hard: false }]`. |
| `session.compare(policies)` | Unchanged signature. Runs use the session's allocation mode. `stepTest` can be passed like any policy (the existing dropdown lists it automatically). |
| `session.compareAllocation()` | New. Runs the same scenario and policy to the end under both modes and returns `{ simulationOnly, scenario, policy, modes: { 'v3-rule': {...}, optimized: {...} }, note }`. Each mode has `lotsCompleted, lateStarts, hotLateStarts, unstartedLots, weightedTardiness, starvedLots, starvedPreventable, scrubberShortL, scrubberShortUnavoidableL, scrubberShortPreventableL, coolingShortL, minUPW, freshIn, netFresh, netFreshPerCompletedLot, recyclingRate, reclaimOverflow, plans, plansOptimalWithinModel, maxPlanGap, outcome, identified, avoidableLoss`. Truth-based, so treat it as a judge view. |
| `CONTRACT_VERSION` | `'2.2.0'`. |

## 2. Snapshot additions

`snapshot.session.allocation`: the mode in use.

`snapshot.plant.allocation` keeps its six 2.1.0 fields and gains:

```
mode: 'v3-rule' | 'optimized'
active: boolean              // true while the optimized layer is acting (shortage)
stages: [                    // always three, in priority order
  { id: 'scrubber', minLpm: 15,   allocatedLpm, hard: true,  met },
  { id: 'upw',      minLpm: null, allocatedLpm, hard: false, met },   // met = UPW production not capped
  { id: 'cooling',  minLpm: 15,   allocatedLpm, hard: false, met },
]
hardInfeasible: boolean      // supply + reclaim cannot cover the scrubber minimum
plan: null | {
  madeAt, horizonMin, productionForecastLpm,
  lots: [{ lot, tool, hot, scheduledStart, latestStart, plannedStart, deferred, tardinessMin }],
  objective, ruleObjective, lowerBound, gap,     // weighted lateness minutes (hot lots x10)
  optimalWithinModel: boolean, searchExhausted: boolean,
  claim: string                                   // ready-made honest wording, show as is
}
```

`plan` is null in `v3-rule` mode and before the first shortage plan.
`deferred: true` means the lot waits beyond the 90-minute window.

`snapshot.kpis` (new, no fault information, safe to show live):

```
basis, freshIntakeL, reclaimUsedL, reclaimOverflowL, recyclingRate, recyclingRateDefinition,
lotsCompleted, freshPerCompletedLotL, diagnosticWaterL, scrubberShortL, coolingShortL
```

## 3. Events

| Type | Severity | Decision event | Meaning |
|---|---|---|---|
| `allocation.plan` | info | yes | A new lot-start plan during a shortage (at most every 15 min). `data: { objective, lowerBound, gap, optimalWithinModel, edfObjective }`. |
| `allocation.stage-infeasible` | critical | yes | The scrubber minimum cannot be met by any allocation (unavoidable). |
| `allocation.stage-short` | warning | no | A soft stage (UPW or cooling) is short. |

`allocation.hold` / `allocation.release` are the existing 2.1.0 events. In optimized
mode their text names the plan as the reason.

## 4. Wording rules for the UI

* Say "optimal within the planning model" only when `plan.optimalWithinModel` is true. Otherwise use `plan.claim` as given.
* Do not call the allocation "globally optimal" or "guaranteed".
* Scrubber and cooling minimums are synthetic assumptions of the simulator (15 + 15 L/min), not plant data.
* Water figures: show `netFresh` (fresh intake minus the change in tank inventory) when comparing modes, not raw `freshIn`, and per completed lot.
* `stepTest` is a fixed-cycle conventional baseline with the same experiment budget as FABTRACE (4). It is not a straw man; report its numbers as they come.
* The default allocation remains `v3-rule`. Do not switch the default in the UI unless Sam decides to after the benchmark.

## 5. Two existing tests changed

`tests/v3.test.mjs` (V3-1) and `tests/v3_frontend.test.mjs` asserted the exact string `'2.1.0'`.
They now accept any additive `2.x` version at or above 2.1. Nothing else in them changed.
