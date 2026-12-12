// Experience Mode: a progressive, plain-language investigation over the SAME
// engine session as Engineering Mode. It never calls the engine directly; every
// action goes through the shared controller functions passed in as `api`.

import { createPlantArt } from './plant-art.js';
import { createFactory3D } from '../v3-3d.js';
import { instrumentData, renderInstrument } from './instrument.js';
import { experienceStage, ambiguousPair, railStates, STAGES } from './stages.js';
import { causeName, causeShort, equipmentName, esc, finite, num, plainText, toolName, whole } from './plain.js';
import { experienceAllocationNote } from './v4.js';

const AREA_NOTES = {
  fresh: ['Fresh water', 'Water arrives from the municipal supply. In the Dry Spell scenario the allowance is cut, so every litre has to be allocated carefully.'],
  purify: ['Purify & store', 'Reverse osmosis and polishing turn fresh water into ultrapure water, which is stored in the tall tank. Making it takes time and energy, so losing it is costly.'],
  meter: ['The shared meter', 'One flow meter on the main ultrapure line. It is the only direct measurement of what all six rinse stations draw together. It cannot see individual stations.'],
  fab: ['Make chips', 'Six rinse stations in three bays wash silicon wafers between process steps. Which station runs when is set by the production schedule.'],
  reclaim: ['Recover & reuse', 'Rinse water and purification reject are collected for cooling towers and scrubbers. Reclaimed water is utility grade: it never goes back to the chip process.'],
};

// Minutes the "Unusual water consumption" stage stays on screen before moving on to the causes by itself.
const AUTO_EXPLORE_AFTER = 3;

