// Command-line evaluation (simulation only). Writes app/data/evidence.json.
//
//   node tools/bench.mjs              # held-out: 100 standard + 100 stress scenarios, all arms, + frontier
//   node tools/bench.mjs --n 30       # quicker
//   node tools/bench.mjs --dev        # development seeds instead of held-out
//   node tools/bench.mjs --no-frontier
//
// Every arm runs on identical scenarios (paired). Results are reproducible: same
// seeds, same code → same numbers (runtime fields excepted).

import { writeFileSync, mkdirSync } from 'node:fs';
import { runBenchmark, frontier, SEEDS, BASELINES, ABLATIONS } from '../engine/bench.js';
import { COST_ASSUMPTIONS, waterLossCost } from '../engine/impact.js';

const args = process.argv.slice(2);
const n = +(args[args.indexOf('--n') + 1] || 0) || 100;
const dev = args.includes('--dev');
const arms = [...new Set([...BASELINES, ...ABLATIONS])];

const t0 = Date.now();
const prog = name => (i, N) => { if (i % 10 === 0 || i === N) process.stdout.write(`  ${name} ${i}/${N}\n`); };
const standard = runBenchmark({ n, seedBase: dev ? SEEDS.development : SEEDS.heldOut, suite: 'standard', variants: arms, onProgress: prog('standard') });
const stress = runBenchmark({ n, seedBase: dev ? SEEDS.stressDev : SEEDS.stressHeldOut, suite: 'stress', variants: arms, onProgress: prog('stress') });
const fr = args.includes('--no-frontier') ? null : frontier({ onProgress: prog('frontier cells') });
const out = {
  generated: new Date().toISOString(), node: process.version, wallSeconds: (Date.now() - t0) / 1000, simulationOnly: true,
  seeds: dev ? 'development' : 'held-out', costAssumptions: COST_ASSUMPTIONS, costPerLitreLost: waterLossCost(1).total,
  benchmark: { config: standard.config, summary: standard.summary, rows: standard.rows },
  stress: { config: stress.config, summary: stress.summary, rows: stress.rows },
  frontier: fr,
};
mkdirSync(new URL('../app/data/', import.meta.url), { recursive: true });
writeFileSync(new URL('../app/data/evidence.json', import.meta.url), JSON.stringify(out));

const pct = x => (x * 100).toFixed(0) + '%';
for (const [name, B] of [['STANDARD', standard], ['STRESS', stress]]) {
  const S = B.summary;
  console.log(`\n== ${name}: ${n} paired scenarios (seeds ${B.config.seedBase}–${B.config.seedBase + n - 1})`);
  for (const [p, s] of Object.entries(S.per)) {
    console.log(`${p.padEnd(16)} correct ${pct(s.correctRate)} [${s.correctCI.map(pct).join('–')}] wrong ${pct(s.wrongRate)} unresolved ${pct(s.unresolvedRate)} detect ${pct(s.detectionRate)} | loss ${s.meanAvoidableLoss.toFixed(0)} L recovered ${s.meanWaterRecovered?.toFixed(0)} L | t_loc ${s.medianLocalize} | FA runs ${s.falseAlarmRuns}/${s.normal} falseID ${s.falseIdentifications} | diagW ${s.diagnosticWater.toFixed(0)} L delay ${s.delayMinutes} late ${s.lateStarts} scrap ${s.scrapped} safety ${s.safetyViolations} rejected ${s.rejectedActions} balance ${s.balanceErrors}${s.multiComponentsTotal ? ` | multi ${s.multiComponentsFound}/${s.multiComponentsTotal}` : ''}`);
  }
  for (const [p, d] of Object.entries(S.paired)) console.log(`  active − ${p.padEnd(15)} loss ${d.lossDiffMean.toFixed(0)} L [${d.lossDiffCI.map(x => x.toFixed(0)).join(', ')}]  only-active-correct ${d.onlyActiveCorrect} only-other ${d.onlyOtherCorrect}`);
}
console.log(`\n${out.wallSeconds.toFixed(0)} s total`);
