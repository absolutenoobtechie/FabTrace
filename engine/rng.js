// Counter-based randomness.
//
// Every random number in a run is a pure function of (seed, stream, time, index).
// Nothing depends on how many random numbers were drawn before, so two policies
// that take different actions still see exactly the same sensor noise at the same
// minute. This is what makes paired policy comparisons fair.

function mix32(h) {
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15; h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

export function hash(...keys) {
  let h = 0x9e3779b9;
  for (const k of keys) h = mix32(h ^ mix32((k | 0) + 0x632be5ab));
  return h;
}

/** Uniform in the open interval (0, 1). */
export function uniform(...keys) {
  return (hash(...keys) + 0.5) / 4294967296;
}

/** Standard normal via Box-Muller on two independent counter draws. */
export function normal(...keys) {
  const u1 = uniform(...keys, 0x51);
  const u2 = uniform(...keys, 0x52);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// Stream identifiers. Keep these stable: changing them changes every result.
export const S = {
  METER: 101, LEVEL: 102, MAKEUP: 103, PRESSURE: 104, RECLAIM: 105,
  DROPOUT: 106, SPIKE: 107,
  HIDDEN: 201, WORKLOAD: 202, SCENARIO: 203, LOTVAR: 204, DRIFT: 205, STRESS: 206,
  SHORTAGE: 207, // V4 (appended; existing streams unchanged)
  RANDOM_POLICY: 301, BOOTSTRAP: 401,
};

/** Small sequential generator for building scenarios (never used during a run). */
export function seqRng(seed, stream) {
  let i = 0;
  return () => uniform(seed, stream, i++);
}
