// FABTRACE engine ↔ frontend interface (contract v2).
//
// This is the ONLY module a frontend needs to import. It wraps the simulator,
// the controller and the evaluator behind a small, documented, JSON-safe API.
// See ENGINE_CONTRACT.md for every field, unit and identifier.
//
//   import { createSession, getTopology, listScenarios } from './engine/api.js';
//   const s = createSession({ scenario: { preset: 'twins' } });
//   s.step(1); const snap = s.snapshot();
//
// Rules the API enforces:
//   • Snapshots and events never contain hidden fault information. The truth is
//     only available through revealTruth() / results(), which record that they
//     were used (judge view).
//   • Every value is plain JSON (no typed arrays, no Infinity, no functions).
//   • Units: time = simulation minutes from shift start (integer), flow = L/min,
//     volume = L, pressure = bar, probability = 0–1, information = nats,
//     separation = σ (multiples of measurement noise), money = COST_ASSUMPTIONS.currency.

import {
  makeScenario, randomScenario, TOOLS, ZONES, HYPOTHESES, RECIPES, UPW, RECLAIM, UTILITY, FRESH, P0_BAR, P_MIN_FRAC,
  recipeProfile, truthHypothesis, faultComponents, validateScenario as validateScn, DEFAULTS, FLUSH,
} from './plant.js';
import { Episode } from './episode.js';
import { POLICIES, CTRL, BASELINE_POLICIES, ALLOCATION_MODES } from './controller.js';
import { PRESETS, presetById, stressScenario } from './scenarios.js';
import { narrative, phaseOf, confidenceLabel } from './explain.js';
import { describe } from './design.js';
import { COST_ASSUMPTIONS, runImpact, compareImpact, waterLossCost } from './impact.js';
import { dot } from './linalg.js';

export const CONTRACT_VERSION = '2.2.0'; // 2.1.0 (V3), 2.2.0 (V4): additive fields only, see ENGINE_CONTRACT.md §V3 and docs/v4/API_CONTRACT_2.2.0.md

const r2 = v => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
const r4 = v => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10000) / 10000);
const fin = v => (Number.isFinite(v) ? v : null);
const toolId = i => TOOLS[i].name;
const zoneId = z => ZONES[z].name;
const hypId = h => HYPOTHESES[h].id;

const DECISION_EVENTS = new Set([
  'anomaly.detected', 'anomaly.dismissed', 'experiment.started', 'experiment.observed', 'experiment.rejected', 'experiment.none',
  'diagnosis.identified', 'diagnosis.abstained', 'diagnosis.held', 'investigation.pattern', 'correction.deferred', 'correction.started', 'correction.rejected', 'correction.executing',
  'recovery.verifying', 'recovery.verified', 'recovery.partial', 'recovery.failed', 'recovery.unverified',
  'approval.requested', 'approval.expired', 'approval.invalidated', 'approval.withdrawn',
  'supply.restricted', 'supply.restored', 'allocation.infeasible',
  'allocation.plan', 'allocation.stage-infeasible', // V4
]);
const SEVERITY = {
  'anomaly.detected': 'warning', 'diagnosis.identified': 'warning', 'diagnosis.abstained': 'warning', 'recovery.failed': 'critical',
  'recovery.partial': 'warning', 'allocation.infeasible': 'critical', 'allocation.stage-infeasible': 'critical', 'allocation.stage-short': 'warning', 'approval.requested': 'action', 'supply.restricted': 'warning',
  'recovery.verified': 'success', 'anomaly.dismissed': 'success', 'sensor.dropout': 'info', 'sensor.outlier': 'info',
};

