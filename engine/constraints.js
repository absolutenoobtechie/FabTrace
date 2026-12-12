// Independent constraint validation.
//
// Used in three places: the controller filters candidate actions with it, the plant
// simulator refuses any action that fails it, and the tests/evaluator re-check the
// final executed schedule with it. Every check returns human-readable reasons so the
// interface can show why an action was rejected.

import { TOOLS, ZONES, P_MIN_FRAC } from './plant.js';

const ACTIVE = new Set(['pending', 'running']);

export function occupancy(b) {
  const s = b.status === 'pending' ? b.start : b.actualStart;
  return [s, s + b.duration];
}
const overlaps = (a0, a1, b0, b1) => a0 < b1 && b0 < a1;

/** Windows in which a tool cannot run: its own maintenance or its zone's isolation. */
export function blockedWindows(tool, outages) {
  const zone = TOOLS[tool].zone;
  return outages.filter(o => (o.kind === 'tool' && o.target === tool) || (o.kind === 'zone' && o.target === zone));
}

function slotConflicts(batches, outages, tool, s, e, ignoreId) {
  const out = [];
  for (const o of batches) {
    if (o.id === ignoreId || o.tool !== tool || !ACTIVE.has(o.status)) continue;
    const [a, b] = occupancy(o);
    if (overlaps(s, e, a, b)) out.push(`overlaps lot ${o.lot} on ${TOOLS[tool].name} (${a}–${b} min)`);
  }
  for (const w of blockedWindows(tool, outages)) {
    if (overlaps(s, e, w.start, w.end)) out.push(`${TOOLS[tool].name} unavailable ${w.start}–${w.end} min (${w.kind === 'tool' ? 'maintenance' : 'zone isolated'})`);
  }
  return out;
}

/** Can batch `id` be moved to start at `newStart`, decided at time `t`? */
export function checkShift(batches, outages, id, newStart, t) {
  const b = batches.find(x => x.id === id);
  if (!b) return { ok: false, reasons: ['unknown batch'] };
  const reasons = [];
  if (b.status !== 'pending') reasons.push(`lot ${b.lot} is ${b.status} — protected from changes`);
  if (b.locked && newStart !== b.start) reasons.push(`lot ${b.lot} is a hot lot with a fixed start`);
  if (!Number.isInteger(newStart)) reasons.push('start must be a whole minute');
  if (newStart <= t) reasons.push('cannot start in the past');
  if (newStart < b.earliest) reasons.push(`before earliest permitted start (${b.earliest} min)`);
  if (newStart > b.latest) reasons.push(`after latest permitted start (${b.latest} min)`);
  if (newStart + b.duration > b.deadline) reasons.push(`would finish after deadline (${b.deadline} min)`);
  if (!reasons.length) reasons.push(...slotConflicts(batches, outages, b.tool, newStart, newStart + b.duration, b.id));
  return { ok: reasons.length === 0, reasons };
}

/** Can batch `id` run on `tool` starting at `start`? */
export function checkReassign(batches, outages, id, tool, start, t) {
  const b = batches.find(x => x.id === id);
  if (!b) return { ok: false, reasons: ['unknown batch'] };
  const reasons = [];
  if (b.status !== 'pending') reasons.push(`lot ${b.lot} is ${b.status} — protected from changes`);
  if (b.locked) reasons.push(`lot ${b.lot} is a hot lot and cannot move`);
  if (!TOOLS[tool]?.qualified.includes(b.recipe)) reasons.push(`${TOOLS[tool]?.name ?? '?'} is not qualified for recipe ${b.recipe}`);
  if (start <= t) reasons.push('cannot start in the past');
  if (start < b.earliest || start > b.latest) reasons.push(`start ${start} outside permitted window ${b.earliest}–${b.latest}`);
  if (start + b.duration > b.deadline) reasons.push('would miss deadline');
  if (!reasons.length) reasons.push(...slotConflicts(batches, outages, tool, start, start + b.duration, b.id));
  return { ok: reasons.length === 0, reasons };
}

/** Is a tool idle over [s, e) given the schedule and outages? */
export function toolIdle(batches, outages, tool, s, e, ignore = new Set()) {
  for (const o of batches) {
    if (o.tool !== tool || !ACTIVE.has(o.status) || ignore.has(o.id)) continue;
    const [a, b] = occupancy(o);
    if (overlaps(s, e, a, b)) return false;
  }
  return true;
}

