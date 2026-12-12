import { EngineClient } from '../engine/client.js';
import { drawProbabilityChart, drawSignalChart, previewSvg, renderFactory as renderFactoryViz } from './v3-viz.js';
import { createEntrance3D, createFactory3D } from './v3-3d.js';
import { createExperience } from './x/experience.js';
import { TERMINAL_PHASES } from './x/stages.js';
import { revealComparison } from './x/reveal.js';
import { createEntrance } from './x/entrance.js';
import { createSplit } from './x/split.js';
import { allocationComparison, allocationPanel, modeLabel, v4EvidenceSection } from './x/v4.js';
import { renderDiscover as renderDiscoverRoute, renderChallenge as renderChallengeRoute, renderValidate as renderValidateRoute } from './x/routes.js';
import { benchmarkRows, comparisonRows, displayValue, frontierMatrix, headerPipe, labelText, percentValue, phaseLabel, phaseTone, recoverySummary, storyProgress, storyPrompt, v3BenchmarkRows, v3PairedLoss, wholeValue } from './v3-model.js';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const finite = value => Number.isFinite(value);
const fmt = (value, digits = 1, suffix = '') => finite(value) ? `${value.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits })}${suffix}` : '—';
const whole = (value, suffix = '') => finite(value) ? `${Math.round(value).toLocaleString()}${suffix}` : '—';
const routeNames = new Set(['entrance', 'investigate', 'evidence', 'method', 'judge', 'discover', 'challenge', 'validate', 'compare']);
const ROUTE_ALIASES = { operate: 'investigate' };
const hashFor = view => view === 'investigate' ? 'operate' : view;
const routeFromHash = () => { const key = ROUTE_ALIASES[location.hash.slice(1)] || location.hash.slice(1); return routeNames.has(key) ? key : 'entrance'; };
const SIMULATION_NOTE = 'All benchmark values are simulations. They are not measurements from an operating semiconductor factory and do not guarantee future site savings.';
const STORE_KEY = 'fabtrace.session.v1';
const ALLOC_KEY = 'fabtrace.allocation';
const storage = { get(key) { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } }, set(key, value) { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: session is simply not restored */ } } };

const state = {
  engine: null, worker: null, topology: null, scenarios: [], policies: [], session: null, snap: null,
  events: [], eventSeqs: new Set(), lastEventSeq: 0, epoch: 0, busy: false, playing: false, playBusy: false, playTimer: null,
  speed: 8, pauseOnDecision: true, standingApproval: false, truthAt: null, judgeKey: '', concludedKey: '', view: routeFromHash(), selectedNode: 'HEADER', truth: null, results: null, comparison: null,
  version: null, allocationModes: [], allocMode: 'v3-rule', allocationComparison: null, evidenceV4: null, evidenceV4Error: null,
  comparePolicy: 'passive', evidenceV2: null, evidenceV3: null, evidenceError: null, lastAction: '', initialized: false, detailMode: storage.get('fabtrace.mode') === 'engineering' ? 'engineering' : 'experience', dim: storage.get('fabtrace.dim') === '2d' ? '2d' : '3d', dim3dUnavailable: false, signalTechnical: false, commands: [], restoring: false,
};

function setRuntime(message, error = false) {
  const element = $('runtimeStatus');
  element.textContent = message || '';
  element.classList.toggle('is-error', error);
}

function showToast(message, tone = 'normal') {
  const element = $('toast');
  element.textContent = message;
  element.dataset.tone = tone;
  element.hidden = false;
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => { element.hidden = true; }, 4500);
}

function clearPlayback() {
  state.playing = false;
  window.clearTimeout(state.playTimer);
  state.playTimer = null;
  state.playBusy = false;
  $('playButton').textContent = 'Play';
  if (state.view === 'investigate' && state.detailMode === 'experience') experience?.render();
}

function setBusy(value) {
  state.busy = value;
  for (const id of ['scenarioButton', 'stepButton', 'nextButton', 'truthButton']) $(id).disabled = value || state.playing;
  $('resetButton').disabled = value;
  $('playButton').disabled = value;
  $('speedSelect').disabled = value;
  $('pauseOnDecision').disabled = value;
  if (state.view === 'investigate' && state.detailMode === 'experience') experience?.render();
}

function resetTransientState() {
  state.snap = null; state.truth = null; state.results = null; state.comparison = null; state.allocationComparison = null; state.lastEventSeq = 0;
  state.events = []; state.eventSeqs = new Set(); state.lastAction = '';
  // Per-session operator state: a standing approval and a revealed truth never carry over to another case or a restart.
  state.standingApproval = false; state.truthAt = null; state.judgeKey = ''; state.concludedKey = '';
  $('truthButton').setAttribute('aria-pressed', 'false'); $('truthLabel').textContent = 'Truth sealed'; $('truthButton').title = 'Hidden fault status. Opens the Judge view; revealing needs a second, explicit click.';
}

async function init() {
  try {
    state.worker = new Worker(new URL('../engine/worker.js', import.meta.url), { type: 'module' });
    state.worker.onerror = event => { setRuntime(`The simulation worker stopped: ${event.message || 'unknown error'}`, true); showToast('The simulation worker stopped. Reload the page to reconnect.', 'error'); };
    state.worker.onmessageerror = () => { setRuntime('The simulation sent an unreadable response.', true); };
    state.engine = new EngineClient(state.worker);
    const version = await state.engine.version();
    if (!String(version).startsWith('2.')) throw new Error(`Unsupported engine contract ${version}`);
    state.version = String(version);
    [state.topology, state.scenarios, state.policies] = await Promise.all([state.engine.getTopology(), state.engine.listScenarios(), state.engine.listPolicies()]);
    // V4 (2.2.0) feature detection: older engines have no allocation modes; the V3 rule then runs as before.
    state.allocationModes = await state.engine.listAllocationModes().catch(() => []);
    const defaultMode = state.allocationModes.find(mode => mode.default)?.id || 'v3-rule';
    const savedMode = storage.get(ALLOC_KEY);
    state.allocMode = state.allocationModes.some(mode => mode.id === savedMode) ? savedMode : defaultMode;
    populateScenarioDialog();
    state.initialized = true;
    $('entranceStatus').innerHTML = '<i></i>Simulation ready';
    if (state.view === 'challenge') renderChallenge();
    if (state.view === 'validate') renderValidate();
    if (state.view === 'compare') split?.enter();
    const saved = storage.get(STORE_KEY);
    const known = saved && state.scenarios.some(item => item.id === saved.scenario);
    if (known && saved.allocation && state.allocationModes.some(mode => mode.id === saved.allocation)) state.allocMode = saved.allocation;
    await startSession(known ? saved.scenario : 'twins', known ? saved : null);
  } catch (error) {
    setRuntime(`Could not start the simulation: ${error.message}`, true);
    $('storyTitle').textContent = 'The simulation could not be reached.';
    $('storySummary').textContent = 'FABTRACE does not replace the engine with mock data. Serve the project over http:// and reload.';
    $('situationPanel').innerHTML = `<div class="empty-state">${esc(error.message)}</div>`;
    $('entranceStatus').innerHTML = '<i></i>Simulation unavailable. Serve over http:// and reload';
    console.error(error);
  }
}

async function startSession(scenarioId, restore = null) {
  const token = ++state.epoch;
  clearPlayback();
  const oldSession = state.session;
  state.session = null;
  resetTransientState();
  setBusy(true);
  setRuntime(`Opening ${scenarioId}…`);
  if (oldSession) await oldSession.close().catch(() => {});
  if (token !== state.epoch) return;
  try {
    const config = { scenario: { preset: scenarioId }, policy: 'active', approval: 'interactive' };
    if (state.allocationModes.length) config.allocation = state.allocMode; // V4: explicit mode, V3 rule by default
    const session = await state.engine.createSession(config);
    if (token !== state.epoch) { await session.close().catch(() => {}); return; }
    state.session = session;
    state.commands = [];
    if (restore?.t > 0) await replaySession(session, restore, token);
    await refresh(token);
    setRuntime(restore?.t > 0 ? `Restored at minute ${state.snap?.clock?.t ?? 0} after reload. Hidden fault re-sealed.` : 'Ready — the controller sees observations, not hidden fault truth.');
    // Stay on the page the visitor is on (a reload on #compare, #judge or #evidence used to jump to Operate).
    if (state.view === 'investigate') setView('investigate', { updateHash: false });
  } catch (error) {
    if (token === state.epoch) { setRuntime(`Could not open this case: ${error.message}`, true); showToast(error.message, 'error'); }
  } finally {
    if (token === state.epoch) setBusy(false);
  }
}

// Refresh-safe sessions: the engine is deterministic for a preset, so replaying the
// operator's own approvals/rejections at the same minutes rebuilds the same state.
async function replaySession(session, saved, token) {
  state.restoring = true;
  setRuntime('Restoring your session after reload…');
  try {
    let t = 0;
    for (const command of saved.commands || []) {
      if (command.t > t) { await session.step(command.t - t, { force: true }); t = command.t; }
      const result = command.cmd === 'approve' ? await session.approve(command.id, { operator: 'Shift lead' }) : await session.reject(command.id, { operator: 'Shift lead' });
      if (token !== state.epoch) return;
      if (result?.ok) state.commands.push(command);
    }
    if (saved.t > t) await session.step(saved.t - t, { force: true });
  } finally { state.restoring = false; }
}

async function setAllocationMode(mode) {
  if (!state.allocationModes.some(item => item.id === mode) || state.busy) return;
  if (mode === state.allocMode && state.snap?.session?.allocation === mode) return;
  state.allocMode = mode;
  storage.set(ALLOC_KEY, mode);
  const id = state.snap?.session?.scenario?.id || 'twins';
  await startSession(id);
  showToast(`${modeLabel(state.allocationModes, mode)}: case restarted at minute 0.`);
  if (state.view === 'challenge') renderChallenge();
}
document.addEventListener('click', event => {
  const button = event.target.closest('[data-alloc-mode]');
  if (button) { event.preventDefault(); setAllocationMode(button.dataset.allocMode); }
});

function saveSession() {
  if (!state.snap || state.restoring) return;
  storage.set(STORE_KEY, { scenario: state.snap.session?.scenario?.id, allocation: state.snap.session?.allocation || null, t: state.snap.clock.t, commands: state.commands });
}

async function refresh(token = state.epoch) {
  if (!state.session || token !== state.epoch) return;
  const snapshot = await state.session.snapshot({ eventsSince: state.lastEventSeq });
  if (token !== state.epoch) return;
  state.snap = snapshot;
  for (const event of snapshot.events || []) {
    if (!state.eventSeqs.has(event.seq)) { state.eventSeqs.add(event.seq); state.events.push(event); }
  }
  state.lastEventSeq = snapshot.lastEventSeq ?? state.lastEventSeq;
  // Once revealed, the judge data follows the live case: the ledger and outcome change as the shift continues.
  if (state.truth && state.truthAt !== snapshot.clock.t) await loadTruth(token);
  if (token !== state.epoch) return;
  saveSession();
  render();
}

async function loadTruth(token = state.epoch) {
  const session = state.session;
  if (!session) return;
  const [truth, results] = await Promise.all([session.revealTruth(), session.results()]);
  if (token !== state.epoch || session !== state.session) return;
  state.truth = truth; state.results = results; state.truthAt = state.snap?.clock?.t ?? null;
}

async function operatorCall(label, action) {
  if (state.busy || !state.session) return null;
  const token = state.epoch;
  setBusy(true); setRuntime(label);
  try {
    const result = await action(state.session, token);
    if (token === state.epoch) await refresh(token);
    return result;
  } catch (error) {
    if (token === state.epoch) { setRuntime(`${label} failed: ${error.message}`, true); showToast(error.message, 'error'); render(); }
    console.error(error);
    return null;
  } finally {
    if (token === state.epoch) setBusy(false);
  }
}

