// V4 engine: constrained allocation under shortage (flow priority fill and
// rolling-horizon lot-start plan), its certificate, dormancy (exact V3
// reproduction when there is no shortage), and the conventional step-test arm.
// Scenario seeds: random instances from fixed generators, V3 fresh-set seeds only
// for the dormancy check (compared with stored V3 evidence, nothing re-tuned),
// and the shortage development range 7000–7099.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Episode } from '../engine/episode.js';
import { makeScenario, randomScenario, recipeProfile, UPW, UTILITY } from '../engine/plant.js';
import { stressScenario, shortageScenario } from '../engine/scenarios.js';
import { allocateFlows, planStarts, lotCost, SCHED } from '../engine/scheduler.js';
import { TWINS } from './helpers.mjs';

// Small deterministic generator for test instances.
const rng = seed => { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };

// ------------------------------------------------------------------ Layer A
test('V4-1: flow priority fill is feasible and lexicographically optimal against brute force', () => {
  // Objective, in priority order: guaranteed scrubber supply (reclaim counted only
  // down to the sensor margin), UPW make-up deficit, cooling shortfall, fresh use.
  const r = rng(1);
  const key = a => [a.scrub, a.upwDef, a.cool, a.fresh];
  const better = (a, b) => { const x = key(a), y = key(b); for (let i = 0; i < 4; i++) { if (x[i] < y[i] - 1e-6) return true; if (x[i] > y[i] + 1e-6) return false; } return false; };
  for (let n = 0; n < 120; n++) {
    const obs = { supplyCap: Math.floor(r() * 41), reclaimLevel: Math.floor(r() * 31), level: Math.floor(r() * 8000) };
    const demand = Math.floor(r() * 50);
    const a = allocateFlows(obs, demand);
    const want = Math.max(0, demand + SCHED.gain * (UPW.setpoint - obs.level));
    const sMin = UTILITY.scrubberMin, cNeed = UTILITY.demand - sMin;
    const R = obs.reclaimLevel, sure = Math.max(0, R - SCHED.reclaimMargin);
    const fresh = a.utilFromFresh + a.product / UPW.recovery;
    assert.ok(fresh <= obs.supplyCap + 1e-9, 'fresh within the allowance');
    assert.ok(a.utilFromReclaim <= R + SCHED.reclaimMargin + 1e-9, 'reclaim request within reading + margin (the plant delivers only what exists)');
    assert.ok(a.product <= UPW.productCap + 1e-9 && a.reclaimToUPW === 0, 'plant limit and grade rule');
    const g = { scrub: sMin - a.stages[0].guaranteedLpm, upwDef: Math.max(0, want - a.product), cool: cNeed - a.stages[2].allocatedLpm, fresh };
    for (let f1 = 0; f1 <= Math.min(sMin, obs.supplyCap); f1++) {
      for (let f2 = 0; f1 + f2 <= obs.supplyCap; f2++) {
        const prod = f2 * UPW.recovery;
        if (prod > UPW.productCap + 1e-9) break;
        const ask = R + SCHED.reclaimMargin, coolRec = Math.min(cNeed, Math.max(0, ask - Math.min(sMin, ask)));
        const f3 = Math.min(cNeed - coolRec, obs.supplyCap - f1 - f2);
        const b = { scrub: sMin - Math.min(sMin, sure + f1), upwDef: Math.max(0, want - prod), cool: cNeed - coolRec - f3, fresh: f1 + f2 + f3 };
        assert.ok(!better(b, g), `grid split beats the priority fill: ${JSON.stringify({ obs, demand, b, g })}`);
      }
    }
    assert.equal(a.hardInfeasible, obs.supplyCap + Math.min(sMin, sure) < sMin - 1e-9);
  }
});

