# Frontend integration notes for additive contract 2.2.0

## Current contract

The live page accepts any `2.x` worker contract and displays the version from the snapshot where available. The current frozen engine reports 2.1.0. Existing V2/V3 fields are still the source of all displayed values.

## Additive field policy

When Claude Code supplies contract 2.2.0, integrate fields by capability rather than by version string:

1. Read `demand`, `availableSupply`, `allocation`, `constraints`, `schedule`, `metrics` and `quality` only when the field exists.
2. Preserve the 2.1.0 fallback path and keep a visible “not provided by this engine contract” state for absent fields.
3. Keep `fresh`, `UPW` and reclaim quantities separate. Reclaim must not be used as a visual or numeric fallback for process-grade supply.
4. Label optimizer outcomes as “engine allocation” or “engine schedule decision” unless the engine supplies a valid optimality certificate. Never infer optimality in the frontend.
5. Keep hidden fault truth out of guided or engineering views. Judge reveal remains the only public path to simulator truth and comparison results.

## Recommended mapping points

- `renderAllocation(snapshot)` is the live allocation integration point.
- `renderTechnical(snapshot)` is the constraint and detailed evidence integration point.
- `renderGuidedLens(snapshot)` is the plain-language explanation point.
- `renderChallenge()` is the scenario/capability entry point.
- `renderValidate()` is the live-versus-stored evidence boundary.
- `renderJudge()` remains the explicit truth gate.

## Graceful degradation

If a 2.2.0 field is missing, show `—`, a plain-language unavailable note, or the existing 2.1.0 field. Do not substitute hardcoded examples. If a field changes shape, fail in the worker error rail and preserve the last authenticated snapshot rather than silently reinterpreting data.