async function doStep() {
  clearPlayback();
  const result = await operatorCall('Advancing one minute…', session => session.step(1, { stopOnDecision: false }));
  if (!result || !state.snap) return;
  if (result.advanced === 0 && state.snap.pendingApproval) setRuntime('Paused — a decision is waiting for the operator.');
  else if (state.snap.clock.done) setRuntime('End of shift.');
  else setRuntime('Ready — the controller sees observations, not hidden fault truth.');
}

async function nextDecision() {
  clearPlayback();
  const result = await operatorCall('Running to the next engine decision…', session => session.runToNextDecision());
  if (!result || !state.snap) return;
  if (state.snap.pendingApproval) setRuntime('Paused — a decision is waiting for the operator.');
  else if (state.snap.clock.done) setRuntime('End of shift.');
  else setRuntime('Ready — the controller sees observations, not hidden fault truth.');
}

// Restart = a brand-new engine session for the same case. startSession bumps the epoch (so every
// in-flight step, timer and callback of the old session is ignored), closes the old session and
// clears all per-session UI state. It also works while another call is still in flight.
async function resetSession() {
  const id = state.snap?.session?.scenario?.id || storage.get(STORE_KEY)?.scenario || 'twins';
  await startSession(id);
  if (state.session) { setView('investigate'); setRuntime('Reset to t = 0 — truth sealed.'); }
}

async function playLoop(token) {
  if (!state.playing || token !== state.epoch || !state.session || state.playBusy) return;
  state.playBusy = true;
  try {
    // Experience Mode is a guided, automatic investigation: it never pauses on internal engine
    // decisions (alarm, "no safe test yet", diagnosis…). It stops only when a person must decide
    // (an approval), when the engine reaches a verdict, or at the end of the shift.
    const guided = state.detailMode === 'experience';
    if (guided && state.standingApproval && state.snap?.pendingApproval) {
      await approveUnderStandingAuthority(token);
      if (token !== state.epoch) return;
    }
    const result = await state.session.step(1, { stopOnDecision: guided ? false : state.pauseOnDecision });
    if (token !== state.epoch) return;
    await refresh(token);
    if (token !== state.epoch) return;
    if (guided && result.stoppedBy === 'approval' && state.standingApproval) {
      state.playBusy = false;
      state.playTimer = window.setTimeout(() => playLoop(token), 0);
      return;
    }
    const concluded = guided && markConcluded();
    if (result.advanced === 0 || result.done || result.stoppedBy === 'approval' || (!guided && state.pauseOnDecision && result.stoppedBy === 'decision') || concluded) {
      clearPlayback();
      setRuntime(result.stoppedBy === 'approval' ? 'Paused — a decision is waiting for the operator.' : result.done ? 'End of shift.' : concluded ? 'Investigation concluded.' : 'Paused on an engine decision.');
      return;
    }
    state.playBusy = false;
    state.playTimer = window.setTimeout(() => playLoop(token), Math.max(40, 1000 / Math.max(1, state.speed)));
  } catch (error) {
    if (token === state.epoch) { clearPlayback(); setRuntime(`Play failed: ${error.message}`, true); showToast(error.message, 'error'); }
  } finally {
    if (!state.playing) state.playBusy = false;
  }
}

// The engine's verdict for an incident (resolved / not enough evidence / no model fits) is shown once
// as the result; the guided run stops there. Returns true the first time a verdict is seen.
function concludedKey() {
  const phase = state.snap?.status?.phase;
  return TERMINAL_PHASES.has(phase) ? `${state.snap?.status?.incident || 0}:${phase}` : '';
}
function markConcluded() {
  const key = concludedKey();
  if (!key || key === state.concludedKey) return false;
  state.concludedKey = key;
  return true;
}

function togglePlay() {
  if (state.busy || !state.session) return;
  if (state.playing) { clearPlayback(); setRuntime('Paused by operator.'); return; }
  state.playing = true; $('playButton').textContent = 'Pause'; experience?.render(); setRuntime(`Playing at ${state.speed} simulation minute${state.speed === 1 ? '' : 's'} per second…`); playLoop(state.epoch);
}

// A standing approval is the operator's own explicit choice on an approval card ("approve this and
// the rest of this investigation"). Later proposals in the same session are then approved through
// the normal engine approve() call, logged with that reason. It is cleared on restart and on every
// scenario switch, and it is never used outside Experience Mode's guided run.
async function approveUnderStandingAuthority(token) {
  const proposal = state.snap?.pendingApproval;
  if (!proposal || !state.standingApproval || !state.session) return;
  const result = await state.session.approve(proposal.id, { operator: 'Shift lead (standing approval)', note: 'Approved under the operator’s standing approval for this investigation.' });
  if (token !== state.epoch) return;
  if (!result?.ok) { state.standingApproval = false; const reasons = result?.reasons?.join(' ') || 'The engine did not accept the decision.'; setRuntime(reasons, true); showToast(reasons, 'error'); return; }
  state.commands.push({ t: state.snap?.clock?.t ?? 0, cmd: 'approve', id: proposal.id });
  state.lastAction = `Approved (standing approval): ${proposal.title}`;
  showToast(`Approved under your standing approval: ${proposal.title}`);
  await refresh(token);
}

async function decideApproval(id, decision, { standing = false } = {}) {
  const proposal = state.snap?.pendingApproval;
  if (!proposal || proposal.id !== id) return;
  const guided = state.detailMode === 'experience';
  const result = await operatorCall(decision === 'approve' ? 'Submitting approval…' : 'Recording rejection…', session => decision === 'approve'
    ? session.approve(id, { operator: 'Shift lead', note: proposal.category === 'experiment' ? 'Approved for evidence gathering.' : 'Approved for corrective action and verification.' })
    : session.reject(id, { operator: 'Shift lead', reason: 'Operator declined this action for the current shift.' }));
  if (!result?.ok) {
    const reasons = result?.reasons?.join(' ') || 'The engine did not accept the decision.';
    setRuntime(reasons, true); showToast(reasons, 'error'); return;
  }
  state.commands.push({ t: state.snap?.clock?.t ?? 0, cmd: decision, id });
  saveSession();
  state.lastAction = decision === 'approve' ? `Approved: ${proposal.title}` : `Declined: ${proposal.title}`;
  if (decision === 'approve' && standing) state.standingApproval = true;
  setRuntime(decision === 'approve' ? 'Approved — execution is separate from proof.' : 'Declined — the engine recorded the operator decision.');
  // Guided run: the decision was the only reason to stop, so carry on automatically.
  // If that decision itself produced the verdict (e.g. a meter flag resolves at once), show the result instead.
  if (guided && !state.playing && !state.snap?.clock?.done && !state.snap?.pendingApproval && !markConcluded()) togglePlay();
}

// Reveal is always an explicit click (Judge button, or "Reveal what was hidden" on the Experience
// result). It reads the CURRENT session's truth and results; both are re-read whenever the clock has
// moved since, so a reveal never shows a previous minute or a previous case.
async function revealTruth({ stay = false } = {}) {
  if (state.playing) { clearPlayback(); setRuntime('Paused for the reveal.'); }
  const token = state.epoch;
  if (!state.truth || state.truthAt !== state.snap?.clock?.t) {
    if (state.busy) return;
    const result = await operatorCall('Revealing the hidden fault…', async (session, callToken) => { await loadTruth(callToken); return state.truth; });
    if (!result || token !== state.epoch) return;
  }
  $('truthButton').setAttribute('aria-pressed', 'true'); const revealedFor = state.snap?.session?.scenario?.name || 'this case'; $('truthLabel').textContent = `Revealed: ${revealedFor}`; $('truthButton').title = `Simulator truth is revealed for "${revealedFor}" only. Starting or restarting a case seals it again.`;
  if (stay) render(); else setView('judge');
}

async function runAllocationComparison() {
  if (!state.truth || !state.session || state.busy || !state.session.compareAllocation) return;
  const result = await operatorCall('Running this case under both allocation modes…', async session => {
    const comparison = await session.compareAllocation();
    state.allocationComparison = comparison;
    return comparison;
  });
  if (result) setRuntime('Allocation comparison ready — simulated, truth-based evaluation.');
}

async function runComparison() {
  if (!state.truth || !state.session || state.busy) return;
  const result = await operatorCall('Replaying paired policies in the worker…', async session => {
    const policies = ['unmonitored', state.comparePolicy, 'conventional'].filter((policy, index, list) => list.indexOf(policy) === index);
    const comparison = await session.compare(policies);
    state.comparison = comparison;
    return comparison;
  });
  if (result) setRuntime('Comparison ready — simulated ground-truth evaluation.');
}

function populateScenarioDialog() {
  const select = $('scenarioSelect');
  select.innerHTML = state.scenarios.map(item => `<option value="${esc(item.id)}">${esc(item.name)} · ${esc(item.category)}</option>`).join('');
  $('scenarioCards').innerHTML = state.scenarios.map(item => `<button type="button" class="scenario-card" data-scenario="${esc(item.id)}"><strong>${esc(item.name)}</strong><small>${esc(item.category)}</small></button>`).join('');
  select.addEventListener('change', () => updateScenarioChoice(select.value));
  $('scenarioCards').addEventListener('click', event => { const card = event.target.closest('[data-scenario]'); if (card) { select.value = card.dataset.scenario; updateScenarioChoice(card.dataset.scenario); } });
  updateScenarioChoice('twins');
}

function updateScenarioChoice(id) {
  const item = state.scenarios.find(scenario => scenario.id === id);
  $('scenarioDescription').textContent = item?.description || '';
  document.querySelectorAll('.scenario-card').forEach(card => card.classList.toggle('is-selected', card.dataset.scenario === id));
}

function openScenarioDialog() {
  if (state.busy || state.playing) return;
  const id = state.snap?.session?.scenario?.id || 'twins';
  $('scenarioSelect').value = id; updateScenarioChoice(id); $('scenarioError').textContent = ''; $('scenarioDialog').showModal();
}

const VALIDATE_VIEWS = new Set(['validate', 'evidence', 'method', 'judge']);
let entrance = null;
let entrance3d = null;
let factory3d = null;
let experience = null;
let split = null;

function setDim(dim) {
  if (dim !== '3d' && dim !== '2d') return;
  if (dim === '3d' && state.dim3dUnavailable) dim = '2d';
  state.dim = dim;
  storage.set('fabtrace.dim', dim);
  applyDim();
  render();
}

function handle3dFallback() {
  if (state.dim3dUnavailable) return;
  state.dim3dUnavailable = true;
  state.dim = '2d';
  applyDim();
  render();
}

function applyDim() {
  const use3d = state.dim === '3d' && !state.dim3dUnavailable;
  document.body.dataset.dim = use3d ? '3d' : '2d';
  document.querySelectorAll('[data-dim-set]').forEach(button => {
    const is3dBtn = button.dataset.dimSet === '3d';
    button.setAttribute('aria-pressed', String(button.dataset.dimSet === (use3d ? '3d' : '2d')));
    if (is3dBtn) {
      button.disabled = state.dim3dUnavailable;
      button.title = state.dim3dUnavailable ? '3D view unavailable (WebGL or offline); using 2D flat view' : 'Switch to interactive 3D Twin';
    }
  });
  const entCanvas = document.querySelector('.ent-canvas');
  const ent3dHost = $('entrance3dHost');
  if (entCanvas && ent3dHost) {
    entCanvas.hidden = use3d;
    ent3dHost.hidden = !use3d;
  }
  const isEntrance = state.view === 'entrance';
  if (isEntrance) {
    if (use3d) { entrance?.pause(); entrance3d?.resume(); }
    else { entrance3d?.pause(); entrance?.resume(); }
  } else {
    entrance?.pause();
    entrance3d?.pause();
  }
  const svg = $('factorySvg');
  const host3d = $('factory3dHost');
  if (svg && host3d) {
    const eng3d = use3d && state.view === 'investigate' && state.detailMode === 'engineering';
    svg.toggleAttribute('hidden', use3d); // SVG elements ignore the .hidden property
    host3d.hidden = !use3d;
    if (eng3d) factory3d?.resume(); else factory3d?.pause();
  }
}

