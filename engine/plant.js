// Static description of the modelled production section, plus scenario and
// workload generation. All numbers are synthetic demonstration parameters chosen
// to be plausible in order of magnitude; none is an industrial specification.
// Units: litres (L), minutes (min), L/min, bar.

import { seqRng, S } from './rng.js';

export const P0_BAR = 4.0;              // nominal distribution pressure
export const P_MIN_FRAC = 0.95;         // modelled lower pressure limit (fraction of nominal)

export const UPW = {
  capacity: 8000,      // L, ultrapure-water storage
  initial: 4200,       // L
  setpoint: 5600,      // L, level the make-up controller aims for
  reserve: 600,        // L, inventory that admission control will not plan to use
  productCap: 90,      // L/min, maximum UPW production
  recovery: 0.75,      // product / feed of the UPW plant (rest is RO reject)
};
export const RECLAIM = {
  capacity: 2500, initial: 700,
  fraction: 0.6,       // share of rinse-phase draw that meets reclaim quality limits
};
export const UTILITY = {
  demand: 30,          // L/min, scrubbers + cooling-tower make-up (utility grade)
  // V4: the utility load as two stages. Exhaust scrubbers have a hard minimum
  // (safety); cooling-tower make-up is soft (the basin buffers short cuts).
  // The 15/15 split is a synthetic assumption, roughly in line with the PUB guide's
  // similar shares for scrubbers and cooling towers; it is not a site figure.
  scrubberMin: 15,
};
export const FRESH = { nominalCap: 160 }; // L/min, site fresh-water allowance for this section

// Post-outage flushing (V2). A branch that has been valved off, or a tool whose
// flow path was opened for maintenance, holds stagnant water and is flushed to
// drain before production resumes. Rates and durations are synthetic engineering
// assumptions; the principle (avoid returning stagnant UPW to a process) is
// standard UPW practice. The flushed volume is public, commanded water: it is
// part of the controller's expected flow, and it is reported as diagnostic or
// maintenance water cost.
export const FLUSH = { zoneMinutes: 3, zoneRate: 12, toolMinutes: 2, toolRate: 10 };

// Recipe phases: minutes and nominal UPW draw (L/min). `reclaim` marks rinse
// phases whose spent water is eligible for the reclaim tank.
export const RECIPES = {
  A: { name: 'SC1 clean + quick-dump rinse', phases: [
    { name: 'pre-rinse', min: 6, draw: 11, reclaim: true },
    { name: 'SC1 chemical', min: 8, draw: 3, reclaim: false },
    { name: 'quick-dump rinse', min: 10, draw: 15, reclaim: true },
    { name: 'final rinse', min: 6, draw: 9, reclaim: true },
  ] },
  B: { name: 'HF dip + cascade rinse', phases: [
    { name: 'HF dip', min: 4, draw: 4, reclaim: false },
    { name: 'cascade rinse', min: 10, draw: 16, reclaim: true },
    { name: 'spin rinse', min: 8, draw: 7, reclaim: true },
    { name: 'final rinse', min: 4, draw: 12, reclaim: true },
  ] },
};

const profiles = {};
/** Per-minute nominal draw, phase index and reclaim flag for a recipe. */
export function recipeProfile(key) {
  if (profiles[key]) return profiles[key];
  const draw = [], phase = [], reclaim = [];
  RECIPES[key].phases.forEach((p, i) => {
    for (let k = 0; k < p.min; k++) { draw.push(p.draw); phase.push(i); reclaim.push(p.reclaim); }
  });
  profiles[key] = { draw, phase, reclaim, duration: draw.length, total: draw.reduce((a, b) => a + b, 0) };
  return profiles[key];
}

