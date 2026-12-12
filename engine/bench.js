// Paired, seeded policy evaluation. Every policy runs on the identical scenario
// (workload, hidden fault, noise stream, supply conditions); each policy sees only
// the measurements produced by its own actions.

import { randomScenario, makeScenario, NT } from './plant.js';
import { runEpisode } from './episode.js';
import { POLICIES } from './controller.js';
import { stressScenario } from './scenarios.js';
import { uniform, S } from './rng.js';

export const SEEDS = {
  development: 5000,     // standard generator: seeds 5000–5099 used while tuning (V1 and V2)
  heldOut: 900000,       // standard generator: never used during development
  stressDev: 6000,       // stress generator: seeds 6000–6059 used while tuning V2
  stressHeldOut: 810000, // stress generator: never used during development
};

/**
 * Comparison arms. A variant is a policy plus optional controller flags, so the
 * same table holds baselines (other policies) and ablations (FABTRACE with one
 * component switched off). All arms run on identical scenarios.
 */
export const VARIANTS = {
  active: { policy: 'active', label: 'FABTRACE V2 (active)' },
  passive: { policy: 'passive' },
  scheduleOnly: { policy: 'scheduleOnly' },
  random: { policy: 'random' },
  conventional: { policy: 'conventional' },
  unmonitored: { policy: 'unmonitored' },
  v1: { policy: 'v1', label: 'FABTRACE V1 settings' },
  noRobust: { policy: 'active', options: { robust: false }, label: 'Ablation: no robust evidence (spikes, meter-vs-tank check)' },
  noNoiseLearning: { policy: 'active', options: { learnNoise: false }, label: 'Ablation: datasheet noise only' },
  noDriftGuard: { policy: 'active', options: { driftGuard: false }, label: 'Ablation: no calibration-drift guard' },
  singleHorizon: { policy: 'active', options: { horizons: [60] }, label: 'Ablation: 60-min experiment horizon only' },
};
export const BASELINES = ['active', 'passive', 'scheduleOnly', 'random', 'conventional', 'unmonitored'];
export const ABLATIONS = ['active', 'v1', 'noRobust', 'noNoiseLearning', 'noDriftGuard', 'singleHorizon', 'passive'];

const labelOf = v => VARIANTS[v]?.label || POLICIES[VARIANTS[v]?.policy || v]?.label || v;

export function runBenchmark({ n = 60, seedBase = SEEDS.heldOut, suite = 'standard', policies, variants, mix = {}, onProgress } = {}) {
  const arms = variants || policies || BASELINES;
  const rows = [];
  const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    const scn = suite === 'stress' ? stressScenario(seedBase + i) : randomScenario(seedBase + i, mix);
    for (const v of arms) {
      const def = VARIANTS[v] || { policy: v };
      const r = runEpisode(scn, def.policy, { options: def.options });
      r.policy = v; r.seed = seedBase + i;
      rows.push(r);
    }
    onProgress?.(i + 1, n);
  }
  return { config: { n, seedBase, suite, arms, mix, horizon: 360 }, rows, summary: summarize(rows, arms), wallMs: Date.now() - t0 };
}

const mean = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);

function bootstrapCI(diffs, seed, B = 2000) {
  if (!diffs.length) return [NaN, NaN];
  const ms = [];
  for (let b = 0; b < B; b++) {
    let s = 0;
    for (let k = 0; k < diffs.length; k++) s += diffs[Math.floor(uniform(seed, S.BOOTSTRAP, b, k) * diffs.length)];
    ms.push(s / diffs.length);
  }
  ms.sort((x, y) => x - y);
  return [ms[Math.floor(0.025 * B)], ms[Math.floor(0.975 * B)]];
}

