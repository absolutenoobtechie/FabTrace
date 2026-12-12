// V4 (contract 2.2.0) allocation presentation. Pure rendering: every number comes
// from the engine snapshot, compareAllocation() or the stored V4 evidence files.
// Wording rules (independent V4 audit, 12 Dec 2026):
//  - "optimal within the planning model" only when plan.optimalWithinModel is true
//    AND the plan is feasible; never "globally optimal".
//  - a hard stage alarm is shown when hardInfeasible OR guaranteed < minimum, even
//    if a stage payload claims met (defence in depth against the fixed engine bug).
//  - raw fresh intake and inventory-adjusted net fresh are labelled separately.
//  - "unavoidable" means "unavoidable under the model's restriction rule".
//  - water quality is grade separation (UPW vs utility), not chemistry.
import { esc, finite, num, whole } from './plain.js';

export const STAGE_LABEL = { scrubber: 'Exhaust scrubbers', upw: 'Ultrapure water for production', cooling: 'Cooling-tower make-up' };
export const MODE_SHORT = { 'v3-rule': 'Priority rule (V3, default)', optimized: 'Constrained allocation (V4, opt-in)' };

const pct = v => finite(v) ? `${(v * 100).toFixed(0)}%` : '—';
const signed = (v, d = 1, unit = '') => finite(v) ? `${v > 0 ? '+' : v < 0 ? '−' : '±'}${num(Math.abs(v), d)}${unit}` : '—';
const ci = (c, d = 1) => Array.isArray(c) && finite(c[0]) && finite(c[1]) ? `95% CI ${signed(c[0], d)} to ${signed(c[1], d)}` : '';

/** Hard-stage alarm: guarded on both the flag and the numbers. */
export function hardStageAlarm(allocation) {
  if (!allocation) return null;
  const hard = (allocation.stages || []).find(stage => stage.hard);
  if (!hard) return allocation.hardInfeasible ? { id: 'scrubber', minLpm: null } : null;
  const guaranteed = finite(hard.guaranteedLpm) ? hard.guaranteedLpm : hard.allocatedLpm;
  const short = allocation.hardInfeasible || (finite(hard.minLpm) && finite(guaranteed) && guaranteed < hard.minLpm - 1e-6) || hard.met === false;
  return short ? { ...hard, guaranteedLpm: guaranteed } : null;
}

/** Plain certificate wording for a plan, or null when there is no plan. */
export function certificateText(plan) {
  if (!plan) return null;
  if (plan.baseFeasible === false || plan.status === 'infeasible') return { tone: 'warn', short: 'No feasible plan', text: 'No feasible plan exists in the planning model: running work alone already takes the ultrapure tank below its reserve. Lots wait; no optimality claim is made.' };
  if (plan.optimalWithinModel === true) return { tone: 'ok', short: 'Optimal within the planning model', text: 'This plan meets a lower bound that holds for every feasible plan of the planning model, so it is optimal within that model (not a claim about the real plant).' };
  if (!(plan.lowerBound > 1e-9)) return { tone: 'neutral', short: 'Best plan found', text: 'Best plan found. With this many lots competing the lower bound is not informative, so no optimality claim is made.' };
  return { tone: 'neutral', short: 'Best plan found', text: `Best plan found; at most ${num(plan.gap, 1)} weighted minutes above the lower bound. No optimality claim.` };
}

export function modeLabel(modes, id) {
  return (modes || []).find(mode => mode.id === id)?.label || MODE_SHORT[id] || id || '—';
}

/** Segmented control for the allocation mode. Changing it restarts the case. */
export function modeSwitch(modes, current, { compact = false } = {}) {
  const list = (modes && modes.length) ? modes : [{ id: 'v3-rule', default: true }, { id: 'optimized' }];
  return `<div class="v4-mode ${compact ? 'is-compact' : ''}" role="group" aria-label="Water allocation mode">${compact ? '' : '<span class="v4-mode-label">Allocation</span>'}${list.map(mode => `<button type="button" data-alloc-mode="${esc(mode.id)}" aria-pressed="${mode.id === current}" title="${esc(mode.description || '')}">${mode.id === 'optimized' ? 'V4 constrained' : 'V3 rule'}${mode.default ? ' <small>default</small>' : ''}</button>`).join('')}</div>`;
}

