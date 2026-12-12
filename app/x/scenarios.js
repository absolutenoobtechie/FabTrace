// Plain-language framing for the engine's real scenario catalogue (listScenarios()).
// Wording stays at the level of the engine's own public descriptions: it says what
// a case tests, never what the hidden fault is.

export const CATEGORY_COPY = {
  core: ['Core investigations', 'Something unexplained is happening. Can FABTRACE find out what, without guessing?'],
  operations: ['Operating under constraint', 'Not a fault hunt: keeping production supplied while water is rationed.'],
  limits: ['Limits of the method', 'Cases built so that a confident answer may be impossible. Honesty is the test.'],
  allocation: ['Water allocation under shortage (V4)', 'Supply is cut below what scrubbers, production and cooling all need. Compare the default V3 rule with the opt-in V4 constrained allocation.'],
  v2: ['Messy real-world conditions', 'Faults that grow, flicker, or hide behind bad data and imperfect valves.'],
};

export const SCENARIO_COPY = {
  twins: { tests: 'Whether a tiny schedule change can tell two identical suspects apart.', hard: 'Two rinse stations always start together, so one meter sees only their total.', featured: true },
  leak: { tests: 'Locating unexplained loss using safe pressure or isolation tests.', hard: 'No station is obviously to blame; the evidence has to be created.' },
  leakZ3: { tests: 'Locating an unexplained draw while every station appears to behave.', hard: 'Which bays may be isolated, and when, is restricted.' },
  bias: { tests: 'Telling real water loss from a meter that misreads.', hard: 'A misreading meter produces the same alarm as real over-consumption.' },
  normal: { tests: 'False alarms. A good monitor stays quiet when nothing needs doing.', hard: 'Ordinary noise and batch-to-batch variation can look like a problem.', featured: true },
  shortage: { tests: 'Protecting ultrapure water for production while fresh supply is capped at 18 L/min.', hard: 'A falling tank reflects the restriction, not a fault. Some batches have to wait.', featured: true },
  frozen: { tests: 'What FABTRACE does when no test is permitted at all.', hard: 'Every batch is a fixed-start priority lot, so nothing can be moved.', featured: true },
  faint: { tests: 'The detection limit: a small problem under heavy meter noise.', hard: 'The signal may never rise clearly above the noise.', featured: true },
  double: { tests: 'What happens when no single explanation fits the readings.', hard: 'The engine’s explanations assume one problem at a time.' },
  creeping: { tests: 'Spotting something that grows slowly instead of switching on.', hard: 'Slow drift can be absorbed into what looks like normal calibration.' },
  flicker: { tests: 'Following a loss that comes and goes.', hard: 'The evidence keeps disappearing between episodes.' },
  dirtyData: { tests: 'Staying reliable with missing readings, spikes and a noisy meter.', hard: 'The meter is noisier than its datasheet claims.' },
  severeDrySpell: { tests: 'Which lots should wait when fresh supply drops to 20 L/min for almost four hours.', hard: 'Every hour of delay has a cost; hot lots count ten times. V4 plans lot starts; the V3 rule uses a fixed order.' },
  scrubberSqueeze: { tests: 'Protecting the exhaust-scrubber safety minimum when supply falls to 15 L/min.', hard: 'Scrubbers, ultrapure water and cooling all need water at once; something has to give, and the trade-off is shown.' },
  leakyValve: { tests: 'Isolation tests when the valve itself is not perfectly tight.', hard: 'A test that relies on a valve is only as good as the valve.' },
};

export const FEATURED_ORDER = ['twins', 'shortage', 'frozen', 'faint', 'normal'];