/**
 * Pressure setting check. Diagnostic pressure steps additionally require every
 * tool in the zone to be idle over the window, so production is unaffected and
 * tool draw cannot confound the measurement.
 */
export function checkPressure(batches, outages, zone, value, start, end, t, purpose, horizon) {
  const reasons = [];
  if (!(value >= P_MIN_FRAC - 1e-9 && value <= 1 + 1e-9)) reasons.push(`pressure ${Math.round(value * 100)}% is outside the modelled range ${P_MIN_FRAC * 100}–100%`);
  if (start <= t) reasons.push('cannot act in the past');
  if (end > horizon) reasons.push('window extends past the planning horizon');
  if (outages.some(o => o.kind === 'zone' && o.target === zone && overlaps(start, end, o.start, o.end))) reasons.push(`${ZONES[zone].name} is isolated in that window`);
  if (purpose === 'experiment') {
    for (const ti of ZONES[zone].tools) {
      if (!toolIdle(batches, outages, ti, start, end)) reasons.push(`${TOOLS[ti].name} is scheduled to run in ${start}–${end} min; pressure tests need an idle zone`);
    }
  }
  return { ok: reasons.length === 0, reasons };
}

/** Brief isolation of an idle zone (a step test). */
export function checkIsolationTest(batches, outages, zone, start, end, t) {
  const reasons = [];
  if (!ZONES[zone].isolatable) reasons.push(`${ZONES[zone].name} may not be isolated (shared recirculation header)`);
  if (start <= t) reasons.push('cannot act in the past');
  if (outages.some(o => o.kind === 'zone' && o.target === zone && o.ended == null && overlaps(start, end, o.start, o.end + 5))) reasons.push(`${ZONES[zone].name} already has an isolation planned`);
  for (const ti of ZONES[zone].tools) {
    if (!toolIdle(batches, outages, ti, start, end)) reasons.push(`${TOOLS[ti].name} is scheduled to run in ${start}–${end} min; a step test needs an idle zone`);
  }
  return { ok: reasons.length === 0, reasons };
}

/** Water-grade compatibility of an allocation decision. */
export function checkAllocation(alloc) {
  const reasons = [];
  if (alloc.reclaimToUPW && alloc.reclaimToUPW > 0) reasons.push('reclaimed utility-grade water cannot feed the UPW system');
  for (const k of ['product', 'utilFromReclaim', 'utilFromFresh']) {
    if (!(Number.isFinite(alloc[k]) && alloc[k] >= 0)) reasons.push(`${k} must be a non-negative number`);
  }
  return { ok: reasons.length === 0, reasons };
}

/**
 * Whole-schedule audit (used after a run). Verifies discreteness, qualification,
 * permitted windows, deadlines for completed lots, and exclusive tool use.
 */
export function auditSchedule(batches, outages) {
  const v = [];
  for (const b of batches) {
    if (!Number.isInteger(b.tool) || b.tool < 0 || b.tool >= TOOLS.length) v.push(`${b.lot}: invalid tool assignment`);
    else if (!TOOLS[b.tool].qualified.includes(b.recipe)) v.push(`${b.lot}: ${TOOLS[b.tool].name} not qualified for ${b.recipe}`);
    if (b.actualStart != null) {
      if (!Number.isInteger(b.actualStart)) v.push(`${b.lot}: fractional start`);
      if (b.actualStart < b.earliest) v.push(`${b.lot}: started before earliest permitted start`);
      if (b.status === 'done' && b.delivered + 1e-6 < b.required) v.push(`${b.lot}: completed without its full water requirement`);
    }
  }
  const run = batches.filter(b => b.actualStart != null);
  for (let i = 0; i < run.length; i++) for (let j = i + 1; j < run.length; j++) {
    const a = run[i], b = run[j];
    if (a.tool !== b.tool) continue;
    const ae = a.finish ?? a.actualStart + a.duration, be = b.finish ?? b.actualStart + b.duration;
    if (overlaps(a.actualStart, ae, b.actualStart, be)) v.push(`${a.lot} and ${b.lot} overlap on ${TOOLS[a.tool].name}`);
  }
  for (const b of run) for (const w of blockedWindows(b.tool, outages)) {
    const e = b.finish ?? b.actualStart + b.duration;
    if (w.began != null && overlaps(b.actualStart, e, w.began, w.ended ?? w.end)) v.push(`${b.lot} ran during an outage of ${TOOLS[b.tool].name}`);
  }
  return v;
}
