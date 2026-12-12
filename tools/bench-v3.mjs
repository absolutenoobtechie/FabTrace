// V3 evaluation (simulation only) on the frozen engine. Writes evidence/evidence-v3.json.
// app/data/evidence.json (V2 held-out evidence used by the current interface) is not touched.
//
//   node tools/bench-v3.mjs                 # pre-registered fresh sets + V2 held-out regression
//   node tools/bench-v3.mjs --quick         # 20 scenarios per set, for a smoke test only
//
// Seed sets are fixed in docs/v3/PREREGISTRATION.md. Every arm runs on identical
// scenarios (paired comparison). Same seeds + same code → same numbers (runtime excepted).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { cpus } from 'node:os';

const ARMS_FULL = ['active', 'v2', 'passive', 'scheduleOnly', 'random', 'conventional', 'unmonitored',
  'active:-lotEffects', 'active:-xcheckFix', 'active:-intermittent', 'active:-lotRobust', 'active:-interventionCheck', 'active:-verifyCheck'];
const ARMS_REG = ['active', 'v2', 'unmonitored'];

async function entry() {
if (isMainThread) {
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const { execSync } = await import('node:child_process');
  const { COST_ASSUMPTIONS, waterLossCost } = await import('../engine/impact.js');
  const quick = process.argv.includes('--quick');
  const N = (n) => (quick ? 20 : n);
  const SETS = [
    { name: 'fresh-standard', suite: 'standard', from: 930000, n: N(150), arms: ARMS_FULL, role: 'V3 fresh evaluation (pre-registered, not tuned on)' },
    { name: 'fresh-stress', suite: 'stress', from: 850000, n: N(150), arms: ARMS_FULL, role: 'V3 fresh evaluation (pre-registered, not tuned on)' },
    { name: 'v2-heldout-standard', suite: 'standard', from: 900000, n: N(100), arms: ARMS_REG, role: 'V2 held-out set, already inspected: historical regression evidence only' },
    { name: 'v2-heldout-stress', suite: 'stress', from: 810000, n: N(100), arms: ARMS_REG, role: 'V2 held-out set, already inspected: historical regression evidence only' },
  ];
  const W = Math.max(1, Math.min(cpus().length - 1, 12));
  const runSet = async (S) => {
    const seeds = Array.from({ length: S.n }, (_, i) => S.from + i);
    const chunks = Array.from({ length: W }, (_, k) => seeds.filter((_, i) => i % W === k));
    const rows = [];
    await Promise.all(chunks.map(ch => new Promise((res, rej) => {
      const w = new Worker(new URL(import.meta.url), { workerData: { suite: S.suite, seeds: ch, arms: S.arms } });
      w.on('message', m => rows.push(...m)); w.on('error', rej); w.on('exit', res);
    })));
    rows.sort((a, b) => a.seed - b.seed || S.arms.indexOf(a.arm) - S.arms.indexOf(b.arm));
    return rows;
  };
  const t0 = Date.now();
  const out = {
    generated: new Date().toISOString(), node: process.version, simulationOnly: true,
    engineCommit: (() => { try { return execSync('git rev-parse --short HEAD').toString().trim(); } catch { return null; } })(),
    preregistration: 'docs/v3/PREREGISTRATION.md', costAssumptions: COST_ASSUMPTIONS, costPerLitreLost: waterLossCost(1).total,
    definitions: DEFINITIONS, sets: {},
  };
  for (const S of SETS) {
    const ts = Date.now();
    const rows = await runSet(S);
    out.sets[S.name] = { suite: S.suite, seeds: [S.from, S.from + S.n - 1], role: S.role, arms: S.arms, summary: summarise(rows, S.arms), rows, wallSeconds: (Date.now() - ts) / 1000 };
    print(S, out.sets[S.name].summary);
  }
  out.wallSeconds = (Date.now() - t0) / 1000;
  mkdirSync(new URL('../evidence/', import.meta.url), { recursive: true });
  const file = quick ? 'evidence-v3-quick.json' : 'evidence-v3.json';
  writeFileSync(new URL(`../evidence/${file}`, import.meta.url), JSON.stringify(out));
  console.log(`\nwrote evidence/${file} in ${out.wallSeconds.toFixed(0)} s`);
} else {
  const { suite, seeds, arms } = workerData;
  const { Episode } = await import('../engine/episode.js');
  const { stressScenario } = await import('../engine/scenarios.js');
  const { randomScenario } = await import('../engine/plant.js');
  const out = [];
  for (const s of seeds) {
    const scn = suite === 'stress' ? stressScenario(s) : randomScenario(s);
    for (const arm of arms) {
      const [policy, flags] = arm.split(':');
      const options = flags ? Object.fromEntries(flags.split('+').map(f => (f.startsWith('-') ? [f.slice(1), false] : [f, true]))) : {};
      const ep = new Episode(scn, policy, { options });
      const m = ep.run();
      // Evaluation-side only (after the run): compare actions with the hidden truth.
      const truth = new Set(m.truthIds || []);
      const comps = ep.plant.components || [];
      const recs = ep.ctrl.recoveries;
      const unnecessary = recs.filter(r => r.kind !== 'flag' && (m.faultType === 'none' || !truth.has(r.hypothesis))).length;
      const verify = recs.filter(r => r.kind === 'maintenance' || r.kind === 'repair').map(r => ({
        status: r.status,
        effective: comps.some(c => c.cleared != null && c.target === r.target && (r.kind === 'maintenance' ? c.type === 'tool' : c.type === 'leak')),
      }));
      out.push({
        seed: s, arm, faultType: m.faultType, profile: m.profile ?? null, truthIds: m.truthIds || [], components: m.components ?? 0, componentsFound: m.componentsFound ?? 0,
        outcome: m.outcome, identified: m.identified ?? null, identifiedAll: m.identifiedAll || [], wrongIdentifications: m.wrongIdentifications || 0,
        detected: !!m.detected, detectDelay: m.detectDelay ?? null, localizeDelay: m.localizeDelay ?? null,
        avoidableLoss: m.avoidableLoss, diagnosticWater: m.diagnosticWater, maintenanceWater: m.maintenanceWater ?? 0, delayMinutes: m.delayMinutes,
        violations: m.violations + m.rejectedActions + m.balanceErrors, safetyViolations: m.safetyViolations ?? 0, scrapped: m.scrapped ?? 0, lateStarts: m.lateStarts ?? 0,
        interventions: recs.filter(r => r.kind !== 'flag').length, unnecessary, deferred: ep.ctrl.feed.filter(e => e.type === 'correction.deferred').length,
        verify, cost: m.cost ?? null, runtimeMs: m.runtimeMs,
      });
    }
  }
  parentPort.postMessage(out);
}
}

