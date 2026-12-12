// V4 evaluation (simulation only). Writes evidence/evidence-v4*.json.
// evidence/evidence-v3.json and app/data/evidence.json are never touched.
//
//   node tools/bench-v4.mjs --calibrate        # shortage generator check on DEV seeds 7000–7099 (allowed to tune on)
//   node tools/bench-v4.mjs --shortage         # pre-registered fresh shortage set 960000–960149 (run once)
//   node tools/bench-v4.mjs --steptest         # pre-registered fresh sets 940000–940149 (standard), 870000–870149 (stress)
//   add --quick for 20 scenarios per set (smoke test only; writes *-quick.json)
//
// Seed sets and endpoints are fixed in docs/v4/PREREGISTRATION.md. Arms run on
// identical scenarios (paired). Same seeds + same code → same numbers (runtime excepted).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { cpus } from 'node:os';

// arm id → { policy, allocation, options }
const ARMS = {
  'v3Rule': { policy: 'active', allocation: 'v3-rule' },
  'optimized': { policy: 'active', allocation: 'optimized' },
  'planOnly': { policy: 'active', allocation: 'plan-only' },
  'flowsOnly': { policy: 'active', allocation: 'flows-only' },
  'noAdmission': { policy: 'active', allocation: 'no-admission' },
  'active': { policy: 'active' },
  'stepTest': { policy: 'stepTest' },
  'scheduleOnly': { policy: 'scheduleOnly' },
  'passive': { policy: 'passive' },
  'active8': { policy: 'active', options: { maxExperiments: 8 } },
  'stepTest8': { policy: 'stepTest', options: { maxExperiments: 8 } },
};
const SHORTAGE_ARMS = ['v3Rule', 'optimized', 'planOnly', 'flowsOnly', 'noAdmission'];
const STEP_ARMS = ['active', 'stepTest', 'scheduleOnly', 'passive', 'active8', 'stepTest8'];