export function createExperience(root, api) {
  root.innerHTML = `
  <div class="xp-bar">
    <button class="xp-case" type="button" data-xp="case"><span>Scenario</span><strong data-xp-text="scenario">Connecting…</strong><em>change</em></button>
    <div class="xp-clock" aria-live="off"><span>Shift minute</span><strong data-xp-text="clock">…</strong><small data-xp-text="horizon"></small></div>
    <div class="xp-transport">
      <button type="button" data-xp="play" class="xp-play"><span class="xp-play-icon" aria-hidden="true"></span><span data-xp-text="play">Play</span></button>
      <label class="xp-speed"><span class="sr-only">Speed</span><select data-xp="speed" title="Simulated minutes per second"><option value="1">1 min/s</option><option value="3" selected>3 min/s</option><option value="8">8 min/s</option><option value="20">20 min/s</option></select></label>
      <button type="button" data-xp="restart" class="xp-quiet">Restart</button>
    </div>
    <button type="button" data-xp="story" class="xp-story-btn" title="Runs the same case with and without FABTRACE side by side, with captions"><span class="xp-story-icon" aria-hidden="true"></span>Play the story: with vs without</button>
  </div>
  <div class="xp-main">
    <section class="xp-visual" aria-label="Factory view">
      <div class="xp-tabs" role="tablist" aria-label="Visual">
        <button type="button" role="tab" data-xp-tab="plant" aria-selected="true">The factory</button>
        <button type="button" role="tab" data-xp-tab="instrument" aria-selected="false" disabled>Schedule as a sensor</button>
        <div class="view-dim-switch xp-dim-switch" role="group" aria-label="Factory view dimension">
          <button type="button" data-dim-set="3d" aria-pressed="true">3D Twin</button>
          <button type="button" data-dim-set="2d" aria-pressed="false">2D Flat</button>
        </div>
      </div>
      <div class="xp-panel" data-xp-panel="plant"><div class="xp-plant-stage"><div class="xp-plant"></div><div class="xp-plant-3d" hidden></div></div><p class="xp-area-note" data-xp-text="area">Tap any part of the factory to learn what it does.</p></div>
      <div class="xp-panel" data-xp-panel="instrument" hidden><div class="xp-instrument"></div></div>
    </section>
    <aside class="xp-story" aria-live="polite" aria-atomic="false">
      <div class="xp-story-inner"><div class="xp-connecting" role="status"><p class="xp-step-kicker">CONNECTING</p><h2>Connecting to the simulation…</h2><p>The engine runs in your browser. If you refreshed, your case is being restored to the same minute, with the hidden fault sealed. This takes a second or two.</p></div></div>
    </aside>
  </div>
  <ol class="xp-rail" aria-label="Investigation progress">${STAGES.map(stage => `<li data-stage="${stage.n}"><span>${stage.n}</span>${esc(stage.label)}</li>`).join('')}</ol>`;

  const $ = sel => root.querySelector(sel);
  const freshUi = () => ({ explored: new Set(), tab: 'plant', tabAuto: true, lastStageKey: '', lastIncidentTab: null, area: null, epoch: null });
  let ui = freshUi();
  let lastHtml = '';
  const onSelectArea = area => { ui.area = area; const note = AREA_NOTES[area]; $('[data-xp-text="area"]').innerHTML = note ? `<b>${esc(note[0])}.</b> ${esc(note[1])}` : ''; };
  const art = createPlantArt($('.xp-plant'), { onSelectArea });
  const factory3d = createFactory3D({
    host: $('.xp-plant-3d'),
    onSelectArea,
    onFallback: () => api.on3dFallback?.(),
  });

  root.addEventListener('click', event => {
    const control = event.target.closest('[data-xp]');
    if (control?.dataset.xp === 'play') api.togglePlay();
    if (control?.dataset.xp === 'restart') api.reset();
    if (control?.dataset.xp === 'case') api.setView('challenge');
    if (control?.dataset.xp === 'story') api.playStory?.();
    const tab = event.target.closest('[data-xp-tab]');
    if (tab && !tab.disabled) { ui.tab = tab.dataset.xpTab; ui.tabAuto = false; render(); }
    const act = event.target.closest('[data-act]');
    if (act && !act.disabled) actions[act.dataset.act]?.();
  });
  $('[data-xp="speed"]').addEventListener('change', event => api.setSpeed(Number(event.target.value)));

  const actions = {
    play: () => api.togglePlay(),
    next: () => api.nextDecision(),
    explore: () => { const s = api.state(); ui.explored.add(s.snap?.status?.incident || 0); ui.tab = 'instrument'; ui.tabAuto = true; render(); },
    approve: () => { const p = api.state().snap?.pendingApproval; if (p) api.decide(p.id, 'approve'); },
    'approve-all': () => { const p = api.state().snap?.pendingApproval; if (p) api.decide(p.id, 'approve', { standing: true }); },
    reveal: () => api.reveal?.(),
    reject: () => { const p = api.state().snap?.pendingApproval; if (p) api.decide(p.id, 'reject'); },
    judge: () => api.setView('judge'),
    challenge: () => api.setView('challenge'),
    engineering: () => api.setMode('engineering'),
  };

  function marksFor(snapshot, stage) {
    const marks = {};
    const inv = snapshot.investigation || {};
    if (stage.n >= 3 && stage.n <= 4) for (const id of inv.credibleSet || []) marks[id] = 'suspect';
    if (stage.n === 5 && ['abstained', 'declined', 'deferred'].includes(stage.outcome)) for (const id of inv.credibleSet || []) marks[id] = 'suspect';
    const diag = inv.diagnosis;
    if (diag && stage.n >= 5 && !['abstained'].includes(stage.outcome)) marks[diag.location?.id || diag.hypothesis] = 'identified';
    return marks;
  }

  function render() {
    const s = api.state();
    const snap = s.snap;
    if (!snap) return;
    // A new engine session (scenario switch or restart) starts with a clean Experience state:
    // incident numbers restart at 1, so the previous case's "explored" incidents must not leak in.
    if (ui.epoch !== s.epoch) { const area = ui.area; ui = freshUi(); ui.area = area; ui.epoch = s.epoch; }
    const stage = experienceStage(snap, { explored: ui.explored, autoExploreAfter: AUTO_EXPLORE_AFTER });
    const incident = snap.status?.incident || 0;
    const hasPair = Boolean(ambiguousPair(snap) || (snap.experiments || []).some(item => item.incident === incident));
    // Auto-switch the visual once per stage change, but respect a manual choice until the stage changes.
    const stageKey = `${incident}:${stage.n}:${stage.outcome}`;
    if (stageKey !== ui.lastStageKey) {
      ui.lastStageKey = stageKey; ui.tabAuto = true;
      ui.tab = (stage.n === 3 || stage.n === 4) && hasPair ? 'instrument' : 'plant';
    }
    if (!hasPair && ui.tab === 'instrument') ui.tab = 'plant';
    root.dataset.stage = String(stage.n);
    $('[data-xp-text="scenario"]').textContent = snap.session?.scenario?.name || '—';
    $('[data-xp-text="clock"]').textContent = String(snap.clock.t);
    $('[data-xp-text="horizon"]').textContent = `of ${snap.clock.horizon}`;
    $('[data-xp-text="play"]').textContent = s.playing ? 'Pause' : snap.clock.t === 0 ? 'Start' : 'Play';
    $('.xp-play').classList.toggle('is-playing', s.playing);
    $('.xp-play').disabled = snap.clock.done || s.busy;
    $('[data-xp="restart"]').disabled = s.busy;
    $('[data-xp="speed"]').value = String(s.speed);
    const tabs = root.querySelectorAll('[data-xp-tab]');
    tabs.forEach(tab => { const on = tab.dataset.xpTab === ui.tab; tab.setAttribute('aria-selected', String(on)); if (tab.dataset.xpTab === 'instrument') tab.disabled = !hasPair; });
    root.querySelectorAll('[data-xp-panel]').forEach(panel => { panel.hidden = panel.dataset.xpPanel !== ui.tab; });
    const rail = railStates(snap, stage);
    root.querySelectorAll('.xp-rail li').forEach(li => { const n = Number(li.dataset.stage); const r = rail[n - 1]; li.className = r ? `is-${r}` : ''; li.toggleAttribute('aria-current', n === stage.n); li.title = r === 'skipped' ? 'Did not happen in this run' : r === 'warn' ? 'Ended without a confirmed result' : ''; });

    const viewOpts = { marks: marksFor(snap, stage), meterAlert: stage.n >= 2 && stage.n <= 4, focus: stage.n === 1 ? '' : 'investigation' };
    const use3d = s.dim === '3d' && !s.dim3dUnavailable;
    $('.xp-plant').hidden = use3d;
    $('.xp-plant-3d').hidden = !use3d;
    if (use3d) factory3d.resume(); else factory3d.pause();
    art.update(snap, viewOpts);
    factory3d.update(snap, viewOpts);
    if (ui.tab === 'instrument') $('.xp-instrument').innerHTML = renderInstrument(instrumentData(snap, s.topology));

    const story = storyFor(stage, snap, s);
    if (snap.clock.done && !story.result && !story.decision) {
      story.result = true;
      const incident = snap.status?.incident;
      const diag = snap.investigation?.diagnosis;
      const corr = (snap.corrections || []).filter(item => item.incident == null || item.incident === incident).at(-1);
      if (diag && (diag.incident == null || diag.incident === incident)) {
        story.title = 'Cause identified. Recovery not verified before the shift ended.';
        story.body = `<dl class="xp-result-rows" data-tone="warn">
          <div><dt>Problem detected</dt><dd>Yes. More water than planned.</dd></div>
          <div><dt>Identified cause</dt><dd><b>${esc(causeName({ id: diag.hypothesis }))}</b></dd></div>
          <div><dt>Corrective action</dt><dd>${corr ? `${esc(plainText(corr.summary || corr.kind))} <i>(${esc(corr.status)})</i>` : 'Not started within the shift.'}</dd></div>
          <div><dt>Recovery</dt><dd>Not verified: the shift ended first. FABTRACE does not claim a recovery it has not measured.</dd></div>
        </dl>`;
      } else {
        story.title = 'The shift ended before a final verdict.';
        story.body = `<p>A later, smaller anomaly was still being investigated when the shift ended. FABTRACE did not name a cause for it rather than guess.</p>${priorIncident(snap)}<p class="xp-note">Reveal shows what the simulation actually contained.</p>`;
        if (!(snap.corrections || []).length) story.body = '<p>FABTRACE was still collecting evidence when the shift ended, so it did not name a cause rather than guess.</p><p class="xp-note">Reveal shows what the simulation actually contained.</p>';
      }
      story.actions = [{ act: s.truth ? 'judge' : 'reveal', label: s.truth ? 'Open full Judge view' : 'Reveal what was hidden', kind: s.truth ? 'ghost' : 'primary' }, { act: 'challenge', label: 'Try another scenario', kind: 'ghost' }];
      story.foot = '';
    }
    root.dataset.result = story.result ? 'final' : '';
    const kicker = story.result ? '<div class="xp-kicker xp-kicker-result"><span>Result</span>Investigation complete</div>' : `<div class="xp-kicker"><span>Step ${stage.n} of 6</span>${esc(stage.label)}${s.playing ? '<i class="xp-live">auto</i>' : ''}</div>`;
    const html = `${kicker}
      <h2>${story.title}</h2>
      ${story.body ? `<div class="xp-body">${story.body}</div>` : ''}
      ${story.figure || ''}
      ${story.notes || ''}
      <div class="xp-actions">${story.actions.map(item => `<button type="button" class="xp-btn ${item.kind || ''}" data-act="${item.act}" ${s.busy || (item.needsIdle && s.playing) ? 'disabled' : ''}>${esc(item.label)}</button>`).join('')}</div>
      ${story.foot ? `<p class="xp-foot">${story.foot}</p>` : ''}
      ${story.result && s.truth ? api.revealPanel?.() || '' : ''}
      <details class="xp-more"><summary>Technical details</summary>${technical(snap, s)}</details>`;
    const inner = $('.xp-story-inner');
    const keyed = `${s.epoch}:${stageKey}:${story.result ? 'r' : ''}:${s.truth ? 't' : ''}`;
    if (inner.dataset.key !== keyed) { inner.dataset.key = keyed; inner.classList.remove('xp-enter'); void inner.offsetWidth; inner.classList.add('xp-enter'); $('.xp-story').scrollTop = 0; }
    // Only touch the DOM when the story actually changed, so buttons are never replaced under the pointer.
    if (lastHtml === html) return;
    lastHtml = html;
    const open = inner.querySelector('.xp-more')?.open;
    inner.innerHTML = html;
    if (open) inner.querySelector('.xp-more').open = true;
  }

  return { render, art, factory3d };
}


