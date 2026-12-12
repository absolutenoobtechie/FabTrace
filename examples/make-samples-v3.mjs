// V3 example payloads (additive fields) in examples/samples-v3/. Regenerate after engine
// changes: node examples/make-samples-v3.mjs   (examples/make-samples.mjs still writes the
// standard set to examples/samples/).
import { mkdirSync, writeFileSync } from 'node:fs';
import { createSession, listPolicies } from '../engine/api.js';
const dir = new URL('./samples-v3/', import.meta.url); mkdirSync(dir, { recursive: true });
const w = (name, obj) => writeFileSync(new URL(name, dir), JSON.stringify(obj, null, 2));
const pick = (snap) => ({ contractVersion: snap.contractVersion, t: snap.t, status: snap.status, sensorHealth: snap.sensorHealth, diagnosis: snap.investigation.diagnosis, corrections: snap.corrections, pendingApproval: snap.pendingApproval });
w('policies.json', listPolicies());

// 1. Intermittent fault identified with its on/off pattern (stress development seed 6014).
let s = createSession({ scenario: { stress: 6014 }, approval: 'auto' });
let r; do { r = s.runToNextDecision(); } while (!s.done && !s.snapshot().investigation.diagnosis);
w('v3-01-intermittent-diagnosis.json', pick(s.snapshot()));
w('v3-01-intermittent-events.json', s.eventsSince(0).filter(e => ['investigation.pattern', 'diagnosis.identified', 'diagnosis.held'].includes(e.type)));

// 2. Correction proposal with the intervention assessment (preset twins, interactive).
s = createSession({ scenario: { preset: 'twins' } });
r = s.runToNextDecision(); while (!(r.pendingApproval && r.pendingApproval.category === 'correction')) { if (r.pendingApproval) s.approve(r.pendingApproval.id); r = s.runToNextDecision(); }
w('v3-02-correction-with-assessment.json', s.snapshot().pendingApproval);
s.approve(r.pendingApproval.id); s.runToEnd();
w('v3-03-verified-correction.json', pick(s.snapshot()));

// 3. Repair verified despite lot-to-lot noise (stress development seed 6007).
s = createSession({ scenario: { stress: 6007 }, approval: 'auto' }); s.runToEnd();
w('v3-04-repair-verified-lot-noise.json', pick(s.snapshot()));
console.log('samples written to examples/samples-v3/');
