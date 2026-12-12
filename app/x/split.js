// With vs Without FABTRACE: two real engine sessions on the same preset, run in
// lockstep and shown side by side, plus a "Play the story" presenter mode.
// The split view owns its own two sessions, so the main Operate case is untouched.
// It never asks the engine for the hidden truth: the fault stays sealed on both sides.

import { BEATS, COUNTER_BASIS, SIDES, SPLIT_CASES, litresLost, nextBeat, recentRate, sideMarks, sideStatus } from './split-model.js';
import { causeShort, esc, finite, num, whole } from './plain.js';

const STORY_SPEED = 6; // simulated minutes per second between story captions
const BAYS = [{ id: 'Z1', name: 'Bay A', tools: ['T1', 'T2'] }, { id: 'Z2', name: 'Bay B', tools: ['T3', 'T4'] }, { id: 'Z3', name: 'Bay C', tools: ['T5', 'T6'] }];

export function createSplit(root, api) {
  // ONE source of truth for playback: st.playing. Every engine call (start, step, approve) goes
  // through one serialized queue (st.chain), so repeated clicks can never start competing loops or
  // step the two sessions out of lockstep. st.loop identifies the current play run; a pause or
  // restart bumps it and any older tick stops at its next check.
  const st = {
    caseId: 'twins', sessions: {}, snaps: {}, events: { with: [], without: [] }, seq: { with: 0, without: 0 }, series: { with: [], without: [] },
    epoch: 0, loop: 0, playing: false, busy: false, speed: STORY_SPEED, timer: null, chain: Promise.resolve(), shown: new Set(), caption: '', lastAction: '', ready: false, error: '',
  };
  const cache = { plant: {}, chart: '', cap: null, box: null };

  root.innerHTML = `
  <div class="sp">
    <header class="sp-bar">
      <div class="sp-heading"><span class="sp-kicker">With vs Without FABTRACE</span><strong>Same fault. Same meter. Two outcomes.</strong></div>
      <label class="sp-case"><span>Case</span><select data-sp="case">${SPLIT_CASES.map(id => `<option value="${id}">${esc(id)}</option>`).join('')}</select></label>
      <div class="sp-clock"><span>Shift minute</span><strong data-sp-text="clock">0</strong><small data-sp-text="horizon"></small></div>
      <div class="sp-transport">
        <button type="button" class="sp-story" data-sp="story" title="Runs both sides in lockstep with captions. FABTRACE’s proposals are approved by the presenter."><span class="sp-story-icon" aria-hidden="true"></span><span data-sp-text="story">Play the story</span></button>
        <label class="sp-speed"><span class="sr-only">Speed</span><select data-sp="speed" title="Simulated minutes per second"><option value="3">3 min/s</option><option value="6" selected>6 min/s</option><option value="12">12 min/s</option><option value="20">20 min/s</option></select></label>
        <button type="button" class="sp-btn sp-quiet" data-sp="restart">Restart</button>
      </div>
    </header>
    <div class="sp-cols">
      ${['without', 'with'].map(side => `
      <section class="sp-side" data-side="${side}" aria-label="${esc(SIDES[side].title)}">
        <div class="sp-side-head"><h2>${esc(SIDES[side].title)}</h2><p>${esc(SIDES[side].sub)}</p></div>
        <div class="sp-status" data-sp-status="${side}"><b></b><span></span></div>
        <div class="sp-plant" data-sp-plant="${side}"></div>
        <div class="sp-bottomline">
          <div class="sp-counter" data-sp-counter="${side}"><strong>0 L</strong><span>water lost so far</span><small></small></div>
          ${side === 'with' ? '<div class="sp-approval" data-sp-approval hidden></div>' : '<p class="sp-policy">Engine policy “Passive diagnosis”: the same meter, alarm and statistics as FABTRACE, but it never moves a batch or runs a test.</p>'}
        </div>
      </section>`).join('')}
    </div>
    <section class="sp-foot">
      <figure class="sp-chart"><figcaption><b>Water lost over the shift <small data-sp-axis></small></b><span><i class="k-without"></i>without</span><span><i class="k-with"></i>with FABTRACE</span></figcaption><svg data-sp-chart viewBox="0 0 600 120" preserveAspectRatio="none" role="img" aria-label="Cumulative water lost on both sides"></svg></figure>
      <div class="sp-caption" aria-live="polite" data-sp-caption></div>
    </section>
    <p class="sp-basis">${esc(COUNTER_BASIS)} Both sides run the engine on the same scenario and seed; the hidden fault is never read.</p>
  </div>`;

  const $ = sel => root.querySelector(sel);

  root.addEventListener('click', event => {
    const act = event.target.closest('[data-sp]')?.dataset.sp;
    if (act === 'story') toggle();
    else if (act === 'restart') restart();
  });
  $('[data-sp="case"]').addEventListener('change', event => { st.caseId = event.target.value; restart(); });
  // Speed takes effect at once: the pending tick is rescheduled with the new interval.
  $('[data-sp="speed"]').addEventListener('change', event => { st.speed = Number(event.target.value) || STORY_SPEED; if (st.playing) schedule(0); });

  const enqueue = job => (st.chain = st.chain.then(job, job).catch(error => { console.error(error); }));

  async function closeAll() {
    const old = Object.values(st.sessions);
    st.sessions = {};
    await Promise.all(old.map(session => session.close().catch(() => {})));
  }

  function pause() {
    st.playing = false; st.loop += 1;
    window.clearTimeout(st.timer); st.timer = null;
    render();
  }

  // Fresh pair of sessions for the case: clears every per-run value, including old captions and series.
  function start(caseId = st.caseId) {
    pause();
    const token = ++st.epoch;
    st.caseId = SPLIT_CASES.includes(caseId) ? caseId : 'twins';
    st.busy = true; st.ready = false; st.error = ''; st.snaps = {}; st.events = { with: [], without: [] }; st.seq = { with: 0, without: 0 }; st.series = { with: [], without: [] };
    st.shown = new Set(); st.caption = ''; st.lastAction = ''; cache.plant = {}; cache.chart = ''; cache.cap = null; cache.box = null;
    render();
    return enqueue(async () => {
      if (token !== st.epoch) return false;
      const engine = api.engine();
      if (!engine) { st.error = 'The simulation is still starting.'; st.busy = false; render(); return false; }
      await closeAll();
      try {
        const config = side => ({ scenario: { preset: st.caseId }, policy: SIDES[side].policy, approval: SIDES[side].approval, ...(api.allocation() ? { allocation: api.allocation() } : {}) });
        const [w, wo] = await Promise.all([engine.createSession(config('with')), engine.createSession(config('without'))]);
        if (token !== st.epoch) { w.close().catch(() => {}); wo.close().catch(() => {}); return false; }
        st.sessions = { with: w, without: wo };
        await refresh(token);
        st.ready = true;
        return true;
      } catch (error) {
        if (token === st.epoch) st.error = `Could not start the comparison: ${error.message}`;
        console.error(error);
        return false;
      } finally {
        if (token === st.epoch) { st.busy = false; render(); }
      }
    });
  }

  async function restart({ play = false } = {}) {
    const ok = await start(st.caseId);
    if (ok && play) play_();
  }

  async function refresh(token) {
    const sides = ['with', 'without'];
    const snaps = await Promise.all(sides.map(side => st.sessions[side].snapshot({ include: ['events'], eventsSince: st.seq[side] })));
    if (token !== st.epoch) return;
    sides.forEach((side, i) => {
      const snap = snaps[i];
      st.snaps[side] = snap;
      st.events[side].push(...(snap.events || []));
      st.seq[side] = snap.lastEventSeq ?? st.seq[side];
      const series = st.series[side];
      const point = { t: snap.clock.t, litres: litresLost(snap) };
      if (series.at(-1)?.t === point.t) series[series.length - 1] = point; else series.push(point);
    });
  }

  function ctx() {
    return { caseName: caseName(st.caseId), withSnap: st.snaps.with, withoutSnap: st.snaps.without, withEvents: st.events.with, withoutEvents: st.events.without };
  }

  // Captions follow the engine: every beat that has become true is recorded and the latest is shown.
  // The simulation never stops for a caption.
  function updateCaption() {
    let beat;
    while ((beat = nextBeat(st.shown, ctx()))) { st.shown.add(beat.id); st.caption = beat.caption(ctx()); }
  }

  // Exact speed with a bounded render rate: k minutes per tick, interval = k / speed seconds.
  function cadence() {
    const k = Math.max(1, Math.ceil(st.speed / 8));
    return { k, ms: (1000 * k) / st.speed };
  }

  function schedule(ms) {
    window.clearTimeout(st.timer);
    const loop = st.loop, token = st.epoch;
    st.timer = window.setTimeout(() => enqueue(() => tick(loop, token)), Math.max(0, ms));
  }

  async function tick(loop, token) {
    if (!st.playing || loop !== st.loop || token !== st.epoch || !st.ready) return;
    const began = performance.now();
    try {
      // Story mode: FABTRACE's proposals are approved by the presenter (shown under the right side).
      if (st.snaps.with?.pendingApproval) await approvePending(token, 'Presenter (story mode)');
      if (token !== st.epoch) return;
      const { k, ms } = cadence();
      const w = st.snaps.with;
      if (!w.clock.done) await st.sessions.with.step(k, { stopOnDecision: false });
      if (token !== st.epoch) return;
      const target = (await st.sessions.with.snapshot({ include: [] })).clock.t;
      const lag = target - st.snaps.without.clock.t;
      if (lag > 0) await st.sessions.without.step(lag, { stopOnDecision: false, stopOnApproval: false });
      else if (w.clock.done && !st.snaps.without.clock.done) await st.sessions.without.step(k, { stopOnDecision: false, stopOnApproval: false });
      if (token !== st.epoch) return;
      await refresh(token);
      if (token !== st.epoch) return;
      updateCaption();
      if (st.snaps.with.clock.done && st.snaps.without.clock.done) { st.playing = false; st.loop += 1; render(); return; }
      render();
      if (st.playing && loop === st.loop) schedule(ms - (performance.now() - began));
    } catch (error) {
      if (token === st.epoch) { st.error = error.message; pause(); }
      console.error(error);
    }
  }

  async function approvePending(token, operator) {
    const p = st.snaps.with?.pendingApproval;
    if (!p) return;
    const res = await st.sessions.with.approve(p.id, { operator, note: p.category === 'experiment' ? 'Approved for evidence gathering.' : 'Approved for corrective action and verification.' });
    if (token !== st.epoch) return;
    st.lastAction = res?.ok ? `Approved by the presenter: ${p.category === 'experiment' ? 'the safe test' : 'the repair'}` : (res?.reasons || []).join(' ');
    await refresh(token);
  }

  function play_() {
    if (!st.ready || st.playing) return;
    const w = st.snaps.with, wo = st.snaps.without;
    if (w?.clock?.done && wo?.clock?.done) { restart({ play: true }); return; }
    st.playing = true; st.loop += 1;
    if (!st.shown.size) updateCaption();
    render(); schedule(0);
  }

  function toggle() {
    if (st.playing) { pause(); return; }
    if (!st.ready) { if (!st.busy) restart({ play: true }); return; }
    play_();
  }

  // ------------------------------------------------------------------ rendering
  function caseName(id) { return api.scenarios().find(item => item.id === id)?.name || id; }

  function render() {
    const caseSelect = $('[data-sp="case"]');
    for (const option of caseSelect.options) option.textContent = caseName(option.value);
    caseSelect.value = st.caseId;
    caseSelect.disabled = st.busy;
    const w = st.snaps.with, wo = st.snaps.without;
    $('[data-sp-text="clock"]').textContent = w ? String(w.clock.t) : '…';
    $('[data-sp-text="horizon"]').textContent = w ? `of ${w.clock.horizon}` : '';
    const bothDone = w?.clock?.done && wo?.clock?.done;
    $('[data-sp-text="story"]').textContent = st.playing ? 'Pause' : bothDone ? 'Replay the story' : w?.clock?.t ? 'Resume the story' : 'Play the story';
    const storyBtn = $('[data-sp="story"]');
    storyBtn.classList.toggle('is-playing', st.playing);
    storyBtn.disabled = st.busy || (!st.ready && !st.error);
    $('[data-sp="restart"]').disabled = st.busy;
    $('[data-sp="speed"]').value = String(st.speed);
    root.querySelector('.sp').dataset.story = st.playing || st.shown.size ? 'on' : 'off';
    for (const side of ['without', 'with']) renderSide(side, st.snaps[side]);
    renderApproval();
    renderChart();
    const cap = $('[data-sp-caption]');
    const fallback = st.error ? `<span class="sp-error">${esc(st.error)}</span>`
      : !st.ready ? 'Starting both simulations…'
      : bothDone ? endSummary()
      : 'Press <b>Play the story</b>: both sides run the same case in lockstep, with captions as things happen.';
    const capHtml = `<p>${bothDone ? (st.caption && st.shown.has('end') ? st.caption : endSummary()) : st.caption || fallback}</p>`;
    if (cache.cap !== capHtml) { cache.cap = capHtml; cap.innerHTML = capHtml; }
    cap.classList.toggle('is-story', Boolean(st.caption));
  }

  function endSummary() { return BEATS.find(beat => beat.id === 'end').caption(ctx()); }

  function renderSide(side, snap) {
    const statusEl = root.querySelector(`[data-sp-status="${side}"]`);
    const plantEl = root.querySelector(`[data-sp-plant="${side}"]`);
    const counterEl = root.querySelector(`[data-sp-counter="${side}"]`);
    if (!snap) { statusEl.dataset.tone = 'calm'; statusEl.querySelector('b').textContent = '…'; statusEl.querySelector('span').textContent = 'Connecting…'; if (cache.plant[side] !== 'empty') { cache.plant[side] = 'empty'; plantEl.innerHTML = miniPlant(null, {}); } return; }
    const s = sideStatus(snap);
    statusEl.dataset.tone = s.tone;
    statusEl.querySelector('b').textContent = s.label;
    statusEl.querySelector('span').textContent = s.text;
    const plant = miniPlant(snap, sideMarks(snap));
    if (cache.plant[side] !== plant) { cache.plant[side] = plant; plantEl.innerHTML = plant; }
    const litres = litresLost(snap);
    const rate = recentRate(st.series[side]);
    counterEl.querySelector('strong').textContent = `${whole(litres)} L`;
    counterEl.dataset.trend = rate == null ? 'none' : rate > 0.4 ? 'rising' : 'flat';
    counterEl.querySelector('small').textContent = rate == null ? 'simulated, measured at the meter' : rate > 0.4 ? `rising ≈ ${num(rate, 1)} L/min (last 30 min)` : 'no longer rising';
  }

  // The story approves FABTRACE's proposals on the presenter's behalf; this box says what was approved.
  function renderApproval() {
    const box = $('[data-sp-approval]');
    box.hidden = !st.lastAction;
    const html = st.lastAction ? `<p class="sp-last">${esc(st.lastAction)}</p>` : '';
    if (cache.box !== html) { cache.box = html; box.innerHTML = html; }
  }

  function renderChart() {
    const svg = $('[data-sp-chart]');
    const horizon = st.snaps.with?.clock?.horizon || 360;
    const all = [...st.series.with, ...st.series.without].map(point => point.litres);
    const max = Math.max(100, ...all) * 1.1;
    const W = 600, H = 120;
    const path = series => series.map((point, i) => `${i ? 'L' : 'M'}${(point.t / horizon * W).toFixed(1)} ${(H - point.litres / max * (H - 6) - 2).toFixed(1)}`).join(' ');
    const grid = [0.25, 0.5, 0.75].map(f => `<line x1="0" x2="${W}" y1="${(H - f * (H - 6) - 2).toFixed(1)}" y2="${(H - f * (H - 6) - 2).toFixed(1)}" class="sp-grid"/>`).join('');
    const chart = `${grid}<path class="sp-line-without" d="${path(st.series.without)}"/><path class="sp-line-with" d="${path(st.series.with)}"/>`;
    if (cache.chart !== chart) { cache.chart = chart; svg.innerHTML = chart; }
    root.querySelector('[data-sp-axis]').textContent = `(0 to ${whole(max)} L · minute 0 to ${horizon})`;
  }

  return {
    async enter({ story = false } = {}) {
      if (story) { await restart({ play: true }); return; }
      if (!st.ready && !st.busy) await start(st.caseId);
      render();
    },
    leave() { if (st.playing) pause(); },
    render,
    state: () => st,
  };
}

