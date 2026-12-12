import { EngineClient } from '../engine/client.js';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const finite = value => Number.isFinite(value);
const fmt = (value, digits = 1) => finite(value) ? value.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '—';
const whole = value => finite(value) ? Math.round(value).toLocaleString() : '—';
const pct = value => finite(value) ? `${(value * 100).toFixed(value >= .995 ? 0 : 1)}%` : '—';
const phaseName = phase => ({ monitoring:'Monitoring', investigating:'Investigating', experimenting:'Experimenting', 'awaiting-approval':'Awaiting approval', correcting:'Correcting', mitigating:'Mitigating', verifying:'Verifying', resolved:'Resolved', 'insufficient-evidence':'Insufficient evidence', 'no-model-fits':'No model fits', 'correction-declined':'Correction declined', 'alarm-only':'Alarm only' }[phase] || phase || 'Monitoring');
const toneFor = phase => ['resolved'].includes(phase) ? 'green' : ['insufficient-evidence','no-model-fits','correction-declined'].includes(phase) ? 'red' : ['awaiting-approval','investigating','experimenting','correcting','verifying','mitigating'].includes(phase) ? 'orange' : '';
const labelFor = value => String(value || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/-/g, ' ');

const state = {
  engine: null, worker: null, topology: null, scenarios: [], policies: [], session: null, snap: null,
  events: [], eventSeqs: new Set(), lastEventSeq: 0, epoch: 0, busy: false, playing: false,
  speed: 3, pauseOnDecision: true, view: 'investigate', selectedNode: 'HEADER', truth: null,
  results: null, compare: null, comparePolicy: 'passive', evidence: null, evidenceError: null,
};

function setStatus(message, alert = false) {
  const el = $('statusMessage');
  el.textContent = message || '';
  el.classList.toggle('is-alert', alert);
}

function setBusy(value) {
  state.busy = value;
  for (const id of ['resetBtn','stepBtn','nextBtn','setupBtn','truthBtn']) $(id).disabled = value;
  $('playBtn').disabled = false;
}

async function init() {
  try {
    const worker = new Worker(new URL('../engine/worker.js', import.meta.url), { type: 'module' });
    state.worker = worker;
    state.engine = new EngineClient(worker);
    worker.onerror = event => setStatus(`Engine worker failed: ${event.message || 'unknown error'}`, true);
    const version = await state.engine.version();
    if (!String(version).startsWith('2.')) throw new Error(`Unsupported engine contract ${version}`);
    [state.topology, state.scenarios, state.policies] = await Promise.all([state.engine.getTopology(), state.engine.listScenarios(), state.engine.listPolicies()]);
    populateScenarioDialog();
    await startSession('twins');
  } catch (error) {
    setStatus(`Could not start the v2 engine: ${error.message}`, true);
    $('headline').textContent = 'The engine could not be reached.';
    $('detail').textContent = 'Check that the app is served over http:// and reload. The frontend does not replace the simulation with mock data.';
    console.error(error);
  }
}

async function startSession(scenarioId) {
  const token = ++state.epoch;
  state.playing = false;
  $('playBtn').textContent = 'Play';
  const oldSession = state.session;
  state.session = null; state.snap = null; state.truth = null; state.results = null; state.compare = null;
  state.events = []; state.eventSeqs = new Set(); state.lastEventSeq = 0;
  $('truthBtn').setAttribute('aria-pressed', 'false'); $('truthLabel').textContent = 'Truth sealed';
  if (oldSession) await oldSession.close().catch(() => {});
  if (token !== state.epoch) return;
  setStatus(`Opening ${scenarioId}…`);
  const session = await state.engine.createSession({ scenario: { preset: scenarioId }, policy: 'active', approval: 'interactive' });
  if (token !== state.epoch) { await session.close().catch(() => {}); return; }
  state.session = session;
  await refresh(token);
  setStatus('Ready — the controller sees observations, not fault truth.');
}

async function refresh(token = state.epoch) {
  if (!state.session || token !== state.epoch) return;
  const snap = await state.session.snapshot({ eventsSince: state.lastEventSeq });
  if (token !== state.epoch) return;
  state.snap = snap;
  for (const event of snap.events || []) {
    if (!state.eventSeqs.has(event.seq)) { state.eventSeqs.add(event.seq); state.events.push(event); }
  }
  state.lastEventSeq = snap.lastEventSeq ?? state.lastEventSeq;
  render();
}

async function operatorCall(label, action) {
  if (state.busy || !state.session) return null;
  const token = state.epoch;
  setBusy(true); setStatus(label);
  try {
    const result = await action(state.session, token);
    if (token === state.epoch) await refresh(token);
    return result;
  } catch (error) {
    if (token === state.epoch) { setStatus(`${label} failed: ${error.message}`, true); render(); }
    console.error(error);
    return null;
  } finally { if (token === state.epoch) setBusy(false); }
}

async function doStep() {
  await operatorCall('Advancing one minute…', async session => session.step(1, { stopOnDecision: false }));
  if (!state.busy && state.snap) setStatus(state.snap.pendingApproval ? 'Paused — an operator decision is required.' : state.snap.clock.done ? 'End of shift.' : 'Ready — the controller sees observations, not fault truth.');
}

async function nextDecision() {
  await operatorCall('Running to the next decision…', async session => session.runToNextDecision());
  if (state.snap?.pendingApproval) setStatus('Paused — an operator decision is required.');
  else if (state.snap?.clock.done) setStatus('End of shift.');
  else if (!state.busy) setStatus('Ready — the controller sees observations, not fault truth.');
}

async function resetSession() {
  await operatorCall('Resetting session…', async session => {
    state.events = []; state.eventSeqs = new Set(); state.lastEventSeq = 0; state.truth = null; state.results = null; state.compare = null;
    const result = await session.reset();
    $('truthBtn').setAttribute('aria-pressed', 'false'); $('truthLabel').textContent = 'Truth sealed';
    return result;
  });
  setStatus('Reset to t = 0 — truth sealed.');
}

async function playLoop(token) {
  if (!state.playing || token !== state.epoch || !state.session) return;
  try {
    const result = await state.session.step(state.speed, { stopOnDecision: state.pauseOnDecision });
    if (token !== state.epoch) return;
    await refresh(token);
    if (result.advanced === 0 || result.done || result.stoppedBy === 'approval' || (state.pauseOnDecision && result.stoppedBy === 'decision')) {
      state.playing = false; $('playBtn').textContent = 'Play';
      setStatus(result.stoppedBy === 'approval' ? 'Paused — approval needed.' : result.done ? 'End of shift.' : 'Paused on a decision.');
      return;
    }
    window.setTimeout(() => playLoop(token), 90);
  } catch (error) {
    if (token === state.epoch) { state.playing = false; $('playBtn').textContent = 'Play'; setStatus(`Play failed: ${error.message}`, true); }
  }
}