// ------------------------------------------------------------------ Layer B
function instance(r, nLots, { horizon = SCHED.horizon } = {}) {
  const t = 100;
  const schedule = [];
  let id = 0;
  // a running lot on a random tool
  if (r() < 0.6) { const tool = Math.floor(r() * 6), rc = tool < 3 ? 'A' : 'B'; const p = recipeProfile(rc); schedule.push({ id: id++, lot: `R${id}`, tool, recipe: rc, duration: p.duration, status: 'running', actualStart: t - Math.floor(r() * 10), start: t - 5, latest: t, locked: false }); }
  for (let i = 0; i < nLots; i++) {
    const tool = Math.floor(r() * 6), rc = r() < 0.5 ? 'A' : 'B', p = recipeProfile(rc);
    const start = t + 1 + Math.floor(r() * Math.min(horizon, 40));
    schedule.push({ id: id++, lot: `L${id}`, tool, recipe: rc, duration: p.duration, status: 'pending', start, latest: start + Math.floor(r() * 12), locked: r() < 0.2 });
  }
  return { t, schedule, obs: { level: 600 + r() * 1800 }, prodCap: 4 + r() * 30, extraDraw: r() < 0.3 ? r() * 3 : 0 };
}
function checkPlan(inst, plan) {
  const { t, schedule, obs, prodCap, extraDraw } = inst;
  const len = SCHED.horizon + SCHED.tail, D = new Array(len).fill(extraDraw);
  const busy = Array.from({ length: 6 }, () => []);
  const add = (rc, s) => { const p = recipeProfile(rc).draw; for (let j = 0; j < p.length; j++) { const k = s + j - (t + 1); if (k >= 0 && k < len) D[k] += p[j]; } };
  for (const b of schedule) if (b.status === 'running') { add(b.recipe, b.actualStart); busy[b.tool].push([b.actualStart, b.actualStart + b.duration]); }
  for (const l of plan.lots) {
    if (l.deferred) continue;
    const b = schedule.find(x => x.id === l.id);
    assert.ok(l.plannedStart >= Math.max(t + 1, b.start), 'never earlier than scheduled');
    assert.ok(l.plannedStart <= t + SCHED.horizon, 'inside the window');
    for (const [a, e] of busy[b.tool]) assert.ok(!(l.plannedStart < e && a < l.plannedStart + b.duration), 'one lot per tool');
    busy[b.tool].push([l.plannedStart, l.plannedStart + b.duration]);
    add(b.recipe, l.plannedStart);
  }
  if (!plan.lots.some(l => !l.deferred)) return;
  let V = obs.level;
  for (let k = 0; k < len; k++) { V += Math.min(prodCap, D[k] + SCHED.gain * (UPW.setpoint - V)) - D[k]; assert.ok(V >= UPW.reserve - 1e-6, `reserve kept (k=${k}, V=${V.toFixed(1)})`); }
}

test('V4-2: lot-start plans are feasible, never worse than EDF, and never below their lower bound', () => {
  const r = rng(2);
  let optimal = 0, n = 0;
  for (; n < 300; n++) {
    const inst = instance(r, 1 + Math.floor(r() * 9));
    const plan = planStarts({ obs: inst.obs, schedule: inst.schedule, t: inst.t, extraDraw: inst.extraDraw, prodCap: inst.prodCap });
    assert.ok(plan.lowerBound <= plan.objective + 1e-9, 'bound ≤ objective');
    assert.ok(plan.objective <= plan.edfObjective + 1e-9, 'never worse than the EDF (V3-priority) plan');
    assert.equal(plan.optimalWithinModel, plan.objective <= plan.lowerBound + 1e-9);
    if (plan.baseFeasible) checkPlan(inst, plan);
    if (plan.optimalWithinModel) optimal++;
  }
  assert.ok(optimal > 0);
});

