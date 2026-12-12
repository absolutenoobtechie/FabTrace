// Runs one policy against one scenario. The episode is the only place where the
// plant and the controller meet, and the only thing passed across is the
// observation, the public schedule and the public outage list.

import { Plant } from './sim.js';
import { Controller } from './controller.js';
import { computeMetrics } from './metrics.js';

const clone = o => JSON.parse(JSON.stringify(o));

export class Episode {
  /**
   * @param scn scenario from makeScenario()
   * @param policy key of POLICIES
   * @param opts { approval: 'auto'|'interactive', options: controller ablation flags,
   *              allocation: 'v3-rule' (default) | 'optimized' | evaluation ablations }
   */
  constructor(scn, policy = 'active', opts = {}) {
    this.scn = scn;
    this.policy = policy;
    this.plant = new Plant(scn);
    this.ctrl = new Controller({
      policy, horizon: scn.horizon, policySeed: scn.seed, approval: opts.approval, options: opts.options,
      allocation: opts.allocation,
      // Datasheet noise (the plant's true noise may differ, see scn.realism.noiseScale)
      // and the public flush procedure are legitimate prior knowledge.
      sensors: { meter: scn.noise.meter, level: scn.noise.level, makeup: scn.noise.makeup },
      flush: scn.flush,
    });
    this.next = { actions: [], alloc: { product: 40, utilFromReclaim: 30, utilFromFresh: 0, reclaimToUPW: 0 } };
    this.obsLog = [];
    this.runtimeMs = 0;
  }
  get t() { return this.plant.t; }
  get done() { return this.plant.t >= this.scn.horizon; }

  step() {
    if (this.done) return null;
    const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
    this.plant.apply(this.next.actions);
    const obs = this.plant.step(this.next.alloc);
    // The controller gets copies: it cannot reach into the plant through references.
    const view = clone(obs), sched = this.plant.publicSchedule(), outs = this.plant.publicOutages();
    this.obsLog.push(view);
    this.next = this.ctrl.decide(view, sched, outs);
    this.runtimeMs += (typeof performance !== 'undefined' ? performance : Date).now() - t0;
    return obs;
  }

  run() { while (!this.done) this.step(); return this.metrics(); }
  metrics() { return computeMetrics(this); }
}

export function runEpisode(scn, policy, opts) { return new Episode(scn, policy, opts).run(); }