function togglePlay() {
  if (state.busy || !state.session) return;
  state.playing = !state.playing;
  $('playBtn').textContent = state.playing ? 'Pause' : 'Play';
  if (state.playing) { setStatus('Playing the live simulation…'); playLoop(state.epoch); }
  else setStatus('Paused by operator.');
}

async function decideApproval(id, decision) {
  const p = state.snap?.pendingApproval;
  if (!p || p.id !== id) return;
  await operatorCall(decision === 'approve' ? 'Submitting approval…' : 'Recording rejection…', async session => decision === 'approve'
    ? session.approve(id, { operator: 'Shift lead', note: p.category === 'experiment' ? 'Approved for evidence gathering.' : 'Approved for corrective action and verification.' })
    : session.reject(id, { operator: 'Shift lead', reason: 'Operator declined this intervention for the current shift.' }));
  setStatus(decision === 'approve' ? 'Approved — execution is separate from proof.' : 'Rejected — the engine recorded the operator decision.');
}

async function revealTruth() {
  if (state.truth) { setView('judge'); return; }
  await operatorCall('Opening judge view…', async session => {
    state.truth = await session.revealTruth();
    state.results = await session.results();
    return state.truth;
  });
  if (state.truth) { $('truthBtn').setAttribute('aria-pressed', 'true'); $('truthLabel').textContent = 'Truth revealed'; setView('judge'); }
}

async function runComparison() {
  if (!state.truth || state.busy || !state.session) return;
  setBusy(true); state.compare = null; setStatus('Replaying paired policies in the worker…'); renderJudge();
  try { state.compare = await state.session.compare(['unmonitored', state.comparePolicy, 'conventional']); setStatus('Comparison ready — simulated ground-truth evaluation.'); }
  catch (error) { setStatus(`Comparison failed: ${error.message}`, true); console.error(error); }
  finally { setBusy(false); renderJudge(); }
}

function populateScenarioDialog() {
  const select = $('scenarioSelect'), cards = $('scenarioCards');
  select.innerHTML = state.scenarios.map(s => `<option value="${esc(s.id)}">${esc(s.name)} · ${esc(s.category)}</option>`).join('');
  cards.innerHTML = state.scenarios.map(s => `<button type="button" class="scenario-card" data-scenario="${esc(s.id)}"><strong>${esc(s.name)}</strong><small>${esc(s.category)}</small></button>`).join('');
  select.value = state.snap?.session?.scenario?.id || 'twins';
  updateScenarioChoice(select.value);
  cards.addEventListener('click', event => { const button = event.target.closest('[data-scenario]'); if (button) { select.value = button.dataset.scenario; updateScenarioChoice(button.dataset.scenario); } });
  select.addEventListener('change', () => updateScenarioChoice(select.value));
}

function updateScenarioChoice(id) {
  const item = state.scenarios.find(s => s.id === id);
  $('scenarioDescription').textContent = item ? item.description : '';
  document.querySelectorAll('.scenario-card').forEach(card => card.classList.toggle('is-selected', card.dataset.scenario === id));
}

function openSetup() {
  if (state.busy) return;
  $('scenarioSelect').value = state.snap?.session?.scenario?.id || 'twins'; updateScenarioChoice($('scenarioSelect').value); $('setupError').textContent = '';
  $('setupDialog').showModal();
}

function setView(view) {
  state.view = view;
  document.querySelectorAll('.nav-link').forEach(button => button.classList.toggle('is-active', button.dataset.view === view));
  for (const key of ['investigate','judge','evidence','method']) $(`view-${key}`).hidden = key !== view;
  if (view === 'evidence') loadEvidence();
  if (view === 'judge') renderJudge();
  render();
}

async function loadEvidence() {
  if (state.evidence || state.evidenceError) { renderEvidence(); return; }
  try { const response = await fetch('app/data/evidence.json', { cache:'no-store' }); if (!response.ok) throw new Error(`HTTP ${response.status}`); state.evidence = await response.json(); }
  catch (error) { state.evidenceError = error.message; }
  renderEvidence();
}

function render() {
  if (!state.snap) return;
  const snap = state.snap;
  $('scenarioName').textContent = snap.session.scenario.name;
  $('clock').textContent = String(snap.clock.t).padStart(3, '0'); $('horizon').textContent = snap.clock.horizon;
  $('headline').textContent = snap.status.headline || phaseName(snap.status.phase); $('detail').textContent = snap.status.detail || '';
  $('phaseBadge').textContent = phaseName(snap.status.phase).toUpperCase(); const tone = toneFor(snap.status.phase); $('phaseBadge').dataset.tone = tone;
  $('confidence').textContent = snap.status.confidence || 'none'; $('confidence').dataset.tone = tone; $('incidentLabel').textContent = snap.status.incident ? `Incident ${snap.status.incident}` : 'No active incident';
  renderBlueprint(); renderFlow(); renderSelected(); renderHypotheses(); renderDecision(); renderSystems(); renderEvents(); renderSchedule(); drawHistory(); drawProbabilities();
  if (state.view === 'judge') renderJudge(); else if (state.view === 'evidence') renderEvidence(); else if (state.view === 'method') renderMethod();
}

const positions = {
  FRESH:{x:25,y:225,w:112,h:66}, UPW_PLANT:{x:175,y:225,w:142,h:66}, UPW_TANK:{x:365,y:225,w:128,h:66}, HEADER:{x:540,y:225,w:150,h:66},
  Z1:{x:735,y:104,w:120,h:60}, Z2:{x:735,y:229,w:120,h:60}, Z3:{x:735,y:354,w:120,h:60},
  T1:{x:920,y:75,w:112,h:55}, T2:{x:1040,y:75,w:112,h:55}, T3:{x:920,y:200,w:112,h:55}, T4:{x:1040,y:200,w:112,h:55}, T5:{x:920,y:325,w:112,h:55}, T6:{x:1040,y:325,w:112,h:55},
  RECLAIM_TANK:{x:385,y:410,w:150,h:66}, UTILITY:{x:620,y:410,w:148,h:66}, DRAIN:{x:955,y:445,w:180,h:66},
};