export const TOOLS = [
  { name: 'T1', zone: 0, home: 'A', qualified: ['A'] },
  { name: 'T2', zone: 0, home: 'A', qualified: ['A'] },
  { name: 'T3', zone: 1, home: 'A', qualified: ['A', 'B'] },
  { name: 'T4', zone: 1, home: 'B', qualified: ['A', 'B'] },
  { name: 'T5', zone: 2, home: 'B', qualified: ['B'] },
  { name: 'T6', zone: 2, home: 'B', qualified: ['B'] },
];
// Z2 shares the recirculation return header with the UPW loop, so in this model it
// may not be valved off for a test (only its pressure may be trimmed).
export const ZONES = [
  { name: 'Z1', tools: [0, 1], isolatable: true },
  { name: 'Z2', tools: [2, 3], isolatable: false },
  { name: 'Z3', tools: [4, 5], isolatable: true },
];
export const NT = TOOLS.length, NZ = ZONES.length;

// The eleven primary hypotheses.
export const HYPOTHESES = [
  { id: 'H0', kind: 'none', label: 'Normal operation' },
  ...TOOLS.map((t, i) => ({ id: `T${i + 1}`, kind: 'tool', index: i, label: `${t.name} over-consuming` })),
  ...ZONES.map((z, i) => ({ id: `Z${i + 1}`, kind: 'leak', index: i, label: `Leak in ${z.name}` })),
  { id: 'MB', kind: 'bias', label: 'Shared meter bias' },
];
export const NH = HYPOTHESES.length;

/** Map a hidden fault to its hypothesis index (evaluation only). */
export function truthHypothesis(fault) {
  if (!fault || fault.type === 'none') return 0;
  if (fault.type === 'tool') return 1 + fault.target;
  if (fault.type === 'leak') return 1 + NT + fault.target;
  if (fault.type === 'bias') return NH - 1;
  return -1; // outside the modelled hypothesis set (e.g. a double fault)
}

export const DEFAULTS = {
  horizon: 360,
  noise: { meter: 0.35, level: 6, makeup: 0.2, pressure: 0.01 },
  slack: 12,
  lockedFrac: 0.15,
  syncProb: 0.75,
  supply: null, // { start, end, cap } fresh-water restriction in L/min
  // V2 realism block. Zero/identity values reproduce V1 physics exactly.
  realism: {
    lotVar: 0,        // sd of per-lot multiplicative draw deviation (fraction)
    driftPerHour: 0,  // sd of the hourly random-walk drift of each tool's draw (fraction)
    dropout: 0,       // probability that a header-meter reading is missing
    spikeProb: 0,     // probability of a single-minute meter spike
    spikeSize: 8,     // spike size in multiples of the meter noise
    noiseScale: 1,    // true meter noise / datasheet meter noise (datasheet stays scn.noise.meter)
    leakBy: 0,        // fraction of a leak that still flows through a closed isolation valve
    mismatchSd: 0.02, // sd of each tool's fixed draw mismatch (controller prior assumes 0.03)
    n1Range: [1.05, 1.35], // hidden leakage pressure exponent range (controller assumes 1.2)
  },
};

export const FAULT_PROFILES = ['step', 'ramp', 'intermittent'];

/**
 * Build a full scenario. `fault` is hidden ground truth: it is consumed by the
 * plant simulator and the evaluator only, never by the controller.
 */
export function makeScenario(opts = {}) {
  const seed = opts.seed ?? 7;
  const scn = {
    seed,
    horizon: opts.horizon ?? DEFAULTS.horizon,
    noise: { ...DEFAULTS.noise, ...(opts.noise || {}) },
    slack: opts.slack ?? DEFAULTS.slack,
    lockedFrac: opts.lockedFrac ?? DEFAULTS.lockedFrac,
    syncProb: opts.syncProb ?? DEFAULTS.syncProb,
    supply: opts.supply ?? null,
    supplyEvents: (opts.supplyEvents || []).map(e => ({ ...e })),
    realism: { ...DEFAULTS.realism, ...(opts.realism || {}) },
    flush: { ...FLUSH, ...(opts.flush || {}) },
    upwInitial: opts.upwInitial ?? UPW.initial,
    fault: normaliseFault(opts.fault),
  };
  validateScenario(scn);
  return scn;
}

function normaliseComponent(f) {
  const out = { type: f.type, onset: f.onset ?? 40, magnitude: f.magnitude ?? 4 };
  if (f.type === 'tool' || f.type === 'leak') out.target = f.target ?? 0;
  if (f.profile && f.profile !== 'step') {
    out.profile = f.profile;
    if (f.profile === 'ramp') out.rampMinutes = f.rampMinutes ?? 60;
    if (f.profile === 'intermittent') { out.period = f.period ?? 20; out.onMinutes = f.onMinutes ?? 8; }
  }
  return out;
}