// ---- Guided story ---------------------------------------------------------------------------
// Experience Mode runs the investigation automatically (the controller does not pause on internal
// engine decisions). The story panel shows one short status line per stage; probabilities and
// competing explanations live in "Technical details". It stops only for a genuine operator decision
// (approving a test or a repair) and for the final result.

const RUNNING_FOOT = 'FABTRACE is investigating automatically. Use Pause any time.';

function meterFigure(snap, { alarm } = {}) {
  const pipe = (snap.network?.pipes || []).find(item => item.id === 'P_HEADER') || {};
  const measured = pipe.measuredLpm; const expected = pipe.expectedLpm;
  const max = Math.max(1, ...[measured, expected].filter(finite)) * 1.15;
  const bar = (value, cls) => finite(value) ? `<i class="${cls}" style="--w:${(value / max * 100).toFixed(1)}%"></i>` : '<i class="xp-none"></i>';
  return `<div class="xp-figure ${alarm ? 'is-alarm' : ''}">
    <div class="xp-fig-row"><span>Plan says</span>${bar(expected, 'xp-exp')}<b>${finite(expected) ? `${num(expected, 1)} L/min` : 'no plan yet'}</b></div>
    <div class="xp-fig-row"><span>Meter reads</span>${bar(measured, 'xp-obs')}<b>${finite(measured) ? `${num(measured, 1)} L/min` : snap.clock.t ? 'no valid reading' : 'not reading yet'}</b></div>
  </div>`;
}

