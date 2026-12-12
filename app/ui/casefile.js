// Case file: the controller's current beliefs and its reasoning log.
import { HYPOTHESES, truthHypothesis } from '../../engine/plant.js';
import { esc } from './narrative.js';

const GROUPS = [['Nothing wrong', [0]], ['Tool over-consumption', [1, 2, 3, 4, 5, 6]], ['Zone leak', [7, 8, 9]], ['Instrument', [10]]];

export class CaseFile {
  constructor(root) {
    this.hyps = root.querySelector('#hyps'); this.fit = root.querySelector('#fit');
    this.log = root.querySelector('#log'); this.stamp = root.querySelector('#stamp');
    this.rendered = 0; this.buildRows();
  }
  buildRows() {
    this.hyps.innerHTML = '';
    this.rows = [];
    for (const [g, hs] of GROUPS) {
      const gl = document.createElement('div'); gl.className = 'hyp-group'; gl.textContent = g; this.hyps.append(gl);
      for (const h of hs) {
        const row = document.createElement('div'); row.className = 'hyp-row';
        row.innerHTML = `<span class="hyp-id">${HYPOTHESES[h].id}</span><span class="hyp-bar" title="${HYPOTHESES[h].label}"><b style="width:0%"></b><span class="lbl"></span></span><span class="hyp-p">—</span>`;
        this.hyps.append(row);
        this.rows[h] = { row, bar: row.querySelector('b'), lbl: row.querySelector('.lbl'), p: row.querySelector('.hyp-p') };
      }
    }
    this.amb = document.createElement('p'); this.amb.className = 'amb'; this.hyps.append(this.amb);
  }

  update(ep, view) {
    const c = ep.ctrl, post = c.post;
    const stampTxt = { monitoring: 'monitoring', investigating: c.activeExp ? 'experimenting' : 'investigating', recovering: 'recovering', verifying: 'verifying', mitigated: 'mitigating', unresolved: 'abstaining', inconsistent: 'abstaining', alarm: 'alarm' }[c.mode] || c.mode;
    const s = c.diagnosis && c.mode === 'monitoring' && c.events.resolvedAt != null ? 'resolved' : stampTxt;
    this.stamp.textContent = s; this.stamp.className = `stamp ${s === 'resolved' ? 'identified' : s}`;
    const truthH = view.truth ? truthHypothesis(ep.plant.fault) : null;
    const top = view.highlight || (view.traces ? view.traces.top : []);
    if (!post) {
      for (let h = 0; h < HYPOTHESES.length; h++) {
        const r = this.rows[h];
        r.bar.style.width = '0%'; r.p.textContent = '—'; r.lbl.textContent = h === 0 ? 'no alarm — readings explained' : '';
        r.row.className = `hyp-row${truthH === h ? ' truth' : ''}`;
      }
      this.amb.textContent = '';
      this.fit.innerHTML = c.diagnosis && c.events.resolvedAt != null
        ? `Last case: <strong>${esc(HYPOTHESES[c.diagnosis.h].label)}</strong>, P = ${c.diagnosis.p.toFixed(3)} at ${c.diagnosis.t} min. The eleven explanations are compared only after the detector fires.`
        : 'The eleven explanations are compared once the detector fires. Until then the meter is checked against the schedule every minute.';
    } else {
      const cred = new Set(post.credible);
      for (let h = 0; h < HYPOTHESES.length; h++) {
        const r = this.rows[h], p = post.prob[h];
        r.bar.style.width = `${Math.max(0.3, p * 100).toFixed(1)}%`;
        r.p.textContent = p >= 0.995 ? '>99%' : p < 0.005 ? '<1%' : `${(p * 100).toFixed(0)}%`;
        const k = top.indexOf(h);
        const mag = h === 0 || !Number.isFinite(post.mean[h]) ? '' : HYPOTHESES[h].kind === 'bias' ? `${(post.mean[h] * 100).toFixed(1)}%` : `${post.mean[h].toFixed(1)} L/min`;
        r.lbl.textContent = p > 0.04 ? mag : '';
        const inside = p > 0.55;
        r.lbl.classList.toggle('in', inside);
        r.lbl.style.left = inside ? '6px' : `calc(${(p * 100).toFixed(1)}% + 6px)`;
        r.row.className = `hyp-row${k === 0 ? ' a' : k === 1 ? ' b' : k === 2 ? ' c' : ''}${cred.has(h) ? '' : ' dim'}${truthH === h ? ' truth' : ''}`;
      }
      const amb = c.ambiguity();
      const ties = amb ? amb.pairs.filter(x => x.sep < 1 && post.prob[x.a] > 0.03 && post.prob[x.b] > 0.03) : [];
      // group explanations that the evidence cannot yet tell apart (connected components)
      const parent = new Map();
      const find = x => { while (parent.get(x) !== x) x = parent.get(x); return x; };
      for (const x of ties) { for (const h of [x.a, x.b]) if (!parent.has(h)) parent.set(h, h); parent.set(find(x.a), find(x.b)); }
      const groups = new Map();
      for (const h of parent.keys()) { const r0 = find(h); if (!groups.has(r0)) groups.set(r0, []); groups.get(r0).push(h); }
      const gs = [...groups.values()].filter(g => g.length > 1).map(g => g.sort((a, b) => a - b).map(h => HYPOTHESES[h].id).join(' ≡ '));
      this.amb.textContent = gs.length ? `Indistinguishable on the evidence so far (< 1σ apart): ${gs.join('; ')}.` : '';
      const best = post.best;
      const fitOk = post.fitZ < 4.5;
      this.fit.innerHTML = `Leading: <strong>${esc(HYPOTHESES[best].label)}</strong>. ${fitOk ? `Its fit is within noise (${post.fitZ.toFixed(1)}σ).` : `<strong>Its fit is ${post.fitZ.toFixed(1)}σ worse than noise allows</strong> — relative probability is not a diagnosis.`} Remaining uncertainty ${post.entropy.toFixed(2)} nats; 95% credible set {${post.credible.map(h => HYPOTHESES[h].id).join(', ')}}.`;
    }
    this.renderLog(c);
  }