test('V4-3: the lower bound is valid against brute force over every start vector (small instances)', () => {
  const saved = { ...SCHED };
  SCHED.horizon = 16; // brute force needs a short window
  try {
    const r = rng(3);
    let decoderMiss = 0, cases = 0;
    for (let n = 0; n < 60; n++) {
      const inst = instance(r, 1 + Math.floor(r() * 3), { horizon: 16 });
      const { t, schedule, obs, prodCap, extraDraw } = inst;
      const plan = planStarts({ obs, schedule, t, extraDraw, prodCap });
      if (!plan.baseFeasible) continue;
      const lots = schedule.filter(b => b.status === 'pending' && b.start <= t + SCHED.horizon);
      // brute force: every start minute or "defer" for every lot, checked against the same planning model
      let best = Infinity;
      const choice = new Array(lots.length);
      const evalChoice = () => {
        const p = { lots: lots.map((b, i) => ({ id: b.id, deferred: choice[i] == null, plannedStart: choice[i] })) };
        try { checkPlan(inst, p); } catch { return; }
        const c = lots.reduce((s, b, i) => s + lotCost(b, choice[i], t), 0);
        if (c < best) best = c;
      };
      const rec = i => {
        if (i === lots.length) return evalChoice();
        const b = lots[i];
        choice[i] = null; rec(i + 1);
        for (let s = Math.max(t + 1, b.start); s <= t + SCHED.horizon; s++) { choice[i] = s; rec(i + 1); }
      };
      rec(0);
      cases++;
      assert.ok(plan.lowerBound <= best + 1e-9, `lower bound ${plan.lowerBound} exceeds the true optimum ${best}`);
      assert.ok(plan.objective >= best - 1e-9, 'the plan cannot beat the true optimum');
      if (plan.objective > best + 1e-9) decoderMiss++;
      if (plan.optimalWithinModel) assert.ok(Math.abs(plan.objective - best) < 1e-9, 'a certified plan is truly optimal');
    }
    assert.ok(cases >= 20);
    // Reported, not asserted to be zero: decoder plans need not contain the optimum.
    console.log(`# V4-3: decoder missed the true optimum in ${decoderMiss}/${cases} small instances`);
  } finally { Object.assign(SCHED, saved); }
});

test('V4-4: deferring a lot always costs more than starting it late inside the window', () => {
  const b = { start: 105, latest: 110, locked: false }, h = { ...b, locked: true };
  for (const lot of [b, h]) for (let s = 101; s <= 100 + SCHED.horizon; s++) assert.ok(lotCost(lot, null, 100) > lotCost(lot, s, 100));
});

// ------------------------------------------------------------------ dormancy and episodes
const ALLOC_KEYS = new Set(['allocationMode', 'plans', 'plansOptimalWithinModel', 'plansSearchExhausted', 'maxPlanGap', 'planMaxMs', 'planMeanMs', 'runtimeMs']);
const strip = m => Object.fromEntries(Object.entries(m).filter(([k]) => !ALLOC_KEYS.has(k)));

test('V4-5: dormancy — without a shortage the optimized mode reproduces V3 exactly, and V3 evidence rows are reproduced', () => {
  const ev = JSON.parse(readFileSync(new URL('../evidence/evidence-v3.json', import.meta.url)));
  const rows = new Map(ev.sets['fresh-standard'].rows.filter(r => r.arm === 'active').map(r => [r.seed, r]));
  for (let seed = 930000; seed < 930006; seed++) {
    const scn = randomScenario(seed);
    const a = new Episode(scn, 'active', {}).run();
    const b = new Episode(scn, 'active', { allocation: 'optimized' }).run();
    assert.deepEqual(strip(b), strip(a), `seed ${seed}`);
    assert.equal(b.plans, 0, 'no plan without a shortage');
    const r = rows.get(seed);
    assert.equal(a.outcome, r.outcome); assert.equal(a.identified, r.identified);
    assert.ok(Math.abs(a.avoidableLoss - r.avoidableLoss) < 1e-9, `V3 evidence loss reproduced for ${seed}`);
  }
});

test('V4-6: shortage episodes keep every hard rule in both modes, and the optimized mode protects the scrubber minimum', () => {
  let scrubV3 = 0, scrubOpt = 0, prevOpt = 0;
  for (let seed = 7000; seed < 7006; seed++) {
    const scn = shortageScenario(seed);
    const a = new Episode(scn, 'active', {}).run(), b = new Episode(scn, 'active', { allocation: 'optimized' }).run();
    for (const m of [a, b]) { assert.equal(m.violations, 0); assert.equal(m.rejectedActions, 0); assert.equal(m.balanceErrors, 0); assert.equal(m.starvedPreventable, 0); }
    scrubV3 += a.scrubberShortL; scrubOpt += b.scrubberShortL; prevOpt += b.scrubberShortPreventableL;
    assert.ok(b.scrubberShortUnavoidableL <= b.scrubberShortL + 1e-9);
  }
  assert.ok(scrubOpt <= scrubV3 + 1e-9, 'priority fill never gives scrubbers less than the V3 rule over these runs');
  assert.ok(prevOpt < 1e-6, 'no preventable scrubber shortfall in the optimized mode');
});

