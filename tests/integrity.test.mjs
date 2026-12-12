// Hidden-fault integrity, determinism, fair comparisons, reset safety, input handling.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeScenario, randomScenario } from '../engine/plant.js';
import { Plant } from '../engine/sim.js';
import { Controller } from '../engine/controller.js';
import { Episode } from '../engine/episode.js';
import { runBenchmark } from '../engine/bench.js';
import { uniform, normal } from '../engine/rng.js';
import { TWINS, run, episode } from './helpers.mjs';

const CONTROLLER_FILES = ['controller.js', 'infer.js', 'design.js', 'model.js', 'recover.js', 'allocate.js', 'explain.js'];

test('5a. controller code cannot reach the simulator or hidden truth', () => {
  for (const f of CONTROLLER_FILES) {
    const src = readFileSync(new URL(`../engine/${f}`, import.meta.url), 'utf8');
    assert.ok(!/from '\.\/(sim|episode|metrics|bench)\.js'/.test(src), `${f} imports the simulator side`);
    assert.ok(!/\.fault\b|hiddenParams|\.hidden\b|\.trace\b|\.ledger\b|truthHypothesis/.test(src), `${f} references hidden state`);
  }
});

test('5b. observations contain only legitimate sensor and MES fields', () => {
  const plant = new Plant(makeScenario(TWINS));
  let obs;
  for (let t = 0; t < 60; t++) obs = plant.step({ product: 40, utilFromReclaim: 30, utilFromFresh: 0 });
  assert.deepEqual(Object.keys(obs).sort(), ['level', 'makeup', 'meter', 'pressure', 'reclaimLevel', 'supplyCap', 't', 'tools', 'utility', 'zones'].sort());
  for (const ts of obs.tools) assert.ok(Object.keys(ts).every(k => ['state', 'batch', 'minute', 'flushRate'].includes(k)));
  const pub = plant.publicSchedule()[0];
  for (const k of ['delivered', 'starved', 'excess']) assert.ok(!(k in pub), `schedule leaks ${k}`);
});

test('6. identical observations give identical decisions whatever the hidden fault is called', () => {
  // Two scenarios whose faults have zero magnitude are physically identical; only the label differs.
  const a = new Episode(makeScenario({ seed: 69, fault: { type: 'tool', target: 2, magnitude: 0, onset: 40 } }), 'active');
  const b = new Episode(makeScenario({ seed: 69, fault: { type: 'leak', target: 0, magnitude: 0, onset: 40 } }), 'active');
  a.run(); b.run();
  assert.deepEqual(a.ctrl.decisions, b.ctrl.decisions);
  assert.equal(a.ctrl.events.identified, null, 'a fault with no physical effect is not "found"');
  // Replaying a recorded observation stream into a fresh controller reproduces every decision.
  const src = run(TWINS).ep;
  const replay = new Controller({ policy: 'active', horizon: 360, policySeed: TWINS.seed, sensors: { meter: 0.35, level: 6, makeup: 0.2 }, flush: makeScenario(TWINS).flush });
  const plant = new Plant(makeScenario(TWINS));
  let next = { actions: [], alloc: { product: 40, utilFromReclaim: 30, utilFromFresh: 0 } };
  const decisions = [];
  for (let t = 0; t < 360; t++) {
    plant.apply(next.actions);
    const obs = JSON.parse(JSON.stringify(plant.step(next.alloc)));
    next = replay.decide(obs, plant.publicSchedule(), plant.publicOutages());
  }
  assert.deepEqual(replay.decisions, src.ctrl.decisions);
});

test('18. the same configuration replays identically', () => {
  const r1 = run(TWINS).m, r2 = run(TWINS).m;
  delete r1.runtimeMs; delete r2.runtimeMs;
  assert.deepEqual(r1, r2);
});

test('19. policies are compared on equivalent scenarios with identical exogenous noise', () => {
  const B = runBenchmark({ n: 3, seedBase: 123000, policies: ['active', 'passive'] });
  for (let i = 0; i < 3; i++) {
    const a = B.rows[2 * i], p = B.rows[2 * i + 1];
    for (const k of ['seed', 'faultType', 'truth', 'magnitude', 'noise', 'batchesTotal']) assert.equal(a[k], p[k], k);
  }
  // Noise is indexed by (seed, stream, minute, channel), not by call order.
  const u1 = uniform(5, 101, 77, 0); for (let k = 0; k < 1000; k++) uniform(k); assert.equal(uniform(5, 101, 77, 0), u1);
  const scn = randomScenario(123001);
  const ea = new Episode(scn, 'active'), ep = new Episode(scn, 'passive');
  for (let t = 0; t < scn.horizon; t++) {
    ea.step(); ep.step();
    const da = ea.plant.last.obs.meter - ea.plant.last.flows.outflow, dp = ep.plant.last.obs.meter - ep.plant.last.flows.outflow;
    if (scn.fault.type !== 'bias') assert.ok(Math.abs(da - dp) < 1e-9, `meter noise differs at t=${t}`);
  }
});

test('21. resetting does not corrupt later runs', () => {
  const fresh = run(TWINS).m; delete fresh.runtimeMs;
  const partial = episode(TWINS); for (let t = 0; t < 120; t++) partial.step(); // abandoned mid-run
  for (let k = 0; k < 3; k++) { const e = episode({ seed: 3, fault: { type: 'leak', target: 1, magnitude: 3, onset: 30 } }); for (let t = 0; t < 50; t++) e.step(); }
  const again = run(TWINS).m; delete again.runtimeMs;
  assert.deepEqual(again, fresh);
});

test('22. invalid input is rejected with a clear message, never a crash', () => {
  assert.throws(() => makeScenario({ seed: 1, slack: -4 }), /slack/);
  assert.throws(() => makeScenario({ seed: 1, fault: { type: 'tool', target: 9, magnitude: 3 } }), /tool/);
  assert.throws(() => makeScenario({ seed: 1, fault: { type: 'teleport' } }), /unknown fault type/);
  assert.throws(() => makeScenario({ seed: 1, noise: { meter: NaN } }), /meter noise/);
  assert.throws(() => makeScenario({ seed: 1, supply: { start: 50, end: 10, cap: 20 } }), /restriction end/);
  const plant = new Plant(makeScenario({ seed: 1 }));
  plant.apply([{ type: 'warp' }, { type: 'shift', id: 99999, start: 10 }, { type: 'hold', id: -1, hold: true }]);
  assert.equal(plant.rejected.length, 3);
  assert.doesNotThrow(() => plant.step({ product: NaN, utilFromReclaim: -5, utilFromFresh: 'x' }));
  assert.equal(plant.balanceErrors.length, 0);
  assert.ok(Number.isFinite(normal(1, 2, 3)));
});