// ------------------------------------------------------------------ static
/** Factory topology: equipment, zones, tanks, sensors, pipes and the hypothesis catalogue. */
export function getTopology() {
  const tools = TOOLS.map((t, i) => ({
    id: t.name, index: i, zone: zoneId(t.zone), homeRecipe: t.home, qualifiedRecipes: [...t.qualified],
  }));
  const zones = ZONES.map((z, i) => ({ id: z.name, index: i, tools: z.tools.map(toolId), isolatable: z.isolatable,
    note: z.isolatable ? null : 'shares the recirculation return header; may not be valved off (pressure may be trimmed)' }));
  const nodes = [
    { id: 'FRESH', kind: 'source', label: 'Fresh water supply' },
    { id: 'UPW_PLANT', kind: 'treatment', label: 'UPW plant (RO + polishing)' },
    { id: 'UPW_TANK', kind: 'tank', label: 'UPW storage tank' },
    { id: 'HEADER', kind: 'header', label: 'UPW distribution header (shared meter M1)' },
    ...zones.map(z => ({ id: z.id, kind: 'zone', label: `Zone ${z.id}` })),
    ...tools.map(t => ({ id: t.id, kind: 'tool', label: `Wet bench ${t.id}`, zone: t.zone })),
    { id: 'RECLAIM_TANK', kind: 'tank', label: 'Reclaim tank (utility grade)' },
    { id: 'UTILITY', kind: 'consumer', label: 'Scrubbers + cooling-tower make-up' },
    { id: 'DRAIN', kind: 'sink', label: 'Drain / wastewater treatment' },
  ];
  const pipes = [
    { id: 'P_FEED', from: 'FRESH', to: 'UPW_PLANT', grade: 'fresh', sensor: null },
    { id: 'P_PRODUCT', from: 'UPW_PLANT', to: 'UPW_TANK', grade: 'UPW', sensor: 'FT_MAKEUP' },
    { id: 'P_REJECT', from: 'UPW_PLANT', to: 'RECLAIM_TANK', grade: 'reject', sensor: null },
    { id: 'P_HEADER', from: 'UPW_TANK', to: 'HEADER', grade: 'UPW', sensor: 'M1' },
    ...zones.map(z => ({ id: `P_${z.id}`, from: 'HEADER', to: z.id, grade: 'UPW', sensor: `PT_${z.id}` })),
    ...tools.map(t => ({ id: `P_${t.id}`, from: t.zone, to: t.id, grade: 'UPW', sensor: null })),
    ...tools.map(t => ({ id: `P_${t.id}_DRAIN`, from: t.id, to: 'DRAIN', grade: 'spent', sensor: null })),
    ...tools.map(t => ({ id: `P_${t.id}_RECLAIM`, from: t.id, to: 'RECLAIM_TANK', grade: 'rinse reclaim', sensor: null })),
    ...zones.map(z => ({ id: `P_${z.id}_FLUSH`, from: z.id, to: 'DRAIN', grade: 'flush', sensor: null })),
    { id: 'P_RECLAIM_UTIL', from: 'RECLAIM_TANK', to: 'UTILITY', grade: 'utility', sensor: null },
    { id: 'P_FRESH_UTIL', from: 'FRESH', to: 'UTILITY', grade: 'fresh', sensor: null },
    { id: 'P_OVERFLOW', from: 'RECLAIM_TANK', to: 'DRAIN', grade: 'utility', sensor: null },
  ];
  const sensors = [
    { id: 'M1', kind: 'flow', unit: 'L/min', location: 'P_HEADER', label: 'Shared header meter (only flow meter on the UPW side)' },
    { id: 'LT_UPW', kind: 'level', unit: 'L', location: 'UPW_TANK', label: 'UPW tank level' },
    { id: 'FT_MAKEUP', kind: 'flow', unit: 'L/min', location: 'P_PRODUCT', label: 'UPW make-up flow' },
    ...zones.map(z => ({ id: `PT_${z.id}`, kind: 'pressure', unit: 'bar', location: z.id, label: `${z.id} supply pressure` })),
    { id: 'LT_RECLAIM', kind: 'level', unit: 'L', location: 'RECLAIM_TANK', label: 'Reclaim tank level' },
    { id: 'MES', kind: 'state', unit: null, location: 'tools', label: 'Tool states and running lots (manufacturing execution system)' },
  ];
  return {
    contractVersion: CONTRACT_VERSION,
    units: { time: 'min', flow: 'L/min', volume: 'L', pressure: 'bar', probability: '0-1', information: 'nats', separation: 'sigma' },
    tools, zones, nodes, pipes, sensors,
    tanks: [
      { id: 'UPW_TANK', capacity: UPW.capacity, reserve: UPW.reserve, unit: 'L', grade: 'UPW' },
      { id: 'RECLAIM_TANK', capacity: RECLAIM.capacity, reserve: 0, unit: 'L', grade: 'utility' },
    ],
    upwPlant: { productCapLpm: UPW.productCap, recovery: UPW.recovery },
    reclaim: { rinseFraction: RECLAIM.fraction, servesOnly: 'UTILITY' },
    utilityDemandLpm: UTILITY.demand,
    utilityStages: [{ id: 'scrubber', label: 'Exhaust scrubbers', minLpm: UTILITY.scrubberMin, hard: true }, { id: 'cooling', label: 'Cooling-tower make-up', minLpm: UTILITY.demand - UTILITY.scrubberMin, hard: false }], // V4 (synthetic split)
    freshAllowanceLpm: FRESH.nominalCap,
    pressure: { nominalBar: P0_BAR, minFraction: P_MIN_FRAC },
    flushProcedure: { ...FLUSH },
    recipes: Object.fromEntries(Object.entries(RECIPES).map(([k, r]) => [k, { id: k, name: r.name, durationMin: recipeProfile(k).duration, totalL: recipeProfile(k).total,
      phases: r.phases.map(p => ({ name: p.name, minutes: p.min, drawLpm: p.draw, reclaimable: p.reclaim })) }])),
    hypotheses: HYPOTHESES.map(h => ({ id: h.id, kind: h.kind, label: h.label, location: hypLocation(h),
      magnitudeUnit: h.kind === 'bias' ? 'fraction (gain error)' : h.kind === 'none' ? null : 'L/min' })),
    waterGrades: [
      { id: 'UPW', use: 'all process steps; produced from fresh water only' },
      { id: 'utility', use: 'scrubbers and cooling-tower make-up only; never returned to UPW' },
    ],
  };
}

function hypLocation(h) {
  if (h.kind === 'tool') return { type: 'tool', id: toolId(h.index) };
  if (h.kind === 'leak') return { type: 'zone', id: zoneId(h.index) };
  if (h.kind === 'bias') return { type: 'sensor', id: 'M1' };
  return { type: 'none', id: null };
}

/** Scenario catalogue. Hidden fault details are omitted unless `judge` is true. */
export function listScenarios({ judge = false } = {}) {
  return PRESETS.map(p => ({ id: p.id, name: p.name, category: p.category, description: p.publicBlurb, ...(judge ? { judgeNote: p.judgeNote } : {}) }));
}

export function listPolicies() {
  return Object.entries(POLICIES).map(([id, p]) => ({ id, label: p.label, experiments: p.experiments !== 'none', localizes: p.localize, baseline: BASELINE_POLICIES.includes(id) }));
}

/** V4: water-allocation modes a session can run with. 'v3-rule' is the default. */
export function listAllocationModes() {
  return [
    { id: 'v3-rule', label: 'Priority rule with admission control (V3)', default: true,
      description: 'UPW make-up first, utility from reclaim then fresh; a due lot is held if starting it would take the UPW tank below its reserve.' },
    { id: 'optimized', label: 'Constrained allocation (V4)', default: false,
      description: 'Only while supply is restricted: a stage-priority split that protects the scrubber minimum, and a 90-minute lot-start plan that minimises weighted lateness (hot lots x10) under the reserve, with a lower-bound certificate.' },
  ];
}

/** Validate a custom scenario specification without starting it. */
export function validateScenario(spec) {
  try { makeScenario(spec); return { ok: true, errors: [] }; } catch (e) { return { ok: false, errors: e.details || [e.message] }; }
}

function buildScenario(sc) {
  if (!sc) sc = { preset: 'twins' };
  if (sc.preset) {
    const p = presetById(sc.preset);
    if (!p) throw new Error(`unknown preset ${sc.preset}`);
    return { scn: makeScenario(p.opts), meta: { source: 'preset', id: p.id, name: p.name, description: p.publicBlurb } };
  }
  if (sc.random != null) return { scn: randomScenario(sc.random), meta: { source: 'random', id: `random-${sc.random}`, name: 'Sealed random scenario', description: 'Random hidden fault (standard generator).' } };
  if (sc.stress != null) return { scn: stressScenario(sc.stress), meta: { source: 'stress', id: `stress-${sc.stress}`, name: 'Sealed stress scenario', description: 'Random hidden conditions from the harder, independent generator.' } };
  if (sc.spec) return { scn: makeScenario(sc.spec), meta: { source: 'custom', id: 'custom', name: sc.name || 'Custom scenario', description: sc.description || '' } };
  throw new Error('scenario must be { preset } | { random } | { stress } | { spec }');
}

// ------------------------------------------------------------------ session
export function createSession(config = {}) { return new FabtraceSession(config); }