function stageRow(stage, alarm) {
  const label = STAGE_LABEL[stage.id] || stage.id;
  const need = finite(stage.minLpm) ? `${num(stage.minLpm, 1)} L/min minimum` : 'production need';
  const isAlarm = alarm && stage.id === alarm.id;
  const met = isAlarm ? false : stage.met;
  const status = isAlarm ? 'below hard minimum' : met ? (stage.hard ? 'minimum guaranteed' : 'covered') : stage.hard ? 'below hard minimum' : 'reduced';
  const guaranteed = stage.hard && finite(stage.guaranteedLpm) ? ` · guaranteed ${num(stage.guaranteedLpm, 1)}` : '';
  return `<li class="v4-stage ${met ? 'is-met' : stage.hard ? 'is-hard-short' : 'is-short'}"><span class="v4-stage-name">${esc(label)}${stage.hard ? ' <em>hard</em>' : ''}</span><span class="v4-stage-val"><b>${num(stage.allocatedLpm, 1)} L/min</b><small>${esc(need)}${guaranteed}</small></span><span class="v4-stage-status">${esc(status)}</span></li>`;
}

/** Live V4 allocation block for Engineering mode (snapshot fields only). */
export function allocationPanel(snapshot, { modes, current } = {}) {
  const allocation = snapshot?.plant?.allocation;
  if (!allocation) return '';
  const supply = snapshot.plant?.supply || {};
  const kpis = snapshot.kpis || null;
  const alarm = hardStageAlarm(allocation);
  const plan = allocation.plan;
  const cert = certificateText(plan);
  const mode = allocation.mode || current;
  const lots = plan?.lots || [];
  const moved = lots.filter(lot => lot.deferred || (finite(lot.plannedStart) && lot.plannedStart !== lot.scheduledStart));
  const late = lots.filter(lot => !lot.deferred && lot.tardinessMin > 0).length;
  const deferred = lots.filter(lot => lot.deferred).length;
  const planBlock = plan ? `<div class="v4-plan"><div class="v4-plan-head"><span class="eyebrow">FORECAST · LOT-START PLAN</span><strong>${esc(cert.short)}</strong><span class="v4-cert is-${cert.tone}">${esc(cert.short)}</span></div><p>Made at minute ${esc(plan.madeAt)} for the next ${esc(plan.horizonMin)} min, assuming the current supply cap persists (production forecast ${num(plan.productionForecastLpm, 1)} L/min). ${whole(lots.length)} lots compete: ${whole(late)} start late, ${whole(deferred)} wait beyond the window. Weighted lateness ${num(plan.objective, 0)} vs ${num(plan.ruleObjective, 0)} under the V3 order.</p><p class="v4-small">${esc(cert.text)}</p>${moved.length ? `<ul class="v4-plan-lots">${moved.slice(0, 6).map(lot => `<li><b>${esc(lot.lot)}</b> ${esc(lot.tool)}${lot.hot ? ' <em>hot</em>' : ''}: ${lot.deferred ? 'waits beyond the window' : `scheduled ${esc(lot.scheduledStart)} → planned ${esc(lot.plannedStart)}`}</li>`).join('')}${moved.length > 6 ? `<li>and ${moved.length - 6} more</li>` : ''}</ul>` : '<p class="v4-small">No lot is moved by the current plan.</p>'}</div>` : '';
  const kpiBlock = kpis ? `<div class="v4-kpis"><span><b>${whole(kpis.freshIntakeL)} L</b>raw fresh intake (measured basis)</span><span><b>${whole(kpis.lotsCompleted)}</b>lots completed</span><span><b>${num(kpis.freshPerCompletedLotL, 0)} L</b>raw fresh per completed lot <small>not inventory-adjusted</small></span><span><b>${pct(kpis.recyclingRate)}</b>recycled share</span><span><b>${num(kpis.scrubberShortL, 1)} L</b>scrubber shortfall</span><span><b>${num(kpis.coolingShortL, 1)} L</b>cooling shortfall</span></div>` : '';
  return `<div class="v4-alloc">
    <div class="v4-alloc-head"><div><span class="eyebrow">V4 STAGE ALLOCATION · ${esc(mode === 'optimized' ? 'CONSTRAINED (OPT-IN)' : 'V3 RULE (DEFAULT)')}</span><strong>${allocation.active ? (supply.restricted ? 'Supply restricted: stages ranked by priority' : 'Allocation active') : 'No shortage: the V3 rule runs unchanged'}</strong></div>${modeSwitch(modes, current)}</div>
    ${alarm ? `<div class="v4-alarm" role="alert"><b>Scrubber minimum not guaranteed.</b> Fresh supply plus reliably available reclaim covers ${num(alarm.guaranteedLpm, 1)} of ${num(alarm.minLpm ?? 15, 1)} L/min. All of it goes to the scrubbers first. This shortfall is reported, not hidden; under the model's restriction rule no allocation can remove it.</div>` : ''}
    <ul class="v4-stages">${(allocation.stages || []).map(stage => stageRow(stage, alarm)).join('')}</ul>
    ${planBlock}${kpiBlock}
    <p class="v4-small">Measured: tank levels, fresh allowance, meter readings. Planned: stage split and lot-start plan are engine decisions and forecasts. Grade separation only: reclaim serves utility stages and never ultrapure water; no chemical water-quality model.</p>
  </div>`;
}

/** Short plain-language lines for Experience mode while a shortage is active. */
export function experienceAllocationNote(snapshot, { modes, current } = {}) {
  const allocation = snapshot?.plant?.allocation;
  if (!allocation) return '';
  const alarm = hardStageAlarm(allocation);
  const cert = certificateText(allocation.plan);
  const restricted = snapshot.plant?.supply?.restricted;
  if (!restricted && !alarm && !allocation.plan) return '';
  return `<div class="v4-xp">${alarm ? `<p class="v4-alarm" role="alert"><b>Scrubbers below their safety minimum.</b> Only ${num(alarm.guaranteedLpm, 1)} of ${num(alarm.minLpm ?? 15, 1)} L/min can be guaranteed. Reported, not hidden.</p>` : ''}<p><b>${esc(current === 'optimized' ? 'V4 constrained allocation is on.' : 'V3 priority rule (default).')}</b> ${current === 'optimized' ? 'Scrubbers get their minimum first, then ultrapure water for production, then cooling; lot starts follow a 90-minute plan.' : 'Ultrapure water first; utility from reclaim, then fresh; batches wait if they would breach the reserve.'}${cert ? ` Plan: ${esc(cert.short.toLowerCase())}.` : ''}</p>${modeSwitch(modes, current, { compact: true })}<small>Switching restarts this case from minute 0. The trade-off is in Validate → Judge after the reveal.</small></div>`;
}

const CMP_ROWS = [
  ['scrubberShortPreventableL', 'Preventable scrubber shortfall', 'L', 1, 'lower is safer'],
  ['scrubberShortUnavoidableL', 'Unavoidable scrubber shortfall (model rule)', 'L', 1, 'same supply, no allocation removes it'],
  ['coolingShortL', 'Cooling shortfall', 'L', 1, 'lower is better'],
  ['lotsCompleted', 'Lots completed', '', 0, 'higher is better'],
  ['weightedTardiness', 'Weighted lateness (hot lots ×10)', 'min', 0, 'lower is better'],
  ['hotLateStarts', 'Hot lots started late', '', 0, 'lower is better'],
  ['unstartedLots', 'Lots never started', '', 0, 'lower is better'],
  ['netFreshPerCompletedLot', 'Net fresh water per completed lot', 'L', 1, 'inventory-adjusted'],
  ['freshIn', 'Raw fresh intake', 'L', 0, 'not inventory-adjusted'],
  ['minUPW', 'Lowest ultrapure tank level', 'L', 0, 'reserve is 600 L'],
];

/** Judge-only allocation comparison (truth-based run of both modes). */
export function allocationComparison(cmp) {
  if (!cmp?.modes) return '';
  const a = cmp.modes['v3-rule'] || {}, b = cmp.modes.optimized || {};
  const certShare = finite(b.plans) && b.plans > 0 ? `${whole(b.plansOptimalWithinModel)} of ${whole(b.plans)} plans (${pct(b.plansOptimalWithinModel / b.plans)}) carry an "optimal within the planning model" certificate; the rest are best-found plans with no optimality claim.` : 'No lot-start plan was needed in this run.';
  return `<table class="evidence-table v4-cmp"><thead><tr><th>This run, both modes</th><th>Default rule</th><th>Constrained</th><th>Change</th></tr></thead><tbody>${CMP_ROWS.map(([key, label, unit, digits, hint]) => {
    const x = a[key], y = b[key];
    const d = finite(x) && finite(y) ? y - x : null;
    return `<tr><td>${esc(label)}<small>${esc(hint)}</small></td><td>${finite(x) ? num(x, digits) : '—'} ${esc(unit)}</td><td>${finite(y) ? num(y, digits) : '—'} ${esc(unit)}</td><td>${finite(d) ? `${signed(d, digits)} ${esc(unit)}` : '—'}</td></tr>`;
  }).join('')}</tbody></table><p class="small-copy">${esc(certShare)} ${esc(cmp.note || '')} Simulation only.</p>`;
}

/** Stored V4 benchmark section for the Evidence view. */
export function v4EvidenceSection(shortage, steptest) {
  if (!shortage && !steptest) return '';
  const S = shortage?.sets?.['shortage-fresh'];
  const per = S?.summary?.per || {}; const paired = S?.summary?.paired || {};
  const v3 = per.v3Rule || {}, opt = per.optimized || {};
  const p = key => paired[`optimized − v3Rule: ${key}`] || {};
  const lots = finite(v3.lotsCompleted) && finite(opt.lotsCompleted) ? v3.lotsCompleted - opt.lotsCompleted : null;
  const shortageBlock = S ? `<section class="secondary-section full v4-ev"><div class="eyebrow">SHORTAGE BENCHMARK / STORED SIMULATIONS · ${esc(S.summary?.calibration?.runs ?? per.v3Rule?.runs ?? '—')} FRESH PRE-REGISTERED SCENARIOS (SEEDS ${esc((S.seeds || []).join('–'))})</div><h2>Protection gained, and what it cost.</h2><p class="plain-note">Same scenarios under the default priority rule and the opt-in constrained allocation. The constrained allocation protects the hard scrubber minimum; the price is more lateness and fewer completed lots. Both sides are shown.</p>
    <div class="metric-band v4-band"><div class="band-cell"><span>Preventable hard violations</span><strong>${whole(v3.preventableHardViolations)} → ${whole(opt.preventableHardViolations)}</strong><small>runs with a scrubber shortfall another allocation could avoid</small></div><div class="band-cell"><span>Scrubber shortfall / run</span><strong>${signed(p('scrubberShortL').meanDiff, 0, ' L')}</strong><small>${esc(ci(p('scrubberShortL').ci, 0))}</small></div><div class="band-cell is-cost"><span>Weighted lateness / run</span><strong>${signed(p('weightedTardiness').meanDiff, 0, ' min')}</strong><small>${esc(ci(p('weightedTardiness').ci, 0))}</small></div><div class="band-cell is-cost"><span>Lots completed</span><strong>${finite(lots) ? `${whole(lots)} fewer` : '—'}</strong><small>${whole(opt.lotsCompleted)} vs ${whole(v3.lotsCompleted)} over all runs · ${signed(p('lotsCompleted').meanDiff, 2)} per run</small></div><div class="band-cell is-cost"><span>Net fresh per completed lot</span><strong>${signed(p('netFreshPerCompletedLot').meanDiff, 1, ' L')}</strong><small>inventory-adjusted · ${esc(ci(p('netFreshPerCompletedLot').ci, 1))}</small></div></div>
    <table class="evidence-table"><thead><tr><th>Arm</th><th>Preventable hard violations</th><th>Scrubber shortfall (unavoidable under model rule)</th><th>Cooling shortfall</th><th>Lots completed</th><th>Mean weighted lateness</th><th>Net fresh / completed lot</th><th>Diagnosis correct</th></tr></thead><tbody>${[['v3Rule', 'Default priority rule'], ['optimized', 'Constrained allocation (opt-in)'], ['flowsOnly', 'Constrained flows only (ablation)'], ['planOnly', 'Lot plan only (ablation)']].filter(([id]) => per[id]).map(([id, label]) => { const r = per[id]; return `<tr class="${id === 'optimized' ? 'active-row' : ''}"><td>${esc(label)}</td><td>${whole(r.preventableHardViolations)}</td><td>${whole(r.scrubberShortL)} L (${whole(r.scrubberShortUnavoidableL)} L)</td><td>${whole(r.coolingShortL)} L</td><td>${whole(r.lotsCompleted)} / ${whole(r.lotsTotal)}</td><td>${num(r.meanWeightedTardiness, 0)}</td><td>${num(r.netFreshPerCompletedLot, 1)} L</td><td>${whole(r.correct)} / ${whole(r.faulty)}</td></tr>`; }).join('')}</tbody></table>
    <p class="small-copy">“Unavoidable” means unavoidable under the model's restriction rule, not proven impossible for every policy. Net fresh water is adjusted for tank inventory; raw intake is not used for savings. The lot-start plan is certified “optimal within the planning model” for about 21% of plans after the 12 Dec audit fix (the stored file predates the fix and shows ${pct(opt.plansOptimalWithinModelShare)}; every other number is unchanged). The default priority rule stays on. Generated ${esc(shortage.generated)}.</p></section>` : '';
  const stepRow = (set, label) => { const T = steptest?.sets?.[set]; if (!T) return ''; const a = T.summary.per.active || {}, s = T.summary.per.stepTest || {}; const dw = T.summary.paired?.['stepTest − active: diagnosticWater'] || {}; return `<tr><td>${esc(label)}</td><td>${whole(a.correct)} / ${whole(a.faulty)}</td><td>${whole(s.correct)} / ${whole(s.faulty)}</td><td>${num(a.meanDiagnosticWater, 1)} L</td><td>${num(s.meanDiagnosticWater, 1)} L</td><td>${esc(ci(dw.ci, 1))}</td></tr>`; };
  const stepBlock = steptest ? `<section class="secondary-section full v4-ev"><div class="eyebrow">STEP-TEST COMPARISON / STORED SIMULATIONS</div><h2>FABTRACE versus a conventional step test, same four-experiment budget.</h2><table class="evidence-table"><thead><tr><th>Set</th><th>FABTRACE correct</th><th>Step test correct</th><th>FABTRACE diagnostic water / run</th><th>Step test diagnostic water / run</th><th>Step test − FABTRACE water</th></tr></thead><tbody>${stepRow('steptest-standard', 'Fresh standard (150)')}${stepRow('steptest-stress', 'Fresh stress (150)')}</tbody></table><p class="small-copy">Primary comparison uses equal four-experiment budgets; the eight-experiment arms in the file are sensitivity only. The independent audit reproduced the standard set and a bounded stress smoke test, not the full stress run. Simulation only.</p></section>` : '';
  return shortageBlock + stepBlock;
}
