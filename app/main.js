// FABTRACE interface orchestrator. Owns the playback clock and the episodes;
// every number shown comes from the engine.
import { makeScenario, randomScenario, TOOLS, ZONES, HYPOTHESES, UPW, truthHypothesis } from '../engine/plant.js';
import { Episode } from '../engine/episode.js';
import { Score } from './ui/score.js';
import { CaseFile } from './ui/casefile.js';
import { narrative } from './ui/narrative.js';
import { PRESETS } from './ui/presets.js';
import { Compare } from './ui/compare.js';
import { Evidence } from './ui/evidence.js';
import { METHOD_HTML } from './ui/method.js';
import { C } from './ui/theme.js';

const $ = s => document.querySelector(s);
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const DECISION_KINDS = new Set(['detect', 'experiment', 'observe', 'identify', 'recover', 'abstain', 'verify', 'dismiss', 'reopen', 'supply', 'allocation', 'infeasible']);

const state = {
  presetKey: 'twins', opts: PRESETS[0].opts, scn: null, ep: null, name: PRESETS[0].name,
  playing: false, speed: 3, acc: 0, truth: false, view: 'investigate', fork: null, lastExpCount: 0,
  pauseOnDecision: true, lastFrame: 0, dirty: true, lastT: -1,
};

const score = new Score($('#score'));
const casefile = new CaseFile($('.casefile'));
const compare = new Compare({ a: $('#cmpA'), b: $('#cmpB'), loss: $('#cmpLoss'), table: $('#cmpTable'), evA: $('#cmpEvA'), evB: $('#cmpEvB'), name: $('#cmpBName'), select: $('#cmpPolicy') });
const evidence = new Evidence($('#evidence'));
$('#view-method').innerHTML = METHOD_HTML;

function status(msg) { $('#status').textContent = msg || ''; }

// ---------- scenario lifecycle ----------
function start(opts, name, presetKey) {
  try {
    const scn = opts.random ? randomScenario(opts.seed) : makeScenario(opts);
    state.opts = opts; state.scn = scn; state.name = name; state.presetKey = presetKey;
    state.ep = new Episode(scn, 'active');
    state.playing = false; state.acc = 0; state.fork = null; state.lastExpCount = 0; state.lastT = -1;
    casefile.reset();
    compare.reset(scn);
    $('#scnName').textContent = `${name} · seed ${scn.seed}`;
    $('#horizonLbl').textContent = `/ ${scn.horizon}`;
    setPlay(false);
    status('ready — the fault is sealed');
    state.dirty = true;
    return true;
  } catch (e) {
    status(`could not start: ${e.message}`);
    return false;
  }
}

function setPlay(on) {
  state.playing = on && !state.ep.done;
  $('#playBtn').textContent = state.playing ? 'Pause' : state.ep.done ? 'Finished' : 'Play';
  $('#playBtn').disabled = state.ep.done;
  $('#stepBtn').disabled = $('#nextBtn').disabled = state.ep.done;
  if (state.playing) status('');
}

/** Advance one simulated minute (main run, plus the comparison run if open). */
function stepOnce() {
  const ep = state.ep;
  if (ep.done) return false;
  const before = ep.ctrl.log.length;
  try {
    ep.step();
    if (compare.active) compare.step(ep.t);
  } catch (e) {
    console.error(e); setPlay(false); status(`simulation error at t=${ep.t}: ${e.message}`); return false;
  }
  if (ep.ctrl.experiments.length > state.lastExpCount) {
    state.lastExpCount = ep.ctrl.experiments.length;
    state.fork = { exp: ep.ctrl.experiments[state.lastExpCount - 1], start: performance.now() };
  }
  state.dirty = true;
  const fresh = ep.ctrl.log.slice(before).filter(l => DECISION_KINDS.has(l.kind));
  return fresh.length > 0;
}

function nextDecision() {
  setPlay(false);
  for (let k = 0; k < 400 && !state.ep.done; k++) if (stepOnce()) break;
  state.acc = 0; setPlay(false);
  if (state.ep.done) status('end of shift');
}