// ---------------------------------------------------------------- statistics
const DEFINITIONS = {
  correct: 'faulty run whose FIRST identification is a true fault component',
  wrongFirst: 'faulty run whose first identification is not a true component',
  wrongAll: 'number of identifications, over the whole run, that are not a true component (V2 reports counted only the first)',
  unresolved: 'faulty run with no identification (abstained, never localised, or missed)',
  falseIdentification: 'fault-free run on which any source was named',
  unnecessaryInterventions: 'corrective actions (maintenance, repair, mitigation, re-routing) on a fault-free run or against a hypothesis that is not a true component; meter flags excluded',
  avoidableLoss: 'litres of UPW lost to the fault(s) and to the response, as defined in engine/metrics.js (unchanged from V2)',
  verification: 'for each executed repair or maintenance: verdict vs whether a true component on that target was actually cleared',
  ci: 'rates: Wilson 95 % interval; mean differences: paired bootstrap 95 % interval (2000 resamples, fixed seed)',
};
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
function summarise(rows, arms) {
  const per = {};
  const by = a => rows.filter(r => r.arm === a);
  for (const a of arms) {
    const R = by(a), F = R.filter(r => r.faultType !== 'none'), Nn = R.filter(r => r.faultType === 'none');
    const k = o => F.filter(r => r.outcome === o).length;
    const ids = R.reduce((s, r) => s + r.identifiedAll.length, 0), wrongAll = R.reduce((s, r) => s + r.wrongIdentifications, 0);
    const inter = F.filter(r => r.profile && r.profile.includes('intermittent'));
    const multi = F.filter(r => r.components > 1);
    const V = R.flatMap(r => r.verify);
    const fi = Nn.filter(r => r.outcome === 'false-identification').length;
    const delays = F.filter(r => r.detected && r.detectDelay != null).map(r => r.detectDelay).sort((x, y) => x - y);
    per[a] = {
      faulty: F.length, normal: Nn.length,
      correct: k('correct'), correctRate: F.length ? k('correct') / F.length : null, correctCI: wilson(k('correct'), F.length),
      wrongFirst: k('incorrect'), wrongFirstRate: F.length ? k('incorrect') / F.length : null, wrongFirstCI: wilson(k('incorrect'), F.length),
      identificationsTotal: ids, wrongAll, wrongAllShare: ids ? wrongAll / ids : null, wrongAllShareCI: wilson(wrongAll, ids),
      unresolved: F.filter(r => ['uncertain', 'missed'].includes(r.outcome)).length,
      detected: F.filter(r => r.detected).length, detectionRate: F.length ? F.filter(r => r.detected).length / F.length : null,
      medianDetectDelay: delays.length ? delays[Math.floor(delays.length / 2)] : null,
      falseIdentification: fi, falseIdentificationRate: Nn.length ? fi / Nn.length : null, falseIdentificationCI: wilson(fi, Nn.length),
      falseAlarmOpen: Nn.filter(r => r.outcome === 'false-alarm').length,
      interventions: R.reduce((s, r) => s + r.interventions, 0), unnecessaryInterventions: R.reduce((s, r) => s + r.unnecessary, 0), deferrals: R.reduce((s, r) => s + r.deferred, 0),
      intermittentCorrect: inter.filter(r => r.outcome === 'correct').length, intermittent: inter.length,
      multiComponentsFound: multi.reduce((s, r) => s + r.componentsFound, 0), multiComponents: multi.reduce((s, r) => s + r.components, 0),
      meanAvoidableLoss: mean(R.map(r => r.avoidableLoss)), meanDiagnosticWater: mean(R.map(r => r.diagnosticWater)), meanMaintenanceWater: mean(R.map(r => r.maintenanceWater)), meanDelayMinutes: mean(R.map(r => r.delayMinutes)),
      violations: R.reduce((s, r) => s + r.violations, 0),
      verification: {
        fixes: V.length, verifiedEffective: V.filter(v => v.status === 'verified' && v.effective).length, verifiedIneffective: V.filter(v => v.status === 'verified' && !v.effective).length,
        failedOrPartialEffective: V.filter(v => ['failed', 'partial'].includes(v.status) && v.effective).length, failedOrPartialIneffective: V.filter(v => ['failed', 'partial'].includes(v.status) && !v.effective).length,
        unverified: V.filter(v => v.status === 'unverified').length,
      },
      meanRuntimeMs: mean(R.map(r => r.runtimeMs)),
    };
  }
  const paired = {};
  for (const ref of ['v2', 'unmonitored']) {
    if (!arms.includes(ref)) continue;
    for (const a of arms) {
      if (a === ref) continue;
      const A = by(a), Bm = new Map(by(ref).map(r => [r.seed, r]));
      const d = A.map(r => r.avoidableLoss - Bm.get(r.seed).avoidableLoss);
      paired[`${a} − ${ref}`] = { meanLossDiff: mean(d), ci: bootstrapMeanCI(d), better: d.filter(x => x < -1e-9).length, worse: d.filter(x => x > 1e-9).length, same: d.filter(x => Math.abs(x) <= 1e-9).length };
    }
  }
  return { per, pairedLoss: paired };
}
function print(S, sum) {
  const p = x => (x == null ? '—' : (100 * x).toFixed(1) + '%');
  const ci = c => (c[0] == null ? '' : ` [${p(c[0])}–${p(c[1])}]`);
  console.log(`\n== ${S.name} (${S.suite} ${S.from}–${S.from + S.n - 1}) — ${S.role}`);
  for (const [a, s] of Object.entries(sum.per)) {
    console.log(`${a.padEnd(26)} correct ${s.correct}/${s.faulty} ${p(s.correctRate)}${ci(s.correctCI)} wrong1st ${s.wrongFirst} wrongAll ${s.wrongAll}/${s.identificationsTotal} unres ${s.unresolved} det ${s.detected} | FI ${s.falseIdentification}/${s.normal}${ci(s.falseIdentificationCI)} unnecessary ${s.unnecessaryInterventions}/${s.interventions} | loss ${s.meanAvoidableLoss.toFixed(1)} diagW ${s.meanDiagnosticWater.toFixed(1)} delay ${s.meanDelayMinutes.toFixed(1)} | inter ${s.intermittentCorrect}/${s.intermittent} multi ${s.multiComponentsFound}/${s.multiComponents} | viol ${s.violations}`);
  }
  for (const [k, v] of Object.entries(sum.pairedLoss)) if (k.startsWith('active ') || k.startsWith('v2 ')) console.log(`  loss ${k}: ${v.meanLossDiff.toFixed(1)} L [${v.ci.map(x => x.toFixed(1)).join(', ')}] better ${v.better} worse ${v.worse} same ${v.same}`);
}

await entry();
