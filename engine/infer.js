// Bayesian comparison of the eleven fault hypotheses.
//
// Observation model, for every evidence row (a meter minute or a tank window):
//     r = θ_h · g_h + A · m + e
//   r   residual = observed flow − nominal flow predicted from the schedule (L/min or L)
//   g_h signature of hypothesis h on that row (tool running? zone pressure factor? total flow?)
//   θ_h unknown magnitude (L/min excess, L/min leak at nominal pressure, or meter gain error)
//   A   nominal per-tool draw on that row; m = unknown per-tool draw mismatch (fractions)
//   e   sensor noise, independent between rows (row-specific σ)
//
// m is Gaussian and integrated out exactly (Woodbury identity), which makes rows
// correlated through the shared mismatch instead of pretending they are independent.
// θ_h is integrated numerically over a bounded grid (uniform prior). All quantities
// needed are sums over rows, so a full update over a few hundred rows is cheap.

import { NT, NZ, NH, HYPOTHESES } from './plant.js';
import { cholesky, cholSolve, dot, logSumExp, matZeros, identity } from './linalg.js';

export const MISMATCH_SD = 0.03;         // controller's prior on per-tool draw mismatch
export const LEAK_EXPONENT = 1.2;        // controller's assumed leakage pressure exponent

const lin = (a, b, n) => Array.from({ length: n }, (_, i) => a + (b - a) * i / (n - 1));
export const GRIDS = {
  tool: lin(0.25, 12, 48),
  leak: lin(0.25, 12, 48),
  // V2: a meter gain error smaller than 2.5 % is not distinguishable from ordinary
  // draw variability and is below the actionable threshold for flagging a meter,
  // so the bias hypothesis only covers |gain error| ≥ 2.5 % (V1: ≥ 1 %).
  bias: [...lin(-0.15, -0.025, 26), ...lin(0.025, 0.15, 26)],
};

// Prior probability of each hypothesis once an anomaly alarm has been raised.
export const PRIOR = (() => {
  const p = HYPOTHESES.map(h => h.kind === 'none' ? 0.2 : h.kind === 'tool' ? 0.06 : h.kind === 'leak' ? 0.08 : 0.2);
  const s = p.reduce((a, b) => a + b, 0);
  return p.map(x => x / s);
})();

/** Signature of hypothesis h on a row. */
export function signature(h, row) {
  const H = HYPOTHESES[h];
  if (H.kind === 'tool') return row.act[H.index];
  if (H.kind === 'leak') return row.lf[H.index];
  if (H.kind === 'bias') return row.kind === 'm' ? row.y0 : 0;
  return 0;
}

export function baselinePrior() {
  return { mu: new Float64Array(NT), P: identity(NT, 1 / (MISMATCH_SD * MISMATCH_SD)) };
}

/** Posterior of the mismatch m from rows assumed fault-free (H0). */
export function updateBaseline(prior, rows) {
  const P = prior.P.map(r => Float64Array.from(r));
  const b = Float64Array.from(prior.P.map(r => dot(r, prior.mu)));
  for (const row of rows) {
    const w = 1 / row.sigma;
    for (let i = 0; i < NT; i++) {
      const ai = row.A[i] * w;
      if (!ai) continue;
      b[i] += ai * row.r * w;
      for (let j = 0; j < NT; j++) P[i][j] += ai * row.A[j] * w;
    }
  }
  const L = cholesky(P);
  return { mu: cholSolve(L, b), P };
}

/** Signature of h on a row, counting only minutes at or after onset τ. */
export function signatureFrom(h, row, tau) {
  if (row.kind === 'm') return row.t >= tau ? signature(h, row) : 0;
  if (HYPOTHESES[h].kind === 'bias') return 0;
  if (row.ws >= tau - 1) return signature(h, row);
  if (!row.sub) return 0;
  let s = 0;
  for (const m of row.sub) if (m.t >= tau) s += signature(h, m);
  return s;
}

/**
 * Full posterior, integrating over hypothesis magnitude θ (grid) and over the
 * unknown fault onset τ (grid of candidate minutes, uniform prior). Returns
 * per-hypothesis probability, magnitude estimate, onset estimate, the absolute
 * fit of the best explanation and the Cholesky factor of K for downstream use.
 */
