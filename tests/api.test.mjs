// Contract tests for engine/api.js (the frontend interface).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession, getTopology, listScenarios, listPolicies, validateScenario, FabtraceSession, CONTRACT_VERSION } from '../engine/api.js';

const isPlainJson = v => JSON.stringify(JSON.parse(JSON.stringify(v))) === JSON.stringify(v);
const FORBIDDEN = /"(fault|judgeNote|hiddenPlant|toolExcess|leakL|trueLossSeries|truthHypothesis|mismatch|n1)"/;

test('API 1: topology and catalogue are JSON and consistent', () => {
  const t = getTopology();
  assert.equal(t.contractVersion, CONTRACT_VERSION);
  assert.ok(isPlainJson(t));
  assert.equal(t.tools.length, 6); assert.equal(t.zones.length, 3);
  const ids = new Set(t.nodes.map(n => n.id));
  for (const p of t.pipes) { assert.ok(ids.has(p.from), p.from); assert.ok(ids.has(p.to), p.to); }
  assert.deepEqual(t.hypotheses.map(h => h.id), ['H0', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'Z1', 'Z2', 'Z3', 'MB']);
  assert.ok(listScenarios().every(s => !('judgeNote' in s)));
  assert.ok(listScenarios({ judge: true }).every(s => typeof s.judgeNote === 'string'));
  assert.ok(listPolicies().some(p => p.id === 'unmonitored'));
});

test('API 2: snapshots never leak hidden truth, at every phase, for every preset', () => {
  for (const sc of listScenarios()) {
    const s = createSession({ scenario: { preset: sc.id }, approval: 'auto' });
    for (const n of [40, 60, 80, 120, 400]) {
      s.step(n - s.t > 0 ? n - s.t : 1);
      const snap = s.snapshot();
      assert.ok(isPlainJson(snap), `${sc.id} not plain JSON`);
      assert.ok(!FORBIDDEN.test(JSON.stringify(snap)), `${sc.id}@${s.t} leaks truth`);
      assert.equal(snap.session.truthRevealed, false);
    }
  }
});

test('API 3: interactive flow pauses for approval, approve runs the plan', () => {
  const s = createSession({ scenario: { preset: 'twins' } });
  let r = s.runToNextDecision();
  while (!r.pendingApproval && !r.done) r = s.runToNextDecision();
  assert.equal(r.stoppedBy, 'approval');
  const t0 = s.t;
  assert.equal(s.step(5).advanced, 0, 'time must not pass while approval is pending');
  assert.equal(s.t, t0);
  const a = s.approve(r.pendingApproval.id, { operator: 'test' });
  assert.ok(a.ok); assert.equal(a.proposal.status, 'approved'); assert.equal(a.proposal.decidedBy, 'test');
  while (!s.done) { const x = s.runToEnd(); if (x.pendingApproval) s.approve(x.pendingApproval.id); }
  const res = s.results();
  assert.equal(res.metrics.outcome, 'correct');
  assert.equal(res.metrics.identified, 'T2');
  assert.ok(s.snapshot().corrections.some(c => c.status === 'verified'));
});

test('API 4: interactive with immediate approval equals auto mode', () => {
  const a = createSession({ scenario: { preset: 'leak' }, approval: 'auto' }); a.runToEnd();
  const b = createSession({ scenario: { preset: 'leak' } });
  while (!b.done) { const r = b.runToEnd(); if (r.pendingApproval) b.approve(r.pendingApproval.id); }
  const ma = a.results().metrics, mb = b.results().metrics;
  for (const k of ['outcome', 'identified', 'avoidableLoss', 'delayMinutes', 'experiments', 'batchesDone']) assert.deepEqual(mb[k], ma[k], k);
});

test('API 5: reject, expire and replay', () => {
  const s = createSession({ scenario: { preset: 'twins' } });
  let r = s.runToNextDecision(); while (!r.pendingApproval) r = s.runToNextDecision();
  const rej = s.reject(r.pendingApproval.id, { reason: 'busy' });
  assert.ok(rej.ok); assert.equal(rej.proposal.status, 'rejected');
  assert.ok(s.eventsSince(0).some(e => e.type === 'experiment.rejected'));
  s.step(60);
  const p = s.pendingApproval();
  if (p) { s.step(400, { force: true }); assert.ok(['expired', 'invalidated', 'withdrawn'].includes(s.snapshot().proposals.find(x => x.id === p.id).status)); }
  const rec = s.exportReplay();
  const again = FabtraceSession.replay(rec);
  assert.deepEqual(again.snapshot({ include: ['events', 'lots'] }), s.snapshot({ include: ['events', 'lots'] }));
});

test('API 6: truth is judge-only and recorded; results gated until end or reveal', () => {
  const s = createSession({ scenario: { preset: 'bias' }, approval: 'auto' });
  s.step(30);
  assert.equal(s.results().available, false);
  const truth = s.revealTruth();
  assert.equal(truth.components[0].hypothesis, 'MB');
  assert.equal(s.snapshot().session.truthRevealed, true);
  assert.ok(s.eventsSince(0).some(e => e.type === 'judge.truth_revealed'));
  assert.equal(s.results().available, true);
});

test('API 7: compare against the unmonitored counterfactual', () => {
  const s = createSession({ scenario: { preset: 'twins' }, approval: 'auto' }); s.runToEnd();
  const c = s.compare(['unmonitored']);
  const o = c.others[0];
  assert.ok(o.versusReference.waterRecoveredL > 0);
  assert.equal(o.metrics.avoidableLoss - c.reference.metrics.avoidableLoss, o.versusReference.waterRecoveredL);
  assert.match(o.versusReference.caveat, /not a verified saving/);
});

test('API 8: custom scenario validation and abstention state', () => {
  assert.equal(validateScenario({ fault: { type: 'tool', target: 9 } }).ok, false);
  assert.equal(validateScenario({ fault: { type: 'tool', target: 1, magnitude: 3, onset: 40 } }).ok, true);
  const s = createSession({ scenario: { preset: 'frozen' }, approval: 'auto' }); s.runToEnd();
  const snap = s.snapshot();
  assert.ok(snap.events.some(e => e.type === 'diagnosis.abstained') || snap.status.insufficientEvidence || snap.investigation.diagnosis, 'frozen preset reaches an explicit state');
});
