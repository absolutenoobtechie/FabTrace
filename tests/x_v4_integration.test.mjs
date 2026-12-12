// V4 (contract 2.2.0) frontend integration guards, following the independent V4
// audit's integration checklist (12 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSession, listAllocationModes, CONTRACT_VERSION } from '../engine/api.js';
import { allocationComparison, allocationPanel, certificateText, experienceAllocationNote, hardStageAlarm, v4EvidenceSection } from '../app/x/v4.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('V4 handshake: version is read from the engine, allocation mode is explicit, V3 rule stays default', () => {
  const main = read('app/v3-main.js');
  assert.equal(CONTRACT_VERSION, '2.2.0');
  assert.doesNotMatch(main, /engine 2\.1\.0/, 'no hardcoded engine version in status text');
  assert.match(main, /state\.version = String\(version\)/);
  assert.match(main, /listAllocationModes\(\)\.catch/);
  assert.match(main, /config\.allocation = state\.allocMode/);
  assert.equal(listAllocationModes().find(mode => mode.default).id, 'v3-rule');
  const worker = read('engine/worker.js'), client = read('engine/client.js');
  assert.match(worker, /listAllocationModes: \(\) => listAllocationModes\(\)/);
  assert.match(worker, /'compareAllocation'/);
  assert.match(client, /compareAllocation: \(\) => call\('compareAllocation'\)/);
});

test('Allocation comparison is truth-based and only reachable after the explicit Judge reveal', () => {
  const main = read('app/v3-main.js');
  assert.match(main, /async function runAllocationComparison\(\) \{\n  if \(!state\.truth \|\|/);
  assert.equal((main.match(/compareAllocation\(\)/g) || []).length, 1, 'one call site');
  assert.match(main, /state\.allocationComparison = null/, 'cleared on reset and scenario switch');
  const code = file => read(file).split('\n').filter(line => !/^\s*\/\//.test(line)).join('\n');
  assert.doesNotMatch(code('app/x/v4.js') + code('app/x/routes.js'), /compareAllocation\(|revealTruth/);
  assert.doesNotMatch(code('app/x/experience.js'), /compareAllocation|revealTruth/);
});

test('Hard stage alarm is guarded on hardInfeasible AND guaranteed < minimum, even if a payload says met', () => {
  const stages = met => [{ id: 'scrubber', minLpm: 15, allocatedLpm: 15, guaranteedLpm: 5, hard: true, met }, { id: 'upw', minLpm: null, allocatedLpm: 3, hard: false, met: false }, { id: 'cooling', minLpm: 15, allocatedLpm: 0, hard: false, met: false }];
  assert.ok(hardStageAlarm({ stages: stages(true), hardInfeasible: false }), 'inconsistent payload (pre-fix engine) still alarms');
  assert.ok(hardStageAlarm({ stages: stages(true), hardInfeasible: true }));
  assert.equal(hardStageAlarm({ stages: [{ id: 'scrubber', minLpm: 15, allocatedLpm: 15, guaranteedLpm: 15, hard: true, met: true }], hardInfeasible: false }), null);
  const html = allocationPanel({ plant: { allocation: { mode: 'optimized', active: true, stages: stages(true), hardInfeasible: true, plan: null }, supply: { restricted: true } }, kpis: null }, { modes: listAllocationModes(), current: 'optimized' });
  assert.match(html, /role="alert"/);
  assert.match(html, /below hard minimum/);
  assert.doesNotMatch(html, /minimum guaranteed/);
});

test('Optimality wording appears only for a feasible, certified plan', () => {
  assert.equal(certificateText({ baseFeasible: false, optimalWithinModel: true, lowerBound: 10, gap: 0 }).short, 'No feasible plan');
  assert.equal(certificateText({ status: 'infeasible', optimalWithinModel: true }).short, 'No feasible plan');
  assert.equal(certificateText({ baseFeasible: true, optimalWithinModel: true }).short, 'Optimal within the planning model');
  assert.equal(certificateText({ baseFeasible: true, optimalWithinModel: false, lowerBound: 0 }).short, 'Best plan found');
  const code = file => read(file).split('\n').filter(line => !/^\s*\/\//.test(line)).join('\n');
  for (const file of ['app/x/v4.js', 'app/v3-main.js', 'app/x/routes.js', 'app/x/experience.js', 'index.html']) assert.doesNotMatch(code(file), /globally optimal|guaranteed optimal|water quality model/i, file);
});

test('Live optimized shortage session renders stages, plan and labelled raw fresh without truth fields', () => {
  const s = createSession({ scenario: { preset: 'severeDrySpell' }, approval: 'auto', allocation: 'optimized' });
  let snap = null;
  while (!s.done) { s.step(5); const x = s.snapshot({ include: [] }); if (x.plant.allocation?.plan) { snap = x; break; } }
  assert.ok(snap, 'a plan appears');
  assert.equal(snap.session.allocation, 'optimized');
  assert.equal(snap.session.truthRevealed, false);
  const html = allocationPanel(snap, { modes: listAllocationModes(), current: 'optimized' });
  for (const text of ['Exhaust scrubbers', 'Ultrapure water for production', 'Cooling-tower make-up', 'raw fresh intake', 'not inventory-adjusted', 'FORECAST', 'Grade separation only']) assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /hidden fault|fault component|truth/i);
  const note = experienceAllocationNote(snap, { modes: listAllocationModes(), current: 'optimized' });
  assert.match(note, /V4 constrained allocation is on/);
});

test('Judge allocation table and stored V4 evidence show protection gains and operational costs together', () => {
  const cmp = createSession({ scenario: { preset: 'scrubberSqueeze' }, approval: 'auto' }).compareAllocation();
  const table = allocationComparison(cmp);
  for (const text of ['Preventable scrubber shortfall', 'Lots completed', 'Weighted lateness', 'Net fresh water per completed lot', 'inventory-adjusted', 'Raw fresh intake']) assert.ok(table.includes(text), text);
  const shortage = JSON.parse(read('evidence/evidence-v4-shortage.json'));
  const steptest = JSON.parse(read('evidence/evidence-v4-steptest.json'));
  const ev = v4EvidenceSection(shortage, steptest);
  assert.match(ev, /37 → 0/);
  assert.match(ev, /46 fewer/);
  assert.match(ev, /unavoidable under the model's restriction rule/i);
  assert.match(ev, /STORED SIMULATIONS/);
  assert.match(ev, /four-experiment/);
  assert.doesNotMatch(ev, /live run/i);
});

test('Static package ships the V4 evidence files and the audit-fixed engine', () => {
  const build = read('tools/build-static.mjs');
  for (const f of ['evidence-v3.json', 'evidence-v4-shortage.json', 'evidence-v4-steptest.json']) assert.ok(build.includes(f), f);
  assert.match(read('engine/scheduler.js'), /baseFeasible && best\.cost <= lowerBound/);
  assert.match(read('engine/scheduler.js'), /met: !hardInfeasible/);
});