function setView(view, { updateHash = true } = {}) {
  if (!routeNames.has(view)) view = 'entrance';
  const previous = state.view;
  state.view = view;
  const isEntrance = view === 'entrance';
  $('entranceView').hidden = !isEntrance;
  $('appShell').hidden = isEntrance;
  document.body.dataset.view = view;
  if (isEntrance) applyDim(); else { entrance?.pause(); entrance3d?.pause(); }
  document.querySelectorAll('.route-nav .nav-button').forEach(button => {
    const on = button.dataset.view === view || (button.dataset.view === 'validate' && VALIDATE_VIEWS.has(view));
    button.classList.toggle('is-active', on);
    if (on) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  });
  document.querySelectorAll('.validate-nav .nav-button').forEach(button => button.classList.toggle('is-active', button.dataset.view === view));
  document.querySelector('.validate-nav').hidden = !VALIDATE_VIEWS.has(view);
  for (const key of ['investigate', 'evidence', 'method', 'judge', 'discover', 'challenge', 'validate', 'compare']) $(`view-${key}`).hidden = key !== view;
  // With vs Without runs its own two sessions; pause them when leaving, and pause the Operate case while comparing.
  if (previous === 'compare' && view !== 'compare') split?.leave();
  if (view === 'compare') { if (state.playing) clearPlayback(); if (!splitStoryRequested) split?.enter(); splitStoryRequested = false; }
  // The Judge view describes one fixed moment of the case. Keep the case still while it is open,
  // otherwise every simulated minute rebuilt the page (and the Reveal button under the pointer).
  if (VALIDATE_VIEWS.has(view) && state.playing) { clearPlayback(); setRuntime('Paused while the Judge view is open.'); }
  if (view === 'judge') state.judgeKey = '';
  // Real history entries so the browser Back button walks back through the experience.
  if (updateHash && location.hash.slice(1) !== hashFor(view)) history.pushState(null, '', `#${hashFor(view)}`);
  if (view === 'evidence') loadEvidence();
  if (view === 'validate') { loadEvidence(); renderValidate(); }
  if (view === 'discover') renderDiscover();
  if (view === 'challenge') renderChallenge();
  applyMode();
  applyDim();
  if (previous !== view && !isEntrance) { window.scrollTo(0, 0); $('appShell').querySelector('main')?.focus?.({ preventScroll: true }); }
  render();
}

function setMode(mode) {
  if (mode !== 'experience' && mode !== 'engineering') return;
  state.detailMode = mode;
  storage.set('fabtrace.mode', mode);
  applyMode();
  applyDim(); // resume/pause the Engineering 3D twin when switching modes
  render();
}