function opsNotes(snap, s) {
  const all = s.events.filter(event => /^(allocation|supply)\./.test(event.type));
  const ops = all.slice(-3).reverse();
  const supply = snap.plant?.supply;
  const v4 = experienceAllocationNote(snap, { modes: s.allocationModes, current: snap.session?.allocation || s.allocMode });
  if (!ops.length && !supply?.restricted) return v4;
  const held = new Set(all.filter(event => event.type === 'allocation.hold').map(event => event.refs?.lot)).size;
  const late = new Set(all.filter(event => event.type === 'allocation.infeasible').map(event => event.refs?.lot)).size;
  const prod = snap.production || {};
  const tally = held ? `<p class="xp-ops-tally"><span><b>${held}</b> batches paused to save water</span><span><b>${late}</b> started late</span><span><b>${whole(prod.missedDeadlines)}</b> missed deadlines</span></p>` : '';
  const log = ops.length ? `<details class="xp-ops-log"><summary>Recent water-sharing log (${ops.length})</summary><ul>${ops.map(event => `<li><span>min ${event.t}</span>${esc(plainText(event.text))}</li>`).join('')}</ul></details>` : '';
  return `<div class="xp-ops"><b>${supply?.restricted ? `Water shortage today: fresh water capped at ${num(supply.freshAllowanceLpm, 0)} L/min.` : 'Water sharing'}</b>${tally}<small>Clean chip water stayed protected first. Batches waited instead of running dry.</small>${log}</div>${v4}`;
}

function priorIncident(snap) {
  const done = (snap.corrections || []).filter(item => ['verified', 'partial', 'failed', 'unverified'].includes(item.status)).at(-1);
  return done ? `<p class="xp-note">Earlier this shift: ${esc(plainText(done.summary || done.kind))} · result <b>${esc(done.status)}</b>.</p>` : '';
}