export class FabtraceSession {
  /**
   * @param config {
   *   scenario: { preset: id } | { random: seed } | { stress: seed } | { spec: scenarioSpec, name? },
   *   policy: 'active' (default) | other key of listPolicies(),
   *   approval: 'interactive' (default) | 'auto',
   *   allocation: 'v3-rule' (default) | 'optimized'   (V4, see listAllocationModes())
   * }
   */
  constructor(config = {}) {
    this.config = JSON.parse(JSON.stringify({ scenario: config.scenario || { preset: 'twins' }, policy: config.policy || 'active', approval: config.approval || 'interactive', allocation: config.allocation || 'v3-rule' }));
    if (!POLICIES[this.config.policy]) throw new Error(`unknown policy ${this.config.policy}`);
    if (!ALLOCATION_MODES.includes(this.config.allocation)) throw new Error(`unknown allocation mode ${this.config.allocation}`);
    this.reset();
  }

  reset() {
    const { scn, meta } = buildScenario(this.config.scenario);
    this.scn = scn; this.meta = meta;
    this.ep = new Episode(scn, this.config.policy, { approval: this.config.approval, allocation: this.config.allocation });
    this.history = [];
    this.commands = [];
    this.truthRevealed = false;
    this.comparisons = {};
    return this;
  }

  get t() { return this.ep.t; }
  get done() { return this.ep.done; }
  get ctrl() { return this.ep.ctrl; }

  /** Advance up to n minutes. Stops early on a pending approval (and optionally on a decision). */
  step(n = 1, { stopOnDecision = false, stopOnApproval = true, force = false } = {}) {
    const startSeq = this.ctrl.seq;
    let advanced = 0, stoppedBy = null;
    if (!force && stopOnApproval && this.ctrl.pending) return this.result(0, 'approval', startSeq);
    while (advanced < n && !this.ep.done) {
      this.ep.step();
      this.record();
      advanced++;
      const fresh = this.ctrl.feed.filter(e => e.seq > startSeq);
      if (stopOnApproval && this.ctrl.pending && !force) { stoppedBy = 'approval'; break; }
      if (stopOnDecision && fresh.some(e => DECISION_EVENTS.has(e.type))) { stoppedBy = 'decision'; break; }
    }
    if (this.ep.done && !stoppedBy) stoppedBy = 'end';
    if (!stoppedBy) stoppedBy = 'count';
    return this.result(advanced, stoppedBy, startSeq);
  }

  /** Run until FABTRACE makes the next decision (or needs approval). */
  runToNextDecision({ maxMinutes = 400 } = {}) { return this.step(maxMinutes, { stopOnDecision: true }); }

  /** Run to the end of the shift. In interactive mode it stops whenever approval is needed. */
  runToEnd() { return this.step(Infinity); }

  result(advanced, stoppedBy, startSeq) {
    return { advanced, t: this.t, done: this.done, stoppedBy, events: this.eventsSince(startSeq), pendingApproval: this.pendingApproval() };
  }

  record() {
    const o = this.ep.plant.last.obs, c = this.ctrl;
    const row = c.minuteRows.get(o.t);
    const expected = row ? row.y0 + dot(row.A, c.base.mu) : null;
    const meter = typeof o.meter === 'number' ? o.meter / c.meterGain : null;
    this.history.push({
      t: o.t, meter: r2(meter), meterRaw: r2(o.meter), expected: r2(expected), residual: meter != null && expected != null ? r2(meter - expected) : null,
      validReading: row ? !row.missing && !row.outlier : false,
      tankLevel: r2(o.level), reclaimLevel: r2(o.reclaimLevel), makeup: r2(o.makeup), supplyCap: r2(o.supplyCap),
      pressure: o.pressure.map(r4), cusum: r2(Math.max(c.cusum.pos, c.cusum.neg)),
      leading: c.post && c.alarm ? hypId(c.post.best) : null, leadingP: c.post && c.alarm ? r4(c.post.prob[c.post.best]) : null,
    });
    // Outlier flags are decided one minute late; patch the previous entry.
    const prev = this.history[this.history.length - 2], prow = prev && c.minuteRows.get(prev.t);
    if (prev && prow && prow.outlier) prev.validReading = false;
  }

  // ------------------------------------------------------------------ approvals
  pendingApproval() { const p = this.ctrl.pending; return p ? proposalView(p) : null; }

  approve(id, { operator = 'operator', note = null } = {}) {
    const t = this.t - 1; // the controller's current decision minute
    const res = this.ctrl.approve(id, t, { operator, note });
    this.commands.push({ t: this.t, cmd: 'approve', id, operator, note });
    if (res.ok) this.ep.next.actions.push(...res.actions);
    return { ok: res.ok, reasons: res.reasons, proposal: proposalView(this.ctrl.proposals.find(p => p.id === id)) };
  }

  reject(id, { operator = 'operator', reason = null } = {}) {
    const t = this.t - 1;
    const res = this.ctrl.reject(id, t, { operator, reason });
    this.commands.push({ t: this.t, cmd: 'reject', id, operator, reason });
    return { ok: res.ok, reasons: res.reasons, proposal: proposalView(this.ctrl.proposals.find(p => p.id === id)) };
  }

  // ------------------------------------------------------------------ events
  eventsSince(seq = 0) {
    return this.ctrl.feed.filter(e => e.seq > seq).map(eventView);
  }

