// With vs Without FABTRACE: pure presentation model for the split view.
// Every number comes from a real engine snapshot of one of two sessions that run the
// SAME preset (same workload, hidden fault and sensor noise):
//   without: the engine's 'passive' policy (same meter, same alarm and statistics, but it
//            never changes the schedule or runs a test), auto-approved;
//   with:    the engine's 'active' policy (FABTRACE), operator approvals.
// Nothing here reads the hidden truth. Unit-tested in tests/x_split.test.mjs.

import { causeShort, esc, finite, whole } from './plain.js';

export const SPLIT_CASES = ['twins', 'leak', 'leakZ3'];
export const SIDES = {
  without: { policy: 'passive', approval: 'auto', title: 'Without FABTRACE', sub: 'A monitor that only watches the meter' },
  with: { policy: 'active', approval: 'interactive', title: 'With FABTRACE', sub: 'Runs a safe test, names the cause, fixes it, checks the fix' },
};
export const COUNTER_BASIS = 'Unexplained water at the shared meter (measured minus planned), summed over the shift. Simulated.';

/** Litres lost so far, from the session's own meter accounting (snapshot.water). Never truth. */
export function litresLost(snapshot) {
  const v = snapshot?.water?.unexplainedVolumeL;
  return finite(v) ? Math.max(0, v) : 0;
}

/** Loss rate over the last `window` minutes from a recorded [{t, litres}] series. */
export function recentRate(series, window = 30) {
  if (!series?.length) return null;
  const last = series.at(-1);
  const first = [...series].reverse().find(point => point.t <= last.t - window) || series[0];
  const dt = last.t - first.t;
  return dt >= 10 ? Math.max(0, (last.litres - first.litres) / dt) : null;
}

/** Plain status of one side, derived only from that side's engine snapshot. */
export function sideStatus(snapshot) {
  const status = snapshot?.status || {};
  const phase = status.phase || 'monitoring';
  const inv = snapshot?.investigation || {};
  const alarm = inv.alarm;
  const diag = inv.diagnosis;
  const corr = (snapshot?.corrections || []).at(-1);
  const pending = snapshot?.pendingApproval;
  const credible = inv.credibleSet || [];
  const names = list => list.map(id => causeShort(id)).join(', ');
  if (!alarm && !diag && !corr) return { key: 'watching', tone: 'calm', label: 'Watching', text: snapshot?.clock?.t ? 'The meter matches the plan so far.' : 'Shift not started.' };
  if (pending?.category === 'experiment') return { key: 'test-proposed', tone: 'act', label: 'Test proposed', text: 'A small schedule change that makes the suspects read differently.' };
  if (pending) return { key: 'fix-proposed', tone: 'act', label: 'Fix proposed', text: diag ? `Identified ${causeShort(diag.hypothesis)}. Repair waiting for approval.` : 'Repair waiting for approval.' };
  if (phase === 'experimenting') return { key: 'testing', tone: 'act', label: 'Testing', text: 'Safe test running. The suspects now predict different readings.' };
  if (corr?.status === 'verified' || phase === 'resolved') return { key: 'verified', tone: 'good', label: 'Fixed and verified', text: `${causeShort(corr?.target || diag?.hypothesis)} repaired. Fresh readings confirm the loss stopped.` };
  if (phase === 'verifying') return { key: 'verifying', tone: 'act', label: 'Checking the fix', text: 'Repair done. Watching fresh readings before calling it fixed.' };
  if (['correcting', 'mitigating'].includes(phase)) return { key: 'repairing', tone: 'act', label: 'Repairing', text: `${causeShort(corr?.target || diag?.hypothesis)} is being serviced.` };
  if (phase === 'insufficient-evidence' || phase === 'no-model-fits') return { key: 'stuck', tone: 'bad', label: 'Cannot name the source', text: credible.length > 1 ? `Still one of: ${names(credible)}. It cannot tell which, so nothing gets fixed.` : 'No explanation fits well enough to act on.' };
  if (diag) return { key: 'identified', tone: 'act', label: 'Identified', text: `${causeShort(diag.hypothesis)}.` };
  return { key: 'alarm', tone: 'bad', label: 'Alarm', text: credible.length > 1 ? `Something is wrong. It could be any of: ${names(credible)}.` : 'Something is wrong. The meter cannot say where.' };
}

