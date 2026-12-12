// Development benchmark (V3): paired arms on development seeds, run in parallel
// worker threads. For tuning and diagnosis only; the fresh evaluation set is run
// by tools/bench-v3.mjs on the frozen engine.
//
//   node tools/devbench.mjs --suite stress --from 6000 --n 200 --arms active,v2
//   node tools/devbench.mjs --suite standard --from 5000 --n 100 --arms active,v2 --opt '{"lotEffects":false}'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { cpus } from 'node:os';

if (isMainThread) {
  const args = process.argv.slice(2);
  const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
  const suite = arg('suite', 'stress'), from = +arg('from', suite === 'stress' ? 6000 : 5000), n = +arg('n', 100);
  const arms = arg('arms', 'active,v2').split(',');
  const opt = JSON.parse(arg('opt', '{}'));
  const verbose = args.includes('--verbose');
  const seeds = Array.from({ length: n }, (_, i) => from + i);
  const W = Math.max(1, Math.min(cpus().length - 1, 12));
  const chunks = Array.from({ length: W }, (_, k) => seeds.filter((_, i) => i % W === k));
  const rows = [];
  await Promise.all(chunks.map(ch => new Promise((res, rej) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { suite, seeds: ch, arms, opt } });
    w.on('message', m => rows.push(...m)); w.on('error', rej); w.on('exit', res);
  })));
  const { report } = await import('./devreport.mjs');
  report(rows, arms, { suite, verbose });
} else {
  const { suite, seeds, arms, opt } = workerData;
  const { Episode } = await import('../engine/episode.js');
  const { stressScenario } = await import('../engine/scenarios.js');
  const { randomScenario } = await import('../engine/plant.js');
  const out = [];
  for (const s of seeds) {
    const scn = suite === 'stress' ? stressScenario(s) : randomScenario(s);
    for (const a of arms) {
      const [policy, flag] = a.split(':');
      const options = flag ? { ...opt, ...Object.fromEntries(flag.split('+').map(f => f.startsWith('-') ? [f.slice(1), false] : [f, true])) } : (policy === 'v2' || policy === 'v1' ? {} : opt);
      const ep = new Episode(scn, policy, { options });
      const m = ep.run();
      m.policy = a; m.seed = s;
      m.normalInterventions = scn.fault.type === 'none' ? ep.ctrl.recoveries.filter(r => r.kind !== 'flag').length : 0;
      // Verification verdicts against the hidden truth (evaluation only, after the run).
      const comps = ep.plant.components || [];
      m.verify = ep.ctrl.recoveries.filter(r => r.kind === 'maintenance' || r.kind === 'repair').map(r => {
        const eff = comps.some(c => c.cleared != null && c.target === r.target && (r.kind === 'maintenance' ? c.type === 'tool' : c.type === 'leak'));
        const others = comps.some(c => c.onset <= (r.verifiedAt ?? 1e9) && (c.cleared == null || c.cleared > (r.completedAt ?? 0)) && !(c.target === r.target && (r.kind === 'maintenance' ? c.type === 'tool' : c.type === 'leak')));
        return { status: r.status, effective: eff, others, profile: comps.map(c => c.profile).join('+'), seed: s };
      });
      out.push(m);
    }
  }
  parentPort.postMessage(out);
}
