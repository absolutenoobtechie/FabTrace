// Recovery planning. Every plan is built on a copy of the public schedule and
// checked with the same validator the plant uses, so a plan that is returned can
// be executed without breaking any constraint.

import { TOOLS, ZONES, P_MIN_FRAC } from './plant.js';
import { checkShift, checkReassign } from './constraints.js';

export const RECOVERY = { maintenanceMin: 15, repairMin: 25, searchAhead: 150 };

const overlaps = (a0, a1, b0, b1) => a0 < b1 && b0 < a1;
const clone = s => s.map(b => ({ ...b }));

function clearWindow(sched, outs, tools, s, e, t) {
  const moves = [];
  const blockers = sched.filter(b => tools.includes(b.tool) && b.status === 'pending' && overlaps(b.start, b.start + b.duration, s, e));
  for (const blk of blockers) {
    let done = false;
    // Prefer handing the lot to a qualified tool outside the outage.
    const alts = TOOLS.map((_, i) => i).filter(i => !tools.includes(i) && TOOLS[i].qualified.includes(blk.recipe));
    for (const alt of alts) {
      for (let st = Math.max(blk.start, t + 1); st <= blk.latest && !done; st++) {
        if (checkReassign(sched, outs, blk.id, alt, st, t).ok) {
          moves.push({ type: 'reassign', id: blk.id, tool: alt, start: st, lot: blk.lot, from: blk.tool });
          blk.tool = alt; blk.start = st; done = true;
        }
      }
      if (done) break;
    }
    // Otherwise push it after the window, within its permitted start range.
    for (let st = e; st <= blk.latest && !done; st++) {
      if (checkShift(sched, outs, blk.id, st, t).ok) {
        moves.push({ type: 'shift', id: blk.id, start: st, lot: blk.lot, from: blk.start });
        blk.start = st; done = true;
      }
    }
    if (!done) return null;
  }
  return moves;
}

function findWindow(schedule, outages, tools, kind, target, dur, t, horizon, flushMin = 0) {
  const busy = dur + flushMin; // equipment is unavailable during the work and the flush after it
  for (let s = t + 2; s <= Math.min(t + RECOVERY.searchAhead, horizon - busy); s++) {
    if (schedule.some(b => tools.includes(b.tool) && b.status === 'running' && b.actualStart + b.duration > s)) continue;
    const sched = clone(schedule);
    const outs = [...outages, { kind, target, start: s, end: s + busy }];
    const moves = clearWindow(sched, outs, tools, s, s + busy, t);
    if (moves) return { start: s, duration: dur, flushMinutes: flushMin, moves };
  }
  return null;
}

/**
 * Plan a response to an identified hypothesis. `flush` gives the public
 * post-outage flush procedure ({ zoneMinutes, zoneRate, toolMinutes, toolRate }).
 */
export function planRecovery(h, est, schedule, outages, t, horizon, flush = { zoneMinutes: 0, zoneRate: 0, toolMinutes: 0, toolRate: 0 }) {
  if (h.kind === 'tool') {
    const w = findWindow(schedule, outages, [h.index], 'tool', h.index, RECOVERY.maintenanceMin, t, horizon, flush.toolMinutes);
    if (w) {
      return {
        kind: 'maintenance', target: h.index,
        actions: [...w.moves.map(m => ({ ...m })), { type: 'outage', kind: 'tool', target: h.index, start: w.start, duration: w.duration, reason: `valve/flow-controller maintenance on ${TOOLS[h.index].name}`, purpose: 'maintenance' }],
        summary: `Maintain ${TOOLS[h.index].name} for ${w.duration} min from ${w.start} min${flush.toolMinutes ? `, then flush ${flush.toolMinutes} min` : ''}${w.moves.length ? `; ${w.moves.map(m => m.type === 'reassign' ? `${m.lot} → ${TOOLS[m.tool].name}` : `${m.lot} → ${m.start} min`).join(', ')}` : ''}. Running lots finish first.`,
        window: w, waterCost: flush.toolMinutes * flush.toolRate,
      };
    }
    // No maintenance window: stop routing work to the suspect tool where possible.
    const sched = clone(schedule), moves = [];
    for (const b of sched.filter(x => x.tool === h.index && x.status === 'pending')) {
      for (const alt of TOOLS.map((_, i) => i).filter(i => i !== h.index && TOOLS[i].qualified.includes(b.recipe))) {
        let ok = false;
        for (let st = Math.max(b.start, t + 1); st <= b.latest; st++) {
          if (checkReassign(sched, outages, b.id, alt, st, t).ok) { moves.push({ type: 'reassign', id: b.id, tool: alt, start: st, lot: b.lot, from: b.tool }); b.tool = alt; b.start = st; ok = true; break; }
        }
        if (ok) break;
      }
    }
    return { kind: 'avoid', target: h.index, actions: moves, summary: `No maintenance window within ${RECOVERY.searchAhead} min. Re-routed ${moves.length} future lot(s) away from ${TOOLS[h.index].name}; maintenance escalated.` };
  }
  if (h.kind === 'leak') {
    const tools = ZONES[h.index].tools;
    const w = findWindow(schedule, outages, tools, 'zone', h.index, RECOVERY.repairMin, t, horizon, flush.zoneMinutes);
    const reduce = { type: 'pressure', zone: h.index, value: P_MIN_FRAC, from: t + 1, to: Infinity, purpose: 'recovery' };
    // With a repair window, the pressure cut lasts only until the zone is valved off (a pressure
    // command cannot overlap the isolation; V2 audit: these were refused by the plant).
    if (w) {
      return {
        kind: 'repair', target: h.index,
        actions: [{ ...reduce, to: w.start }, ...w.moves.map(m => ({ ...m })), { type: 'outage', kind: 'zone', target: h.index, start: w.start, duration: w.duration, reason: `isolate and repair ${ZONES[h.index].name}`, purpose: 'repair' }],
        summary: `Lower ${ZONES[h.index].name} to ${P_MIN_FRAC * 100}% pressure now; isolate and repair for ${w.duration} min from ${w.start} min${flush.zoneMinutes ? `, then flush ${flush.zoneMinutes} min` : ''}${w.moves.length ? ` after moving ${w.moves.map(m => m.lot).join(', ')}` : ''}.`,
        window: w, waterCost: flush.zoneMinutes * flush.zoneRate,
      };
    }
    return { kind: 'mitigate', target: h.index, actions: [reduce], summary: `No isolation window found. ${ZONES[h.index].name} held at ${P_MIN_FRAC * 100}% pressure to reduce leakage; repair escalated.` };
  }
  if (h.kind === 'bias') {
    return { kind: 'flag', actions: [{ type: 'flagMeter' }], summary: `Shared meter flagged (estimated gain error ${(est * 100).toFixed(1)}%). Monitoring continues on corrected readings and tank balance. No equipment action: a biased meter wastes no water.` };
  }
  return { kind: 'none', actions: [], summary: 'No action.' };
}
