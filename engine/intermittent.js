// V3: on/off (intermittent) explanations, evaluated when the constant-excess
// hypotheses fail the fit test.
//
// Model. For a candidate source h (tool T1–T6 or zone leak Z1–Z3) the abnormal
// draw is θ · g_h(t) · s(t), where g_h is the usual signature (tool running, or
// zone pressure factor) and s(t) ∈ {off, on} is a hidden two-state Markov chain
// with mean on-duration L_on and mean off-duration L_off. This is a generic
// switching model: it does not assume a periodic pattern (the simulator's
// intermittent faults are periodic; the controller is not told that).
//
// Evidence. Meter minutes inside the investigation window, residual after the
// learnt calibration, e_t = r_t − A_t·μ, with variance
//   s_t² = σ² + A_t Σ_μ A_tᵀ + σ_lot² Σ_i A_ti²
// (calibration uncertainty and lot-to-lot variability are included as extra
// per-minute variance; their within-lot correlation is not, which is why a call
// also needs repeated on-episodes, see below). The marginal likelihood of each
// model is computed exactly over the hidden states (forward algorithm) and
// averaged over a grid of θ, L_on and L_off (uniform prior over the grid).
// Constant faults are the same chain with no on→off transitions, so constant,
// intermittent and normal operation are compared on one footing.
//
// Output: posterior over {H0} ∪ {constant h} ∪ {intermittent h}, MAP parameters,
// smoothed on-probability, number of distinct on-episodes and an absolute fit check.

import { HYPOTHESES } from './plant.js';
import { signature, PRIOR } from './infer.js';
import { logSumExp } from './linalg.js';

export const INTERMITTENT = {
  thetas: [0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 6, 8],
  durations: [3, 6, 12, 25],      // candidate mean on / off durations (min)
  onsetRates: [1 / 10, 1 / 30, 1 / 90], // constant faults: switch-on hazard per minute
  pStartOn: 0.1,                  // probability the source is already on at the window start
  minEpisodes: 2,                 // an intermittent call needs ≥ 2 separate on-episodes …
  minActiveRows: 3,               // … each with ≥ 3 minutes of evidence (signature active)
  minLots: 2,                     // a tool call needs on-evidence in ≥ 2 different lots
  identifyAt: 0.99,               // stricter than the exact posterior's 0.95: this model treats
                                  // lot-to-lot variability as uncorrelated noise (approximation)
  peakDraw: 16,                   // L/min, highest recipe draw (public recipe data)
  lotMargin: 2,                   // on-size must exceed lotMargin × σ_lot × peakDraw
};

/**
 * Is the leading on/off explanation strong enough to name a source? Evidence rules:
 * probability, repeated on-episodes, on-evidence in ≥ 2 lots (tools), and an on-size
 * clearly larger than lot-to-lot variability can produce at peak draw.
 */
export function switchingIdentifiable(ia, lotSd) {
  const I = INTERMITTENT, b = ia.best;
  if (!b || b.family !== 'intermittent') return { ok: false, why: 'no on/off explanation leads' };
  const p = ia.byH[b.h];
  const floor = Math.max(0.5, I.lotMargin * lotSd * I.peakDraw);
  const why = [];
  if (p < I.identifyAt) why.push(`probability ${p.toFixed(3)} < ${I.identifyAt}`);
  if (ia.episodes < I.minEpisodes) why.push(`${ia.episodes} on-episode(s) seen, ${I.minEpisodes} needed`);
  if (ia.onLots != null && ia.onLots < I.minLots) why.push(`on-evidence in ${ia.onLots} lot(s), ${I.minLots} needed`);
  if (b.thetaMean - 2 * b.thetaSd < floor) why.push(`on-size ${b.thetaMean.toFixed(2)} ± ${b.thetaSd.toFixed(2)} L/min not clearly above ${floor.toFixed(2)} L/min that lot variability can produce`);
  return { ok: why.length === 0, why, p, floor };
}