// ---------- rendering ----------
function ledger() {
  const ep = state.ep, L = ep.plant.ledger, c = ep.ctrl;
  const b = ep.plant.batches;
  const done = b.filter(x => x.status === 'done').length, held = b.filter(x => x.hold && x.status === 'pending').length;
  const late = b.filter(x => x.status === 'done' && x.finish > x.deadline).length;
  const lv = c.levels.get(ep.t - 1);
  const d = c.diagnosis;
  const est = c.post && c.post.best ? c.post : null;
  const estTxt = d ? `${HYPOTHESES[d.h].kind === 'bias' ? (d.theta * 100).toFixed(1) + '<small>%</small>' : d.theta.toFixed(1) + '<small>L/min</small>'}` : est ? `${HYPOTHESES[est.best].kind === 'bias' ? (est.mean[est.best] * 100).toFixed(1) + '<small>%?</small>' : (est.mean[est.best] || 0).toFixed(1) + '<small>L/min?</small>'}` : '—';
  const estN = d ? HYPOTHESES[d.h].label : est ? `if ${HYPOTHESES[est.best].label.toLowerCase()}` : 'nothing unexplained';
  const cells = [
    ['Fresh water in', `${fmt(L.freshIn)}<small>L</small>`, `${fmt(L.freshUtil)} L of it for utilities`],
    ['UPW stock', lv != null ? `${fmt(lv)}<small>L</small>` : '—', `reserve ${UPW.reserve} L · measured`],
    ['Reclaim reused', `${fmt(L.reclaimUsed)}<small>L</small>`, `utility only · short ${fmt(L.utilityShort)} L`],
    ['Lots complete', `${done}<small>/ ${b.length}</small>`, `${held ? held + ' held for supply · ' : ''}${late} late · 0 run short`],
    d ? ['FABTRACE finding', estTxt, estN] : ['FABTRACE finding', '—', est ? `leading: ${HYPOTHESES[est.best].label} (${(est.prob[est.best] * 100).toFixed(0)}%)` : 'nothing unexplained'],
    state.truth ? ['True avoidable loss', `${fmt(L.leak + L.toolExcess)}<small>L</small>`, 'judge view · simulator truth'] : ['True loss', 'sealed', 'reveal with Truth'],
  ];
  $('#ledger').innerHTML = cells.map(([k, v, n], i) => `<div class="${i === 5 && state.truth ? 'truth' : ''}"><span class="k">${k}</span><span class="v">${v}</span><span class="n">${n}</span></div>`).join('');
}
const fmt = v => Math.round(v).toLocaleString('en-US');

function legend() {
  $('#legend').innerHTML = [
    `<span><i style="border-top:0;width:8px;height:8px;border-radius:50%;background:${C.ink}"></i>observed</span>`,
    `<span><i style="border-color:${C.hypA}"></i>leading explanation</span>`,
    `<span><i style="border-color:${C.hypB};border-top-style:dashed"></i>runner-up</span>`,
    `<span><i style="border-color:${C.hypC};border-top-style:dotted"></i>third</span>`,
    `<span><i style="border-top:9px solid ${C.sodiumWash};"></i>experiment</span>`,
    `<span><i style="border-top:9px solid ${C.ink};width:16px"></i>lot running</span>`,
    `<span><i style="border:1.3px solid ${C.ink};height:9px;width:16px"></i>lot planned</span>`,
    `<span><i style="border-top:1.5px dashed ${C.graphite};"></i>original slot</span>`,
    `<span><i style="border-top:2px solid ${C.ok};"></i>reclaim stock</span>`,
  ].join('');
}

function render(now) {
  const ep = state.ep;
  const tNow = Math.min(ep.scn.horizon, ep.t + (state.playing ? state.acc : 0));
  let fork = null;
  if (state.fork) {
    const e = state.fork.exp;
    const progress = reduceMotion ? 1 : (now - state.fork.start) / 1600;
    const closed = e.closedAt != null ? e.closedAt : null;
    const alpha = closed != null ? Math.max(0, 1 - (ep.t - closed) / 12) : 1;
    if (alpha <= 0) state.fork = null; else fork = { exp: e, progress, alpha };
    state.dirty = true; // keep animating while a fork is visible
  }
  if (state.view === 'investigate') {
    const traces = ep.ctrl.traces(ep.t - 1);
    if (traces && fork) traces.future = [];
    score.draw(ep, { tNow, truth: state.truth, traces, fork });
    if (ep.t !== state.lastT || state.forceDom) {
      const n = narrative(ep);
      $('#headline').innerHTML = `<span>${n.h}</span>`; $('#dek').innerHTML = n.d;
      casefile.update(ep, { truth: state.truth, traces, highlight: fork ? [fork.exp.h1, fork.exp.h2] : null });
      ledger();
      $('#clock').textContent = String(ep.t).padStart(3, '0');
      state.lastT = ep.t; state.forceDom = false;
    }
  } else if (state.view === 'compare') {
    compare.draw(ep, { tNow, truth: state.truth });
    $('#clock').textContent = String(ep.t).padStart(3, '0');
  }
}

