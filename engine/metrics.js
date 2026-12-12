// Outcome metrics, computed from the plant's ground-truth ledger and the
// controller's own event record. Evaluation code is the only consumer of truth
// besides the simulator itself.

import { truthHypothesis, HYPOTHESES, faultComponents } from './plant.js';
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
  };
}
