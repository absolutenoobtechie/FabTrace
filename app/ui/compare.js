// Side-by-side replay of FABTRACE against a baseline policy on the identical scenario.
import { Episode } from '../../engine/episode.js';
import { POLICIES } from '../../engine/controller.js';
import { HYPOTHESES } from '../../engine/plant.js';
import { Score } from './score.js';
import { C } from './theme.js';
import { esc } from './narrative.js';

export class Compare {
  constructor(el) {
    this.el = el; this.policy = 'passive'; this.active = false;
    this.sa = new Score(el.a, { compact: true, span: 200, lead: 40 });
    this.sb = new Score(el.b, { compact: true, span: 200, lead: 40 });
    this.lastT = -1;
  }
  reset(scn) { this.scn = scn; this.epB = null; this.active = false; this.lastT = -1; }
  open(scn, t) { this.scn = scn; this.active = true; this.ensure(t); }
  setPolicy(p, scn, t) { this.policy = p; this.epB = null; this.el.name.textContent = POLICIES[p].label; this.open(scn, t); }
  ensure(t) {
    if (!this.epB || this.epB.scn !== this.scn) { this.epB = new Episode(this.scn, this.policy); this.el.name.textContent = POLICIES[this.policy].label; this.lastT = -1; }
    while (this.epB.t < t && !this.epB.done) this.epB.step();
  }
  step(t) { if (this.active && this.epB) this.ensure(t); }

  draw(epA, view) {
    this.ensure(epA.t);
    const tracesA = epA.ctrl.traces(epA.t - 1), tracesB = this.epB.ctrl.traces(this.epB.t - 1);
    this.sa.draw(epA, { tNow: view.tNow, truth: view.truth, traces: tracesA });
    this.sb.draw(this.epB, { tNow: view.tNow, truth: view.truth, traces: tracesB });
    if (epA.t === this.lastT) return;
    this.lastT = epA.t;
    this.events(this.el.evA, epA); this.events(this.el.evB, this.epB);
    this.lossChart(epA, this.epB);
    this.table(epA, this.epB);
  }

  events(ol, ep) {
    const keep = ep.ctrl.log.filter(l => !['allocation', 'infeasible', 'supply'].includes(l.kind));
    ol.innerHTML = keep.length ? keep.slice(-9).map(l => `<li><span class="lt">${String(l.t).padStart(3, '0')}</span><span>${esc(l.title)}</span></li>`).join('') : '<li><span class="lt">—</span><span>nothing yet</span></li>';
  }

  lossChart(a, b) {
    const cv = this.el.loss, ctx = cv.getContext('2d');
    const r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = r.width * dpr; cv.height = r.height * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = r.width, H = r.height, gx = 52, gy = 26, x1 = W - 120, y1 = H - 24;
    ctx.clearRect(0, 0, W, H);
    const cum = ep => { let s = 0; return ep.plant.trace.map(t => (s += t.leak + t.excess)); };
    const A = cum(a), B = cum(b);
    const max = Math.max(50, ...A, ...B) * 1.1, hz = a.scn.horizon;
    const X = t => gx + t / hz * (x1 - gx), Y = v => y1 - v / max * (y1 - gy);
    ctx.fillStyle = C.ink; ctx.font = `700 11px ${C.text}`; ctx.textAlign = 'left';
    ctx.fillText('CUMULATIVE AVOIDABLE WATER LOSS (L) — simulator truth', 0, 12);
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(gx, gy - 4); ctx.lineTo(gx, y1); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.fillStyle = C.graphite; ctx.font = `600 11px ${C.text}`;
    for (let k = 0; k <= 4; k++) { const v = max / 1.1 * k / 4; ctx.textAlign = 'right'; ctx.fillText(Math.round(v), gx - 6, Y(v) + 4); }
    ctx.textAlign = 'center'; for (let t = 0; t <= hz; t += 60) ctx.fillText(t, X(t), y1 + 15);
    const line = (arr, col, dash, w) => { ctx.strokeStyle = col; ctx.setLineDash(dash); ctx.lineWidth = w; ctx.beginPath(); arr.forEach((v, t) => (t ? ctx.lineTo(X(t + 1), Y(v)) : ctx.moveTo(X(t + 1), Y(v)))); ctx.stroke(); ctx.setLineDash([]); };
    line(B, C.graphite, [6, 4], 2); line(A, C.hypA, [], 2.6);
    ctx.font = `700 12px ${C.text}`; ctx.textAlign = 'left';
    if (A.length) { ctx.fillStyle = C.hypA; ctx.fillText(`FABTRACE ${Math.round(A[A.length - 1])} L`, X(A.length) + 6, Y(A[A.length - 1]) + 4); }
    if (B.length) { ctx.fillStyle = C.graphite; ctx.fillText(`${POLICIES[this.policy].label.split(' ')[0]} ${Math.round(B[B.length - 1])} L`, X(B.length) + 6, Y(B[B.length - 1]) + 16); }
    for (const [ep, col] of [[a, C.hypA], [b, C.graphite]]) {
      const id = ep.ctrl.events.identifiedAt;
      if (id != null) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X(id), Y((ep === a ? A : B)[id - 1] || 0), 4, 0, 6.3); ctx.fill(); }
    }
  }

  table(a, b) {
    const row = ep => {
      const c = ep.ctrl, L = ep.plant.ledger, f = ep.scn.fault, bs = ep.plant.batches;
      return {
        detect: c.alarms.length ? `${c.alarms[0]} min` : '—',
        id: c.events.identified != null ? `${HYPOTHESES[c.events.identified].id} at ${c.events.identifiedAt} min` : c.mode === 'alarm' ? 'not attempted' : c.mode === 'unresolved' || c.mode === 'inconsistent' ? 'abstained' : '—',
        exps: c.experiments.length,
        loss: L.leak + L.toolExcess,
        done: bs.filter(x => x.status === 'done').length,
        delay: bs.reduce((s, x) => s + (x.actualStart != null ? Math.max(0, x.actualStart - x.planned) : 0), 0),
        late: bs.filter(x => x.status === 'done' && x.finish > x.deadline).length,
      };
    };
    const A = row(a), B = row(b);
    const cmp = (x, y, lowerBetter = true) => (Math.abs(x - y) < 0.5 ? '' : (x < y) === lowerBetter ? 'better' : 'worse');
    const diff = A.loss - B.loss;
    this.el.table.innerHTML = `<thead><tr><th>at t = ${a.t} min</th><th>FABTRACE</th><th>${esc(POLICIES[this.policy].label)}</th></tr></thead><tbody>
      <tr><td>First alarm</td><td>${A.detect}</td><td>${B.detect}</td></tr>
      <tr><td>Source named</td><td>${A.id}</td><td>${B.id}</td></tr>
      <tr><td>Experiments run</td><td>${A.exps}</td><td>${B.exps}</td></tr>
      <tr><td>Avoidable loss so far</td><td class="${cmp(A.loss, B.loss)}">${Math.round(A.loss)} L</td><td>${Math.round(B.loss)} L</td></tr>
      <tr><td>Difference</td><td colspan="2">${Math.abs(diff) < 0.5 ? 'none yet' : `${diff < 0 ? '' : '+'}${Math.round(diff)} L for FABTRACE (absolute; no percentage when the baseline is near zero)`}</td></tr>
      <tr><td>Lots complete</td><td>${A.done}</td><td>${B.done}</td></tr>
      <tr><td>Start delay (all lots)</td><td>${A.delay} min</td><td>${B.delay} min</td></tr>
      <tr><td>Missed deadlines</td><td>${A.late}</td><td>${B.late}</td></tr></tbody>`;
  }
}
