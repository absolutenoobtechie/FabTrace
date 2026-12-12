// V4 constrained allocation under shortage.
//
// Two layers, both used only by the 'optimized' allocation mode and only while a
// shortage is active (see controller.js, "dormancy"); otherwise the V3 rule runs
// unchanged and every V3 result is reproduced exactly.
//
// Layer A, allocateFlows(): per-minute split of fresh supply and reclaimed water
// between process-grade UPW make-up and the two utility stages. The utility load
// is scrubbers (a hard safety minimum) plus cooling-tower make-up (soft).
// Reclaim may feed utility stages only. With one shared fresh-supply limit, one
// reclaim pool that only utility can use and a strict order of stage priorities,
// the lexicographic LP is solved exactly by a priority fill (exchange argument:
// any litre of fresh water moved from a higher-priority stage to a lower one
// makes the higher-priority objective worse, and reclaim costs no fresh water).
// tests/v4-alloc.test.mjs checks it against brute-force enumeration.
//
// Layer B, planStarts(): rolling-horizon lot-start plan. Decision: the start
// minute of each pending lot that is due within the horizon, or "defer". Only
// delays are decided (a lot never starts before its scheduled start), so the plan
// is carried out with the existing hold/release mechanism.
//   Constraints (planning model): projected UPW tank ≥ reserve at every minute of
//   the horizon extended by the longest recipe; one lot at a time per tool; a lot
//   starts only if its whole requirement is covered (no scrap by construction).
//   Objective: Σ w_b · max(0, s_b − latest_b) + ε · (s_b − start_b), with hot
//   (locked) lots w = 10, others 1. A lot not placed inside the horizon is charged
//   w_b · (max(0, t+H − latest_b) + DEFER_PENALTY), which is more than any start
//   inside the horizon would cost: deferring never lowers the objective.
//   Search: serial schedule generation (each lot, in a priority order, takes the
//   first candidate minute that keeps every constraint), EDF order first, then a
//   node-limited branch and bound over orders when few lots compete.
//   Certificate: a single-lot relaxation gives a lower bound valid for EVERY
//   feasible plan of the planning model, not only for decoder plans (see
//   lowerBound()). "optimalWithinModel" is claimed only when the plan's cost
//   equals that bound. Decoder plans with a replenished reservoir are not
//   guaranteed to contain an optimum, so an exhausted search alone proves only
//   "best among decoder plans".

import { UPW, UTILITY, NT, recipeProfile } from './plant.js';

export const SCHED = {
  horizon: 90,          // min, planning window for starts
  tail: 32,             // min, projection beyond the window (longest recipe is 30 min)
  wHot: 10, wNormal: 1, // tardiness weights
  deferPenalty: 60,     // weighted minutes added for a lot deferred past the window
  eps: 0.001,           // tie-break per minute of delay
  bbMaxLots: 7,         // branch and bound only when at most this many lots compete
  maxNodes: 600,        // node limit per plan (reported when hit)
  grid: 5,              // decoder candidate grid (min), plus event minutes
  gain: 0.08,           // make-up controller gain (same as the V3 rule)
  reclaimMargin: 12,    // L, two level-sensor standard deviations (6 L each)
};

// ------------------------------------------------------------------ Layer A
/** Stage priority for fresh water, highest first. Hard stages are minimums that must be met if physically possible. */
export const STAGES = [
  { id: 'scrubber', label: 'Exhaust scrubbers', grade: 'utility', hard: true },
  { id: 'upw', label: 'UPW make-up for production', grade: 'UPW', hard: false },
  { id: 'cooling', label: 'Cooling-tower make-up', grade: 'utility', hard: false },
];

