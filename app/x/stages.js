// Experience Mode stage model. Maps the real engine phase (plus the operator's
// own "show me the causes" disclosure) onto six plain-language stages.
// Pure function: unit-tested in tests/x_experience.test.mjs.

export const STAGES = [
  { n: 1, key: 'observe', label: 'Normal operation' },
  { n: 2, key: 'anomaly', label: 'Something is wrong' },
  { n: 3, key: 'causes', label: 'Find the cause' },
  { n: 4, key: 'experiment', label: 'Run a test' },
  { n: 5, key: 'identify', label: 'Identify & correct' },
  { n: 6, key: 'verify', label: 'Verify recovery' },
];

const STAGE5_PHASES = new Set(['correcting', 'mitigating', 'correction-deferred', 'correction-declined', 'insufficient-evidence', 'no-model-fits']);

/**
 * @param snapshot engine snapshot (contract 2.1.0)
 * @param opts.explored set of incident numbers for which the viewer opened "possible causes"
 * @returns {{ n:number, key:string, label:string, outcome:string|null }}
 */
export function experienceStage(snapshot, { explored = new Set() } = {}) {
  const phase = snapshot?.status?.phase || 'monitoring';
  const pending = snapshot?.pendingApproval;
  const incident = snapshot?.status?.incident || 0;
  const inv = snapshot?.investigation || {};
  const pick = (n, outcome = null) => ({ ...STAGES[n - 1], outcome });

  if (pending?.category === 'experiment') return pick(4, 'decision');
  if (pending) return pick(5, 'decision');
  if (phase === 'experimenting') return pick(4, 'running');
  if (phase === 'verifying') return pick(6, 'verifying');
  if (phase === 'resolved') return pick(6, 'resolved');
  if (phase === 'insufficient-evidence' || phase === 'no-model-fits') return pick(5, 'abstained');
  if (phase === 'correction-declined') return pick(5, 'declined');
  if (phase === 'correction-deferred') return pick(5, 'deferred');
  if (STAGE5_PHASES.has(phase)) return pick(5, 'correcting');
  if (phase === 'investigating' || phase === 'alarm-only') {
    const diag = inv.diagnosis;
    if (diag && (diag.incident == null || diag.incident === incident)) return pick(5, 'identified');
    const testedThisIncident = (snapshot?.experiments || []).some(item => item.incident === incident);
    if (testedThisIncident || explored.has(incident)) return pick(3, testedThisIncident ? 'after-test' : null);
    return pick(2);
  }
  return pick(1, snapshot?.clock?.done ? 'shift-ended' : null);
}

/** The two explanations the shared meter cannot separate (engine ambiguity), if any. */
export function ambiguousPair(snapshot) {
  const inv = snapshot?.investigation || {};
  // Prefer a pair of stations (the clearest illustration of a shared meter), else any pair the engine reports.
  const pairs = (inv.ambiguity || []).filter(item => item.indistinguishable);
  const pair = pairs.find(item => /^T\d$/.test(item.a) && /^T\d$/.test(item.b)) || pairs[0];
  if (pair) return [pair.a, pair.b];
  const exp = (snapshot?.experiments || []).at(-1);
  if (exp?.target?.pair && exp.incident === snapshot?.status?.incident) return exp.target.pair;
  return null;
}

/** Engine-reported separation numbers for an experiment proposal (parsed from the engine sentence when not structured). */
export function proposalSeparation(proposal) {
  const text = proposal?.summary || '';
  const match = text.match(/differ by\s+([\d.]+)σ\s+without.*?([\d.]+)σ\s+with/i);
  return match ? { without: Number(match[1]), with: Number(match[2]) } : null;
}
