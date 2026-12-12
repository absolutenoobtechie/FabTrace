// The diagnostic controller. It receives only observations, the public schedule
// and public outage list — never the plant object, the scenario's fault, or any
// ground truth. Decision loop per minute:
//   observe → validate data → detect (CUSUM + calibration-drift guard)
//   → explain (Bayesian posterior over 11 hypotheses)
//   → if ambiguous, design an experiment → propose → (operator approves) → act
//   → re-explain → propose a corrective action, or abstain
//   → verify the effect of the correction from new measurements.
// Policies differ only in whether/how they experiment, so comparisons are fair.
//
// V2 additions (each can be switched off through `options` for ablation):
//   robust      single-minute spike rejection (Hampel-style) and clipped CUSUM input
//   learnNoise  meter noise learnt online from quiet periods (datasheet value = prior)
//   driftGuard  a slowly growing fault cannot hide inside the online calibration
//   horizons    experiment information scored at several look-ahead horizons
// plus an operator-approval workflow (approval: 'interactive') in which every
// consequential intervention is a proposal that a person approves or rejects.

import { NT, NZ, HYPOTHESES, TOOLS, ZONES, UPW, FRESH, UTILITY } from './plant.js';
import { posterior, baselinePrior, separation, signature, nonzeros } from './infer.js';
import { meterRow, tankRow, leakFactors, predictRows } from './model.js';
import { designExperiments, chooseExperiment, describe, candidateKey, DESIGN } from './design.js';
import { planRecovery } from './recover.js';
import { assessIntervention, DECISION } from './decision.js';
import { intermittentAnalysis, switchingIdentifiable, INTERMITTENT } from './intermittent.js';
import { computeAllocation, admission } from './allocate.js';
import { allocateFlows, planStarts } from './scheduler.js';
import { checkShift, checkReassign, checkPressure, checkIsolationTest } from './constraints.js';
import { cholesky, cholSolve, dot } from './linalg.js';

export const POLICIES = {
  active: { label: 'FABTRACE active', experiments: 'eig', pressure: true, localize: true, respond: true },
  passive: { label: 'Passive diagnosis', experiments: 'none', pressure: false, localize: true, respond: true },
  random: { label: 'Random feasible experiments', experiments: 'random', pressure: true, localize: true, respond: true },
  scheduleOnly: { label: 'Schedule-only active', experiments: 'eig', pressure: false, localize: true, respond: true },
  conventional: { label: 'Conventional alarm', experiments: 'none', pressure: false, localize: false, respond: true },
  unmonitored: { label: 'No FABTRACE (alarm ignored)', experiments: 'none', pressure: false, localize: false, respond: false },
  v1: { label: 'FABTRACE V1 engine settings', experiments: 'eig', pressure: true, localize: true, respond: true, options: 'v1' },
  // V3: the frozen V2 behaviour, kept as a fallback and as the "before" arm of the
  // V2-versus-V3 comparison. tests/v3.test.mjs checks it reproduces the V2 tag.
  v2: { label: 'FABTRACE V2 engine settings', experiments: 'eig', pressure: true, localize: true, respond: true, options: 'v2' },
  // V4: conventional baseline. A fixed district-metering-style step-test cycle
  // (isolate Z1, isolate Z3, trim Z2) with the same inference and safety checks,
  // no information-based ranking, no net-gain threshold and no schedule shifts.
  stepTest: { label: 'Conventional step test (fixed cycle)', experiments: 'rule', pressure: true, shifts: false, localize: true, respond: true },
};
/** V4: comparison arms that are not FABTRACE itself (for grouping in a frontend). */
export const BASELINE_POLICIES = ['passive', 'random', 'scheduleOnly', 'conventional', 'unmonitored', 'stepTest'];
/** V4 allocation modes. 'v3-rule' is the default and reproduces V3 exactly. 'oracle' is evaluation-only. */
export const ALLOCATION_MODES = ['v3-rule', 'optimized'];
// Evaluation-only ablations: lot-start plan only, flow priority fill only, and no
// admission control at all (lots start as scheduled; physics scraps starved lots).
export const ALLOCATION_ABLATIONS = ['plan-only', 'flows-only', 'no-admission'];

export const CTRL = {
  cusumK: 0.5, cusumH: 9, tankWindow: 20,
  identifyAt: 0.95, dismissAt: 0.95, minRows: 10,
  fitReject: 4.5, unresolvedAfter: 150, maxExperiments: 4, maxDelay: 40,
  designEvery: 3, verifyFor: 30, verifyMax: 90,
  cusumClip: 4,            // robust: one minute can add at most this much to the CUSUM statistic
  outlierK: 5,             // robust: spike threshold in noise standard deviations
  noisePriorRows: 30,      // learnNoise: the datasheet σ counts as this many pseudo-rows
  driftLimit: 0.05,        // driftGuard: Δ calibration must exceed 5 % of nominal draw …
  driftSigma: 4,           // … and 4 standard deviations of its uncertainty
  driftRefAt: 45,          // driftGuard: first reference calibration at this minute
  reproposeAfter: 30,      // minutes before a declined correction is proposed again
  verifyPrecision: 0.35,   // V3: a verdict needs sd(remaining) ≤ 35 % of the original size
  partialFraction: 0.25,   // verification: > 25 % of the original abnormal draw left = not verified
  // V3 lot-effect model (normal-operation variability between lots of the same tool)
  lotSdPrior: 0.012,       // prior guess of the lot-to-lot draw sd (fraction) before any lot is measured
  lotPriorWeight: 3,       // … worth this many lots
  lotSdMin: 0.003, lotSdMax: 0.08,
  lotSdQuantile: 0.8,      // use the 80 % upper credible bound of σ_lot (cautious when few lots were seen)
  lotRobustMargin: 3,      // lotRobust: excess "small" if its lower bound < 3 σ_lot × peak recipe draw
  lotRobustKeep: 0.5,      // … then P must stay ≥ 0.5 (and lead) with its most influential lot left out
  peakDraw: 16,            // L/min, highest recipe draw (public recipe data)
};

// V3 options (each can be switched off for ablation; all off = V2 behaviour):
//   lotEffects   hierarchical normal-operation model: every lot has its own random draw
//                factor around its tool's calibration; the lot-to-lot sd is learnt online
//   xcheckFix    meter-versus-tank check imputes missing minutes from the model instead
//                of scaling the window (V2 bias: see ENGINEERING_AUDIT_V3 RC-2)
//   lotRobust    a small tool excess (one that lot variability could produce) must not hinge
//                on a single lot: it must survive leaving its most influential lot out
//   intermittent when constant explanations misfit, on/off (Markov switching) explanations
//                are compared with them (engine/intermittent.js)
export const V3_FLAGS = { lotEffects: true, xcheckFix: true, intermittent: true, lotRobust: true, interventionCheck: true, verifyCheck: true };
export const V3_OFF = Object.fromEntries(Object.keys(V3_FLAGS).map(k => [k, false]));
export const DEFAULT_OPTIONS = { robust: true, learnNoise: true, driftGuard: true, horizons: DESIGN.horizons, ...V3_FLAGS };
export const V2_OPTIONS = { robust: true, learnNoise: true, driftGuard: true, horizons: DESIGN.horizons, ...V3_OFF };
export const V1_OPTIONS = { robust: false, learnNoise: false, driftGuard: false, horizons: [60], ...V3_OFF };

const NO_FLUSH = { zoneMinutes: 0, zoneRate: 0, toolMinutes: 0, toolRate: 0 };
const median3 = (a, b, c) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));

export class Controller {
  /**
   * @param cfg { policy, horizon, sensors: {meter, level, makeup}, policySeed,
   *              approval: 'auto'|'interactive', options, flush }
   * `sensors` are datasheet noise levels and `flush` the site's post-outage flush
   * procedure — both legitimate prior knowledge, not hidden truth.
   */
  constructor(cfg) {
    this.policy = cfg.policy || 'active';
    this.P = POLICIES[this.policy];
    if (!this.P) throw new Error(`unknown policy ${cfg.policy}`);
    this.opt = { ...(this.P.options === 'v1' ? V1_OPTIONS : this.P.options === 'v2' ? V2_OPTIONS : DEFAULT_OPTIONS), ...(cfg.options || {}) };
    this.approval = cfg.approval === 'interactive' ? 'interactive' : 'auto';
    this.flush = { ...NO_FLUSH, ...(cfg.flush || {}) };
    this.horizon = cfg.horizon;
    this.sensors = cfg.sensors;
    this.policySeed = cfg.policySeed ?? 0;
    this.rows = []; this.minuteRows = new Map(); this.levels = new Map(); this.makeups = new Map();
    this.tankNext = 0;
    this.base = baselinePrior(); this.baseFrom = 0; this.exclude = []; this.baseAdded = new Set();
    this.alarms = [];
    this.cusum = { pos: 0, neg: 0, posZero: 0, negZero: 0, z: 0 };
    this.cusumOn = true;
    this.mode = 'monitoring';
    this.alarm = null; this.post = null; this.postHistory = [];
    this.experiments = []; this.activeExp = null; this.delayUsed = 0; this.lastDesignT = -99; this.lastDesign = null;
    this.diagnosis = null; this.recovery = null; this.verify = null; this.recoveries = [];
    this.pressureCmds = []; this.meterGain = 1;
    this.held = new Map(); this.alloc = null;
    // V4 allocation mode (see ALLOCATION_MODES; the ablation modes are evaluation-only).
    this.allocMode = [...ALLOCATION_MODES, ...ALLOCATION_ABLATIONS].includes(cfg.allocation) ? cfg.allocation : 'v3-rule';
    this.plan = null; this.planStats = { calls: 0, optimal: 0, exhausted: 0, maxGap: 0, maxMs: 0, totalMs: 0 };
    this.lastPlanEvent = -999; this.stageAlert = { hard: false, cooling: false };
    this.stepIdx = 0;
    this.maxExp = this.opt.maxExperiments ?? CTRL.maxExperiments;
    this.log = []; this.decisions = [];
    this.feed = []; this.seq = 0;
    this.proposals = []; this.pending = null; this.propSeq = 0; this.declined = new Set(); this.reproposeAt = null;
    this.noiseAcc = { s: 0, n: 0 }; this.sensorStats = { dropouts: 0, outliers: 0, lastDropoutEvent: -999 };
    this.driftRef = null; this.driftRefNotBefore = CTRL.driftRefAt; this.incident = 0;
    this.supplyRestricted = false; this.lastCap = null;
    this.lotVar = { num: 0, den: 0, n: 0, done: new Set(), perTool: new Array(NT).fill(0), last: [], muStart: new Map() };
    this.events = { alarmAt: null, identifiedAt: null, identified: null, recoveryAt: null, resolvedAt: null, abstainedAt: null, dismissedAt: null };
  }

  // ------------------------------------------------------------------ events
  /** Structured, frontend-facing event. */
  emit(t, type, title, text, data = {}) {
    const ev = { seq: ++this.seq, t, type, title, text, data };
    this.feed.push(ev);
    return ev;
  }
  /** V1-style decision log entry, mirrored as a structured event. */
  note(t, kind, title, body, data, type) {
    this.log.push({ t, kind, title, body, data });
    this.emit(t, type || kind, title, body, data || {});
  }