export function posterior(rows, base, opts = {}) {
  const prior = opts.prior || PRIOR;
  // V3: the mismatch vector may be extended beyond the six per-tool factors (per-lot
  // random effects, see controller.extendRows). D is its dimension; rows carry
  // `nz` (indices of non-zero entries of A, ascending) so sums run in the same
  // order as the dense V2 loops and give bitwise-identical results when D = NT.
  const D = base.mu.length;
  const taus = opts.taus && opts.taus.length ? opts.taus : [rows.length ? rows[0].t : 0];
  // Mismatch-related statistics over the whole window (independent of h and τ).
  const K = base.P.map(r => Float64Array.from(r));
  const Ar = new Float64Array(D);
  let rr = 0;
  const wa = rows.map(row => {
    const w = 1 / row.sigma;
    const nz = row.nz || nonzeros(row.A);
    let rp = row.r; for (const i of nz) rp -= row.A[i] * base.mu[i];
    rp *= w;
    const a = new Float64Array(D); for (const i of nz) a[i] = row.A[i] * w;
    rr += rp * rp;
    for (const i of nz) { Ar[i] += a[i] * rp; for (const j of nz) K[i][j] += a[i] * a[j]; }
    return { w, rp, a, nz };
  });
  const L = cholesky(K);
  const KiAr = cholSolve(L, Ar);
  const a0 = rr - dot(Ar, KiAr);
  const n = rows.length;
  const logEv = new Float64Array(NH), mean = new Float64Array(NH), sd = new Float64Array(NH), qmin = new Float64Array(NH), onset = new Float64Array(NH);
  logEv[0] = -0.5 * a0; qmin[0] = a0; onset[0] = NaN;
  for (let h = 1; h < NH; h++) {
    const grid = GRIDS[HYPOTHESES[h].kind];
    const perTau = [];
    let best = { q: Infinity, tau: NaN };
    for (const tau of taus) {
      let gg = 0, gr = 0; const Ag = new Float64Array(D);
      rows.forEach((row, k) => {
        const g = signatureFrom(h, row, tau) * wa[k].w;
        if (!g) return;
        gg += g * g; gr += g * wa[k].rp;
        const a = wa[k].a; for (const i of wa[k].nz) Ag[i] += a[i] * g;
      });
      const b = gr - dot(Ag, KiAr);
      const c = gg - dot(Ag, cholSolve(L, Ag));
      if (c < 1e-12) { perTau.push({ tau, lse: -0.5 * a0, m1: NaN, m2: NaN }); continue; }
      const ll = grid.map(th => -0.5 * (a0 - 2 * th * b + th * th * c));
      const lse = logSumExp(ll);
      let m1 = 0, m2 = 0;
      grid.forEach((th, k) => { const w = Math.exp(ll[k] - lse); m1 += w * th; m2 += w * th * th; });
      const thHat = Math.min(Math.max(b / c, grid[0]), grid[grid.length - 1]);
      const q = a0 - 2 * thHat * b + thHat * thHat * c;
      if (q < best.q) best = { q, tau };
      perTau.push({ tau, lse, m1, m2 });
    }
    const lses = perTau.map(p => p.lse);
    const tot = logSumExp(lses);
    logEv[h] = tot - Math.log(grid.length) - Math.log(taus.length);
    let m1 = 0, m2 = 0, wt = 0, tw = 0;
    for (const p of perTau) {
      const w = Math.exp(p.lse - tot);
      if (Number.isFinite(p.m1)) { m1 += w * p.m1; m2 += w * p.m2; wt += w; }
      tw += w * p.tau;
    }
    mean[h] = wt > 0 ? m1 / wt : NaN; sd[h] = wt > 0 ? Math.sqrt(Math.max(0, m2 / wt - (m1 / wt) ** 2)) : NaN;
    qmin[h] = Number.isFinite(best.q) ? best.q : a0;
    onset[h] = Number.isFinite(best.tau) ? best.tau : tw;
  }
  const lp = Array.from(logEv, (v, h) => v + Math.log(prior[h]));
  const Z = logSumExp(lp);
  const prob = lp.map(v => Math.exp(v - Z));
  const order = prob.map((p, h) => h).sort((x, y) => prob[y] - prob[x]);
  const bestH = order[0];
  // Absolute fit: under the model the minimised quadratic form is ~ χ² with n − p dof.
  const dof = Math.max(1, n - (bestH === 0 ? 0 : 2));
  const fitZ = (qmin[bestH] - dof) / Math.sqrt(2 * dof);
  let cum = 0; const credible = [];
  for (const h of order) { credible.push(h); cum += prob[h]; if (cum >= 0.95) break; }
  const entropy = -prob.reduce((s, p) => s + (p > 0 ? p * Math.log(p) : 0), 0);
  return { prob, mean, sd, onset, logEv: Array.from(logEv), order, best: bestH, fitZ, dof, qmin: Array.from(qmin), credible, entropy, K, L, n };
}

/**
 * Separation (in noise standard deviations) between the predictions of two
 * hypotheses over a set of rows, accounting for the shared mismatch uncertainty.
 * This is what the interface shows as "how distinguishable" two explanations are.
 */
export function separation(rows, L, hi, thi, hj, thj) {
  let dd = 0; const Ad = new Float64Array(L.length);
  for (const row of rows) {
    const w = 1 / row.sigma;
    const d = (thi * signature(hi, row) - thj * signature(hj, row)) * w;
    if (!d) continue;
    dd += d * d;
    for (const i of (row.nz || nonzeros(row.A))) Ad[i] += row.A[i] * w * d;
  }
  const q = dd - dot(Ad, cholSolve(L, Ad));
  return Math.sqrt(Math.max(0, q));
}

/** Ascending indices of the non-zero entries of a vector. */
export function nonzeros(A) {
  const out = [];
  for (let i = 0; i < A.length; i++) if (A[i]) out.push(i);
  return out;
}

export { NT, NZ };