function candidateList(snap) {
  const inv = snap.investigation || {};
  const rows = (inv.hypotheses || []).filter(item => item.inCredibleSet).slice(0, 5);
  if (!rows.length) return '';
  const top = rows[0]?.probability || 0;
  const strength = p => p >= 0.9 ? 'very likely' : p >= Math.max(0.15, top * 0.8) ? 'equally likely' : p >= 0.05 ? 'possible' : 'unlikely';
  return `<ul class="xp-causes">${rows.map(item => `<li><span class="xp-cause-dot" style="--p:${Math.max(0.08, item.probability)}"></span><b>${esc(causeName(item))}</b><em>${strength(item.probability)}</em></li>`).join('')}</ul>`;
}


function approvalActions(snap, s, what) {
  // One consolidated decision: approve just this action, or approve it plus the rest of this investigation.
  const first = !(snap.experiments || []).length && !(snap.corrections || []).length;
  return [
    { act: 'approve-all', label: first ? `Approve ${what} & any follow-up` : `Approve ${what} & the rest`, kind: 'primary' },
    { act: 'approve', label: `Approve this ${what} only`, kind: 'ghost' },
    { act: 'reject', label: 'Decline', kind: 'ghost' },
  ];
}

function resultPanel(tone, rows) {
  return `<dl class="xp-result-rows" data-tone="${tone}">${rows.filter(Boolean).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
}

function revealActions(s, { hard = false } = {}) {
  const revealed = Boolean(s.truth);
  return [
    revealed ? { act: 'judge', label: 'Open full Judge view', kind: 'ghost' } : { act: 'reveal', label: 'Reveal what was hidden', kind: 'primary' },
    { act: 'challenge', label: hard ? 'Try a harder scenario' : 'Try another scenario', kind: revealed ? 'primary' : 'ghost' },
  ];
}

function evidenceFor(snap, s) {
  const incident = snap.status?.incident;
  const tested = [...(snap.experiments || [])].reverse().find(item => item.incident === incident && item.outcome);
  if (tested?.outcome?.summary) return `A safe test separated the suspects: ${esc(plainText(tested.outcome.summary))}`;
  const confidence = snap.status?.confidence;
  return `The extra water matched this explanation and not the others${confidence && confidence !== 'none' ? ` (engine confidence: ${esc(confidence)})` : ''}.`;
}

function storyFor(stage, snap, s) {
  const t = snap.clock.t;
  const inv = snap.investigation || {};
  const alarm = inv.alarm;
  const pending = snap.pendingApproval;
  const running = s.playing ? RUNNING_FOOT : '';

  if (stage.n === 1) {
    if (t === 0) {
      const id = snap.session?.scenario?.id || '';
      const intro = id === 'shortage'
        ? 'Fresh water supply will drop today. Press <b>Start</b> to watch FABTRACE protect clean chip water without raising a false leak alarm.'
        : id === 'frozen'
          ? 'Every batch today has a locked start time. Press <b>Start</b> to see how FABTRACE stays honest when it is not allowed to run a test.'
          : id === 'twins'
            ? 'Two rinse stations always run together on one shared meter. Press <b>Start</b> to watch FABTRACE spot extra water and safely tell them apart.'
            : 'Six rinse stations share <b>one water meter</b>. Press <b>Start</b> to watch FABTRACE compare real water use against the schedule.';
      return {
        title: 'Watch FABTRACE protect the factory.',
        body: `<p class="xp-tldr">${intro}</p><p>It runs automatically and only pauses if it needs your approval for a test or a repair.</p>`,
        notes: opsNotes(snap, s),
        actions: [{ act: 'play', label: s.playing ? 'Pause' : 'Start the investigation', kind: 'primary' }],
        foot: 'Simulated plant · the hidden answer stays sealed until you click Reveal.',
      };
    }
    if (stage.outcome === 'shift-ended') {
      const supply = snap.plant?.supply;
      const rationed = Boolean(supply?.restricted || (s.events || []).some(event => /^allocation\./.test(event.type)));
      const tldr = rationed
        ? 'Fresh water ran low today, so FABTRACE protected clean chip water and paused batches so nothing ran dry — and rightly raised <b>no false leak alarm</b>.'
        : 'Water use matched the schedule all shift, so FABTRACE stayed quiet and touched no machines.';
      return {
        result: true,
        title: rationed ? 'Water shortage handled — no leak.' : 'Shift stayed normal — no leak found.',
        body: `<p class="xp-tldr">${tldr}</p>` + resultPanel('normal', [
          ['What happened', rationed ? 'Fresh water supply was limited, not leaking. The meter matched the schedule.' : 'The shared water meter matched the schedule all shift.'],
          ['Action taken', rationed ? 'Protected clean chip water and paused batches when the tank ran low.' : 'None needed. No machines were stopped.'],
          ['Keep in mind', 'No alarm doesn’t prove zero loss — a tiny leak can still hide inside normal meter noise.'],
        ]),
        notes: opsNotes(snap, s),
        actions: revealActions(s),
      };
    }
    return {
      title: 'Factory operating normally.',
      body: '<p>The meter matches what the schedule predicts. FABTRACE keeps comparing them every minute.</p>',
      figure: meterFigure(snap), notes: opsNotes(snap, s) + priorIncident(snap),
      actions: s.playing ? [] : [{ act: 'play', label: 'Continue', kind: 'primary' }],
      foot: running,
    };
  }

  if (stage.n === 2) {
    const excess = alarm?.meanExcessLpm;
    return {
      title: 'Extra water use spotted.',
      body: `<p>The meter is reading about <b>${num(excess, 1)} L/min more</b> than planned (roughly ${whole(finite(excess) ? excess * 60 : NaN)} L an hour). FABTRACE does not know where yet.</p>`,
      figure: meterFigure(snap, { alarm: true }),
      actions: s.playing ? [] : [{ act: 'play', label: 'Continue', kind: 'primary' }],
      foot: running,
    };
  }

  if (stage.n === 3) {
    const pair = ambiguousPair(snap);
    const searched = (s.events || []).some(event => event.type === 'experiment.none' && event.t >= (alarm?.raisedAt ?? 0));
    const lastNone = [...(s.events || [])].reverse().find(event => event.type === 'experiment.none' && event.t >= (alarm?.raisedAt ?? 0));
    const count = inv.credibleSet?.length || 0;
    const pairText = pair && /^T\d$/.test(pair[0]) && /^T\d$/.test(pair[1]) ? `<p><b>${esc(causeShort(pair[0]))}</b> and <b>${esc(causeShort(pair[1]))}</b> rinse at the same time, so the shared meter sees only their total.</p>` : '';
    return {
      title: searched ? 'Gathering more readings.' : 'Checking possible causes.',
      body: `<p>${count > 1 ? `${count} possible causes still fit the readings.` : 'Narrowing down the cause.'} FABTRACE will not name one until the proof is clear.</p>${pairText}${searched ? `<p class="xp-note">No safe test is allowed right now${/hot lot/.test(lastNone?.text || '') ? ' (priority batches have locked start times)' : ''}, so it keeps watching and checks again automatically.</p>` : ''}`,
      actions: s.playing ? [] : [{ act: 'play', label: 'Continue', kind: 'primary' }],
      foot: running || 'Outlined stations are suspects, not a verdict.',
    };
  }

  if (pending && s.standingApproval) return {
    title: pending.category === 'experiment' ? 'Running a safe schedule test.' : 'Cause found. Starting the approved fix.',
    body: `<p>${esc(plainText(pending.title))}: approved under your earlier approval for this investigation.</p>`,
    actions: [], foot: running,
  };

  if (stage.n === 4 && pending) {
    const plan = pending.experiment || {};
    const c = pending.consequences || {};
    const shiftText = plan.kind === 'shift' ? `Start batch <b>${esc(plan.lot)}</b> on ${esc(toolName(plan.tool))} <b>${Math.abs(plan.deltaMinutes)} min ${plan.deltaMinutes < 0 ? 'earlier' : 'later'}</b>.` : esc(plainText(plan.description || pending.title));
    return {
      decision: true,
      title: 'Approve a tiny schedule shift to find the leak?',
      body: `<p class="xp-tldr"><b>Why?</b> Two suspects look identical on the shared meter right now. Shifting one batch slightly separates them so the very next reading points to the real cause.</p><p class="xp-proposal">${shiftText}</p>`,
      figure: `<dl class="xp-terms"><div><dt>Schedule</dt><dd>${esc(plainText(c.production || 'Stays inside allowed window'))}</dd></div><div><dt>Extra water</dt><dd>${whole(c.waterLitres)} L</dd></div><div><dt>Delay</dt><dd>${whole(c.delayMinutes)} min</dd></div></dl>`,
      actions: approvalActions(snap, s, 'test'),
      foot: `Because this touches the factory schedule, a human approves it.${finite(pending.expiresAt) ? ` Offer expires at minute ${esc(pending.expiresAt)}.` : ''}`,
    };
  }

  if (stage.n === 4) return {
    title: 'Running a safe schedule test.',
    body: '<p>The approved schedule change is running. FABTRACE watches the new meter readings to tell the suspects apart.</p>',
    actions: s.playing ? [] : [{ act: 'play', label: 'Continue', kind: 'primary' }],
    foot: running,
  };

  if (stage.n === 5) {
    const diag = inv.diagnosis;
    if (stage.outcome === 'abstained') {
      const nofit = snap.status.phase === 'no-model-fits';
      const set = inv.credibleSet || [];
      const tested = (snap.experiments || []).some(item => item.incident === snap.status.incident);
      const searched = (s.events || []).some(event => event.type === 'experiment.none' && event.t >= (alarm?.raisedAt ?? 0));
      const why = nofit
        ? 'The readings do not fit any single machine. More than one problem may be happening at once.'
        : `${set.length > 1 ? `${set.map(id => esc(causeShort(id))).join(' and ')} give the exact same meter readings` : 'The readings cannot tell the possible causes apart'}${!tested && searched ? ', and no safe schedule shift was allowed' : ''}.`;
      const tldr = nofit
        ? 'Extra water was spotted, but the pattern doesn’t match any single machine — so FABTRACE asks a human to inspect instead of guessing.'
        : 'Extra water was spotted, but locked priority batches prevented a safe schedule test — so FABTRACE stayed honest and refused to guess.';
      return {
        result: true,
        title: nofit ? 'Unsure: more than one problem may be happening.' : 'Unsure: FABTRACE won’t guess.',
        body: `<p class="xp-tldr">${tldr}</p>` + resultPanel('inconclusive', [
          ['Extra water', `About ${num(alarm?.meanExcessLpm, 1)} L/min more than planned.`],
          ['Why it’s unsure', why],
          ['Where to check', set.length ? set.map(id => `<b>${esc(causeName({ id }))}</b>`).join('<br>') : 'The bays and stations on the shared meter.'],
          ['Next step', 'Have a technician inspect these spots. FABTRACE never stops a machine without clear proof.'],
        ]),
        actions: [...revealActions(s), ...(snap.clock.done || s.playing ? [] : [{ act: 'play', label: 'Keep monitoring', kind: 'ghost' }])],
      };
    }
    const header = diag ? `<p>Cause identified: <b>${esc(causeName({ id: diag.hypothesis }))}</b>${finite(diag.magnitude?.mean) ? `, about ${num(diag.magnitude.mean, 1)} ${esc(diag.magnitude.unit)}` : ''}.</p>` : '';
    if (pending) {
      const a = pending.assessment || {};
      const c = pending.consequences || {};
      return {
        decision: true,
        title: diag ? `Cause identified: ${esc(causeShort(diag.hypothesis))}. Approve the fix?` : 'A fix is ready. Approve it?',
        body: `${header}<p class="xp-proposal"><b>Recommended:</b> ${esc(plainText(pending.title))}.</p>`,
        figure: `<dl class="xp-terms"><div><dt>Water saved</dt><dd>${finite(a.expectedWaterSavedL) ? `≈ ${whole(a.expectedWaterSavedL)} L <small>engine estimate</small>` : 'not quantified'}</dd></div><div><dt>Water used</dt><dd>${whole(c.waterLitres)} L</dd></div><div><dt>Delay</dt><dd>${whole(c.delayMinutes)} min</dd></div></dl>`,
        actions: approvalActions(snap, s, 'fix'),
        foot: 'The fix touches equipment, so a person decides. Afterwards FABTRACE measures whether it worked.',
      };
    }
    if (stage.outcome === 'declined') return { title: 'Fix declined.', body: `${header}<p>The investigation stays open. FABTRACE may ask again if the evidence still supports acting.</p>`, actions: s.playing ? [] : [{ act: 'play', label: 'Continue', kind: 'primary' }], foot: running };
    if (stage.outcome === 'deferred') return { title: 'Cause identified. Fix deferred.', body: `${header}<p>Acting now would not save water yet, so maintenance waits for a better moment.</p>`, actions: s.playing ? [] : [{ act: 'play', label: 'Continue', kind: 'primary' }], foot: running };
    const corr = (snap.corrections || []).at(-1);
    if (stage.outcome === 'correcting' && corr) return {
      title: corr.status === 'executing' ? 'Repair under way.' : 'Repair scheduled.',
      body: `${header}<p>${esc(plainText(corr.summary))}</p>`,
      actions: s.playing ? [] : [{ act: 'play', label: 'Continue', kind: 'primary' }], foot: running,
    };
    return { title: 'Cause identified.', body: `${header}<p>FABTRACE is deciding whether a repair is worth it.</p>`, actions: s.playing ? [] : [{ act: 'play', label: 'Continue', kind: 'primary' }], foot: running };
  }

  // Stage 6
  const corr = (snap.corrections || []).at(-1);
  const v = corr?.verification || {};
  const ba = corr?.beforeAfter;
  if (stage.outcome === 'verifying') return {
    title: 'Checking that the fix worked.',
    body: `<p>The repair is done. FABTRACE now watches fresh readings instead of assuming it worked.</p>`,
    figure: `<div class="xp-progress"><i style="--w:${finite(v.minutesObserved) && v.plannedMinutes ? Math.min(100, v.minutesObserved / v.plannedMinutes * 100) : 4}%"></i><span>${whole(v.minutesObserved ?? 0)} of ${whole(v.plannedMinutes)} minutes checked</span></div>`,
    actions: s.playing ? [] : [{ act: 'play', label: 'Continue', kind: 'primary' }], foot: running,
  };
  const status = corr?.status;
  const meterFlag = corr?.kind === 'flag';
  const diag = (snap.investigation || {}).diagnosis;
  const cause = corr?.hypothesis || diag?.hypothesis || corr?.target;
  const recoveryText = { verified: 'Confirmed by fresh readings.', partial: 'Partly fixed: some extra water use remains.', failed: 'Not fixed: the problem is still there.', unverified: 'Could not be confirmed yet.' };
  const tone = meterFlag || status === 'verified' ? 'good' : 'warn';
  const saved = diag?.intervention?.expectedWaterSavedL;
  const tldr = meterFlag
    ? 'The factory wasn’t leaking at all — the water meter itself was reading too high. FABTRACE flagged the meter instead of stopping a healthy machine.'
    : status === 'verified'
      ? `FABTRACE pinpointed <b>${esc(causeShort(cause))}</b>, ran the approved fix, and double-checked fresh meter readings to confirm the waste stopped.`
      : `FABTRACE pinpointed <b>${esc(causeShort(cause))}</b> and ran the fix, then checked fresh readings — recovery is not fully confirmed yet.`;
  return {
    result: true,
    title: meterFlag ? 'The meter was wrong, not the factory.' : status === 'verified' ? 'Found, fixed, and double-checked.' : 'Cause found, but fix not confirmed.',
    body: `<p class="xp-tldr">${tldr}</p>` + resultPanel(tone, [
      ['What happened', meterFlag ? 'The meter read higher than the schedule.' : `${finite(ba?.before) ? `About ${num(ba.before, 1)} L/min more water than planned.` : 'More water than planned.'}`],
      ['Cause found', cause ? `<b>${esc(causeName({ id: cause }))}</b>` : '—'],
      ['How we know', evidenceFor(snap, s)],
      ['Fix applied', esc(plainText(corr?.summary || corr?.kind || '—'))],
      ['Did it work?', meterFlag ? 'Meter flagged for recalibration. No water was actually lost.' : `${recoveryText[status] || esc(status || '—')}${ba && ba.unit === 'L/min' && finite(ba.after) ? ` Extra water dropped from ${num(ba.before, 1)} to ${num(ba.after, 1)} L/min.` : ''}`],
      !meterFlag && finite(saved) ? ['Water saved', `≈ ${whole(saved)} L saved this shift <small>(estimate)</small>`] : null,
    ]),
    actions: [...revealActions(s, { hard: true }), ...(snap.clock.done || s.playing ? [] : [{ act: 'play', label: 'Finish the shift', kind: 'ghost' }])],
    foot: 'Simulated readings. Click Reveal to compare with the hidden truth.',
  };
}

function technical(snap, s) {
  const inv = snap.investigation || {};
  const rows = (inv.hypotheses || []).slice(0, 6);
  const recent = s.events.slice(-5).reverse();
  return `<p class="xp-tech-head">${esc(snap.status?.headline || '')}</p>
    ${rows.length ? `<table class="xp-table"><thead><tr><th>Explanation</th><th>ID</th><th>Probability</th></tr></thead><tbody>${rows.map(item => `<tr><td>${esc(causeName(item))}</td><td>${esc(item.id)}</td><td>${finite(item.probability) ? `${(item.probability * 100).toFixed(1)}%` : '—'}</td></tr>`).join('')}</tbody></table>` : '<p>No explanations are open.</p>'}
    ${recent.length ? `<ol class="xp-log">${recent.map(event => `<li><span>${event.t}</span>${esc(event.title)}</li>`).join('')}</ol>` : ''}
    <p class="xp-tech-foot">IDs: T1–T6 rinse stations, Z1–Z3 bays A–C, M1 shared meter, MB meter bias. <button type="button" class="xp-link" data-act="engineering">Open Engineering mode</button></p>`;
}