  renderLog(c) {
    if (c.log.length === this.rendered) return;
    const fresh = c.log.slice(this.rendered);
    for (const e of fresh) {
      const li = document.createElement('li');
      li.className = `${e.kind} fresh`;
      let extra = '';
      const exp = e.kind === 'experiment' ? c.experiments.find(x => x.id === e.data?.exp) : null;
      if (exp) {
        extra = `<details class="more"><summary>options weighed</summary><ul class="alts">${exp.alternatives.map(a => `<li class="${a.chosen ? 'chosen' : ''}"><span>${esc(a.text)}</span><span>${a.gain.toFixed(3)} nats</span></li>`).join('')}${exp.rejected.map(r => `<li class="rej"><s>${esc(r.lot || (r.kind + ' ' + (r.zone != null ? 'Z' + (r.zone + 1) : '')))}</s><span>${esc(r.reason)}</span></li>`).join('')}</ul></details>`;
      } else if (e.kind === 'design' && e.data) {
        extra = `<details class="more"><summary>options weighed</summary><ul class="alts">${(e.data.alternatives || []).map(a => `<li><span>${esc(a.text)}</span><span>${a.gain.toFixed(3)} nats</span></li>`).join('')}${(e.data.rejected || []).map(r => `<li class="rej"><s>${esc(r.lot || (r.kind + ' ' + (r.zone != null ? 'Z' + (r.zone + 1) : '')))}</s><span>${esc(r.reason)}</span></li>`).join('')}</ul></details>`;
      }
      li.innerHTML = `<span class="lt">${String(e.t).padStart(3, '0')}</span><span class="lh">${esc(e.title)}</span><p class="lb">${esc(e.body)}</p>${extra}`;
      this.log.prepend(li);
      setTimeout(() => li.classList.remove('fresh'), 700);
    }
    this.rendered = c.log.length;
  }
  reset() { this.log.innerHTML = ''; this.rendered = 0; }
}