export function allocateFlows(obs, upwDemandNext) {
  const rec = UPW.recovery;
  const cap = Math.max(0, obs.supplyCap);
  const reclaim = Math.max(0, obs.reclaimLevel);
  const sMin = UTILITY.scrubberMin, cNeed = UTILITY.demand - UTILITY.scrubberMin;
  // 1. Scrubbers: reclaim first (it costs no fresh water), then fresh. The reclaim
  //    level is a noisy, one-minute-old reading, so fresh water is reserved for
  //    the part of the minimum that reclaim covers only within a sensor margin.
  //    Reclaim is requested up to the reading plus the margin: the plant delivers
  //    only what is really there, so asking for more costs nothing and leaves no
  //    reclaim unused when the reading is low.
  const reclaimAsk = reclaim + SCHED.reclaimMargin;
  const scrubRec = Math.min(sMin, reclaimAsk);
  const scrubSure = Math.min(sMin, Math.max(0, reclaim - SCHED.reclaimMargin));
  const scrubFresh = Math.min(sMin - scrubSure, cap);
  let freshLeft = cap - scrubFresh;
  // 2. UPW make-up toward the same target as the V3 rule, within plant and supply limits.
  const prodCap = Math.min(UPW.productCap, freshLeft * rec);
  const want = upwDemandNext + SCHED.gain * (UPW.setpoint - obs.level);
  const product = Math.max(0, Math.min(prodCap, want));
  freshLeft = Math.max(0, freshLeft - product / rec);
  // 3. Cooling make-up: remaining reclaim, then remaining fresh.
  const coolRec = Math.min(cNeed, Math.max(0, reclaimAsk - scrubRec));
  const coolFresh = Math.max(0, Math.min(cNeed - coolRec, freshLeft));
  // Stage reporting uses deliverable water, not the sensor-margin request (audit
  // V4-ALLOC-STAGE-REPORTING): reclaim counts only up to the reading, and the hard
  // stage is "met" only when the guaranteed supply covers its minimum, so the
  // stage payload and the allocation.stage-infeasible event agree with
  // hardInfeasible. The flows requested from the plant are unchanged.
  const scrubGuaranteed = Math.min(sMin, scrubSure + scrubFresh);
  const scrubAlloc = Math.min(sMin, Math.min(scrubRec, reclaim) + scrubFresh);
  const hardInfeasible = scrubGuaranteed < sMin - 1e-9;
  const coolShort = cNeed - coolRec - coolFresh;
  return {
    product, utilFromReclaim: scrubRec + coolRec, utilFromFresh: Math.min(UTILITY.demand, scrubFresh + coolFresh), reclaimToUPW: 0,
    short: Math.max(0, UTILITY.demand - Math.min(UTILITY.demand, scrubRec + coolRec + scrubFresh + coolFresh)), prodCap, upwDemandNext, upwLimited: want > prodCap + 1e-9,
    mode: 'optimized',
    stages: [
      { id: 'scrubber', minLpm: sMin, allocatedLpm: scrubAlloc, requestedLpm: Math.min(sMin, scrubRec + scrubFresh), guaranteedLpm: scrubGuaranteed, fromReclaimLpm: scrubRec, hard: true, met: !hardInfeasible },
      { id: 'upw', minLpm: null, allocatedLpm: product, targetLpm: Math.max(0, want), hard: false, met: want <= prodCap + 1e-9 },
      { id: 'cooling', minLpm: cNeed, allocatedLpm: coolRec + coolFresh, fromReclaimLpm: coolRec, hard: false, met: coolShort <= 1e-9 },
    ],
    // Explicitly infeasible: even all fresh supply plus all reclaim cannot cover the hard minimum.
    hardInfeasible,
  };
}

// ------------------------------------------------------------------ Layer B
const weight = b => (b.locked ? SCHED.wHot : SCHED.wNormal);

/** Cost of starting lot b at minute s (s = null → deferred past the window). */
export function lotCost(b, s, t) {
  const w = weight(b);
  if (s == null) return w * (Math.max(0, t + SCHED.horizon - b.latest) + SCHED.deferPenalty);
  return w * Math.max(0, s - b.latest) + SCHED.eps * Math.max(0, s - b.start);
}

/**
 * Planning model of the UPW tank: V' = V + min(P, D + k(S − V)) − D. It is
 * non-decreasing in V (k < 1) and non-increasing in D, so removing draw never
 * lowers the projected level at any later minute (used by lowerBound()).
 */
function feasibleWith(base, prof, off, V0, P, len) {
  let V = V0;
  for (let k = 0; k < len; k++) {
    const j = k - off;
    const D = base[k] + (j >= 0 && j < prof.length ? prof[j] : 0);
    V += Math.min(P, D + SCHED.gain * (UPW.setpoint - V)) - D;
    if (V < UPW.reserve - 1e-9) return false;
  }
  return true;
}
function addDraw(base, prof, off) {
  const out = base.slice();
  for (let j = 0; j < prof.length; j++) if (off + j < out.length) out[off + j] += prof[j];
  return out;
}
function toolFree(busy, tool, s, dur) {
  for (const [a, e] of busy[tool]) if (s < e && a < s + dur) return false;
  return true;
}

/**
 * Plan lot starts. `obs`: level, supplyCap, reclaimLevel. `schedule`: public
 * schedule. `extraDraw`: currently unexplained draw (L/min), held constant.
 * `prodCap`: UPW production available to the plan (persistence forecast).
 */