function frame(now) {
  const dt = state.lastFrame ? Math.min(0.25, (now - state.lastFrame) / 1000) : 0;
  state.lastFrame = now;
  if (state.playing) {
    state.acc += dt * state.speed;
    let guard = 0;
    while (state.acc >= 1 && !state.ep.done && guard++ < 50) {
      state.acc -= 1;
      const decided = stepOnce();
      if (decided && state.pauseOnDecision) { state.acc = 0; setPlay(false); status('paused on a decision — read the log, then Play'); break; }
    }
    if (state.ep.done) { setPlay(false); status('end of shift'); }
    state.dirty = true;
  }
  if (state.dirty) { render(now); state.dirty = !!state.fork; }
  requestAnimationFrame(frame);
}

// ---------- controls ----------
$('#playBtn').onclick = () => setPlay(!state.playing);
$('#stepBtn').onclick = () => { setPlay(false); stepOnce(); };
$('#nextBtn').onclick = nextDecision;
$('#resetBtn').onclick = () => start(state.opts, state.name, state.presetKey);
$('#speed').onchange = e => { state.speed = +e.target.value; };
$('#pauseOnDecision').onchange = e => { state.pauseOnDecision = e.target.checked; };
$('#truthBtn').onclick = () => {
  state.truth = !state.truth;
  $('#truthBtn').setAttribute('aria-pressed', state.truth);
  $('#truthLabel').textContent = state.truth ? 'Truth revealed — controller still blind' : 'Truth sealed';
  state.dirty = true; state.forceDom = true;
};
document.querySelectorAll('.views button').forEach(b => b.onclick = () => setView(b.dataset.view));
function setView(v) {
  state.view = v;
  document.querySelectorAll('.views button').forEach(b => b.setAttribute('aria-selected', b.dataset.view === v));
  for (const id of ['investigate', 'compare', 'evidence', 'method']) $(`#view-${id}`).hidden = id !== v;
  document.querySelector('.transport').hidden = v === 'evidence' || v === 'method';
  if (v === 'compare') compare.open(state.scn, state.ep.t);
  if (v === 'evidence') evidence.show();
  state.dirty = true; state.forceDom = true;
}
window.addEventListener('resize', () => { state.dirty = true; });
window.addEventListener('keydown', e => {
  if (e.target.closest('input, select, textarea, dialog')) return;
  if (e.key === ' ') { e.preventDefault(); setPlay(!state.playing); }
  else if (e.key === 'ArrowRight') { setPlay(false); stepOnce(); }
  else if (e.key.toLowerCase() === 'n') nextDecision();
  else if (e.key.toLowerCase() === 'r') start(state.opts, state.name, state.presetKey);
  else if (e.key.toLowerCase() === 't') $('#truthBtn').click();
});
$('#cmpPolicy').onchange = () => { compare.setPolicy($('#cmpPolicy').value, state.scn, state.ep.t); state.dirty = true; };

// tooltip on the score
const tip = $('#scoreTip');
$('#score').addEventListener('mousemove', e => {
  const r = e.target.getBoundingClientRect();
  const html = score.probe(state.ep, e.clientX - r.left, e.clientY - r.top);
  if (!html) { tip.hidden = true; return; }
  tip.innerHTML = html; tip.hidden = false;
  const x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
  tip.style.left = `${Math.min(x, r.width - 290)}px`; tip.style.top = `${Math.min(y, r.height - 90)}px`;
});
$('#score').addEventListener('mouseleave', () => { tip.hidden = true; });