  // ------------------------------------------------------------------ public-model helpers
  pressureAt = (z, tau) => {
    let v = 1;
    for (const c of this.pressureCmds) if (c.zone === z && tau >= c.from && tau < c.to) v = c.value;
    return v;
  };
  flushAt = tau => {
    let f = 0;
    for (const o of this.outages || []) {
      if (!o.flushMinutes) continue;
      const s = (o.began != null ? o.began : o.start) + o.duration;
      if (tau >= s && tau < s + o.flushMinutes) f += o.flushRate;
    }
    return f;
  };
  /** Meter noise σ in use: the datasheet value, or the online estimate (V2). */
  sigmaMeter() {
    const s0 = this.sensors.meter;
    if (!this.opt.learnNoise) return s0;
    const nu = CTRL.noisePriorRows;
    const v = (nu * s0 * s0 + this.noiseAcc.s) / (nu + this.noiseAcc.n);
    return Math.sqrt(Math.min(9 * s0 * s0, Math.max(0.25 * s0 * s0, v)));
  }
  pinv() {
    if (!this.basePinv) {
      const L = cholesky(this.base.P);
      this.basePinv = Array.from({ length: NT }, (_, i) => cholSolve(L, Float64Array.from({ length: NT }, (_, j) => (i === j ? 1 : 0))));
    }
    return this.basePinv;
  }
  aPa(A) { const Pi = this.pinv(); return dot(A, Float64Array.from(Pi.map(r => dot(r, A)))); }

  // ------------------------------------------------------------------ main loop
  decide(obs, schedule, outages) {
    const t = obs.t;
    this.schedule = schedule; this.outages = outages; this.t = t;
    const isolatedAt = (z, tau) => {
      if (tau === t) return obs.zones ? obs.zones[z].state === 'isolated' : ZONES[z].tools.every(i => obs.tools[i].state === 'isolated');
      return outages.some(o => o.kind === 'zone' && o.target === z && o.ended == null &&
        (o.began != null ? tau >= o.began && tau < o.began + o.duration : tau >= o.start && tau < o.start + o.duration));
    };
    this.isolatedAt = isolatedAt;
    const actions = [];

    // ---- pending proposal housekeeping ----
    if (this.pending && t >= this.pending.expiresAt) this.expireProposal(t);

    // ---- record and validate evidence ----
    this.levels.set(t, obs.level); this.makeups.set(t, obs.makeup);
    const lf = leakFactors(this.pressureAt, isolatedAt, t);
    const row = meterRow(obs, schedule, lf, this.sigmaMeter() / this.meterGain, this.meterGain);
    this.minuteRows.set(t, row);
    // V3: remember the calibration in force when each lot starts (predictive lot-variance estimate).
    if (this.opt.lotEffects) for (let i = 0; i < NT; i++) if (row.batch[i] >= 0 && !this.lotVar.muStart.has(row.batch[i])) this.lotVar.muStart.set(row.batch[i], Float64Array.from(this.base.mu));
    if (row.missing) {
      this.sensorStats.dropouts++;
      if (t - this.sensorStats.lastDropoutEvent >= 30) {
        this.sensorStats.lastDropoutEvent = t;
        this.emit(t, 'sensor.dropout', 'Meter reading missing', `The shared meter returned no reading at ${t} min (${this.sensorStats.dropouts} missing so far). Missing minutes are skipped, never filled in; tank-balance checks are unaffected.`, { count: this.sensorStats.dropouts });
      }
    } else {
      this.rows.push(row);
      if (this.opt.robust) this.checkOutlier(t);
    }
    if (t === 0) this.tankNext = 0;
    if (t - this.tankNext === CTRL.tankWindow) {
      const tr = tankRow(this.tankNext, t, this.levels, this.makeups, this.minuteRows, this.sensors.level, this.sensors.makeup);
      this.rows.push(tr); this.tankNext = t + 1;
    }

    // ---- supply awareness ----
    const restricted = obs.supplyCap < FRESH.nominalCap - 1e-9;
    if (restricted !== this.supplyRestricted || (restricted && this.lastCap != null && Math.abs(obs.supplyCap - this.lastCap) > 1e-9)) {
      this.supplyRestricted = restricted;
      this.note(t, 'supply', restricted ? 'Supply restriction' : 'Supply restored',
        restricted ? `Fresh-water allowance is ${obs.supplyCap.toFixed(0)} L/min. UPW production is capped at ${Math.min(UPW.productCap, obs.supplyCap * UPW.recovery).toFixed(0)} L/min. A falling tank now reflects supply, not consumption; the meter residual is what separates the two.`
          : `Fresh-water allowance back to ${obs.supplyCap.toFixed(0)} L/min.`, { cap: obs.supplyCap }, restricted ? 'supply.restricted' : 'supply.restored');
    }
    this.lastCap = obs.supplyCap;

    // ---- baseline: online calibration of per-tool draws from rows judged normal ----
    // Rows enter with a lag so that the detector's innovations are not absorbed.
    if (this.cusumOn) this.absorbBaseline(t - 3);
    if (this.cusumOn && this.opt.lotEffects) this.updateLotVariance(t);
    if (this.cusumOn && this.opt.driftGuard) this.driftCheck(t, actions);

    // ---- detection ----
    if (this.cusumOn && !row.missing) this.updateCusum(row, t, actions);

    // ---- diagnosis ----
    if (['investigating', 'unresolved', 'inconsistent'].includes(this.mode) && this.P.localize) this.investigate(t, actions);

    // ---- corrective-action follow-up ----
    if (this.mode === 'awaiting-approval' && !this.pending && this.diagnosis) this.proposeCorrection(t, actions);
    if (this.mode === 'declined' && t >= this.reproposeAt) this.proposeCorrection(t, actions);
    if (this.mode === 'deferred' && t >= this.reproposeAt && !this.pending) this.proposeCorrection(t, actions);
    if (this.mode === 'recovering') this.followRecovery(t, outages);
    if (this.mode === 'verifying' && t >= this.verify.until) this.concludeVerification(t, actions);
    if (this.mode === 'mitigated' && t % 15 === 0 && this.diagnosis && !this.pending) {
      const plan = planRecovery(HYPOTHESES[this.diagnosis.h], this.diagnosis.theta, schedule, outages, t, this.horizon, this.flush);
      if (plan.kind === 'repair') this.proposeCorrection(t, actions, plan);
    }

    // ---- experiment bookkeeping ----
    if (this.activeExp && t >= this.activeExp.windowEnd) this.closeExperiment(t);

    // ---- resource management: admission + allocation (same for every policy) ----
    // Holding a lot so it is never run short is protective, not consequential: it
    // never changes a recipe and only defers a start. It is automatic but logged.
    const recent = this.rows.filter(r => r.kind === 'm' && r.t > t - 10);
    const unexplained = Math.max(0, recent.reduce((s, r) => s + r.r, 0) / Math.max(1, recent.length));
    this.unexplainedNow = recent.length ? recent.reduce((s, r) => s + r.r - dot(r.A, this.base.mu), 0) / recent.length : 0;
    const adm3 = admission(obs, schedule, t, unexplained);
    const restrictedNow = obs.supplyCap < FRESH.nominalCap - 1e-9;
    // V4 dormancy: the optimized mode acts only while a shortage is active (supply
    // restricted, or the V3 rule itself would hold a lot). Otherwise the V3 result is used as is.
    let adm = adm3;
    const usePlan = this.allocMode === 'optimized' || this.allocMode === 'plan-only';
    const useFlows = this.allocMode === 'optimized' || this.allocMode === 'flows-only';
    if (usePlan && (restrictedNow || adm3.held.length > 0)) adm = this.planAdmission(obs, schedule, t, unexplained);
    else if (this.allocMode === 'no-admission') adm = { admitted: schedule.filter(b => b.status === 'pending' && b.start <= t + 1).map(b => b.id), held: [] };
    const heldNow = new Map(adm.held.map(h => [h.id, h]));
    for (const [id, h] of heldNow) if (!this.held.has(id)) {
      actions.push({ type: 'hold', id, hold: true });
      if (h.planned) this.note(t, 'allocation', `Hold ${h.lot}`, h.deferred
        ? `No start for ${h.lot} inside the next ${h.horizon} min keeps the UPW tank above its ${UPW.reserve} L reserve with production at ${h.prodCap.toFixed(0)} L/min. The lot waits and is never run short of water; its lateness is counted.`
        : `The allocation plan starts ${h.lot} at minute ${h.plannedStart} instead of ${h.scheduledStart}${h.ahead.length ? `, so that ${h.ahead.join(', ')} can start first` : ''}. Every lot in the plan keeps the UPW tank above its ${UPW.reserve} L reserve.`, { lot: h.lot, batch: id, plannedStart: h.plannedStart, deferred: h.deferred }, 'allocation.hold');
      else this.note(t, 'allocation', `Hold ${h.lot}`, `Starting ${h.lot} now would take the UPW tank to ${Math.max(0, h.projectedMin).toFixed(0)} L, below the ${UPW.reserve} L reserve, with production capped at ${h.prodCap.toFixed(0)} L/min. The lot waits; it is never run short of water.`, { lot: h.lot, batch: id }, 'allocation.hold');
    }
    for (const [id] of this.held) if (!heldNow.has(id)) {
      const b = schedule.find(x => x.id === id);
      if (b && b.status === 'pending') {
        actions.push({ type: 'hold', id, hold: false });
        this.emit(t, 'allocation.release', `Release ${b.lot}`, `Inventory now covers ${b.lot}; it may start.`, { lot: b.lot, batch: id });
      }
    }
    for (const [id] of this.held) if (heldNow.has(id)) {
      const b = schedule.find(x => x.id === id);
      if (b && t === b.latest) this.note(t, 'infeasible', `${b.lot} past latest start`, `Supply cannot cover this lot and the running work by its latest start (${b.latest} min). It will start late when inventory allows; its deadline is at risk. This is reported, not hidden.`, { lot: b.lot, batch: id }, 'allocation.infeasible');
    }
    this.held = heldNow;
    const nominalNext = predictRows(schedule, t + 1, t + 1, null, this.pressureAt, isolatedAt, 1, null, this.flushAt)[0];
    const nextDraw = (nominalNext ? nominalNext.y0 : 0) + unexplained;
    this.alloc = useFlows && restrictedNow ? allocateFlows(obs, nextDraw) : computeAllocation(obs, nextDraw);
    if (this.alloc.stages) this.stageEvents(t, this.alloc);
    else if (this.stageAlert.hard || this.stageAlert.cooling) this.stageAlert = { hard: false, cooling: false };

    this.decisions.push(actions.map(a => JSON.stringify(a)).join('|') + `#${this.mode}`);
    return { actions, alloc: this.alloc };
  }