function normaliseFault(f) {
  if (!f || f.type === 'none') return { type: 'none' };
  if (f.type === 'double') {
    // V1 shape kept for compatibility: two tool faults of equal size and onset.
    const targets = f.targets ?? [0, 3];
    return { type: 'double', targets, onset: f.onset ?? 40, magnitude: f.magnitude ?? 4,
      components: targets.map(target => normaliseComponent({ type: 'tool', target, magnitude: f.magnitude ?? 4, onset: f.onset ?? 40 })) };
  }
  if (f.type === 'multi') return { type: 'multi', components: (f.components || []).map(normaliseComponent) };
  return normaliseComponent(f);
}

/** The physical fault components of a (normalised) fault, for the simulator and evaluator. */
export function faultComponents(f) {
  if (!f || f.type === 'none') return [];
  if (f.components) return f.components;
  return [f];
}

export function validateScenario(scn) {
  const errs = [];
  const num = (v, lo, hi, name) => { if (!(Number.isFinite(v) && v >= lo && v <= hi)) errs.push(`${name} must be between ${lo} and ${hi}`); };
  num(scn.horizon, 60, 1440, 'horizon');
  num(scn.slack, 0, 30, 'slack');
  num(scn.lockedFrac, 0, 1, 'locked fraction');
  num(scn.noise.meter, 0.01, 5, 'meter noise');
  num(scn.noise.level, 0.1, 50, 'level noise');
  num(scn.upwInitial, 0, UPW.capacity, 'initial UPW inventory');
  const f = scn.fault;
  if (!['none', 'tool', 'leak', 'bias', 'double', 'multi'].includes(f.type)) errs.push('unknown fault type');
  if (f.type === 'multi' && !(f.components.length >= 1 && f.components.length <= 3)) errs.push('a multi fault needs 1 to 3 components');
  for (const c of faultComponents(f)) {
    if (!['tool', 'leak', 'bias'].includes(c.type)) { errs.push('unknown fault type'); continue; }
    num(c.onset, 0, scn.horizon, 'fault onset');
    if (c.type === 'bias') num(Math.abs(c.magnitude), 0, 0.3, 'meter bias');
    else num(c.magnitude, 0, 20, 'fault magnitude');
    if (c.type === 'tool') num(c.target, 0, NT - 1, 'tool');
    if (c.type === 'leak') num(c.target, 0, NZ - 1, 'zone');
    if (c.profile && !FAULT_PROFILES.includes(c.profile)) errs.push('unknown fault profile');
    if (c.profile === 'ramp') num(c.rampMinutes, 1, 600, 'ramp minutes');
    if (c.profile === 'intermittent') { num(c.period, 2, 240, 'intermittent period'); num(c.onMinutes, 1, c.period - 1, 'intermittent on-minutes'); }
  }
  for (const [i, sv] of [scn.supply, ...scn.supplyEvents].entries()) {
    if (!sv) continue;
    const lbl = i === 0 ? 'restricted supply' : 'supply event cap';
    num(sv.cap, 0, FRESH.nominalCap, lbl);
    num(sv.start, 0, scn.horizon, 'restriction start');
    num(sv.end, sv.start, scn.horizon + 1, 'restriction end');
  }
  const R = scn.realism;
  num(R.lotVar, 0, 0.2, 'lot variability');
  num(R.driftPerHour, 0, 0.1, 'draw drift');
  num(R.dropout, 0, 0.5, 'meter dropout probability');
  num(R.spikeProb, 0, 0.2, 'spike probability');
  num(R.spikeSize, 0, 50, 'spike size');
  num(R.noiseScale, 0.1, 5, 'noise scale');
  num(R.leakBy, 0, 0.5, 'valve leak-by');
  num(R.mismatchSd, 0, 0.1, 'draw mismatch sd');
  if (!(Array.isArray(R.n1Range) && R.n1Range.length === 2 && R.n1Range[0] >= 0.3 && R.n1Range[1] <= 2.5 && R.n1Range[0] <= R.n1Range[1])) errs.push('leak exponent range must be within 0.3–2.5');
  num(scn.flush.zoneMinutes, 0, 30, 'zone flush minutes'); num(scn.flush.toolMinutes, 0, 30, 'tool flush minutes');
  num(scn.flush.zoneRate, 0, 60, 'zone flush rate'); num(scn.flush.toolRate, 0, 60, 'tool flush rate');
  if (errs.length) { const e = new Error(`Invalid scenario: ${errs.join('; ')}`); e.details = errs; throw e; }
}