// ---------- setup dialog ----------
const dlg = $('#setup'), form = $('#setupForm');
function fillTargets(type, value) {
  const sel = form.target;
  const opts = type === 'tool' ? TOOLS.map((t, i) => [i, t.name]) : type === 'leak' ? ZONES.map((z, i) => [i, `${z.name}${z.isolatable ? '' : ' (not isolatable)'}`]) : type === 'double' ? [['0,4', 'T1 + T5'], ['1,2', 'T2 + T3'], ['3,5', 'T4 + T6']] : [['', '—']];
  sel.innerHTML = opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  if (value != null) sel.value = String(value);
  sel.disabled = !['tool', 'leak', 'double'].includes(type);
  form.magnitude.disabled = form.onset.disabled = ['none', 'random'].includes(type);
  $('#magUnit').textContent = type === 'bias' ? 'fraction (0.06 = 6% high)' : 'L/min';
}
function fillForm(opts, random) {
  const f = opts.fault || { type: 'none' };
  form.ftype.value = random ? 'random' : f.type;
  fillTargets(form.ftype.value, f.type === 'double' ? (f.targets || [0, 4]).join(',') : f.target);
  form.magnitude.value = f.magnitude ?? 4; form.onset.value = f.onset ?? 40;
  form.noise.value = opts.noise?.meter ?? 0.35; form.slack.value = opts.slack ?? 12; form.locked.value = opts.lockedFrac ?? 0.15;
  form.seed.value = opts.seed ?? 7;
  form.shortage.checked = !!opts.supply;
  form.shStart.value = opts.supply?.start ?? 20; form.shEnd.value = opts.supply?.end ?? 300; form.shCap.value = opts.supply?.cap ?? 18;
}
$('#presets').innerHTML = PRESETS.map(p => `<button type="button" data-k="${p.key}"><b>${p.name}</b><span>${p.blurb}</span></button>`).join('');
$('#presets').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const p = PRESETS.find(x => x.key === b.dataset.k);
  document.querySelectorAll('#presets button').forEach(x => x.classList.toggle('on', x === b));
  fillForm(p.opts, false); form.dataset.preset = p.key;
});
form.ftype.onchange = () => { fillTargets(form.ftype.value); form.dataset.preset = ''; document.querySelectorAll('#presets button').forEach(x => x.classList.remove('on')); };
form.addEventListener('input', e => { if (e.target.name !== 'ftype' && !e.target.closest('#presets')) { form.dataset.preset = ''; document.querySelectorAll('#presets button').forEach(x => x.classList.remove('on')); } });
$('#setupBtn').onclick = () => {
  setPlay(false);
  fillForm(state.opts, !!state.opts.random);
  form.dataset.preset = state.presetKey || '';
  document.querySelectorAll('#presets button').forEach(x => x.classList.toggle('on', x.dataset.k === state.presetKey));
  $('#setupErr').textContent = '';
  dlg.showModal();
};
$('#setupGo').onclick = e => {
  e.preventDefault();
  const pk = form.dataset.preset;
  if (pk) { const p = PRESETS.find(x => x.key === pk); if (start(p.opts, p.name, p.key)) dlg.close(); return; }
  const type = form.ftype.value, seed = Math.round(+form.seed.value);
  let opts;
  if (type === 'random') opts = { random: true, seed };
  else {
    const fault = { type };
    if (type !== 'none') { fault.magnitude = +form.magnitude.value; fault.onset = Math.round(+form.onset.value); }
    if (type === 'tool' || type === 'leak') fault.target = +form.target.value;
    if (type === 'double') fault.targets = form.target.value.split(',').map(Number);
    opts = { seed, fault, noise: { meter: +form.noise.value }, slack: Math.round(+form.slack.value), lockedFrac: +form.locked.value };
    if (form.shortage.checked) { opts.supply = { start: Math.round(+form.shStart.value), end: Math.round(+form.shEnd.value), cap: +form.shCap.value }; opts.upwInitial = 2600; }
  }
  try {
    if (!opts.random) makeScenario(opts); // validate
    if (start(opts, type === 'random' ? 'Random sealed scenario' : 'Custom scenario', '')) dlg.close();
  } catch (err) { $('#setupErr').textContent = err.message; }
};

// ---------- boot ----------
legend();
document.fonts.ready.then(() => { state.dirty = true; });
start(PRESETS[0].opts, PRESETS[0].name, 'twins');
requestAnimationFrame(frame);
window.FABTRACE = { state }; // for debugging from the console
