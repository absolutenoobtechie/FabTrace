// With vs Without FABTRACE: two real engine sessions on the same preset, run in
// lockstep and shown side by side, plus a "Play the story" presenter mode.
// The split view owns its own two sessions, so the main Operate case is untouched.
// It never asks the engine for the hidden truth: the fault stays sealed on both sides.

import { BEATS, COUNTER_BASIS, SIDES, SPLIT_CASES, litresLost, nextBeat, plainProposal, recentRate, sideMarks, sideStatus } from './split-model.js';
import { causeShort, esc, finite, num, plainText, whole, zoneName } from './plain.js';

const STORY_SPEED = 6; // simulated minutes per second between story captions
const BAYS = [{ id: 'Z1', name: 'Bay A', tools: ['T1', 'T2'] }, { id: 'Z2', name: 'Bay B', tools: ['T3', 'T4'] }, { id: 'Z3', name: 'Bay C', tools: ['T5', 'T6'] }];

export function createSplit(root, api) {
  const st = {
    caseId: 'twins', sessions: {}, snaps: {}, events: { with: [], without: [] }, seq: { with: 0, without: 0 }, series: { with: [], without: [] },
    epoch: 0, playing: false, story: false, busy: false, speed: 6, timer: null, holding: false, shown: new Set(), caption: '', lastAction: '', ready: false, error: '',
  };

  root.innerHTML = `
  <div class="sp">
    <header class="sp-bar">
      <div class="sp-heading"><span class="sp-kicker">With vs Without FABTRACE</span><strong>Same fault. Same meter. Two outcomes.</strong></div>
      <label class="sp-case"><span>Case</span><select data-sp="case">${SPLIT_CASES.map(id => `<option value="${id}">${esc(id)}</option>`).join('')}</select></label>
      <div class="sp-clock"><span>Shift minute</span><strong data-sp-text="clock">0</strong><small data-sp-text="horizon"></small></div>
      <div class="sp-transport">
        <button type="button" class="sp-story" data-sp="story"><span class="sp-story-icon" aria-hidden="true"></span><span data-sp-text="story">Play the story</span></button>
        <button type="button" class="sp-btn" data-sp="play">Play</button>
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
    const control = event.target.closest('[data-sp]');
    const act = control?.dataset.sp;
    if (act === 'story') toggleStory();
    else if (act === 'play') togglePlay();
    else if (act === 'restart') { stop(); start(st.caseId); }
    else if (act === 'approve' || act === 'reject') decide(act);
  });
  $('[data-sp="case"]').addEventListener('change', event => { const id = event.target.value; st.caseId = id; stop(); start(id); });
  $('[data-sp="speed"]').addEventListener('change', event => { st.speed = Number(event.target.value) || 6; });

  async function closeAll() {
    const old = Object.values(st.sessions);
    st.sessions = {};
    await Promise.all(old.map(session => session.close().catch(() => {})));
  }

  async function start(caseId = st.caseId) {
    const engine = api.engine();
    if (!engine) { st.error = 'The simulation is still starting.'; render(); return false; }
    const token = ++st.epoch;
    st.caseId = SPLIT_CASES.includes(caseId) ? caseId : 'twins';
    st.busy = true; st.ready = false; st.error = ''; st.story = false; st.playing = false; window.clearTimeout(st.timer); st.snaps = {}; st.events = { with: [], without: [] }; st.seq = { with: 0, without: 0 }; st.series = { with: [], without: [] };
    st.shown = new Set(); st.caption = ''; st.lastAction = '';
    render();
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
  }

  async function refresh(token) {
    for (const side of ['with', 'without']) {
      const snap = await st.sessions[side].snapshot({ include: ['events'], eventsSince: st.seq[side] });
      if (token !== st.epoch) return;
      st.snaps[side] = snap;
      st.events[side].push(...(snap.events || []));
      st.seq[side] = snap.lastEventSeq ?? st.seq[side];
      const series = st.series[side];
      const point = { t: snap.clock.t, litres: litresLost(snap) };
      if (series.at(-1)?.t === point.t) series[series.length - 1] = point; else series.push(point);
    }
  }

  function ctx() {
    return { caseName: caseName(st.caseId), withSnap: st.snaps.with, withoutSnap: st.snaps.without, withEvents: st.events.with, withoutEvents: st.events.without };
  }

  function stop() {
    st.playing = false; st.holding = false;
    window.clearTimeout(st.timer); st.timer = null;
    render();
  }

  function schedule(ms) {
    window.clearTimeout(st.timer);
    const token = st.epoch;
    st.timer = window.setTimeout(() => tick(token), ms);
  }

  async function tick(token) {
    if (!st.playing || token !== st.epoch || !st.ready || st.busy) return;
    const w = st.snaps.with, wo = st.snaps.without;
    if (st.story) {
      const beat = nextBeat(st.shown, ctx());
      if (beat) {
        st.shown.add(beat.id);
        st.caption = beat.caption(ctx());
        st.holding = beat.hold > 0;
        render();
        if (beat.id === 'end') { st.playing = false; st.story = false; render(); return; }
        window.clearTimeout(st.timer);
        st.timer = window.setTimeout(async () => {
          if (!st.playing || token !== st.epoch) return;
          st.holding = false;
          if (beat.approve && st.snaps.with?.pendingApproval) await approvePending(token, 'Presenter (story mode)');
          schedule(0);
        }, beat.hold);
        return;
      }
      if (w?.pendingApproval) { await approvePending(token, 'Presenter (story mode)'); schedule(0); return; }
    }
    if (w?.clock?.done && wo?.clock?.done) { stop(); return; }
    if (w?.pendingApproval) { st.playing = false; render(); return; }
    st.busy = true;
    try {
      const minutes = 1;
      if (!w.clock.done) await st.sessions.with.step(minutes, { stopOnDecision: false });
      const target = (await st.sessions.with.snapshot({ include: [] })).clock.t;
      if (token !== st.epoch) return;
      const lag = target - wo.clock.t;
      if (lag > 0) await st.sessions.without.step(lag, { stopOnDecision: false, stopOnApproval: false });
      else if (w.clock.done && !wo.clock.done) await st.sessions.without.step(1, { stopOnDecision: false, stopOnApproval: false });
      if (token !== st.epoch) return;
      await refresh(token);
    } catch (error) {
      if (token === st.epoch) { st.error = error.message; st.playing = false; }
      console.error(error);
    } finally {
      if (token === st.epoch) st.busy = false;
    }
    render();
    if (st.playing && token === st.epoch) schedule(Math.max(30, 1000 / (st.story ? (st.shown.has('verified') && st.shown.has('stuck') ? 3 * STORY_SPEED : STORY_SPEED) : st.speed)));
  }

  async function approvePending(token, operator) {
    const p = st.snaps.with?.pendingApproval;
    if (!p) return;
    const res = await st.sessions.with.approve(p.id, { operator, note: p.category === 'experiment' ? 'Approved for evidence gathering.' : 'Approved for corrective action and verification.' });
    if (token !== st.epoch) return;
    st.lastAction = res?.ok ? `Approved: ${p.category === 'experiment' ? 'the test' : 'the repair'}` : (res?.reasons || []).join(' ');
    await refresh(token);
    render();
  }

  async function decide(kind) {
    const p = st.snaps.with?.pendingApproval;
    if (!p || st.busy) return;
    const token = st.epoch;
    st.busy = true; render();
    try {
      if (kind === 'approve') await approvePending(token, 'Shift lead');
      else {
        await st.sessions.with.reject(p.id, { operator: 'Shift lead', reason: 'Operator declined this action for the current shift.' });
        st.lastAction = `Declined: ${p.category === 'experiment' ? 'the test' : 'the repair'}`;
        await refresh(token);
      }
    } finally { if (token === st.epoch) st.busy = false; render(); }
  }

  function togglePlay() {
    if (!st.ready) return;
    if (st.story) { st.story = false; st.caption = ''; }
    if (st.playing) { stop(); return; }
    st.playing = true; render(); schedule(0);
  }

  async function toggleStory() {
    if (st.story && st.playing) { stop(); return; }
    if (st.story && !st.playing) { st.playing = true; render(); schedule(0); return; }
    stop();
    const ok = await start(st.caseId);
    if (!ok) return;
    st.story = true; st.playing = true; render(); schedule(0);
  }

  // ------------------------------------------------------------------ rendering
  function caseName(id) { return api.scenarios().find(item => item.id === id)?.name || id; }

  function render() {
    const caseSelect = $('[data-sp="case"]');
    for (const option of caseSelect.options) option.textContent = caseName(option.value);
    caseSelect.value = st.caseId;
    caseSelect.disabled = st.busy || (st.story && st.playing);
    const w = st.snaps.with, wo = st.snaps.without;
    $('[data-sp-text="clock"]').textContent = w ? String(w.clock.t) : '…';
    $('[data-sp-text="horizon"]').textContent = w ? `of ${w.clock.horizon}` : '';
    const storyBtn = $('[data-sp="story"]');
    $('[data-sp-text="story"]').textContent = st.story && st.playing ? 'Pause the story' : st.story ? 'Resume the story' : 'Play the story';
    storyBtn.classList.toggle('is-playing', st.story && st.playing);
    storyBtn.disabled = st.busy && !st.story;
    const playBtn = $('[data-sp="play"]');
    playBtn.textContent = st.playing && !st.story ? 'Pause' : w?.clock?.t ? 'Play' : 'Start';
    const bothDone = w?.clock?.done && wo?.clock?.done;
    playBtn.disabled = !st.ready || bothDone || Boolean(w?.pendingApproval && !st.story);
    $('[data-sp="restart"]').disabled = st.busy && !st.playing;
    $('[data-sp="speed"]').value = String(st.speed);
    root.querySelector('.sp').dataset.story = st.story ? 'on' : 'off';
    for (const side of ['without', 'with']) renderSide(side, st.snaps[side]);
    renderApproval(w);
    renderChart();
    const cap = $('[data-sp-caption]');
    const fallback = st.error ? `<span class="sp-error">${esc(st.error)}</span>`
      : !st.ready ? 'Starting both simulations…'
      : bothDone ? endSummary()
      : w?.pendingApproval ? 'FABTRACE is waiting for an operator decision on the right. The left side waits at the same minute.'
      : 'Press <b>Play the story</b> for a guided two-minute run, or <b>Start</b> to run both sides yourself.';
    cap.innerHTML = `<p>${st.caption && (st.story || st.holding) ? st.caption : st.caption && bothDone ? st.caption : fallback}</p>`;
    cap.classList.toggle('is-story', Boolean(st.caption && st.story));
  }

  function endSummary() { return BEATS.find(beat => beat.id === 'end').caption(ctx()); }

  function renderSide(side, snap) {
    const statusEl = root.querySelector(`[data-sp-status="${side}"]`);
    const plantEl = root.querySelector(`[data-sp-plant="${side}"]`);
    const counterEl = root.querySelector(`[data-sp-counter="${side}"]`);
    if (!snap) { statusEl.dataset.tone = 'calm'; statusEl.querySelector('b').textContent = '…'; statusEl.querySelector('span').textContent = 'Connecting…'; plantEl.innerHTML = miniPlant(null, {}); return; }
    const s = sideStatus(snap);
    statusEl.dataset.tone = s.tone;
    statusEl.querySelector('b').textContent = s.label;
    statusEl.querySelector('span').textContent = s.text;
    plantEl.innerHTML = miniPlant(snap, sideMarks(snap));
    const litres = litresLost(snap);
    const rate = recentRate(st.series[side]);
    counterEl.querySelector('strong').textContent = `${whole(litres)} L`;
    counterEl.dataset.trend = rate == null ? 'none' : rate > 0.4 ? 'rising' : 'flat';
    counterEl.querySelector('small').textContent = rate == null ? 'simulated, measured at the meter' : rate > 0.4 ? `rising ≈ ${num(rate, 1)} L/min (last 30 min)` : 'no longer rising';
  }

  function renderApproval(w) {
    const box = $('[data-sp-approval]');
    const p = w?.pendingApproval;
    if (!p || st.story) {
      box.hidden = !st.lastAction;
      box.innerHTML = st.lastAction ? `<p class="sp-last">${esc(st.lastAction)}</p>` : '';
      return;
    }
    box.hidden = false;
    const label = p.category === 'experiment' ? 'Approve the test' : 'Approve the repair';
    box.innerHTML = `<p><b>${p.category === 'experiment' ? 'Safe test proposed' : 'Repair proposed'}:</b> ${esc(p.category === 'experiment' ? plainProposal(p) : plainText(p.title).replace(/\bZ[1-3]\b/g, id => `the ${zoneName(id)} pipework`))}. ${esc(plainText(p.consequences?.production || ''))}</p>
      <div><button type="button" class="sp-btn sp-primary" data-sp="approve" ${st.busy ? 'disabled' : ''}>${label}</button><button type="button" class="sp-btn sp-quiet" data-sp="reject" ${st.busy ? 'disabled' : ''}>Decline</button></div>`;
  }

  function renderChart() {
    const svg = $('[data-sp-chart]');
    const horizon = st.snaps.with?.clock?.horizon || 360;
    const all = [...st.series.with, ...st.series.without].map(point => point.litres);
    const max = Math.max(100, ...all) * 1.1;
    const W = 600, H = 120;
    const path = series => series.map((point, i) => `${i ? 'L' : 'M'}${(point.t / horizon * W).toFixed(1)} ${(H - point.litres / max * (H - 6) - 2).toFixed(1)}`).join(' ');
    const grid = [0.25, 0.5, 0.75].map(f => `<line x1="0" x2="${W}" y1="${(H - f * (H - 6) - 2).toFixed(1)}" y2="${(H - f * (H - 6) - 2).toFixed(1)}" class="sp-grid"/>`).join('');
    svg.innerHTML = `${grid}<path class="sp-line-without" d="${path(st.series.without)}"/><path class="sp-line-with" d="${path(st.series.with)}"/>`;
    root.querySelector('[data-sp-axis]').textContent = `(0 to ${whole(max)} L · minute 0 to ${horizon})`;
  }

  return {
    async enter({ story = false } = {}) {
      if (story) { await toggleStoryFresh(); return; }
      if (!st.ready && !st.busy) await start(st.caseId);
      render();
    },
    leave() { if (st.playing) stop(); },
    render,
    state: () => st,
  };

  async function toggleStoryFresh() { st.story = false; st.playing = false; await toggleStory(); }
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
