// Active experiment design: choose the permitted operational change that is
// expected to separate the remaining explanations the most, per unit of cost.
//
// For a candidate plan we predict, for every plausible hypothesis, the mean
// residual it would produce over the next H minutes (meter minutes and tank
// windows). The information the future data would carry about "which hypothesis"
// is bounded below by the pairwise Bhattacharyya bound for Gaussian mixtures
// (Kolchinsky & Tracey, 2017):
//     I ≥ − Σ_i w_i log Σ_j w_j exp(−D_ij),   D_ij = ⅛ (μ_i − μ_j)ᵀ Σ⁻¹ (μ_i − μ_j)
// Σ includes sensor noise and the remaining per-tool mismatch uncertainty.
// The experiment's value is the increase of this bound over doing nothing.

import { NT, NZ, HYPOTHESES, TOOLS, ZONES, P_MIN_FRAC } from './plant.js';
import { signature } from './infer.js';
import { predictRows } from './model.js';
import { checkShift, checkPressure, checkIsolationTest } from './constraints.js';
import { cholesky, cholSolve, dot } from './linalg.js';
import { uniform, S } from './rng.js';

export const DESIGN = {
  horizon: 60,          // minutes of future evidence considered
  // V2: information is scored at several look-ahead horizons and averaged, so a
  // plan that delivers its evidence sooner is preferred (earlier diagnosis means
  // earlier repair and less water lost). [60] reproduces V1 scoring.
  horizons: [15, 30, 60],
  maxLead: 75,          // only batches starting within this many minutes are candidates
  pressureWindow: 15,   // minutes of a diagnostic pressure step
  isolationWindow: 8,   // minutes of an isolation step test
  isolationCost: 0.03,  // nats: valve operations on an idle zone (plus its flush water, below)
  pressureValue: P_MIN_FRAC,
  costPerMinuteDelay: 0.01, // nats per minute of batch delay
  costPerLitre: 0.0005,     // nats per litre of water an experiment itself consumes (flush)
  fixedCost: 0.03,      // nats per experiment (operational disturbance)
  minNetGain: 0.04,     // do nothing unless the expected net gain exceeds this
};

/** Candidate identity used to remember operator rejections within an incident. */
export function candidateKey(c) {
  if (c.kind === 'shift') return `shift:${c.batch}`;
  return `${c.kind}:${c.zone}`;
}

/** Information bound averaged over look-ahead horizons (rows must be time-ordered by row.t). */
function multiInfo(rows, hyps, weights, thetas, Kpost, t, horizons) {
  if (horizons.length === 1) return mixtureInfo(rows, hyps, weights, thetas, Kpost);
  let info = 0, last = null;
  for (const h of horizons) {
    const r = mixtureInfo(rows.filter(x => x.t <= t + h), hyps, weights, thetas, Kpost);
    info += r.info / horizons.length; last = r;
  }
  return { info, D: last.D };
}

function mixtureInfo(rows, hyps, weights, thetas, Kpost) {
  // K_f = K_post + Ãᵀ Ã over the future rows (mismatch posterior after seeing them)
  const K = Kpost.map(r => Float64Array.from(r));
  for (const row of rows) {
    const w = 1 / row.sigma;
    for (let i = 0; i < NT; i++) { const ai = row.A[i] * w; if (!ai) continue; for (let j = 0; j < NT; j++) K[i][j] += ai * row.A[j] * w; }
  }
  const L = cholesky(K);
  const n = hyps.length;
  const D = Array.from({ length: n }, () => new Float64Array(n));
  for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
    let dd = 0; const Ad = new Float64Array(NT);
    for (const row of rows) {
      const w = 1 / row.sigma;
      const d = (thetas[p] * signature(hyps[p], row) - thetas[q] * signature(hyps[q], row)) * w;
      if (!d) continue;
      dd += d * d;
      for (let i = 0; i < NT; i++) Ad[i] += row.A[i] * w * d;
    }
    const m2 = Math.max(0, dd - dot(Ad, cholSolve(L, Ad)));
    D[p][q] = D[q][p] = m2 / 8;
  }
  let I = 0;
  for (let p = 0; p < n; p++) {
    let s = 0;
    for (let q = 0; q < n; q++) s += weights[q] * Math.exp(-D[p][q]);
    I -= weights[p] * Math.log(s);
  }
  return { info: I, D };
}

/**
 * Enumerate, validate and score candidate experiments.
 * ctx: { t, schedule, outages, post, pressureAt, isolatedAt, sigmaMeter, tank, allowPressure, horizon }
 */
