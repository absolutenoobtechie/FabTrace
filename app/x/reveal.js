// Judge-side "what was hidden" comparison. Imported ONLY by the controller (app/v3-main.js),
// which owns the explicit reveal. Experience Mode never imports this file: it receives the
// finished HTML through api.revealPanel() after the viewer clicks "Reveal what was hidden".
// Every value comes from the CURRENT session's engine truth/results; nothing is hard-coded per scenario.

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
  if (phase === 'no-model-fits') return 'No single explanation fitted, so it named nothing and asked for an inspection.';
  if (phase === 'insufficient-evidence' || metrics.outcome === 'uncertain') return `It refused to guess${set.length ? ` between <b>${set.map(id => esc(causeShort(id))).join(', ')}</b>` : ''} and asked for an inspection.`;
  if (metrics.detected) return 'It raised an alarm but had not named a cause yet.';
  return 'It saw nothing it could act on and stayed quiet.';
}

function verdict(metrics, truthIds, snap) {
  const set = snap?.investigation?.credibleSet || [];
  switch (metrics.outcome) {
    case 'correct': return ['good', 'Yes. It named the real cause.'];
    case 'incorrect': return ['bad', 'No. It named the wrong cause.'];
    case 'quiet': return ['good', 'Yes. Nothing was wrong and it stayed quiet.'];
    case 'dismissed': return ['good', 'Yes. It checked an alarm and correctly let it go.'];
    case 'false-alarm': return ['bad', 'No. It raised an alarm, but nothing was wrong.'];
    case 'false-identification': return ['bad', 'No. It blamed equipment, but nothing was wrong.'];
    case 'uncertain': {
      const covered = truthIds.length && truthIds.every(id => set.includes(id));
      return ['honest', covered ? `It did not guess, and the real cause (${truthIds.map(id => esc(causeShort(id))).join(', ')}) is among the stations it asked to inspect.` : 'It did not guess. The real cause needs the human inspection it requested.'];
    }
    case 'alarm-only': return ['honest', 'It noticed the problem but could not locate it in time.'];
    case 'missed': return ['bad', 'Missed. The fault stayed too small to separate from meter noise.'];
    default: return ['honest', esc(metrics.outcome || 'Not scored yet.')];
  }
}

/**
 * @param truth   session.revealTruth() of the current session
 * @param results session.results() of the current session
 * @param snap    current snapshot (operator side: phase, credible set, corrections)
 */
export function revealComparison(truth, results, snap) {
  if (!truth) return '';
  const metrics = results?.metrics || {};
  const components = truth.components || [];
  const truthIds = metrics.truthIds || components.map(item => item.hypothesis).filter(Boolean);
  const scenario = snap?.session?.scenario?.name || 'this case';
  const corrections = snap?.corrections || [];
  // A reveal before the engine's verdict is a snapshot, not a score: don't call it right or wrong yet.
  const phase = snap?.status?.phase;
  const live = !snap?.clock?.done && !['resolved', 'insufficient-evidence', 'no-model-fits'].includes(phase);
  const [tone, verdictText] = live ? ['honest', 'Too early to score: the investigation is still running.'] : verdict(metrics, truthIds, snap);
  const actual = components.length
    ? `<ul>${components.map(item => `<li>${componentText(item, snap?.clock?.t)}</li>`).join('')}</ul>`
    : `<p>Nothing was broken.${snap?.plant?.supply?.restricted || /dry|squeeze|shortage/i.test(snap?.session?.scenario?.id || '') ? ' This case tests sharing scarce water, not finding a fault.' : ''}</p>`;
  const action = corrections.length
    ? corrections.map(item => `${esc(plainText(item.summary || item.kind))} <i>(${esc(item.status)})</i>`).join('<br>')
    : 'None. No equipment was touched.';
  const verdicts = metrics.recoveryVerdicts || [];
  const recovery = verdicts.length ? verdicts.map(item => esc(item)).join(', ') : corrections.length ? 'Not measured yet.' : 'Not applicable.';
  const whyText = live ? '' : metrics.outcome === 'missed' ? 'The extra draw never rose clearly above the meter’s own noise, so no alarm was justified.'
    : metrics.outcome === 'alarm-only' ? 'The alarm came too late in the shift to locate the source.'
    : metrics.outcome === 'uncertain' ? (snap?.status?.phase === 'no-model-fits' ? 'More than one thing was wrong at once; each explanation assumes a single problem.' : 'The suspects produced the same meter readings and no permitted test separated them.') : '';
  const why = whyText ? `<div><dt>Why it could not say</dt><dd>${whyText}</dd></div>` : '';
  const ledger = truth.ledger || {};
  return `<section class="xp-reveal" data-tone="${tone}" aria-label="What was hidden">
    <p class="xp-reveal-kicker">Hidden truth revealed · ${esc(scenario)} · minute ${esc(snap?.clock?.t)}</p>
    <h3>${live ? 'Mid-shift look behind the curtain.' : tone === 'good' ? 'FABTRACE got it right.' : metrics.outcome === 'missed' ? 'Too small for FABTRACE to see.' : tone === 'bad' ? 'FABTRACE got this one wrong.' : 'FABTRACE stayed honest.'}</h3>
    <dl class="xp-result-rows">
      <div><dt>What was actually wrong</dt><dd>${actual}</dd></div>
      <div><dt>What FABTRACE concluded</dt><dd>${concluded(metrics, snap)}</dd></div>
      <div><dt>Was it correct?</dt><dd>${verdictText}</dd></div>
      ${why}
      <div><dt>Corrective action</dt><dd>${action}</dd></div>
      <div><dt>Recovery verified?</dt><dd>${recovery}</dd></div>
      <div><dt>Water lost to the hidden fault</dt><dd>${whole(ledger.avoidableLossL)} L so far <small>(simulator truth)</small></dd></div>
    </dl>
  </section>`;
}
