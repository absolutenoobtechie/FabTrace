// Demonstration presets. Each is an ordinary scenario run through the genuine
// simulator and controller — nothing is scripted.
export const PRESETS = [
  { key: 'twins', name: 'Twin tools', blurb: 'T1 and T2 always start together. One of them over-draws.',
    opts: { seed: 69, fault: { type: 'tool', target: 1, magnitude: 4, onset: 36 } } },
  { key: 'leak', name: 'Hidden leak', blurb: 'A leak in Z2, the zone that may not be isolated.',
    opts: { seed: 3, fault: { type: 'leak', target: 1, magnitude: 3, onset: 30 } } },
  { key: 'bias', name: 'Lying meter', blurb: 'The shared meter reads 6% high. No water is lost.',
    opts: { seed: 9, fault: { type: 'bias', magnitude: 0.06, onset: 40 } } },
  { key: 'normal', name: 'Quiet shift', blurb: 'Nothing is wrong. Does it stay quiet?',
    opts: { seed: 21, fault: { type: 'none' } } },
  { key: 'shortage', name: 'Dry spell', blurb: 'Fresh supply capped at 18 L/min for most of the shift.',
    opts: { seed: 11, fault: { type: 'none' }, supply: { start: 20, end: 300, cap: 18 }, upwInitial: 2600 } },
  { key: 'frozen', name: 'Frozen schedule', blurb: 'Every lot is a hot lot. No experiment is allowed.',
    opts: { seed: 69, fault: { type: 'tool', target: 0, magnitude: 4, onset: 36 }, slack: 0, lockedFrac: 1 } },
  { key: 'faint', name: 'Too faint', blurb: '0.5 L/min on T4 under heavy meter noise.',
    opts: { seed: 6, fault: { type: 'tool', target: 3, magnitude: 0.5, onset: 40 }, noise: { meter: 1.0 } } },
  { key: 'double', name: 'Two at once', blurb: 'T1 and T5 both over-draw — outside the model.',
    opts: { seed: 12, fault: { type: 'double', targets: [0, 4], magnitude: 3, onset: 50 } } },
];
