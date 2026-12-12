// Metrics shown in the product match the computation underneath.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runBenchmark, summarize, wilson } from '../engine/bench.js';
import { run, TWINS } from './helpers.mjs';

test('20. reported metrics equal the underlying ledger and per-run results', () => {
  const { ep, m } = run(TWINS);
  const L = ep.plant.ledger;
  assert.equal(m.avoidableLoss, L.leak + L.toolExcess);
  assert.equal(m.batchesDone, ep.plant.batches.filter(b => b.status === 'done').length);
  assert.equal(m.experiments, ep.ctrl.experiments.length);
  const B = runBenchmark({ n: 4, seedBase: 424000, policies: ['active', 'passive'] });
  const S = summarize(B.rows, ['active', 'passive']);
  const act = B.rows.filter(r => r.policy === 'active');
  const mean = act.reduce((s, r) => s + r.avoidableLoss, 0) / act.length;
  assert.ok(Math.abs(S.per.active.meanAvoidableLoss - mean) < 1e-9);
  const diffs = act.map((r, i) => r.avoidableLoss - B.rows.filter(x => x.policy === 'passive')[i].avoidableLoss);
  assert.ok(Math.abs(S.paired.passive.lossDiffMean - diffs.reduce((s, d) => s + d, 0) / diffs.length) < 1e-9);
  const [lo, hi] = wilson(9, 10); assert.ok(lo > 0.55 && lo < 0.6 && hi > 0.98);
});
