// Plain-language headline and detail for the current investigation state,
// derived only from the controller's state (never from hidden truth). Plain
// text: the frontend decides how to style it.

import { HYPOTHESES } from './plant.js';
import { describe } from './design.js';

const last = (log, kinds) => { for (let i = log.length - 1; i >= 0; i--) if (kinds.includes(log[i].kind)) return log[i]; return null; };
const cap = s => s[0].toUpperCase() + s.slice(1);
const H = h => HYPOTHESES[h];

/** Coarse confidence label for the leading explanation. */
export function confidenceLabel(c) {
  if (c.diagnosis && !c.alarm) return 'high';
  const p = c.post;
  if (!p) return 'none';
  const pb = p.prob[p.best];
  if (pb >= 0.95) return 'high';
  if (pb >= 0.7) return 'moderate';
  return 'low';
}

/** Phase used by the interface to pick a visual state. */
export function phaseOf(c) {
  if (c.pending) return 'awaiting-approval';
  switch (c.mode) {
    case 'monitoring': return c.diagnosis && c.events.resolvedAt != null && c.events.resolvedAt >= (c.diagnosis.t ?? 0) ? 'resolved' : 'monitoring';
    case 'investigating': return c.activeExp ? 'experimenting' : 'investigating';
    case 'unresolved': return c.activeExp ? 'experimenting' : 'insufficient-evidence';
    case 'inconsistent': return 'no-model-fits';
    case 'awaiting-approval': return 'awaiting-approval';
    case 'declined': return 'correction-declined';
    case 'deferred': return 'correction-deferred';
    case 'recovering': return 'correcting';
    case 'mitigated': return 'mitigating';
    case 'verifying': return 'verifying';
    case 'alarm': return 'alarm-only';
    default: return c.mode;
  }
}

export function narrative(c, t) {
  const log = c.log;
  if (t === 0) return { headline: 'Six tools share one meter.', detail: 'FABTRACE predicts the shared meter minute by minute from the production schedule and learns each tool’s true draw online. Any fault is sealed inside the simulator.' };
  if (c.pending) {
    const p = c.pending;
    return { headline: `Waiting for approval: ${p.title}.`, detail: p.summary };
  }
  if (c.mode === 'investigating') {
    const p = c.post;
    if (c.activeExp) {
      const e = c.activeExp;
      return {
        headline: `${cap(describe(e))} — so ${H(e.h1).id} and ${H(e.h2).id} must disagree.`,
        detail: `So far “${H(e.h1).label}” and “${H(e.h2).label}” are ${e.sepNow.toFixed(1)}σ apart. With this change their predictions over the next hour separate by ${e.sepAfter.toFixed(1)}σ (vs ${e.sepBefore.toFixed(1)}σ without). Expected gain ${e.gain.toFixed(2)} nats.`,
      };
    }
    const exc = c.alarm ? c.alarm.excess : 0;
    const cred = p ? p.credible.map(h => H(h).id).join(', ') : '';
    const amb = p ? c.ambiguity() : null;
    const tie = amb && amb.pairs.find(x => x.sep < 1 && p.prob[x.a] > 0.05 && p.prob[x.b] > 0.05);
    const design = last(log, ['design']);
    return {
      headline: `The meter reads ${Math.abs(exc).toFixed(1)} L/min ${c.alarm?.dir === 'below' ? 'less' : 'more'} than the schedule explains. It can’t yet say where.`,
      detail: `Still plausible: ${cred}.${tie ? ` ${H(tie.a).id} and ${H(tie.b).id} predict the same readings (${tie.sep.toFixed(1)}σ apart) — waiting will not separate them.` : ''}${design && design.t >= t - 3 ? ' ' + design.body : ''}`,
    };
  }
  if (c.mode === 'unresolved' || c.mode === 'inconsistent') {
    const e = last(log, ['abstain']);
    return { headline: c.mode === 'inconsistent' ? 'No modelled explanation fits. FABTRACE won’t guess.' : 'Not enough evidence to name a source. FABTRACE won’t guess.', detail: e?.body || '' };
  }
  if (c.mode === 'declined') return { headline: 'Correction declined. The diagnosis stands.', detail: last(log, ['recover'])?.body || '' };
  if (c.mode === 'deferred') return { headline: 'Diagnosis made; intervention deferred.', detail: c.diagnosis?.intervention?.reason || last(log, ['recover'])?.body || '' };
  if (c.mode === 'recovering' || c.mode === 'mitigated' || c.mode === 'awaiting-approval') {
    const d = c.diagnosis, rec = last(log, ['recover']);
    return { headline: `${H(d.h).label}: ${H(d.h).kind === 'bias' ? (d.theta * 100).toFixed(1) + '%' : d.theta.toFixed(1) + ' L/min'}.`, detail: rec?.body || '' };
  }
  if (c.mode === 'verifying') return { headline: 'Action taken. Now measuring whether it worked.', detail: last(log, ['verify'])?.body || '' };
  if (c.mode === 'alarm') return { headline: 'Alarm raised. No localisation in this policy.', detail: last(log, ['recover'])?.body || '' };
  if (c.diagnosis && c.events.resolvedAt != null) {
    const d = c.diagnosis, v = last(log, ['verify', 'recover']);
    if (H(d.h).kind === 'bias') return { headline: 'The meter was wrong, not the plant.', detail: last(log, ['recover'])?.body || '' };
    return { headline: `${H(d.h).label.replace(' over-consuming', '')} found, fixed and re-measured.`, detail: v?.body || '' };
  }
  if (c.supplyRestricted) {
    const held = c.held.size;
    return { headline: 'Fresh supply is capped. The tank falls — and the meter says why.', detail: `Consumption matches the schedule, so this is a supply limit, not a fault. UPW goes to production first; reclaimed water serves utility demand before any fresh water. ${held ? `${held} lot(s) held until inventory allows — never run short.` : 'All lots can still run.'}` };
  }
  const dis = last(log, ['dismiss']);
  if (dis && dis.t > t - 30) return { headline: 'False alarm, dismissed on evidence.', detail: dis.body };
  return { headline: 'Everything the meter reads is explained.', detail: 'Readings stay inside sensor noise of the schedule-based prediction. Per-tool draw is being calibrated from quiet periods.' };
}
