// Evidence: paired, seeded evaluation of FABTRACE against fair baselines.
import { C } from './theme.js';
import { hatch } from './score.js';
import { esc } from './narrative.js';

const ORDER = ['active', 'scheduleOnly', 'random', 'passive', 'conventional'];
const pct = x => (Number.isFinite(x) ? `${(x * 100).toFixed(0)}%` : '—');

export class Evidence {
  constructor(root) { this.root = root; this.data = null; this.loading = false; }

  async show() {
    if (this.data || this.loading) { if (this.data) this.render(); return; }
    this.loading = true;
    this.root.innerHTML = '<p class="note">Loading evaluation results…</p>';
    try {
      const r = await fetch('app/data/evidence.json', { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      this.data = await r.json(); this.source = 'precomputed';
    } catch (e) {
      this.root.innerHTML = `<div class="ev-head"><div><h2>No stored results found.</h2><p>Run <code>node tools/bench.mjs</code>, or run a smaller evaluation here.</p></div><div class="ev-actions"><button id="evRun">Run 20 scenarios here</button></div></div>`;
      this.root.querySelector('#evRun').onclick = () => this.runInBrowser(20);
      this.loading = false; return;
    }
    this.loading = false;
    this.render();
  }

  runInBrowser(n) {
    if (this.worker) return;
    const btn = this.root.querySelector('#evRun');
    const prog = this.root.querySelector('#evProg');
    if (btn) btn.disabled = true;
    const w = new Worker(new URL('../worker.js', import.meta.url), { type: 'module' });
    this.worker = w;
    const seedBase = 910000 + Math.floor(Math.random() * 50000);
    w.onmessage = e => {
      const m = e.data;
      if (m.progress && prog) prog.textContent = `running ${m.progress}/${m.total} paired scenarios…`;
      if (m.error) { if (prog) prog.textContent = `failed: ${m.error}`; w.terminate(); this.worker = null; if (btn) btn.disabled = false; }
      if (m.done) {
        w.terminate(); this.worker = null;
        this.data = { ...(this.data || {}), benchmark: m.benchmark, generated: new Date().toISOString(), wallSeconds: m.wallMs / 1000 };
        this.source = `fresh browser run on new seeds ${seedBase}–${seedBase + n - 1}`;
        this.render();
      }
    };
    w.postMessage({ n, seedBase });
  }

  render() {
    const d = this.data, B = d.benchmark, S = B.summary, cfg = B.config;
    const a = S.per.active, p = S.per.passive, pr = S.paired.passive;
    const pol = ORDER.filter(k => S.per[k]);
    this.root.innerHTML = `
      <div class="ev-head"><div>
        <h2>Does creating evidence beat waiting for it?</h2>
        <p>${cfg.n} paired scenarios (seeds ${cfg.seedBase}–${cfg.seedBase + cfg.n - 1}; ${this.source === 'precomputed' ? 'held out from development' : esc(this.source)}). Every policy ran on the same plant, workload, hidden fault and noise stream, and saw only the measurements its own actions produced. FABTRACE named the correct source in <b>${pct(a.correctRate)}</b> of faulty runs (95% CI ${pct(a.correctCI[0])}–${pct(a.correctCI[1])}) against <b>${pct(p.correctRate)}</b> for passive diagnosis, and changed avoidable loss by <b>${Math.round(pr.lossDiffMean)} L per run</b> (95% bootstrap CI ${Math.round(pr.lossDiffCI[0])} to ${Math.round(pr.lossDiffCI[1])} L).</p>
      </div><div class="ev-actions"><span class="status" id="evProg"></span><button id="evRun">Re-run 20 new scenarios here</button></div></div>
      <div class="ev-cols">
        <div>
          <section class="ev-sec"><h3>Outcomes by policy</h3>
            <p class="note">“Correct” = the named source equals the hidden fault. “Abstained” = the policy declined to name one (credible set too wide, or no model fits). Normal runs count toward false alarms only.</p>
            <table class="ev-table"><thead><tr><th>Policy</th><th>Correct</th><th>Wrong</th><th>Abstained</th><th>Precision when naming</th><th>Median time to locate*</th><th>Avoidable loss / run</th><th>Lots late</th><th>Constraint breaches</th></tr></thead><tbody>
            ${pol.map(k => { const s = S.per[k]; return `<tr><td><b>${esc(s.label)}</b></td><td>${pct(s.correctRate)}<br><span class="ci">${pct(s.correctCI[0])}–${pct(s.correctCI[1])}</span></td><td>${pct(s.wrongRate)}</td><td>${k === 'conventional' ? 'n/a' : pct(s.abstainRate)}</td><td>${Number.isFinite(s.precision) ? pct(s.precision) : '—'}</td><td>${Number.isFinite(s.medianLocalize) ? s.medianLocalize + ' min' : '—'}</td><td>${Math.round(s.meanAvoidableLoss)} L</td><td>${s.missedDeadlines}</td><td>${s.violations}</td></tr>`; }).join('')}
            </tbody></table>
            <p class="note">* after onset; runs never localised are counted as the rest of the shift. False-alarm runs among ${a.normal} normal scenarios: ${pol.map(k => `${S.per[k].label.split(' ')[0]} ${S.per[k].falseAlarmRuns}`).join(', ')}. Wrong identifications on normal runs: ${a.falseIdentifications}.</p>
          </section>
          <section class="ev-sec"><h3>Paired difference in avoidable loss (FABTRACE − baseline)</h3>
            <p class="note">Mean per run with 95% bootstrap interval. Left of zero means FABTRACE lost less water. Counts show runs where it lost less / more / the same.</p>
            <canvas class="ev-canvas" id="evPaired" style="height:170px"></canvas>
          </section>
          <section class="ev-sec"><h3>By fault type</h3><canvas class="ev-canvas" id="evTypes" style="height:230px"></canvas></section>
        </div>
        <div>
          <section class="ev-sec"><h3>Detectability frontier</h3>
            <p class="note">Tool over-consumption only, FABTRACE active, ${d.frontier ? d.frontier.k : '?'} scenarios per cell (different seeds, tools, onsets). Fault size against meter noise. Small cells: read as indicative, not as rates. Below ~1 L/min a fault is comparable to the tools’ own ±2% draw mismatch, and wrong calls start to appear.</p>
            <canvas class="ev-canvas" id="evFrontier" style="height:300px"></canvas>
          </section>
          <section class="ev-sec"><h3>What these numbers do and don’t say</h3>
            <ul class="note">
              <li>All results come from the synthetic six-tool model with documented parameters. They show the mechanism works under these assumptions; they are not real-fab water savings.</li>
              <li>Identification requires posterior probability ≥ 0.95 plus an absolute fit check. Among faulty runs where FABTRACE named a source, ${pct(a.precision)} were right (Wilson 95% CI ${pct(a.precisionCI[0])}–${pct(a.precisionCI[1])}). That is the empirical check on the 0.95 threshold — not a guarantee for any single case.</li>
              <li>The plant’s per-tool draws (±2–5%) and leak pressure exponent (1.05–1.35) differ from the controller’s model, so the inference is not handed the true parameters.</li>
              <li>Thresholds and experiment costs were tuned on development seeds 5000–5099 only. Policies differ only in how they experiment; detection, inference and recovery code are shared.</li>
              <li>Schedule shifts and pressure/isolation tests use no extra water; their cost appears as lot delay, which is reported.</li>
              <li>The baseline set excludes FABTRACE’s strongest single tool for leaks (isolation tests) in “schedule-only”, which shows how much of the gain each experiment type brings.</li>
            </ul>
            <p class="note">Generated ${esc(new Date(d.generated).toLocaleString())}, ${d.wallSeconds ? d.wallSeconds.toFixed(0) + ' s' : ''}. Reproduce: <code>node tools/bench.mjs</code>.</p>
          </section>
        </div>
      </div>`;
    this.root.querySelector('#evRun').onclick = () => this.runInBrowser(20);
    requestAnimationFrame(() => { this.paired(S); this.types(B.rows, pol, S); if (d.frontier) this.frontier(d.frontier); });
  }

  canvas(id) {
    const cv = this.root.querySelector(id); const r = cv.getBoundingClientRect(); const dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = r.width * dpr; cv.height = r.height * dpr; const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, W: r.width, H: r.height };
  }

  paired(S) {
    const { ctx, W, H } = this.canvas('#evPaired');
    const keys = ORDER.filter(k => S.paired[k]);
    const all = keys.flatMap(k => [S.paired[k].lossDiffCI[0], S.paired[k].lossDiffCI[1]]);
    const lo = Math.min(-50, ...all) * 1.1, hi = Math.max(50, ...all) * 1.1;
    const gx = 150, x1 = W - 120;
    const X = v => gx + (v - lo) / (hi - lo) * (x1 - gx);
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(X(0), 4); ctx.lineTo(X(0), H - 20); ctx.stroke();
    ctx.fillStyle = C.graphite; ctx.font = `600 11px ${C.text}`; ctx.textAlign = 'center';
    for (let v = Math.ceil(lo / 100) * 100; v <= hi; v += 100) ctx.fillText(`${v}`, X(v), H - 5);
    keys.forEach((k, i) => {
      const d = S.paired[k], y = 22 + i * 34;
      ctx.fillStyle = C.ink; ctx.textAlign = 'left'; ctx.font = `600 13px ${C.text}`; ctx.fillText(`vs ${S.per[k].label}`, 0, y + 4);
      ctx.strokeStyle = C.hypA; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(X(d.lossDiffCI[0]), y); ctx.lineTo(X(d.lossDiffCI[1]), y); ctx.stroke();
      ctx.fillStyle = C.hypA; ctx.beginPath(); ctx.arc(X(d.lossDiffMean), y, 5, 0, 6.3); ctx.fill();
      ctx.fillStyle = C.graphite; ctx.font = `600 12px ${C.text}`; ctx.fillText(`${Math.round(d.lossDiffMean)} L · ${d.activeLower}/${d.activeHigher}/${d.ties}`, x1 + 8, y + 4);
    });
  }

  types(rows, pol, S) {
    const { ctx, W, H } = this.canvas('#evTypes');
    const types = [['tool', 'Tool over-draw'], ['leak', 'Zone leak'], ['bias', 'Meter bias'], ['none', 'Normal']];
    const show = pol.filter(k => k !== 'conventional');
    const colW = (W - 10) / types.length;
    types.forEach(([ty, name], ti) => {
      const x0 = ti * colW;
      ctx.fillStyle = C.ink; ctx.font = `700 12px ${C.text}`; ctx.textAlign = 'left'; ctx.fillText(name, x0, 13);
      show.forEach((k, pi) => {
        const R = rows.filter(r => r.policy === k && r.faultType === ty);
        if (!R.length) return;
        const good = ty === 'none' ? R.filter(r => r.outcome === 'quiet' || r.outcome === 'dismissed').length : R.filter(r => r.outcome === 'correct').length;
        const bad = ty === 'none' ? R.filter(r => r.outcome === 'false-identification').length : R.filter(r => r.outcome === 'incorrect').length;
        const unc = R.length - good - bad;
        const bw = 26, bh = H - 70, bx = x0 + pi * (bw + 8), by = 24;
        const h1 = good / R.length * bh, h2 = bad / R.length * bh, h3 = unc / R.length * bh;
        ctx.fillStyle = k === 'active' ? C.hypA : C.ink; ctx.fillRect(bx, by + bh - h1, bw, h1);
        ctx.fillStyle = C.loss; ctx.fillRect(bx, by + bh - h1 - h2, bw, h2);
        hatch(ctx, bx, by + bh - h1 - h2 - h3, bw, h3, C.graphite);
        ctx.strokeStyle = C.rule; ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
        ctx.save(); ctx.translate(bx + bw / 2 + 4, by + bh + 6); ctx.rotate(Math.PI / 4); ctx.fillStyle = C.graphite; ctx.font = `600 10.5px ${C.text}`; ctx.fillText(S.per[k].label.split(' ')[0], 0, 0); ctx.restore();
        ctx.fillStyle = C.paper; ctx.font = `700 10px ${C.text}`; ctx.textAlign = 'center'; if (h1 > 14) ctx.fillText(good, bx + bw / 2, by + bh - 4); ctx.textAlign = 'left';
      });
    });
    ctx.fillStyle = C.graphite; ctx.font = `italic 13px ${C.hand}`;
    ctx.fillText('solid = right (or quiet when normal) · vermilion = wrong source · hatched = abstained, missed or unresolved', 0, H - 4);
  }

  frontier(F) {
    const { ctx, W, H } = this.canvas('#evFrontier');
    const gx = 70, gy = 24, x1 = W - 8, y1 = H - 40;
    const cw = (x1 - gx) / F.noises.length, ch = (y1 - gy) / F.magnitudes.length;
    ctx.fillStyle = C.graphite; ctx.font = `700 11px ${C.text}`; ctx.textAlign = 'center';
    F.noises.forEach((n, i) => ctx.fillText(`σ ${n} L/min`, gx + (i + 0.5) * cw, y1 + 16));
    ctx.fillText('METER NOISE →', gx + (x1 - gx) / 2, y1 + 34);
    ctx.textAlign = 'right';
    [...F.magnitudes].reverse().forEach((m, j) => ctx.fillText(`${m} L/min`, gx - 8, gy + (j + 0.5) * ch + 4));
    ctx.save(); ctx.translate(12, gy + (y1 - gy) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText('FAULT SIZE →', 0, 0); ctx.restore();
    for (const c of F.cells) {
      const i = F.noises.indexOf(c.noise), j = F.magnitudes.length - 1 - F.magnitudes.indexOf(c.magnitude);
      const x = gx + i * cw + 3, y = gy + j * ch + 3, w = cw - 6, h = ch - 6;
      const fc = c.correct / c.n, fi = c.incorrect / c.n, fu = (c.uncertain + c.missed) / c.n;
      ctx.fillStyle = C.hypA; ctx.fillRect(x, y, w * fc, h);
      ctx.fillStyle = C.loss; ctx.fillRect(x + w * fc, y, w * fi, h);
      hatch(ctx, x + w * (fc + fi), y, w * fu, h, C.graphite);
      ctx.strokeStyle = C.rule; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.fillStyle = fc > 0.5 ? C.paper : C.ink; ctx.font = `700 12px ${C.text}`; ctx.textAlign = 'left';
      ctx.fillText(`${c.correct}/${c.n}`, x + 6, y + 16);
      if (c.incorrect) { ctx.fillStyle = fc > 0.5 ? C.paper : C.loss; ctx.font = `600 10.5px ${C.text}`; ctx.fillText(`${c.incorrect} wrong`, x + 6, y + 30); }
    }
  }
}