/** Hidden plant parameters that differ from the controller's nominal model. */
export function hiddenParams(scn) {
  const r = seqRng(scn.seed, S.HIDDEN);
  // Per-tool draw mismatch: ~N(0, 2%), clipped to ±5%. The controller only knows N(0, 3%).
  const R = scn.realism || DEFAULTS.realism;
  const sdm = R.mismatchSd ?? 0.02, clip = Math.max(0.05, 2.5 * sdm);
  const mismatch = TOOLS.map(() => {
    const g = Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
    return Math.max(-clip, Math.min(clip, sdm * g));
  });
  // Leakage pressure exponent (FAVAD-style N1); the controller assumes 1.2.
  const [lo, hi] = R.n1Range ?? [1.05, 1.35];
  const n1 = lo + (hi - lo) * r();
  return { mismatch, n1 };
}

/** Batch schedule for the horizon. Deterministic from the seed. */
export function generateWorkload(scn) {
  const r = seqRng(scn.seed, S.WORKLOAD);
  const period = 44, batches = [];
  let id = 0;
  for (let rel = 4; rel < scn.horizon; rel += period) {
    // Tools in the same zone tend to be loaded together (synchronised lot release),
    // which is exactly what makes shared-meter attribution ambiguous.
    const zoneJitter = ZONES.map(() => (r() < scn.syncProb ? 0 : 1 + Math.floor(r() * 4)));
    TOOLS.forEach((tool, ti) => {
      if (r() > 0.9) return;                      // ~10% of slots carry no lot
      const own = r() < scn.syncProb ? 0 : Math.floor(r() * 3);
      const start = rel + zoneJitter[tool.zone] + own;
      const prof = recipeProfile(tool.home);
      const latest = start + scn.slack;
      if (latest + prof.duration > scn.horizon - 2) return;
      const locked = r() < scn.lockedFrac;
      batches.push({
        id: id++, lot: `L${String(100 + id).padStart(3, '0')}`,
        tool: ti, recipe: tool.home, duration: prof.duration, required: prof.total,
        planned: start, start,
        earliest: locked ? start : Math.max(0, start - Math.floor(scn.slack / 3)),
        latest: locked ? start : latest,
        deadline: (locked ? start : latest) + prof.duration,
        locked,
        status: 'pending', actualStart: null, finish: null, progress: 0,
        delivered: 0, starved: false, hold: false,
      });
    });
  }
  return batches;
}

/** Random held-out scenario for evaluation (seeded). */
export function randomScenario(seed, mix = {}) {
  const r = seqRng(seed, S.SCENARIO);
  const pTool = mix.tool ?? 0.4, pLeak = mix.leak ?? 0.25, pBias = mix.bias ?? 0.15;
  const u = r();
  let fault;
  const onset = 30 + Math.floor(r() * 60);
  if (u < pTool) fault = { type: 'tool', target: Math.floor(r() * NT), magnitude: 1.5 + r() * 4.5, onset };
  else if (u < pTool + pLeak) fault = { type: 'leak', target: Math.floor(r() * NZ), magnitude: 1.5 + r() * 4.5, onset };
  else if (u < pTool + pLeak + pBias) fault = { type: 'bias', magnitude: (r() < 0.5 ? -1 : 1) * (0.03 + r() * 0.07), onset };
  else fault = { type: 'none' };
  const meter = mix.meterNoise ?? (0.25 + r() * 0.45);
  return makeScenario({ seed, fault, noise: { meter }, slack: mix.slack ?? 12, supply: mix.supply ?? null });
}