export function wilson(k, n) {
  if (!n) return [NaN, NaN];
  const z = 1.96, p = k / n, d = 1 + z * z / n;
  const c = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

export function summarize(rows, policies) {
  const by = Object.fromEntries(policies.map(p => [p, rows.filter(r => r.policy === p)]));
  const per = {};
  for (const p of policies) {
    const R = by[p], faulty = R.filter(r => r.faultType !== 'none'), normal = R.filter(r => r.faultType === 'none');
    const outcomes = {};
    for (const r of R) outcomes[r.outcome] = (outcomes[r.outcome] || 0) + 1;
    const ident = faulty.filter(r => r.identified != null);
    const correct = ident.filter(r => r.outcome === 'correct').length;
    // Time to localise, with unresolved cases censored at end of horizon.
    const ttl = faulty.map(r => (r.outcome === 'correct' ? r.localizeDelay : 360 - (r.detectDelay ?? 0)));
    per[p] = {
      label: labelOf(p), n: R.length, faulty: faulty.length, normal: normal.length, outcomes,
      correctRate: faulty.length ? correct / faulty.length : NaN, correctCI: wilson(correct, faulty.length),
      wrongRate: faulty.length ? (ident.length - correct) / faulty.length : NaN,
      precision: ident.length ? correct / ident.length : NaN, precisionCI: wilson(correct, ident.length),
      abstainRate: faulty.length ? faulty.filter(r => r.outcome === 'uncertain').length / faulty.length : NaN,
      falseAlarmRuns: normal.filter(r => r.falseAlarms > 0).length,
      falseAlarmRunsAll: R.filter(r => r.falseAlarmRun).length,
      detectionRate: faulty.length ? faulty.filter(r => r.detected).length / faulty.length : NaN,
      unresolvedRate: faulty.length ? faulty.filter(r => ['uncertain', 'missed', 'alarm-only'].includes(r.outcome)).length / faulty.length : NaN,
      multiComponentsFound: R.filter(r => r.components > 1).reduce((s, r) => s + r.componentsFound, 0),
      multiComponentsTotal: R.filter(r => r.components > 1).reduce((s, r) => s + r.components, 0),
      wrongIdentificationsAll: R.reduce((s, r) => s + (r.wrongIdentifications || 0), 0),
      diagnosticWater: R.reduce((s, r) => s + (r.diagnosticWater || 0), 0),
      maintenanceWater: R.reduce((s, r) => s + (r.maintenanceWater || 0), 0),
      scrapped: R.reduce((s, r) => s + r.scrapped, 0), unfinished: R.reduce((s, r) => s + r.unfinished, 0),
      lateStarts: R.reduce((s, r) => s + (r.lateStarts || 0), 0),
      recoveryVerdicts: R.flatMap(r => r.recoveryVerdicts || []).reduce((o, v) => (o[v] = (o[v] || 0) + 1, o), {}),
      falseIdentifications: normal.filter(r => r.outcome === 'false-identification').length,
      meanAvoidableLoss: mean(R.map(r => r.avoidableLoss)),
      meanLeak: mean(R.map(r => r.leakLoss)), meanExcess: mean(R.map(r => r.excessDraw)),
      medianDetect: median(faulty.map(r => r.detectDelay).filter(x => x != null)),
      medianLocalize: median(ttl),
      batchesDone: R.reduce((s, r) => s + r.batchesDone, 0), batchesTotal: R.reduce((s, r) => s + r.batchesTotal, 0),
      missedDeadlines: R.reduce((s, r) => s + r.missedDeadlines, 0), delayMinutes: R.reduce((s, r) => s + r.delayMinutes, 0),
      experiments: R.reduce((s, r) => s + r.experiments, 0),
      violations: R.reduce((s, r) => s + r.violations + r.rejectedActions + r.balanceErrors, 0),
      safetyViolations: R.reduce((s, r) => s + r.violations, 0), rejectedActions: R.reduce((s, r) => s + r.rejectedActions, 0), balanceErrors: R.reduce((s, r) => s + r.balanceErrors, 0),
      meanRuntimeMs: mean(R.map(r => r.runtimeMs)),
      byType: Object.fromEntries(['tool', 'leak', 'bias', 'double', 'multi', 'none'].filter(ty => R.some(r => r.faultType === ty)).map(ty => {
        const X = R.filter(r => r.faultType === ty);
        return [ty, { n: X.length, correct: X.filter(r => r.outcome === 'correct' || r.outcome === 'quiet' || r.outcome === 'dismissed').length, loss: mean(X.map(r => r.avoidableLoss)) }];
      })),
    };
  }
  // Paired differences against FABTRACE active.
  const paired = {};
  if (by.active) for (const p of policies) {
    // Water recovered relative to the unmonitored counterfactual is reported per arm below.
    if (p === 'active') continue;
    const a = by.active, b = by[p];
    const dl = a.map((r, i) => r.avoidableLoss - b[i].avoidableLoss);
    const both = a.map((r, i) => [r, b[i]]).filter(([x, y]) => x.outcome === 'correct' && y.outcome === 'correct');
    const dt = both.map(([x, y]) => x.localizeDelay - y.localizeDelay);
    paired[p] = {
      lossDiffMean: mean(dl), lossDiffCI: bootstrapCI(dl, 11),
      activeLower: dl.filter(d => d < -1e-6).length, activeHigher: dl.filter(d => d > 1e-6).length, ties: dl.filter(d => Math.abs(d) <= 1e-6).length,
      bothCorrect: both.length, localizeDiffMean: mean(dt), localizeDiffCI: bootstrapCI(dt, 13),
      onlyActiveCorrect: a.filter((r, i) => r.outcome === 'correct' && b[i].outcome !== 'correct').length,
      onlyOtherCorrect: a.filter((r, i) => r.outcome !== 'correct' && b[i].outcome === 'correct').length,
    };
  }
  if (by.unmonitored) for (const p of policies) {
    const u = by.unmonitored, a = by[p];
    per[p].meanWaterRecovered = mean(a.map((r, i) => u[i].avoidableLoss - r.avoidableLoss));
    per[p].waterRecoveredCI = bootstrapCI(a.map((r, i) => u[i].avoidableLoss - r.avoidableLoss), 17);
  }
  return { per, paired };
}

function median(a) { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; }

/**
 * Detectability frontier for over-consuming tools: fault magnitude × sensor noise.
 * Each cell runs k scenarios (different seeds, tools and onsets) for one policy.
 */
export function frontier({ magnitudes = [0.5, 1, 2, 3, 5], noises = [0.2, 0.4, 0.8, 1.2], k = 6, policy = 'active', seedBase = 700000, onProgress } = {}) {
  const cells = [];
  let done = 0;
  for (const mag of magnitudes) for (const nz of noises) {
    const c = { magnitude: mag, noise: nz, n: 0, correct: 0, incorrect: 0, uncertain: 0, missed: 0 };
    for (let j = 0; j < k; j++) {
      const seed = seedBase + Math.round(mag * 100) * 1000 + Math.round(nz * 100) * 10 + j;
      const scn = makeScenario({ seed, fault: { type: 'tool', target: (seed * 7) % NT, magnitude: mag, onset: 40 + (seed % 30) }, noise: { meter: nz } });
      const m = runEpisode(scn, policy);
      c.n++;
      if (m.outcome === 'correct') c.correct++; else if (m.outcome === 'incorrect') c.incorrect++; else if (m.outcome === 'missed') c.missed++; else c.uncertain++;
    }
    cells.push(c);
    onProgress?.(++done, magnitudes.length * noises.length);
  }
  return { magnitudes, noises, k, policy, cells };
}
