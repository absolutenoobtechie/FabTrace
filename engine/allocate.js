// Water allocation by grade, and admission control for batches during shortages.
//
// The allocation problem each minute is a small linear programme with a strict
// priority order, whose optimum can be written down directly:
//   1. UPW make-up for mandatory production (fresh water only — reclaim is never eligible)
//   2. utility demand from reclaimed water (compatible grade)
//   3. remaining utility demand from fresh water, within the supply allowance
// Anything still unmet is reported as a shortfall, never hidden.

import { UPW, UTILITY, recipeProfile } from './plant.js';

export function computeAllocation(obs, upwDemandNext) {
  const prodCap = Math.min(UPW.productCap, obs.supplyCap * UPW.recovery);
  const want = upwDemandNext + 0.08 * (UPW.setpoint - obs.level);
  const product = Math.max(0, Math.min(prodCap, want));
  const freshForUPW = product / UPW.recovery;
  const reclaimAvail = Math.max(0, obs.reclaimLevel);
  const utilFromReclaim = Math.min(UTILITY.demand, reclaimAvail);
  const utilFromFresh = Math.max(0, Math.min(UTILITY.demand - utilFromReclaim, obs.supplyCap - freshForUPW));
  const short = UTILITY.demand - utilFromReclaim - utilFromFresh;
  return {
    product, utilFromReclaim, utilFromFresh, reclaimToUPW: 0,
    short: Math.max(0, short), prodCap, upwDemandNext,
    upwLimited: want > prodCap + 1e-9,
  };
}

/** Draw of a set of batches at minute τ, assuming pending ones start at `startAt`. */
function drawAt(batches, tau, startAt) {
  let d = 0;
  for (const b of batches) {
    const s = b.status === 'running' ? b.actualStart : startAt(b);
    const k = tau - s;
    if (k >= 0 && k < b.duration) d += recipeProfile(b.recipe).draw[k];
  }
  return d;
}

/**
 * Decide which lots due to start next minute may start without the UPW tank
 * being drawn below its reserve, given current supply. Most urgent lots
 * (earliest latest-start) are admitted first.
 */
export function admission(obs, schedule, t, extraDraw) {
  const prodCap = Math.min(UPW.productCap, obs.supplyCap * UPW.recovery);
  const running = schedule.filter(b => b.status === 'running');
  const due = schedule.filter(b => b.status === 'pending' && b.start <= t + 1).sort((a, b) => a.latest - b.latest || a.id - b.id);
  const accepted = [...running], held = [];
  for (const b of due) {
    const trial = [...accepted, b];
    let V = obs.level, ok = true, minV = V;
    for (let k = 1; k <= b.duration; k++) {
      const D = drawAt(trial, t + k, x => (x.status === 'pending' ? t + 1 : x.actualStart)) + extraDraw;
      V += Math.min(prodCap, D + 0.08 * (UPW.setpoint - V)) - D;
      minV = Math.min(minV, V);
      if (V < UPW.reserve) { ok = false; break; }
    }
    if (ok) accepted.push(b); else held.push({ id: b.id, lot: b.lot, projectedMin: minV, need: b.required, prodCap });
  }
  return { admitted: accepted.filter(b => b.status === 'pending').map(b => b.id), held };
}