  // ------------------------------------------------------------------ data validation
  // ------------------------------------------------------------------ V4 allocation
  /** Lots due now are admitted or held according to the rolling-horizon plan (engine/scheduler.js). */
  planAdmission(obs, schedule, t, unexplained) {
    const due = schedule.filter(b => b.status === 'pending' && b.start <= t + 1);
    if (!due.length) return { admitted: [], held: [] };
    // UPW production available to the plan: fresh supply left after the scrubber
    // minimum that reclaim cannot cover (persistence forecast of the current cap).
    const scrubFresh = Math.max(0, UTILITY.scrubberMin - Math.max(0, obs.reclaimLevel));
    const prodCap = Math.min(UPW.productCap, Math.max(0, obs.supplyCap - scrubFresh) * UPW.recovery);
    const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
    const plan = planStarts({ obs, schedule, t, extraDraw: unexplained, prodCap });
    const ms = (typeof performance !== 'undefined' ? performance : Date).now() - t0;
    const st = this.planStats;
    st.calls++; st.totalMs += ms; st.maxMs = Math.max(st.maxMs, ms);
    if (plan.optimalWithinModel) st.optimal++;
    if (plan.decoderSearchExhausted) st.exhausted++;
    if (plan.gap != null) st.maxGap = Math.max(st.maxGap, plan.gap);
    this.plan = plan;
    const byId = new Map(plan.lots.map(l => [l.id, l]));
    const held = [], admitted = [];
    for (const b of due) {
      const l = byId.get(b.id);
      if (l && !l.deferred && l.plannedStart <= t + 1) { admitted.push(b.id); continue; }
      const ahead = plan.lots.filter(x => x.id !== b.id && !x.deferred && x.plannedStart <= (l?.plannedStart ?? Infinity) && x.plannedStart >= t + 1).map(x => x.lot);
      held.push({ id: b.id, lot: b.lot, planned: true, deferred: !l || l.deferred, plannedStart: l?.plannedStart ?? null, scheduledStart: b.start,
        horizon: plan.horizonMin, prodCap, ahead, projectedMin: null });
    }
    if (held.length && t - this.lastPlanEvent >= 15) {
      this.lastPlanEvent = t;
      const late = plan.lots.filter(l => !l.deferred && l.tardinessMin > 0).length, deferred = plan.lots.filter(l => l.deferred).length;
      const cert = !plan.baseFeasible ? 'No feasible plan exists in the planning model: the running work alone already takes the UPW tank below its reserve, so lots wait and no optimality claim is made.'
        : plan.optimalWithinModel ? 'This plan meets a lower bound that holds for every feasible plan of the planning model, so it is optimal within that model.'
        : plan.lowerBound <= 1e-9 ? 'Best plan found. With this many lots competing, the lower bound is not informative, so no optimality claim is made.'
        : `Best plan found; it is at most ${plan.gap.toFixed(1)} weighted minutes worse than the best possible plan of the planning model.`;
      this.emit(t, 'allocation.plan', 'Shortage plan for lot starts', `UPW production is limited to ${prodCap.toFixed(0)} L/min. Over the next ${plan.horizonMin} min, ${plan.lots.length} lot(s) compete for water: ${late} start late and ${deferred} wait beyond the window. Hot lots count ten times. ${cert} The forecast assumes the current supply cap persists.`,
        { objective: plan.objective, lowerBound: plan.lowerBound, gap: plan.gap, optimalWithinModel: plan.optimalWithinModel, baseFeasible: plan.baseFeasible, edfObjective: plan.edfObjective, lots: plan.lots });
    }
    return { admitted, held };
  }

  stageEvents(t, a) {
    const hard = a.stages.find(x => x.hard && !x.met), cool = a.stages.find(x => x.id === 'cooling' && !x.met);
    if (hard && !this.stageAlert.hard) this.note(t, 'allocation', 'Scrubber minimum cannot be met', `Fresh supply (${(a.utilFromFresh + a.product / UPW.recovery).toFixed(1)} L/min usable) plus reliably available reclaim cannot guarantee the ${UTILITY.scrubberMin} L/min scrubber minimum (guaranteed ${(hard.guaranteedLpm ?? hard.allocatedLpm).toFixed(1)} L/min). All of it goes to the scrubbers first. This is a supply shortfall that no allocation can remove; it is reported, not hidden.`, { stage: hard.id, allocatedLpm: hard.allocatedLpm, guaranteedLpm: hard.guaranteedLpm, minLpm: hard.minLpm, unavoidable: true }, 'allocation.stage-infeasible');
    if (cool && !this.stageAlert.cooling) this.emit(t, 'allocation.stage-short', 'Cooling make-up reduced', `Cooling-tower make-up gets ${cool.allocatedLpm.toFixed(1)} of ${cool.minLpm} L/min: scrubbers and UPW for production come first while supply is restricted.`, { stage: 'cooling', allocatedLpm: cool.allocatedLpm, minLpm: cool.minLpm, unavoidable: false });
    this.stageAlert = { hard: !!hard, cooling: !!cool };
  }

  /** Hampel-style check of the previous minute: an isolated spike is excluded from evidence. */
  checkOutlier(t) {
    const r2 = this.minuteRows.get(t - 2), r1 = this.minuteRows.get(t - 1), r0 = this.minuteRows.get(t);
    if (!r2 || !r1 || !r0 || r2.missing || r1.missing || r0.missing || r2.outlier || r1.outlier) return;
    const mu = this.base.mu, e = r => r.r - dot(r.A, mu);
    const e2 = e(r2), e1 = e(r1), e0 = e(r0);
    const lim = CTRL.outlierK * this.sigmaMeter() / this.meterGain;
    const dev = e1 - median3(e2, e1, e0);
    if (Math.abs(dev) > lim && Math.abs(e1 - e2) > lim && Math.abs(e1 - e0) > lim && Math.sign(e1 - e2) === Math.sign(e1 - e0)) {
      r1.outlier = true;
      const k = this.rows.indexOf(r1); if (k >= 0) this.rows.splice(k, 1);
      this.sensorStats.outliers++;
      this.emit(t, 'sensor.outlier', 'Meter spike rejected', `The reading at ${t - 1} min jumped ${dev.toFixed(1)} L/min away from both neighbours and came back. A real fault persists; a one-minute spike is treated as a sensor glitch and left out of the evidence.`, { minute: t - 1, size: dev });
    }
  }

  isExcluded(tau) { return this.exclude.some(([a, b]) => tau >= a && tau < b); }

  absorbBaseline(upTo) {
    let changed = false;
    for (let k = this.rows.length - 1; k >= 0; k--) {
      const r = this.rows[k];
      if (r.t > upTo) continue;
      if (this.baseAdded.has(r)) break;
      if (r.t < this.baseFrom || this.isExcluded(r.kind === 'm' ? r.t : r.ws)) { this.baseAdded.add(r); continue; }
      this.baseAdded.add(r); changed = true;
      if (this.opt.learnNoise && r.kind === 'm' && r.t >= 10) {
        const s0 = this.sensors.meter / this.meterGain;
        const e = r.r - dot(r.A, this.base.mu);
        this.noiseAcc.s += Math.min(e * e, 25 * s0 * s0) - this.aPa(r.A);
        this.noiseAcc.n++;
      }
      const w = 1 / r.sigma;
      this.baseAcc ??= { P: baselinePrior().P, b: new Float64Array(NT) };
      for (let i = 0; i < NT; i++) {
        const ai = r.A[i] * w; if (!ai) continue;
        this.baseAcc.b[i] += ai * r.r * w;
        for (let j = 0; j < NT; j++) this.baseAcc.P[i][j] += ai * r.A[j] * w;
      }
    }
    if (changed) {
      const L = cholesky(this.baseAcc.P);
      this.base = { mu: cholSolve(L, this.baseAcc.b), P: this.baseAcc.P.map(r => Float64Array.from(r)) };
      this.basePinv = null;
    }
  }

  rebuildBaseline(before) {
    this.baseAcc = { P: baselinePrior().P, b: new Float64Array(NT) };
    this.baseAdded = new Set();
    const keep = this.rows.filter(r => (r.kind === 'm' ? r.t : r.we) < before);
    for (const r of keep) {
      this.baseAdded.add(r);
      if (r.t < this.baseFrom || this.isExcluded(r.kind === 'm' ? r.t : r.ws)) continue;
      const w = 1 / r.sigma;
      for (let i = 0; i < NT; i++) { const ai = r.A[i] * w; if (!ai) continue; this.baseAcc.b[i] += ai * r.r * w; for (let j = 0; j < NT; j++) this.baseAcc.P[i][j] += ai * r.A[j] * w; }
    }
    for (const r of this.rows) if (!keep.includes(r)) this.baseAdded.add(r);
    const L = cholesky(this.baseAcc.P);
    this.base = { mu: cholSolve(L, this.baseAcc.b), P: this.baseAcc.P.map(r => Float64Array.from(r)) };
    this.basePinv = null;
  }

  // ------------------------------------------------------------------ detection
  /**
   * Calibration-drift guard. Online calibration should learn small, fixed per-tool
   * draw differences. A fault that grows slowly can instead be learnt as
   * "calibration" and never trip CUSUM. We keep a reference calibration and raise
   * an alarm if a tool's learnt draw moves away from it by more than both 5 % and
   * 4 standard deviations.
   */
  driftCheck(t, actions) {
    if (this.mode !== 'monitoring') return;
    const Pi = this.pinv();
    if (!this.driftRef) {
      if (t >= this.driftRefNotBefore && !this.alarm) this.driftRef = { t: t - 3, mu: Float64Array.from(this.base.mu), v: Pi.map((r, i) => r[i]) };
      return;
    }
    if (t % 5) return;
    let worst = null;
    for (let i = 0; i < NT; i++) {
      const d = this.base.mu[i] - this.driftRef.mu[i];
      const sd = Math.sqrt(Pi[i][i] + this.driftRef.v[i]);
      if (Math.abs(d) > Math.max(CTRL.driftLimit, CTRL.driftSigma * sd) && (!worst || Math.abs(d) / sd > worst.z)) worst = { i, d, z: Math.abs(d) / sd };
    }
    if (!worst) return;
    const tau = Math.max(this.baseFrom, this.driftRef.t);
    this.raiseAlarm(t, tau, worst.d > 0 ? 'above' : 'below', actions, {
      source: 'drift', winStart: tau,
      text: `The learnt draw of ${TOOLS[worst.i].name} has moved ${(worst.d * 100).toFixed(1)} % from its reference (taken at ${this.driftRef.t} min), ${worst.z.toFixed(1)}σ beyond what calibration noise allows. A slowly developing fault can look like calibration; FABTRACE re-examines everything since the reference was taken.`,
    });
  }

  updateCusum(row, t, actions) {
    const mu = this.base.mu;
    const pred = dot(row.A, mu);
    const v = row.sigma * row.sigma + this.aPa(row.A);
    let z = (row.r - pred) / Math.sqrt(v);
    if (this.opt.robust) z = Math.max(-CTRL.cusumClip, Math.min(CTRL.cusumClip, z));
    const c = this.cusum;
    c.z = z;
    c.pos = Math.max(0, c.pos + z - CTRL.cusumK); if (c.pos === 0) c.posZero = t + 1;
    c.neg = Math.max(0, c.neg - z - CTRL.cusumK); if (c.neg === 0) c.negZero = t + 1;
    if (c.pos > CTRL.cusumH || c.neg > CTRL.cusumH) {
      const tau = c.pos > CTRL.cusumH ? c.posZero : c.negZero;
      const dir = c.pos > CTRL.cusumH ? 'above' : 'below';
      this.raiseAlarm(t, tau, dir, actions, { source: 'cusum' });
    }
  }