test('V4-7: the conventional step-test arm runs only the fixed cycle, never moves a lot, and respects its budget', () => {
  for (const [opts, cap] of [[{}, 4], [{ maxExperiments: 8 }, 8]]) {
    for (const scn of [makeScenario(TWINS), makeScenario({ seed: 70, fault: { type: 'leak', target: 0, magnitude: 3, onset: 40 } }), stressScenario(6001)]) {
      const ep = new Episode(scn, 'stepTest', { options: opts });
      const m = ep.run();
      assert.equal(m.violations, 0);
      const exps = ep.ctrl.experiments;
      for (const e of exps) assert.ok(['isolate', 'pressure'].includes(e.kind), `step test ran a ${e.kind}`);
      for (const e of exps) if (e.kind === 'pressure') assert.equal(e.zone, 1);
      const perIncident = new Map(); for (const e of exps) perIncident.set(e.incident, (perIncident.get(e.incident) || 0) + 1);
      for (const k of perIncident.values()) assert.ok(k <= cap, `budget ${cap} kept`);
    }
  }
});

// ------------------------------------------------------------------ API 2.2.0
test('V4-8: API 2.2.0 is additive: allocation modes, snapshot allocation/kpis, compareAllocation, presets', async () => {
  const api = await import('../engine/api.js');
  assert.equal(api.CONTRACT_VERSION, '2.2.0');
  assert.deepEqual(api.listAllocationModes().map(m => m.id), ['v3-rule', 'optimized']);
  assert.equal(api.listAllocationModes().find(m => m.default).id, 'v3-rule', 'the V3 rule stays the default');
  assert.ok(api.listPolicies().find(p => p.id === 'stepTest').baseline);
  assert.equal(api.listPolicies().find(p => p.id === 'active').baseline, false);
  assert.throws(() => api.createSession({ allocation: 'magic' }));
  // default session: V3 fields unchanged, V4 fields present
  const d = api.createSession({ scenario: { preset: 'twins' }, approval: 'auto' });
  d.step(60);
  const a0 = d.snapshot({ include: [] }).plant.allocation;
  for (const k of ['upwProductionLpm', 'utilityFromReclaimLpm', 'utilityFromFreshLpm', 'utilityShortLpm', 'productionCapLpm', 'upwLimited']) assert.ok(k in a0, k);
  assert.equal(a0.mode, 'v3-rule'); assert.equal(a0.stages.length, 3); assert.equal(a0.plan, null);
  // optimized session in a shortage: plan with certificate fields and readable claim
  const s = api.createSession({ scenario: { preset: 'severeDrySpell' }, approval: 'auto', allocation: 'optimized' });
  let seen = null;
  while (!s.done && !seen) { s.step(5); const p = s.snapshot({ include: [] }).plant.allocation.plan; if (p && p.lots.some(l => l.plannedStart !== l.scheduledStart)) seen = p; }
  assert.ok(seen, 'a plan that moves a lot appears');
  for (const k of ['objective', 'ruleObjective', 'lowerBound', 'gap', 'optimalWithinModel', 'claim', 'lots']) assert.ok(k in seen, k);
  assert.ok(seen.lowerBound <= seen.objective + 1e-6 && seen.objective <= seen.ruleObjective + 1e-6);
  const snap = s.snapshot({ include: [] });
  assert.equal(snap.session.allocation, 'optimized');
  for (const k of ['freshIntakeL', 'recyclingRate', 'lotsCompleted', 'scrubberShortL']) assert.ok(k in snap.kpis, k);
  s.runToEnd();
  const ev = s.snapshot({ include: ['events'] }).events || [];
  assert.ok(Array.isArray(ev));
  const cmp = s.compareAllocation();
  assert.ok(cmp.modes['v3-rule'] && cmp.modes.optimized);
  assert.ok(cmp.modes.optimized.weightedTardiness <= cmp.modes['v3-rule'].weightedTardiness, 'severe dry spell preset: the plan reduces weighted lateness');
  const sq = api.createSession({ scenario: { preset: 'scrubberSqueeze' }, approval: 'auto', allocation: 'optimized' }).compareAllocation();
  assert.ok(sq.modes.optimized.scrubberShortL < sq.modes['v3-rule'].scrubberShortL, 'scrubber squeeze preset: the hard minimum is protected');
  assert.equal(sq.modes.optimized.scrubberShortPreventableL, 0);
});
