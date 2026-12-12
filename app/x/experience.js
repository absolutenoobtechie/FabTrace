// Experience Mode: a progressive, plain-language investigation over the SAME
// engine session as Engineering Mode. It never calls the engine directly; every
// action goes through the shared controller functions passed in as `api`.

import { createPlantArt } from './plant-art.js';
import { createFactory3D } from '../v3-3d.js';
import { instrumentData, renderInstrument } from './instrument.js';
import { experienceStage, ambiguousPair, proposalSeparation, STAGES } from './stages.js';
import { causeName, causeShort, equipmentName, esc, finite, num, plainText, toolName, whole } from './plain.js';
import { experienceAllocationNote } from './v4.js';

const AREA_NOTES = {
  fresh: ['Fresh water', 'Water arrives from the municipal supply. In the Dry Spell scenario the allowance is cut, so every litre has to be allocated carefully.'],
  purify: ['Purify & store', 'Reverse osmosis and polishing turn fresh water into ultrapure water, which is stored in the tall tank. Making it takes time and energy, so losing it is costly.'],
  meter: ['The shared meter', 'One flow meter on the main ultrapure line. It is the only direct measurement of what all six rinse stations draw together. It cannot see individual stations.'],
  fab: ['Make chips', 'Six rinse stations in three bays wash silicon wafers between process steps. Which station runs when is set by the production schedule.'],
  reclaim: ['Recover & reuse', 'Rinse water and purification reject are collected for cooling towers and scrubbers. Reclaimed water is utility grade: it never goes back to the chip process.'],
};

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
  const ui = { explored: new Set(), tab: 'plant', tabAuto: true, lastStageKey: '', lastIncidentTab: null, area: null };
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
    const stage = experienceStage(snap, { explored: ui.explored });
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
    root.querySelectorAll('.xp-rail li').forEach(li => { const n = Number(li.dataset.stage); li.className = n < stage.n ? 'is-done' : n === stage.n ? 'is-now' : ''; li.toggleAttribute('aria-current', n === stage.n); });

    const viewOpts = { marks: marksFor(snap, stage), meterAlert: stage.n >= 2 && stage.n <= 4, focus: stage.n === 1 ? '' : 'investigation' };
    const use3d = s.dim === '3d' && !s.dim3dUnavailable;
    $('.xp-plant').hidden = use3d;
    $('.xp-plant-3d').hidden = !use3d;
    if (use3d) factory3d.resume(); else factory3d.pause();
    art.update(snap, viewOpts);
    factory3d.update(snap, viewOpts);
    if (ui.tab === 'instrument') $('.xp-instrument').innerHTML = renderInstrument(instrumentData(snap, s.topology));

    const story = storyFor(stage, snap, s);
    if (snap.clock.done && !story.actions.some(item => item.act === 'judge')) {
      story.notes = `${story.notes || ''}<p class="xp-note"><b>The simulated shift ended here.</b> The investigation did not reach a final verdict within the shift.</p>`;
      story.actions = [{ act: 'judge', label: 'Reveal what was hidden', kind: 'primary' }, { act: 'challenge', label: 'Try another scenario', kind: 'ghost' }];
    }
    const html = `<div class="xp-kicker"><span>Step ${stage.n} of 6</span>${esc(stage.label)}</div>
      <h2>${story.title}</h2>
      ${story.body ? `<div class="xp-body">${story.body}</div>` : ''}
      ${story.figure || ''}
      ${story.notes || ''}
      <div class="xp-actions">${story.actions.map(item => `<button type="button" class="xp-btn ${item.kind || ''}" data-act="${item.act}" ${s.busy || (item.needsIdle && s.playing) ? 'disabled' : ''}>${esc(item.label)}</button>`).join('')}</div>
      ${story.foot ? `<p class="xp-foot">${story.foot}</p>` : ''}
      <details class="xp-more"><summary>Engine detail</summary>${technical(snap, s)}</details>`;
    const inner = $('.xp-story-inner');
    const keyed = `${stageKey}`;
    if (inner.dataset.key !== keyed) { inner.dataset.key = keyed; inner.classList.remove('xp-enter'); void inner.offsetWidth; inner.classList.add('xp-enter'); $('.xp-story').scrollTop = 0; }
    const open = inner.querySelector('.xp-more')?.open;
    inner.innerHTML = html;
    if (open) inner.querySelector('.xp-more').open = true;
  }

  return { render, art, factory3d };
}