  raiseAlarm(t, tau, dir, actions, { source, text, winStart } = {}) {
    const mu = this.base.mu;
    const recent = this.rows.filter(r => r.kind === 'm' && r.t >= tau);
    const exc = recent.reduce((s, r) => s + r.r - dot(r.A, mu), 0) / Math.max(1, recent.length);
    if (this.mode === 'verifying') {
      // A renewed alarm during verification means the fix failed only if the
      // diagnosed excess is still there. A deviation in the opposite direction
      // (readings now BELOW expectation) with the excess gone is a new incident,
      // not a failed correction.
      const est = this.verify.estimate();
      const theta0 = this.verify.theta0;
      const removed = est && est.value <= Math.max(CTRL.partialFraction * theta0, 2 * est.sd);
      const rec = this.recoveries[this.recoveries.length - 1];
      const precise = !this.opt.verifyCheck || (est && est.sd <= CTRL.verifyPrecision * Math.abs(theta0));
      if (this.opt.verifyCheck && dir === 'above' && est && removed && precise) {
        // V3: the renewed deviation is not the diagnosed source (its signature has gone):
        // the fix is verified and the deviation is investigated as a new incident.
        if (rec) { rec.after = est.value; rec.afterSd = est.sd; }
        const txt = `Re-measured abnormal draw: ${est.value.toFixed(2)} ± ${est.sd.toFixed(2)} L/min (was ${theta0.toFixed(2)} L/min before the action).`;
        this.closeRecoveryRecord(t, 'verified', txt);
        this.note(t, 'verify', 'Recovery verified', `${txt} A new deviation (mean ${exc.toFixed(2)} L/min since ${tau} min) does not match the repaired source and is investigated as a new incident.`, { recovery: rec?.id, before: theta0, after: est.value, sd: est.sd }, 'recovery.verified');
      } else if (this.opt.verifyCheck && dir === 'above' && (!est || !precise)) {
        if (rec && est) { rec.after = est.value; rec.afterSd = est.sd; }
        if (rec?.verification) rec.verification.reason = 'insufficient-data';
        this.closeRecoveryRecord(t, 'unverified', 'A new deviation appeared before there was enough data to judge the fix.');
        this.note(t, 'verify', 'Recovery not verifiable (insufficient data)', `Readings rose above expectation (mean ${exc.toFixed(2)} L/min since ${tau} min) before the fix could be judged${est ? `: remaining ${est.value.toFixed(2)} ± ${est.sd.toFixed(2)} L/min against ${theta0.toFixed(2)} L/min before` : ''}. Reported as unverified; the deviation is investigated, and the repaired source stays a candidate.`, { recovery: rec?.id, before: theta0, after: est?.value ?? null, sd: est?.sd ?? null, reason: 'insufficient-data' }, 'recovery.unverified');
      } else if (this.opt.verifyCheck && dir === 'above' && est.value < 0.75 * theta0) {
        if (rec) { rec.after = est.value; rec.afterSd = est.sd; }
        this.closeRecoveryRecord(t, 'partial', `Re-measured abnormal draw: ${est.value.toFixed(2)} ± ${est.sd.toFixed(2)} L/min (was ${theta0.toFixed(2)} L/min before the action).`);
        this.note(t, 'reopen', 'Partial recovery', `Readings are again above expectation; ${est.value.toFixed(2)} ± ${est.sd.toFixed(2)} L/min of the ${theta0.toFixed(2)} L/min remains. Investigation reopened.`, { recovery: rec?.id, before: theta0, after: est.value, sd: est.sd }, 'recovery.partial');
      } else if (dir === 'below' && removed) {
        if (rec) { rec.after = est.value; rec.afterSd = est.sd; }
        const txt = `Re-measured abnormal draw: ${est.value.toFixed(2)} ± ${est.sd.toFixed(2)} L/min (was ${theta0.toFixed(2)} L/min before the action).`;
        this.closeRecoveryRecord(t, 'verified', txt);
        this.note(t, 'verify', 'Recovery verified', `${txt} Readings then fell below expectation (mean ${exc.toFixed(2)} L/min since ${tau} min): treated as a separate deviation and investigated as a new incident.`, { recovery: rec?.id, before: theta0, after: est.value, sd: est.sd }, 'recovery.verified');
      } else {
        if (rec && est) { rec.after = est.value; rec.afterSd = est.sd; }
        this.closeRecoveryRecord(t, 'failed', `Readings are again ${dir} expectation after the correction.`);
        this.note(t, 'reopen', 'Anomaly persists after recovery', `Readings are again ${dir} expectation (mean ${exc.toFixed(2)} L/min since ${tau} min). The action did not remove the cause; investigation reopened.`, { tau, excess: exc }, 'recovery.failed');
      }
      this.events.resolvedAt = null;
    }
    const ws = winStart ?? Math.max(this.baseFrom, tau - 20);
    this.incident++;
    this.alarm = { t, tau, dir, excess: exc, winStart: ws, source, incident: this.incident };
    this.alarms.push(t);
    this.events.alarmAt ??= t;
    this.exclude.push([ws, Infinity]);
    this.rebuildBaseline(ws);
    this.cusum.pos = this.cusum.neg = 0;
    this.cusumOn = false;
    this.declined = new Set(); this.delayUsed = 0;
    this.note(t, 'detect', 'Anomaly detected', text || `Shared meter reads ${dir} the schedule-based expectation by ${Math.abs(exc).toFixed(2)} L/min on average since ${tau} min (CUSUM statistic crossed ${CTRL.cusumH}). Detection says something is wrong — not where.`, { tau, excess: exc, dir, source }, 'anomaly.detected');
    if (this.P.localize) { this.mode = 'investigating'; this.investigate(t, actions); }
    else if (this.P.respond) {
      this.mode = 'alarm';
      for (let z = 0; z < NZ; z++) {
        const a = { type: 'pressure', zone: z, value: 0.95, from: t + 1, to: Infinity, purpose: 'recovery' };
        actions.push(a); this.pressureCmds.push(a);
      }
      this.note(t, 'recover', 'Blanket response', 'Conventional policy: all zones lowered to 95% pressure and an inspection requested. No attempt is made to localise the source.', {}, 'correction.started');
      this.events.recoveryAt = t;
    } else {
      this.mode = 'alarm';
      this.note(t, 'recover', 'Alarm not acted on', 'Counterfactual policy: the alarm is raised but nobody acts on it. This run measures what happens without FABTRACE.', {}, 'correction.none');
    }
  }

  windowRows() { return this.windowModel().rows; }

  /**
   * Evidence rows of the current investigation and the prior of the nuisance draw
   * factors. V2: six per-tool calibration factors. V3 (lotEffects): six per-tool
   * factors plus one random effect per lot that appears in the window, so the
   * extended rows carry a column per lot (see extendRows).
   */
  windowModel() {
    const s = this.alarm.winStart;
    const key = `${this.t}|${s}|${this.rows.length}|${this.meterGain}|${this.lotVar.n}`;
    if (this._wm && this._wm.key === key && this._wm.baseRef === this.base) return this._wm;
    const rows = this.rows.filter(r => (r.kind === 'm' ? r.t >= s : r.ws >= s - 1));
    if (this.opt.learnNoise) { const sig = this.sigmaMeter() / this.meterGain; for (const r of rows) if (r.kind === 'm') r.sigma = sig; }
    this._wm = this.opt.lotEffects ? { key, baseRef: this.base, ...this.extendRows(rows) } : { key, baseRef: this.base, rows, base: this.base };
    return this._wm;
  }

  // ------------------------------------------------------------------ V3: lot-to-lot variability
  /** Current estimate of the lot-to-lot draw sd (fraction of nominal draw). */
  lotSd() {
    const L = this.lotVar, s0 = CTRL.lotSdPrior, n0 = CTRL.lotPriorWeight;
    const v = (n0 * s0 * s0 + L.num) / (n0 + L.den);
    // Upper credible bound: σ̂² · ν / χ²_ν(1 − q), with ν = prior weight + lots measured
    // (Wilson–Hilferty approximation of the χ² quantile). With few lots the bound is
    // wide, so FABTRACE is cautious about calling small deviations faults; it converges
    // to the estimate as lots accumulate.
    const nu = n0 + L.n, z = 0.8416; // z for q = 0.8
    const c = 2 / (9 * nu);
    const chi = nu * Math.pow(1 - c - z * Math.sqrt(c), 3);
    const vu = v * nu / Math.max(1e-6, chi);
    return Math.sqrt(Math.min(CTRL.lotSdMax ** 2, Math.max(CTRL.lotSdMin ** 2, vu)));
  }

  /**
   * Method-of-moments estimate of the lot-to-lot variance from completed lots that
   * ran entirely in quiet (non-excluded) time. For lot ℓ on tool i,
   *   d̂ = Σ A e / Σ A²,   e = residual after the calibration in force when ℓ started
   *   (predictive: the lot has not yet been absorbed into that calibration),
   *   E[d̂²] ≈ σ_lot² (1 + 1/n_i + Σ_j c_j²) + σ²/Σ A²,
   * where n_i is the number of earlier lots behind the tool's calibration and c_j the
   * overlap of a concurrent lot j with ℓ (twin tools that always run together have
   * c ≈ 1, so their shared deviation is not double-counted).
   * Uses only public MES data and the meter; no hidden information.
   */
  updateLotVariance(t) {
    const L = this.lotVar;
    for (const b of this.schedule) {
      if (b.status !== 'done' || L.done.has(b.id) || b.finish > t - 3) continue;
      // A lot inside a still-open exclusion (an alarm not yet resolved) is deferred: if the
      // alarm is dismissed its exclusion collapses and the lot becomes usable evidence.
      let bad = b.actualStart < this.baseFrom, open = false;
      for (let k = b.actualStart; k < b.finish && !bad; k++) if (this.isExcluded(k)) { if (this.exclude.some(([a, e]) => e === Infinity && k >= a)) open = true; else bad = true; }
      if (open) continue;
      L.done.add(b.id);
      if (bad) continue;
      const i = b.tool, mu = L.muStart.get(b.id) || this.base.mu;
      let sAe = 0, sAA = 0, n = 0;
      const cross = new Map();
      for (let k = b.actualStart; k < b.finish; k++) {
        const row = this.minuteRows.get(k);
        if (!row || row.missing || row.outlier || row.batch?.[i] !== b.id) continue;
        const a = row.A[i]; if (!a) continue;
        const e = row.r - dot(row.A, mu);
        sAe += a * e; sAA += a * a; n++;
        for (let j = 0; j < NT; j++) if (j !== i && row.A[j]) cross.set(row.batch[j], (cross.get(row.batch[j]) || 0) + a * row.A[j]);
      }
      const prior = L.perTool[i]++;
      if (n < 0.7 * b.duration || sAA <= 0 || prior < 1) continue;
      const d = sAe / sAA;
      const sig = this.sigmaMeter() / this.meterGain;
      const v = sig * sig / sAA;
      let c2 = 0; for (const c of cross.values()) c2 += (c / sAA) ** 2;
      L.num += d * d - v; L.den += 1 + 1 / prior + c2; L.n++;
      L.last.push({ lot: b.lot, tool: i, factor: d, t: b.finish });
      if (L.last.length > 12) L.last.shift();
    }
  }

  /**
   * Extend evidence rows with one column per lot (random effect, prior N(0, σ_lot²)).
   * The tool block of the prior is the learnt calibration, widened by the uncertainty
   * of a tool's mean when only a few lots have been seen (σ_lot² / lots seen).
   */
  extendRows(rows) {
    const cols = new Map();
    const minutes = r => (r.kind === 'm' ? [r] : r.sub || []);
    for (const r of rows) for (const m of minutes(r)) for (let i = 0; i < NT; i++) if (m.A[i] && m.batch && !cols.has(m.batch[i])) cols.set(m.batch[i], NT + cols.size);
    const D = NT + cols.size;
    const ext = rows.map(r => {
      const A = new Float64Array(D);
      for (let i = 0; i < NT; i++) A[i] = r.A[i];
      for (const m of minutes(r)) for (let i = 0; i < NT; i++) if (m.A[i] && m.batch) A[cols.get(m.batch[i])] += m.A[i];
      return { ...r, A, nz: nonzeros(A) };
    });
    const s2 = this.lotSd() ** 2;
    const Pi = this.pinv();
    const S = Pi.map((row, i) => Float64Array.from(row, (v, j) => v + (i === j ? s2 / Math.max(1, this.lotVar.perTool[i]) : 0)));
    const Ls = cholesky(S);
    const P = Array.from({ length: D }, () => new Float64Array(D));
    for (let j = 0; j < NT; j++) { const col = cholSolve(Ls, Float64Array.from({ length: NT }, (_, k) => (k === j ? 1 : 0))); for (let i = 0; i < NT; i++) P[i][j] = col[i]; }
    for (let k = NT; k < D; k++) P[k][k] = 1 / s2;
    const mu = new Float64Array(D); for (let i = 0; i < NT; i++) mu[i] = this.base.mu[i];
    return { rows: ext, base: { mu, P }, lotColumns: cols.size, lotSd: Math.sqrt(s2) };
  }