export function designExperiments(ctx) {
  const { t, schedule, outages, post } = ctx;
  const H = DESIGN.horizon, t0 = t + 1, t1 = Math.min(t + H, ctx.horizon - 1);
  // plausible hypotheses (top 8 with non-trivial weight)
  const hyps = post.order.filter(h => post.prob[h] > 0.005).slice(0, 8);
  if (hyps.length < 2) return { baseline: 0, candidates: [], rejected: [], chosen: null, reason: 'only one explanation remains plausible' };
  const wsum = hyps.reduce((s, h) => s + post.prob[h], 0);
  const weights = hyps.map(h => post.prob[h] / wsum);
  const thetas = hyps.map(h => (h === 0 ? 0 : (Number.isFinite(post.mean[h]) ? post.mean[h] : 1)));

  const horizons = (ctx.horizons || DESIGN.horizons).filter(h => h <= H);
  const exclude = ctx.exclude || new Set();
  const flush = ctx.flush || { zoneMinutes: 0, zoneRate: 0 };
  const evalPlan = (override, pressureAt, isolatedAt, flushAt) => {
    const rows = predictRows(schedule, t0, t1, override, pressureAt || ctx.pressureAt, isolatedAt || ctx.isolatedAt, ctx.sigmaMeter, ctx.tank, flushAt || ctx.flushAt);
    return multiInfo(rows, hyps, weights, thetas, post.Kdesign || post.K, t, horizons.length ? horizons : [H]);
  };
  const base = evalPlan(null);
  const candidates = [], rejected = [];
  // Which pair of explanations does a plan pull apart the most (weighted by plausibility)?
  const pairOf = r => {
    let best = { p: 0, q: 1, score: -Infinity };
    for (let p = 0; p < hyps.length; p++) for (let q = p + 1; q < hyps.length; q++) {
      const sc = weights[p] * weights[q] * (Math.exp(-base.D[p][q]) - Math.exp(-r.D[p][q]));
      if (sc > best.score) best = { p, q, score: sc };
    }
    return { a: hyps[best.p], b: hyps[best.q], ia: best.p, ib: best.q,
      before: Math.sqrt(8 * base.D[best.p][best.q]), after: Math.sqrt(8 * r.D[best.p][best.q]) };
  };

  // 1) Schedule-induced experiments: move one eligible future lot.
  for (const b of schedule) {
    if (ctx.allowShift === false) break; // V4 step-test baseline: no schedule experiments
    if (b.status !== 'pending') continue;
    if (b.start < t0 || b.start > t + DESIGN.maxLead) continue;
    const deltas = [];
    for (let d = -6; d <= 16; d += 2) if (d) deltas.push(d);
    let firstReason = null, any = false;
    for (const d of deltas) {
      const ns = b.start + d;
      const chk = checkShift(schedule, outages, b.id, ns, t);
      if (!chk.ok) { firstReason ??= chk.reasons[0]; continue; }
      if (exclude.has(`shift:${b.id}`)) { firstReason ??= 'declined by the operator earlier in this incident'; continue; }
      any = true;
      const ov = new Map([[b.id, ns]]);
      const r = evalPlan(ov);
      const gain = r.info - base.info;
      const cost = DESIGN.fixedCost + DESIGN.costPerMinuteDelay * Math.abs(d);
      candidates.push({ kind: 'shift', batch: b.id, lot: b.lot, tool: b.tool, from: b.start, to: ns, delta: d,
        info: r.info, gain, cost, net: gain - cost, sep: Math.sqrt(8 * r.D[0][1]), pair: pairOf(r),
        costBreakdown: { fixed: DESIGN.fixedCost, delay: DESIGN.costPerMinuteDelay * Math.abs(d), water: 0 },
        delayMinutes: Math.max(0, d), waterCost: 0,
        windowEnd: Math.max(ns, b.start) + b.duration, deadline: b.deadline });
    }
    if (!any) rejected.push({ kind: 'shift', lot: b.lot, tool: b.tool, reason: firstReason || 'no permitted shift' });
  }

  // 2) Pressure experiments: a small step in an idle zone.
  for (let z = 0; z < NZ; z++) {
    if (!ctx.allowPressure) { rejected.push({ kind: 'pressure', zone: z, reason: 'pressure experiments disabled for this policy' }); continue; }
    if (exclude.has(`pressure:${z}`)) { rejected.push({ kind: 'pressure', zone: z, reason: 'declined by the operator earlier in this incident' }); continue; }
    let found = null, firstReason = null;
    for (let s = t0 + 1; s <= t + 40 && !found; s += 2) {
      const e = s + DESIGN.pressureWindow;
      const chk = checkPressure(schedule, outages, z, DESIGN.pressureValue, s, e, t, 'experiment', ctx.horizon);
      if (chk.ok) found = { s, e }; else firstReason ??= chk.reasons[0];
    }
    if (!found) { rejected.push({ kind: 'pressure', zone: z, reason: firstReason || 'no idle window in the next 40 min' }); continue; }
    const pAt = (zz, tau) => (zz === z && tau >= found.s && tau < found.e ? DESIGN.pressureValue : ctx.pressureAt(zz, tau));
    const r = evalPlan(null, pAt);
    const gain = r.info - base.info;
    const cost = DESIGN.fixedCost;
    candidates.push({ kind: 'pressure', zone: z, from: found.s, to: found.e, value: DESIGN.pressureValue,
      info: r.info, gain, cost, net: gain - cost, sep: Math.sqrt(8 * r.D[0][1]), pair: pairOf(r), windowEnd: found.e + 1,
      costBreakdown: { fixed: DESIGN.fixedCost, delay: 0, water: 0 }, delayMinutes: 0, waterCost: 0 });
  }

  // 3) Isolation step tests: valve off an idle zone for a few minutes.
  for (let z = 0; z < NZ; z++) {
    if (!ctx.allowPressure) continue;
    if (exclude.has(`isolate:${z}`)) { rejected.push({ kind: 'isolate', zone: z, reason: 'declined by the operator earlier in this incident' }); continue; }
    let found = null, firstReason = null;
    for (let s = t0 + 1; s <= t + 40 && !found; s += 2) {
      const e = s + DESIGN.isolationWindow;
      const chk = checkIsolationTest(schedule, outages, z, s, e + flush.zoneMinutes, t);
      if (chk.ok) found = { s, e }; else firstReason ??= chk.reasons[0];
    }
    if (!found) { rejected.push({ kind: 'isolate', zone: z, reason: firstReason || 'no idle window in the next 40 min' }); continue; }
    const iAt = (zz, tau) => (zz === z && tau >= found.s && tau < found.e) || ctx.isolatedAt(zz, tau);
    const fAt = tau => (ctx.flushAt ? ctx.flushAt(tau) : 0) + (tau >= found.e && tau < found.e + flush.zoneMinutes ? flush.zoneRate : 0);
    const r = evalPlan(null, null, iAt, fAt);
    const water = flush.zoneMinutes * flush.zoneRate;
    const gain = r.info - base.info, cost = DESIGN.isolationCost + DESIGN.costPerLitre * water;
    candidates.push({ kind: 'isolate', zone: z, from: found.s, to: found.e, info: r.info, gain, cost, net: gain - cost,
      sep: Math.sqrt(8 * r.D[0][1]), pair: pairOf(r), windowEnd: found.e + flush.zoneMinutes + 1,
      flushMinutes: flush.zoneMinutes, costBreakdown: { fixed: DESIGN.isolationCost, delay: 0, water: DESIGN.costPerLitre * water }, delayMinutes: 0, waterCost: water });
  }

  candidates.sort((a, b) => b.net - a.net || candidateKey(a).localeCompare(candidateKey(b)));
  return { horizons, baseline: base.info, baseSep: Math.sqrt(8 * base.D[0][1]), candidates, rejected, hyps, weights, thetas };
}

