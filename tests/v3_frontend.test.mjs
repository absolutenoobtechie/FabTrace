import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSession, listPolicies, listScenarios } from '../engine/api.js';
import { benchmarkRows, comparisonRows, frontierMatrix, storyProgress, v3BenchmarkRows, v3PairedLoss } from '../app/v3-model.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const evidence = JSON.parse(read('app/data/evidence.json'));
const evidenceV3 = JSON.parse(read('evidence/evidence-v3.json'));

test('V3 shell uses the public worker contract and keeps truth sealed', () => {
  const html = read('index.html');
  const main = read('app/v3-main.js');
  assert.match(html, /id="factorySvg"/);
  assert.match(html, /id="actionPanel"/);
  assert.match(html, /id="allocationRibbon"/);
  assert.match(html, /M1 measured/);
  assert.match(html, /control-help/);
  assert.match(html, /id="view-evidence"/);
  assert.match(html, /id="view-judge"/);
  assert.match(main, /from ['"]\.\.\/engine\/client\.js['"]/);
  assert.match(main, /\.\.\/engine\/worker\.js/);
  assert.doesNotMatch(main, /\.\.\/engine\/(?:controller|episode|sim|infer|design)\.js/);
  assert.match(main, /approval: 'interactive'/);
  assert.match(main, /if \(!state\.truth\)/);
  assert.match(main, /if \(!result\?\.ok\)/);
  assert.match(main, /evidence\/evidence-v3\.json/);
  assert.doesNotMatch(main, /contract 2\.0\.0/);
});

test('V3 benchmark view maps fresh V3 stress results and paired savings without fabricating data', () => {
  const stress = v3BenchmarkRows(evidenceV3, 'fresh-stress');
  const active = stress.find(row => row.id === 'active');
  const v2 = stress.find(row => row.id === 'v2');
  assert.ok(active && v2);
  assert.ok(Array.isArray(active.correctCI));
  assert.ok(Number.isFinite(active.unnecessaryInterventions));
  assert.ok(Number.isFinite(active.meanDiagnosticWater));
  const paired = v3PairedLoss(evidenceV3, 'fresh-stress', 'active − v2');
  assert.ok(Number.isFinite(paired.meanLossDiff));
  assert.equal(paired.ci.length, 2);
});

test('V3 optional assessments, lot variability and verification quality reach the frontend contract', () => {
  const session = createSession({ scenario: { preset: 'twins' }, policy: 'active', approval: 'interactive' });
  assert.match(session.snapshot().contractVersion, /^2\.([1-9]|\d{2,})\.\d+$/); // V4: 2.2.0 is additive over 2.1.0
  assert.equal(session.snapshot().sensorHealth.lotVariability.lotsMeasured, 0);
  let correctionProposal = null;
  for (let i = 0; i < 12 && !session.done; i += 1) {
    session.runToNextDecision();
    const proposal = session.pendingApproval();
    if (!proposal) continue;
    assert.equal(session.approve(proposal.id, { operator: 'frontend test' }).ok, true);
    if (proposal.category === 'correction') { correctionProposal = proposal; break; }
  }
  assert.ok(correctionProposal?.assessment);
  assert.ok(Number.isFinite(correctionProposal.assessment.expectedWaterSavedL));
  assert.ok(correctionProposal.assessment.economics.status);
  for (let i = 0; i < 12 && !session.done; i += 1) {
    session.runToNextDecision();
    const proposal = session.pendingApproval();
    if (proposal) assert.equal(session.approve(proposal.id, { operator: 'frontend test' }).ok, true);
  }
  const correction = session.snapshot().corrections.at(-1);
  assert.ok(correction?.verification);
  assert.ok(Number.isFinite(correction.verification.plannedMinutes));
  assert.ok(listPolicies().some(policy => policy.id === 'v2'));
});

test('V3 maps flat benchmark frontier cells and live sample counts', () => {
  const matrix = frontierMatrix(evidence.frontier);
  assert.equal(matrix.length, evidence.frontier.magnitudes.length);
  assert.equal(matrix[0].length, evidence.frontier.noises.length);
  assert.deepEqual(matrix[0][1], { magnitude: 0.5, noise: 0.4, n: 6, correct: 2, incorrect: 0, uncertain: 2, missed: 2 });
  const standard = benchmarkRows(evidence, 'benchmark');
  const stress = benchmarkRows(evidence, 'stress');
  assert.equal(standard.find(row => row.id === 'active').n, evidence.benchmark.config.n);
  assert.equal(stress.find(row => row.id === 'active').n, evidence.stress.config.n);
});

test('V3 operator story is a five-stage progression and names the live decision rail', () => {
  const session = createSession({ scenario: { preset: 'twins' }, policy: 'active', approval: 'interactive' });
  const initial = storyProgress(session.snapshot(), []);
  assert.deepEqual(initial.map(step => step.label), ['Observe', 'Investigate', 'Experiment', 'Diagnose', 'Recover']);
  let result;
  for (let i = 0; i < 6 && !session.pendingApproval(); i += 1) result = session.runToNextDecision();
  const pending = session.snapshot();
  const progress = storyProgress(pending, session.eventsSince(0));
  assert.equal(pending.pendingApproval?.category, 'experiment');
  assert.equal(progress[2].active, true);
  assert.match(read('app/v3-main.js'), /Review the highlighted operator decision/);
  assert.match(read('app/v3-main.js'), /process-grade boundary protected/);
  assert.ok(session.eventsSince(0).some(event => event.type === 'anomaly.detected'));
});

test('V3 Twin tools operator workflow reaches measured recovery through real approvals', () => {
  const session = createSession({ scenario: { preset: 'twins' }, policy: 'active', approval: 'interactive' });
  const eventTypes = [];
  for (let i = 0; i < 12 && !session.done; i += 1) {
    const result = session.runToNextDecision();
    eventTypes.push(...result.events.map(event => event.type));
    const proposal = session.pendingApproval();
    if (proposal) {
      assert.equal(proposal.category === 'experiment' || proposal.category === 'correction', true);
      const decision = session.approve(proposal.id, { operator: 'test operator' });
      assert.equal(decision.ok, true, decision.reasons?.join(' '));
    }
  }
  assert.ok(eventTypes.includes('anomaly.detected'));
  assert.ok(eventTypes.includes('experiment.observed'));
  assert.ok(eventTypes.includes('correction.executing'));
  assert.ok(eventTypes.includes('recovery.verified'));
  assert.equal(session.snapshot().status.phase, 'resolved');
  assert.equal(session.snapshot().session.truthRevealed, false);
});

test('V3 rejection and reset remain engine-authenticated decisions', () => {
  const session = createSession({ scenario: { preset: 'twins' }, policy: 'active', approval: 'interactive' });
  for (let i = 0; i < 4 && !session.pendingApproval(); i += 1) session.runToNextDecision();
  const proposal = session.pendingApproval();
  assert.ok(proposal, 'Twin tools should request a diagnostic approval');
  const rejected = session.reject(proposal.id, { operator: 'test operator', reason: 'test rejection' });
  assert.equal(rejected.ok, true, rejected.reasons?.join(' '));
  assert.equal(session.pendingApproval(), null);
  assert.ok(session.eventsSince(0).some(event => event.type === 'experiment.rejected'));
  session.step(1, { stopOnDecision: false });
  session.reset();
  const reset = session.snapshot();
  assert.equal(reset.clock.t, 0);
  assert.equal(reset.session.truthRevealed, false);
  assert.equal(reset.events.length, 0);
});

test('V3 judge comparison keeps active baseline and comparison columns distinct', () => {
  const session = createSession({ scenario: { preset: 'twins' }, policy: 'active', approval: 'auto' });
  session.runToEnd();
  const comparison = session.compare(['unmonitored']);
  const rows = comparisonRows(comparison, 'unmonitored');
  assert.equal(rows[1][0], 'Excess avoidable loss vs active reference');
  assert.equal(rows[1][1], '0 L (reference)');
  assert.equal(rows[1][2], '+600 L vs active');
  assert.equal(rows[4][1], '42 completed');
  assert.equal(rows[4][2], '42 completed');
  const truth = session.revealTruth();
  assert.ok(truth.components);
  assert.equal(session.snapshot().session.truthRevealed, true);
});

test('V3 can initialize every catalogue scenario without mock data', () => {
  for (const scenario of listScenarios()) {
    const session = createSession({ scenario: { preset: scenario.id }, policy: 'active', approval: 'auto' });
    assert.doesNotThrow(() => session.runToEnd(), scenario.id);
    const snapshot = session.snapshot({ include: ['events'] });
    assert.equal(snapshot.session.scenario.id, scenario.id);
    assert.ok(snapshot.clock.t > 0 || snapshot.clock.done, scenario.id);
    assert.ok(Array.isArray(snapshot.events), scenario.id);
  }
});
