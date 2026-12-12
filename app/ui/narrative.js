// Headline and sub-line for the investigation, derived only from the
// controller's state (never from hidden truth).
import { HYPOTHESES, TOOLS, ZONES } from '../../engine/plant.js';
import { describe } from '../../engine/design.js';

const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const last = (log, kinds) => { for (let i = log.length - 1; i >= 0; i--) if (kinds.includes(log[i].kind)) return log[i]; return null; };

export function narrative(ep) {
  const c = ep.ctrl, log = c.log, t = ep.t;
  const H = h => HYPOTHESES[h];
  if (t === 0) return { h: 'Six tools share one meter.', d: 'Press Play. FABTRACE predicts the shared meter minute by minute from the production schedule, and learns each tool’s true draw online. The fault you chose is sealed inside the simulator.' };

  if (c.mode === 'investigating' || c.mode === 'experimenting') {
    const p = c.post;
    if (c.activeExp) {
      const e = c.activeExp;
      return {
        h: `<em>${esc(cap(describe(e)))}</em> — so ${H(e.h1).id} and ${H(e.h2).id} must disagree.`,
        d: `So far “${H(e.h1).label}” and “${H(e.h2).label}” are ${e.sepNow.toFixed(1)}σ apart. With this change their predictions over the next hour separate by ${e.sepAfter.toFixed(1)}σ (vs ${e.sepBefore.toFixed(1)}σ without). Expected gain ${e.gain.toFixed(2)} nats. No extra water, no extra cycles, deadline kept.`,
      };
    }
    const exc = c.alarm ? c.alarm.excess : 0;
    const cred = p ? p.credible.map(h => H(h).id).join(', ') : '';
    const amb = c.ambiguity();
    const tie = amb && amb.pairs.find(x => x.sep < 1 && p.prob[x.a] > 0.05 && p.prob[x.b] > 0.05);
    return {
      h: `The meter reads ${Math.abs(exc).toFixed(1)} L/min ${c.alarm?.dir === 'below' ? 'less' : 'more'} than the schedule explains. It can’t say where.`,
      d: `Still plausible: ${cred}.${tie ? ` ${H(tie.a).id} and ${H(tie.b).id} predict the same readings (${tie.sep.toFixed(1)}σ apart) — waiting will not separate them.` : ''} ${last(log, ['design'])?.t >= t - 3 ? esc(last(log, ['design']).body) : ''}`,
    };
  }
  if (c.mode === 'unresolved' || c.mode === 'inconsistent') {
    const e = last(log, ['abstain']);
    return { h: c.mode === 'inconsistent' ? 'No modelled explanation fits. FABTRACE won’t guess.' : 'Not enough evidence to name a source. FABTRACE won’t guess.', d: esc(e?.body || '') };
  }
  if (c.mode === 'recovering' || c.mode === 'mitigated') {
    const d = c.diagnosis, rec = last(log, ['recover']);
    return { h: `${H(d.h).label}: ${H(d.h).kind === 'bias' ? (d.theta * 100).toFixed(1) + '%' : d.theta.toFixed(1) + ' L/min'}.`, d: esc(rec?.body || '') };
  }
  if (c.mode === 'verifying') return { h: 'Action taken. Now measuring whether it worked.', d: esc(last(log, ['verify'])?.body || '') };
  if (c.diagnosis && c.events.resolvedAt != null) {
    const d = c.diagnosis, v = last(log, ['verify', 'recover']);
    if (H(d.h).kind === 'bias') return { h: 'The meter was wrong, not the plant.', d: esc(last(log, ['recover'])?.body || '') };
    return { h: `${H(d.h).label.replace(' over-consuming', '')} found, fixed, and re-measured.`, d: esc(v?.body || '') };
  }
  if (c.supplyRestricted) {
    const held = c.held.size;
    return { h: 'Fresh supply is capped. The tank falls — and the meter says why.', d: `Consumption matches the schedule, so this is a supply limit, not a fault. UPW goes to production first; reclaimed water serves utility demand before any fresh water. ${held ? `${held} lot(s) held until inventory allows — never run short.` : 'All lots can still run.'}` };
  }
  const dis = last(log, ['dismiss']);
  if (dis && dis.t > t - 30) return { h: 'False alarm, dismissed on evidence.', d: esc(dis.body) };
  return { h: 'Six tools share one meter. Everything it reads is explained.', d: 'Readings stay inside sensor noise of the schedule-based prediction. Per-tool draw is being calibrated from quiet periods.' };
}

const cap = s => s[0].toUpperCase() + s.slice(1);
export { esc, TOOLS, ZONES };
