# V3 API compatibility and migration notes

**Summary:** contract 2.0.0 → **2.1.0** (minor). No field was removed, renamed or changed in type, unit or meaning. A frontend written for 2.0.0 works unchanged. The full field list is in `ENGINE_CONTRACT.md` §10.

## What a 2.0.0 client will notice without any change

| Situation | What happens | Why it is safe |
|---|---|---|
| `status.phase` can be `'correction-deferred'` | Unknown phase string | The contract allows additions in minor versions. A client that does not know a phase should show it like `investigating`. |
| `listPolicies()` has one more entry (`v2`) | An extra option in a policy picker | Additive. Label it "V2 settings (for comparison)". |
| `corrections[].status = 'unverified'` more often | Existing value, now also used for "too little data" | Existing meaning ("not confirmed as a success"). `verification.reason` says why. |
| `corrections[].status = 'partial'` after a renewed alarm | Existing value | Same meaning as in V2. |
| New event types `investigation.pattern`, `correction.deferred` | Appear in `events` with `severity: 'info'` | A client that does not know an event type should render its `title` and `text` generically, or ignore it. |
| `diagnosis.held` with `data.reason = 'single-lot'` | Existing type, new reason | Render `title` and `text`, which are complete sentences. |
| `investigation.diagnosis.magnitude.mean` for an intermittent source | Average excess (rate when on × duty cycle) | Same unit (L/min) and meaning (average extra draw) as before. The on-rate is in the new `intermittent` block. |
| Different numbers for the same scenario | V3 diagnoses differ from V2 on some scenarios | Expected. Use policy `v2` to reproduce V2 exactly. |
| `contractVersion` is `'2.1.0'` | A strict equality check against `'2.0.0'` would fail | Check the major version only (`startsWith('2.')`). |

## New, optional information worth showing

1. **Intermittent pattern** (`investigation.diagnosis.profile`, `.intermittent`): "T6 over-consuming, about 3.0 L/min while on, on 59 % of the time, 5 episodes". A small on/off strip from `meanOnMinutes` / `meanOffMinutes` is enough.
2. **Should we act now?** (`pendingApproval.assessment`, `investigation.diagnosis.intervention`): water saved vs water used, the cautious estimate, minutes the source would still run, and the reason sentence. Show `economics.status` next to any money figure, and the break-even water price rather than a bare "net value".
3. **Verification quality** (`corrections[].verification`): planned vs observed minutes, number of readings, and the reason when no verdict could be given.
4. **Lot variability** (`sensorHealth.lotVariability`): "lot-to-lot spread ≈ 2.1 % (from 14 lots)" in a sensor-health panel.
5. **Held diagnoses** (`diagnosis.held`, reason `single-lot`): "leading but not yet confirmed: could be one unusual lot".

## Unchanged

Topology, scenario specs, session methods (`step`, `runToNextDecision`, `runToEnd`, `approve`, `reject`, `snapshot`, `eventsSince`, `revealTruth`, `results`, `compare`, `exportReplay`, `FabtraceSession.replay`), units, IDs, determinism, the hidden-information rule, and `app/data/evidence.json` (still the V2 held-out evidence; V3 evidence is in `evidence/evidence-v3.json`).

## Sample payloads

- `examples/samples/*.json`: regenerated with the V3 engine (`node examples/make-samples.mjs`). Same scenarios and shapes as before, now with the additive fields.
- `examples/samples-v3/*.json`: V3-specific states (`node examples/make-samples-v3.mjs`): an intermittent diagnosis, a correction proposal with its assessment, a verified correction, and a repair verified despite lot noise.
