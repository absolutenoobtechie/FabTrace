// Judge-side results view. It is only called after the explicit truth reveal.
// Every value comes from the current session's engine truth/results/snapshot.

import { causeName, causeShort, esc, finite, num, plainText, whole } from './plain.js';

function componentText(component, t) {
  const from = finite(component.onset) ? (finite(t) && component.onset > t ? ` starting at minute ${component.onset} (not started yet)` : ` from minute ${component.onset}`) : '';
  const pattern = component.profile === 'ramp' ? ', growing slowly' : component.profile === 'intermittent' ? ', switching on and off' : '';
  if (component.type === 'tool') return `${causeName({ id: component.target })}: about ${num(component.magnitude, 1)} L/min extra${from}${pattern}.`;
  if (component.type === 'leak') return `${causeName({ id: component.target })}: about ${num(component.magnitude, 1)} L/min lost${from}${pattern}.`;
  if (component.type === 'bias') return `The shared meter read about ${num(component.magnitude * 100, 0)}% high${from}. No water was actually lost.`;
  return `${esc(component.type)} on ${esc(component.target)}${from}.`;
}

function concluded(metrics, snap) {
  const phase = snap?.status?.phase;
  const set = snap?.investigation?.credibleSet || [];
  if (metrics.identified) return `It named <b>${esc(causeShort(metrics.identified))}</b>${(metrics.identifiedAll || []).length > 1 ? ` (all named this shift: ${metrics.identifiedAll.map(id => esc(causeShort(id))).join(', ')})` : ''}.`;
  if (phase === 'no-model-fits') return 'It did not guess. No single explanation fitted, so it asked for an inspection.';
  if (phase === 'insufficient-evidence' || metrics.outcome === 'uncertain') return `It did not guess${set.length ? ` between <b>${set.map(id => esc(causeShort(id))).join(', ')}</b>` : ''} and asked for an inspection.`;
  if (metrics.detected) return 'It raised an alarm but had not named a cause yet.';
  if (metrics.outcome === 'missed') return 'Too small for FABTRACE to see.';
  return 'It saw nothing it could act on and stayed quiet.';
}

function recoveryLabel(metrics) {
  const verdicts = metrics.recoveryVerdicts || [];
  if (verdicts.includes('verified')) return 'Verified';
  if (verdicts.length) return verdicts.join(', ');
  return metrics.corrections ? 'Not verified' : 'Not needed';
}

function stageState(metrics, snap) {
  const phase = snap?.status?.phase;
  const corrections = snap?.corrections || [];
  const recovery = metrics.recoveryVerdicts || [];
  const detected = metrics.detected === true || ['investigating', 'resolved', 'insufficient-evidence', 'no-model-fits'].includes(phase);
  const investigated = Boolean(metrics.identified || (snap?.experiments || []).length || ['insufficient-evidence', 'no-model-fits'].includes(phase));
  const applied = corrections.length > 0;
  const verified = recovery.includes('verified');
  const meterOnly = corrections.some(item => item.kind === 'flag' && item.status === 'applied');
  return [
    ['Problem detected', detected ? 'done' : 'neutral', detected ? 'An abnormal reading was confirmed.' : 'No abnormal usage was confirmed.'],
    ['Cause investigated', investigated ? (metrics.identified ? 'done' : 'limited') : 'waiting', investigated ? (metrics.identified ? 'The evidence named a cause.' : 'The evidence stayed insufficient.') : 'The engine did not open an investigation.'],
    ['Solution applied', applied ? 'done' : 'waiting', applied ? 'The approved action was applied.' : 'No corrective action was applied.'],
    ['Recovery verified', verified ? 'done' : meterOnly ? 'neutral' : corrections.length ? 'limited' : 'waiting', verified ? 'Fresh readings confirmed recovery.' : meterOnly ? 'Meter correction applied; equipment recovery was not needed.' : corrections.length ? 'The action was not verified as recovered.' : 'No recovery action was reached.'],
  ];
}

function sequence(metrics, snap) {
  return `<ol class="ir-sequence">${stageState(metrics, snap).map(([label, state, note], index) => `<li class="is-${state}"><span class="ir-step-number">${index + 1}</span><div><b>${esc(label)}</b><small>${esc(note)}</small></div><em>${state === 'done' ? 'Done' : state === 'limited' ? 'Limited' : state === 'neutral' ? 'Not needed' : 'Not reached'}</em></li>`).join('')}</ol>`;
}

function allocationResults(metrics, snap) {
  const scenario = `${snap?.session?.scenario?.id || ''} ${snap?.session?.scenario?.name || ''}`;
  const shortage = /dry|squeeze|shortage/i.test(scenario) || [metrics.scrubberShortL, metrics.coolingShortL, metrics.utilityShort].some(value => finite(value) && value > 0);
  if (!shortage) return '';
  const mode = metrics.allocationMode === 'optimized' ? 'constrained allocation' : 'default priority rule';
  const scrubber = finite(metrics.scrubberShortL) ? whole(metrics.scrubberShortL, ' L') : '—';
  const utility = finite(metrics.utilityShort) ? whole(metrics.utilityShort, ' L') : '—';
  const late = finite(metrics.lateStarts) ? whole(metrics.lateStarts) : '—';
  const lots = finite(metrics.lotsCompleted) ? whole(metrics.lotsCompleted) : '—';
  const shortfall = finite(metrics.scrubberShortL) && metrics.scrubberShortL > 0 ? `The run recorded ${scrubber} of scrubber shortfall${finite(metrics.scrubberShortPreventableL) && metrics.scrubberShortPreventableL === 0 ? ', unavoidable under the model rule' : ', including a preventable share'}.` : 'No scrubber shortfall was recorded in this run.';
  return `<section class="ir-allocation"><p class="eyebrow">WHEN WATER RUNS SHORT</p><h3>Water was shared by the ${esc(mode)}.</h3><div class="ir-flow"><span><b>UPW</b> → production</span><span><b>Reclaim</b> → compatible utility use</span><span><b>Short supply</b> → less urgent lots wait</span></div><p>${esc(shortfall)} Utility shortfall: ${utility}. The engine completed ${lots} lots and recorded ${late} late starts.</p><small>Grade separation and production holds come from the live allocation model; this is not a chemical-quality measurement.</small></section>`;
}

