// V3 engine behaviour: API compatibility, frozen V2 settings, false-identification
// prevention, intermittent faults, lot variability, intervention decisions, recovery
// verification, hidden-information isolation and determinism.
// Scenario seeds are from the V3 development range (stress 6000–6199), never from the
// pre-registered evaluation sets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Episode } from '../engine/episode.js';
import { stressScenario } from '../engine/scenarios.js';
import { makeScenario } from '../engine/plant.js';
import { createSession, listPolicies, CONTRACT_VERSION } from '../engine/api.js';
import { POLICIES, CTRL } from '../engine/controller.js';
import { assessIntervention } from '../engine/decision.js';

const stress = (seed, policy = 'active', options) => { const ep = new Episode(stressScenario(seed), policy, options ? { options } : {}); const m = ep.run(); return { ep, m }; };

test('V3-1: contract is a minor (additive) version bump and the V2 policy stays available', () => {
  // V4: contract 2.2.0 is a further additive bump; major version 2 and the V3 fields are unchanged.
  assert.match(CONTRACT_VERSION, /^2\.([1-9]|\d{2,})\.\d+$/);
  const ids = listPolicies().map(p => p.id);
  for (const k of ['active', 'passive', 'scheduleOnly', 'v2']) assert.ok(ids.includes(k), `policy ${k} listed`);
  assert.equal(POLICIES.v2.options, 'v2');
});

test('V3-2: snapshot keeps every V2 field and adds the V3 fields', () => {
  const s = createSession({ scenario: { stress: 6007 }, approval: 'auto' });
  s.runToEnd();
  const snap = s.snapshot();
  for (const k of ['contractVersion', 'status', 'sensorHealth', 'investigation', 'experiments', 'proposals', 'corrections', 'production']) assert.ok(k in snap, `snapshot.${k}`);
  assert.ok('lotVariability' in snap.sensorHealth);
  const lv = snap.sensorHealth.lotVariability;
  assert.ok(lv && lv.relativeSd >= CTRL.lotSdMin && lv.relativeSd <= CTRL.lotSdMax && lv.lotsMeasured >= 0, JSON.stringify(lv));
  const d = snap.investigation.diagnosis;
  if (d) { assert.ok(['constant', 'intermittent'].includes(d.profile)); assert.ok('intervention' in d); }
  for (const c of snap.corrections) { assert.ok('beforeAfter' in c); assert.ok('verification' in c); }
  JSON.stringify(snap); // serialisable
});

test('V3-3: the frozen v2 policy still makes the V2 false identification; V3 does not', () => {
  for (const seed of [6022, 6050]) {
    const v2 = stress(seed, 'v2'), v3 = stress(seed);
    assert.equal(v2.m.faultType, 'none');
    assert.equal(v2.m.outcome, 'false-identification', `v2 ${seed}`);
    assert.notEqual(v3.m.outcome, 'false-identification', `v3 ${seed}`);
    assert.equal(v3.ep.ctrl.recoveries.filter(r => r.kind !== 'flag').length, 0, 'no maintenance on a healthy plant');
  }
});

test('V3-4: an intermittent fault is identified with its on/off pattern (V2 could not)', () => {
  const v2 = stress(6014, 'v2'), v3 = stress(6014);
  assert.notEqual(v2.m.outcome, 'correct');
  assert.equal(v3.m.outcome, 'correct');
  const d = v3.ep.ctrl.diagnosis ?? null;
  const ev = v3.ep.ctrl.feed.find(e => e.type === 'diagnosis.identified');
  assert.equal(ev.data.profile, 'intermittent');
  assert.ok(v3.ep.ctrl.feed.some(e => e.type === 'investigation.pattern'));
  if (d && d.profile === 'intermittent') assert.ok(d.duty > 0 && d.duty < 1 && d.thetaOn > d.theta);
});

test('V3-5: lot variance estimate is bounded and learnt from completed lots', () => {
  const { ep } = stress(6022); // fault-free: lots are only learnt outside open alarms
  const c = ep.ctrl;
  assert.ok(c.lotVar.n > 5, `lots measured ${c.lotVar.n}`);
  const sd = c.lotSd();
  assert.ok(sd >= CTRL.lotSdMin && sd <= CTRL.lotSdMax, `${sd}`);
  const off = stress(6022, 'active', { lotEffects: false }).ep.ctrl;
  assert.equal(off.lotVar.n, 0, 'disabled flag learns nothing');
});

