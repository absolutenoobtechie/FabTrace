// Scenario catalogue (for the interface) and the independent stress-scenario
// generator (for validation).
//
// Presets are ordinary seeded scenarios run through the genuine simulator and
// controller — nothing is scripted. `publicBlurb` is safe to show before the
// investigation; `judgeNote` describes the hidden fault and must only be shown
// in a judge/truth view.

import { makeScenario, NT, NZ } from './plant.js';
import { seqRng, S } from './rng.js';

export const PRESETS = [
  { id: 'twins', name: 'Twin tools', category: 'core', publicBlurb: 'T1 and T2 always start together. Something over-draws.',
    judgeNote: 'T2 over-draws 4 L/min from minute 36.',
    opts: { seed: 69, fault: { type: 'tool', target: 1, magnitude: 4, onset: 36 } } },
  { id: 'leak', name: 'Hidden leak', category: 'core', publicBlurb: 'Water is vanishing with no tool to blame.',
    judgeNote: 'A 3 L/min leak in Z2, the zone that may not be isolated.',
    opts: { seed: 3, fault: { type: 'leak', target: 1, magnitude: 3, onset: 30 } } },
  { id: 'leakZ3', name: 'Leak behind a valve', category: 'core', publicBlurb: 'Unexplained draw with all tools behaving.',
    judgeNote: 'A 2.5 L/min leak in Z3 (isolatable).',
    opts: { seed: 31, fault: { type: 'leak', target: 2, magnitude: 2.5, onset: 45 } } },
  { id: 'bias', name: 'Lying meter', category: 'core', publicBlurb: 'The meter says water is missing. Is it?',
    judgeNote: 'The shared meter reads 6% high. No water is lost.',
    opts: { seed: 9, fault: { type: 'bias', magnitude: 0.06, onset: 40 } } },
  { id: 'normal', name: 'Quiet shift', category: 'core', publicBlurb: 'Does it stay quiet when nothing is wrong?',
    judgeNote: 'No fault.', opts: { seed: 21, fault: { type: 'none' } } },
  { id: 'shortage', name: 'Dry spell', category: 'operations', publicBlurb: 'Fresh supply capped at 18 L/min for most of the shift.',
    judgeNote: 'No fault; supply restriction only.',
    opts: { seed: 11, fault: { type: 'none' }, supply: { start: 20, end: 300, cap: 18 }, upwInitial: 2600 } },
  { id: 'frozen', name: 'Frozen schedule', category: 'limits', publicBlurb: 'Every lot is a hot lot. No experiment is allowed.',
    judgeNote: 'T1 over-draws 4 L/min; nothing may be moved.',
    opts: { seed: 69, fault: { type: 'tool', target: 0, magnitude: 4, onset: 36 }, slack: 0, lockedFrac: 1 } },
  { id: 'faint', name: 'Too faint', category: 'limits', publicBlurb: 'A small fault under heavy meter noise.',
    judgeNote: '0.5 L/min on T4 with meter noise 1.0 L/min.',
    opts: { seed: 6, fault: { type: 'tool', target: 3, magnitude: 0.5, onset: 40 }, noise: { meter: 1.0 } } },
  { id: 'double', name: 'Two at once', category: 'limits', publicBlurb: 'More than one thing may be wrong.',
    judgeNote: 'T1 and T5 both over-draw 3 L/min — outside the single-fault model.',
    opts: { seed: 12, fault: { type: 'double', targets: [0, 4], magnitude: 3, onset: 50 } } },
  { id: 'creeping', name: 'Creeping fault', category: 'v2', publicBlurb: 'Something grows slowly. Can it hide in the calibration?',
    judgeNote: 'T5 over-draw ramps from 0 to 4 L/min over 120 min from minute 50.',
    opts: { seed: 41, fault: { type: 'tool', target: 4, magnitude: 4, onset: 50, profile: 'ramp', rampMinutes: 120 } } },
  { id: 'flicker', name: 'On-and-off leak', category: 'v2', publicBlurb: 'A loss that comes and goes.',
    judgeNote: 'Intermittent 4 L/min leak in Z1: on 12 of every 20 min from minute 40.',
    opts: { seed: 52, fault: { type: 'leak', target: 0, magnitude: 4, onset: 40, profile: 'intermittent', period: 20, onMinutes: 12 } } },
  { id: 'dirtyData', name: 'Dirty data', category: 'v2', publicBlurb: 'Missing readings, spikes and a noisier meter than its datasheet.',
    judgeNote: 'T3 over-draws 3 L/min; 3% dropouts, 1% spikes, real noise 1.4× datasheet.',
    opts: { seed: 77, fault: { type: 'tool', target: 2, magnitude: 3, onset: 60 }, realism: { dropout: 0.03, spikeProb: 0.01, noiseScale: 1.4, lotVar: 0.015 } } },
  { id: 'leakyValve', name: 'Passing valve', category: 'v2', publicBlurb: 'The isolation valve itself is not perfectly tight.',
    judgeNote: '3 L/min leak in Z3; 10% of it still passes a closed isolation valve.',
    opts: { seed: 88, fault: { type: 'leak', target: 2, magnitude: 3, onset: 35 }, realism: { leakBy: 0.1 } } },
  // V4 allocation presets (shortage development seeds 7011 and 7040; chosen on the
  // development range only). Run them with allocation 'v3-rule' and 'optimized'.
  { id: 'severeDrySpell', name: 'Severe dry spell', category: 'allocation', publicBlurb: 'Fresh supply drops to 20 L/min for almost four hours. Which lots should wait?',
    judgeNote: 'No fault. Supply cap 19.8 L/min from minute 62 to 286, low UPW tank. Lots compete for water; hot lots count ten times.',
    opts: { seed: 7011, fault: { type: 'none' }, noise: { meter: 0.6485 }, slack: 10, lockedFrac: 0.15, supply: { start: 62, end: 286, cap: 19.77 }, upwInitial: 1557 } },
  { id: 'scrubberSqueeze', name: 'Scrubber squeeze', category: 'allocation', publicBlurb: 'Supply falls to 15 L/min: exhaust scrubbers, production and cooling all need water.',
    judgeNote: 'No fault. Supply cap 15.2 L/min from minute 127 to 355. The scrubbers have a hard 15 L/min minimum.',
    opts: { seed: 7040, fault: { type: 'none' }, noise: { meter: 0.3658 }, slack: 16, lockedFrac: 0.15, supply: { start: 127, end: 355, cap: 15.24 }, upwInitial: 1419 } },
];