/** Compact factory: shared meter, three bays, six rinse stations, live marks. */
function miniPlant(snap, marks) {
  const tools = Object.fromEntries((snap?.plant?.tools || []).map(tool => [tool.id, tool]));
  const header = (snap?.network?.pipes || []).find(pipe => pipe.id === 'P_HEADER') || {};
  const x0 = 40, bayW = 176, gap = 14;
  const bay = (b, k) => {
    const x = x0 + k * (bayW + gap);
    const zoneMark = marks[b.id];
    const station = (id, j) => {
      const sx = x + 22 + j * 76, mark = marks[id], running = tools[id]?.state === 'run';
      return `<g class="sp-st ${running ? 'is-run' : ''} ${mark ? `is-${mark}` : ''}">
        <line x1="${sx + 26}" x2="${sx + 26}" y1="58" y2="96" class="sp-pipe"/>
        <rect x="${sx}" y="96" width="52" height="56" rx="4"/>
        <rect class="sp-st-win" x="${sx + 9}" y="104" width="34" height="18" rx="2"/>
        <text x="${sx + 26}" y="142" text-anchor="middle">S${id.slice(1)}</text>
        ${mark ? `<g class="sp-badge sp-badge-${mark}"><circle cx="${sx + 46}" cy="94" r="12"/><text x="${sx + 46}" y="99" text-anchor="middle">${mark === 'fixed' ? '✓' : mark === 'identified' ? '!' : '?'}</text></g>` : ''}
      </g>`;
    };
    return `<g class="sp-bay ${zoneMark ? `is-${zoneMark}` : ''}"><rect class="sp-bay-box" x="${x}" y="82" width="${bayW}" height="84" rx="6"/><text class="sp-bay-name" x="${x + bayW / 2}" y="182" text-anchor="middle">${b.name}${zoneMark ? (zoneMark === 'fixed' ? ' · pipe repaired' : zoneMark === 'identified' ? ' · leak found' : ' · leak?') : ''}</text>${b.tools.map(station).join('')}</g>`;
  };
  const meterText = finite(header.measuredLpm) ? `${num(header.measuredLpm, 1)} L/min` : '—';
  const planText = finite(header.expectedLpm) ? `plan ${num(header.expectedLpm, 1)}` : 'no reading yet';
  const anyMark = Object.keys(marks).length > 0;
  return `<svg viewBox="0 0 640 192" class="sp-mini" role="img" aria-label="Shared meter and six rinse stations${anyMark ? `; marked: ${Object.entries(marks).map(([id, m]) => `${causeShort(id)} ${m}`).join(', ')}` : ''}">
    <path class="sp-pipe sp-header" d="M${x0 + 22 + 26} 58 H${x0 + 2 * (bayW + gap) + 22 + 76 + 26}"/>
    <g class="sp-meter ${anyMark || snap?.investigation?.alarm ? 'is-alert' : ''}"><rect x="232" y="6" width="176" height="40" rx="20"/><text x="320" y="23" text-anchor="middle" class="sp-meter-k">SHARED METER</text><text x="320" y="39" text-anchor="middle" class="sp-meter-v">${meterText} · ${planText}</text></g>
    <line x1="320" x2="320" y1="46" y2="58" class="sp-pipe"/>
    ${BAYS.map(bay).join('')}
  </svg>`;
}