test('V3-6: a successful repair is verified despite lot-to-lot noise (V2 logic called it failed)', () => {
  const on = stress(6007).ep.ctrl.recoveries, off = stress(6007, 'active', { verifyCheck: false }).ep.ctrl.recoveries;
  assert.equal(on[0].kind, 'repair'); assert.equal(on[0].status, 'verified');
  assert.equal(off[0].status, 'failed');
  assert.ok(on[0].verification && on[0].verification.plannedMinutes >= CTRL.verifyFor);
});

test('V3-7: intervention check — act, defer or mitigate on water balance, with break-even economics', () => {
  const schedule = [{ tool: 2, status: 'pending', start: 200, duration: 30 }, { tool: 2, status: 'done', start: 10, duration: 30 }];
  const plan = { kind: 'maintenance', window: { start: 100, duration: 20, flushMinutes: 2 }, waterCost: 20, delayMinutes: 0 };
  const d = { h: 3, theta: 3, sd: 0.3, p: 0.99 };
  const now = assessIntervention(d, plan, { t: 90, horizon: 360, schedule });
  assert.equal(now.option, 'act-now');
  assert.equal(now.activeMinutesAfterFix, 30);
  assert.ok(Math.abs(now.expectedWaterSavedL - 0.99 * 3 * 30) < 1e-9);
  const late = assessIntervention(d, plan, { t: 90, horizon: 360, schedule: schedule.filter(b => b.status === 'done') });
  assert.equal(late.option, 'defer', 'tool never runs again: the flush would waste water');
  assert.ok(/not scheduled to run again/.test(late.reason));
  // Break-even: at that water price the net economic value is zero.
  const e = now.economics;
  assert.ok(e.status.includes('placeholder'));
  if (e.breakEvenWaterCostPerM3 != null) {
    const k = e.breakEvenWaterCostPerM3 / e.currentWaterCostPerM3;
    const netAt = k * (e.waterSavedValue - e.interventionWaterValue) - e.interventionFixed - e.productionCost;
    assert.ok(Math.abs(netAt) < 1e-6, `net at break-even ${netAt}`);
  }
  const bias = assessIntervention({ h: 10, theta: 0.03, sd: 0.005, p: 0.99 }, { kind: 'flag' }, { t: 90, horizon: 360, schedule });
  assert.equal(bias.option, 'act-now');
  const mit = assessIntervention({ h: 7, theta: 2, sd: 0.2, p: 0.99 }, { kind: 'mitigate' }, { t: 90, horizon: 360, schedule });
  assert.equal(mit.option, 'mitigate');
});

test('V3-8: new controller-side modules cannot reach the simulator or hidden truth', () => {
  for (const f of ['intermittent.js', 'decision.js', 'impact.js']) {
    const src = readFileSync(new URL(`../engine/${f}`, import.meta.url), 'utf8');
    assert.ok(!/from '\.\/(sim|episode|metrics|bench|scenarios)\.js'/.test(src), `${f} imports the simulator side`);
    assert.ok(!/\.fault\b|hiddenParams|\.hidden\b|\.trace\b|\.ledger\b|truthHypothesis|\.components\b/.test(src), `${f} references hidden state`);
  }
});

test('V3-9: runs are deterministic (same seed, same events and metrics)', () => {
  const a = stress(6014), b = stress(6014);
  const strip = m => JSON.stringify({ ...m, runtimeMs: 0 });
  assert.equal(strip(a.m), strip(b.m));
  assert.deepEqual(a.ep.ctrl.feed.map(e => [e.t, e.type, e.body]), b.ep.ctrl.feed.map(e => [e.t, e.type, e.body]));
});

test('V3-10: every V3 flag can be switched off independently without errors', () => {
  for (const flag of ['lotEffects', 'xcheckFix', 'intermittent', 'lotRobust', 'interventionCheck', 'verifyCheck']) {
    const m = new Episode(makeScenario({ seed: 11, fault: { type: 'leak', target: 1, magnitude: 3, onset: 40 } }), 'active', { options: { [flag]: false } }).run();
    assert.equal(m.violations + m.rejectedActions + m.balanceErrors, 0, flag);
  }
});
