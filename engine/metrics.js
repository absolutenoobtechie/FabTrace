// Outcome metrics, computed from the plant's ground-truth ledger and the
// controller's own event record. Evaluation code is the only consumer of truth
// besides the simulator itself.

import { truthHypothesis, HYPOTHESES, faultComponents, RECLAIM } from './plant.js';
import { SCHED } from './scheduler.js';
import { auditSchedule } from './constraints.js';

export function computeMetrics(ep) {
  const p = ep.plant, c = ep.ctrl, L = p.ledger, f = p.scn.fault;
  const truth = truthHypothesis(f);
  const ev = c.events;
  const id = ev.identified;
  const comps = faultComponents(f);
  const truthSet = comps.map(cc => truthHypothesis(cc));
  const onset = comps.length ? Math.min(...comps.map(cc => cc.onset)) : null;
  let outcome;
  if (f.type === 'none') outcome = ev.identified != null ? 'false-identification' : c.alarms.length === 0 ? 'quiet' : ['monitoring', 'resolved'].includes(c.mode) ? 'dismissed' : 'false-alarm';
  else if (!c.P.localize) outcome = c.alarms.some(a => a >= onset) ? 'alarm-only' : 'missed';
  else if (id == null) outcome = c.alarms.some(a => a >= onset) || ev.alarmAt != null ? 'uncertain' : 'missed';
  else if (comps.length > 1) outcome = truthSet.includes(id) ? 'correct' : 'incorrect';
  else outcome = id === truth ? 'correct' : 'incorrect';
  // Every hypothesis FABTRACE identified during the run, in order (multi-fault scoring).
  const identifiedAll = c.log.filter(l => l.kind === 'identify').map(l => l.data?.h).filter(Boolean);
  const truthIds = truthSet.filter(h => h >= 0).map(h => HYPOTHESES[h].id);
  const b = p.batches;
  const done = b.filter(x => x.status === 'done');
  const outs = p.outages;
  return {
    seed: p.scn.seed, policy: ep.policy, faultType: f.type, truth: truth >= 0 ? HYPOTHESES[truth].id : 'unmodelled',
    magnitude: f.magnitude ?? 0, noise: p.scn.noise.meter,
    outcome, identified: id != null ? HYPOTHESES[id].id : null,
    components: comps.length, profile: comps.map(cc => cc.profile || 'step').join('+') || null, truthIds,
    identifiedAll, componentsFound: truthIds.filter(x => identifiedAll.includes(x)).length,
    wrongIdentifications: identifiedAll.filter(x => !truthIds.includes(x)).length,
    detectDelay: onset != null ? (c.alarms.some(a => a >= onset) ? c.alarms.find(a => a >= onset) - onset : null) : null,
    falseAlarms: c.alarms.filter(a => onset == null || a < onset).length,
    localizeDelay: onset != null && id != null ? ev.identifiedAt - onset : null,
    clearedAt: p.fault.cleared,
    leakLoss: L.leak, excessDraw: L.toolExcess, avoidableLoss: L.leak + L.toolExcess,
    freshIn: L.freshIn, reclaimUsed: L.reclaimUsed, utilityShort: L.utilityShort, discharge: L.discharge,
    diagnosticWater: L.flushDiagnostic, // V2: flush after isolation step tests
    maintenanceWater: L.flushMaintenance,
    corrections: c.recoveries ? c.recoveries.length : 0,
    recoveryVerdicts: c.recoveries ? c.recoveries.map(r => r.status) : [],
    maintenanceMinutes: outs.filter(o => o.purpose !== 'test' && o.began != null).reduce((s, o) => s + o.duration + (o.flushMinutes || 0), 0),
    proposals: c.proposals ? c.proposals.length : 0,
    falseAlarmRun: f.type === 'none' ? c.alarms.length > 0 : c.alarms.some(a => a < onset),
    detected: onset != null ? c.alarms.some(a => a >= onset) : null,
    heldLots: b.filter(x => x.hold || (x.actualStart != null && x.actualStart > x.latest)).length,
    batchesTotal: b.length, batchesDone: done.length,
    scrapped: b.filter(x => x.status === 'scrapped').length,
    unfinished: b.filter(x => x.status === 'pending' || x.status === 'running').length,
    lateStarts: b.filter(x => x.actualStart != null && x.actualStart > x.latest).length,
    missedDeadlines: done.filter(x => x.finish > x.deadline).length,
    delayMinutes: b.reduce((s, x) => s + (x.actualStart != null ? Math.max(0, x.actualStart - x.planned) : 0), 0),
    experiments: c.experiments.length,
    rejectedActions: p.rejected.length,
    violations: auditSchedule(b, p.outages).length,
    balanceErrors: p.balanceErrors.length,
    runtimeMs: ep.runtimeMs,
    // ---- V4 (additive): allocation, throughput and inventory-adjusted water ----
    allocationMode: c.allocMode,
    ...allocationMetrics(p, c),
  };
}