export function presetById(id) { return PRESETS.find(p => p.id === id) || null; }

/**
 * Independent stress-scenario generator. It uses its own random stream and a
 * deliberately different, wider distribution than the development generator
 * (`randomScenario`) and than the controller's assumptions: gradual and
 * intermittent faults, multiple faults, per-lot variability, slow drift,
 * meter dropouts and spikes, mis-specified datasheet noise, passing valves,
 * a wider leak exponent, supply fluctuations and different workloads.
 */
export function stressScenario(seed, overrides = {}) {
  const r = seqRng(seed, S.STRESS);
  const U = (a, b) => a + (b - a) * r();
  const pick = arr => arr[Math.floor(r() * arr.length)];
  const onset = Math.floor(U(30, 150));
  const profile = () => {
    const u = r();
    if (u < 0.5) return {};
    if (u < 0.8) return { profile: 'ramp', rampMinutes: Math.floor(U(30, 120)) };
    const period = Math.floor(U(10, 40));
    return { profile: 'intermittent', period, onMinutes: Math.max(1, Math.min(period - 1, Math.round(period * U(0.4, 0.7)))) };
  };
  const comp = type => {
    if (type === 'tool') return { type, target: Math.floor(r() * NT), magnitude: U(1, 6), onset, ...profile() };
    if (type === 'leak') return { type, target: Math.floor(r() * NZ), magnitude: U(1, 6), onset, ...profile() };
    return { type: 'bias', magnitude: (r() < 0.5 ? -1 : 1) * U(0.03, 0.1), onset, ...(r() < 0.3 ? { profile: 'ramp', rampMinutes: Math.floor(U(30, 120)) } : {}) };
  };
  const u = r();
  let fault;
  if (u < 0.30) fault = comp('tool');
  else if (u < 0.55) fault = comp('leak');
  else if (u < 0.65) fault = comp('bias');
  else if (u < 0.75) {
    const a = comp(pick(['tool', 'leak'])), b = comp(pick(['tool', 'leak']));
    b.onset = Math.min(330, a.onset + Math.floor(U(0, 90)));
    fault = { type: 'multi', components: [a, b] };
  } else fault = { type: 'none' };
  const supplyEvents = [];
  // V3 bug fix: a restriction could end after the shift (invalid scenario, e.g. seed 6067).
  // Clamping changes no scenario that was valid before.
  if (r() < 0.3) { const s = Math.floor(U(20, 250)); supplyEvents.push({ start: s, end: Math.min(360, s + Math.floor(U(30, 120))), cap: U(40, 120) }); }
  return makeScenario({
    seed, fault,
    noise: { meter: U(0.25, 0.7) },
    slack: Math.floor(U(6, 16)), lockedFrac: U(0.05, 0.3), syncProb: U(0.5, 0.95),
    supplyEvents,
    realism: {
      lotVar: U(0, 0.03), driftPerHour: U(0, 0.01), dropout: U(0, 0.03), spikeProb: U(0, 0.01),
      noiseScale: U(0.7, 1.6), leakBy: U(0, 0.1), mismatchSd: U(0.015, 0.04), n1Range: [0.5, 1.8],
    },
    ...overrides,
  });
}

