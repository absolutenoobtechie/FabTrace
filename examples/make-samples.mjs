// Writes example JSON payloads to examples/samples/ so frontend work can start
// from real engine output. Regenerate after engine changes: node examples/make-samples.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { createSession, getTopology, listScenarios, listPolicies } from '../engine/api.js';
const dir = new URL('./samples/', import.meta.url); mkdirSync(dir, { recursive: true });
const w = (name, obj) => writeFileSync(new URL(name, dir), JSON.stringify(obj, null, 2));
w('topology.json', getTopology());
w('scenarios.json', listScenarios());
w('policies.json', listPolicies());
const s = createSession({ scenario: { preset: 'twins' } });
s.step(30); w('snapshot-01-monitoring.json', s.snapshot());
let r = s.runToNextDecision(); w('snapshot-02-anomaly.json', s.snapshot());
while (!r.pendingApproval) r = s.runToNextDecision();
w('snapshot-03-approval-experiment.json', s.snapshot());
s.approve(r.pendingApproval.id); s.step(5); w('snapshot-04-experimenting.json', s.snapshot());
r = s.runToNextDecision(); while (!r.pendingApproval) r = s.runToNextDecision();
w('snapshot-05-approval-correction.json', s.snapshot());
s.approve(r.pendingApproval.id);
while (s.ctrl.mode !== 'verifying') s.step(1);
w('snapshot-06-verifying.json', s.snapshot());
s.runToEnd(); w('snapshot-07-end.json', s.snapshot());
w('events-full-shift.json', s.eventsSince(0));
w('truth.json', s.revealTruth());
w('results.json', s.results());
w('compare.json', s.compare(['unmonitored', 'conventional', 'passive']));
const lim = createSession({ scenario: { preset: 'frozen' } }); lim.runToEnd(); w('snapshot-frozen-abstain.json', lim.snapshot({ include: ['events'] }));
console.log('samples written to examples/samples/');