const LOG2PI = Math.log(2 * Math.PI);
const lse2 = (a, b) => { if (a === -Infinity) return b; if (b === -Infinity) return a; const m = a > b ? a : b; return m + Math.log1p(Math.exp(-Math.abs(a - b))); };
const lnorm = (x, v) => -0.5 * (LOG2PI + Math.log(v) + (x * x) / v);

/** Forward algorithm (log domain). Returns log-likelihood; optionally the filtered/smoothed state posterior. */
function forward(e, v, g, theta, p01, p10, pOn0, smooth = false) {
  const n = e.length;
  let a0 = Math.log(1 - pOn0), a1 = Math.log(pOn0);
  const l00 = Math.log(1 - p01), l01 = p01 > 0 ? Math.log(p01) : -Infinity;
  const l11 = Math.log(1 - p10), l10 = p10 > 0 ? Math.log(p10) : -Infinity;
  const fw = smooth ? [] : null;
  let ll = 0;
  for (let k = 0; k < n; k++) {
    if (k > 0) {
      const b0 = lse2(a0 + l00, a1 + l10), b1 = lse2(a0 + l01, a1 + l11);
      a0 = b0; a1 = b1;
    }
    a0 += lnorm(e[k], v[k]);
    a1 += lnorm(e[k] - theta * g[k], v[k]);
    const z = lse2(a0, a1);
    ll += z; a0 -= z; a1 -= z;
    if (smooth) fw.push([a0, a1]);
  }
  if (!smooth) return { ll };
  // backward pass for smoothed P(on)
  const pon = new Float64Array(n);
  let b0 = 0, b1 = 0;
  for (let k = n - 1; k >= 0; k--) {
    const s0 = fw[k][0] + b0, s1 = fw[k][1] + b1, z = lse2(s0, s1);
    pon[k] = Math.exp(s1 - z);
    if (k > 0) {
      const e0 = lnorm(e[k], v[k]) + b0, e1 = lnorm(e[k] - theta * g[k], v[k]) + b1;
      const nb0 = lse2(l00 + e0, l01 + e1), nb1 = lse2(l10 + e0, l11 + e1);
      const zz = lse2(nb0, nb1); b0 = nb0 - zz; b1 = nb1 - zz;
    }
  }
  return { ll, pon };
}

/**
 * @param rows   valid meter rows of the window (time-ordered), each with A, r, sigma, act, lf, y0
 * @param ctx    { mu, aPa(A), lotSd }
 */