async function entry() {
  if (!isMainThread) return worker();
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const { execSync } = await import('node:child_process');
  const quick = process.argv.includes('--quick');
  const N = n => (quick ? 20 : n);
  let SETS, file;
  if (process.argv.includes('--calibrate')) { SETS = [{ name: 'shortage-dev', suite: 'shortage', from: 7000, n: N(100), arms: SHORTAGE_ARMS, role: 'development calibration (tuning allowed)' }]; file = 'evidence-v4-shortage-dev'; }
  else if (process.argv.includes('--shortage')) { SETS = [{ name: 'shortage-fresh', suite: 'shortage', from: 960000, n: N(150), arms: SHORTAGE_ARMS, role: 'V4 pre-registered fresh shortage set (run once, not tuned on)' }]; file = 'evidence-v4-shortage'; }
  else if (process.argv.includes('--steptest')) {
    SETS = [
      { name: 'steptest-standard', suite: 'standard', from: 940000, n: N(150), arms: STEP_ARMS, role: 'V4 pre-registered fresh set (run once)' },
      { name: 'steptest-stress', suite: 'stress', from: 870000, n: N(150), arms: STEP_ARMS, role: 'V4 pre-registered fresh set (run once)' },
    ]; file = 'evidence-v4-steptest';
  } else { console.log('choose --calibrate | --shortage | --steptest'); return; }
  if (quick) file += '-quick';
  const W = Math.max(1, Math.min(cpus().length - 1, 12));
  const out = {
    generated: new Date().toISOString(), node: process.version, simulationOnly: true, preregistration: 'docs/v4/PREREGISTRATION.md',
    engineCommit: (() => { try { return execSync('git rev-parse --short HEAD').toString().trim(); } catch { return null; } })(),
    arms: Object.fromEntries(Object.entries(ARMS).filter(([k]) => SETS.some(S => S.arms.includes(k)))),
    sets: {},
  };
  const t0 = Date.now();
  for (const S of SETS) {
    const ts = Date.now();
    const seeds = Array.from({ length: S.n }, (_, i) => S.from + i);
    const chunks = Array.from({ length: W }, (_, k) => seeds.filter((_, i) => i % W === k));
    const rows = [];
    await Promise.all(chunks.map(ch => new Promise((res, rej) => {
      const w = new Worker(new URL(import.meta.url), { workerData: { suite: S.suite, seeds: ch, arms: S.arms, ARMS } });
      w.on('message', m => rows.push(...m)); w.on('error', rej); w.on('exit', res);
    })));
    rows.sort((a, b) => a.seed - b.seed || S.arms.indexOf(a.arm) - S.arms.indexOf(b.arm));
    const summary = S.suite === 'shortage' ? summariseShortage(rows, S.arms) : summariseStep(rows, S.arms);
    out.sets[S.name] = { suite: S.suite, seeds: [S.from, S.from + S.n - 1], role: S.role, arms: S.arms, summary, rows, wallSeconds: (Date.now() - ts) / 1000 };
    console.log(`\n== ${S.name} (${S.suite} ${S.from}–${S.from + S.n - 1}) — ${S.role}`);
    console.log(JSON.stringify(summary, null, 1));
  }
  out.wallSeconds = (Date.now() - t0) / 1000;
  mkdirSync(new URL('../evidence/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../evidence/${file}.json`, import.meta.url), JSON.stringify(out));
  console.log(`\nwrote evidence/${file}.json in ${out.wallSeconds.toFixed(0)} s`);
}

async function worker() {
  const { suite, seeds, arms, ARMS } = workerData;
  const { Episode } = await import('../engine/episode.js');
  const { stressScenario, shortageScenario } = await import('../engine/scenarios.js');
  const { randomScenario } = await import('../engine/plant.js');
  const rows = [];
  for (const s of seeds) {
    const scn = suite === 'stress' ? stressScenario(s) : suite === 'shortage' ? shortageScenario(s) : randomScenario(s);
    for (const arm of arms) {
      const A = ARMS[arm];
      const ep = new Episode(scn, A.policy, { allocation: A.allocation, options: A.options });
      const m = ep.run();
      const truth = new Set(m.truthIds || []);
      const recs = ep.ctrl.recoveries;
      const exps = ep.ctrl.experiments;
      rows.push({
        seed: s, arm, faultType: m.faultType, truthIds: m.truthIds || [], components: m.components ?? 0, profile: m.profile ?? null,
        outcome: m.outcome, identified: m.identified ?? null, wrongIdentifications: m.wrongIdentifications || 0,
        detected: !!m.detected, localizeDelay: m.localizeDelay ?? null, avoidableLoss: m.avoidableLoss,
        diagnosticWater: m.diagnosticWater, delayMinutes: m.delayMinutes,
        experiments: exps.length, isolations: exps.filter(e => e.kind === 'isolate').length, pressureTests: exps.filter(e => e.kind === 'pressure').length, shifts: exps.filter(e => e.kind === 'shift').length,
        interventions: recs.filter(r => r.kind !== 'flag').length,
        unnecessary: recs.filter(r => r.kind !== 'flag' && (m.faultType === 'none' || !truth.has(r.hypothesis))).length,
        violations: m.violations + m.rejectedActions + m.balanceErrors,
        // allocation
        supply: scn.supply ? { ...scn.supply } : null, upwInitial: scn.upwInitial,
        lotsTotal: m.batchesTotal, lotsCompleted: m.lotsCompleted, unstartedLots: m.unstartedLots, unfinished: m.unfinished,
        lateStarts: m.lateStarts, hotLateStarts: m.hotLateStarts, weightedTardiness: m.weightedTardiness,
        starvedLots: m.starvedLots, starvedPreventable: m.starvedPreventable,
        scrubberShortL: m.scrubberShortL, scrubberShortUnavoidableL: m.scrubberShortUnavoidableL, scrubberShortPreventableL: m.scrubberShortPreventableL,
        scrubberShortMinutes: m.scrubberShortMinutes, coolingShortL: m.coolingShortL, minUPW: m.minUPW, belowReserveMinutes: m.belowReserveMinutes,
        freshIn: m.freshIn, netFresh: m.netFresh, netFreshPerCompletedLot: m.netFreshPerCompletedLot, reclaimOverflow: m.reclaimOverflow, recyclingRate: m.recyclingRate,
        plans: m.plans, plansOptimalWithinModel: m.plansOptimalWithinModel, plansSearchExhausted: m.plansSearchExhausted, maxPlanGap: m.maxPlanGap, planMaxMs: m.planMaxMs,
        runtimeMs: m.runtimeMs,
      });
    }
  }
  parentPort.postMessage(rows);
}

// ---------------------------------------------------------------- statistics
function wilson(k, n, z = 1.96) {
  if (!n) return [null, null];
  const p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}
function bootstrapMeanCI(x, B = 2000) {
  if (!x.length) return [null, null];
  let s = 12345; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const means = [];
  for (let b = 0; b < B; b++) { let t = 0; for (let i = 0; i < x.length; i++) t += x[Math.floor(rnd() * x.length)]; means.push(t / x.length); }
  means.sort((a, b) => a - b);
  return [means[Math.floor(0.025 * B)], means[Math.floor(0.975 * B)]];
}
const mean = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const sum = a => a.reduce((s, v) => s + v, 0);
const median = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
const paired = (rows, a, ref, key) => {
  const B = new Map(rows.filter(r => r.arm === ref).map(r => [r.seed, r]));
  const d = rows.filter(r => r.arm === a).map(r => r[key] - B.get(r.seed)[key]);
  return { meanDiff: mean(d), ci: bootstrapMeanCI(d), better: d.filter(x => x < -1e-9).length, worse: d.filter(x => x > 1e-9).length, same: d.filter(x => Math.abs(x) <= 1e-9).length };
};

function summariseShortage(rows, arms) {
  const per = {};
  for (const a of arms) {
    const R = rows.filter(r => r.arm === a);
    const F = R.filter(r => r.faultType !== 'none');
    const plans = sum(R.map(r => r.plans));
    per[a] = {
      runs: R.length,
      scenariosWithHold: null,
      preventableHardViolations: sum(R.map(r => r.starvedPreventable)) + R.filter(r => r.scrubberShortPreventableL > 1e-6).length,
      runsWithPreventableScrubberShort: R.filter(r => r.scrubberShortPreventableL > 1e-6).length,
      starvedLots: sum(R.map(r => r.starvedLots)), starvedPreventable: sum(R.map(r => r.starvedPreventable)),
      scrubberShortL: sum(R.map(r => r.scrubberShortL)), scrubberShortUnavoidableL: sum(R.map(r => r.scrubberShortUnavoidableL)), scrubberShortPreventableL: sum(R.map(r => r.scrubberShortPreventableL)),
      meanWeightedTardiness: mean(R.map(r => r.weightedTardiness)), lateStarts: sum(R.map(r => r.lateStarts)), hotLateStarts: sum(R.map(r => r.hotLateStarts)),
      lotsCompleted: sum(R.map(r => r.lotsCompleted)), unstartedLots: sum(R.map(r => r.unstartedLots)), lotsTotal: sum(R.map(r => r.lotsTotal)),
      coolingShortL: sum(R.map(r => r.coolingShortL)), meanMinUPW: mean(R.map(r => r.minUPW)),
      meanFreshIn: mean(R.map(r => r.freshIn)), meanNetFresh: mean(R.map(r => r.netFresh)),
      netFreshPerCompletedLot: sum(R.map(r => r.netFresh)) / Math.max(1, sum(R.map(r => r.lotsCompleted))),
      reclaimOverflowL: sum(R.map(r => r.reclaimOverflow)), meanRecyclingRate: mean(R.map(r => r.recyclingRate).filter(x => x != null)),
      plans, plansOptimalWithinModelShare: plans ? sum(R.map(r => r.plansOptimalWithinModel)) / plans : null,
      plansSearchExhaustedShare: plans ? sum(R.map(r => r.plansSearchExhausted)) / plans : null,
      maxPlanGap: Math.max(0, ...R.map(r => r.maxPlanGap)), maxPlanMs: Math.max(0, ...R.map(r => r.planMaxMs)),
      faulty: F.length, correct: F.filter(r => r.outcome === 'correct').length, correctCI: wilson(F.filter(r => r.outcome === 'correct').length, F.length),
      violations: sum(R.map(r => r.violations)), meanRuntimeMs: mean(R.map(r => r.runtimeMs)),
    };
  }
  const pairedOut = {};
  // Pre-registered pairs: optimized vs flowsOnly and planOnly vs v3Rule isolate the
  // lot-start plan at equal flow policy; optimized vs v3Rule is the net trade-off.
  const PAIRS = [['optimized', 'v3Rule'], ['optimized', 'flowsOnly'], ['planOnly', 'v3Rule'], ['flowsOnly', 'v3Rule'], ['noAdmission', 'v3Rule']];
  for (const [a, ref] of PAIRS) if (arms.includes(a) && arms.includes(ref)) for (const key of ['weightedTardiness', 'scrubberShortL', 'coolingShortL', 'lotsCompleted', 'netFresh', 'netFreshPerCompletedLot', 'lateStarts']) {
    const R = rows.filter(r => r.netFreshPerCompletedLot != null || key !== 'netFreshPerCompletedLot');
    pairedOut[`${a} − ${ref}: ${key}`] = paired(R, a, ref, key);
  }
  const v3 = rows.filter(r => r.arm === 'v3Rule');
  return {
    calibration: { runs: v3.length, withLateStart: v3.filter(r => r.lateStarts > 0).length, withUnstarted: v3.filter(r => r.unstartedLots > 0).length,
      withScrubberShort: v3.filter(r => r.scrubberShortL > 1e-6).length, withUnavoidableScrubberShort: v3.filter(r => r.scrubberShortUnavoidableL > 1e-6).length },
    per, paired: pairedOut,
  };
}

function summariseStep(rows, arms) {
  const per = {};
  for (const a of arms) {
    const R = rows.filter(r => r.arm === a), F = R.filter(r => r.faultType !== 'none'), Nn = R.filter(r => r.faultType === 'none');
    const k = o => F.filter(r => r.outcome === o).length;
    const byType = type => { const T = F.filter(r => r.faultType === type); const c = T.filter(r => r.outcome === 'correct'); return { n: T.length, correct: c.length, ci: wilson(c.length, T.length), medianLocalize: median(c.map(r => r.localizeDelay).filter(x => x != null)) }; };
    per[a] = {
      faulty: F.length, correct: k('correct'), correctRate: F.length ? k('correct') / F.length : null, correctCI: wilson(k('correct'), F.length),
      wrongFirst: k('incorrect'), unresolved: F.filter(r => ['uncertain', 'missed'].includes(r.outcome)).length,
      tool: byType('tool'), leak: byType('leak'), bias: byType('bias'), multi: byType('multi'),
      medianLocalize: median(F.filter(r => r.outcome === 'correct' && r.localizeDelay != null).map(r => r.localizeDelay)),
      falseIdentification: Nn.filter(r => r.outcome === 'false-identification').length, normal: Nn.length,
      unnecessaryInterventions: sum(R.map(r => r.unnecessary)), interventions: sum(R.map(r => r.interventions)),
      meanAvoidableLoss: mean(R.map(r => r.avoidableLoss)), meanDiagnosticWater: mean(R.map(r => r.diagnosticWater)),
      meanExperiments: mean(R.map(r => r.experiments)), meanIsolations: mean(R.map(r => r.isolations)), meanPressureTests: mean(R.map(r => r.pressureTests)), meanShifts: mean(R.map(r => r.shifts)),
      meanDelayMinutes: mean(R.map(r => r.delayMinutes)), violations: sum(R.map(r => r.violations)), meanRuntimeMs: mean(R.map(r => r.runtimeMs)),
    };
  }
  const pairedOut = {};
  for (const [a, ref] of [['stepTest', 'active'], ['stepTest8', 'active8'], ['stepTest8', 'active'], ['active', 'passive'], ['stepTest', 'passive'], ['scheduleOnly', 'passive']]) {
    if (!arms.includes(a) || !arms.includes(ref)) continue;
    for (const key of ['avoidableLoss', 'diagnosticWater', 'experiments']) pairedOut[`${a} − ${ref}: ${key}`] = paired(rows, a, ref, key);
    // correct-identification difference (McNemar-style discordant counts)
    const B = new Map(rows.filter(r => r.arm === ref && r.faultType !== 'none').map(r => [r.seed, r]));
    const A = rows.filter(r => r.arm === a && r.faultType !== 'none');
    pairedOut[`${a} vs ${ref}: correct`] = { onlyA: A.filter(r => r.outcome === 'correct' && B.get(r.seed).outcome !== 'correct').length, onlyRef: A.filter(r => r.outcome !== 'correct' && B.get(r.seed).outcome === 'correct').length };
  }
  return { per, paired: pairedOut };
}

await entry();