  // ------------------------------------------------------------------ snapshot
  /**
   * Full JSON state for rendering. `include` may limit heavy sections:
   * ['history', 'traces', 'lots', 'events'] (all by default).
   */
  snapshot({ include = ['history', 'traces', 'lots', 'events'], eventsSince = 0 } = {}) {
    const ep = this.ep, c = this.ctrl, t = this.t;
    const o = ep.plant.last ? ep.plant.last.obs : null;
    const sched = ep.plant.publicSchedule();
    const nar = narrative(c, t);
    const snap = {
      contractVersion: CONTRACT_VERSION,
      session: { scenario: this.meta, seed: this.scn.seed, policy: this.config.policy, policyLabel: POLICIES[this.config.policy].label, approval: this.config.approval, allocation: this.config.allocation, truthRevealed: this.truthRevealed },
      clock: { t, horizon: this.scn.horizon, done: this.done, lastObservedMinute: o ? o.t : null },
      status: {
        mode: c.mode, phase: phaseOf(c), headline: nar.headline, detail: nar.detail, confidence: confidenceLabel(c),
        insufficientEvidence: c.mode === 'unresolved' || c.mode === 'inconsistent',
        insufficientReason: c.mode === 'unresolved' ? 'insufficient-evidence' : c.mode === 'inconsistent' ? 'no-model-fits' : null,
        incident: c.incident,
      },
      plant: this.plantView(o, sched),
      network: this.networkView(o),
      sensorHealth: { meterNoiseDatasheet: this.scn.noise.meter, meterNoiseEstimate: r4(c.sigmaMeter()), dropouts: c.sensorStats.dropouts, outliersRejected: c.sensorStats.outliers, meterFlagged: c.meterGain !== 1, meterCorrectionGain: r4(c.meterGain),
        lotVariability: c.opt.lotEffects ? { relativeSd: r4(c.lotSd()), lotsMeasured: c.lotVar.n, note: 'upper 80% credible bound of the lot-to-lot draw variation, learnt online' } : null },
      investigation: this.investigationView(),
      experiments: c.experiments.map(experimentView),
      proposals: c.proposals.map(proposalView),
      pendingApproval: this.pendingApproval(),
      corrections: c.recoveries.map(recoveryView),
      production: this.productionView(sched),
      kpis: kpiView(this.ep), // V4
      water: this.waterView(),
      lastEventSeq: c.seq,
    };
    if (include.includes('lots')) snap.lots = sched.map(lotView);
    if (include.includes('history')) snap.history = this.history;
    if (include.includes('traces')) snap.traces = this.tracesView();
    if (include.includes('events')) snap.events = this.eventsSince(eventsSince);
    return snap;
  }

  plantView(o, sched) {
    const c = this.ctrl;
    if (!o) return { tools: TOOLS.map((tl, i) => ({ id: tl.name, zone: zoneId(tl.zone), state: 'idle' })), zones: ZONES.map(z => ({ id: z.name, state: 'normal' })), tanks: [], sensors: {} };
    return {
      tools: TOOLS.map((tl, i) => {
        const s = o.tools[i];
        const b = s.state === 'run' ? sched.find(x => x.id === s.batch) : null;
        const prof = b ? recipeProfile(b.recipe) : null;
        const nominal = b ? prof.draw[s.minute] : 0;
        return {
          id: tl.name, zone: zoneId(tl.zone), state: s.state, lot: b ? b.lot : null, recipe: b ? b.recipe : null,
          phase: b ? RECIPES[b.recipe].phases[prof.phase[s.minute]].name : null, minuteInRecipe: b ? s.minute : null, recipeMinutes: b ? b.duration : null,
          nominalDrawLpm: r2(nominal), expectedDrawLpm: r2(nominal * (1 + c.base.mu[i])), calibration: r4(c.base.mu[i]),
          flushRateLpm: s.state === 'flushing' ? r2(s.flushRate) : 0,
          suspicion: c.post && c.alarm ? r4(c.post.prob[1 + i]) : 0,
        };
      }),
      zones: ZONES.map((z, k) => ({
        id: z.name, state: o.zones ? o.zones[k].state : 'normal', pressureBar: r4(o.pressure[k]), commandedPressureFraction: r4(c.pressureAt(k, o.t)),
        isolatable: z.isolatable, flushRateLpm: o.zones ? r2(o.zones[k].flushRate) : 0,
        leakSuspicion: c.post && c.alarm ? r4(c.post.prob[1 + TOOLS.length + k]) : 0,
      })),
      tanks: [
        { id: 'UPW_TANK', levelL: r2(o.level), capacityL: UPW.capacity, reserveL: UPW.reserve, setpointL: UPW.setpoint, measured: true },
        { id: 'RECLAIM_TANK', levelL: r2(o.reclaimLevel), capacityL: RECLAIM.capacity, measured: true },
      ],
      sensors: { M1: r2(typeof o.meter === 'number' ? o.meter : null), FT_MAKEUP: r2(o.makeup), LT_UPW: r2(o.level), LT_RECLAIM: r2(o.reclaimLevel), ...Object.fromEntries(ZONES.map((z, k) => [`PT_${z.name}`, r4(o.pressure[k])])) },
      supply: { freshAllowanceLpm: r2(o.supplyCap), nominalLpm: FRESH.nominalCap, restricted: o.supplyCap < FRESH.nominalCap - 1e-9 },
      allocation: c.alloc ? { upwProductionLpm: r2(c.alloc.product), utilityFromReclaimLpm: r2(c.alloc.stages ? Math.min(c.alloc.utilFromReclaim, Math.max(0, o.reclaimLevel)) : c.alloc.utilFromReclaim), utilityFromFreshLpm: r2(c.alloc.utilFromFresh), utilityShortLpm: r2(c.alloc.short), productionCapLpm: r2(c.alloc.prodCap), upwLimited: !!c.alloc.upwLimited, ...allocationV4(c, o) } : null,
    };
  }

  /** Expected flow on every pipe (from schedule + calibration) and measured flow where a sensor exists. */
  networkView(o) {
    const c = this.ctrl;
    if (!o) return { pipes: [] };
    const tools = this.plantView(o, this.ep.plant.publicSchedule()).tools;
    const toolExp = tools.map(x => x.expectedDrawLpm || 0);
    const zoneExp = ZONES.map((z, k) => z.tools.reduce((s, i) => s + toolExp[i] + (tools[i].flushRateLpm || 0), 0) + (o.zones ? o.zones[k].flushRate : 0));
    const header = zoneExp.reduce((a, b) => a + b, 0);
    const meter = typeof o.meter === 'number' ? o.meter / c.meterGain : null;
    const a = c.alloc || { product: 0, utilFromReclaim: 0, utilFromFresh: 0 };
    const pipes = [
      { id: 'P_FEED', expectedLpm: r2(a.product / UPW.recovery), measuredLpm: r2(o.makeup / UPW.recovery), basis: 'make-up ÷ recovery' },
      { id: 'P_PRODUCT', expectedLpm: r2(a.product), measuredLpm: r2(o.makeup), basis: 'FT_MAKEUP' },
      { id: 'P_REJECT', expectedLpm: r2(a.product / UPW.recovery - a.product), measuredLpm: null, basis: 'computed' },
      { id: 'P_HEADER', expectedLpm: r2(header), measuredLpm: r2(meter), unexplainedLpm: meter != null ? r2(meter - header) : null, basis: 'M1 (bias-corrected if flagged)' },
      ...ZONES.map((z, k) => ({ id: `P_${z.name}`, expectedLpm: r2(zoneExp[k]), measuredLpm: null, basis: 'schedule + calibration' })),
      ...TOOLS.map((tl, i) => ({ id: `P_${tl.name}`, expectedLpm: r2(toolExp[i]), measuredLpm: null, basis: 'schedule + calibration' })),
      ...ZONES.map((z, k) => ({ id: `P_${z.name}_FLUSH`, expectedLpm: r2(o.zones ? o.zones[k].flushRate : 0), measuredLpm: null, basis: 'commanded flush' })),
      { id: 'P_RECLAIM_UTIL', expectedLpm: r2(a.utilFromReclaim), measuredLpm: null, basis: 'allocation' },
      { id: 'P_FRESH_UTIL', expectedLpm: r2(a.utilFromFresh), measuredLpm: null, basis: 'allocation' },
    ];
    return { pipes, note: 'Per-tool and per-zone flows are not metered; they are FABTRACE expectations. Only P_HEADER and P_PRODUCT are measured. The difference at the header is the unexplained flow.' };
  }