export function intermittentAnalysis(rows, ctx) {
  rows = rows.filter(r => !r.missing && !r.outlier);
  const I = INTERMITTENT;
  const e = [], v = [], ts = [];
  for (const r of rows) {
    let a2 = 0, pred = 0;
    for (let i = 0; i < r.A.length && i < ctx.mu.length; i++) { pred += r.A[i] * ctx.mu[i]; a2 += r.A[i] * r.A[i]; }
    e.push(r.r - pred);
    v.push(r.sigma * r.sigma + ctx.aPa(r.A) + ctx.lotSd * ctx.lotSd * a2);
    ts.push(r.t);
  }
  const n = e.length;
  const cand = HYPOTHESES.map((h, k) => k).filter(k => ['tool', 'leak'].includes(HYPOTHESES[k].kind));
  const models = [];
  let h0 = 0; for (let k = 0; k < n; k++) h0 += lnorm(e[k], v[k]);
  models.push({ h: 0, family: 'none', logEv: h0 + Math.log(PRIOR[0]) });
  for (const h of cand) {
    const g = rows.map(r => signature(h, r));
    if (g.every(x => !x)) continue;
    const half = Math.log(PRIOR[h] / 2);
    // constant (no switch-off), unknown onset (geometric switch-on hazard)
    const cl = []; let cBest = null;
    for (const th of I.thetas) for (const p01 of I.onsetRates) {
      const { ll } = forward(e, v, g, th, p01, 0, I.pStartOn);
      cl.push(ll); if (!cBest || ll > cBest.ll) cBest = { ll, th, p01, p10: 0 };
    }
    models.push({ h, family: 'constant', logEv: logSumExp(cl) - Math.log(cl.length) + half, map: cBest, g });
    // intermittent
    const il = []; let iBest = null; const thw = new Map();
    for (const th of I.thetas) for (const Lon of I.durations) for (const Loff of I.durations) {
      const { ll } = forward(e, v, g, th, 1 / Loff, 1 / Lon, I.pStartOn);
      il.push(ll); thw.set(th, (thw.get(th) || []).concat(ll));
      if (!iBest || ll > iBest.ll) iBest = { ll, th, p01: 1 / Loff, p10: 1 / Lon, Lon, Loff };
    }
    const tot = logSumExp(il);
    let m1 = 0, m2 = 0;
    for (const [th, arr] of thw) { const w = Math.exp(logSumExp(arr) - tot); m1 += w * th; m2 += w * th * th; }
    models.push({ h, family: 'intermittent', logEv: tot - Math.log(il.length) + half, map: iBest, g, thetaMean: m1, thetaSd: Math.sqrt(Math.max(0, m2 - m1 * m1)), dutyMap: iBest.Lon / (iBest.Lon + iBest.Loff) });
  }
  const Z = logSumExp(models.map(m => m.logEv));
  for (const m of models) m.p = Math.exp(m.logEv - Z);
  models.sort((a, b) => b.p - a.p);
  const best = models[0];
  // per-source probability (constant + intermittent), for design and display
  const byH = new Float64Array(HYPOTHESES.length);
  for (const m of models) byH[m.h] += m.p;
  const out = { n, models, best, byH, h0p: byH[0] };
  if (best.family !== 'none') {
    const { th, p01, p10 } = best.map;
    const { pon } = forward(e, v, best.g, th, p01, p10, I.pStartOn, true);
    // fit: expected squared standardised residual under the smoothed states
    let q = 0, active = 0, onActive = 0;
    for (let k = 0; k < n; k++) {
      const m = th * best.g[k] * pon[k];
      q += ((e[k] - m) ** 2) / v[k];
      if (best.g[k]) { active++; onActive += pon[k]; }
    }
    // distinct on-episodes with enough active evidence
    // Distinct lots (tool hypotheses) with ≥ minActiveRows on-minutes.
    const lotCount = new Map();
    const tool = HYPOTHESES[best.h].kind === 'tool' ? HYPOTHESES[best.h].index : -1;
    if (tool >= 0) for (let k = 0; k < n; k++) if (best.g[k] && pon[k] > 0.5 && rows[k].batch) { const b = rows[k].batch[tool]; lotCount.set(b, (lotCount.get(b) || 0) + 1); }
    out.onLots = tool >= 0 ? [...lotCount.values()].filter(c => c >= INTERMITTENT.minActiveRows).length : null;
    // An episode is a run of on-minutes, counted over minutes where the source is
    // observable (signature active); idle minutes neither split nor extend a run.
    let episodes = 0, run = 0, prevOn = false, firstOn = null, lastOn = null;
    for (let k = 0; k < n; k++) {
      if (!best.g[k]) continue;
      const on = pon[k] > 0.5;
      if (on) { run++; firstOn ??= ts[k]; lastOn = ts[k]; }
      if (!on && prevOn) { if (run >= INTERMITTENT.minActiveRows) episodes++; run = 0; }
      prevOn = on;
    }
    if (prevOn && run >= INTERMITTENT.minActiveRows) episodes++;
    out.fitZ = (q - n) / Math.sqrt(2 * Math.max(1, n));
    out.duty = active ? onActive / active : 0;
    out.episodes = episodes;
    out.onset = firstOn;
    out.lastOn = lastOn;
    out.pon = Array.from(pon);
    out.times = ts;
  }
  return out;
}
