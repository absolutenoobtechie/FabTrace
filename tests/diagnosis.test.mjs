// Ambiguity, active experiments, constraints on experiments, recovery, uncertainty.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeScenario, TOOLS, HYPOTHESES } from '../engine/plant.js';
import { Plant } from '../engine/sim.js';
import { checkShift, checkPressure, checkIsolationTest, auditSchedule } from '../engine/constraints.js';
import { posterior, baselinePrior } from '../engine/infer.js';
import { designExperiments } from '../engine/design.js';
import { TWINS, run, episode, stepTo } from './helpers.mjs';

test('3. overlapping activity leaves two tools indistinguishable to a passive observer', () => {
  const ep = stepTo(episode(TWINS, 'passive'), 85);
  const p = ep.ctrl.post;
  assert.ok(p, 'investigation is running');
  assert.ok(Math.abs(p.prob[1] - p.prob[2]) < 0.02, `T1 ${p.prob[1]} vs T2 ${p.prob[2]}`);
  const amb = ep.ctrl.ambiguity();
  const pair = amb.pairs.find(x => (x.a === 1 && x.b === 2) || (x.a === 2 && x.b === 1));
  assert.ok(pair && pair.sep < 0.5, `separation ${pair?.sep}`);
  const { m } = run(TWINS, 'passive');
  assert.notEqual(m.outcome, 'correct', 'passive cannot resolve the twins in this scenario');
});

test('4. a valid schedule shift creates the missing information', () => {
  // V2: CUSUM input is clipped (robust to spikes), so the alarm comes ~1 min later
  // than in V1 and the multi-horizon design waits until the shift pays off (t≈53).
  // V3 note: the V2 figure (gain > 0.1 nat) is checked on the frozen 'v2' policy. V3 also
  // allows for lot-to-lot variability, so the same shift is worth slightly less information
  // (about 0.09 nat); it is still the chosen experiment and still separates T1 from T2.
  for (const [policy, minGain] of [['v2', 0.1], ['active', 0.05]]) {
    const ep = stepTo(episode(TWINS, policy), 56);
    const e = ep.ctrl.experiments[0];
    assert.equal(e.kind, 'shift', policy);
    assert.ok(e.gain > minGain && e.sepAfter > 5 * Math.max(0.5, e.sepBefore), `${policy}: gain ${e.gain}, sep ${e.sepBefore}→${e.sepAfter}`);
    assert.deepEqual([e.h1, e.h2].sort(), [1, 2], 'the experiment targets the T1/T2 ambiguity');
  }
  const { m } = run(TWINS, 'active');
  assert.equal(m.outcome, 'correct'); assert.equal(m.identified, 'T2');
});

test('experiment selection depends on the evidence, not a fixed recipe', () => {
  const kinds = s => run(s).ep.ctrl.experiments.map(e => e.kind);
  assert.ok(kinds(TWINS).includes('shift'));
  assert.ok(kinds({ seed: 3, fault: { type: 'leak', target: 1, magnitude: 3, onset: 30 } }).every(k => k === 'isolate'));
  assert.equal(kinds({ seed: 9, fault: { type: 'bias', magnitude: 0.06, onset: 40 } }).length, 0, 'bias is resolved from the tank balance without intervening');
});