/**
 * V4 allocation outcome. Tardiness counts every lot: a lot that never started is
 * charged from its latest start to the end of the shift plus the deferral
 * penalty, so postponing production can never look better than starting late.
 * Water is compared inventory-adjusted and per completed lot, so an arm cannot
 * look thriftier by leaving water in the tanks or by finishing fewer lots.
 */
export function allocationMetrics(p, c) {
  const L = p.ledger, b = p.batches, H = p.scn.horizon;
  const w = x => (x.locked ? SCHED.wHot : SCHED.wNormal);
  let weightedTardiness = 0, hotLate = 0, unstarted = 0;
  for (const x of b) {
    if (x.actualStart != null) {
      const late = Math.max(0, x.actualStart - x.latest);
      weightedTardiness += w(x) * late;
      if (x.locked && late > 0) hotLate++;
    } else {
      unstarted++;
      weightedTardiness += w(x) * (Math.max(0, H - x.latest) + SCHED.deferPenalty);
      if (x.locked) hotLate++;
    }
  }
  const completed = b.filter(x => x.status === 'done').length;
  const dUPW = p.V - p.scn.upwInitial, dRec = p.R - RECLAIM.initial;
  const netFresh = L.freshIn - dUPW - dRec;
  const st = c.planStats || { calls: 0, optimal: 0, exhausted: 0, maxGap: 0, maxMs: 0, totalMs: 0 };
  // PUB-style recycling rate: recycled water used / (recycled water used + fresh water consumed).
  const recyclingRate = L.reclaimUsed + L.freshIn > 0 ? L.reclaimUsed / (L.reclaimUsed + L.freshIn) : null;
  return {
    weightedTardiness, hotLateStarts: hotLate, unstartedLots: unstarted, lotsCompleted: completed,
    starvedLots: b.filter(x => x.status === 'scrapped').length,
    // A starved lot is unavoidable only if it started before any supply restriction began
    // (committed before the shortage was observable); otherwise holding it was possible.
    starvedPreventable: b.filter(x => x.status === 'scrapped' && x.actualStart >= firstRestriction(p.scn)).length,
    scrubberShortL: L.scrubberShort, scrubberShortUnavoidableL: L.scrubberShortUnavoidable,
    scrubberShortPreventableL: Math.max(0, L.scrubberShort - L.scrubberShortUnavoidable), scrubberShortMinutes: L.scrubberShortMinutes, coolingShortL: L.coolingShort,
    minUPW: L.minUPW, belowReserveMinutes: L.belowReserveMinutes,
    upwInventoryChange: dUPW, reclaimInventoryChange: dRec, netFresh,
    netFreshPerCompletedLot: completed ? netFresh / completed : null,
    reclaimOverflow: L.reclaimOverflow, reclaimUtilisation: L.reclaimIn > 0 ? L.reclaimUsed / L.reclaimIn : null,
    recyclingRate,
    plans: st.calls, plansOptimalWithinModel: st.optimal, plansSearchExhausted: st.exhausted, maxPlanGap: st.maxGap,
    planMaxMs: st.maxMs, planMeanMs: st.calls ? st.totalMs / st.calls : 0,
  };
}

function firstRestriction(scn) {
  const w = [scn.supply, ...(scn.supplyEvents || [])].filter(Boolean);
  return w.length ? Math.min(...w.map(x => x.start)) : Infinity;
}