  investigationView() {
    const c = this.ctrl;
    const d = c.diagnosis;
    const diagnosis = d ? { hypothesis: hypId(d.h), label: HYPOTHESES[d.h].label, location: hypLocation(HYPOTHESES[d.h]), probability: r4(d.p),
      magnitude: { mean: r4(d.theta), sd: r4(d.sd), unit: HYPOTHESES[d.h].kind === 'bias' ? 'fraction' : 'L/min' }, onsetEstimate: fin(d.onset), identifiedAt: d.t, incident: d.incident,
      // V3 (additive)
      profile: d.profile || 'constant',
      intermittent: d.profile === 'intermittent' ? { rateWhenOn: r4(d.thetaOn), rateWhenOnSd: r4(d.thetaOnSd), dutyCycle: r4(d.duty), episodes: d.episodes ?? null, meanOnMinutes: r4(d.meanOnMin), meanOffMinutes: r4(d.meanOffMin) } : null,
      intervention: d.intervention ? interventionView(d.intervention) : null } : null;
    if (!c.alarm || !c.post) return { active: !!c.alarm, alarm: c.alarm ? alarmView(c.alarm) : null, hypotheses: [], credibleSet: [], ambiguity: [], diagnosis, entropy: null, fit: null, evidence: null, probabilityHistory: [] };
    const p = c.post;
    const amb = c.ambiguity();
    const rows = c.windowRows();
    return {
      active: true, alarm: alarmView(c.alarm),
      hypotheses: p.order.map(h => ({
        id: hypId(h), label: HYPOTHESES[h].label, kind: HYPOTHESES[h].kind, location: hypLocation(HYPOTHESES[h]),
        probability: r4(p.prob[h]), inCredibleSet: p.credible.includes(h),
        magnitude: h === 0 ? null : { mean: r4(p.mean[h]), sd: r4(p.sd[h]), unit: HYPOTHESES[h].kind === 'bias' ? 'fraction' : 'L/min' },
        onsetEstimate: h === 0 ? null : fin(p.onset[h]),
      })),
      credibleSet: p.credible.map(hypId),
      ambiguity: amb ? amb.pairs.map(x => ({ a: hypId(x.a), b: hypId(x.b), separationSigma: r2(x.sep), indistinguishable: x.sep < 1 })) : [],
      entropy: r4(p.entropy),
      fit: { z: r2(p.fitZ), ok: p.fitZ <= CTRL.fitReject, threshold: CTRL.fitReject },
      thresholds: { identifyAt: CTRL.identifyAt, dismissAt: CTRL.dismissAt, minMeterRows: CTRL.minRows, abstainAfterMin: CTRL.unresolvedAfter },
      evidence: { meterRows: rows.filter(r => r.kind === 'm').length, tankRows: rows.filter(r => r.kind === 'w').length, windowStart: c.alarm.winStart },
      diagnosis,
      probabilityHistory: c.postHistory.filter(x => x.t >= c.alarm.t).map(x => ({ t: x.t, entropy: r4(x.entropy), p: Object.fromEntries(x.prob.map((v, h) => [hypId(h), r4(v)])) })),
    };
  }

  tracesView() {
    const c = this.ctrl;
    const tr = c.traces(this.t - 1);
    if (!tr) return null;
    const mk = arr => arr.map(x => ({ t: x.t, expected: r2(x.y0), observed: r2(x.obs), byHypothesis: Object.fromEntries(tr.top.map((h, k) => [hypId(h), r2(x.hyp[k])])) }));
    return { hypotheses: tr.top.map(hypId), past: mk(tr.past), future: mk(tr.future) };
  }

  productionView(sched) {
    const done = sched.filter(b => b.status === 'done');
    return {
      lotsTotal: sched.length, lotsDone: done.length, lotsRunning: sched.filter(b => b.status === 'running').length,
      lotsPending: sched.filter(b => b.status === 'pending').length, lotsHeld: sched.filter(b => b.hold && b.status === 'pending').length,
      lotsScrapped: sched.filter(b => b.status === 'scrapped').length,
      lateStarts: sched.filter(b => b.actualStart != null && b.actualStart > b.latest).length,
      missedDeadlines: done.filter(b => b.finish > b.deadline).length,
      startDelayMinutes: sched.reduce((s, b) => s + (b.actualStart != null ? Math.max(0, b.actualStart - b.planned) : 0), 0),
      lotsMovedByFabtrace: sched.filter(b => b.start !== b.planned || b.reassigned).length,
    };
  }

  /** FABTRACE's own water accounting (no hidden truth): measured, expected, unexplained. */
  waterView() {
    const h = this.history;
    let measured = 0, expected = 0, unexplained = 0, n = 0;
    for (const x of h) if (x.validReading && x.meter != null && x.expected != null) { measured += x.meter; expected += x.expected; unexplained += x.meter - x.expected; n++; }
    const c = this.ctrl;
    const d = c.diagnosis;
    // Current loss-rate estimate: while investigating, the leading explanation's size;
    // after a diagnosis and before the correction is verified, the diagnosed size.
    let rate = 0;
    if (c.alarm && c.post && c.post.best !== 0 && HYPOTHESES[c.post.best].kind !== 'bias') rate = c.post.mean[c.post.best];
    else if (d && HYPOTHESES[d.h].kind !== 'bias' && ['awaiting-approval', 'declined', 'deferred', 'recovering', 'mitigated'].includes(c.mode)) rate = d.theta;
    return {
      basis: 'FABTRACE estimates from its own measurements; not ground truth',
      meteredVolumeL: r2(measured), expectedVolumeL: r2(expected), unexplainedVolumeL: r2(unexplained), validMinutes: n,
      currentUnexplainedLpm: r2(c.unexplainedNow ?? 0),
      estimatedLossRateLpm: r2(rate),
      diagnosticWaterUsedL: r2(this.ep.plant.outages.filter(o => o.purpose === 'test' && o.began != null).reduce((s, o) => s + o.flushRate * Math.min(o.flushMinutes, Math.max(0, this.t - (o.began + o.duration))), 0)),
      costPerLitreLost: r4(waterLossCost(1).total), currency: COST_ASSUMPTIONS.currency, costStatus: COST_ASSUMPTIONS.status,
    };
  }

