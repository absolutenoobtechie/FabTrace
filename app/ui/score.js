// "The score": one time axis carrying everything the forensic argument needs.
//   flow lane      raw shared-meter reading against the schedule's expectation
//   residual lane  what the schedule cannot explain, with each explanation's prediction
//   tool lanes     the schedule itself — the instrument FABTRACE plays to create evidence
//   inventory lane UPW and reclaim stock, supply restrictions
// Everything drawn comes from the engine's state; nothing is invented here.

import { TOOLS, ZONES, HYPOTHESES, UPW, RECLAIM, FRESH, P0_BAR } from '../../engine/plant.js';
import { signature } from '../../engine/infer.js';
import { C, HYP_STYLE, hypColor } from './theme.js';

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

export class Score {
  constructor(canvas, opts = {}) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.compact = !!opts.compact;
    this.span = opts.span ?? 160; this.lead = opts.lead ?? 48;
    this.hit = [];
    this.fork = null; // { exp, start }
  }

  resize() {
    const r = this.cv.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.cv.width !== Math.round(r.width * dpr) || this.cv.height !== Math.round(r.height * dpr)) {
      this.cv.width = Math.round(r.width * dpr); this.cv.height = Math.round(r.height * dpr);
    }
    this.W = r.width; this.H = r.height; this.dpr = dpr;
  }

  layout() {
    const H = this.H, gx = 66, right = 10;
    const L = { gx, x1: this.W - right, axis: 22 };
    const toolH = this.compact ? 15 : Math.max(16, Math.min(22, H * 0.04));
    const zoneGap = this.compact ? 4 : 7;
    const toolsH = 6 * toolH + 2 * zoneGap + (this.compact ? 6 : 16);
    const short = H < 430;
    const invH = this.compact ? 0 : short ? 40 : Math.max(52, H * 0.12);
    const flowH = this.compact || short ? 0 : Math.max(52, H * 0.14);
    const avail = H - L.axis - toolsH - invH - flowH - (this.compact ? 6 : 26);
    let y = 4;
    L.flow = { y, h: flowH }; y += flowH + (flowH ? 8 : 0);
    L.res = { y, h: Math.max(110, avail) }; y += L.res.h + 10;
    L.tools = { y, h: toolsH, toolH, zoneGap }; y += toolsH;
    L.inv = { y, h: invH }; y += invH + (invH ? 6 : 0);
    L.axisY = H - L.axis;
    return L;
  }

  draw(ep, view) {
    this.resize();
    const ctx = this.ctx, W = this.W, H = this.H;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    this.hit = [];
    const L = this.layout();
    const tNow = view.tNow;            // fractional minutes, for smooth motion
    const horizon = ep.scn.horizon;
    let t0 = Math.max(0, tNow - (this.span - this.lead));
    let t1 = t0 + this.span;
    if (t1 > horizon) { t1 = horizon; t0 = Math.max(0, t1 - this.span); }
    const X = tau => L.gx + (tau - t0) / (t1 - t0) * (L.x1 - L.gx);
    this.X = X; this.t0 = t0; this.t1 = t1; this.L = L;
    const ctrl = ep.ctrl;
    const nowX = X(tNow);

    // future wash
    ctx.fillStyle = C.paper2;
    ctx.fillRect(nowX, 0, L.x1 - nowX, L.axisY);
    ctx.fillStyle = C.faint; ctx.font = `italic 15px ${C.hand}`; ctx.textAlign = 'left';
    if (L.x1 - nowX > 70) ctx.fillText('planned', nowX + 8, L.res.y + 14);

    // experiment windows (sodium highlighter) across residual + tool lanes
    for (const e of ctrl.experiments) {
      const a = X(e.kind === 'shift' ? Math.min(e.from, e.to) : e.from);
      const b = X(e.kind === 'shift' ? Math.max(e.from, e.to) + (ep.plant.batches.find(x => x.id === e.batch)?.duration ?? 0) : e.to);
      if (b < L.gx || a > L.x1) continue;
      ctx.fillStyle = 'rgba(242,182,0,0.20)';
      ctx.fillRect(Math.max(L.gx, a), L.res.y, Math.min(L.x1, b) - Math.max(L.gx, a), L.tools.y + L.tools.h - L.res.y);
    }

    this.clipX = [L.gx, L.x1];
    if (L.flow.h) this.drawFlow(ctx, ep, L, X, t0, t1, view);
    this.drawResidual(ctx, ep, L, X, t0, t1, view);
    this.drawTools(ctx, ep, L, X, t0, t1, view);
    if (L.inv.h) this.drawInventory(ctx, ep, L, X, t0, t1, view);

    // time axis
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(L.gx, L.axisY + 0.5); ctx.lineTo(L.x1, L.axisY + 0.5); ctx.stroke();
    ctx.fillStyle = C.graphite; ctx.font = `600 11.5px ${C.text}`; ctx.textAlign = 'center';
    const step = (t1 - t0) > 120 ? 20 : 10;
    for (let tau = Math.ceil(t0 / step) * step; tau <= t1; tau += step) {
      const x = X(tau);
      ctx.fillRect(x, L.axisY, 1, 4);
      if (Math.abs(x - nowX) > 26) ctx.fillText(`${tau}`, x, L.axisY + 15);
    }
    ctx.textAlign = 'left'; ctx.fillText('min', L.gx - 36, L.axisY + 15);

    // now line
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(nowX + 0.5, 0); ctx.lineTo(nowX + 0.5, L.axisY); ctx.stroke();
    ctx.fillStyle = C.ink; ctx.font = `700 11px ${C.text}`; ctx.textAlign = 'center';
    ctx.fillText('NOW', nowX, L.axisY + 15);
  }

  laneLabel(ctx, y, text, sub) {
    ctx.fillStyle = C.ink; ctx.font = `700 11px ${C.text}`; ctx.textAlign = 'left';
    ctx.fillText(text.toUpperCase(), 0, y + 11);
    if (sub) { ctx.fillStyle = C.graphite; ctx.font = `italic 13px ${C.hand}`; ctx.fillText(sub, 0, y + 25); }
  }

  drawFlow(ctx, ep, L, X, t0, t1) {
    const { y, h } = L.flow;
    this.laneLabel(ctx, y, 'Meter', 'L/min');
    ctx.save(); ctx.beginPath(); ctx.rect(L.gx, y - 2, L.x1 - L.gx, h + 4); ctx.clip();
    const rows = ep.ctrl.rows.filter(r => r.kind === 'm' && r.t >= t0 - 1 && r.t <= t1);
    const max = 110;
    const Y = v => y + h - Math.max(0, Math.min(max, v)) / max * h;
    ctx.strokeStyle = C.rule; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(L.gx, y + h + 0.5); ctx.lineTo(L.x1, y + h + 0.5); ctx.stroke();
    // expected (stepped)
    ctx.strokeStyle = C.graphite; ctx.setLineDash([3, 3]); ctx.lineWidth = 1.2; ctx.beginPath();
    rows.forEach((r, i) => { const x = X(r.t), v = Y(r.y0); i ? ctx.lineTo(x, v) : ctx.moveTo(x, v); ctx.lineTo(X(r.t + 1), v); });
    ctx.stroke(); ctx.setLineDash([]);
    // observed
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1.6; ctx.beginPath();
    rows.forEach((r, i) => { const x = X(r.t + 0.5), v = Y(r.y * (ep.ctrl.meterGain || 1)); i ? ctx.lineTo(x, v) : ctx.moveTo(x, v); });
    ctx.stroke();
    // future expectation
    const fut = ep.ctrl.schedule ? futureNominal(ep, Math.floor(ep.t), Math.min(t1, ep.scn.horizon - 1)) : [];
    ctx.strokeStyle = C.faint; ctx.setLineDash([3, 3]); ctx.beginPath();
    fut.forEach((r, i) => { const x = X(r.t), v = Y(r.y0); i ? ctx.lineTo(x, v) : ctx.moveTo(x, v); ctx.lineTo(X(r.t + 1), v); });
    ctx.stroke(); ctx.setLineDash([]);
    ctx.restore();
  }

  drawResidual(ctx, ep, L, X, t0, t1, view) {
    const { y, h } = L.res, ctrl = ep.ctrl;
    this.laneLabel(ctx, y, this.compact ? 'Unexplained' : 'Unexplained', 'L/min');
    const mu = ctrl.base.mu;
    const rows = ctrl.rows.filter(r => r.kind === 'm' && r.t >= t0 - 1 && r.t <= t1);
    const res = rows.map(r => ({ t: r.t, v: r.r - dot(r.A, mu) }));
    let hi = 5, lo = -3;
    for (const p of res) { hi = Math.max(hi, p.v + 1); lo = Math.min(lo, p.v - 1); }
    const tr = view.traces;
    if (tr) for (const s of [...tr.past, ...tr.future]) for (const v of s.hyp) { hi = Math.max(hi, v - s.y0 + 1); lo = Math.min(lo, v - s.y0 - 1); }
    hi = Math.min(hi, 25); lo = Math.max(lo, -12);
    const Y = v => y + (hi - v) / (hi - lo) * h;
    this.resY = Y;
    // noise band ±2σ
    const s2 = 2 * ep.scn.noise.meter;
    ctx.fillStyle = C.band; ctx.fillRect(L.gx, Y(s2), L.x1 - L.gx, Y(-s2) - Y(s2));
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(L.gx, Math.round(Y(0)) + 0.5); ctx.lineTo(L.x1, Math.round(Y(0)) + 0.5); ctx.stroke();
    ctx.fillStyle = C.graphite; ctx.font = `600 10.5px ${C.text}`; ctx.textAlign = 'right';
    for (const v of tickVals(lo, hi)) { ctx.fillText(v > 0 ? `+${v}` : `${v}`, L.gx - 6, Y(v) + 3.5); }
    if (!this.compact) { ctx.textAlign = 'left'; ctx.font = `italic 13px ${C.hand}`; ctx.fillText('sensor noise ±2σ', L.gx + 6, Y(-s2) + 13); }

    // alarm marks
    if (ctrl.alarms) for (const a of ctrl.alarms) {
      if (a < t0 || a > t1) continue;
      ctx.strokeStyle = C.loss; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X(a), y); ctx.lineTo(X(a), y + h); ctx.stroke();
      ctx.fillStyle = C.loss; ctx.font = `700 11px ${C.text}`; ctx.textAlign = 'left'; ctx.fillText('ALARM', X(a) + 4, y + 11);
    }

    ctx.save(); ctx.beginPath(); ctx.rect(L.gx, y - 2, L.x1 - L.gx + 30, h + 4); ctx.clip();
    // hypothesis traces (fitted past + predicted future under the current plan)
    if (tr) {
      const drawSeries = (pts, k, alpha) => {
        const st = HYP_STYLE[k] || HYP_STYLE[2];
        ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = st.color; ctx.lineWidth = st.width; ctx.setLineDash(st.dash);
        ctx.beginPath(); let started = false;
        for (const p of pts) { if (p.t < t0 - 1 || p.t > t1) continue; const xx = X(p.t + 0.5), yy = Y(p.v); started ? ctx.lineTo(xx, yy) : (ctx.moveTo(xx, yy), started = true); }
        ctx.stroke(); ctx.restore();
      };
      tr.top.forEach((h, k) => {
        const past = tr.past.map(s => ({ t: s.t, v: s.hyp[k] - s.y0 }));
        let fut = tr.future.map(s => ({ t: s.t, v: s.hyp[k] - s.y0 }));
        drawSeries(past, k, 0.9);
        drawSeries(fut, k, 0.9);
      });
      // labels at right edge of future
      ctx.font = `700 12px ${C.text}`; ctx.textAlign = 'left';
      const used = [];
      if (!view.fork) tr.top.forEach((h, k) => {
        const last = tr.future.length ? tr.future[tr.future.length - 1] : tr.past[tr.past.length - 1];
        if (!last) return;
        let yy = Y(last.hyp[k] - last.y0) + 4;
        while (used.some(u => Math.abs(u - yy) < 13)) yy += 13;
        used.push(yy);
        const xx = Math.min(L.x1 - 30, X(last.t + 1) + 3);
        ctx.fillStyle = (HYP_STYLE[k] || HYP_STYLE[2]).color;
        ctx.fillText(HYPOTHESES[h].id, xx, yy);
      });
    }

    // fork: the chosen experiment pulls two predictions apart
    if (view.fork && view.fork.exp.preview) this.drawFork(ctx, view.fork, X, Y, L, t0, t1);

    // observed residual dots
    for (const p of res) {
      const x = X(p.t + 0.5), yy = Y(p.v);
      const out = Math.abs(p.v) > s2;
      ctx.fillStyle = out ? C.ink : C.graphite;
      ctx.beginPath(); ctx.arc(x, yy, out ? 2.6 : 2, 0, 6.283); ctx.fill();
    }
    ctx.restore();
    if (!this.compact && res.length) {
      ctx.fillStyle = C.graphite; ctx.font = `italic 13px ${C.hand}`; ctx.textAlign = 'left';
      ctx.fillText('● observed  −  schedule’s expectation', L.gx + 6, y + 13);
    }
  }

  drawFork(ctx, fork, X, Y, L, t0, t1) {
    const e = fork.exp, p = fork.progress;
    const ease = x => 1 - Math.pow(1 - x, 3);
    const k = ease(Math.max(0, Math.min(1, p)));
    const pts = e.preview.base.map((b, i) => {
      const q = e.preview.plan[i];
      return { t: b.t, a: b.a + (q.a - b.a) * k, b: b.b + (q.b - b.b) * k };
    });
    const series = (key, style) => {
      ctx.save(); ctx.strokeStyle = style.color; ctx.lineWidth = style.width + 0.8; ctx.setLineDash(style.dash);
      ctx.beginPath(); let s = false;
      for (const q of pts) { if (q.t < t0 || q.t > t1) continue; const xx = X(q.t + 0.5), yy = Y(q[key]); s ? ctx.lineTo(xx, yy) : (ctx.moveTo(xx, yy), s = true); }
      ctx.stroke(); ctx.restore();
    };
    ctx.save(); ctx.globalAlpha = fork.alpha ?? 1;
    // the evidence the experiment creates: where the two predictions differ
    ctx.fillStyle = 'rgba(39,55,140,0.16)';
    for (const q of pts) {
      if (q.t < t0 || q.t > t1 || Math.abs(q.a - q.b) < 0.05) continue;
      const xa = X(q.t), xb = X(q.t + 1), ya = Y(q.a), yb = Y(q.b);
      ctx.fillRect(xa, Math.min(ya, yb), xb - xa, Math.abs(ya - yb));
    }
    series('a', HYP_STYLE.forkA); series('b', HYP_STYLE.forkB);
    const lastQ = [...pts].reverse().find(q => q.t <= t1);
    if (lastQ) {
      ctx.font = `700 12px ${C.text}`; ctx.textAlign = 'left';
      const xa = Math.min(L.x1 - 22, X(lastQ.t + 1) + 4);
      let ya = Y(lastQ.a) + 4, yb = Y(lastQ.b) + 4; if (Math.abs(ya - yb) < 13) yb = ya + 13;
      ctx.fillStyle = HYP_STYLE.forkA.color; ctx.fillText(HYPOTHESES[e.h1].id, xa, ya);
      ctx.fillStyle = HYP_STYLE.forkB.color; ctx.fillText(HYPOTHESES[e.h2].id, xa, yb);
    }
    // annotate the first minute where they split
    const split = pts.find(q => Math.abs(q.a - q.b) > 0.8);
    if (split && k > 0.6) {
      const xx = X(split.t + 0.5), yy = Math.min(Y(split.a), Y(split.b)) - 10;
      ctx.fillStyle = C.ink; ctx.font = `italic 16px ${C.hand}`; ctx.textAlign = 'left';
      const txt = `${HYPOTHESES[e.h1].id} and ${HYPOTHESES[e.h2].id} now predict different readings`;
      const w = ctx.measureText(txt).width;
      const tx = Math.min(Math.max(L.gx + 4, xx - 20), L.x1 - w - 4);
      ctx.fillStyle = C.paper; ctx.fillRect(tx - 3, Math.max(L.res.y + 2, yy - 14), w + 6, 19);
      ctx.fillStyle = C.ink; ctx.fillText(txt, tx, Math.max(L.res.y + 16, yy));
    }
    ctx.restore();
  }

  drawTools(ctx, ep, L, X, t0, t1, view) {
    const { y, toolH, zoneGap } = L.tools;
    const sched = ep.plant.publicSchedule(), outs = ep.plant.publicOutages();
    const ctrl = ep.ctrl, truth = view.truth ? ep.plant.fault : null;
    const expLots = new Set(ctrl.experiments.filter(e => e.kind === 'shift').map(e => e.batch));
    const laneY = i => y + 8 + i * toolH + TOOLS[i].zone * zoneGap;
    // zone labels + pressure
    ZONES.forEach((z, zi) => {
      const ya = laneY(z.tools[0]) - 2, yb = laneY(z.tools[1]) + toolH - 2;
      ctx.strokeStyle = C.rule; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(L.gx - 30, ya); ctx.lineTo(L.gx - 30, yb); ctx.stroke();
      ctx.fillStyle = C.graphite; ctx.font = `700 11px ${C.text}`; ctx.textAlign = 'left';
      ctx.fillText(z.name, 0, (ya + yb) / 2 + 4);
      const p = ctrl.pressureAt ? ctrl.pressureAt(zi, Math.floor(view.tNow)) : 1;
      if (p < 0.999 && !this.compact) { ctx.fillStyle = C.hypA; ctx.font = `700 10px ${C.text}`; ctx.fillText(`${Math.round(p * 100)}%`, 0, (ya + yb) / 2 + 15); }
      if (truth && truth.type === 'leak' && truth.target === zi) {
        ctx.fillStyle = C.loss; ctx.font = `700 10px ${C.text}`; ctx.fillText('LEAK', 0, (ya + yb) / 2 - 8);
      }
      // outages over the zone
      for (const o of outs) {
        if (o.kind !== 'zone' || o.target !== zi) continue;
        const s = o.began ?? o.start, e = (o.began ?? o.start) + o.duration;
        if (e < t0 || s > t1) continue;
        hatch(ctx, X(s), ya, X(e) - X(s), yb - ya, o.purpose === 'test' ? C.sodium : C.graphite, 0.8, L.gx);
        if (!this.compact && X(e) - Math.max(L.gx, X(s)) > 40) { ctx.fillStyle = C.ink; ctx.font = `700 10px ${C.text}`; ctx.fillText(o.purpose === 'test' ? 'STEP TEST' : 'REPAIR', Math.max(L.gx, X(s)) + 3, ya - 2); }
      }
    });
    TOOLS.forEach((tool, i) => {
      const ly = laneY(i);
      const isTruth = truth && ((truth.type === 'tool' && truth.target === i) || (truth.type === 'double' && (truth.targets || []).includes(i)));
      ctx.fillStyle = isTruth ? C.loss : C.ink; ctx.font = `700 12px ${C.text}`; ctx.textAlign = 'left';
      ctx.fillText(tool.name + (isTruth ? ' ●' : ''), L.gx - 26, ly + toolH - 6);
      ctx.strokeStyle = C.rule; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(L.gx, ly + toolH - 1.5); ctx.lineTo(L.x1, ly + toolH - 1.5); ctx.stroke();
      for (const o of outs) {
        if (o.kind !== 'tool' || o.target !== i) continue;
        const s = o.began ?? o.start, e = s + o.duration;
        if (e < t0 || s > t1) continue;
        hatch(ctx, X(s), ly + 1, X(e) - X(s), toolH - 4, C.ok, 0.8, L.gx);
        if (!this.compact && X(e) - Math.max(L.gx, X(s)) > 36) { ctx.fillStyle = C.ok; ctx.font = `700 10px ${C.text}`; ctx.fillText('MAINT', Math.max(L.gx, X(s)) + 2, ly + toolH - 6); }
      }
    });
    ctx.save(); ctx.beginPath(); ctx.rect(L.gx, 0, L.x1 - L.gx + 8, this.H); ctx.clip();
    for (const b of sched) {
      const s = b.status === 'pending' ? b.start : b.actualStart;
      if (s == null) continue;
      const e = b.finish ?? s + b.duration;
      if (e < t0 || s > t1) continue;
      const ly = laneY(b.tool), hgt = toolH - 4;
      const x0 = X(s), w = X(e) - x0;
      // ghost of the original plan, with an arrow, when a lot was moved
      if (b.start !== b.planned && b.status === 'pending' || (b.actualStart != null && b.actualStart !== b.planned)) {
        const gx0 = X(b.planned);
        ctx.save(); ctx.globalAlpha = 0.55; ctx.setLineDash([3, 3]); ctx.strokeStyle = C.graphite; ctx.lineWidth = 1;
        ctx.strokeRect(gx0 + 0.5, ly + 1.5, X(b.planned + b.duration) - gx0 - 1, hgt - 1); ctx.restore();
        ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.beginPath();
        const ay = ly + hgt / 2 + 1, from = gx0, to = x0;
        ctx.moveTo(from, ay); ctx.lineTo(to, ay);
        const d = Math.sign(to - from) || 1; ctx.moveTo(to, ay); ctx.lineTo(to - 5 * d, ay - 3.5); ctx.moveTo(to, ay); ctx.lineTo(to - 5 * d, ay + 3.5);
        ctx.stroke();
      }
      const isExp = expLots.has(b.id);
      if (b.status === 'running') { ctx.fillStyle = C.ink; ctx.fillRect(x0, ly + 1, w, hgt); }
      else if (b.status === 'done') { ctx.fillStyle = C.done; ctx.fillRect(x0, ly + 1, w, hgt); }
      else if (b.status === 'scrapped') { ctx.fillStyle = C.loss; ctx.fillRect(x0, ly + 1, w, hgt); }
      else {
        ctx.fillStyle = C.paper; ctx.fillRect(x0, ly + 1, w, hgt);
        if (b.hold) hatch(ctx, x0, ly + 1, w, hgt, C.loss);
        ctx.strokeStyle = C.ink; ctx.lineWidth = 1.3; ctx.strokeRect(x0 + 0.5, ly + 1.5, w - 1, hgt - 1);
      }
      if (isExp) { ctx.strokeStyle = C.sodium; ctx.lineWidth = 3; ctx.strokeRect(x0 - 1, ly, w + 2, hgt + 2); }
      if (b.locked) { ctx.fillStyle = b.status === 'pending' ? C.ink : C.paper; ctx.beginPath(); ctx.moveTo(x0 + 1, ly + 1); ctx.lineTo(x0 + 7, ly + 1); ctx.lineTo(x0 + 1, ly + 7); ctx.fill(); }
      if (w > 36 && !this.compact) {
        ctx.fillStyle = b.status === 'pending' ? C.ink : C.paper; ctx.font = `600 10.5px ${C.text}`; ctx.textAlign = 'left';
        ctx.fillText(b.lot + (b.reassigned ? ' ↪' : ''), x0 + (b.locked ? 9 : 4), ly + hgt - 3);
      }
      this.hit.push({ x0, x1: x0 + w, y0: ly, y1: ly + toolH, kind: 'batch', b });
    }
    ctx.restore();
    // excess draw marks (truth only)
    if (truth && truth.type !== 'none') {
      const tr = ep.plant.trace;
      for (const r of tr) {
        if (r.t < t0 || r.t > t1) continue;
        r.toolDraw.forEach((_, i) => {
          if (truth.type === 'tool' && truth.target === i && r.excess > 0) { ctx.fillStyle = C.loss; ctx.fillRect(X(r.t), laneY(i) + toolH - 5, Math.max(1, X(r.t + 1) - X(r.t)), 3); }
        });
      }
    }
  }

  drawInventory(ctx, ep, L, X, t0, t1) {
    const { y, h } = L.inv;
    this.laneLabel(ctx, y, 'Stock');
    const ctrl = ep.ctrl;
    const Y = v => y + h - v / UPW.capacity * h;
    // supply restriction
    const s = ep.scn.supply;
    if (s) {
      const a = X(Math.max(t0, s.start)), b = X(Math.min(t1, Math.min(s.end, ep.t)));
      if (b > a) { hatch(ctx, a, y, b - a, h, C.loss, 0.35); ctx.fillStyle = C.loss; ctx.font = `700 10px ${C.text}`; ctx.textAlign = 'left'; if (b - a > 120) ctx.fillText(`FRESH SUPPLY CAPPED AT ${s.cap} L/min`, a + 4, y + 10); }
    }
    ctx.strokeStyle = C.rule; ctx.lineWidth = 1;
    ctx.strokeRect(L.gx + 0.5, y + 0.5, L.x1 - L.gx - 1, h - 1);
    ctx.setLineDash([2, 3]); ctx.strokeStyle = C.loss; ctx.beginPath(); ctx.moveTo(L.gx, Y(UPW.reserve)); ctx.lineTo(L.x1, Y(UPW.reserve)); ctx.stroke(); ctx.setLineDash([]);
    ctx.save(); ctx.beginPath(); ctx.rect(L.gx, y, L.x1 - L.gx, h); ctx.clip();
    const lv = [], rc = [];
    for (const [t, v] of ctrl.levels) if (t >= t0 - 1 && t <= t1) lv.push([t, v]);
    for (const o of ep.obsLog) if (o.t >= t0 - 1 && o.t <= t1) rc.push([o.t, o.reclaimLevel]);
    ctx.fillStyle = C.upwFill; ctx.beginPath(); ctx.moveTo(X(lv[0]?.[0] ?? t0), y + h);
    for (const [t, v] of lv) ctx.lineTo(X(t + 0.5), Y(v));
    ctx.lineTo(X((lv[lv.length - 1]?.[0] ?? t0) + 0.5), y + h); ctx.fill();
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1.3; ctx.beginPath(); lv.forEach(([t, v], i) => (i ? ctx.lineTo(X(t + 0.5), Y(v)) : ctx.moveTo(X(t + 0.5), Y(v)))); ctx.stroke();
    const YR = v => y + h - v / UPW.capacity * h;
    ctx.strokeStyle = C.ok; ctx.lineWidth = 1.6; ctx.beginPath(); rc.forEach(([t, v], i) => (i ? ctx.lineTo(X(t + 0.5), YR(v)) : ctx.moveTo(X(t + 0.5), YR(v)))); ctx.stroke();
    ctx.restore();
    ctx.font = `700 10.5px ${C.text}`; ctx.textAlign = 'right';
    const lastL = lv[lv.length - 1], lastR = rc[rc.length - 1];
    ctx.textAlign = 'left';
    if (lastL) { ctx.fillStyle = C.ink; ctx.fillText(`UPW ${Math.round(lastL[1])} L`, 0, y + 27); }
    if (lastR) { ctx.fillStyle = C.ok; ctx.fillText(`reclaim ${Math.round(lastR[1])}`, 0, y + 41); }
  }

  /** Hover lookup: returns a short description for a point. */
  probe(ep, mx, my) {
    for (const h of this.hit) if (mx >= h.x0 && mx <= h.x1 && my >= h.y0 && my <= h.y1) {
      const b = h.b;
      const moved = b.start !== b.planned ? ` · moved ${b.planned}→${b.start}` : '';
      return `<b>${b.lot}</b> on ${TOOLS[b.tool].name} · recipe ${b.recipe} · ${b.duration} min, ${b.required} L UPW<br>window ${b.earliest}–${b.latest} min, deadline ${b.deadline}${b.locked ? ' · hot lot (fixed)' : ''}${moved}<br>${b.status}${b.hold ? ' (held: supply)' : ''}${b.reassigned ? ' · reassigned' : ''}`;
    }
    if (!this.X || mx < this.L.gx || my > this.L.axisY) return null;
    const tau = Math.floor(this.t0 + (mx - this.L.gx) / (this.L.x1 - this.L.gx) * (this.t1 - this.t0));
    const row = ep.ctrl.minuteRows.get(tau);
    if (!row) return null;
    const res = row.r - dot(row.A, ep.ctrl.base.mu);
    const running = TOOLS.filter((_, i) => row.act[i]).map(t => t.name).join(' ') || 'none';
    return `<b>t = ${tau} min</b><br>meter ${row.y.toFixed(2)} L/min · expected ${(row.y0 + dot(row.A, ep.ctrl.base.mu)).toFixed(2)}<br>unexplained ${res >= 0 ? '+' : ''}${res.toFixed(2)} L/min<br>running: ${running}`;
  }
}

function futureNominal(ep, a, b) {
  const out = [];
  for (let tau = a + 1; tau <= b; tau++) {
    let y0 = 0;
    for (const bt of ep.ctrl.schedule) {
      const s = bt.status === 'pending' ? bt.start : bt.actualStart;
      if (s == null) continue;
      const k = tau - s; if (k < 0 || k >= bt.duration) continue;
      y0 += profileDraw(bt.recipe, k);
    }
    out.push({ t: tau, y0 });
  }
  return out;
}
import { recipeProfile } from '../../engine/plant.js';
const profileDraw = (r, k) => recipeProfile(r).draw[k];

function tickVals(lo, hi) {
  const span = hi - lo, step = span > 24 ? 10 : span > 12 ? 5 : span > 6 ? 2 : 1;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v);
  return out;
}

export function hatch(ctx, x, y, w, h, color, alpha = 0.8, minX = -Infinity) {
  if (x < minX) { w -= minX - x; x = minX; }
  if (w <= 0 || h <= 0) return;
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let k = -h; k < w; k += 5) { ctx.moveTo(x + k, y + h); ctx.lineTo(x + k + h, y); }
  ctx.stroke(); ctx.restore();
}

export { signature, hypColor };