  /**
   * Per-tool precision of the draw factors for experiment design: the posterior
   * tool block after the window (marginalising current lot effects), widened by
   * σ_lot² because future rows belong mostly to lots not yet started.
   */
  designPrecision(post) {
    const D = post.K.length;
    if (D === NT) return post.K;
    const S = Array.from({ length: NT }, () => new Float64Array(NT));
    for (let j = 0; j < NT; j++) {
      const col = cholSolve(post.L, Float64Array.from({ length: D }, (_, k) => (k === j ? 1 : 0)));
      for (let i = 0; i < NT; i++) S[i][j] = col[i];
    }
    const s2 = this.lotSd() ** 2;
    for (let i = 0; i < NT; i++) S[i][i] += s2;
    const Ls = cholesky(S);
    const K = Array.from({ length: NT }, () => new Float64Array(NT));
    for (let j = 0; j < NT; j++) { const col = cholSolve(Ls, Float64Array.from({ length: NT }, (_, k) => (k === j ? 1 : 0))); for (let i = 0; i < NT; i++) K[i][j] = col[i]; }
    return K;
  }

  onsetGrid(t) {
    // A fault that triggered the alarm began before the alarm: every minute between
    // the window start and the alarm is a candidate onset (thinned to ≤ 60 points
    // when the window is long, e.g. after a drift alarm).
    const s = this.alarm.winStart, e = Math.min(this.alarm.t, t);
    const step = Math.max(1, Math.ceil((e - s + 1) / 60));
    const g = [];
    for (let tau = s; tau <= e; tau += step) g.push(tau);
    return g.length ? g : [s];
  }

  // ------------------------------------------------------------------ diagnosis
  investigate(t, actions) {
    const { rows, base } = this.windowModel();
    let post = posterior(rows, base, { taus: this.onsetGrid(t) });
    if (this.opt.lotEffects) post.Kdesign = this.designPrecision(post);
    this.post = post;
    this.postHistory.push({ t, prob: Array.from(post.prob), entropy: post.entropy });
    const nM = rows.filter(r => r.kind === 'm').length;
    let best = post.best, pb = post.prob[best];

    // V3: constant explanations misfit → compare on/off explanations before abstaining.
    let switching = null;
    if (this.opt.intermittent && nM >= 20 && (post.fitZ > CTRL.fitReject || this.mode === 'inconsistent')) {
      switching = this.switchingCheck(t, post);
      if (switching) {
        const ip = switching.post;
        this.post = ip; this.postHistory[this.postHistory.length - 1] = { t, prob: Array.from(ip.prob), entropy: ip.entropy };
        best = ip.best; pb = ip.prob[best];
        if (this.mode === 'inconsistent') this.mode = 'investigating';
        const S = switching.ia;
        const ok = switchingIdentifiable(S, this.opt.lotEffects ? this.lotSd() : 0);
        S.identifiable = ok;
        if (best !== 0 && ok.ok) {
          this.identify(t, best, ip, actions, { profile: 'intermittent', thetaOn: S.best.thetaMean, thetaOnSd: S.best.thetaSd, duty: S.duty, episodes: S.episodes, meanOnMin: S.best.map.Lon, meanOffMin: S.best.map.Loff });
          return;
        }
      }
    }

    if (!switching && nM >= 20 && post.fitZ > CTRL.fitReject && this.mode !== 'inconsistent') {
      this.mode = 'inconsistent';
      this.events.abstainedAt ??= t;
      this.withdrawPending(t, 'no modelled explanation fits the evidence any more');
      this.note(t, 'abstain', 'Evidence does not fit any modelled explanation', `Best explanation (${HYPOTHESES[best].label}) still leaves residuals ${post.fitZ.toFixed(1)} standard deviations worse than sensor noise allows. A high relative probability among wrong models is not a diagnosis: FABTRACE abstains and requests inspection.`, { fitZ: post.fitZ, reason: 'model-misfit' }, 'diagnosis.abstained');
      return;
    }
    if (this.mode === 'inconsistent') { if (post.fitZ < CTRL.fitReject - 1) this.mode = 'investigating'; else return; }

    if (!switching && best === 0 && pb >= CTRL.dismissAt && nM >= 15) {
      this.note(t, 'dismiss', 'Alarm dismissed', `After ${nM} min of evidence, normal operation explains the readings (P = ${pb.toFixed(3)}). The deviation was within noise and draw tolerance.`, { p: pb }, 'anomaly.dismissed');
      this.events.dismissedAt = t;
      this.withdrawPending(t, 'alarm dismissed');
      this.closeExclusion(t, false);
      this.mode = 'monitoring'; this.cusumOn = true; this.alarm = null; this.activeExp = null;
      return;
    }
    if (!switching && best !== 0 && pb >= CTRL.identifyAt && nM >= CTRL.minRows) {
      // V2: a meter is only flagged when two independent instruments disagree —
      // the meter's own volume against the tank balance — not merely because a
      // gain error is the best-scoring explanation of small residuals.
      const cc = HYPOTHESES[best].kind === 'bias' && this.opt.robust ? this.meterTankCheck(rows, post.mean[best]) : null;
      const lr = !cc && this.opt.lotRobust && HYPOTHESES[best].kind === 'tool' ? this.lotRobustness(t, post, best) : null;
      if (lr && !lr.ok) {
        if (!this.lastLotHold || t - this.lastLotHold >= 30) {
          this.lastLotHold = t;
          this.emit(t, 'diagnosis.held', `${HYPOTHESES[best].label}: not yet confirmed`, `“${HYPOTHESES[best].label}” leads (P = ${pb.toFixed(2)}, ${post.mean[best].toFixed(2)} ± ${post.sd[best].toFixed(2)} L/min), but an excess this small could be one unusual lot (lot-to-lot spread ≈ ${(this.lotSd() * 100).toFixed(1)} %). Leaving out lot ${lr.lot} drops P to ${lr.p.toFixed(2)}. FABTRACE waits for evidence from another lot before naming it.`, { h: HYPOTHESES[best].id, p: pb, reason: 'single-lot', lot: lr.lot, pWithout: lr.p });
        }
      } else if (!cc || cc.ok) { this.identify(t, best, post, actions); return; }
      if (cc && (!this.lastCrossCheck || t - this.lastCrossCheck >= 30)) {
        this.lastCrossCheck = t;
        this.emit(t, 'diagnosis.held', 'Meter bias not confirmed', `A meter gain error is the best-scoring explanation (P = ${pb.toFixed(2)}), but the meter and the tank balance agree to within ${cc.z.toFixed(1)}σ (3σ needed). FABTRACE does not flag an instrument without an independent disagreement; it keeps investigating.`, { z: cc.z });
      }
    }
    if (this.mode === 'investigating' && t - this.alarm.t > CTRL.unresolvedAfter) {
      this.mode = 'unresolved';
      this.events.abstainedAt ??= t;
      this.note(t, 'abstain', 'Unable to justify a conclusion', `After ${t - this.alarm.t} min the leading explanation has P = ${pb.toFixed(2)}; the 95% credible set is {${post.credible.map(h => HYPOTHESES[h].id).join(', ')}}. FABTRACE abstains from equipment action and requests an inspection of those candidates.`, { credible: post.credible.map(h => HYPOTHESES[h].id), reason: 'insufficient-evidence' }, 'diagnosis.abstained');
    }

    // ---- active experimentation ----
    if (switching) post = switching.post;
    if (this.P.experiments === 'none' || this.activeExp || this.pending) return;
    if (this.experiments.filter(e => e.incident === this.incident).length >= this.maxExp) return;
    if (t - this.lastDesignT < CTRL.designEvery) return;
    this.lastDesignT = t;
    const design = designExperiments({
      t, schedule: this.schedule, outages: this.outages, post, pressureAt: this.pressureAt, isolatedAt: this.isolatedAt, flushAt: this.flushAt,
      sigmaMeter: this.sigmaMeter(), horizon: this.horizon, allowPressure: this.P.pressure, allowShift: this.P.shifts !== false, flush: this.flush, horizons: this.opt.horizons, exclude: this.declined,
      tank: { nextStart: this.tankNext, W: CTRL.tankWindow, sigma: Math.sqrt(2 * this.sensors.level ** 2 + CTRL.tankWindow * this.sensors.makeup ** 2) },
    });
    design.candidates = design.candidates.filter(c => c.kind !== 'shift' || this.delayUsed + Math.max(0, c.delta) <= CTRL.maxDelay);
    const pick = chooseExperiment(design, ['random', 'rule'].includes(this.P.experiments) ? this.P.experiments : 'eig', this.policySeed, t, this.stepIdx);
    if (pick.chosen && pick.rotIdx != null) this.stepIdx = pick.rotIdx + 1;
    this.lastDesign = { t, ...design, pick };
    if (!pick.chosen) {
      if (!this.lastNoExp || t - this.lastNoExp.t >= 30) {
        const rej = design.rejected.slice(0, 4).map(r => `${r.lot ? r.lot : (r.kind === 'pressure' ? 'pressure ' : 'isolation ') + (r.zone != null ? ZONES[r.zone].name : '')}: ${r.reason}`);
        this.note(t, 'design', 'No experiment run', `${pick.why[0].toUpperCase()}${pick.why.slice(1)}.${rej.length ? ' Rejected: ' + rej.join('; ') + '.' : ''}`, { rejected: design.rejected.slice(0, 8), alternatives: design.candidates.slice(0, 5).map(x => ({ text: describe(x), gain: x.gain, net: x.net })) }, 'experiment.none');
        this.lastNoExp = { t, why: pick.why };
      }
      return;
    }
    this.proposeExperiment(t, pick, design, post, rows, actions);
  }

  /**
   * V3 lot-robustness check for a tool diagnosis. If the excess is large compared with
   * what lot-to-lot variability can produce, one lot of evidence is enough. Otherwise
   * the diagnosis must survive dropping, in turn, each lot of that tool in the window
   * (meter minutes of the lot and the tank windows that contain them).
   */
  lotRobustness(t, post, h) {
    const i = HYPOTHESES[h].index;
    const small = post.mean[h] - 2 * post.sd[h] < CTRL.lotRobustMargin * this.lotSd() * CTRL.peakDraw;
    if (!small) return { ok: true, reason: 'large' };
    const s = this.alarm.winStart;
    const raw = this.rows.filter(r => (r.kind === 'm' ? r.t >= s : r.ws >= s - 1));
    const lots = [...new Set(raw.filter(r => r.kind === 'm' && r.batch[i] >= 0).map(r => r.batch[i]))];
    if (lots.length === 0) return { ok: true, reason: 'no lot' };
    let worst = { p: 1, lot: null };
    for (const b of lots) {
      const has = r => (r.kind === 'm' ? r.batch[i] === b : (r.sub || []).some(m => m.batch && m.batch[i] === b));
      const keep = raw.filter(r => !has(r));
      if (keep.filter(r => r.kind === 'm').length < CTRL.minRows) { worst = { p: 0, lot: b }; break; }
      const ext = this.opt.lotEffects ? this.extendRows(keep) : { rows: keep, base: this.base };
      const p2 = posterior(ext.rows, ext.base, { taus: this.onsetGrid(t) });
      const ph = p2.best === h ? p2.prob[h] : Math.min(p2.prob[h], 0.49);
      if (ph < worst.p) worst = { p: ph, lot: b };
    }
    const lot = this.schedule.find(x => x.id === worst.lot)?.lot ?? String(worst.lot);
    return { ok: worst.p >= CTRL.lotRobustKeep, p: worst.p, lot, reason: 'small' };
  }