test('7. invalid schedule changes are rejected', () => {
  const plant = new Plant(makeScenario({ seed: 69, lockedFrac: 0.4 }));
  for (let t = 0; t < 10; t++) plant.step({ product: 40, utilFromReclaim: 30, utilFromFresh: 0 });
  const S = plant.publicSchedule(), O = [];
  const running = S.find(b => b.status === 'running');
  const locked = S.find(b => b.locked && b.status === 'pending');
  const free = S.find(b => !b.locked && b.status === 'pending' && b.start > 30);
  assert.equal(checkShift(S, O, running.id, running.actualStart + 3, 10).ok, false);
  assert.equal(checkShift(S, O, locked.id, locked.start + 2, 10).ok, false);
  assert.equal(checkShift(S, O, free.id, free.latest + 1, 10).ok, false);
  assert.equal(checkShift(S, O, free.id, free.start + 0.5, 10).ok, false);
  const nextOnTool = S.filter(b => b.tool === free.tool && b.start > free.start).sort((a, b) => a.start - b.start)[0];
  if (nextOnTool) assert.equal(checkShift(S, O, free.id, nextOnTool.start - 1, 10).ok, false);
  const before = free.start;
  plant.apply([{ type: 'shift', id: free.id, start: free.latest + 5 }]);
  assert.equal(plant.batches.find(b => b.id === free.id).start, before, 'plant ignores the invalid shift');
  assert.ok(plant.rejected.length >= 1);
});

test('8. protected running recipes are never interrupted or moved', () => {
  for (const opts of [TWINS, { seed: 3, fault: { type: 'leak', target: 1, magnitude: 3, onset: 30 } }, { seed: 11, supply: { start: 20, end: 300, cap: 18 }, upwInitial: 2600 }]) {
    const { ep } = run(opts);
    for (const b of ep.plant.batches.filter(x => x.actualStart != null && x.finish != null)) {
      assert.equal(b.finish - b.actualStart, b.duration, `${b.lot} was interrupted`);
      assert.equal(b.status, 'done');
    }
    assert.equal(ep.plant.rejected.length, 0, 'the controller never even proposed an invalid action');
  }
});

test('9. invalid pressure and isolation experiments are rejected', () => {
  const plant = new Plant(makeScenario({ seed: 69 }));
  for (let t = 0; t < 10; t++) plant.step({ product: 40, utilFromReclaim: 30, utilFromFresh: 0 });
  const S = plant.publicSchedule();
  assert.equal(checkPressure(S, [], 0, 0.9, 20, 30, 10, 'experiment', 360).ok, false, 'below the modelled limit');
  assert.equal(checkPressure(S, [], 0, 0.95, 11, 20, 10, 'experiment', 360).ok, false, 'zone tools are running');
  assert.equal(checkIsolationTest(S, [], 1, 36, 44, 10).ok, false, 'Z2 may not be isolated');
  assert.equal(checkIsolationTest(S, [], 0, 11, 19, 10).ok, false, 'zone busy');
  plant.apply([{ type: 'pressure', zone: 0, value: 0.8, from: 12, to: 20, purpose: 'experiment' }]);
  assert.equal(plant.pressureFrac(0, 15), 1, 'plant keeps nominal pressure');
});

test('13. machine assignments remain valid and discrete', () => {
  for (const opts of [TWINS, { seed: 18, fault: { type: 'tool', target: 1, magnitude: 4, onset: 36 } }, { seed: 11, supply: { start: 20, end: 300, cap: 18 }, upwInitial: 2600 }]) {
    const { ep } = run(opts);
    assert.deepEqual(auditSchedule(ep.plant.batches, ep.plant.outages), []);
    for (const b of ep.plant.batches) {
      assert.ok(Number.isInteger(b.tool) && TOOLS[b.tool].qualified.includes(b.recipe));
      if (b.actualStart != null) assert.ok(Number.isInteger(b.actualStart));
    }
  }
});