/**
 * V4 shortage-scenario generator (own random stream). Every scenario has a
 * fresh-water restriction long and deep enough that lots can be starved unless
 * they are held. About 15 % are severe (cap below what the scrubber minimum and
 * running production need), so physically infeasible shortages are exercised.
 * Half the scenarios also carry a single fault, to check that allocation does not
 * harm diagnosis.
 */
export function shortageScenario(seed, overrides = {}) {
  const r = seqRng(seed, S.SHORTAGE);
  const U = (a, b) => a + (b - a) * r();
  const severe = r() < 0.15;
  const cap = severe ? U(6, 20) : U(SHORTAGE_RANGES.capLo, SHORTAGE_RANGES.capHi);
  const start = Math.floor(U(20, 150));
  const end = Math.min(358, start + Math.floor(U(SHORTAGE_RANGES.durLo, SHORTAGE_RANGES.durHi)));
  const onset = 30 + Math.floor(r() * 90);
  const u = r();
  let fault = { type: 'none' };
  if (u < 0.25) fault = { type: 'tool', target: Math.floor(r() * NT), magnitude: U(1.5, 6), onset };
  else if (u < 0.4) fault = { type: 'leak', target: Math.floor(r() * NZ), magnitude: U(1.5, 6), onset };
  else if (u < 0.5) fault = { type: 'bias', magnitude: (r() < 0.5 ? -1 : 1) * U(0.03, 0.1), onset };
  return makeScenario({
    seed, fault, noise: { meter: U(0.25, 0.7) },
    slack: Math.floor(U(8, 20)), lockedFrac: 0.15,
    supply: { start, end, cap },
    upwInitial: Math.floor(U(SHORTAGE_RANGES.upwLo, SHORTAGE_RANGES.upwHi)),
    ...overrides,
  });
}
/** Generator ranges (fixed by calibration on development seeds 7000–7099 only; see docs/v4/PREREGISTRATION.md). */
export const SHORTAGE_RANGES = { capLo: 15, capHi: 45, durLo: 120, durHi: 300, upwLo: 800, upwHi: 2500 };