  /**
   * V3: compare on/off explanations with constant ones and normal operation
   * (engine/intermittent.js). Returns null unless an on/off explanation is the best
   * model AND passes its own fit check; otherwise the V2 behaviour (abstain on
   * misfit) is kept. The result is shaped like a posterior so that experiment
   * design, display and identification can use it.
   */
  switchingCheck(t, post) {
    if (!this.interCache || this.interCache.incident !== this.incident || t - this.interCache.t >= 3) {
      const rows = this.rows.filter(r => r.kind === 'm' && r.t >= this.alarm.winStart);
      const ia = intermittentAnalysis(rows, { mu: this.base.mu, aPa: A => this.aPa(A), lotSd: this.opt.lotEffects ? this.lotSd() : 0 });
      this.interCache = { t, incident: this.incident, ia };
    }
    const ia = this.interCache.ia;
    if (!ia.best || ia.best.family !== 'intermittent' || !(ia.fitZ <= CTRL.fitReject)) return null;
    const prob = Array.from(ia.byH);
    const mean = new Float64Array(prob.length).fill(NaN), sd = new Float64Array(prob.length).fill(NaN), onset = new Float64Array(prob.length).fill(NaN);
    for (const m of [...ia.models].reverse()) {          // higher-probability family last, so it wins per source
      if (m.h === 0) continue;
      const th = m.family === 'intermittent' ? m.thetaMean * m.dutyMap : m.map.th;
      mean[m.h] = th; sd[m.h] = m.family === 'intermittent' ? m.thetaSd * m.dutyMap : 0.1 * th;
    }
    mean[ia.best.h] = ia.best.thetaMean * ia.duty; sd[ia.best.h] = ia.best.thetaSd * ia.duty; onset[ia.best.h] = ia.onset ?? NaN;
    const order = prob.map((p, h) => h).sort((a, b) => prob[b] - prob[a]);
    let cum = 0; const credible = [];
    for (const h of order) { credible.push(h); cum += prob[h]; if (cum >= 0.95) break; }
    const entropy = -prob.reduce((s, p) => s + (p > 0 ? p * Math.log(p) : 0), 0);
    if (!this.interNoted || this.interNoted !== this.incident) {
      this.interNoted = this.incident;
      const H = HYPOTHESES[ia.best.h];
      this.emit(t, 'investigation.pattern', 'An on-and-off pattern fits', `No constant explanation fits the readings (best constant fit ${post.fitZ.toFixed(1)}σ from noise), but a source that switches on and off does: leading “${H.label}”, about ${ia.best.thetaMean.toFixed(1)} L/min while on, on roughly ${(ia.duty * 100).toFixed(0)} % of its active time, ${ia.episodes} separate on-episode(s) so far. FABTRACE keeps investigating instead of abstaining.`, { h: H.id, p: prob[ia.best.h], thetaOn: ia.best.thetaMean, duty: ia.duty, episodes: ia.episodes, fitZ: ia.fitZ });
    }
    return { ia, post: { ...post, prob, mean, sd, onset, order, best: order[0], fitZ: ia.fitZ, credible, entropy, switching: true } };
  }

  proposeExperiment(t, pick, design, post, rows, actions) {
    const c = pick.chosen;
    const pr = c.pair;
    const [h1, h2] = [pr.a, pr.b];
    const th1 = design.thetas[pr.ia], th2 = design.thetas[pr.ib];
    const sepNow = separation(rows.filter(r => r.t >= (post.onset[h1] || 0)), post.L, h1, th1, h2, th2);
    const exp = { id: null, incident: this.incident, t, ...c, h1, h2, sepNow, baseSep: design.baseSep, entropyBefore: post.entropy,
      probBefore: Array.from(post.prob), policy: this.policy, horizons: design.horizons, why: pick.why };
    const acts = [];
    if (c.kind === 'shift') acts.push({ type: 'shift', id: c.batch, start: c.to });
    else if (c.kind === 'pressure') acts.push({ type: 'pressure', zone: c.zone, value: c.value, from: c.from, to: c.to, purpose: 'experiment' });
    else if (c.kind === 'isolate') acts.push({ type: 'outage', kind: 'zone', target: c.zone, start: c.from, duration: c.to - c.from, reason: `step test: isolate ${ZONES[c.zone].name}`, purpose: 'test' });
    // Preview traces: what the top two explanations predict, with and without the change.
    const ov = c.kind === 'shift' ? new Map([[c.batch, c.to]]) : null;
    const pAt = c.kind === 'pressure' ? (z, tau) => (z === c.zone && tau >= c.from && tau < c.to ? c.value : this.pressureAt(z, tau)) : this.pressureAt;
    const iAt = c.kind === 'isolate' ? (z, tau) => (z === c.zone && tau >= c.from && tau < c.to) || this.isolatedAt(z, tau) : this.isolatedAt;
    const fAt = c.kind === 'isolate' ? tau => this.flushAt(tau) + (tau >= c.to && tau < c.to + this.flush.zoneMinutes ? this.flush.zoneRate : 0) : this.flushAt;
    const t1 = Math.min(t + DESIGN.horizon, this.horizon - 1);
    const mk = (over, pa, ia = this.isolatedAt, fa = this.flushAt) => predictRows(this.schedule, t + 1, t1, over, pa, ia, 1, null, fa)
      .map(r => ({ t: r.t, y0: r.y0 + dot(r.A, this.base.mu), a: th1 * signature(h1, r), b: th2 * signature(h2, r) }));
    exp.preview = { base: mk(null, this.pressureAt), plan: c.kind === 'shift' ? mk(ov, this.pressureAt) : mk(null, pAt, iAt, fAt) };
    const H = HYPOTHESES;
    const sepTxt = `“${H[h1].label}” and “${H[h2].label}” are ${sepNow.toFixed(1)}σ apart on the evidence so far`;
    let what;
    if (c.kind === 'shift') {
      what = `Move lot ${c.lot} on ${TOOLS[c.tool].name} from ${c.from} to ${c.to} min (${c.delta > 0 ? '+' : ''}${c.delta} min; permitted start window respected, deadline ${c.deadline} min still met). This changes which tools draw water together, so the two explanations predict different meter readings.`;
    } else if (c.kind === 'isolate') {
      what = `Valve off ${ZONES[c.zone].name} for ${c.to - c.from} min (${c.from}–${c.to} min) while both its tools are idle${c.flushMinutes ? `, then flush it for ${c.flushMinutes} min (${c.waterCost.toFixed(0)} L to drain) before production resumes` : ''}. A leak inside ${ZONES[c.zone].name} would vanish from the meter during the test; a leak elsewhere would not.`;
    } else {
      what = `Lower ${ZONES[c.zone].name} to ${Math.round(c.value * 100)}% pressure for ${c.to - c.from} min (${c.from}–${c.to} min) while its tools are idle. A leak there would shrink by about ${((1 - Math.pow(c.value, 1.2)) * 100).toFixed(0)}%; anything else would not change.`;
    }
    exp.sepBefore = pr.before; exp.sepAfter = pr.after;
    exp.what = what;
    exp.explanation = `${sepTxt}${sepNow < 1 ? ' — the shared meter cannot tell them apart' : ''}. ${what} Over the next ${DESIGN.horizon} min their predictions would differ by ${pr.before.toFixed(1)}σ without the change and ${pr.after.toFixed(1)}σ with it. Expected information gain ${c.gain.toFixed(3)} nats (all hypotheses) for a cost of ${c.cost.toFixed(2)}.`;
    exp.alternatives = design.candidates.slice(0, 6).map(x => ({ text: describe(x), kind: x.kind, gain: x.gain, cost: x.cost, net: x.net, chosen: x === c }));
    exp.rejected = design.rejected.slice(0, 8);
    const expiresAt = c.kind === 'shift' ? Math.min(c.from, c.to) - 1 : c.from - 1;
    this.propose(t, actions, {
      category: 'experiment', title: `Experiment: ${describe(c)}`, summary: exp.explanation, exp, actions: acts, expiresAt,
      consequences: {
        delayMinutes: c.delayMinutes ?? Math.max(0, c.delta || 0), waterLitres: c.waterCost || 0, lotsAffected: c.lot ? [c.lot] : [],
        equipment: c.kind === 'shift' ? [TOOLS[c.tool].name] : [ZONES[c.zone].name],
        production: c.kind === 'shift' ? `Lot ${c.lot} starts ${c.delta > 0 ? c.delta + ' min later' : -c.delta + ' min earlier'}; deadline kept.` : 'No production change: the zone is idle for the whole test.',
      },
      onCommit: (tc) => {
        exp.id = this.experiments.length + 1; exp.startedAt = tc;
        if (c.kind === 'shift') this.delayUsed += Math.max(0, c.delta);
        if (c.kind === 'pressure') this.pressureCmds.push(acts[0]);
        this.experiments.push(exp);
        this.activeExp = exp;
        this.note(tc, 'experiment', `Experiment ${exp.id}: ${describe(c)}`, exp.explanation, { exp: exp.id }, 'experiment.started');
      },
      onDecline: (tc, reason) => {
        this.declined.add(candidateKey(c));
        this.lastDesignT = tc - CTRL.designEvery;
        this.note(tc, 'design', 'Experiment declined by operator', `The operator declined “${describe(c)}”${reason ? ` (${reason})` : ''}. FABTRACE will not propose it again in this incident and is looking for the next-best safe option.`, { candidate: candidateKey(c), reason }, 'experiment.rejected');
      },
      onExpire: (tc) => { this.lastDesignT = tc - CTRL.designEvery; },
    });
  }

  closeExperiment(t) {
    const e = this.activeExp; this.activeExp = null;
    if (!this.post) return;
    e.entropyAfter = this.post.entropy;
    e.probAfter = Array.from(this.post.prob);
    e.closedAt = t;
    const H = HYPOTHESES;
    const p1 = e.probAfter[e.h1], p2 = e.probAfter[e.h2];
    e.result = `${H[e.h1].id} ${(e.probBefore[e.h1] * 100).toFixed(0)}%→${(p1 * 100).toFixed(0)}%, ${H[e.h2].id} ${(e.probBefore[e.h2] * 100).toFixed(0)}%→${(p2 * 100).toFixed(0)}%; uncertainty ${e.entropyBefore.toFixed(2)}→${e.entropyAfter.toFixed(2)} nats`;
    const winner = p1 >= p2 ? e.h1 : e.h2, loser = winner === e.h1 ? e.h2 : e.h1;
    e.verdict = Math.max(p1, p2) > 3 * Math.min(p1, p2) && Math.max(p1, p2) > 0.5 ? 'separated' : e.entropyAfter < e.entropyBefore - 0.1 ? 'informative' : 'inconclusive';
    e.summary = e.verdict === 'separated'
      ? `The evidence now favours “${H[winner].label}” over “${H[loser].label}”.`
      : e.verdict === 'informative' ? 'The experiment reduced the uncertainty but did not settle the question yet.'
        : 'The experiment did not change the picture much; FABTRACE will consider other options.';
    this.note(t, 'observe', `Experiment ${e.id} observed`, `${e.summary} ${e.result}.`, { exp: e.id, verdict: e.verdict }, 'experiment.observed');
  }