function center(id) { const p = positions[id] || {x:0,y:0,w:0,h:0}; return [p.x + p.w / 2, p.y + p.h / 2]; }
function pathFor(pipe) {
  const [sx, sy] = center(pipe.from), [tx, ty] = center(pipe.to);
  if (pipe.from === 'HEADER' && ['Z1','Z2','Z3'].includes(pipe.to)) return `M${sx} ${sy} C${sx+28} ${sy} ${tx-34} ${ty} ${tx} ${ty}`;
  if (pipe.from.startsWith('P_')) return '';
  if (pipe.from === 'FRESH' && pipe.to === 'UTILITY') return `M${sx} ${sy+20} C${sx+80} ${sy+160} ${tx-90} ${ty+10} ${tx} ${ty}`;
  if (pipe.from.includes('T') && pipe.to === 'DRAIN') return `M${sx} ${sy} C${sx+36} ${sy+75} ${tx-70} ${ty-75} ${tx} ${ty}`;
  if (pipe.to === 'RECLAIM_TANK' && pipe.from.startsWith('T')) return `M${sx} ${sy} C${sx-20} ${sy+90} ${tx+70} ${ty-60} ${tx} ${ty}`;
  if (pipe.from.startsWith('Z') && pipe.to.startsWith('T')) return `M${sx} ${sy} C${sx+40} ${sy} ${tx-50} ${ty} ${tx} ${ty}`;
  return `M${sx} ${sy} C${sx+55} ${sy} ${tx-55} ${ty} ${tx} ${ty}`;
}
function pipeData(id) { return state.snap.network?.pipes?.find(p => p.id === id) || {}; }
function pipeClass(pipe) {
  const data = pipeData(pipe.id), flow = data.measuredLpm ?? data.expectedLpm;
  const grade = pipe.grade === 'UPW' ? 'upw' : pipe.grade === 'utility' || pipe.grade === 'rinse reclaim' ? 'reclaim' : pipe.grade === 'fresh' ? 'fresh' : pipe.grade === 'spent' || pipe.grade === 'flush' ? 'spend' : 'drain';
  return `pipe ${grade} ${flow > 0 ? 'active' : ''} ${pipe.id === 'P_HEADER' && finite(data.unexplainedLpm) && Math.abs(data.unexplainedLpm) > .8 ? 'suspect' : ''}`;
}

function nodeState(id) {
  const snap = state.snap, tools = snap.plant.tools || [], zones = snap.plant.zones || [];
  const diagnosis = snap.investigation?.diagnosis;
  if (id.startsWith('T')) { const item = tools.find(t => t.id === id); return { label:id, sub:item ? `${item.state}${item.lot ? ` · ${item.lot}` : ''}` : 'tool', value:item ? `${fmt(item.expectedDrawLpm)} L/min` : '', suspicion:item?.suspicion || 0, confirmed:diagnosis?.location?.id === id }; }
  if (id.startsWith('Z')) { const item = zones.find(z => z.id === id); return { label:id, sub:item ? `${item.state} · ${fmt(item.pressureBar,2)} bar` : 'zone', value:item?.isolatable ? 'isolatable' : 'not isolatable', suspicion:item?.leakSuspicion || 0, confirmed:diagnosis?.location?.id === id }; }
  if (id === 'HEADER') { const p=pipeData('P_HEADER'); return {label:'HEADER / M1',sub:'shared UPW meter',value:finite(p.unexplainedLpm) ? `Δ ${fmt(p.unexplainedLpm)} L/min` : 'M1 unavailable',suspicion:Math.abs(p.unexplainedLpm || 0) > .8 ? .35 : 0}; }
  if (id === 'FRESH') return {label:'FRESH',sub:snap.plant.supply?.restricted ? 'restricted allowance' : 'nominal allowance',value:`${fmt(snap.plant.supply?.freshAllowanceLpm)} L/min`};
  if (id === 'UPW_PLANT') return {label:'UPW PLANT',sub:'RO + polishing',value:`${fmt(state.topology?.upwPlant?.recovery * 100,0)}% recovery`};
  if (id === 'UPW_TANK') { const t=snap.plant.tanks?.find(x=>x.id===id); return {label:id,sub:'process grade',value:`${whole(t?.levelL)} L`}; }
  if (id === 'RECLAIM_TANK') { const t=snap.plant.tanks?.find(x=>x.id===id); return {label:'RECLAIM',sub:'utility grade only',value:`${whole(t?.levelL)} L`}; }
  if (id === 'UTILITY') return {label:'UTILITY',sub:'reclaim before fresh',value:`${fmt(snap.plant.allocation?.utilityFromReclaimLpm)} L/min reclaim`};
  if (id === 'DRAIN') return {label:'DRAIN',sub:'spent + flush water',value:`${fmt(pipeData('P_REJECT').expectedLpm)} L/min reject`};
  return {label:id,sub:'network node',value:''};
}

function renderNode(id) {
  const p=positions[id], info=nodeState(id), selected=state.selectedNode === id, suspect=info.suspicion > .18, unsafe=info.value?.includes('not isolatable'), cls=`node-group ${selected?'selected':''} ${suspect?'suspect':''} ${info.confirmed?'confirmed':''} ${unsafe?'unsafe':''}`;
  const title = esc(info.label), sub=esc(info.sub), value=esc(info.value);
  return `<g class="${cls}" data-node="${esc(id)}" tabindex="0" role="button" aria-label="${title}: ${sub}. ${value}"><rect class="node-plate" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="2"></rect><text class="node-title" x="${p.x+10}" y="${p.y+18}">${title}</text><text class="node-sub" x="${p.x+10}" y="${p.y+35}">${sub}</text><text class="node-value" x="${p.x+10}" y="${p.y+52}">${value}</text></g>`;
}