  // ------------------------------------------------------------------ judge view & results
  /** Hidden truth (judge view). Calling it is recorded and shown in later snapshots. */
  revealTruth() {
    if (!this.truthRevealed) {
      this.truthRevealed = true;
      // Same sequence as controller events so eventsSince/lastEventSeq stay consistent.
      // The controller never reads its own feed, so this cannot influence decisions.
      this.ctrl.emit(this.t, 'judge.truth_revealed', 'Truth revealed (judge view)', 'The hidden fault is now shown to the viewer. The controller remains blind to it.', {});
    }
    const p = this.ep.plant, f = this.scn.fault;
    const comps = faultComponents(f).map((c, k) => ({
      type: c.type, target: c.type === 'tool' ? toolId(c.target) : c.type === 'leak' ? zoneId(c.target) : 'M1',
      hypothesis: hypId(truthHypothesis(c)), magnitude: c.magnitude, unit: c.type === 'bias' ? 'fraction' : 'L/min',
      onset: c.onset, profile: c.profile || 'step', active: p.components[k].active, clearedAt: p.components[k].cleared,
      ...(c.profile === 'ramp' ? { rampMinutes: c.rampMinutes } : {}), ...(c.profile === 'intermittent' ? { period: c.period, onMinutes: c.onMinutes } : {}),
    }));
    const L = p.ledger;
    return {
      faultType: f.type, components: comps,
      ledger: { leakL: r2(L.leak), toolExcessL: r2(L.toolExcess), avoidableLossL: r2(L.leak + L.toolExcess), freshInL: r2(L.freshIn), reclaimUsedL: r2(L.reclaimUsed), dischargeL: r2(L.discharge), diagnosticFlushL: r2(L.flushDiagnostic), maintenanceFlushL: r2(L.flushMaintenance), utilityShortL: r2(L.utilityShort) },
      hiddenPlant: { drawMismatch: Object.fromEntries(p.hidden.mismatch.map((m, i) => [toolId(i), r4(m)])), leakExponent: r4(p.hidden.n1), realism: this.scn.realism, trueMeterNoise: this.scn.noise.meter * this.scn.realism.noiseScale },
      trueLossSeries: p.trace.map(x => ({ t: x.t, leakLpm: r2(x.leak), excessLpm: r2(x.excess), trueHeaderFlowLpm: r2(x.meterTrue) })),
    };
  }

  /** Outcome metrics and impact (truth-based). Available once the shift ended or the truth was revealed. */
  results({ assumptions } = {}) {
    if (!this.done && !this.truthRevealed) return { available: false, reason: 'finish the shift or call revealTruth() first' };
    const m = this.ep.metrics(); delete m.runtimeMs;
    return { available: true, simulationOnly: true, metrics: m, impact: runImpact(m, { ...COST_ASSUMPTIONS, ...(assumptions || {}) }) };
  }

  /**
   * Run the same scenario (same workload, hidden fault and sensor noise) under
   * other policies to the end of the shift, auto-approved, and compare. Typical:
   * compare(['unmonitored', 'conventional', 'passive']). Truth-based: judge view.
   */
  compare(policies = ['unmonitored', 'passive'], { assumptions } = {}) {
    const a = { ...COST_ASSUMPTIONS, ...(assumptions || {}) };
    const own = new Episode(this.scn, this.config.policy, { approval: 'auto', allocation: this.config.allocation }); const mine = own.run(); delete mine.runtimeMs;
    const out = { simulationOnly: true, scenario: this.meta, reference: { policy: this.config.policy, metrics: mine, impact: runImpact(mine, a), lossSeries: cumulativeLoss(own) }, others: [] };
    for (const pol of policies) {
      const ep = new Episode(this.scn, pol, { approval: 'auto', allocation: this.config.allocation }); const m = ep.run(); delete m.runtimeMs;
      out.others.push({ policy: pol, label: POLICIES[pol].label, metrics: m, impact: runImpact(m, a), lossSeries: cumulativeLoss(ep), versusReference: compareImpact(mine, m, a) });
    }
    out.note = 'The reference run is auto-approved so the comparison is like-for-like; interactive approvals in this session are not replayed.';
    return out;
  }

  /**
   * V4: run this scenario and policy to the end under both allocation modes,
   * auto-approved, and compare production, safety minimums and water. Truth-based
   * (judge view). Fault diagnosis is unaffected by the mode unless a shortage occurs.
   */
  compareAllocation() {
    const run = mode => { const ep = new Episode(this.scn, this.config.policy, { approval: 'auto', allocation: mode }); const m = ep.run(); delete m.runtimeMs; return m; };
    const keys = ['lotsCompleted', 'lateStarts', 'hotLateStarts', 'unstartedLots', 'weightedTardiness', 'starvedLots', 'starvedPreventable',
      'scrubberShortL', 'scrubberShortUnavoidableL', 'scrubberShortPreventableL', 'coolingShortL', 'minUPW', 'freshIn', 'netFresh', 'netFreshPerCompletedLot',
      'recyclingRate', 'reclaimOverflow', 'plans', 'plansOptimalWithinModel', 'maxPlanGap', 'outcome', 'identified', 'avoidableLoss'];
    const pick = m => Object.fromEntries(keys.map(k => [k, typeof m[k] === 'number' ? r2(m[k]) : m[k]]));
    const v3 = run('v3-rule'), opt = run('optimized');
    return { simulationOnly: true, scenario: this.meta, policy: this.config.policy, modes: { 'v3-rule': pick(v3), optimized: pick(opt) },
      note: 'Same scenario, workload, fault and noise. Optimized allocation acts only while supply is restricted; without a shortage both columns are identical. Tardiness counts lots never started (charged to shift end plus a deferral penalty); water is net of tank inventory change.' };
  }

  /** Commands issued in this session (approvals/rejections), enough to replay it exactly. */
  exportReplay() { return { contractVersion: CONTRACT_VERSION, config: this.config, commands: this.commands.slice(), t: this.t }; }

