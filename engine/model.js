// The controller's nominal model: what the schedule says each tool should draw.
// Uses only public information (recipes, the MES schedule, commanded pressures,
// known outages). Builds evidence rows for inference and predicted rows for
// experiment design.

import { NT, NZ, TOOLS, ZONES, recipeProfile } from './plant.js';
import { LEAK_EXPONENT } from './infer.js';

/** Nominal draw and activity of every tool at minute τ for a given schedule. */
export function nominalAt(schedule, tau, startOverride) {
  const A = new Float64Array(NT), act = new Float64Array(NT);
  for (const b of schedule) {
    if (b.status === 'done' || b.status === 'scrapped') {
      if (b.actualStart == null || tau < b.actualStart || tau >= b.finish) continue;
    }
    let s;
    if (b.status === 'pending') s = startOverride?.get(b.id) ?? b.start;
    else s = b.actualStart;
    if (s == null) continue;
    const k = tau - s;
    if (k < 0 || k >= b.duration) continue;
    const tool = startOverride?.toolOf?.get(b.id) ?? b.tool;
    A[tool] += recipeProfile(b.recipe).draw[k];
    act[tool] = 1;
  }
  return { A, act };
}

/** Leakage signature per zone: (p/p0)^N, or 0 while a zone is isolated. */
export function leakFactors(pressureAt, isolatedAt, tau) {
  const lf = new Float64Array(NZ);
  for (let z = 0; z < NZ; z++) lf[z] = isolatedAt(z, tau) ? 0 : Math.pow(pressureAt(z, tau), LEAK_EXPONENT);
  return lf;
}

/** Commanded flush flow visible in an observation (public, known). */
export function flushInObs(obs) {
  let f = 0;
  for (const ts of obs.tools) if (ts.state === 'flushing') f += ts.flushRate || 0;
  for (const zs of obs.zones || []) if (zs.state === 'flushing') f += zs.flushRate || 0;
  return f;
}

/**
 * Evidence row from the minute just observed. Uses the MES tool states directly.
 * A missing meter reading (dropout) gives a row with `missing: true` and r = NaN;
 * it still carries the schedule-based nominal so tank-balance windows stay exact.
 */
export function meterRow(obs, schedule, lf, sigma, meterGain = 1) {
  const A = new Float64Array(NT), act = new Float64Array(NT);
  const batch = new Int32Array(NT).fill(-1); // V3: which lot (public MES id) each tool runs
  obs.tools.forEach((ts, i) => {
    if (ts.state !== 'run') return;
    const b = schedule.find(x => x.id === ts.batch);
    A[i] = recipeProfile(b.recipe).draw[ts.minute];
    act[i] = 1;
    batch[i] = b.id;
  });
  const flush = flushInObs(obs);
  const y0 = A.reduce((s, v) => s + v, 0) + flush;
  const missing = !(typeof obs.meter === 'number' && Number.isFinite(obs.meter));
  const y = missing ? NaN : obs.meter / meterGain;
  return { kind: 'm', t: obs.t, A, act, lf, y0, flush, y, r: y - y0, sigma, missing, batch };
}

/** Tank-balance row over (ws, we]: outflow = V(ws) − V(we) + Σ make-up. */
export function tankRow(ws, we, levels, makeups, minuteRows, sigmaLevel, sigmaMakeup) {
  const A = new Float64Array(NT), act = new Float64Array(NT), lf = new Float64Array(NZ);
  let mk = 0, y0 = 0;
  const sub = [];
  for (let k = ws + 1; k <= we; k++) {
    const row = minuteRows.get(k);
    sub.push(row);
    for (let i = 0; i < NT; i++) { A[i] += row.A[i]; act[i] += row.act[i]; }
    for (let z = 0; z < NZ; z++) lf[z] += row.lf[z];
    y0 += row.y0;
    mk += makeups.get(k);
  }
  const out = levels.get(ws) - levels.get(we) + mk;
  const W = we - ws;
  const sigma = Math.sqrt(2 * sigmaLevel * sigmaLevel + W * sigmaMakeup * sigmaMakeup);
  return { kind: 'w', t: we, ws, we, A, act, lf, y0: 0, nominal: y0, y: out, r: out - y0, sigma, sub };
}

/** Predicted rows for minutes t0..t1 under a (possibly modified) plan. */
export function predictRows(schedule, t0, t1, override, pressureAt, isolatedAt, sigmaMeter, tank, flushAt) {
  const rows = [];
  const mins = new Map();
  for (let tau = t0; tau <= t1; tau++) {
    const { A, act } = nominalAt(schedule, tau, override);
    const lf = leakFactors(pressureAt, isolatedAt, tau);
    const y0 = A.reduce((s, v) => s + v, 0) + (flushAt ? flushAt(tau) : 0);
    const row = { kind: 'm', t: tau, A, act, lf, y0, sigma: sigmaMeter };
    rows.push(row); mins.set(tau, row);
  }
  // Future tank windows that complete inside the horizon (same grid the controller uses).
  if (tank) {
    for (let ws = tank.nextStart; ws + tank.W <= t1; ws += tank.W + 1) {
      if (ws < t0 - 1) continue;
      const A = new Float64Array(NT), act = new Float64Array(NT), lf = new Float64Array(NZ);
      for (let k = ws + 1; k <= ws + tank.W; k++) {
        const r = mins.get(k); if (!r) continue;
        for (let i = 0; i < NT; i++) { A[i] += r.A[i]; act[i] += r.act[i]; }
        for (let z = 0; z < NZ; z++) lf[z] += r.lf[z];
      }
      rows.push({ kind: 'w', t: ws + tank.W, A, act, lf, y0: 0, sigma: tank.sigma });
    }
  }
  return rows;
}

export { TOOLS, ZONES };