export function planStarts({ obs, schedule, t, extraDraw = 0, prodCap }) {
  const H = SCHED.horizon, len = H + SCHED.tail;
  const t0 = t + 1; // index k ↔ minute t0 + k
  // Committed draw of running lots.
  let base = new Array(len).fill(extraDraw);
  const busy = Array.from({ length: NT }, () => []);
  for (const b of schedule) {
    if (b.status !== 'running') continue;
    const prof = recipeProfile(b.recipe).draw;
    const done = t0 - b.actualStart;
    for (let k = 0; k < len; k++) { const j = done + k; if (j >= 0 && j < prof.length) base[k] += prof[j]; }
    busy[b.tool].push([b.actualStart, b.actualStart + b.duration]);
  }
  const lots = schedule.filter(b => b.status === 'pending' && b.start <= t + H)
    .sort((a, b) => a.latest - b.latest || a.id - b.id);
  const baseFeasible = feasibleWith(base, [], 0, obs.level, prodCap, len);
  const lo = b => Math.max(t0, b.start);

  // ---- valid lower bound: single-lot relaxation, every integer minute scanned ----
  const lb = new Map();
  for (const b of lots) {
    const prof = recipeProfile(b.recipe).draw;
    let e = null;
    for (let s = lo(b); s <= t + H && e == null; s++) {
      if (!toolFree(busy, b.tool, s, b.duration)) continue;
      if (feasibleWith(base, prof, s - t0, obs.level, prodCap, len)) e = s;
    }
    lb.set(b.id, { earliest: e, cost: lotCost(b, e, t) });
  }
  const lowerBound = lots.reduce((s, b) => s + lb.get(b.id).cost, 0);

  // ---- decoder: place one lot at its first feasible candidate minute ----
  const place = (state, b) => {
    const prof = recipeProfile(b.recipe).draw;
    const cand = new Set([lo(b)]);
    for (let s = lo(b); s <= t + H; s += SCHED.grid) cand.add(s);
    for (const iv of state.busy.flat()) if (iv[1] >= lo(b) && iv[1] <= t + H) cand.add(iv[1]);
    for (const s of [...cand].sort((x, y) => x - y)) {
      if (!toolFree(state.busy, b.tool, s, b.duration)) continue;
      if (!feasibleWith(state.base, prof, s - t0, obs.level, prodCap, len)) continue;
      const busy2 = state.busy.map(x => x.slice()); busy2[b.tool].push([s, s + b.duration]);
      return { s, state: { base: addDraw(state.base, prof, s - t0), busy: busy2 } };
    }
    return { s: null, state };
  };
  const decode = order => {
    let st = { base, busy }, cost = 0; const starts = new Map();
    for (const b of order) { const r = place(st, b); st = r.state; starts.set(b.id, r.s); cost += lotCost(b, r.s, t); }
    return { cost, starts };
  };

  let best = decode(lots);              // EDF order = the V3 rule's priority
  const edfCost = best.cost;
  let nodes = 0, exhausted = lots.length <= 1, searched = false;
  if (lots.length > 1 && lots.length <= SCHED.bbMaxLots && best.cost > lowerBound + 1e-9) {
    searched = true;
    let aborted = false;
    const dfs = (st, rest, cost, starts) => {
      if (aborted) return;
      if (!rest.length) { if (cost < best.cost - 1e-9) best = { cost, starts: new Map(starts) }; return; }
      for (const b of rest) {
        if (++nodes > SCHED.maxNodes) { aborted = true; return; }
        const r = place(st, b);
        const c = cost + lotCost(b, r.s, t);
        const remain = rest.filter(x => x !== b);
        const bound = c + remain.reduce((s, x) => s + lb.get(x.id).cost, 0);
        if (bound >= best.cost - 1e-9) continue;
        starts.set(b.id, r.s);
        dfs(r.state, remain, c, starts);
        starts.delete(b.id);
      }
    };
    dfs({ base, busy }, lots, 0, new Map());
    exhausted = !aborted;
  } else if (lots.length <= SCHED.bbMaxLots) exhausted = true;

  // A certificate needs a feasible planning model (audit V4-SCHED-INFEASIBLE-
  // CERTIFICATE): when running work alone already breaks the reserve, no plan is
  // feasible, so an all-deferred fallback that equals the bound is not "optimal".
  // With no feasible plan the relaxation bound certifies nothing, so the reported
  // bound is the trivial one (0, every cost is non-negative) and gap is null. The
  // search above still used the relaxation, so the chosen plan is unchanged.
  const optimalWithinModel = baseFeasible && best.cost <= lowerBound + 1e-9;
  const reportedBound = baseFeasible ? lowerBound : 0;
  return {
    t, horizonMin: H, prodCapLpm: prodCap, baseFeasible, status: !baseFeasible ? 'infeasible' : optimalWithinModel ? 'optimal-within-model' : 'best-found',
    lots: lots.map(b => ({ id: b.id, lot: b.lot, tool: b.tool, hot: !!b.locked, scheduledStart: b.start, latest: b.latest,
      plannedStart: best.starts.get(b.id), deferred: best.starts.get(b.id) == null, earliestAlone: lb.get(b.id).earliest,
      tardinessMin: best.starts.get(b.id) == null ? null : Math.max(0, best.starts.get(b.id) - b.latest) })),
    objective: best.cost, edfObjective: edfCost, lowerBound: reportedBound, gap: baseFeasible ? Math.max(0, best.cost - lowerBound) : null,
    optimalWithinModel, decoderSearchExhausted: exhausted, searched, nodes,
  };
}
