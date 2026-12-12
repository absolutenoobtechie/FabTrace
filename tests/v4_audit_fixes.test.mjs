// Regression tests for the two high-severity findings of the independent V4
// audit (12 Dec 2026). Reproducing inputs are taken from the audit's
// independent_checks.mjs.
//   V4-ALLOC-STAGE-REPORTING: a hard-infeasible scrubber stage reported met: true,
//     so the critical allocation.stage-infeasible event could be skipped.
//   V4-SCHED-INFEASIBLE-CERTIFICATE: an infeasible plan could be certified
//     optimalWithinModel: true.
import test from 'node:test';
import assert from 'node:assert/strict';
import { allocateFlows, planStarts, SCHED } from '../engine/scheduler.js';
import { recipeProfile, UTILITY } from '../engine/plant.js';
import { Episode } from '../engine/episode.js';
import { shortageScenario } from '../engine/scenarios.js';

const rng = seed => { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };

test('AUDIT-1: hard-infeasible scrubber allocation is reported as not met (audit reproducer)', () => {
  const a = allocateFlows({ supplyCap: 5, reclaimLevel: 0, level: 1000 }, 0);
  assert.equal(a.hardInfeasible, true);
  const s = a.stages[0];
  assert.equal(s.id, 'scrubber');
  assert.equal(s.met, false, 'stage must not claim its hard minimum is met');
  assert.ok(s.allocatedLpm <= 5 + 1e-9, `allocatedLpm counts only deliverable water (got ${s.allocatedLpm})`);
  assert.ok(s.guaranteedLpm < s.minLpm);
});

test('AUDIT-1b: scrubber stage met agrees with hardInfeasible and allocatedLpm never exceeds reading + fresh', () => {
  const r = rng(11);
  for (let n = 0; n < 2000; n++) {
    const obs = { supplyCap: r() * 40, reclaimLevel: r() * 40, level: r() * 8000 };
    const a = allocateFlows(obs, r() * 50);
    const s = a.stages[0];
    assert.equal(s.met, !a.hardInfeasible);
    assert.equal(s.met, s.guaranteedLpm >= UTILITY.scrubberMin - 1e-9);
    const scrubFresh = Math.min(UTILITY.scrubberMin - Math.min(UTILITY.scrubberMin, Math.max(0, obs.reclaimLevel - SCHED.reclaimMargin)), obs.supplyCap);
    assert.ok(s.allocatedLpm <= obs.reclaimLevel + scrubFresh + 1e-9);
    assert.ok(s.guaranteedLpm <= s.allocatedLpm + 1e-9);
  }
});

test('AUDIT-1c: shortage runs with hard-infeasible minutes emit allocation.stage-infeasible (dev seeds 7026, 7035)', () => {
  // Before the fix these seeds had 77 and 21 hard-infeasible minutes, every one
  // reported met: true, and the critical event was never emitted.
  for (const seed of [7026, 7035]) {
    const ep = new Episode(shortageScenario(seed), 'active', { allocation: 'optimized' });
    let inf = 0;
    const orig = ep.ctrl.stageEvents.bind(ep.ctrl);
    ep.ctrl.stageEvents = (t, a) => {
      if (a.hardInfeasible) { inf++; assert.equal(a.stages[0].met, false, `seed ${seed} t=${t}: hard-infeasible stage reported met`); }
      return orig(t, a);
    };
    const m = ep.run();
    assert.ok(inf > 0, `seed ${seed} exercises a hard-infeasible minute`);
    assert.ok(m.scrubberShortL > 0);
    const ev = ep.ctrl.log.filter(e => e.title === 'Scrubber minimum cannot be met');
    assert.ok(ev.length > 0, `seed ${seed}: critical stage event emitted`);
  }
});

test('AUDIT-2: an infeasible planning model is never certified optimal (audit reproducer)', () => {
  const prof = recipeProfile('A');
  const plan = planStarts({
    t: 100, obs: { level: 600 }, prodCap: 0, extraDraw: 0,
    schedule: [
      { id: 1, lot: 'R1', tool: 0, recipe: 'A', duration: prof.duration, status: 'running', actualStart: 101, start: 101, latest: 101, locked: true },
      { id: 2, lot: 'L2', tool: 1, recipe: 'A', duration: prof.duration, status: 'pending', start: 101, latest: 101, locked: false },
    ],
  });
  assert.equal(plan.baseFeasible, false);
  assert.equal(plan.optimalWithinModel, false);
  assert.equal(plan.status, 'infeasible');
});

test('AUDIT-2b: optimalWithinModel implies baseFeasible over random instances', () => {
  const r = rng(22);
  let infeasible = 0;
  for (let n = 0; n < 300; n++) {
    const t = 100, schedule = [];
    let id = 0;
    for (let k = 0; k < 1 + Math.floor(r() * 3); k++) { const tool = k, rc = r() < 0.5 ? 'A' : 'B', p = recipeProfile(rc); schedule.push({ id: id++, lot: `R${id}`, tool, recipe: rc, duration: p.duration, status: 'running', actualStart: t - Math.floor(r() * 10), start: t - 5, latest: t, locked: false }); }
    for (let i = 0; i < 1 + Math.floor(r() * 5); i++) { const tool = 3 + (i % 3), rc = r() < 0.5 ? 'A' : 'B', p = recipeProfile(rc), start = t + 1 + Math.floor(r() * 30); schedule.push({ id: id++, lot: `L${id}`, tool, recipe: rc, duration: p.duration, status: 'pending', start, latest: start + Math.floor(r() * 10), locked: r() < 0.2 }); }
    const plan = planStarts({ t, schedule, obs: { level: 500 + r() * 1500 }, prodCap: r() * 12, extraDraw: r() * 2 });
    if (!plan.baseFeasible) infeasible++;
    if (plan.optimalWithinModel) assert.equal(plan.baseFeasible, true);
    assert.equal(plan.status, !plan.baseFeasible ? 'infeasible' : plan.optimalWithinModel ? 'optimal-within-model' : 'best-found');
  }
  assert.ok(infeasible > 0, 'the generator exercises infeasible models');
});