function finalVerdict(metrics, truthIds, snap) {
  const phase = snap?.status?.phase;
  const live = !snap?.clock?.done && !['resolved', 'insufficient-evidence', 'no-model-fits'].includes(phase);
  if (live) return 'Too early to score: the investigation is still running.';
  if (metrics.outcome === 'correct') return `FABTRACE got it right: it identified ${esc(causeShort(metrics.identified))}, applied the approved action and ${metrics.recoveryVerdicts?.includes('verified') ? 'verified recovery.' : 'reported the action without a verified recovery.'}`;
  if (metrics.outcome === 'quiet') return 'Nothing was broken. FABTRACE stayed quiet and did not recommend maintenance.';
  if (metrics.outcome === 'missed') return 'Too small for FABTRACE to see. It did not invent a cause.';
  if (metrics.outcome === 'uncertain' || phase === 'insufficient-evidence' || phase === 'no-model-fits') return `FABTRACE did not guess${truthIds.length ? `; it left the case for inspection while ${truthIds.map(id => esc(causeShort(id))).join(', ')} remained possible.` : ' and left the case for inspection.'}`;
  if (metrics.outcome === 'false-identification' || metrics.outcome === 'incorrect') return 'FABTRACE named a cause, but the revealed result shows that the identification was incorrect.';
  if (metrics.outcome === 'alarm-only') return 'FABTRACE detected a problem but did not have enough time to locate it.';
  return `The run ended with ${esc(metrics.outcome || 'no scored outcome')}.`;
}

/**
 * Render the compact revealed-results experience. The function is only called
 * after the explicit Judge reveal, so hidden truth remains sealed beforehand.
 */
export function revealComparison(truth, results, snap) {
  if (!truth) return '';
  const metrics = results?.metrics || {};
  const components = truth.components || [];
  const truthIds = metrics.truthIds || components.map(item => item.hypothesis).filter(Boolean);
  const scenario = snap?.session?.scenario?.name || 'this case';
  const ledger = truth.ledger || {};
  const corrections = snap?.corrections || [];
  const phase = snap?.status?.phase;
  const live = !snap?.clock?.done && !['resolved', 'insufficient-evidence', 'no-model-fits'].includes(phase);
  const actual = components.length ? `<ul>${components.map(item => `<li>${componentText(item, snap?.clock?.t)}</li>`).join('')}</ul>` : '<p>Nothing was broken. This case tested normal operation or scarce-water sharing.</p>';
  const recovery = recoveryLabel(metrics);
  const metricsBlock = `<div class="ir-metrics"><div><b>${whole(ledger.avoidableLossL, ' L')}</b><span>water lost</span><small>simulator truth</small></div><div><b>${whole(metrics.delayMinutes, ' min')}</b><span>production delay</span><small>reported by the engine</small></div><div><b>${whole(metrics.violations)}</b><span>safety violations</span><small>reported by the engine</small></div><div><b>${esc(recovery)}</b><span>recovery status</span><small>fresh readings</small></div></div>`;
  return `<section class="ir-results" aria-label="The Investigation results"><header class="ir-header"><p class="eyebrow">JUDGE VIEW / TRUTH REVEALED · ${esc(scenario)}</p><h1>The Investigation — Results</h1><p>The hidden truth is shown here only because the Judge reveal was explicitly opened. FABTRACE never received it during the run.</p></header><section class="ir-section ir-problem"><p class="eyebrow">A / WHAT WENT WRONG?</p><h2>The factory's hidden situation</h2><div class="ir-cause">${actual}</div></section><section class="ir-section"><p class="eyebrow">B / WHAT FABTRACE DISCOVERED</p><h2>From signal to answer</h2>${sequence(metrics, snap)}${live ? '<p class="ir-live-note">The run is still in progress. Completed stages are not predicted.</p>' : ''}</section><section class="ir-section"><p class="eyebrow">C / WHAT DIFFERENCE DID FABTRACE MAKE?</p><h2>Four facts from this run</h2>${metricsBlock}</section>${allocationResults(metrics, snap)}<section class="ir-section ir-verdict"><p class="eyebrow">D / FINAL VERDICT</p><h2>${live ? 'The investigation is still running.' : 'What the engine can support'}</h2><p>${finalVerdict(metrics, truthIds, snap)}</p>${corrections.length ? `<small>Action record: ${corrections.map(item => esc(plainText(item.summary || item.kind))).join(' · ')}</small>` : ''}</section><p class="ir-disclaimer">Simulated factory result. The Judge view reveals simulator truth for evaluation; it is not a security boundary.</p></section>`;
}