function applyMode() {
  const engineering = state.detailMode === 'engineering';
  document.body.dataset.mode = state.detailMode;
  $('experienceMode').hidden = engineering;
  $('engineeringMode').hidden = !engineering;
  document.querySelectorAll('[data-mode-set]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.modeSet === state.detailMode)));
}

let splitStoryRequested = false;
function playStory() {
  splitStoryRequested = true;
  setView('compare');
  split?.enter({ story: true });
}

function enterExperience(intent) {
  if (intent === 'entrance') { setView('entrance'); return; }
  if (intent === 'story') { playStory(); return; }
  if (intent === 'operate') { setView('investigate'); return; }
  setView(intent);
}

const routeApi = {
  state: () => state,
  go: intent => enterExperience(intent),
  setView: view => setView(view),
  setMode: mode => setMode(mode),
  launch: async id => { const current = state.snap?.session?.scenario?.id; if (id !== current) await startSession(id); setMode('experience'); setView('investigate'); },
};

function renderDiscover() {
  const root = $('discoverContent');
  if (root && !root.dataset.ready) { renderDiscoverRoute(root, routeApi); root.dataset.ready = '1'; }
}

function renderChallenge() {
  const root = $('challengeContent');
  if (root) renderChallengeRoute(root, routeApi);
}

function renderValidate() {
  const root = $('validateContent');
  if (root) renderValidateRoute(root, routeApi, { v3Rows: v3BenchmarkRows, percentValue });
}

function bindIntentButtons(root) {
  root.querySelectorAll('[data-intent]').forEach(button => button.addEventListener('click', () => enterExperience(button.dataset.intent)));
}

let v4EvidencePromise = null;
function loadEvidenceV4() {
  if (v4EvidencePromise) return v4EvidencePromise;
  v4EvidencePromise = (async () => {
    try {
      const get = async file => { const response = await fetch(file, { cache: 'no-store' }); if (!response.ok) throw new Error(`${file} HTTP ${response.status}`); return response.json(); };
      const [shortage, steptest] = await Promise.all([get('evidence/evidence-v4-shortage.json'), get('evidence/evidence-v4-steptest.json')]);
      state.evidenceV4 = { shortage, steptest };
    } catch (error) { state.evidenceV4Error = error.message; }
    if (state.view === 'evidence') renderEvidence();
  })();
  return v4EvidencePromise;
}

async function loadEvidence() {
  loadEvidenceV4();
  if ((state.evidenceV2 && state.evidenceV3) || state.evidenceError) { renderEvidence(); return; }
  try {
    const [v2Response, v3Response] = await Promise.all([
      fetch('app/data/evidence.json', { cache: 'no-store' }),
      fetch('evidence/evidence-v3.json', { cache: 'no-store' }),
    ]);
    if (!v2Response.ok) throw new Error(`V2 evidence HTTP ${v2Response.status}`);
    if (!v3Response.ok) throw new Error(`V3 evidence HTTP ${v3Response.status}`);
    [state.evidenceV2, state.evidenceV3] = await Promise.all([v2Response.json(), v3Response.json()]);
  }
  catch (error) { state.evidenceError = error.message; }
  renderEvidence();
  renderValidate();
  const active = state.evidenceV3?.sets?.['fresh-stress']?.summary?.per?.active;
  const detectionNote = document.querySelector('.benchmark-notes .system-cell small');
  if (active && detectionNote) detectionNote.textContent = `${whole(active.detected)} / ${whole(active.faulty)} faulted runs raised a signal`;
}

function render() {
  if (!state.snap) return;
  const snapshot = state.snap;
  if (state.view === 'investigate' && state.detailMode === 'experience') { experience?.render(); return; }
  if (state.view !== 'investigate') { if (state.view === 'evidence') renderEvidence(); if (state.view === 'method') renderMethod(); if (state.view === 'judge') renderJudge(); if (state.view === 'validate') renderValidate(); return; }
  $('scenarioName').textContent = snapshot.session?.scenario?.name || 'Unknown case'; $('clock').textContent = String(snapshot.clock.t).padStart(3, '0'); $('horizon').textContent = snapshot.clock.horizon;
  renderStory(snapshot); renderGuidedLens(snapshot); renderFactory(snapshot); renderSituation(snapshot); renderAction(snapshot); renderCauses(snapshot); renderMetrics(snapshot); renderSelected(snapshot); renderAllocation(snapshot); renderTechnical(snapshot); renderSignatureStage(snapshot); renderEvents();
  window.requestAnimationFrame(() => { drawSignalChart($('signalChart'), snapshot, { events: state.events, technical: state.signalTechnical }); drawProbabilityChart($('probabilityChart'), snapshot); });
  if (state.view === 'evidence') {
    renderEvidence();
    const active = state.evidenceV3?.sets?.['fresh-stress']?.summary?.per?.active;
    const detectionNote = document.querySelector('.benchmark-notes .system-cell small');
    if (active && detectionNote) detectionNote.textContent = `${whole(active.detected)} / ${whole(active.faulty)} faulted runs raised a signal`;
  }
  if (state.view === 'method') renderMethod();
  if (state.view === 'judge') renderJudge();
}

function renderGuidedLens(snapshot) {
  const root = $('guidedLens');
  if (!root) return;
  const pipe = headerPipe(snapshot);
  const phase = snapshot.status?.phase;
  const abnormal = finite(pipe.unexplainedLpm) && pipe.unexplainedLpm > 0.05;
  const investigation = snapshot.investigation;
  const pair = (investigation?.ambiguity || []).find(item => item.indistinguishable);
  const hasDecision = Boolean(snapshot.pendingApproval);
  const title = hasDecision ? 'Your decision is part of the measurement.' : abnormal ? 'FABTRACE has found a difference. It has not guessed the machine.' : phase === 'resolved' ? 'The engine has measured what happened after the action.' : 'Start with the shared meter, then follow the evidence.';
  const detail = hasDecision ? 'Read the consequence summary at right. Approving starts an engine action; it is never proof that the action succeeded.' : abnormal ? `M1 is ${fmt(pipe.measuredLpm, 1, ' L/min')} against ${fmt(pipe.expectedLpm, 1, ' L/min')} expected. That gap is a signal to investigate, not a confirmed leak.` : phase === 'resolved' ? 'Recovery is a separate verdict based on fresh observations. Open Engineering for the full audit trail.' : 'The factory below is live. Click a tank, zone or tool to see its current engine state; then run to the first change.';
  const uncertainty = pair ? `Still uncertain: ${pair.a} and ${pair.b} predict too similarly at the shared meter.` : abnormal && investigation?.hypotheses?.length ? 'Possible causes are now ranked by the engine. Confidence is not certainty.' : 'No hidden fault is shown before the public observations support an investigation.';
  root.innerHTML = `<div class="guided-lens-copy"><span class="eyebrow">WHAT TO NOTICE</span><h2>${esc(title)}</h2><p>${esc(detail)}</p></div><div class="guided-lens-next"><span class="eyebrow">WHAT REMAINS OPEN</span><strong>${esc(uncertainty)}</strong><small>All values come from the live simulation snapshot.</small></div>`;
}

function experimentRationale(proposal) {
  const text = proposal?.summary || '';
  const separation = text.match(/differ by\s+([\d.]+)σ\s+without.*?([\d.]+)σ\s+with/i);
  const gain = text.match(/information gain\s+([\d.]+)\s+nats/i);
  return {
    text,
    separationWithoutSigma: separation ? Number(separation[1]) : undefined,
    separationWithSigma: separation ? Number(separation[2]) : undefined,
    expectedInfoGainNats: gain ? Number(gain[1]) : undefined,
    waterLitres: proposal?.consequences?.waterLitres,
  };
}

function renderSignatureStage(snapshot) {
  const root = $('signatureStage');
  if (!root) return;
  const proposal = snapshot.pendingApproval?.category === 'experiment' ? snapshot.pendingApproval : null;
  const experiment = (snapshot.experiments || []).at(-1);
  const source = proposal?.experiment ? { plan: proposal.experiment, rationale: experimentRationale(proposal), preview: null } : experiment;
  if (!source) { root.hidden = true; root.innerHTML = ''; return; }
  const rationale = source.rationale || {};
  const before = rationale.separationWithoutSigma;
  const after = rationale.separationWithSigma;
  const description = source.plan?.description || source.plan?.kind || 'Engine-selected diagnostic test';
  root.hidden = false;
  root.innerHTML = `<div class="signature-heading"><div><span class="eyebrow">SIGNATURE IDEA / SCHEDULE AS A SENSOR</span><h2>Change the work slightly to learn where the water went.</h2></div><p>This is not a repair. The engine uses a permitted production change to make competing explanations predict different shared-meter readings.</p></div><div class="signature-grid"><div class="signature-explanation"><strong>${esc(description)}</strong><span>${esc(source.plan?.lot || 'engine-selected lot')} · ${esc(source.plan?.tool || 'affected tool')} · ${finite(source.plan?.fromMinute) ? `t=${whole(source.plan.fromMinute)}` : 'scheduled window'}${finite(source.plan?.toMinute) ? ` → t=${whole(source.plan.toMinute)}` : ''}</span>${finite(before) || finite(after) ? `<div class="separation-readout"><div><small>before the change</small><b>${fmt(before, 1, ' σ')}</b><span>predictions overlap</span></div><div class="separation-arrow">→</div><div><small>after the change</small><b>${fmt(after, 1, ' σ')}</b><span>engine checks the separation</span></div></div>` : '<p class="small-copy">The current engine proposal does not provide a numeric separation preview yet.</p>'}</div>${experiment?.preview ? `<div class="signature-preview">${previewSvg(experiment)}</div>` : '<div class="signature-preview signature-empty"><span class="eyebrow">PREVIEW</span><strong>Approval keeps the experiment operator-controlled.</strong><small>The engine will expose observations only after the approved schedule change runs.</small></div>'}</div>`;
}

function renderStory(snapshot) {
  const progress = storyProgress(snapshot, state.events);
  $('storyProgress').innerHTML = progress.map(step => `<div class="progress-step ${step.active ? 'is-active' : ''} ${step.complete ? 'is-complete' : ''} ${step.reached ? 'is-reached' : ''}"><span>${esc(step.label)}</span><small>${step.complete ? 'done' : step.active ? 'now' : 'ahead'}</small></div>`).join('');
  $('storySummary').textContent = storyPrompt(snapshot);
  const pending = snapshot.pendingApproval;
  $('nextPrompt').textContent = pending ? 'Review the highlighted operator decision.' : snapshot.clock.done ? 'The shift is complete. Review the measured outcome.' : storyPrompt(snapshot);
  $('nextPromptButton').textContent = pending ? 'Review decision' : snapshot.clock.done ? 'Open Judge view' : snapshot.clock.t > 0 ? 'Next decision' : 'Run to first change';
  $('nextPromptButton').onclick = pending ? () => { $('actionPanel').scrollIntoView({ behavior: 'smooth', block: 'center' }); } : snapshot.clock.done ? () => setView('judge') : nextDecision;
}

function renderFactory(snapshot) {
  renderFactoryViz($('factorySvg'), { topology: state.topology, snapshot, selectedNode: state.selectedNode, onSelect: id => { state.selectedNode = id; render(); } });
  const inv = snapshot?.investigation || {};
  const marks = {};
  for (const id of inv.credibleSet || []) marks[id] = 'suspect';
  if (inv.diagnosis) marks[inv.diagnosis.location?.id || inv.diagnosis.hypothesis] = 'identified';
  const pipe = headerPipe(snapshot);
  factory3d?.update(snapshot, { marks, meterAlert: finite(pipe.unexplainedLpm) && pipe.unexplainedLpm > 0.5 });
}

function friendlyHeadline(snapshot) {
  const phase = snapshot.status?.phase;
  if (snapshot.pendingApproval) return 'A decision is waiting for you.';
  if (phase === 'monitoring') return snapshot.clock.t > 0 ? 'No alarm so far. The meter is within the expected range.' : 'The shift has not started. No readings yet.';
  if (phase === 'investigating') return 'Something is using more water than expected.';
  if (phase === 'experimenting') return 'A small schedule change is separating the possible causes.';
  if (phase === 'correcting' || phase === 'mitigating') return 'The approved fix is running.';
  if (phase === 'verifying') return 'Did the fix work? Fresh readings are checking.';
  if (phase === 'resolved') return 'The engine has measured the outcome.';
  if (phase === 'correction-deferred') return 'Maintenance is deferred until the evidence or water balance justifies it.';
  if (phase === 'insufficient-evidence' || phase === 'no-model-fits') return 'There is not enough evidence for a safe equipment action.';
  if (phase === 'correction-declined') return 'The fix was declined; the investigation stays open.';
  return snapshot.status?.headline || phaseLabel(phase);
}

function renderSituation(snapshot) {
  const tone = phaseTone(snapshot.status?.phase);
  const confidence = snapshot.status?.confidence || 'none';
  const incident = snapshot.status?.incident ? `Incident ${snapshot.status.incident}` : 'No active incident';
  $('situationPanel').innerHTML = `<span class="phase-chip" data-tone="${tone}">${esc(phaseLabel(snapshot.status?.phase))}</span><h2>${esc(friendlyHeadline(snapshot))}</h2><p>${esc(snapshot.pendingApproval ? 'The engine has paused so an operator can decide. Approval starts an action; it does not prove the result.' : snapshot.status?.detail || 'The controller is comparing the live reading with the production plan.')}</p><div class="confidence-line"><b>${esc(confidence)} confidence</b><span>·</span><span>${esc(incident)}</span></div>`;
}

function assessmentMarkup(assessment) {
  if (!assessment) return '';
  const actNow = assessment.option === 'act-now';
  const economics = assessment.economics;
  const recommendation = actNow ? 'Act now' : labelText(assessment.option || 'defer');
  const waterSaved = finite(assessment.expectedWaterSavedL) ? `${fmt(assessment.expectedWaterSavedL, 0, ' L')} expected saved` : 'no quantified saving';
  const waterLow = finite(assessment.expectedWaterSavedLowL) ? `${fmt(assessment.expectedWaterSavedLowL, 0, ' L')} cautious floor` : 'no cautious floor';
  return `<div class="assessment-box" data-tone="${actNow ? 'safe' : 'warn'}"><strong>Engine recommendation: ${esc(recommendation)}</strong><p>${esc(assessment.reason || 'The engine did not provide a decision explanation.')}</p><div class="mini-facts"><span><b>${esc(waterSaved)}</b>water balance</span><span><b>${esc(waterLow)}</b>cautious estimate</span><span><b>${fmt(assessment.interventionWaterL, 0, ' L')}</b>action water</span><span><b>${fmt(assessment.delayMinutes, 0, ' min')}</b>delay</span></div>${economics ? `<p class="small-copy">${esc(economics.status || 'Economics are illustrative only.')}. Break-even water price: ${fmt(economics.breakEvenWaterCostPerM3, 1, ' USD/m³')}. ${esc(economics.note || '')}</p>` : ''}</div>`;
}

function approvalMarkup(proposal) {
  const diagnostic = proposal.category === 'experiment';
  const consequences = proposal.consequences || {};
  const actionList = (proposal.actions || []).map(action => `<li>${esc(action.text || action.type)}</li>`).join('');
  const reasons = (proposal.reasons || []).map(reason => `<li>${esc(reason)}</li>`).join('');
  const expires = finite(proposal.expiresAt) ? `expires at t=${proposal.expiresAt}` : 'no expiry supplied';
  const plan = proposal.experiment;
  const planMarkup = diagnostic && plan ? `<div class="schedule-instrument"><div class="eyebrow">SCHEDULE AS A SENSOR</div><p>This permitted schedule change is a test: it changes what the two possible causes predict at the shared meter. It is evidence gathering, not a repair.</p><div class="schedule-track"><span class="schedule-time">${esc(plan.lot || 'lot')} · ${esc(plan.tool || 'tool')} · ${whole(plan.fromMinute, ' min')} → ${whole(plan.toMinute, ' min')}</span><span class="schedule-new">${esc(plan.description || 'engine-selected schedule change')}</span></div>${finite(plan.deadline) ? `<small>Engine deadline: ${whole(plan.deadline, ' min')} · production constraints remain active</small>` : ''}</div>` : diagnostic ? '<div class="schedule-instrument"><div class="eyebrow">SCHEDULE AS A SENSOR</div><p>The engine has selected a permitted production change. Its prediction preview appears when the test starts; no unobserved signal is shown here.</p></div>' : '<p class="plain-action">The engine has enough evidence to recommend this fix. Approval starts the action; it does not prove recovery.</p>';
  return `<div class="action-card" data-category="${esc(proposal.category)}"><div class="action-kicker">YOUR DECISION · ${diagnostic ? 'diagnostic test' : 'recommended fix'}</div><h3>${esc(proposal.title)}</h3><p>${esc(proposal.summary)}</p>${planMarkup}${assessmentMarkup(proposal.assessment)}<div class="consequence-row"><span><b>${whole(consequences.delayMinutes, ' min')}</b>delay</span><span><b>${whole(consequences.waterLitres, ' L')}</b>extra water</span><span><b>${esc((consequences.lotsAffected || []).join(', ') || 'none')}</b>lots</span><span><b>${esc((consequences.equipment || []).join(', ') || 'none')}</b>equipment</span></div><div class="action-buttons"><button class="approve" type="button" data-approve="${esc(proposal.id)}">${diagnostic ? 'Approve test' : 'Approve fix'}</button><button class="reject" type="button" data-reject="${esc(proposal.id)}">Decline</button></div><details class="action-tech"><summary>Why this is safe · ${esc(expires)}</summary><p>${esc(consequences.production || 'The engine supplied no production note.')}</p>${actionList ? `<strong>Engine actions</strong><ul>${actionList}</ul>` : ''}${reasons ? `<strong>Engine reasons</strong><ul>${reasons}</ul>` : ''}</details></div>`;
}

function renderAction(snapshot) {
  const root = $('actionPanel');
  const pending = snapshot.pendingApproval;
  root.closest('.command-panel')?.classList.toggle('has-pending-decision', Boolean(pending));
  if (pending) {
    root.innerHTML = approvalMarkup(pending);
    root.querySelector('[data-approve]')?.addEventListener('click', () => decideApproval(pending.id, 'approve'));
    root.querySelector('[data-reject]')?.addEventListener('click', () => decideApproval(pending.id, 'reject'));
    return;
  }
  const correction = recoverySummary(snapshot);
  const activeCorrection = correction && ['scheduled', 'executing', 'verifying', 'mitigating', 'avoiding'].includes(correction.status);
  if (activeCorrection) {
    root.innerHTML = `<div class="action-kicker">ACTION STATUS</div><div class="action-card"><h3>${esc(correction.summary || `${correction.kind} · ${correction.target}`)}</h3><p>The engine says this action is <strong>${esc(labelText(correction.status))}</strong>. Approval and execution are complete; verification is still separate.</p><div class="consequence-row"><span><b>${esc(labelText(correction.status))}</b>state</span><span><b>${whole(correction.beforeAfter?.before, ' L/min')}</b>before</span><span><b>${whole(correction.beforeAfter?.after, ' L/min')}</b>after so far</span></div></div>`;
    return;
  }
  const completedCorrection = correction && ['verified', 'partial', 'failed', 'unverified', 'declined'].includes(correction.status);
  if (completedCorrection) {
    const verification = correction.verification || {};
    const verdict = correction.status === 'verified' ? 'The engine verified the repair from fresh readings.' : correction.status === 'failed' ? 'The engine found that the problem remained after the action.' : correction.status === 'partial' ? 'The engine found a partial recovery and kept the incident open.' : correction.status === 'unverified' ? 'The engine could not collect enough post-action evidence to verify the result.' : 'The correction was declined; no success is implied.';
    root.innerHTML = `<div class="action-kicker">RECOVERY OUTCOME</div><div class="action-card" data-category="recovery"><h3>${esc(correction.summary || `${correction.kind} · ${correction.target}`)}</h3><p>${esc(verdict)}</p><div class="consequence-row"><span><b>${esc(labelText(correction.status))}</b>verdict</span><span><b>${whole(correction.beforeAfter?.before, ' L/min')}</b>before</span><span><b>${whole(correction.beforeAfter?.after, ' L/min')}</b>after</span><span><b>${whole(verification.readings, '')}</b>readings</span></div>${verification.reason ? `<p class="small-copy">Why: ${esc(verification.reason)}</p>` : ''}${finite(verification.minutesObserved) ? `<p class="small-copy">Observed ${whole(verification.minutesObserved, ' min')} of a planned ${whole(verification.plannedMinutes, ' min')} verification window.</p>` : ''}</div>`;
    return;
  }
  if (snapshot.status?.phase === 'correction-deferred') {
    root.innerHTML = `<div class="action-kicker">DECISION STATUS</div><div class="no-action">The engine deferred maintenance. The investigation remains open because the available evidence or water balance did not justify acting yet.</div>`;
    return;
  }
  const experiment = (snapshot.experiments || []).at(-1);
  if (experiment) {
    const outcome = experiment.outcome;
    root.innerHTML = `<div class="action-kicker">TEST STATUS</div><div class="experiment-box"><h3>${esc(experiment.plan?.description || 'Engine test')}</h3><p>${esc(outcome?.summary || (experiment.status === 'running' ? 'The engine is collecting the new readings.' : 'The engine has recorded the test result.'))}</p><p class="plain-action">The schedule change is being used as a measurement instrument. A separated prediction gives the shared meter more useful evidence; it does not itself identify a hidden fault.</p><div class="mini-facts"><span><b>${esc(labelText(outcome?.verdict || experiment.status))}</b>result</span><span><b>${fmt(experiment.rationale?.separationWithSigma, 1)} σ</b>separation after change</span><span><b>${fmt(experiment.rationale?.waterLitres, 0)} L</b>water used</span></div>${experiment.preview ? previewSvg(experiment) : ''}</div>`;
    return;
  }
  if (snapshot.status?.phase === 'resolved' || snapshot.status?.phase === 'insufficient-evidence' || snapshot.status?.phase === 'no-model-fits') {
    const verdict = snapshot.status.phase === 'resolved' ? 'The engine measured the post-action signal and closed the incident.' : 'The engine did not have enough evidence to justify a corrective action.';
    root.innerHTML = `<div class="action-kicker">MEASURED OUTCOME</div><div class="no-action">${esc(verdict)} <button class="inline-link" type="button" data-view-link="judge">Open Judge view</button></div>`;
    root.querySelector('[data-view-link]')?.addEventListener('click', () => setView('judge'));
    return;
  }
  root.innerHTML = `<div class="action-kicker">OPERATOR RAIL</div><div class="no-action">No decision is waiting. Advance only when you are ready to let the engine observe another minute.</div>`;
}

function renderCauses(snapshot) {
  const investigation = snapshot.investigation;
  if (!investigation?.active || !investigation.hypotheses?.length) {
    $('possibleCauses').innerHTML = `<div class="eyebrow">POSSIBLE CAUSES</div><h3>No possible cause is open yet.</h3><p class="cause-note">A difference between measured and expected water is evidence of a problem, not proof of a particular machine.</p>`;
    return;
  }
  const rows = investigation.hypotheses.slice(0, 5);
  const pair = (investigation.ambiguity || []).find(item => item.indistinguishable);
  const diagnosis = investigation.diagnosis;
  const heldEvent = [...state.events].reverse().find(event => event.type === 'diagnosis.held');
  const identifiedEvent = [...state.events].reverse().find(event => event.type === 'diagnosis.identified');
  const held = heldEvent && (!identifiedEvent || heldEvent.seq > identifiedEvent.seq);
  const statusLine = diagnosis ? held ? 'Leading possible cause — not yet confirmed.' : identifiedEvent ? 'Identified cause — the engine has enough evidence to propose an action.' : 'Leading possible cause — confidence is still being built.' : 'Possible causes are still competing.';
  const pattern = diagnosis?.profile === 'intermittent' && diagnosis.intermittent ? `Intermittent pattern: about ${fmt(diagnosis.intermittent.rateWhenOn, 1, ' L/min')} while on, ${percentValue(diagnosis.intermittent.dutyCycle)} of the time, ${esc(diagnosis.intermittent.episodes ?? '—')} episodes.` : '';
  const intervention = diagnosis?.intervention;
  $('possibleCauses').innerHTML = `<div class="eyebrow">POSSIBLE CAUSES</div><h3>${investigation.credibleSet?.length || 0} in the credible set</h3><p class="cause-status">${esc(statusLine)}</p>${rows.map((item, index) => `<div class="cause-row ${index === 0 ? 'leading' : ''} ${item.inCredibleSet ? '' : 'dim'}"><span class="cause-id">${esc(item.id)}</span><span class="cause-label" title="${esc(item.label)}">${esc(item.label)}</span><span class="cause-p">${percentValue(item.probability)}</span><span class="cause-bar"><i style="width:${Math.max(0, Math.min(100, (item.probability || 0) * 100))}%"></i></span></div>`).join('')}${pair ? `<p class="cause-note"><strong>${esc(pair.a)} and ${esc(pair.b)} still look alike.</strong> The shared meter needs a permitted test to separate them.</p>` : `<p class="cause-note">Confidence comes from the engine’s observations; it is not hidden fault truth.</p>`}${pattern ? `<p class="cause-note"><strong>Pattern from the engine:</strong> ${esc(pattern)}</p>` : ''}${intervention ? `<p class="cause-note"><strong>Sufficient evidence to act:</strong> ${esc(intervention.option === 'act-now' ? 'act now' : labelText(intervention.option))}. ${esc(intervention.reason)}</p>` : ''}`;
}

function renderMetrics(snapshot) {
  const pipe = headerPipe(snapshot); const water = snapshot.water || {};
  $('waterMetrics').innerHTML = `<div class="water-metric"><span>Meter measured</span><strong>${fmt(pipe.measuredLpm, 1, ' L/min')}</strong><small>${esc(pipe.basis || 'M1')}</small></div><div class="water-metric"><span>Plan expected</span><strong>${fmt(pipe.expectedLpm, 1, ' L/min')}</strong><small>schedule + calibration</small></div><div class="water-metric"><span>Unexplained now</span><strong class="accent">${fmt(pipe.unexplainedLpm, 1, ' L/min')}</strong><small>not a diagnosis</small></div><div class="water-metric"><span>Estimated volume</span><strong>${whole(water.unexplainedVolumeL, ' L')}</strong><small>${whole(water.validMinutes, ' valid min')} · ${esc(water.basis || 'engine estimate')}</small></div>`;
  const lot = snapshot.sensorHealth?.lotVariability;
  const lotNote = lot ? ` · lot-to-lot spread ≈ ${percentValue(lot.relativeSd)} from ${whole(lot.lotsMeasured)} lots` : '';
  $('signalBasis').textContent = `${pipe.basis || 'M1'} · ${snapshot.plant?.allocation?.upwLimited ? 'ultrapure water limited' : 'ultrapure water available'} · null readings stay visible as gaps${lotNote}`;
}

function renderSelected(snapshot) {
  const id = state.selectedNode; const tool = snapshot.plant?.tools?.find(item => item.id === id); const zone = snapshot.plant?.zones?.find(item => item.id === id); const tank = snapshot.plant?.tanks?.find(item => item.id === id); const pipe = id === 'HEADER' ? headerPipe(snapshot) : null;
  if (!id) { $('selectedEquipment').innerHTML = ''; return; }
  let detail = 'This equipment is part of the engine topology.'; let value = '';
  if (tool) { value = `${tool.state} · ${fmt(tool.expectedDrawLpm, 1, ' L/min')} model draw`; detail = `Lot ${tool.lot || 'none'} · ${tool.recipe || 'idle'} · ${tool.phase || 'idle'}; attention ${percentValue(tool.suspicion)}.`; }
  else if (zone) { value = `${fmt(zone.pressureBar, 2, ' bar')} · ${zone.state}`; detail = zone.isolatable ? 'Isolation is permitted only when the engine says the zone is safe to test.' : 'This zone shares the recirculation header and cannot be isolated.'; }
  else if (pipe) { value = `${fmt(pipe.measuredLpm, 1, ' L/min')} measured · ${fmt(pipe.expectedLpm, 1, ' L/min')} expected`; detail = `Basis: ${pipe.basis || 'M1'}. Per-tool flow is an engine estimate, not an individual sensor.`; }
  else if (tank) { value = `${whole(tank.levelL, ' L')} of ${whole(tank.capacityL, ' L')}`; detail = `${tank.grade || 'water'} storage. Levels come from the live plant snapshot.`; }
  $('selectedEquipment').innerHTML = `<div class="selected-strip-inner"><span class="eyebrow">SELECTED</span><strong>${esc(id === 'RECLAIM_TANK' ? 'RECLAIM TANK' : id)}</strong><span class="selected-state">${esc(value)}</span><span>${esc(detail)}</span></div>`;
}

function renderAllocation(snapshot) {
  const root = $('allocationRibbon');
  if (!root) return;
  const plant = snapshot.plant || {};
  const allocation = plant.allocation || {};
  const supply = plant.supply || {};
  const tanks = plant.tanks || [];
  const upwTank = tanks.find(tank => tank.id === 'UPW_TANK');
  const reclaimTank = tanks.find(tank => tank.id === 'RECLAIM_TANK');
  const status = allocation.upwLimited ? 'process-grade supply is limited' : 'process-grade supply is available';
  root.innerHTML = `<div class="allocation-intro"><div><span class="eyebrow">LIVE WATER ALLOCATION</span><strong>${esc(status)}</strong><small>Engine allocation only · reclaim is utility-grade and cannot silently replace ultrapure water.</small></div><span class="allocation-boundary">process-grade boundary protected</span></div><div class="allocation-flow"><span class="allocation-node fresh"><b>${fmt(supply.freshAllowanceLpm, 1, ' L/min')}</b><small>fresh allowance</small></span><i class="allocation-arrow">→</i><span class="allocation-node upw"><b>${whole(upwTank?.levelL, ' L')}</b><small>ultrapure tank</small></span><i class="allocation-arrow">→</i><span class="allocation-node demand"><b>${fmt(allocation.upwProductionLpm, 1, ' L/min')}</b><small>process draw</small></span><i class="allocation-arrow">→</i><span class="allocation-node reclaim"><b>${whole(reclaimTank?.levelL, ' L')}</b><small>reclaim tank</small></span><i class="allocation-arrow">→</i><span class="allocation-node utility"><b>${fmt(allocation.utilityFromReclaimLpm, 1, ' L/min')}</b><small>utility coverage</small></span></div><div class="allocation-foot"><span>${fmt(allocation.utilityFromFreshLpm, 1, ' L/min')} utility from fresh water</span><span>${fmt(allocation.utilityShortLpm, 1, ' L/min')} utility shortfall</span><span>${fmt(allocation.productionCapLpm, 1, ' L/min')} production cap</span></div>`;
  root.insertAdjacentHTML('beforeend', allocationPanel(snapshot, { modes: state.allocationModes, current: snapshot.session?.allocation || state.allocMode }));
}

function renderTechnical(snapshot) {
  const investigation = snapshot.investigation || {}; const hypotheses = investigation.hypotheses || [];
  $('hypothesisDetail').innerHTML = `${hypotheses.length ? `<p class="technical-copy">The engine keeps several explanations alive until the evidence separates them. A high probability is confidence, not a direct sensor reading. The credible set is the short list still plausible enough to consider; σ (sigma) describes separation in standard-deviation units, not certainty.</p><table class="detail-table"><thead><tr><th>Possible cause</th><th>Confidence</th><th>Model size</th><th>Credible</th></tr></thead><tbody>${hypotheses.map(item => `<tr><td><strong>${esc(item.id)}</strong> · ${esc(item.label)}</td><td>${percentValue(item.probability)}</td><td>${item.magnitude ? `${fmt(item.magnitude.mean, 2)} ± ${fmt(item.magnitude.sd, 2)} ${esc(item.magnitude.unit || '')}` : '—'}</td><td>${item.inCredibleSet ? 'yes' : 'outside set'}</td></tr>`).join('')}</tbody></table>${investigation.ambiguity?.length ? `<div class="ambiguity-box"><strong>What the meter cannot tell yet:</strong> ${investigation.ambiguity.filter(item => item.indistinguishable).map(item => `${esc(item.a)} ↔ ${esc(item.b)} (${fmt(item.separationSigma, 1)} σ apart)`).join('; ') || 'no indistinguishable pair in this window'}.</div>` : ''}` : '<p class="technical-copy">The engine is still building a normal-operation baseline. No suspected cause is shown before the evidence supports an investigation.</p>'}<canvas id="probabilityChart" class="probability-chart" aria-label="Confidence over time"></canvas>`;
  const proposal = snapshot.pendingApproval?.category === 'experiment' ? snapshot.pendingApproval : null; const experiment = (snapshot.experiments || []).at(-1);
  const source = proposal?.experiment ? { plan: proposal.experiment, rationale: experimentRationale(proposal), preview: null } : experiment;
  $('experimentDetail').innerHTML = source ? `<div class="experiment-box"><div class="eyebrow">TEST TO FIND THE PROBLEM</div><h3>${esc(source.plan?.description || source.plan?.kind || 'Engine-selected test')}</h3><p>${esc(source.rationale?.text || source.rationale || 'The engine selected this action because it changes what the possible causes predict.')}</p>${source.rationale?.what ? `<p><strong>What changes:</strong> ${esc(source.rationale.what)}</p>` : ''}<div class="mini-facts"><span><b>${fmt(source.rationale?.separationWithoutSigma, 1)} σ</b>without change</span><span><b>${fmt(source.rationale?.separationWithSigma, 1)} σ</b>with change</span><span><b>${fmt(source.rationale?.expectedInfoGainNats, 3)}</b>information gain</span><span><b>${fmt(source.rationale?.waterLitres, 0, ' L')}</b>water</span></div>${experiment ? previewSvg(experiment) : '<p class="small-copy">The preview appears after the engine starts the approved test.</p>'}</div>` : '<p class="technical-copy">When ordinary monitoring cannot distinguish two causes, FABTRACE can propose a small permitted production change. The test is shown only when the engine returns one.</p>';
  if (source) {
    const note = document.createElement('p');
    note.className = 'technical-copy';
    note.textContent = 'Before the approved change, the possible causes predict overlapping shared-meter signals. After the change, the engine checks whether the predicted patterns separate enough to make a safer diagnosis. Information gain is the engine measure of uncertainty removed; it is not a success guarantee.';
    $('experimentDetail').querySelector('.mini-facts')?.before(note);
  }
  const allocation = snapshot.plant?.allocation || {}; const supply = snapshot.plant?.supply || {}; const tanks = snapshot.plant?.tanks || []; const production = snapshot.production || {}; const health = snapshot.sensorHealth || {};
  $('plantDetail').innerHTML = `<div class="system-grid">${tanks.map(tank => `<div class="system-cell"><strong>${whole(tank.levelL, ' L')}</strong><span>${esc(tank.id === 'UPW_TANK' ? 'Ultrapure water tank' : 'Reclaim tank')}</span><small>${esc(tank.grade || '')} · capacity ${whole(tank.capacityL, ' L')}</small></div>`).join('')}<div class="system-cell"><strong>${fmt(supply.freshAllowanceLpm, 1, ' L/min')}</strong><span>Fresh-water allowance</span><small>${supply.restricted ? 'restricted · protective holds may appear' : 'nominal supply'}</small></div><div class="system-cell"><strong>${fmt(allocation.utilityShortLpm, 1, ' L/min')}</strong><span>Utility shortfall</span><small>${fmt(allocation.utilityFromReclaimLpm, 1, ' L/min')} from reclaim</small></div><div class="system-cell"><strong>${whole(production.lotsDone)} / ${whole(production.lotsTotal)}</strong><span>Lots complete</span><small>${whole(production.lotsHeld)} held · ${whole(production.lotsScrapped)} scrapped</small></div><div class="system-cell"><strong>${whole(health.dropouts)} / ${whole(health.outliersRejected)}</strong><span>Dropouts / rejected spikes</span><small>${health.meterFlagged ? 'M1 flagged and corrected' : 'M1 not flagged'}</small></div></div>`;
}

function renderEvents() {
  const events = state.events.slice(-30).reverse(); $('eventCount').textContent = `${state.events.length} event${state.events.length === 1 ? '' : 's'}`;
  $('eventDetail').innerHTML = events.length ? `<ol class="event-list">${events.map(event => `<li><span class="event-time">${String(event.t).padStart(3, '0')}</span><i class="event-mark ${esc(event.severity)}"></i><div><div class="event-title">${esc(event.title)}</div><div class="event-text">${esc(event.text)}</div></div></li>`).join('')}</ol>` : '<div class="empty-state">No decision events yet. Advance the simulation to let the controller observe the plant.</div>';
}

function drawLossChart(canvas, comparison, policy) {
  if (!canvas || !comparison) return;
  const rect = canvas.getBoundingClientRect(); const dpr = Math.min(2, window.devicePixelRatio || 1); canvas.width = Math.max(1, rect.width * dpr); canvas.height = Math.max(1, rect.height * dpr); const context = canvas.getContext('2d'); context.setTransform(dpr, 0, 0, dpr, 0, 0); context.clearRect(0, 0, rect.width, rect.height);
  const reference = comparison.reference?.lossSeries || []; const other = comparison.others?.find(item => item.policy === policy) || comparison.others?.[0]; const alternative = other?.lossSeries || []; const values = [...reference, ...alternative].map(item => item.cumulativeLossL).filter(finite); const max = Math.max(1, ...values) * 1.1; const horizon = reference.at(-1)?.t || 360; const x = time => time / Math.max(1, horizon) * rect.width; const y = value => rect.height - 20 - value / max * Math.max(10, rect.height - 35);
  const line = (rows, color) => { context.strokeStyle = color; context.lineWidth = 2.4; context.beginPath(); rows.forEach((row, index) => index ? context.lineTo(x(row.t), y(row.cumulativeLossL)) : context.moveTo(x(row.t), y(row.cumulativeLossL))); context.stroke(); };
  context.strokeStyle = '#d3c9ba'; context.lineWidth = 1; for (let i = 1; i < 4; i += 1) { const yy = i * rect.height / 4; context.beginPath(); context.moveTo(0, yy); context.lineTo(rect.width, yy); context.stroke(); }
  line(reference, '#f05c2b'); line(alternative, '#16858c'); context.font = '11px Source Sans 3, sans-serif'; context.fillStyle = '#f05c2b'; context.fillText('FABTRACE active', 8, 14); context.fillStyle = '#16858c'; context.fillText(other?.label || 'comparison', 112, 14); context.fillStyle = '#726b60'; context.fillText('cumulative avoidable loss / L', 8, rect.height - 4);
}

function renderJudge() {
  const root = $('judgeContent');
  const key = [state.epoch, state.truth ? state.truthAt : 'sealed', state.comparison ? 'c' : '', state.allocationComparison ? 'a' : '', state.comparePolicy].join('|');
  if (key === state.judgeKey && root.childElementCount) return;
  state.judgeKey = key;
  if (!state.truth) { root.innerHTML = `<section class="gate-panel"><div class="eyebrow">JUDGE VIEW / TRUTH SEALED</div><h1>The hidden fault stays hidden.</h1><p>The operator view shows observations, possible causes, decisions and measured recovery. It never receives simulator truth. Open this view explicitly only when you want to evaluate the run.</p><button type="button" id="judgeRevealButton">Reveal simulator truth</button></section>`; $('judgeRevealButton').onclick = revealTruth; return; }
  const truth = state.truth; const result = state.results || {}; const metrics = result.metrics || {}; const ledger = truth.ledger || {}; const comparison = state.comparison; const other = comparison?.others?.find(item => item.policy === state.comparePolicy) || comparison?.others?.[0];
  const recovery = (metrics.recoveryVerdicts || []).join(', ') || 'none recorded';
  const policyOptions = state.policies.filter(policy => !['active', 'unmonitored'].includes(policy.id)).map(policy => `<option value="${esc(policy.id)}">${esc(policy.label)}</option>`).join('');
  const rows = comparison ? comparisonRows(comparison, state.comparePolicy) : [];
  root.innerHTML = `<div class="secondary-intro"><div><div class="eyebrow">JUDGE VIEW / TRUTH REVEALED</div><h1>What the simulated plant was doing.</h1><p>The following fields were never given to the controller. Every result is simulated; money uses illustrative placeholder prices. This is evaluation, not real-fab validation.</p></div><div class="meta-note">scenario<br><strong>${esc(state.snap?.session?.scenario?.name)}</strong><br>contract ${esc(state.snap?.contractVersion)}</div></div>${revealComparison(truth, result, state.snap)}<div class="truth-grid"><section class="truth-section"><h3>Hidden components</h3><div class="truth-components">${(truth.components || []).map(component => `<div class="truth-component"><b>${esc(component.target)}</b><span>${esc(component.type)} · ${esc(component.profile || 'step')}</span><small>${fmt(component.magnitude, component.unit === 'fraction' ? 3 : 1)} ${esc(component.unit)} · onset t=${esc(component.onset)}</small></div>`).join('') || '<div class="empty-state">No hidden component returned.</div>'}</div><p class="small-copy">This panel is intentionally unavailable until the explicit reveal.</p></section><section class="truth-section"><h3>Truth ledger / simulated</h3><div class="ledger-grid">${[['avoidableLossL', 'avoidable loss'], ['leakL', 'leak'], ['toolExcessL', 'tool excess'], ['diagnosticFlushL', 'diagnostic flush'], ['maintenanceFlushL', 'maintenance flush'], ['utilityShortL', 'utility short']].map(([key, label]) => `<div class="ledger-cell"><strong>${whole(ledger[key], ' L')}</strong><span>${label}</span></div>`).join('')}</div><p class="small-copy">These are simulator truth fields, separate from the operator’s measurement-based estimates.</p></section><section class="truth-section"><h3>FABTRACE run outcome / simulated</h3><table class="judge-table"><tbody>${[['outcome', metrics.outcome], ['identified cause', metrics.identified || '—'], ['avoidable loss', whole(metrics.avoidableLoss, ' L')], ['diagnostic water', whole(metrics.diagnosticWater, ' L')], ['maintenance water', whole(metrics.maintenanceWater, ' L')], ['recovery verdicts', recovery], ['production delay', whole(metrics.delayMinutes, ' min')], ['constraint violations', metrics.violations]].map(([key, value]) => `<tr><th>${esc(key)}</th><td>${esc(value)}</td></tr>`).join('')}</tbody></table></section><section class="truth-section"><h3>Paired policy comparison</h3><div class="compare-controls"><label for="comparePolicy">Compare active FABTRACE with</label><select id="comparePolicy">${policyOptions}</select><button id="compareButton" type="button">Run comparison</button></div><p class="compare-status">Same scenario, same hidden fault and same noise stream. Comparison runs are auto-approved for like-for-like evaluation.</p><div id="compareOutput">${comparison ? `<table class="judge-table"><thead><tr><th>Measure</th><th>FABTRACE active</th><th>${esc(other?.label || 'comparison')}</th></tr></thead><tbody>${rows.map(row => `<tr>${row.map((cell, index) => index === 0 ? `<th>${esc(cell)}</th>` : `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table><div class="compare-chart"><canvas id="lossChart" aria-label="Cumulative simulated loss comparison"></canvas></div><p class="small-copy">${esc(other?.versusReference?.caveat || 'Simulation estimate; not a verified saving.')}</p></div>` : '<div class="empty-state">No paired replay requested yet.</div>'}</div></section>${state.allocationModes.length ? `<section class="truth-section v4-judge"><h3>Water allocation modes / simulated</h3><p class="compare-status">This session runs <b>${esc(modeLabel(state.allocationModes, state.snap?.session?.allocation))}</b>. The comparison replays this case to the end under the V3 rule and the V4 constrained allocation, auto-approved. Protection gains and operational costs are shown together.</p><div class="compare-controls"><button id="allocCompareButton" type="button">Compare allocation modes</button></div><div id="allocCompareOutput">${state.allocationComparison ? allocationComparison(state.allocationComparison) : '<div class="empty-state">No allocation comparison requested yet. Without a supply restriction both columns are identical.</div>'}</div></section>` : ''}</div>`;
  if ($('allocCompareButton')) $('allocCompareButton').onclick = runAllocationComparison;
  $('comparePolicy').value = state.comparePolicy; $('comparePolicy').onchange = event => { state.comparePolicy = event.target.value; renderJudge(); }; $('compareButton').onclick = runComparison;
  if (comparison) window.requestAnimationFrame(() => drawLossChart($('lossChart'), comparison, state.comparePolicy));
}

function renderEvidenceLegacy() {
  const root = $('evidenceContent');
  if (state.evidenceError) { root.innerHTML = `<div class="empty-state">Stored evidence could not be loaded: ${esc(state.evidenceError)}</div>`; return; }
  if (!state.evidence) { root.innerHTML = '<div class="empty-state">Loading stored benchmark evidence…</div>'; return; }
  const evidence = state.evidence; const standard = benchmarkRows(evidence, 'benchmark'); const stress = benchmarkRows(evidence, 'stress'); const active = standard.find(row => row.id === 'active') || {}; const unmonitored = standard.find(row => row.id === 'unmonitored') || {}; const stressActive = stress.find(row => row.id === 'active') || {}; const frontier = frontierMatrix(evidence.frontier); const stressN = stressActive.n ?? evidence.stress?.config?.n ?? '—'; const falseIds = stressActive.falseIdentifications ?? stressActive.wrongIdentificationsAll ?? 0;
  root.innerHTML = `<div class="secondary-intro"><div><div class="eyebrow">EVIDENCE / STORED SIMULATIONS</div><h1>Performance with the caveats attached.</h1><p>These are repository benchmark records, not live factory measurements. The active policy uses the same engine contract as the investigation view; challenging cases are intentionally allowed to remain unresolved.</p></div><div class="meta-note">generated<br><strong>${esc(evidence.generated)}</strong><br>${esc(evidence.node)}</div></div><div class="metric-band"><div class="band-cell"><span>Active mean avoidable loss</span><strong>${whole(active.meanAvoidableLoss, ' L')}</strong></div><div class="band-cell"><span>No-FABTRACE mean loss</span><strong>${whole(unmonitored.meanAvoidableLoss, ' L')}</strong></div><div class="band-cell"><span>Active correct / normal</span><strong>${percentValue(active.correctRate)}</strong></div><div class="band-cell"><span>Stress false identification</span><strong>${esc(falseIds)}/${esc(stressN)}</strong></div></div><div class="secondary-grid"><section class="secondary-section"><div class="eyebrow">STANDARD SUITE</div><h2>What the held-out runs say</h2><p class="plain-note">${esc(evidence.benchmark?.config?.n || '—')} paired scenarios. The values below come from the stored benchmark summary, not from the current live case.</p><div class="bar-chart">${standard.filter(row => ['active', 'passive', 'conventional', 'unmonitored'].includes(row.id)).map(row => `<div class="bar-row ${row.id === 'active' ? 'active' : ''}"><span class="bar-label">${esc(row.label || row.id)}</span><span class="bar-track"><i class="bar-fill" style="width:${Math.max(1, Math.min(100, (row.meanWaterRecovered || 0) / Math.max(1, active.meanWaterRecovered || 1) * 100))}%"></i></span><span class="bar-value">${whole(row.meanWaterRecovered, ' L')}</span></div>`).join('')}</div><p class="small-copy">Bars show mean water recovered versus the same stored scenarios. Correctness and loss remain in the full table below.</p></section><section class="secondary-section"><div class="eyebrow">CHALLENGE SUITE</div><h2>Honest failure is part of the result</h2><p class="plain-note">${esc(evidence.stress?.config?.n || '—')} stress scenarios include intermittent faults, multiple faults, noisy readings and supply constraints.</p><table class="evidence-table"><thead><tr><th>Policy</th><th>Correct</th><th>Unresolved</th><th>Mean loss</th></tr></thead><tbody>${stress.filter(row => ['active', 'passive', 'conventional', 'unmonitored'].includes(row.id)).map(row => `<tr class="${row.id === 'active' ? 'active-row' : ''}"><td>${esc(row.label || row.id)}</td><td>${percentValue(row.correctRate)}</td><td>${percentValue(row.abstainRate)}</td><td>${whole(row.meanAvoidableLoss, ' L')}</td></tr>`).join('')}</tbody></table></section><section class="secondary-section full"><div class="eyebrow">DETECTABILITY FRONTIER</div><h2>Which problems can the active policy detect?</h2><p class="plain-note">Each cell is the actual count of correct outcomes out of ${esc(evidence.frontier?.k)} stored scenarios for a fault size and meter-noise pair. Green means more of those runs were correctly identified; it is not a guarantee for a new case.</p><table class="frontier-table"><thead><tr><th>Fault size \ noise</th>${(evidence.frontier?.noises || []).map(noise => `<th>${fmt(noise, 1)} L/min</th>`).join('')}</tr></thead><tbody>${frontier.map((row, rowIndex) => `<tr><th>${fmt(evidence.frontier.magnitudes[rowIndex], 1)} L/min</th>${row.map(cell => { const ratio = finite(cell.n) && cell.n > 0 ? cell.correct / cell.n : 0; const strength = ratio >= .8 ? 'strong' : ratio >= .45 ? 'medium' : ratio > 0 ? 'weak' : 'none'; return `<td data-strength="${strength}" title="${esc(cell.correct)} correct, ${esc(cell.uncertain)} uncertain, ${esc(cell.missed)} missed out of ${esc(cell.n)}">${esc(cell.correct)} / ${esc(cell.n)}</td>`; }).join('')}</tr>`).join('')}</tbody></table></section><section class="secondary-section full"><div class="callout">The stress arm recorded <em>${esc(falseIds)} false identifications in ${esc(stressN)} active-policy runs</em> according to the stored benchmark JSON. Intermittent and multiple-fault cases can remain unresolved. That limitation is part of the scientific result.</div><p class="small-copy">Cost status: ${esc(evidence.costAssumptions?.status)}. Currency: ${esc(evidence.costAssumptions?.currency)}. FABTRACE has not been validated in an actual semiconductor factory, and these simulated values are not site savings.</p><details class="technical-details"><summary>Open the full policy table</summary><table class="evidence-table"><thead><tr><th>Policy</th><th>Correct</th><th>Wrong</th><th>Unresolved</th><th>Loss / run</th><th>Recovered / run</th></tr></thead><tbody>${standard.map(row => `<tr class="${row.id === 'active' ? 'active-row' : ''}"><td>${esc(row.label || row.id)}</td><td>${percentValue(row.correctRate)}</td><td>${percentValue(row.wrongRate)}</td><td>${percentValue(row.abstainRate)}</td><td>${whole(row.meanAvoidableLoss, ' L')}</td><td>${whole(row.meanWaterRecovered, ' L')}</td></tr>`).join('')}</tbody></table></details></section></div>`;
}

function intervalText(value, interval, digits = 0) {
  if (!finite(value)) return '—';
  return `${(value * 100).toFixed(value >= 0.995 ? 0 : digits ? digits : 1)}%${Array.isArray(interval) ? ` <small>CI ${(interval[0] * 100).toFixed(1)}–${(interval[1] * 100).toFixed(1)}%</small>` : ''}`;
}

function v3PolicyLabel(id) {
  return ({ active: 'V3 FABTRACE', v2: 'V2 baseline', passive: 'Passive diagnosis', scheduleOnly: 'Schedule-only active', random: 'Random feasible tests', conventional: 'Conventional alarm', unmonitored: 'No FABTRACE' })[id] || id;
}

function renderEvidence() {
  const root = $('evidenceContent');
  if (state.evidenceError) { root.innerHTML = `<div class="empty-state">Stored evidence could not be loaded: ${esc(state.evidenceError)}</div>`; return; }
  if (!state.evidenceV2 || !state.evidenceV3) { root.innerHTML = '<div class="empty-state">Loading V2 and V3 benchmark evidence…</div>'; return; }
  const v3 = state.evidenceV3;
  const v3Standard = v3BenchmarkRows(v3, 'fresh-standard');
  const v3Stress = v3BenchmarkRows(v3, 'fresh-stress');
  const v3Active = v3Stress.find(row => row.id === 'active') || {};
  const v3V2 = v3Stress.find(row => row.id === 'v2') || {};
  const v3NoFab = v3Stress.find(row => row.id === 'unmonitored') || {};
  const v3StandardActive = v3Standard.find(row => row.id === 'active') || {};
  const v3StandardV2 = v3Standard.find(row => row.id === 'v2') || {};
  const stressPair = v3PairedLoss(v3, 'fresh-stress', 'active − v2');
  const noFabPair = v3PairedLoss(v3, 'fresh-stress', 'active − unmonitored');
  const v2Standard = benchmarkRows(state.evidenceV2, 'benchmark');
  const v2Frontier = frontierMatrix(state.evidenceV2.frontier);
  const v2FrontierData = state.evidenceV2.frontier || {};
  const totalStress = (v3Active.faulty || 0) + (v3Active.normal || 0);
  const noFabSaved = finite(noFabPair?.meanLossDiff) ? fmt(Math.abs(noFabPair.meanLossDiff), 0, ' L / run') : '—';
  const noFabCI = Array.isArray(noFabPair?.ci) ? `CI ${fmt(Math.abs(noFabPair.ci[1]), 0)}–${fmt(Math.abs(noFabPair.ci[0]), 0)} L` : 'paired estimate';
  const stressRows = [v3Active, v3NoFab, v3V2].filter(row => row.id);
  const standardRows = [v3StandardActive, v3Standard.find(row => row.id === 'unmonitored') || {}, v3StandardV2].filter(row => row.id);
  root.innerHTML = `<div class="secondary-intro"><div><div class="eyebrow">EVIDENCE / STORED SIMULATIONS</div><h1>Performance with the caveats attached.</h1><p>Results from 300 paired simulated runs (150 standard, 150 stressed). These are simulation benchmarks, not real-factory measurements.</p></div></div><div class="metric-band"><div class="band-cell"><span>Stress accuracy</span><strong>${intervalText(v3Active.correctRate, v3Active.correctCI)}</strong><small>${esc(totalStress)}-run stress suite</small></div><div class="band-cell"><span>False identifications</span><strong>${whole(v3Active.falseIdentification, ' runs')}</strong><small>healthy-run checks</small></div><div class="band-cell"><span>Water saved vs No FABTRACE</span><strong>${esc(noFabSaved)}</strong><small>${esc(noFabCI)}</small></div><div class="band-cell"><span>Avg. production delay</span><strong>${whole(v3Active.meanDelayMinutes, ' min')}</strong><small>${whole(v3Active.meanDiagnosticWater, ' L')} diagnostic water / run</small></div></div><div class="secondary-grid"><section class="secondary-section"><div class="eyebrow">STANDARD SUITE</div><h2>Clean cases</h2><p class="plain-note">${esc((v3StandardActive.faulty || 0) + (v3StandardActive.normal || 0))} stored simulations.</p><table class="evidence-table"><thead><tr><th>Policy</th><th>Correct</th><th>Unresolved</th><th>Mean loss</th></tr></thead><tbody>${standardRows.map(row => `<tr class="${row.id === 'active' ? 'active-row' : ''}"><td>${esc(v3PolicyLabel(row.id))}</td><td>${intervalText(row.correctRate, row.correctCI)}</td><td>${whole(row.unresolved, ' runs')}</td><td>${whole(row.meanAvoidableLoss, ' L')}</td></tr>`).join('')}</tbody></table></section><section class="secondary-section"><div class="eyebrow">STRESS SUITE</div><h2>Noisy, intermittent &amp; rationed cases</h2><p class="plain-note">${esc(totalStress)} stressed simulations with lot variation, dropouts, and supply limits.</p><table class="evidence-table"><thead><tr><th>Policy</th><th>Correct</th><th>False ID</th><th>Needless maintenance</th><th>Mean loss</th></tr></thead><tbody>${stressRows.map(row => `<tr class="${row.id === 'active' ? 'active-row' : ''}"><td>${esc(v3PolicyLabel(row.id))}</td><td>${intervalText(row.correctRate, row.correctCI)}</td><td>${whole(row.falseIdentification, ' runs')}</td><td>${whole(row.unnecessaryInterventions, ' jobs')}</td><td>${whole(row.meanAvoidableLoss, ' L')}</td></tr>`).join('')}</tbody></table></section><section class="secondary-section full"><div class="callout">FABTRACE still leaves ${esc(v3Active.unresolved ?? '—')} stressed runs unresolved, includes ${esc(v3Active.wrongAll ?? '—')} wrong identifications across all named components, and finds ${esc(v3Active.multiComponentsFound ?? '—')} of ${esc(v3Active.multiComponents ?? '—')} multi-fault components. These are limitations, not hidden successes.</div><details class="technical-details"><summary>Technical appendix: detectability frontier &amp; historical baseline</summary><div style="margin-top:14px"><p class="plain-note">Preserved held-out detectability frontier (each cell is correct / total runs for a fault size and meter-noise pair):</p><table class="frontier-table"><thead><tr><th>Fault size / noise</th>${(v2FrontierData.noises || []).map(noise => `<th>${fmt(noise, 1)} L/min</th>`).join('')}</tr></thead><tbody>${v2Frontier.map((row, rowIndex) => `<tr><th>${fmt(v2FrontierData.magnitudes[rowIndex], 1)} L/min</th>${row.map(cell => { const ratio = finite(cell.n) && cell.n > 0 ? cell.correct / cell.n : 0; const strength = ratio >= .8 ? 'strong' : ratio >= .45 ? 'medium' : ratio > 0 ? 'weak' : 'none'; return `<td data-strength="${strength}" title="${esc(cell.correct)} correct, ${esc(cell.uncertain)} uncertain, ${esc(cell.missed)} missed out of ${esc(cell.n)}">${esc(cell.correct)} / ${esc(cell.n)}</td>`; }).join('')}</tr>`).join('')}</tbody></table><p class="plain-note" style="margin-top:18px">Historical V2 held-out benchmark reference (<code>app/data/evidence.json</code>):</p><table class="evidence-table"><thead><tr><th>Policy</th><th>Correct</th><th>Unresolved</th><th>Mean loss</th></tr></thead><tbody>${v2Standard.map(row => `<tr><td>${esc(row.label || row.id)}</td><td>${percentValue(row.correctRate)}</td><td>${percentValue(row.abstainRate)}</td><td>${whole(row.meanAvoidableLoss, ' L')}</td></tr>`).join('')}</tbody></table></div></details></section></div>`;
  if (state.evidenceV4) root.insertAdjacentHTML('beforeend', `<div class="secondary-grid">${v4EvidenceSection(state.evidenceV4.shortage, state.evidenceV4.steptest)}</div>`);
  root.insertAdjacentHTML('beforeend', `<p class="simulation-note">${SIMULATION_NOTE}</p>`);
}

function renderMethod() {
  const contract = state.snap?.contractVersion || '2.x';
  $('methodContent').innerHTML = `<div class="secondary-intro"><div><div class="eyebrow">HOW IT WORKS / MEASUREMENT INSTRUMENT</div><h1>The schedule becomes a sensor.</h1><p>When two tools always run together, one shared meter cannot tell them apart. FABTRACE proposes a permitted production change so the possible causes predict different water readings.</p></div><div class="meta-note">offline<br><strong>contract ${esc(contract)}</strong><br>operator in the loop</div></div><div class="method-loop"><span>observe the meter</span><span>notice a change</span><span>compare possible causes</span><span class="key">design a safe test</span><span class="key">operator decides</span><span>remeasure</span><span>fix or abstain</span><span>verify</span></div><div class="method-columns"><section class="method-section"><h3>What the plant actually measures</h3><p>The UPW-side signal is the shared header meter M1, supported by tank levels, make-up flow, zone pressure and production state. Individual tool flows are model expectations, not individual sensors.</p><p>Ultrapure water is the process-grade loop. Reclaim is utility-grade and never silently routed back to UPW users.</p></section><section class="method-section"><h3>What FABTRACE compares</h3><ul><li>normal operation</li><li>tool over-consumption</li><li>zone leakage</li><li>shared meter bias</li><li>lot-to-lot variation and intermittent patterns</li></ul><p>The engine returns probabilities, credible sets, test value, intervention assessments and recovery verdicts. The interface does not recalculate them.</p></section><section class="method-section"><h3>What stays honest</h3><ul><li>confidence is not certainty</li><li>approval is not execution</li><li>execution is not proof</li><li>partial, failed and unverified recovery stays visible</li><li>truth and comparisons are judge-only</li><li>economics use placeholder prices and do not override water safety</li></ul></section></div><section class="method-section" style="margin-top:22px"><h3>PS09 context</h3><p>The official PS09 challenge asks for intelligent monitoring, abnormal-usage detection and water-allocation optimization across a simulated semiconductor facility while protecting minimum water quality and quantity. FABTRACE addresses that brief within a synthetic model: UPW is reserved for process demand, reclaim serves compatible utility demand, and production lots are held when the projected reserve would be breached. The exact requirement mapping and its limits are in <code>PS09_TRACEABILITY.md</code>; scientific assumptions remain documented in <code>SCIENTIFIC_METHODOLOGY.md</code> and <code>VALIDATION_REPORT.md</code>.</p></section>`;
  const plant = state.snap?.plant || {};
  const allocation = plant.allocation || {};
  const supply = plant.supply || {};
  $('methodContent').insertAdjacentHTML('beforeend', `<div class="method-columns method-columns-extra"><section class="method-section"><h3>Why this water matters</h3><p>The simulated semiconductor process needs ultrapure water at its process-grade boundary. FABTRACE protects that loop while showing when reclaimed water can cover utility demand instead.</p></section><section class="method-section"><h3>Allocation in this live case</h3><p>${!plant.allocation ? 'Waiting for the first live reading from the engine. These values appear once the simulation has taken its first minute; nothing is estimated by the page.' : ''}${!plant.allocation ? '' : `${fmt(allocation.upwProductionLpm, 1, ' L/min')} is allocated to process demand, with ${fmt(allocation.utilityFromReclaimLpm, 1, ' L/min')} of utility demand covered from reclaim and ${fmt(allocation.utilityShortLpm, 1, ' L/min')} utility shortfall. Fresh allowance is ${fmt(supply.freshAllowanceLpm, 1, ' L/min')}; these values are from the engine snapshot, not a frontend estimate.`}</p></section><section class="method-section"><h3>Small glossary</h3><dl class="term-list"><dt>UPW</dt><dd>Ultrapure water used at the process-grade boundary.</dd><dt>Lot</dt><dd>A production batch with a permitted schedule window.</dd><dt>Reclaim</dt><dd>Recovered water available for utility use, not a silent substitute for UPW.</dd><dt>σ / nats</dt><dd>Engine measures of separation and information gain, not certainty.</dd><dt>Credible set</dt><dd>Possible causes that remain plausible enough to keep investigating.</dd></dl></section></div>`);
}

document.querySelectorAll('.nav-button').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
document.querySelectorAll('[data-view-link]').forEach(button => button.addEventListener('click', () => setView(button.dataset.viewLink)));
document.querySelectorAll('[data-intent]').forEach(button => button.addEventListener('click', () => enterExperience(button.dataset.intent)));
document.querySelectorAll('[data-mode-set]').forEach(button => button.addEventListener('click', () => { setMode(button.dataset.modeSet); if (state.view !== 'investigate') setView('investigate'); }));
document.addEventListener('click', event => {
  const dimBtn = event.target.closest('[data-dim-set]');
  if (dimBtn && !dimBtn.disabled) setDim(dimBtn.dataset.dimSet);
});
// The header seal is a status + shortcut to the Judge view. Revealing always needs the explicit button there.
$('truthButton').onclick = () => setView('judge');
$('scenarioButton').onclick = openScenarioDialog; $('resetButton').onclick = resetSession; $('stepButton').onclick = doStep; $('nextButton').onclick = nextDecision; $('playButton').onclick = togglePlay;
$('speedSelect').onchange = event => { setSpeed(Number(event.target.value)); };
$('pauseOnDecision').onchange = event => { state.pauseOnDecision = event.target.checked; };
$('scenarioConfirm').onclick = async event => { event.preventDefault(); const id = $('scenarioSelect').value; if (!id) { $('scenarioError').textContent = 'Choose a scenario.'; return; } $('scenarioDialog').close(); await startSession(id); };
$('scenarioDialog').addEventListener('click', event => { if (event.target === event.currentTarget) event.currentTarget.close(); });
document.querySelector('[data-open="details"]').onclick = () => { $('technicalDetails').open = true; $('technicalDetails').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
$('signalDetailToggle').onclick = () => {
  state.signalTechnical = !state.signalTechnical;
  $('signalDetailToggle').setAttribute('aria-pressed', String(state.signalTechnical));
  $('signalDetailToggle').textContent = state.signalTechnical ? 'Hide technical detail' : 'Show technical detail';
  $('signalLegend').hidden = !state.signalTechnical;
  if (state.snap) drawSignalChart($('signalChart'), state.snap, { events: state.events, technical: state.signalTechnical });
};
window.addEventListener('resize', () => { if (!state.snap) return; if (state.view === 'investigate' && state.detailMode === 'engineering') drawSignalChart($('signalChart'), state.snap, { events: state.events, technical: state.signalTechnical }); if (state.view === 'judge' && state.comparison) drawLossChart($('lossChart'), state.comparison, state.comparePolicy); });
window.addEventListener('hashchange', () => { const view = routeFromHash(); if (view !== state.view) setView(view, { updateHash: false }); });
window.addEventListener('popstate', () => { const view = routeFromHash(); if (view !== state.view) setView(view, { updateHash: false }); });
// Shortcuts only on the Operate view, never while a control has focus (Space would double-fire on buttons).
window.addEventListener('keydown', event => {
  if (state.view !== 'investigate' || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest('input,select,textarea,dialog,button,a,summary,[contenteditable]')) return;
  if (event.key === ' ') { event.preventDefault(); togglePlay(); }
  else if (event.key === 'ArrowRight') doStep();
  else if (event.key.toLowerCase() === 'n') nextDecision();
});

function setSpeed(value) {
  state.speed = value;
  $('speedSelect').value = String(value);
  if (state.playing) setRuntime(`Playing at ${state.speed} simulation minute${state.speed === 1 ? '' : 's'} per second…`);
  render();
}

experience = createExperience($('experienceMode'), {
  state: () => state,
  togglePlay: () => togglePlay(),
  nextDecision: () => nextDecision(),
  decide: (id, decision, opts) => decideApproval(id, decision, opts),
  reveal: () => revealTruth({ stay: true }),
  revealPanel: () => (state.truth ? revealComparison(state.truth, state.results, state.snap) : ''),
  reset: () => resetSession(),
  setView: view => setView(view),
  setMode: mode => setMode(mode),
  setSpeed: value => setSpeed(value),
  on3dFallback: () => handle3dFallback(),
  playStory: () => playStory(),
});
factory3d = createFactory3D({
  host: $('factory3dHost'),
  onSelect: id => { state.selectedNode = id; render(); },
  onFallback: () => handle3dFallback(),
});
split = createSplit($('compareContent'), {
  engine: () => (state.initialized ? state.engine : null),
  scenarios: () => state.scenarios,
  allocation: () => (state.allocationModes.length ? state.allocMode : null),
});
try {
  const onEntranceHover = id => document.querySelectorAll('.ent-menu [data-hover]').forEach(button => button.classList.toggle('is-hover', button.dataset.hover === id));
  entrance = createEntrance({
    canvas: document.querySelector('.ent-canvas'), stage: document.querySelector('.ent-stage'), pins: document.querySelector('.ent-pins'),
    onChoose: intent => enterExperience(intent),
    onHover: onEntranceHover,
  });
  entrance3d = createEntrance3D({
    host: $('entrance3dHost'), stage: document.querySelector('.ent-stage'), pins: document.querySelector('.ent-pins'),
    onChoose: intent => enterExperience(intent),
    onHover: onEntranceHover,
    onFallback: () => handle3dFallback(),
  });
  document.querySelectorAll('.ent-menu [data-hover]').forEach(button => {
    button.addEventListener('pointerenter', () => { entrance?.highlight(button.dataset.hover); entrance3d?.highlight(button.dataset.hover); });
    button.addEventListener('focus', () => { entrance?.highlight(button.dataset.hover); entrance3d?.highlight(button.dataset.hover); });
    button.addEventListener('pointerleave', () => { entrance?.highlight(null); entrance3d?.highlight(null); });
    button.addEventListener('blur', () => { entrance?.highlight(null); entrance3d?.highlight(null); });
  });
} catch (error) { console.error('Entrance world unavailable; the menu still works.', error); }

applyDim();
setView(state.view, { updateHash: false });
init();
