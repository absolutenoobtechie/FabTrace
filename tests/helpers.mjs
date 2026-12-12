import { makeScenario } from '../engine/plant.js';
import { Episode } from '../engine/episode.js';

export const TWINS = { seed: 69, fault: { type: 'tool', target: 1, magnitude: 4, onset: 36 } };
export const run = (opts, policy = 'active') => { const ep = new Episode(makeScenario(opts), policy); const m = ep.run(); return { ep, m }; };
export const stepTo = (ep, t) => { while (ep.t < t && !ep.done) ep.step(); return ep; };
export const episode = (opts, policy = 'active') => new Episode(makeScenario(opts), policy);
