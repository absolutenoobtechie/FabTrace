// Physical accounting, inventories, water grades, supply shortage, meter bias.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeScenario, UPW, RECLAIM } from '../engine/plant.js';
import { Plant } from '../engine/sim.js';
import { checkAllocation } from '../engine/constraints.js';
import { computeAllocation } from '../engine/allocate.js';
import { run } from './helpers.mjs';

test('1. normal operation keeps a closed water balance', () => {
  const { ep } = run({ seed: 21, fault: { type: 'none' } });
  const L = ep.plant.ledger;
  assert.equal(ep.plant.balanceErrors.length, 0, ep.plant.balanceErrors.join('\n'));
  const dStock = (ep.plant.V - ep.scn.upwInitial) + (ep.plant.R - RECLAIM.initial);
  const rhs = L.utilityUse + L.discharge + L.leak + dStock;
  assert.ok(Math.abs(L.freshIn - rhs) < 1e-6, `fresh ${L.freshIn} vs out+stock ${rhs}`);
  assert.equal(L.leak, 0); assert.equal(L.toolExcess, 0);
  assert.ok(Math.abs(L.freshUPW - L.product - L.reject) < 1e-6, 'UPW plant feed = product + reject');
});

test('2. a hidden tool fault creates abnormal consumption', () => {
  const { ep } = run({ seed: 69, fault: { type: 'tool', target: 1, magnitude: 4, onset: 36 } }, 'passive');
  assert.ok(ep.plant.ledger.toolExcess > 100);
  const after = ep.ctrl.rows.filter(r => r.kind === 'm' && r.t > 50 && r.act[1]);
  const mean = after.reduce((s, r) => s + r.r, 0) / after.length;
  assert.ok(mean > 2.5, `meter residual while T2 runs should be ~+4 L/min, got ${mean}`);
});

test('10. inventories stay physically valid, including under a severe shortage', () => {
  for (const opts of [{ seed: 11, supply: { start: 20, end: 300, cap: 18 }, upwInitial: 2600 }, { seed: 3, fault: { type: 'leak', target: 1, magnitude: 8, onset: 30 } }, { seed: 5, supply: { start: 0, end: 360, cap: 0 }, upwInitial: 1500 }]) {
    const { ep } = run(opts);
    for (const r of ep.plant.trace) {
      assert.ok(r.V >= -1e-9 && r.V <= UPW.capacity + 1e-6, `UPW ${r.V} at ${r.t}`);
      assert.ok(r.R >= -1e-9 && r.R <= RECLAIM.capacity + 1e-6, `reclaim ${r.R} at ${r.t}`);
    }
    assert.equal(ep.plant.balanceErrors.length, 0);
  }
});

test('11. reclaimed water is never routed to UPW users', () => {
  assert.equal(checkAllocation({ product: 10, utilFromReclaim: 0, utilFromFresh: 0, reclaimToUPW: 5 }).ok, false);
  const plant = new Plant(makeScenario({ seed: 1 }));
  const v0 = plant.V;
  plant.step({ product: 0, utilFromReclaim: 0, utilFromFresh: 0, reclaimToUPW: 50 });
  assert.equal(plant.rejected.length, 1, 'plant refuses the allocation');
  assert.ok(plant.V <= v0 + 1e-9, 'no reclaim water entered the UPW tank');
  const a = computeAllocation({ supplyCap: 10, level: 100, reclaimLevel: 2000 }, 80);
  assert.equal(a.reclaimToUPW, 0);
  assert.ok(a.product <= 10 * UPW.recovery + 1e-9, 'UPW limited by fresh supply even with reclaim available');
});

test('12. insufficient supply is reported, never hidden, and no lot runs short', () => {
  const { ep, m } = run({ seed: 11, supply: { start: 20, end: 300, cap: 18 }, upwInitial: 2600 });
  const kinds = new Set(ep.ctrl.log.map(l => l.kind));
  assert.ok(kinds.has('supply') && kinds.has('allocation') && kinds.has('infeasible'));
  assert.equal(m.scrapped, 0); assert.equal(ep.plant.ledger.starved, 0);
  assert.ok(m.utilityShort > 0, 'utility shortfall is recorded');
  assert.ok(m.reclaimUsed > 0, 'reclaim water offsets fresh utility water');
});

test('a lot cannot complete without its full water requirement (starvation scraps it)', () => {
  const plant = new Plant(makeScenario({ seed: 2, upwInitial: 0, supply: { start: 0, end: 361, cap: 0 } }));
  for (let t = 0; t < 60; t++) plant.step({ product: 0, utilFromReclaim: 0, utilFromFresh: 0 });
  const started = plant.batches.filter(b => b.actualStart != null);
  assert.ok(started.length > 0);
  for (const b of started) assert.notEqual(b.status, 'done', `${b.lot} completed with ${b.delivered} of ${b.required} L`);
});

test('14. meter bias is not counted as physical loss and triggers no equipment action', () => {
  const { ep, m } = run({ seed: 9, fault: { type: 'bias', magnitude: 0.06, onset: 40 } });
  assert.equal(ep.plant.ledger.leak, 0); assert.equal(ep.plant.ledger.toolExcess, 0);
  assert.equal(m.avoidableLoss, 0);
  assert.equal(m.identified, 'MB');
  assert.equal(ep.ctrl.recovery.kind, 'flag');
  assert.equal(ep.plant.outages.length, 0, 'no maintenance or isolation for an instrument fault');
});