  identify(t, h, post, actions, extra = null) {
    const H = HYPOTHESES[h];
    const theta = post.mean[h];
    const runner = post.order[1];
    this.diagnosis = { h, theta, sd: post.sd[h], p: post.prob[h], t, onset: post.onset[h], incident: this.incident, profile: extra?.profile || 'constant', ...(extra || {}) };
    this.events.identifiedAt ??= t; this.events.identified ??= h;
    const mag = H.kind === 'bias' ? `${(theta * 100).toFixed(1)}% gain error` : `${theta.toFixed(2)} ± ${post.sd[h].toFixed(2)} L/min`;
    const pattern = extra?.profile === 'intermittent' ? ` On-and-off: about ${extra.thetaOn.toFixed(1)} L/min while on, on ${(extra.duty * 100).toFixed(0)} % of its active time over ${extra.episodes} separate episodes (average ${mag.replace(' L/min', '')} L/min).` : '';
    this.note(t, 'identify', `Identified: ${H.label}${extra?.profile === 'intermittent' ? ' (intermittent)' : ''}`, `P = ${post.prob[h].toFixed(3)} (next: ${HYPOTHESES[runner].label}, P = ${post.prob[runner].toFixed(3)}). Estimated size ${mag}.${pattern} Fit check passed (residuals ${post.fitZ.toFixed(1)}σ from noise level).`, { h: H.id, p: post.prob[h], theta, sd: post.sd[h], profile: this.diagnosis.profile }, 'diagnosis.identified');
    this.withdrawPending(t, 'diagnosis reached');
    if (this.activeExp) this.closeExperiment(t);
    this.proposeCorrection(t, actions);
  }

  /**
   * Meter-versus-tank cross-check over the investigation window: for every tank
   * window, compare the volume the meter recorded with the volume that left the
   * tank. Returns the combined z-score, signed in the direction of the gain error.
   */
  meterTankCheck(rows, gain) {
    let num = 0, den = 0;
    for (const tr of rows) {
      if (tr.kind !== 'w') continue;
      let vol = 0, n = 0, impVar = 0;
      const W = tr.we - tr.ws;
      const sm = this.sigmaMeter();
      if (this.opt.xcheckFix) {
        // V3: a missing or rejected minute is filled with the model's expected flow
        // (schedule × calibration), and its uncertainty is added. V2 scaled the window
        // by W/n, which is biased when flow is far from constant inside the window
        // (e.g. 14 idle minutes then 81 L/min): two dropouts at high flow made a
        // healthy meter look 20 % low (dev seed 6050).
        const s2l = this.opt.lotEffects ? this.lotSd() ** 2 : 0;
        for (let k = tr.ws + 1; k <= tr.we; k++) {
          const m = this.minuteRows.get(k);
          if (m && !m.missing && !m.outlier) { vol += m.y * this.meterGain; n++; continue; }
          if (!m) continue;
          vol += (m.y0 + dot(m.A, this.base.mu)) * this.meterGain;
          let a2 = 0; for (let i = 0; i < NT; i++) a2 += m.A[i] * m.A[i];
          impVar += sm * sm + a2 * (s2l + 0.03 * 0.03);
        }
        if (n < 0.7 * W) continue;
      } else {
        for (let k = tr.ws + 1; k <= tr.we; k++) { const m = this.minuteRows.get(k); if (m && !m.missing && !m.outlier) { vol += m.y * this.meterGain; n++; } }
        if (n < 0.7 * W) continue;
        vol *= W / n;
      }
      num += vol - tr.y; den += tr.sigma * tr.sigma + W * sm * sm + impVar;
    }
    if (!den) return { ok: false, z: 0 };
    const z = (num / Math.sqrt(den)) * Math.sign(gain || 1);
    return { ok: z >= 3, z };
  }

  // ------------------------------------------------------------------ approvals
  /**
   * Every consequential intervention goes through here. In 'auto' mode
   * (benchmarks) it is committed at once; in 'interactive' mode it waits for
   * approve() or reject() and expires if its planned start passes.
   */
  propose(t, out, p) {
    const prop = { id: `P${++this.propSeq}`, createdAt: t, status: 'pending', decidedAt: null, decidedBy: null, note: null, ...p };
    this.proposals.push(prop);
    if (this.approval === 'auto') { this.commit(prop, t, out, 'auto'); return prop; }
    this.pending = prop;
    this.emit(t, 'approval.requested', prop.title, prop.summary, { proposal: prop.id, category: prop.category, expiresAt: Number.isFinite(prop.expiresAt) ? prop.expiresAt : null });
    return prop;
  }

  commit(prop, t, out, by) {
    prop.status = 'approved'; prop.decidedAt = t; prop.decidedBy = by;
    if (this.pending === prop) this.pending = null;
    for (const a of prop.actions) {
      if (a.type === 'pressure') {
        // A recovery pressure reduction applies from the minute after approval.
        if (a.purpose === 'recovery') {
          a.from = Math.max(a.from, t + 1);
          // A pressure command cannot apply while the zone is valved off or flushing
          // (e.g. right after an isolation test); start it when the zone is back.
          for (const o of this.outages || []) if (o.kind === 'zone' && o.target === a.zone && o.start <= a.from && a.from < o.end) a.from = o.end;
          if (Number.isFinite(a.to) && a.from >= a.to) continue;
        }
        out.push({ ...a });
      } else {
        const { lot, from, ...clean } = a; // drop display-only fields
        out.push(clean);
      }
    }
    if (by !== 'auto') this.emit(t, `${prop.category}.approved`, `Approved: ${prop.title}`, prop.note ? `Operator note: ${prop.note}` : 'Approved by the operator.', { proposal: prop.id, by });
    prop.onCommit(t);
  }

  /** Re-check a proposal against the current schedule before it reaches the plant. */
  revalidate(prop, t) {
    const reasons = [];
    const sched = this.schedule, outs = this.outages;
    for (const a of prop.actions) {
      let r = { ok: true, reasons: [] };
      if (a.type === 'shift') r = checkShift(sched, outs, a.id, a.start, t);
      else if (a.type === 'reassign') r = checkReassign(sched, outs, a.id, a.tool, a.start, t);
      else if (a.type === 'pressure' && a.purpose === 'experiment') r = checkPressure(sched, outs, a.zone, a.value, a.from, Math.min(a.to, this.horizon), t, a.purpose, this.horizon + 1e9);
      else if (a.type === 'outage' && a.purpose === 'test') r = checkIsolationTest(sched, outs, a.target, a.start, a.start + a.duration + this.flush.zoneMinutes, t);
      else if (a.type === 'outage' && a.start <= t) r = { ok: false, reasons: ['its planned start has passed'] };
      reasons.push(...r.reasons);
    }
    return { ok: reasons.length === 0, reasons };
  }

  /** Operator approval (interactive mode). Returns the plant actions to execute next minute. */
  approve(id, t, { operator = 'operator', note = null } = {}) {
    const prop = this.proposals.find(p => p.id === id);
    if (!prop) return { ok: false, reasons: ['unknown proposal'], actions: [] };
    if (prop.status !== 'pending') return { ok: false, reasons: [`proposal is ${prop.status}`], actions: [] };
    const v = this.revalidate(prop, t);
    if (!v.ok) {
      prop.status = 'invalidated'; prop.decidedAt = t; prop.reasons = v.reasons;
      if (this.pending === prop) this.pending = null;
      this.emit(t, 'approval.invalidated', `No longer safe: ${prop.title}`, `Conditions changed since this was proposed: ${v.reasons.join('; ')}. Nothing was executed; FABTRACE will re-plan.`, { proposal: id, reasons: v.reasons });
      prop.onExpire?.(t);
      return { ok: false, reasons: v.reasons, actions: [] };
    }
    prop.note = note;
    const out = [];
    this.commit(prop, t, out, operator);
    return { ok: true, reasons: [], actions: out };
  }

  reject(id, t, { operator = 'operator', reason = null } = {}) {
    const prop = this.proposals.find(p => p.id === id);
    if (!prop) return { ok: false, reasons: ['unknown proposal'] };
    if (prop.status !== 'pending') return { ok: false, reasons: [`proposal is ${prop.status}`] };
    prop.status = 'rejected'; prop.decidedAt = t; prop.decidedBy = operator; prop.note = reason;
    if (this.pending === prop) this.pending = null;
    prop.onDecline(t, reason);
    return { ok: true, reasons: [] };
  }

  expireProposal(t) {
    const prop = this.pending; this.pending = null;
    prop.status = 'expired'; prop.decidedAt = t;
    this.emit(t, 'approval.expired', `Expired: ${prop.title}`, 'The proposal was not approved before its planned start, so it was not executed. FABTRACE will re-plan from the current situation.', { proposal: prop.id });
    prop.onExpire?.(t);
  }

  withdrawPending(t, why) {
    if (!this.pending) return;
    const prop = this.pending; this.pending = null;
    prop.status = 'withdrawn'; prop.decidedAt = t;
    this.emit(t, 'approval.withdrawn', `Withdrawn: ${prop.title}`, `No longer needed: ${why}.`, { proposal: prop.id });
  }

  // ------------------------------------------------------------------ correction & verification
  proposeCorrection(t, actions, plan) {
    const d = this.diagnosis;
    if (!this.P.respond) return;
    plan ??= planRecovery(HYPOTHESES[d.h], d.theta, this.schedule, this.outages, t, this.horizon, this.flush);
    const H = HYPOTHESES[d.h];
    const outage = plan.actions.find(a => a.type === 'outage');
    const moves = plan.actions.filter(a => a.type === 'shift' || a.type === 'reassign');
    const expiresAt = Math.min(outage ? outage.start : Infinity, ...moves.map(m => m.start)) - 1;
    const delayMinutes = moves.reduce((s, m) => s + (m.type === 'shift' ? Math.max(0, m.start - (this.schedule.find(b => b.id === m.id)?.start ?? m.start)) : 0), 0);
    // V3: a correct diagnosis is not by itself a reason to intervene. Weigh the water the fix
    // is expected to save against the water it costs (decision.js); defer when it does not pay.
    if (this.opt.interventionCheck) {
      const ia = assessIntervention(d, { ...plan, delayMinutes }, { t, horizon: this.horizon, schedule: this.schedule });
      d.intervention = { ...ia, t };
      plan.assessment = ia;
      if (ia.option === 'defer') {
        const first = this.mode !== 'deferred';
        this.mode = 'deferred'; this.reproposeAt = t + DECISION.reassessEvery;
        if (first) this.note(t, 'recover', 'Intervention deferred', ia.reason, { option: ia.option, expectedWaterSavedL: ia.expectedWaterSavedL, interventionWaterL: ia.interventionWaterL, activeMinutesAfterFix: ia.activeMinutesAfterFix }, 'correction.deferred');
        return;
      }
    }
    this.mode = 'awaiting-approval';
    const title = plan.kind === 'flag' ? 'Flag the shared meter' : plan.kind === 'maintenance' ? `Maintain ${TOOLS[plan.target].name}`
      : plan.kind === 'repair' ? `Repair ${ZONES[plan.target].name}` : plan.kind === 'mitigate' ? `Reduce pressure in ${ZONES[plan.target].name}`
        : plan.kind === 'avoid' ? `Route work away from ${TOOLS[plan.target].name}` : 'No action';
    this.propose(t, actions, {
      category: 'correction', title, summary: plan.summary, plan, actions: plan.actions, expiresAt,
      consequences: {
        delayMinutes,
        waterLitres: plan.waterCost || 0, lotsAffected: moves.map(m => m.lot),
        equipment: plan.kind === 'flag' ? ['shared meter'] : [H.kind === 'tool' ? TOOLS[H.index].name : ZONES[H.index]?.name].filter(Boolean),
        production: moves.length ? `${moves.length} lot(s) moved or re-routed inside their permitted windows; running lots finish first.` : 'No lot is moved.',
      },
      onCommit: (tc) => this.startRecovery(tc, plan),
      onDecline: (tc, reason) => {
        this.mode = 'declined'; this.reproposeAt = tc + CTRL.reproposeAfter;
        this.note(tc, 'recover', 'Correction declined by operator', `The operator declined “${plan.summary}”${reason ? ` (${reason})` : ''}. The diagnosis stands and any loss continues; FABTRACE will propose a fresh plan in ${CTRL.reproposeAfter} min.`, { reason }, 'correction.rejected');
      },
      onExpire: () => { this.mode = 'awaiting-approval'; },
    });
  }