  static replay(rec) {
    const s = new FabtraceSession(rec.config);
    for (const cmd of rec.commands) {
      while (s.t < cmd.t) s.step(1, { force: true });
      if (cmd.cmd === 'approve') s.approve(cmd.id, { operator: cmd.operator, note: cmd.note });
      else s.reject(cmd.id, { operator: cmd.operator, reason: cmd.reason });
    }
    while (s.t < rec.t) s.step(1, { force: true });
    return s;
  }
}

function cumulativeLoss(ep) {
  let s = 0;
  return ep.plant.trace.map(x => { s += x.leak + x.excess; return { t: x.t, cumulativeLossL: r2(s) }; });
}

// ------------------------------------------------------------------ views
function eventView(e) {
  const d = e.data || {};
  const refs = {};
  if (d.h) refs.hypothesis = d.h;
  if (d.exp) refs.experiment = d.exp;
  if (d.proposal) refs.proposal = d.proposal;
  if (d.recovery) refs.correction = d.recovery;
  if (d.lot) refs.lot = d.lot;
  const data = {};
  for (const [k, v] of Object.entries(d)) if (['number', 'string', 'boolean'].includes(typeof v) || v === null) data[k] = typeof v === 'number' ? r4(v) : v;
  if (Array.isArray(d.credible)) data.credible = d.credible;
  if (Array.isArray(d.reasons)) data.reasons = d.reasons;
  return { seq: e.seq, t: e.t, type: e.type, severity: SEVERITY[e.type] || 'info', title: e.title, text: e.text, refs, data };
}

function alarmView(a) {
  return { raisedAt: a.t, changeEstimate: a.tau, direction: a.dir, meanExcessLpm: r2(a.excess), windowStart: a.winStart, source: a.source || 'cusum', incident: a.incident };
}

function candidateView(c) {
  const base = { kind: c.kind, description: describe(c) };
  if (c.kind === 'shift') return { ...base, lot: c.lot, tool: toolId(c.tool), fromMinute: c.from, toMinute: c.to, deltaMinutes: c.delta, deadline: c.deadline };
  return { ...base, zone: zoneId(c.zone), fromMinute: c.from, toMinute: c.to, ...(c.kind === 'pressure' ? { pressureFraction: c.value } : { flushMinutes: c.flushMinutes || 0 }) };
}

function experimentView(e) {
  return {
    id: e.id, incident: e.incident, status: e.closedAt != null ? 'observed' : 'running', proposedAt: e.t, startedAt: e.startedAt ?? e.t, closedAt: e.closedAt ?? null, observationEnds: e.windowEnd,
    plan: candidateView(e),
    target: { pair: [hypId(e.h1), hypId(e.h2)], labels: [HYPOTHESES[e.h1].label, HYPOTHESES[e.h2].label] },
    rationale: {
      text: e.explanation, what: e.what, why: e.why,
      separationNowSigma: r2(e.sepNow), separationWithoutSigma: r2(e.sepBefore), separationWithSigma: r2(e.sepAfter),
      expectedInfoGainNats: r4(e.gain), costNats: r4(e.cost), netValueNats: r4(e.net), costBreakdown: e.costBreakdown ? Object.fromEntries(Object.entries(e.costBreakdown).map(([k, v]) => [k, r4(v)])) : null,
      horizonsMin: e.horizons, delayMinutes: e.delayMinutes ?? 0, waterLitres: e.waterCost ?? 0,
    },
    alternatives: (e.alternatives || []).map(x => ({ description: x.text, kind: x.kind, infoGainNats: r4(x.gain), costNats: r4(x.cost), netNats: r4(x.net), chosen: x.chosen })),
    rejectedOptions: (e.rejected || []).map(x => ({ kind: x.kind, lot: x.lot ?? null, tool: x.tool != null ? toolId(x.tool) : null, zone: x.zone != null ? zoneId(x.zone) : null, reason: x.reason })),
    preview: e.preview ? { hypotheses: [hypId(e.h1), hypId(e.h2)], withoutChange: e.preview.base.map(p => ({ t: p.t, expected: r2(p.y0), a: r2(p.y0 + p.a), b: r2(p.y0 + p.b) })), withChange: e.preview.plan.map(p => ({ t: p.t, expected: r2(p.y0), a: r2(p.y0 + p.a), b: r2(p.y0 + p.b) })) } : null,
    outcome: e.closedAt != null ? {
      verdict: e.verdict, summary: e.summary, text: e.result, entropyBefore: r4(e.entropyBefore), entropyAfter: r4(e.entropyAfter),
      probabilityBefore: Object.fromEntries(e.probBefore.map((v, h) => [hypId(h), r4(v)])), probabilityAfter: Object.fromEntries(e.probAfter.map((v, h) => [hypId(h), r4(v)])),
    } : null,
  };
}

function proposalView(p) {
  if (!p) return null;
  return {
    id: p.id, category: p.category, status: p.status, title: p.title, summary: p.summary, createdAt: p.createdAt,
    expiresAt: Number.isFinite(p.expiresAt) ? p.expiresAt : null, decidedAt: p.decidedAt, decidedBy: p.decidedBy, note: p.note, reasons: p.reasons || [],
    consequences: p.consequences,
    actions: p.actions.map(actionView),
    experiment: p.exp ? candidateView(p.exp) : null,
    assessment: p.plan?.assessment ? interventionView(p.plan.assessment) : null, // V3 (additive)
  };
}

function actionView(a) {
  if (a.type === 'shift') return { type: 'shift', lot: a.lot ?? null, batchId: a.id, startMinute: a.start, text: `start ${a.lot ?? 'lot ' + a.id} at ${a.start} min` };
  if (a.type === 'reassign') return { type: 'reassign', lot: a.lot ?? null, batchId: a.id, tool: toolId(a.tool), startMinute: a.start, text: `run ${a.lot ?? 'lot ' + a.id} on ${toolId(a.tool)} at ${a.start} min` };
  if (a.type === 'pressure') return { type: 'pressure', zone: zoneId(a.zone), fraction: a.value, fromMinute: a.from, toMinute: Number.isFinite(a.to) ? a.to : null, purpose: a.purpose, text: `${zoneId(a.zone)} to ${Math.round(a.value * 100)}% pressure` };
  if (a.type === 'outage') return { type: a.purpose === 'test' ? 'isolation-test' : a.kind === 'tool' ? 'maintenance' : 'isolate-and-repair', target: a.kind === 'tool' ? toolId(a.target) : zoneId(a.target), startMinute: a.start, durationMinutes: a.duration, purpose: a.purpose, text: a.reason };
  if (a.type === 'flagMeter') return { type: 'flag-meter', target: 'M1', text: 'flag the shared meter and correct its readings' };
  return { type: a.type, text: a.type };
}