/** Pick according to the policy. */
/** V4 conventional step-test cycle (district-metering style): isolate Z1, isolate Z3, trim Z2. */
export const STEP_CYCLE = ['isolate:0', 'isolate:2', 'pressure:1'];

export function chooseExperiment(design, policy, seed, t, rotIdx = 0) {
  const feasible = design.candidates;
  if (!feasible.length) return { chosen: null, why: 'no permitted experiment exists right now' };
  if (policy === 'rule') {
    // Next test of the fixed cycle that is feasible now; no ranking, no net-gain threshold.
    for (let k = 0; k < STEP_CYCLE.length; k++) {
      const i = (rotIdx + k) % STEP_CYCLE.length;
      const c = feasible.find(x => candidateKey(x) === STEP_CYCLE[i]);
      if (c) return { chosen: c, why: 'next feasible test of the fixed step-test cycle', rotIdx: i };
    }
    return { chosen: null, why: 'no test of the fixed step-test cycle is feasible right now' };
  }
  if (policy === 'random') {
    const i = Math.floor(uniform(seed, S.RANDOM_POLICY, t) * feasible.length);
    return { chosen: feasible[i], why: 'random feasible choice' };
  }
  const best = feasible[0];
  if (best.net < DESIGN.minNetGain) {
    return { chosen: null, why: `best option (${describe(best)}) gains only ${best.gain.toFixed(3)} nats for a cost of ${best.cost.toFixed(2)} — not worth doing` };
  }
  return { chosen: best, why: 'highest expected information gain net of cost' };
}

export function describe(c) {
  if (c.kind === 'shift') return `move lot ${c.lot} on ${TOOLS[c.tool].name} ${c.delta > 0 ? '+' : ''}${c.delta} min`;
  if (c.kind === 'pressure') return `${ZONES[c.zone].name} to ${Math.round(c.value * 100)}% pressure for ${c.to - c.from} min`;
  if (c.kind === 'isolate') return `isolate idle ${ZONES[c.zone].name} for ${c.to - c.from} min`;
  return c.kind;
}

export { HYPOTHESES };