/** Station marks for the mini factory: suspects ('?'), identified ('!'), fixed ('✓'). */
export function sideMarks(snapshot) {
  const marks = {};
  const st = sideStatus(snapshot);
  const inv = snapshot?.investigation || {};
  if (['alarm', 'stuck', 'test-proposed', 'testing'].includes(st.key)) for (const id of inv.credibleSet || []) marks[id] = 'suspect';
  const diag = inv.diagnosis;
  if (diag && ['identified', 'fix-proposed', 'repairing', 'verifying'].includes(st.key)) marks[diag.location?.id || diag.hypothesis] = 'identified';
  const corr = (snapshot?.corrections || []).at(-1);
  if (st.key === 'verified' && corr?.target) marks[corr.target] = 'fixed';
  return marks;
}

/**
 * Story beats, in the order they can happen. Each is detected from real engine events
 * or states; `caption` builds the presenter caption from live numbers only.
 */
export const BEATS = [
  { id: 'intro', when: () => true, hold: 5200,
    caption: ({ caseName }) => `<b>${esc(caseName)}.</b> Same simulated factory, same hidden fault, same shared meter on both sides. Left: a monitor that only watches the meter. Right: FABTRACE.` },
  { id: 'alarm', when: ({ withEvents, withoutEvents }) => withEvents.some(e => e.type === 'anomaly.detected') && withoutEvents.some(e => e.type === 'anomaly.detected'), hold: 5200,
    caption: ({ withSnap }) => { const a = withSnap?.investigation?.alarm; return `<b>Minute ${esc(a?.raisedAt ?? '')}: both raise the same alarm.</b> The meter reads about ${finite(a?.meanExcessLpm) ? `${a.meanExcessLpm.toFixed(1)} L/min` : 'more than'} more than planned. Neither knows <em>where</em> the water is going.`; } },
  { id: 'test', when: ({ withSnap }) => withSnap?.pendingApproval?.category === 'experiment', hold: 5600, approve: true,
    caption: ({ withSnap }) => `<b>FABTRACE proposes a safe test:</b> ${esc(plainProposal(withSnap.pendingApproval))}. Deadlines kept. The presenter approves it. The monitor on the left can only wait.` },
  { id: 'fix', when: ({ withSnap }) => withSnap?.pendingApproval && withSnap.pendingApproval.category !== 'experiment', hold: 5600, approve: true,
    caption: ({ withSnap, withoutSnap }) => { const d = withSnap?.investigation?.diagnosis; const left = withoutSnap?.investigation?.credibleSet || []; return `<b>The test separated the suspects: FABTRACE names ${esc(causeShort(d?.hypothesis || '?'))}</b> and proposes the repair. ${left.length > 1 ? `The left side still sees ${esc(left.map(causeShort).join(' or '))}.` : ''} Approved.`; } },
  { id: 'verified', when: ({ withEvents }) => withEvents.some(e => e.type === 'recovery.verified'), hold: 5200,
    caption: ({ withSnap }) => `<b>Minute ${esc(withSnap?.clock?.t)}: fresh readings confirm the fix.</b> FABTRACE’s counter stops climbing. The left counter keeps going.` },
  { id: 'stuck', when: ({ withoutEvents }) => withoutEvents.some(e => e.type === 'diagnosis.abstained'), hold: 5200,
    caption: ({ withoutSnap }) => { const c = withoutSnap?.investigation?.credibleSet || []; return `<b>Minute ${esc(withoutSnap?.clock?.t)}: the monitor gives up.</b> Watching alone cannot tell ${c.length > 1 ? esc(c.map(causeShort).join(' from ')) : 'the suspects apart'}, so nobody knows what to repair.`; } },
  { id: 'end', when: ({ withSnap, withoutSnap }) => withSnap?.clock?.done && withoutSnap?.clock?.done, hold: 0,
    caption: ({ withSnap, withoutSnap }) => { const a = litresLost(withoutSnap), b = litresLost(withSnap); return `<b>End of shift: ${whole(a)} L lost without FABTRACE, ${whole(b)} L with it.</b> ${a > b ? `${whole(a - b)} L of ultrapure water saved in one simulated shift.` : ''} Simulated; the hidden fault stays sealed.`; } },
];

export function plainProposal(p) {
  const e = p?.experiment;
  if (e?.kind === 'shift') return `start batch ${e.lot} on Station ${String(e.tool).slice(1)} ${Math.abs(e.deltaMinutes)} min ${e.deltaMinutes < 0 ? 'earlier' : 'later'}`;
  if (e?.kind === 'isolate') return `briefly isolate the idle ${causeShort(e.zone).replace(' leak', '')}`;
  if (e?.kind === 'pressure') return `briefly lower pressure in ${causeShort(e.zone).replace(' leak', '')}`;
  return String(p?.title || 'a small change').replace(/^Experiment:\s*/, '');
}

/** Next beat that has become true and has not been shown yet. */
export function nextBeat(shown, ctx) {
  return BEATS.find(beat => !shown.has(beat.id) && beat.when(ctx)) || null;
}