test('15. recovery has real consequences, and only fixes a fault that is there', () => {
  const { ep } = run(TWINS);
  const o = ep.plant.outages.find(x => x.kind === 'tool');
  assert.equal(o.target, 1); assert.ok(o.ended != null);
  assert.equal(ep.plant.fault.cleared, o.completedAt, 'fault removed when maintenance completes (before the post-maintenance flush)');
  assert.ok(o.ended >= o.completedAt, 'tool returns to service only after its flush');
  const after = ep.plant.trace.filter(r => r.t >= o.ended);
  assert.ok(after.every(r => r.excess === 0), 'no abnormal draw after repair');
  assert.ok(ep.ctrl.log.some(l => l.title === 'Recovery verified' && /Re-measured abnormal draw: 0\.\d/.test(l.body)), 'effect re-measured from new data');
  // Maintenance on the wrong tool leaves the fault in place.
  const plant = new Plant(makeScenario(TWINS));
  plant.apply([{ type: 'outage', kind: 'tool', target: 0, start: 38, duration: 5, purpose: 'maintenance' }]);
  for (let t = 0; t < 120; t++) plant.step({ product: 50, utilFromReclaim: 30, utilFromFresh: 0 });
  assert.equal(plant.fault.active, true);
  assert.ok(plant.ledger.toolExcess > 0);
});

test('16. unidentifiable cases end in uncertainty or abstention, not a guess', () => {
  const frozen = run({ seed: 69, fault: { type: 'tool', target: 0, magnitude: 4, onset: 36 }, slack: 0, lockedFrac: 1 });
  assert.equal(frozen.m.identified, null);
  assert.ok(['unresolved', 'investigating'].includes(frozen.ep.ctrl.mode));
  assert.ok(frozen.ep.ctrl.log.some(l => l.kind === 'design'), 'it explains why no experiment was run');
  const dbl = run({ seed: 12, fault: { type: 'double', targets: [0, 4], magnitude: 3, onset: 50 } });
  assert.equal(dbl.m.identified, null);
  assert.ok(dbl.ep.ctrl.log.some(l => l.kind === 'abstain'));
});

test('17. normal scenarios stay normal', () => {
  for (const seed of [21, 22, 23, 24, 25, 26]) {
    const { m } = run({ seed, fault: { type: 'none' } });
    assert.equal(m.identified, null, `seed ${seed} identified ${m.identified}`);
  }
});

test('inference recovers a planted signal and treats unmodelled data as a misfit', () => {
  const mk = (t, act, r) => ({ kind: 'm', t, A: Float64Array.from(act.map(a => a * 10)), act: Float64Array.from(act), lf: new Float64Array([1, 1, 1]), y0: act.reduce((s, a) => s + a * 10, 0), r, sigma: 0.3 });
  const rows = [];
  for (let t = 0; t < 40; t++) { const act = [1, t % 3 === 0 ? 0 : 1, 0, 0, 0, 0]; rows.push(mk(t, act, 3 * act[1] + 0.3 * Math.sin(t * 7.3))); }
  const p = posterior(rows, baselinePrior(), { taus: [0] });
  assert.equal(HYPOTHESES[p.best].id, 'T2');
  assert.ok(Math.abs(p.mean[p.best] - 3) < 0.3);
  assert.ok(p.fitZ < 3);
  const bad = rows.map((r, i) => ({ ...r, r: r.r + (i % 2 ? 4 : -4) }));
  assert.ok(posterior(bad, baselinePrior(), { taus: [0] }).fitZ > 4.5, 'misfit flagged');
});

test('experiment value is zero when every explanation predicts the same future', () => {
  const ep = stepTo(episode(TWINS, 'active'), 52);
  const post = ep.ctrl.post;
  const fake = { ...post, prob: post.prob.map((_, h) => (h === 1 || h === 2 ? 0.5 : 0)), order: [1, 2, ...post.order.filter(h => h !== 1 && h !== 2)] };
  const d = designExperiments({ t: 52, schedule: ep.ctrl.schedule, outages: [], post: fake, pressureAt: () => 1, isolatedAt: () => false, sigmaMeter: 0.35, horizon: 360, allowPressure: true, tank: null });
  for (const c of d.candidates.filter(c => c.kind !== 'shift')) assert.ok(Math.abs(c.gain) < 1e-6, `${c.kind} cannot separate two tools`);
  assert.ok(d.candidates.some(c => c.kind === 'shift' && c.gain > 0.1));
});