function recoveryView(r) {
  const target = r.kind === 'flag' ? 'M1' : r.target == null ? null : r.kind === 'maintenance' || r.kind === 'avoid' ? toolId(r.target) : zoneId(r.target);
  return {
    id: r.id, incident: r.incident, kind: r.kind, target, hypothesis: r.hypothesis, status: r.status, approvedAt: r.approvedAt, window: r.window,
    completedAt: r.completedAt, verifiedAt: r.verifiedAt, summary: r.summary, verdict: r.verdict,
    beforeAfter: { before: r4(r.before), after: r4(r.after), afterSd: r4(r.afterSd), unit: r.kind === 'flag' ? 'fraction' : 'L/min', remainingFraction: r.after != null && r.before ? r4(r.after / r.before) : null },
    verification: r.verification ? { plannedMinutes: r.verification.plannedMinutes, maxMinutes: r.verification.maxMinutes, minutesObserved: r.verification.minutes ?? null, readings: r.verification.readings ?? null, profile: r.verification.profile, reason: r.verification.reason ?? null } : null, // V3 (additive)
  };
}

/** V3: the "should we intervene now?" assessment (decision.js), rounded for display. */
function interventionView(a) {
  const e = a.economics;
  return {
    option: a.option, reason: a.reason, confidence: r4(a.confidence ?? null),
    expectedWaterSavedL: r4(a.expectedWaterSavedL), expectedWaterSavedLowL: r4(a.expectedWaterSavedLowL), interventionWaterL: r4(a.interventionWaterL), netWaterL: r4(a.netWaterL),
    activeMinutesAfterFix: a.activeMinutesAfterFix, delayMinutes: a.delayMinutes, downtimeMinutes: a.downtimeMinutes,
    economics: e ? { status: e.status, currency: e.currency, waterSavedValue: r4(e.waterSavedValue), interventionWaterValue: r4(e.interventionWaterValue), interventionFixed: r4(e.interventionFixed), productionCost: r4(e.productionCost), net: r4(e.net), breakEvenWaterCostPerM3: r4(e.breakEvenWaterCostPerM3), currentWaterCostPerM3: r4(e.currentWaterCostPerM3), note: e.note } : null,
    alternatives: (a.alternatives || []).map(x => ({ ...x, netWaterL: r4(x.netWaterL ?? null), netWaterLowL: r4(x.netWaterLowL ?? null) })),
  };
}

function lotView(b) {
  return {
    id: b.lot, batchId: b.id, tool: toolId(b.tool), recipe: b.recipe, status: b.status, hot: b.locked, held: b.hold, reassigned: b.reassigned,
    plannedStart: b.planned, scheduledStart: b.start, actualStart: b.actualStart, finish: b.finish, earliestStart: b.earliest, latestStart: b.latest, deadline: b.deadline,
    durationMin: b.duration, requiredL: b.required, shiftedByMinutes: b.start - b.planned,
  };
}

export { PRESETS, COST_ASSUMPTIONS, DEFAULTS };

// ------------------------------------------------------------------ V4 helpers
function allocationV4(c, o) {
  const a = c.alloc;
  const util = a.utilFromReclaim + a.utilFromFresh;
  const scrub = Math.min(UTILITY.scrubberMin, util);
  const stages = a.stages ? a.stages.map(x => ({ id: x.id, minLpm: x.minLpm, allocatedLpm: r2(x.allocatedLpm), ...(x.guaranteedLpm != null ? { guaranteedLpm: r2(x.guaranteedLpm) } : {}), hard: x.hard, met: x.met }))
    : [{ id: 'scrubber', minLpm: UTILITY.scrubberMin, allocatedLpm: r2(scrub), hard: true, met: scrub >= UTILITY.scrubberMin - 1e-9 },
       { id: 'upw', minLpm: null, allocatedLpm: r2(a.product), hard: false, met: !a.upwLimited },
       { id: 'cooling', minLpm: UTILITY.demand - UTILITY.scrubberMin, allocatedLpm: r2(util - scrub), hard: false, met: util - scrub >= UTILITY.demand - UTILITY.scrubberMin - 1e-9 }];
  const p = c.plan;
  return {
    mode: c.allocMode,
    active: !!a.stages || (!!p && p.t >= (o.t ?? 0) - 1),
    stages,
    hardInfeasible: !!a.hardInfeasible,
    plan: p ? {
      madeAt: p.t, horizonMin: p.horizonMin, productionForecastLpm: r2(p.prodCapLpm),
      lots: p.lots.map(l => ({ lot: l.lot, tool: TOOLS[l.tool].name, hot: l.hot, scheduledStart: l.scheduledStart, latestStart: l.latest, plannedStart: l.plannedStart, deferred: l.deferred, tardinessMin: l.tardinessMin })),
      objective: r2(p.objective), ruleObjective: r2(p.edfObjective), lowerBound: r2(p.lowerBound), gap: r2(p.gap),
      optimalWithinModel: p.optimalWithinModel, searchExhausted: p.decoderSearchExhausted, baseFeasible: p.baseFeasible !== false, status: p.status,
      claim: p.baseFeasible === false ? 'no feasible plan: running work alone already falls below the UPW reserve in the planning model; lots are deferred and no optimality claim is made' : p.optimalWithinModel ? 'optimal within the planning model (meets a lower bound valid for every feasible plan)' : p.lowerBound <= 1e-9 ? 'best plan found; lower bound not informative, no optimality claim' : `best plan found; at most ${r2(p.gap)} weighted minutes above the lower bound`,
    } : null,
  };
}

function kpiView(ep) {
  const L = ep.plant.ledger, b = ep.plant.batches;
  const done = b.filter(x => x.status === 'done').length;
  return {
    basis: 'simulated plant totals since the start of the shift (no fault information)',
    freshIntakeL: r2(L.freshIn), reclaimUsedL: r2(L.reclaimUsed), reclaimOverflowL: r2(L.reclaimOverflow),
    recyclingRate: L.reclaimUsed + L.freshIn > 0 ? r4(L.reclaimUsed / (L.reclaimUsed + L.freshIn)) : null,
    recyclingRateDefinition: 'recycled water used / (recycled water used + fresh water drawn), as in the PUB recycling requirement',
    lotsCompleted: done, freshPerCompletedLotL: done ? r2(L.freshIn / done) : null,
    diagnosticWaterL: r2(L.flushDiagnostic), scrubberShortL: r2(L.scrubberShort), coolingShortL: r2(L.coolingShort),
  };
}
