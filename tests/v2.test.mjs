// V2 engine behaviour: flush, fault profiles, sensor faults, robustness,
// multi faults, verification verdicts, counterfactual and the V1 pressure bug.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeScenario, RECLAIM, validateScenario } from '../engine/plant.js';
import { Episode } from '../engine/episode.js';
import { presetById, stressScenario, PRESETS } from '../engine/scenarios.js';

const runPreset = (id, policy = 'active', opts = {}) => { const ep = new Episode(makeScenario(presetById(id).opts), policy, opts); const m = ep.run(); return { ep, m }; };

test('V2-1: isolation test flush water is accounted and the boundary balance stays closed', () => {
  const { ep, m } = runPreset('leakZ3');
  const L = ep.plant.ledger;
  assert.equal(ep.plant.balanceErrors.length, 0, ep.plant.balanceErrors.join('\n'));
  assert.ok(L.flushDiagnostic > 0, 'an isolation test must flush the zone');
  assert.equal(m.diagnosticWater, L.flushDiagnostic);
  const dStock = (ep.plant.V - ep.scn.upwInitial) + (ep.plant.R - RECLAIM.initial);
  assert.ok(Math.abs(L.freshIn - (L.utilityUse + L.discharge + L.leak + dStock)) < 1e-6);
});

test('V2-2: no lot starts in a zone while it is isolated or flushing', () => {
  const { ep } = runPreset('leakZ3');
  const sched = ep.plant.publicSchedule();
  for (const o of ep.plant.outages.filter(o => o.began != null && o.kind === 'zone')) {
    for (const b of sched.filter(b => b.actualStart != null)) {
      const inZone = [[0, 1], [2, 3], [4, 5]][o.target].includes(b.tool);
      if (inZone) assert.ok(b.actualStart >= o.end || b.finish <= o.began, `lot ${b.lot} overlaps outage ${o.began}–${o.end}`);
    }
  }
});

test('V2-3: ramp and intermittent fault profiles follow their definitions', () => {
  const ramp = new Episode(makeScenario({ seed: 1, fault: { type: 'tool', target: 0, magnitude: 4, onset: 50, profile: 'ramp', rampMinutes: 100 } }), 'unmonitored');
  const c = ramp.plant.components[0];
  assert.equal(ramp.plant.componentLevel(c, 49), 0);
  assert.ok(Math.abs(ramp.plant.componentLevel(c, 100) - 0.5) < 0.02);
  assert.equal(ramp.plant.componentLevel(c, 200), 1);
  const fl = new Episode(makeScenario({ seed: 1, fault: { type: 'leak', target: 0, magnitude: 4, onset: 40, profile: 'intermittent', period: 20, onMinutes: 8 } }), 'unmonitored');
  const d = fl.plant.components[0];
  const on = [...Array(40).keys()].map(k => fl.plant.componentLevel(d, 40 + k) > 0).filter(Boolean).length;
  assert.equal(on, 16, 'on 8 of every 20 minutes');
});

test('V2-4: dirty data — dropouts are skipped, spikes rejected, and without robustness the meter is falsely blamed', () => {
  const a = runPreset('dirtyData');
  assert.ok(a.ep.ctrl.sensorStats.dropouts > 0 && a.ep.ctrl.sensorStats.outliers > 0);
  assert.equal(a.m.outcome, 'correct');
  assert.ok(!a.m.identifiedAll.includes('MB'), 'robust controller must not blame the meter');
  // V3 note: the ablation is run on the frozen V2 settings. V3's unbiased meter-vs-tank
  // cross-check no longer blames the meter here even without robust evidence handling.
  const b = runPreset('dirtyData', 'v2', { options: { robust: false } });
  assert.ok(b.m.identifiedAll.includes('MB'), 'ablation: without robust evidence handling the meter is flagged');
});

test('V2-5: a fix followed by readings below expectation is verified, not reported as failed', () => {
  const { ep } = runPreset('dirtyData');
  assert.equal(ep.ctrl.recoveries[0].status, 'verified');
  assert.ok(ep.ctrl.feed.some(e => e.type === 'anomaly.detected' && e.t > ep.ctrl.recoveries[0].completedAt), 'the later deviation is still investigated');
});

test('V2-6: a wrong correction is reported as failed and the investigation reopens', () => {
  // V3 note: V3 no longer makes the wrong call on this scenario (it stays uncertain), so
  // the shared verification mechanism is exercised through the frozen V2 settings.
  const ep = new Episode(stressScenario(6002), 'v2'); const m = ep.run();
  assert.equal(m.outcome, 'incorrect');
  assert.ok(m.recoveryVerdicts.includes('failed'));
  const failAt = ep.ctrl.feed.find(e => e.type === 'recovery.failed').t;
  assert.ok(ep.ctrl.alarms.some(a => a >= failAt));
});

test('V2-7: V1 bug regression — pressure mitigation actually reaches the plant', () => {
  const ep = new Episode(stressScenario(6004), 'active'); ep.run();
  const mit = ep.ctrl.recoveries.find(r => r.kind === 'mitigate');
  assert.ok(mit, 'scenario mitigates a Z2 leak by pressure');
  const after = ep.plant.trace.filter(x => x.t > mit.approvedAt + 2);
  assert.ok(after.some(x => x.pFrac[1] < 0.99), 'Z2 pressure must drop after the mitigation command');
});

test('V2-8: the unmonitored counterfactual never touches the plant', () => {
  const { ep, m } = runPreset('twins', 'unmonitored');
  assert.equal(ep.plant.outages.length, 0);
  assert.ok(ep.plant.trace.every(x => x.pFrac.every(p => p === 1)));
  assert.equal(m.delayMinutes, 0);
  assert.ok(ep.ctrl.feed.some(e => e.type === 'correction.none'));
});

test('V2-9: multi-fault scenarios run cleanly and are scored per component', () => {
  const { ep, m } = runPreset('double');
  assert.equal(ep.plant.balanceErrors.length, 0);
  assert.equal(m.components, 2);
  assert.equal(m.truthIds.length, 2);
  assert.ok(['correct', 'incorrect', 'uncertain'].includes(m.outcome));
});

test('V2-10: stress generator produces valid, balanced scenarios', () => {
  for (let s = 0; s < 200; s++) assert.doesNotThrow(() => validateScenario(stressScenario(500000 + s)));
  for (let s = 0; s < 6; s++) {
    const ep = new Episode(stressScenario(500000 + s), 'active'); const m = ep.run();
    assert.equal(m.balanceErrors, 0); assert.equal(m.violations, 0);
  }
});

test('V2-11: every preset runs without safety violations or balance errors', () => {
  for (const p of PRESETS) {
    const { m } = runPreset(p.id);
    assert.equal(m.violations, 0, p.id); assert.equal(m.balanceErrors, 0, p.id);
  }
});