function renderBlueprint() {
  if (!state.topology || !state.snap) return;
  const pipes=state.topology.pipes || [], visiblePipes=pipes.filter(p => pathFor(p));
  const pipeSvg=visiblePipes.map(pipe => `<path class="${pipeClass(pipe)}" d="${pathFor(pipe)}" data-pipe="${esc(pipe.id)}"></path>`).join('');
  const labels=`<text class="pipe-label" x="552" y="208">P_HEADER / M1</text><text class="pipe-label" x="27" y="211">FRESH FEED</text><text class="pipe-label" x="388" y="396">rinse return</text><text class="pipe-label" x="960" y="433">spent water + flush</text>`;
  const zones=`<rect class="svg-zone" x="716" y="91" width="445" height="86" rx="3"></rect><rect class="svg-zone" x="716" y="216" width="445" height="86" rx="3"></rect><rect class="svg-zone" x="716" y="341" width="445" height="86" rx="3"></rect><text class="svg-zone-title" x="726" y="105">ZONE 01 / PROCESS BRANCH</text><text class="svg-zone-title" x="726" y="230">ZONE 02 / SHARED RETURN · UNSAFE TO ISOLATE</text><text class="svg-zone-title" x="726" y="355">ZONE 03 / PROCESS BRANCH</text>`;
  const allNodes=['FRESH','UPW_PLANT','UPW_TANK','HEADER','Z1','Z2','Z3','T1','T2','T3','T4','T5','T6','RECLAIM_TANK','UTILITY','DRAIN'].map(renderNode).join('');
  const tags=`<g><rect class="svg-water-tag" x="374" y="205" width="52" height="16" rx="8"></rect><text class="svg-water-tag-text" x="385" y="216">UPW</text><rect class="svg-water-tag" x="394" y="390" width="78" height="16" rx="8"></rect><text class="svg-water-tag-text" x="403" y="401">RECLAIM</text></g>`;
  $('blueprint').innerHTML=`<g aria-hidden="true">${zones}${pipeSvg}${labels}${tags}</g>${allNodes}`;
  $('blueprint').querySelectorAll('[data-node]').forEach(node => { node.addEventListener('click',()=>{state.selectedNode=node.dataset.node;render();}); node.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();state.selectedNode=node.dataset.node;render();}}); });
}

function renderFlow() {
  const snap=state.snap, p=pipeData('P_HEADER'), water=snap.water || {}, alloc=snap.plant.allocation || {}, tanks=snap.plant.tanks || [];
  const upw=tanks.find(t=>t.id==='UPW_TANK'), reclaim=tanks.find(t=>t.id==='RECLAIM_TANK');
  $('flowReadout').innerHTML=`<div class="flow-cell highlight"><span class="flow-k">Header measured</span><span class="flow-v">${fmt(p.measuredLpm)} <small>L/min</small></span><span class="flow-note">${esc(p.basis || 'M1')}</span></div><div class="flow-cell"><span class="flow-k">Header expected</span><span class="flow-v">${fmt(p.expectedLpm)} <small>L/min</small></span><span class="flow-note">schedule + calibration</span></div><div class="flow-cell highlight"><span class="flow-k">Unexplained now</span><span class="flow-v">${fmt(p.unexplainedLpm)} <small>L/min</small></span><span class="flow-note">not a diagnosis</span></div><div class="flow-cell"><span class="flow-k">Estimated volume</span><span class="flow-v">${whole(water.unexplainedVolumeL)} <small>L</small></span><span class="flow-note">${whole(water.validMinutes)} valid min</span></div>`;
  $('chartBasis').textContent=`${esc(p.basis || 'M1')} · ${alloc.upwLimited ? 'UPW limited' : 'UPW available'} · tanks ${whole(upw?.levelL)} / ${whole(reclaim?.levelL)} L`;
}

function renderSelected() {
  const info=nodeState(state.selectedNode), id=state.selectedNode;
  if (!info) { $('selectedPanel').innerHTML=''; return; }
  const snap=state.snap, tool=snap.plant.tools?.find(x=>x.id===id), zone=snap.plant.zones?.find(x=>x.id===id), p=pipeData(id==='HEADER'?'P_HEADER':id==='UPW_TANK'?'P_PRODUCT':'');
  let details='';
  if (tool) details=`<p>Recipe <strong>${esc(tool.recipe || '—')}</strong> · phase <strong>${esc(tool.phase || 'idle')}</strong></p><p>Model draw <strong>${fmt(tool.expectedDrawLpm)} L/min</strong> · calibration ${fmt(tool.calibration*100,2)}%</p><p>Attention is posterior probability, not hidden truth: <strong>${pct(tool.suspicion)}</strong></p>`;
  else if (zone) details=`<p>Pressure <strong>${fmt(zone.pressureBar,2)} bar</strong> · command ${fmt(zone.commandedPressureFraction*100,0)}%</p><p>Isolation <strong>${zone.isolatable ? 'permitted when idle' : 'not permitted'}</strong> · leak attention <strong>${pct(zone.leakSuspicion)}</strong></p>`;
  else if (id==='HEADER') details=`<p>Measured ${fmt(p.measuredLpm)} L/min against ${fmt(p.expectedLpm)} L/min expected.</p><p>Basis: <strong>${esc(p.basis || 'M1')}</strong>. Per-tool flows are not individually metered.</p>`;
  else if (id==='FRESH') details=`<p>Allowance <strong>${fmt(snap.plant.supply?.freshAllowanceLpm)} L/min</strong>; nominal ${fmt(snap.plant.supply?.nominalLpm)} L/min.</p><p>${snap.plant.supply?.restricted ? 'Protective holds may appear while the supply is restricted.' : 'No fresh-water restriction is active.'}</p>`;
  else if (id==='RECLAIM_TANK' || id==='UTILITY') details=`<p>Reclaim is a utility-grade loop. It does not return to UPW users.</p><p>Utility from reclaim <strong>${fmt(snap.plant.allocation?.utilityFromReclaimLpm)} L/min</strong>; fresh <strong>${fmt(snap.plant.allocation?.utilityFromFreshLpm)} L/min</strong>.</p>`;
  else details=`<p>${esc(info.sub)}</p>`;
  $('selectedPanel').innerHTML=`<div class="selected-title"><div><div class="eyebrow">Selected equipment</div><h3>${esc(info.label)}</h3></div><span class="selected-tag">${info.confirmed ? 'confirmed by engine' : info.suspicion > .18 ? 'posterior attention' : 'observed state'}</span></div><div class="selected-content"><p><strong>${esc(info.value)}</strong></p>${details}</div>`;
}

function renderHypotheses() {
  const inv=state.snap.investigation, root=$('hypotheses');
  if (!inv?.active || !inv.hypotheses?.length) { root.innerHTML='<div class="empty-state">No open investigation. The controller is keeping the measured signal explained by the production schedule.</div>'; $('credibleCount').textContent='none open'; $('ambiguityNote').textContent=''; return; }
  const rows=inv.hypotheses.slice(0,7); root.innerHTML=rows.map((h,i)=>`<div class="hyp-row ${i===0?'leading':''} ${h.inCredibleSet?'credible':'dim'}"><span class="hyp-id">${esc(h.id)}</span><span class="hyp-label" title="${esc(h.label)}">${esc(h.label)}</span><span class="hyp-p">${pct(h.probability)}</span><span class="hyp-bar"><i style="width:${Math.max(0,Math.min(100,h.probability*100))}%"></i></span></div>`).join('');
  $('credibleCount').textContent=`${inv.credibleSet?.length || 0} in credible set`;
  const pairs=(inv.ambiguity || []).filter(x=>x.indistinguishable).slice(0,2);
  $('ambiguityNote').innerHTML=pairs.length ? `<strong>Still indistinguishable:</strong> ${pairs.map(x=>`${esc(x.a)} ↔ ${esc(x.b)}`).join(', ')}. The meter alone cannot separate them.` : inv.fit && !inv.fit.ok ? `<strong>Fit warning:</strong> the best model is outside the fit threshold; abstention remains valid.` : 'No indistinguishable pair in the current evidence window.';
}