function playAction(s, label = 'Keep watching') {
  return s.playing ? { act: 'play', label: 'Pause', kind: 'ghost' } : { act: 'play', label, kind: 'ghost' };
}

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
  const tally = held ? `<p class="xp-ops-tally"><span><b>${held}</b> batches held to protect the reserve</span><span><b>${late}</b> past their latest start (reported)</span><span><b>${whole(prod.missedDeadlines)}</b> missed deadlines</span></p>` : '';
  return `<div class="xp-ops"><b>${supply?.restricted ? `Water is rationed: fresh supply limited to ${num(supply.freshAllowanceLpm, 0)} L/min.` : 'Water allocation'}</b>${tally}<ul>${ops.map(event => `<li><span>min ${event.t}</span>${esc(plainText(event.text))}</li>`).join('')}</ul><small>Ultrapure water stays reserved for the chip process. Batches wait rather than run short.</small></div>${v4}`;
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

function storyFor(stage, snap, s) {
  const t = snap.clock.t;
  const inv = snap.investigation || {};
  const alarm = inv.alarm;
  const pending = snap.pendingApproval;
  const next = { act: 'next', label: 'Skip to the next event', kind: 'ghost', needsIdle: true };

  if (stage.n === 1) {
    if (t === 0) return {
      title: 'Follow the water through a chip factory.',
      body: '<p>Fresh water is purified into <b>ultrapure water</b>, stored, and sent through <b>one shared meter</b> to six rinse stations that wash silicon wafers. Some is recovered for cooling.</p><p>FABTRACE watches that meter and asks: is the factory using the water the schedule says it should?</p>',
      figure: '<div class="xp-figure is-empty"><span>No readings yet. The simulated shift has not started.</span></div>',
      notes: opsNotes(snap, s),
      actions: [{ act: 'play', label: s.playing ? 'Pause' : 'Start the shift', kind: 'primary' }, next],
      foot: 'Everything here is a simulation. The hidden fault, if any, stays sealed until the Judge reveal.',
    };
    if (stage.outcome === 'shift-ended') return {
      title: 'The shift ended without an alarm.',
      body: '<p>FABTRACE never saw a difference large or lasting enough to act on.</p><p>That is <b>not proof that nothing was wrong</b>. A small fault can stay hidden in meter noise. The Judge reveal shows what the simulation actually contained.</p>',
      figure: meterFigure(snap), notes: opsNotes(snap, s) + priorIncident(snap),
      actions: [{ act: 'judge', label: 'Reveal what was hidden', kind: 'primary' }, { act: 'challenge', label: 'Try another scenario', kind: 'ghost' }],
    };
    const minutes = (snap.history || []).filter(row => row.validReading).length;
    return {
      title: minutes < 15 ? 'Learning what normal looks like.' : 'Watching the shared meter.',
      body: `<p>FABTRACE predicts the meter from the schedule (which stations are rinsing, and for how long) and compares it with what the meter reads.</p><p>${minutes} valid reading${minutes === 1 ? '' : 's'} so far. <b>No alarm yet</b>, which is not the same as a clean bill of health.</p>`,
      figure: meterFigure(snap), notes: opsNotes(snap, s) + priorIncident(snap),
      actions: [s.playing ? { act: 'play', label: 'Pause', kind: 'primary' } : { act: 'play', label: 'Keep watching', kind: 'primary' }, next],
    };
  }

  if (stage.n === 2) {
    const excess = alarm?.meanExcessLpm;
    return {
      title: 'The meter is reading more than the plan.',
      body: `<p>Since about minute ${esc(alarm?.changeEstimate ?? '—')}, the shared meter has averaged <b>${num(excess, 1)} L/min more</b> than the schedule predicts.</p><p>At that rate that is roughly <b>${whole(finite(excess) ? excess * 60 : NaN)} litres of ultrapure water an hour</b> going somewhere unplanned. FABTRACE knows something is wrong. It does not yet know <em>where</em>.</p>`,
      figure: meterFigure(snap, { alarm: true }), notes: opsNotes(snap, s),
      actions: [{ act: 'explore', label: 'Which machine could it be?', kind: 'primary' }, playAction(s)],
      foot: 'The rate is the engine’s running estimate on simulated data.',
    };
  }

  if (stage.n === 3) {
    const pair = ambiguousPair(snap);
    const lastNone = [...s.events].reverse().find(event => event.type === 'experiment.none' && event.t >= (alarm?.raisedAt ?? 0));
    const lastObserved = [...(snap.experiments || [])].reverse().find(item => item.incident === snap.status.incident && item.outcome);
    const rejected = s.events.filter(event => event.type === 'experiment.rejected' && event.t >= (alarm?.raisedAt ?? 0)).length;
    const count = inv.credibleSet?.length || 0;
    const pairText = pair ? `<p><b>${esc(causeShort(pair[0]))}</b> and <b>${esc(causeShort(pair[1]))}</b> look identical at the shared meter. ${/^T\d$/.test(pair[0]) && /^T\d$/.test(pair[1]) ? 'When both stations rinse at once, the meter only sees their <b>total</b>' : 'Both explanations add the same extra water at the same moments'}, so either could be the cause.</p>` : '';
    return {
      title: count > 1 ? `${count} explanations fit the same readings.` : 'Narrowing down the cause.',
      body: `${lastObserved ? `<p>The last test helped: ${esc(plainText(lastObserved.outcome.summary))}</p>` : ''}${pairText}${candidateList(snap)}${lastNone ? `<p class="xp-note">${rejected ? `You declined ${rejected} test${rejected > 1 ? 's' : ''}. ` : ''}FABTRACE looked for a safe test and found none worth running right now. ${/hot lot/.test(lastNone.text) ? 'Priority batches have fixed start times, so it may not move them.' : ''}</p>` : ''}`,
      actions: [{ act: 'next', label: 'Look for a safe test', kind: 'primary', needsIdle: true }, playAction(s)],
      foot: 'Probabilities are in Engine detail. Outlines in the factory mark candidates, not a verdict.',
    };
  }

  if (stage.n === 4 && pending) {
    const plan = pending.experiment || {};
    const sep = proposalSeparation(pending);
    const c = pending.consequences || {};
    const shiftText = plan.kind === 'shift' ? `Start batch <b>${esc(plan.lot)}</b> on ${esc(toolName(plan.tool))} <b>${Math.abs(plan.deltaMinutes)} min ${plan.deltaMinutes < 0 ? 'earlier' : 'later'}</b> (minute ${esc(plan.fromMinute)} → ${esc(plan.toMinute)}).` : esc(plainText(plan.description || pending.title));
    return {
      title: 'FABTRACE proposes a small test.',
      body: `<p class="xp-proposal">${shiftText}</p><p><b>Why it helps:</b> right now the competing explanations predict the same meter reading${sep ? ` (${num(sep.without, 1)}σ apart)` : ''}. After this change they should predict clearly different readings${sep ? ` (${num(sep.with, 1)}σ apart)` : ''}, so the next readings can tell them apart.</p>`,
      figure: `<dl class="xp-terms"><div><dt>Production</dt><dd>${esc(plainText(c.production || '—'))}${finite(plan.deadline) && !/deadline/i.test(c.production || '') ? ` Deadline minute ${esc(plan.deadline)} is kept.` : ''}</dd></div><div><dt>Extra water</dt><dd>${whole(c.waterLitres)} L</dd></div><div><dt>Delay</dt><dd>${whole(c.delayMinutes)} min</dd></div><div><dt>Allowed?</dt><dd>Yes. The engine only proposes moves inside each batch’s permitted window. Fixed-start priority batches are never moved.</dd></div></dl>`,
      actions: [{ act: 'approve', label: 'Approve the test', kind: 'primary' }, { act: 'reject', label: 'Decline', kind: 'ghost' }],
      foot: `This is a test, not a repair. It changes production, so a person decides.${finite(pending.expiresAt) ? ` The offer lapses at minute ${esc(pending.expiresAt)}.` : ''}`,
    };
  }

  if (stage.n === 4) {
    const exp = [...(snap.experiments || [])].reverse().find(item => item.incident === snap.status.incident);
    return {
      title: 'Test running. Watch the predictions split.',
      body: `<p>${exp?.plan?.kind === 'shift' ? `Batch <b>${esc(exp.plan.lot)}</b> on ${esc(toolName(exp.plan.tool))} now starts ${Math.abs(exp.plan.deltaMinutes)} min ${exp.plan.deltaMinutes < 0 ? 'earlier' : 'later'}.` : `${esc(plainText(exp?.plan?.description || 'The approved change'))} is in effect.`} For a few minutes the two suspects no longer rinse at the same moment, so each explanation predicts a <b>different</b> meter reading.</p><p>FABTRACE compares the real readings (dots) with both predictions.</p>`,
      actions: [s.playing ? { act: 'play', label: 'Pause', kind: 'primary' } : { act: 'play', label: 'Watch the result', kind: 'primary' }, { act: 'next', label: 'Skip to the result', kind: 'ghost', needsIdle: true }],
    };
  }

  if (stage.n === 5) {
    const diag = inv.diagnosis;
    if (stage.outcome === 'abstained') {
      const abstain = [...s.events].reverse().find(event => event.type === 'diagnosis.abstained');
      const nofit = snap.status.phase === 'no-model-fits';
      return {
        title: nofit ? 'None of FABTRACE’s explanations fits.' : 'FABTRACE won’t guess.',
        body: nofit ? '<p>The readings do not match any single explanation the engine knows. That can happen when more than one thing is wrong at once.</p><p>It stops short of an equipment action and asks for human inspection.</p>' : `<p>The evidence still points equally at more than one candidate${(inv.credibleSet || []).length ? `: <b>${(inv.credibleSet || []).map(id => esc(causeShort(id))).join(', ')}</b>` : ''}.</p><p>Rather than service the wrong machine, FABTRACE <b>requests an inspection</b> of the candidates.</p>`,
        notes: abstain ? `<p class="xp-note">Engine: ${esc(plainText(abstain.text))}</p>` : '',
        actions: [{ act: 'judge', label: 'Reveal what was hidden', kind: 'primary' }, { act: 'challenge', label: 'Try another scenario', kind: 'ghost' }, ...(snap.clock.done ? [] : [playAction(s, 'Keep watching')])],
      };
    }
    const header = diag ? `<p>Evidence points to <b>${esc(causeName({ id: diag.hypothesis }))}</b>${finite(diag.magnitude?.mean) ? `, about <b>${num(diag.magnitude.mean, 1)} ± ${num(diag.magnitude.sd, 1)} ${esc(diag.magnitude.unit)}</b>` : ''}.</p>` : '';
    if (pending) {
      const a = pending.assessment || {};
      const c = pending.consequences || {};
      return {
        title: diag ? `Identified: ${esc(causeShort(diag.hypothesis))}.` : 'A corrective action is ready.',
        body: `${header}<p class="xp-proposal"><b>Recommended:</b> ${esc(plainText(pending.title))}. ${esc(plainText(pending.summary))}</p>${a.reason ? `<p><b>Why:</b> ${esc(a.reason)}</p>` : ''}`,
        figure: `<dl class="xp-terms"><div><dt>Water saved</dt><dd>${finite(a.expectedWaterSavedL) ? `≈ ${whole(a.expectedWaterSavedL)} L (cautious: ${whole(a.expectedWaterSavedLowL)} L)` : 'not quantified'} <small>engine estimate</small></dd></div><div><dt>Water used</dt><dd>${whole(c.waterLitres)} L</dd></div><div><dt>Delay</dt><dd>${whole(c.delayMinutes)} min${(c.lotsAffected || []).length ? ` · batch ${esc(c.lotsAffected.join(', '))}` : ''}</dd></div></dl>`,
        actions: [{ act: 'approve', label: 'Approve the repair', kind: 'primary' }, { act: 'reject', label: 'Decline', kind: 'ghost' }],
        foot: 'Approval starts the repair. Only fresh readings afterwards can show whether it worked.',
      };
    }
    if (stage.outcome === 'declined') return { title: 'You declined the repair.', body: `${header}<p>The investigation stays open. FABTRACE will ask again later if the evidence still supports acting.</p>`, actions: [playAction(s), next] };
    if (stage.outcome === 'deferred') return { title: 'Repair deferred for now.', body: `${header}<p>The engine judged that acting now would not pay back in water yet, so maintenance waits for a better opportunity. The loss continues meanwhile.</p>`, actions: [playAction(s), next] };
    const corr = (snap.corrections || []).at(-1);
    if (stage.outcome === 'correcting' && corr) return {
      title: corr.status === 'executing' ? 'Repair under way.' : 'Repair scheduled.',
      body: `${header}<p>${esc(plainText(corr.summary))}</p><p>Batches already running finish first.</p>`,
      actions: [s.playing ? { act: 'play', label: 'Pause', kind: 'primary' } : { act: 'play', label: 'Watch the repair', kind: 'primary' }, { act: 'next', label: 'Skip ahead', kind: 'ghost', needsIdle: true }],
    };
    return { title: diag ? `Identified: ${esc(causeShort(diag.hypothesis))}.` : 'Preparing a recommendation.', body: `${header}<p>FABTRACE is weighing whether a repair is worth it.</p>`, actions: [{ act: 'next', label: 'Continue', kind: 'primary', needsIdle: true }] };
  }

  // Stage 6
  const corr = (snap.corrections || []).at(-1);
  const v = corr?.verification || {};
  const ba = corr?.beforeAfter;
  const prod = snap.production || {};
  if (stage.outcome === 'verifying') return {
    title: 'Did the repair work? Checking.',
    body: `<p>The repair is complete and ${esc(equipmentName(corr?.target))} is back in service. Now FABTRACE watches fresh readings to measure the real effect, rather than assuming it worked.</p>`,
    figure: `<div class="xp-progress"><i style="--w:${finite(v.minutesObserved) && v.plannedMinutes ? Math.min(100, v.minutesObserved / v.plannedMinutes * 100) : 4}%"></i><span>${whole(v.minutesObserved ?? 0)} of ${whole(v.plannedMinutes)} minutes of fresh readings</span></div>`,
    actions: [s.playing ? { act: 'play', label: 'Pause', kind: 'primary' } : { act: 'play', label: 'Watch verification', kind: 'primary' }, { act: 'next', label: 'Skip to the verdict', kind: 'ghost', needsIdle: true }],
  };
  const status = corr?.status;
  const titles = { verified: 'Recovery verified by fresh readings.', partial: 'Only a partial recovery.', failed: 'The problem is still there.', unverified: 'Recovery could not be verified.' };
  const meterFlag = corr?.kind === 'flag';
  return {
    title: meterFlag ? 'The meter was wrong, not the factory.' : titles[status] || 'The engine measured the outcome.',
    body: meterFlag ? `<p>${esc(corr.summary)}</p><p>No machine is serviced and no water was being lost. There is no before/after water measurement for this kind of correction.</p>` : `<p>${esc(plainText(corr?.verdict || snap.status.detail || ''))}</p>`,
    figure: `${ba && ba.unit === 'L/min' && finite(ba.before) && finite(ba.after) ? `<div class="xp-figure"><div class="xp-fig-row"><span>Extra draw before</span><i class="xp-obs" style="--w:100%"></i><b>${num(ba.before, 2)} L/min</b></div><div class="xp-fig-row"><span>After the fix</span><i class="xp-exp" style="--w:${Math.max(0.5, Math.min(100, Math.abs(ba.after) / Math.max(0.01, ba.before) * 100)).toFixed(1)}%"></i><b>${num(ba.after, 2)} ± ${num(ba.afterSd, 2)}</b></div></div>` : ''}
      <dl class="xp-terms"><div><dt>Production</dt><dd>${whole(prod.lotsMovedByFabtrace)} batch${prod.lotsMovedByFabtrace === 1 ? '' : 'es'} moved · ${whole(prod.lateStarts)} late start${prod.lateStarts === 1 ? '' : 's'} · ${whole(prod.missedDeadlines)} missed deadline${prod.missedDeadlines === 1 ? '' : 's'}</dd></div>${finite(ba?.afterSd) ? `<div><dt>Uncertainty</dt><dd>± ${num(ba.afterSd, 2)} L/min remains in the after-measurement.</dd></div>` : ''}</dl>`,
    actions: [{ act: 'judge', label: 'Reveal what was hidden', kind: 'primary' }, { act: 'challenge', label: 'Try a harder scenario', kind: 'ghost' }, ...(snap.clock.done ? [] : [playAction(s, 'Finish the shift')])],
    foot: 'Measured on simulated data. The Judge reveal compares this with the hidden truth.',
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