  startRecovery(t, plan) {
    this.recovery = { ...plan, t };
    for (const a of plan.actions) if (a.type === 'pressure') this.pressureCmds.push(a);
    this.events.recoveryAt ??= t;
    const rec = {
      id: `R${this.recoveries.length + 1}`, incident: this.incident, kind: plan.kind, target: plan.target ?? null, hypothesis: HYPOTHESES[this.diagnosis.h].id,
      status: 'scheduled', approvedAt: t, window: plan.window ? { start: plan.window.start, duration: plan.window.duration, flushMinutes: plan.window.flushMinutes || 0 } : null,
      before: this.diagnosis.theta, after: null, afterSd: null, completedAt: null, verifiedAt: null, summary: plan.summary, verdict: null,
    };
    this.recoveries.push(rec);
    this.note(t, 'recover', plan.kind === 'flag' ? 'Instrument flagged' : 'Recovery planned', plan.summary, { recovery: rec.id, kind: plan.kind }, 'correction.started');
    if (plan.kind === 'flag') {
      this.meterGain = 1 + this.diagnosis.theta;
      rec.status = 'applied'; rec.completedAt = t;
      this.resetMonitoring(t);
      this.mode = 'monitoring';
      this.events.resolvedAt = t;
    } else if (plan.kind === 'mitigate' || plan.kind === 'avoid') {
      rec.status = plan.kind === 'mitigate' ? 'mitigating' : 'avoiding';
      this.mode = 'mitigated';
    } else {
      this.mode = 'recovering';
    }
  }

  followRecovery(t, outages) {
    const r = this.recovery;
    const rec = this.recoveries[this.recoveries.length - 1];
    const kind = r.kind === 'maintenance' ? 'tool' : 'zone';
    const running = outages.find(x => x.kind === kind && x.purpose !== 'test' && x.target === r.target && x.began != null && x.ended == null);
    if (running && rec.status === 'scheduled') {
      rec.status = 'executing';
      this.emit(t, 'correction.executing', `${r.kind === 'maintenance' ? 'Maintenance' : 'Repair'} under way`, `${r.kind === 'maintenance' ? TOOLS[r.target].name : ZONES[r.target].name} is out of service.`, { recovery: rec.id });
    }
    const done = outages.find(x => x.kind === kind && x.purpose !== 'test' && x.target === r.target && x.ended != null && x.ended <= t);
    if (!done) return;
    rec.status = 'verifying'; rec.completedAt = t;
    this.resetMonitoring(t);
    this.mode = 'verifying';
    const dh = this.diagnosis.h, theta0 = this.diagnosis.theta, from = t;
    // V3: an intermittent source can be "off" for the whole default window, which would look
    // like a successful fix. Watch at least two of its observed on/off cycles.
    let verifyFor = CTRL.verifyFor;
    const prof = this.diagnosis.profile === 'intermittent' ? this.diagnosis : null;
    if (this.opt.verifyCheck && prof) verifyFor = Math.min(CTRL.verifyMax, Math.max(verifyFor, Math.ceil(2 * ((prof.meanOnMin || 0) + (prof.meanOffMin || 0)))));
    rec.verification = { plannedMinutes: verifyFor, profile: prof ? 'intermittent' : 'constant', maxMinutes: CTRL.verifyMax };
    this.verify = {
      from, until: t + verifyFor, h: dh, theta0,
      estimate: () => {
        const rows = this.rows.filter(x => x.kind === 'm' && x.t > from);
        let gr = 0, gg = 0, s2 = 0;
        const lotLoad = new Map(); // V3: Σ g·A over the rows of each running lot
        for (const x of rows) {
          const g = signature(dh, x); const res = x.r - dot(x.A, this.base.mu); gr += g * res; gg += g * g; s2 = x.sigma * x.sigma;
          if (this.opt.verifyCheck && this.opt.lotEffects && x.batch) for (let i = 0; i < x.A.length; i++) if (x.A[i] && x.batch[i] >= 0) lotLoad.set(x.batch[i], (lotLoad.get(x.batch[i]) || 0) + g * x.A[i]);
        }
        if (gg < 1e-9) return null;
        // V3: lot-to-lot variability is correlated within a lot, so a single lot that draws a
        // few per cent more than calibration can look like "the fault is still there". Its
        // variance is added to the estimate's uncertainty.
        let lotVar = 0;
        if (lotLoad.size) { const sl = this.lotSd(); for (const v of lotLoad.values()) lotVar += sl * sl * v * v; }
        return { value: gr / gg, sd: Math.sqrt(s2 / gg + lotVar / (gg * gg)), n: rows.length };
      },
    };
    this.note(t, 'verify', 'Recovery executed — verifying', `${r.kind === 'maintenance' ? TOOLS[r.target].name + ' back in service' : ZONES[r.target].name + ' repaired and back in service'}. Monitoring restarts on fresh readings to measure the actual effect.`, { recovery: rec.id }, 'recovery.verifying');
  }

  /**
   * Verification outcome, measured from new data only:
   *   verified   remaining abnormal draw ≤ 25 % of the original, or within 2σ of zero
   *   partial    clearly reduced but still significant → investigation reopened
   *   failed     not reduced (a renewed CUSUM alarm reports this earlier)
   *   unverified the repaired equipment never ran within the verification limit
   */
  concludeVerification(t, actions) {
    const est = this.verify.estimate();
    const rec = this.recoveries[this.recoveries.length - 1];
    const theta0 = this.verify.theta0;
    if (!est) {
      if (t < this.verify.from + CTRL.verifyMax) { this.verify.until = t + 10; return; }
      this.mode = 'monitoring'; this.events.resolvedAt = t;
      if (rec.verification) Object.assign(rec.verification, { minutes: t - this.verify.from, readings: 0, reason: 'not-resumed' });
      this.closeRecoveryRecord(t, 'unverified', 'The repaired equipment has not run since, so its draw could not be re-measured.');
      this.note(t, 'verify', 'Recovery not yet verifiable', `No renewed anomaly for ${t - this.verify.from} min, but the repaired equipment has not run, so its draw could not be re-measured. Reported as unverified, not as a success.`, { recovery: rec.id }, 'recovery.unverified');
      return;
    }
    rec.after = est.value; rec.afterSd = est.sd;
    const remaining = est.value;
    if (rec.verification) Object.assign(rec.verification, { minutes: t - this.verify.from, readings: est.n });
    // V3: no verdict on too little data. "Within 2σ of zero" is meaningless when σ is as large
    // as the fault itself; keep watching, and report "unverified (insufficient data)" at the limit.
    if (this.opt.verifyCheck && est.sd > CTRL.verifyPrecision * Math.abs(theta0)) {
      if (t < this.verify.from + CTRL.verifyMax) { this.verify.until = t + 10; return; }
      this.mode = 'monitoring'; this.events.resolvedAt = t;
      if (rec.verification) rec.verification.reason = 'insufficient-data';
      this.closeRecoveryRecord(t, 'unverified', `Too little data to judge the fix: remaining ${remaining.toFixed(2)} ± ${est.sd.toFixed(2)} L/min against ${theta0.toFixed(2)} L/min before.`);
      this.note(t, 'verify', 'Recovery not verifiable (insufficient data)', `After ${t - this.verify.from} min the remaining abnormal draw is ${remaining.toFixed(2)} ± ${est.sd.toFixed(2)} L/min, too uncertain to confirm the ${theta0.toFixed(2)} L/min fault is gone. Reported as unverified, not as a success; monitoring continues.`, { recovery: rec.id, before: theta0, after: remaining, sd: est.sd, reason: 'insufficient-data' }, 'recovery.unverified');
      return;
    }
    const txt = `Re-measured abnormal draw: ${remaining.toFixed(2)} ± ${est.sd.toFixed(2)} L/min (was ${theta0.toFixed(2)} L/min before the action).`;
    if (remaining <= Math.max(CTRL.partialFraction * theta0, 2 * est.sd)) {
      this.mode = 'monitoring'; this.events.resolvedAt = t;
      this.closeRecoveryRecord(t, 'verified', txt);
      this.note(t, 'verify', 'Recovery verified', `No renewed anomaly for ${t - this.verify.from} min after the action. ${txt}`, { recovery: rec.id, before: theta0, after: remaining, sd: est.sd }, 'recovery.verified');
      return;
    }
    const partial = remaining < 0.75 * theta0;
    this.closeRecoveryRecord(t, partial ? 'partial' : 'failed', txt);
    this.note(t, 'reopen', partial ? 'Partial recovery' : 'Recovery did not work', `${txt} ${partial ? 'Part of the abnormal draw remains' : 'The abnormal draw is essentially unchanged'}; FABTRACE reopens the investigation on the data since the action.`, { recovery: rec.id, before: theta0, after: remaining, sd: est.sd }, partial ? 'recovery.partial' : 'recovery.failed');
    this.events.resolvedAt = null;
    this.mode = 'monitoring';
    this.raiseAlarm(t, this.verify.from, 'above', actions, { source: 'verification', winStart: this.verify.from, text: `Verification found ${remaining.toFixed(2)} L/min of unexplained draw remaining after the correction. Investigation reopened on the data since ${this.verify.from} min.` });
  }

  closeRecoveryRecord(t, verdict, text) {
    const rec = this.recoveries[this.recoveries.length - 1];
    if (!rec || ['verified', 'partial', 'failed', 'unverified', 'applied'].includes(rec.status)) return;
    rec.status = verdict; rec.verdict = text; rec.verifiedAt = t;
  }

  closeExclusion(t, keepFaultRows) {
    const last = this.exclude[this.exclude.length - 1];
    if (last && last[1] === Infinity) last[1] = keepFaultRows ? t + 1 : last[0];
    this.rebuildBaseline(t - 2);
  }

  resetMonitoring(t) {
    this.closeExclusion(t, true);
    this.cusum = { pos: 0, neg: 0, posZero: t + 1, negZero: t + 1, z: 0 };
    this.cusumOn = true; this.alarm = null; this.activeExp = null; this.post = null;
    this.driftRef = null; this.driftRefNotBefore = t + 30; // fresh drift reference after each incident
  }

  // ------------------------------------------------------------------ views
  /** Pairwise separation (σ) among plausible explanations on the evidence so far. */
  ambiguity() {
    if (!this.post || !this.alarm) return null;
    const p = this.post, rows = this.windowRows();
    const hs = p.order.filter(h => p.prob[h] > 0.01).slice(0, 6);
    const th = h => (h === 0 ? 0 : p.mean[h]);
    const pairs = [];
    for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) {
      const on = Math.min(p.onset[hs[i]] || 0, p.onset[hs[j]] || 0);
      pairs.push({ a: hs[i], b: hs[j], sep: separation(rows.filter(r => r.t >= on), p.L, hs[i], th(hs[i]), hs[j], th(hs[j])) });
    }
    return { hyps: hs, pairs };
  }

  /** Predicted meter traces of the leading explanations, past and next minutes. */
  traces(t, ahead = 45) {
    if (!this.post || !this.alarm) return null;
    const top = this.post.order.slice(0, 3).filter(h => this.post.prob[h] > 0.01);
    const past = this.rows.filter(r => r.kind === 'm' && r.t >= this.alarm.tau);
    const fut = predictRows(this.schedule, t + 1, Math.min(t + ahead, this.horizon - 1), null, this.pressureAt, this.isolatedAt, 1, null, this.flushAt);
    const mk = rows => rows.map(r => {
      const y0 = r.y0 + dot(r.A, this.base.mu);
      return { t: r.t, y0, obs: r.y ?? null, hyp: top.map(h => y0 + (h === 0 ? 0 : this.post.mean[h]) * signature(h, r)) };
    });
    return { top, past: mk(past), future: mk(fut) };
  }
}