function previewSvg(exp) {
  const preview=exp?.preview; if (!preview) return '';
  const all=[...(preview.withoutChange || []),...(preview.withChange || [])]; if (!all.length) return '';
  const values=all.flatMap(p=>[p.a,p.b,p.expected]).filter(finite), lo=Math.min(...values), hi=Math.max(...values), x=t=>8+((t-all[0].t)/(Math.max(1,all[all.length-1].t-all[0].t)))*284, y=v=>70-(v-lo)/Math.max(.1,hi-lo)*56;
  const line=(rows,key)=>rows.map((p,i)=>`${i?'L':'M'}${x(p.t).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 300 86" role="img" aria-label="Experiment prediction preview"><path d="M8 70H292" stroke="#c7beaf"/><path d="${line(preview.withoutChange,'a')}" fill="none" stroke="#aaa398" stroke-width="1" stroke-dasharray="3 3"/><path d="${line(preview.withoutChange,'b')}" fill="none" stroke="#aaa398" stroke-width="1" stroke-dasharray="3 3"/><path d="${line(preview.withChange,'a')}" fill="none" stroke="#ef5b2a" stroke-width="2"/><path d="${line(preview.withChange,'b')}" fill="none" stroke="#2d7775" stroke-width="2"/><text x="9" y="12" fill="#6d695f" font-size="9">without change</text><text x="9" y="82" fill="#6d695f" font-size="9">with change · ${esc(preview.hypotheses?.join(' / '))}</text></svg>`;
}

function renderDecision() {
  const root=$('decisionPanel'), snap=state.snap, pending=snap.pendingApproval;
  if (pending) { const isExp=pending.category==='experiment'; root.innerHTML=`<div class="eyebrow">${isExp?'Operator decision / test to find out':'Operator decision / fix and verify'}</div><div class="approval-card"><div class="approval-category approval-label">${isExp?'diagnostic experiment':'corrective action'}</div><h3>${esc(pending.title)}</h3><p>${esc(pending.summary)}</p><div class="approval-consequences"><span>delay <b>${fmt(pending.consequences?.delayMinutes,0)} min</b></span><span>water <b>${fmt(pending.consequences?.waterLitres,0)} L</b></span><span>lots <b>${(pending.consequences?.lotsAffected || []).map(esc).join(', ') || 'none'}</b></span><span>expires <b>t=${fmt(pending.expiresAt,0)}</b></span></div><div class="approval-actions"><button class="approve" data-approve="${esc(pending.id)}">Approve ${isExp?'test':'fix'}</button><button data-reject="${esc(pending.id)}">Reject</button></div></div>`; root.querySelector('[data-approve]').onclick=()=>decideApproval(pending.id,'approve'); root.querySelector('[data-reject]').onclick=()=>decideApproval(pending.id,'reject'); return; }
  const exp=snap.experiments?.[snap.experiments.length-1], corr=snap.corrections?.[snap.corrections.length-1];
  if (exp) root.innerHTML=`<div class="eyebrow">Measurement experiment</div><div class="experiment-card"><h3>${esc(exp.plan?.description || 'Experiment')}</h3><p>${esc(exp.rationale?.text || '')}</p><div class="mini-metrics"><span>result <b>${esc(labelFor(exp.outcome?.verdict || exp.status))}</b></span><span>gain <b>${fmt(exp.rationale?.expectedInfoGainNats,3)} nats</b></span><span>water <b>${fmt(exp.rationale?.waterLitres,0)} L</b></span></div>${previewSvg(exp)}</div>`;
  else if (corr) root.innerHTML=`<div class="eyebrow">Recovery verification</div><div class="recovery-card" data-verdict="${esc(corr.verdict || corr.status)}"><h3>${esc(corr.summary || `${corr.kind} · ${corr.target}`)}</h3><p>Status <strong>${esc(labelFor(corr.status))}</strong> · verdict <strong>${esc(labelFor(corr.verdict || 'pending'))}</strong></p><p>Before ${fmt(corr.beforeAfter?.before)} L/min · after ${fmt(corr.beforeAfter?.after)} L/min · remaining ${pct(corr.beforeAfter?.remainingFraction)}</p></div>`;
  else root.innerHTML='<div class="eyebrow">Decision rail</div><div class="empty-state">No operator decision is waiting. The simulation advances only when you ask it to.</div>';
}

function renderSystems() {
  const snap=state.snap, p=snap.plant, health=snap.sensorHealth || {}, a=p.allocation || {}, tanks=p.tanks || [], upw=tanks.find(t=>t.id==='UPW_TANK'), reclaim=tanks.find(t=>t.id==='RECLAIM_TANK');
  $('systemsPanel').innerHTML=`<div class="eyebrow">Plant state</div><div class="systems-list"><div class="system-item"><b>${whole(upw?.levelL)} L</b><span>UPW tank / process grade</span><small>${a.upwLimited?'production limited':'production available'}</small></div><div class="system-item"><b>${whole(reclaim?.levelL)} L</b><span>reclaim tank / utility grade</span><small>${fmt(a.utilityFromReclaimLpm)} L/min to utility</small></div><div class="system-item"><b>${fmt(p.supply?.freshAllowanceLpm)} L/min</b><span>fresh allowance</span><small>${p.supply?.restricted?'restricted':'nominal'} · utility short ${fmt(a.utilityShortLpm)} L/min</small></div><div class="system-item"><b>${whole(health.dropouts)} / ${whole(health.outliersRejected)}</b><span>dropouts / rejected outliers</span><small>${health.meterFlagged?'M1 flagged and corrected':'M1 not flagged'}</small></div></div>`;
}

function renderEvents() {
  const events=state.events.slice(-24).reverse(); $('eventCount').textContent=`${state.events.length} event${state.events.length===1?'':'s'}`;
  $('eventLog').innerHTML=events.length ? events.map(e=>`<li><span class="event-time">${String(e.t).padStart(3,'0')}</span><i class="event-mark ${esc(e.severity)}"></i><div><div class="event-title">${esc(e.title)}</div><div class="event-text">${esc(e.text)}</div></div></li>`).join('') : '<li><span class="event-time">—</span><i class="event-mark"></i><div class="event-text">No decision events yet. Advance the simulation to let the controller observe the plant.</div></li>';
}

function renderSchedule() {
  const lots=state.snap.lots || [], horizon=state.snap.clock.horizon || 360; $('lotCount').textContent=`${whole(state.snap.production?.lotsDone)} / ${whole(state.snap.production?.lotsTotal)} done`;
  $('scheduleStrip').innerHTML=(state.topology?.tools || []).map(tool=>{ const arr=lots.filter(l=>l.tool===tool.id).slice(0,7); return `<div class="lot-lane"><div class="lot-lane-title">${esc(tool.id)} · ${esc(tool.zone)}</div>${arr.map(l=>{const left=Math.max(0,(l.scheduledStart||l.plannedStart||0)/horizon*100), width=Math.max(3,(l.durationMin||1)/horizon*100), status=l.held?'held':l.status; return `<div class="lot-bar ${esc(status)} ${l.hot?'hot':''}" title="${esc(l.id)} · ${esc(l.status)} · planned ${l.plannedStart} min"><b style="left:${left}%;width:${width}%"></b><span>${esc(l.id)}</span></div>`;}).join('')}</div>`;}).join('');
  const prod=state.snap.production || {}; $('productionStats').innerHTML=[['done',prod.lotsDone],['held',prod.lotsHeld],['delay',`${whole(prod.startDelayMinutes)} min`],['scrapped',prod.lotsScrapped]].map(([label,value])=>`<div class="production-stat"><b>${esc(value ?? '—')}</b><span>${label}</span></div>`).join('');
}

function setupCanvas(canvas) { const rect=canvas.getBoundingClientRect(), dpr=Math.min(2,window.devicePixelRatio||1); canvas.width=Math.max(1,Math.floor(rect.width*dpr)); canvas.height=Math.max(1,Math.floor(rect.height*dpr)); const ctx=canvas.getContext('2d'); ctx.setTransform(dpr,0,0,dpr,0,0); return {ctx,w:rect.width,h:rect.height}; }
function segments(rows,key) { const groups=[]; let current=[]; for(const row of rows){ if(finite(row[key])) current.push(row); else if(current.length){groups.push(current);current=[];} } if(current.length) groups.push(current); return groups; }
function drawHistory() {
  const {ctx,w,h}=setupCanvas($('historyChart')); ctx.clearRect(0,0,w,h); ctx.strokeStyle='#d0c7b8';ctx.lineWidth=1; for(let i=1;i<4;i++){const y=i*h/4;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
  const rows=state.snap.history || [], vals=rows.flatMap(r=>[r.meter,r.expected]).filter(finite), max=Math.max(20,...vals,1)*1.08, x=t=>rows.length<2?0:((t-rows[0].t)/Math.max(1,rows[rows.length-1].t-rows[0].t))*w, y=v=>h-7-(v/max)*(h-18);
  const draw=(key,color,width,dash=[])=>{ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);for(const group of segments(rows,key)){ctx.beginPath();group.forEach((r,i)=>i?ctx.lineTo(x(r.t),y(r[key])):ctx.moveTo(x(r.t),y(r[key])));ctx.stroke();}ctx.setLineDash([]);};
  draw('expected','#2d7775',1.5,[4,4]);draw('meter','#161613',1.8); ctx.fillStyle='#6d695f';ctx.font='11px Source, sans-serif';ctx.fillText(`${Math.round(max)} L/min`,6,13);ctx.fillText(`t=${rows[0]?.t ?? 0}`,6,h-3);ctx.fillText(`t=${rows.at(-1)?.t ?? 0}`,w-43,h-3);
  for(const r of rows){if(finite(r.meter)&&finite(r.expected)&&finite(r.residual)&&Math.abs(r.residual)>0.6){ctx.strokeStyle='#ef5b2a';ctx.globalAlpha=.35;ctx.beginPath();ctx.moveTo(x(r.t),y(r.expected));ctx.lineTo(x(r.t),y(r.meter));ctx.stroke();ctx.globalAlpha=1;}}
}
function drawProbabilities() {
  const {ctx,w,h}=setupCanvas($('probabilityChart'));ctx.clearRect(0,0,w,h);const rows=state.snap.investigation?.probabilityHistory||[];if(!rows.length){ctx.fillStyle='#6d695f';ctx.font='12px Crimson';ctx.fillText('posterior opens after an anomaly',8,22);return;}const top=(state.snap.investigation.hypotheses||[]).slice(0,3).map(x=>x.id), colors=['#ef5b2a','#2d7775','#161613'], x=i=>rows.length<2?0:i/(rows.length-1)*w,y=v=>h-5-v*(h-17);for(let k=0;k<top.length;k++){const id=top[k];ctx.strokeStyle=colors[k];ctx.lineWidth=k===0?2:1.2;ctx.beginPath();rows.forEach((r,i)=>{const val=r.p?.[id]||0;i?ctx.lineTo(x(i),y(val)):ctx.moveTo(x(i),y(val));});ctx.stroke();}}

function renderJudge() {
  const root=$('judgeContent');
  if (!state.truth) { root.innerHTML=`<div class="gate"><div class="judge-label">JUDGE VIEW / SEALED</div><h2>The hidden fault is still sealed.</h2><p>The operator view can show suspicion, ambiguity, approvals and measured recovery. It cannot show the simulator’s fault truth. Use the button above only when you want to evaluate the run.</p><button id="judgeReveal">Reveal truth for judge view</button></div>`; $('judgeReveal').onclick=revealTruth; return; }
  const truth=state.truth, result=state.results || {}, metrics=result.metrics || {}, ledger=truth.ledger || {};
  root.innerHTML=`<div class="judge-intro"><div><div class="judge-label">JUDGE VIEW / TRUTH REVEALED</div><h1>What the sealed plant was doing.</h1><p>The following is simulator truth, revealed explicitly for evaluation. The controller never received these fields. Every result below is simulated; money uses illustrative placeholder prices.</p></div><div class="evidence-meta">scenario<br><strong>${esc(state.snap.session.scenario.name)}</strong><br>contract ${esc(state.snap.contractVersion)}</div></div><div class="judge-grid"><section class="judge-block"><h3>Hidden components</h3><div class="truth-components">${(truth.components||[]).map(c=>`<div class="truth-component"><b>${esc(c.target)}</b><span>${esc(c.type)} · ${esc(c.profile||'step')}</span><small>${fmt(c.magnitude, c.unit==='fraction'?3:1)} ${esc(c.unit)} · onset t=${esc(c.onset)}</small></div>`).join('')}</div><p class="sim-note">This panel is intentionally unavailable until the explicit judge reveal.</p></section><section class="judge-block"><h3>Truth ledger / simulated</h3><div class="ledger-grid">${[['avoidableLossL','avoidable loss'],['leakL','leak'],['toolExcessL','tool excess'],['diagnosticFlushL','diagnostic flush'],['maintenanceFlushL','maintenance flush'],['utilityShortL','utility short']].map(([key,label])=>`<div class="ledger-item"><b>${whole(ledger[key])} L</b><span>${label}</span></div>`).join('')}</div><p class="sim-note">Water estimates in the operator view remain separate from this truth ledger.</p></section><section class="judge-block"><h3>Run outcome / simulated</h3><table class="judge-table"><tbody>${[['outcome',metrics.outcome],['identified',metrics.identified],['avoidable loss',`${whole(metrics.avoidableLoss)} L`],['water recovered',`${whole(metrics.waterRecovered ?? result.impact?.avoidableLossL)} L`],['recovery verdicts',Object.entries(metrics.recoveryVerdicts||{}).map(([k,v])=>`${k} ${v}`).join(' · ')],['constraint violations',metrics.violations],['placeholder net impact',`${fmt(result.impact?.costs?.total,2)} ${esc(result.impact?.assumptions?.currency||'USD')}`]].map(([k,v])=>`<tr><th>${esc(k)}</th><td>${esc(v ?? '—')}</td></tr>`).join('')}</tbody></table></section><section class="judge-block"><h3>Paired comparison</h3><div class="compare-controls"><label for="comparePolicy">Reference against</label><select id="comparePolicy"><option value="passive">Passive diagnosis</option><option value="scheduleOnly">Schedule-only active</option><option value="random">Random feasible experiments</option><option value="conventional">Conventional alarm</option></select><button id="compareBtn" class="button-orange">Run comparison</button></div><p class="compare-status">Same scenario, same hidden fault, same noise stream. Auto-approved for like-for-like evaluation.</p><div id="compareOutput">${state.compare ? compareMarkup(state.compare) : '<div class="empty-state">No paired replay requested yet.</div>'}</div></section></div>`;
  $('comparePolicy').value=state.comparePolicy; $('comparePolicy').onchange=e=>{state.comparePolicy=e.target.value;}; $('compareBtn').onclick=runComparison; if(state.compare) drawLossChart();
}
function compareMarkup(data) { const ref=data.reference, other=data.others?.find(x=>x.policy===state.comparePolicy)||data.others?.[0]; if(!other)return '<div class="empty-state">No comparison response.</div>'; const savedVsActive=other.versusReference?.netWaterSavedL ?? other.versusReference?.waterRecoveredL; return `<table class="judge-table"><thead><tr><th>Measure</th><th>FABTRACE active</th><th>${esc(other.label)}</th></tr></thead><tbody>${[['avoidable loss',`${whole(ref.metrics.avoidableLoss)} L`,`${whole(other.metrics.avoidableLoss)} L`],['water saved vs active','0 L (reference)',`${whole(savedVsActive)} L`],['identified',ref.metrics.identified,other.metrics.identified],['delay',`${whole(ref.metrics.delayMinutes)} min`,`${whole(other.metrics.delayMinutes)} min`],['outcome',ref.metrics.outcome,other.metrics.outcome],['caveat','simulated / placeholder prices',other.versusReference?.caveat || 'simulated']].map(r=>`<tr>${r.map((c,i)=>i===0?`<th>${esc(c)}</th>`:`<td>${esc(c ?? '—')}</td>`).join('')}</tr>`).join('')}</tbody></table><div class="loss-chart-wrap"><canvas id="lossChart" aria-label="Cumulative simulated loss comparison"></canvas></div>`; }
function drawLossChart() { const canvas=$('lossChart');if(!canvas||!state.compare)return;const {ctx,w,h}=setupCanvas(canvas),ref=state.compare.reference.lossSeries||[],other=state.compare.others?.find(x=>x.policy===state.comparePolicy)||state.compare.others?.[0];ctx.clearRect(0,0,w,h);const vals=[...ref,...(other?.lossSeries||[])].map(x=>x.cumulativeLossL).filter(finite),max=Math.max(1,...vals)*1.08,x=(t)=>t/(state.snap.clock.horizon||360)*w,y=v=>h-16-v/max*(h-26);const line=(rows,color)=>{ctx.strokeStyle=color;ctx.lineWidth=2;ctx.beginPath();rows.forEach((p,i)=>i?ctx.lineTo(x(p.t),y(p.cumulativeLossL)):ctx.moveTo(x(p.t),y(p.cumulativeLossL)));ctx.stroke();};line(ref,'#ef5b2a');line(other?.lossSeries||[],'#2d7775');ctx.fillStyle='#6d695f';ctx.font='11px Source';ctx.fillText('FABTRACE active',8,14);ctx.fillStyle='#2d7775';ctx.fillText(other?.label||'comparison',105,14);ctx.fillStyle='#6d695f';ctx.fillText('cumulative avoidable loss / L',8,h-3);}

function renderEvidence() {
  const root=$('evidenceContent'); if(state.evidenceError){root.innerHTML=`<div class="empty-state">Evidence could not be loaded: ${esc(state.evidenceError)}</div>`;return;}if(!state.evidence){root.innerHTML='<div class="empty-state">Loading stored benchmark evidence…</div>';return;}
  const d=state.evidence, suites=[['standard','Held-out standard suite',d.benchmark],['stress','Independent stress suite',d.stress]];
  root.innerHTML=`<div class="evidence-intro"><div><div class="judge-label">EVIDENCE / STORED RUNS</div><h1>Performance with the caveats attached.</h1><p>These are benchmark records from the repository, not live plant measurements. The stress suite deliberately breaks the controller’s assumptions; the negative economics use placeholder prices.</p></div><div class="evidence-meta">generated<br><strong>${esc(d.generated)}</strong><br>${esc(d.seeds)} / ${esc(d.node)}</div></div><div class="evidence-grid">${suites.map(([name,title,suite])=>evidenceSuiteMarkup(name,title,suite)).join('')}<section class="evidence-section full"><h3>Assumptions and limits</h3><div class="evidence-callout">FABTRACE is a synthetic six-tool, three-zone plant model. A correct simulated identification is not industrial validation, and an estimated saving is not a verified saving.</div><p class="evidence-small">The stress results retain the known weaknesses: intermittent faults are often unresolved; multiple simultaneous faults have no pair hypotheses; and 12 of 30 fault-free stress runs produced a false identification in the active arm. Verification catches some wrong corrections, but only after the intervention. See <code>VALIDATION_REPORT.md</code> and <code>SCIENTIFIC_METHODOLOGY.md</code> for the full protocol and provenance.</p><p class="evidence-small">Cost status: ${esc(d.costAssumptions?.status)}. Currency: ${esc(d.costAssumptions?.currency)}. Nothing here claims real fab economics.</p></section><section class="evidence-section full"><h3>Detectability frontier</h3><p class="evidence-small">Stored frontier for tool faults under the active policy. Cells are counts from ${esc(d.frontier?.k)} scenarios per cell, not rates.</p><table class="evidence-table"><thead><tr><th>Fault size / noise</th>${(d.frontier?.noises||[]).map(n=>`<th>${fmt(n,1)} L/min</th>`).join('')}</tr></thead><tbody>${(d.frontier?.magnitudes||[]).map((m,i)=>`<tr><th>${fmt(m,1)} L/min</th>${(d.frontier?.noises||[]).map((_,j)=>`<td>${esc(d.frontier.cells?.[i]?.[j]?.correct ?? '—')} / ${esc(d.frontier.cells?.[i]?.[j]?.n ?? '—')}</td>`).join('')}</tr>`).join('')}</tbody></table></section></div>`;
}
function evidenceSuiteMarkup(name,title,suite){const per=suite?.summary?.per||{}, keys=['active','passive','scheduleOnly','random','conventional','unmonitored'];return `<section class="evidence-section"><div class="eyebrow">${esc(name)}</div><h3>${esc(title)}</h3><p class="evidence-small">${esc(suite?.summary?.config?.n||'—')} paired scenarios. Metrics are simulator truth used for evaluation.</p><table class="evidence-table"><thead><tr><th>Policy</th><th>Correct</th><th>Wrong</th><th>Abstained</th><th>Loss / run</th><th>Recovered vs none</th></tr></thead><tbody>${keys.map(k=>{const s=per[k]||{};return `<tr class="${k==='active'?'active-row':''}"><td>${esc(s.label||k)}</td><td>${pct(s.correctRate)}</td><td>${pct(s.wrongRate)}</td><td>${pct(s.abstainRate)}</td><td>${whole(s.meanAvoidableLoss)} L</td><td>${whole(s.meanWaterRecovered)} L</td></tr>`;}).join('')}</tbody></table></section>`;}

function renderMethod() {
  $('methodContent').innerHTML=`<div class="method-hero"><div><div class="judge-label">METHOD / MEASUREMENT INSTRUMENT</div><h1>The schedule is part of the sensor.</h1><p>When T1 and T2 always run together, their water signatures are identical. FABTRACE does not guess harder. It proposes a permitted change to future operations so the explanations predict different meter readings.</p></div><div class="evidence-meta">contract 2.0.0<br>dependency-free / offline</div></div><div class="method-loop"><span>observe</span><span>detect</span><span>compare explanations</span><span class="key">design experiment</span><span class="key">operator decides</span><span>remeasure</span><span>recover or abstain</span><span>verify</span></div><div class="method-columns"><section class="method-section"><h3>What is measured</h3><p>The UPW-side signal is the shared header meter M1, supported by UPW tank level, make-up flow, zone pressure and MES tool state. Per-tool flows are expectations from schedule plus calibration, not sensor readings.</p><p>The visible residual is measured header flow minus expected header flow. A residual is evidence of an unexplained draw, not proof of a leak or a named tool.</p></section><section class="method-section"><h3>What the engine compares</h3><ul><li>H0 normal operation</li><li>six tool over-consumption hypotheses</li><li>three zone-leak hypotheses</li><li>shared meter bias</li></ul><p>Probabilities, credible sets, fit tests, experiment value and recovery verdicts are all returned by the public engine. The UI does not recalculate them.</p></section><section class="method-section"><h3>What stays honest</h3><ul><li>UPW and reclaim are different grades.</li><li>Shortage holds protect lots automatically.</li><li>Approval is not execution; execution is not proof.</li><li>Partial, failed and unverified recovery remain visible.</li><li>Truth and cost comparisons are judge-only and simulated.</li></ul></section></div><section class="method-section" style="margin-top:22px"><h3>Repository note</h3><p>The official PS09 problem statement was not included in this archive. The project’s traceability is explicitly provisional; supply the official statement before claiming complete compliance. The scientific inputs and synthetic assumptions are documented in <code>SCIENTIFIC_METHODOLOGY.md</code>.</p></section>`;
}

document.querySelectorAll('.nav-link').forEach(button => button.addEventListener('click',()=>setView(button.dataset.view)));
$('truthBtn').onclick=revealTruth; $('setupBtn').onclick=openSetup; $('resetBtn').onclick=()=>{state.playing=false;resetSession();}; $('stepBtn').onclick=()=>{state.playing=false;doStep();}; $('nextBtn').onclick=()=>{state.playing=false;nextDecision();}; $('playBtn').onclick=togglePlay;
$('speed').onchange=e=>{state.speed=Number(e.target.value);}; $('pauseOnDecision').onchange=e=>{state.pauseOnDecision=e.target.checked;};
$('setupConfirm').onclick=async event=>{event.preventDefault();const id=$('scenarioSelect').value;if(!id){$('setupError').textContent='Choose a scenario.';return;}$('setupDialog').close();try{await startSession(id);}catch(error){$('setupError').textContent=error.message;setStatus(`Scenario change failed: ${error.message}`,true);}};
$('setupDialog').addEventListener('click',event=>{if(event.target===event.currentTarget)event.currentTarget.close();});
window.addEventListener('resize',()=>{if(state.snap) {drawHistory();drawProbabilities();if(state.compare)drawLossChart();}});
window.addEventListener('keydown',event=>{if(event.target.closest('input,select,textarea,dialog'))return;if(event.key===' '){event.preventDefault();togglePlay();}else if(event.key==='ArrowRight'){state.playing=false;doStep();}else if(event.key.toLowerCase()==='n'){state.playing=false;nextDecision();}else if(event.key.toLowerCase()==='r'){state.playing=false;resetSession();}else if(event.key.toLowerCase()==='t'){revealTruth();}});

init();
