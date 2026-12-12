// "The schedule becomes a sensor" — two-layer story chart (slim schedule strip +
// shared meter chart with corner belief meter) and a toggleable full technical view.
// Drawn only from engine snapshot data; nothing here knows the hidden fault.

import { causeShort, esc, finite, num, shortTool } from './plain.js';
import { ambiguousPair, proposalSeparation } from './stages.js';

const W = 1000;
const L = 104;
const R = 148; // space on the right for direct line-end labels

let showFullTechnical = false;
if (typeof document !== 'undefined') {
  document.addEventListener('click', event => {
    const btn = event.target.closest?.('[data-ins-tech]');
    if (!btn) return;
    showFullTechnical = !showFullTechnical;
    const host = btn.closest('.xp-instrument');
    if (!host) return;
    const simple = host.querySelector('.ins-simple-view');
    const full = host.querySelector('.ins-full-view');
    if (simple && full) {
      simple.hidden = showFullTechnical;
      full.hidden = !showFullTechnical;
      btn.setAttribute('aria-pressed', String(showFullTechnical));
      btn.textContent = showFullTechnical ? 'Back to story view' : 'Show full technical view';
    }
  });
}

function toolsFor(id, topology) {
  if (/^T\d$/.test(id)) return [id];
  if (/^Z\d$/.test(id)) return topology?.zones?.find(zone => zone.id === id)?.tools || [];
  return [];
}

export function instrumentData(snapshot, topology) {
  const incident = snapshot?.status?.incident;
  const pending = snapshot?.pendingApproval?.category === 'experiment' ? snapshot.pendingApproval : null;
  const experiment = [...(snapshot?.experiments || [])].reverse().find(item => item.incident === incident) || null;
  const pair = pending?.experiment && experiment?.status !== 'running'
    ? (ambiguousPair(snapshot) || experiment?.target?.pair)
    : (experiment?.target?.pair || ambiguousPair(snapshot));
  if (!pair) return null;

  const plan = pending?.experiment || experiment?.plan || null;
  const t = snapshot.clock.t;
  let series = null;
  let source = '';
  if (experiment?.preview && !pending) {
    series = experiment.preview.withChange.map(row => ({ t: row.t, expected: row.expected, a: row.a, b: row.b }));
    source = 'experiment preview (with the change)';
  } else if (snapshot.traces?.hypotheses?.includes(pair[0]) && snapshot.traces?.hypotheses?.includes(pair[1])) {
    series = [...(snapshot.traces.past || []), ...(snapshot.traces.future || [])].map(row => ({
      t: row.t,
      expected: row.expected,
      a: row.byHypothesis?.[pair[0]],
      b: row.byHypothesis?.[pair[1]],
    }));
    source = 'engine predictions (current schedule)';
  }

  let t0;
  let t1;
  if (series?.length && experiment?.preview && !pending) {
    const split = series.filter(row => finite(row.a) && finite(row.b) && Math.abs(row.a - row.b) > 0.5);
    if (split.length) { t0 = split[0].t - 12; t1 = split.at(-1).t + 14; }
  }
  if (t0 == null && plan && finite(plan.fromMinute)) {
    t0 = Math.min(plan.fromMinute, plan.toMinute ?? plan.fromMinute) - 14;
    t1 = Math.max(plan.fromMinute, plan.toMinute ?? plan.fromMinute) + 22;
  }
  if (t0 == null) { t0 = t - 36; t1 = t + 24; }
  if (t1 - t0 < 30) { const mid = (t0 + t1) / 2; t0 = mid - 15; t1 = mid + 15; }
  t0 = Math.max(0, Math.round(t0));
  t1 = Math.round(t1);

  const lanes = [...new Set([...toolsFor(pair[0], topology), ...toolsFor(pair[1], topology)])].slice(0, 4);
  const lots = (snapshot.lots || []).filter(lot => lanes.includes(lot.tool));
  const windowHistory = (snapshot.history || []).filter(row => row.t >= t0 && row.t <= Math.min(t, t1));
  const readings = windowHistory.filter(row => row.validReading && finite(row.meter)).map(row => ({ t: row.t, v: row.meter }));
  const belief = (snapshot.investigation?.probabilityHistory || [])
    .filter(row => row.t >= t0 && row.t <= t1)
    .map(row => ({ t: row.t, a: row.p?.[pair[0]] ?? 0, b: row.p?.[pair[1]] ?? 0 }));
  const latestP = snapshot.investigation?.probabilityHistory?.at(-1)?.p || {};
  const sep = pending
    ? proposalSeparation(pending)
    : experiment?.rationale
      ? { without: experiment.rationale.separationWithoutSigma, with: experiment.rationale.separationWithSigma }
      : null;

  const diag = snapshot.investigation?.diagnosis;
  const corr = (snapshot.corrections || []).at(-1);
  const noSafeTest = snapshot.status?.phase === 'abstained'
    || (!pending && !experiment && (snapshot.lots || []).length > 0 && (snapshot.lots || []).every(l => l.hot || l.fixed));

  return {
    pair,
    plan,
    pending: Boolean(pending),
    experiment,
    series: series?.filter(row => row.t >= t0 && row.t <= t1) || [],
    source,
    t,
    t0,
    t1,
    lanes,
    lots,
    readings,
    windowHistory,
    belief,
    latestP,
    sep,
    consequences: pending?.consequences || experiment?.rationale || null,
    alarmRaised: Boolean(snapshot.investigation?.alarm),
    statusPhase: snapshot.status?.phase || 'monitoring',
    verified: corr?.status === 'verified',
    diagnosedId: diag?.location?.id || diag?.hypothesis || null,
    noSafeTest,
  };
}

function beliefSummary(pair, latestP, names) {
  const pa = finite(latestP?.[pair[0]]) ? latestP[pair[0]] : 0.5;
  const pb = finite(latestP?.[pair[1]]) ? latestP[pair[1]] : 0.5;
  const total = pa + pb > 0 ? pa + pb : 1;
  const pctA = Math.round((pa / total) * 100);
  const pctB = 100 - pctA;
  let words = "can't tell yet";
  if (pctA >= 85) words = `confident: ${names[0]}`;
  else if (pctB >= 85) words = `confident: ${names[1]}`;
  else if (pctA >= 62) words = `leaning ${names[0]}`;
  else if (pctB >= 62) words = `leaning ${names[1]}`;
  return { pctA, pctB, words };
}

function stageCaption(data, hasSplit, hasSplitReading) {
  if (data.verified) return 'Fixed and verified';
  if (hasSplitReading || data.diagnosedId) return 'Reading confirms one';
  if (data.pending || (data.experiment && !data.experiment.outcome)) return 'Safe test proposed';
  if (data.alarmRaised && !hasSplit) return 'Two stations fit equally';
  if (data.alarmRaised) return 'Meter higher than expected';
  return 'Watching…';
}

function renderSimpleView(data) {
  const { pair, plan, t0, t1, t, lanes, lots, series, readings, windowHistory, latestP, consequences } = data;
  const topLanes = lanes.slice(0, 2);
  const names = [causeShort(pair[0]), causeShort(pair[1])];
  const bel = beliefSummary(pair, latestP, names);

  const x = v => L + (v - t0) / Math.max(1, t1 - t0) * (W - L - R);
  const clampX = v => x(Math.max(t0, Math.min(t1, v)));

  const laneH = 30;
  const lanesTop = 26;
  const lanesBottom = lanesTop + topLanes.length * laneH;
  const chartTop = lanesBottom + 44;
  const chartH = 172;
  const H = chartTop + chartH + 40;

  // 1) Slim schedule strip (only 2 suspect stations)
  const bars = [];
  const spans = {};
  let shiftCallout = '';
  for (const [i, tool] of topLanes.entries()) {
    const y = lanesTop + i * laneH;
    bars.push(`<text class="ins2-lane-label" x="${L - 12}" y="${y + 21}" text-anchor="end">${esc(shortTool(tool))}</text><path class="ins2-lane-rule" d="M${L} ${y + laneH - 2} H${W - R}"/>`);
    spans[tool] = [];
    for (const lot of lots.filter(item => item.tool === tool)) {
      const start = lot.actualStart ?? lot.scheduledStart;
      const end = lot.finish ?? (start + lot.durationMin);
      if (!finite(start) || end < t0 || start > t1) continue;
      spans[tool].push([start, end]);
      const moved = plan && lot.id === plan.lot;
      const dur = lot.durationMin || (end - start);
      if (moved && finite(plan.fromMinute) && finite(plan.toMinute)) {
        const fromX = clampX(plan.fromMinute);
        const toX = clampX(plan.toMinute);
        const toW = Math.max(4, clampX(plan.toMinute + dur) - toX);
        // Original position ghost + animated sliding lot bar
        bars.push(`<rect class="ins2-orig" x="${fromX}" y="${y + 6}" width="${Math.max(4, clampX(plan.fromMinute + dur) - fromX)}" height="${laneH - 14}" rx="4"/>`);
        bars.push(`<g class="ins2-bar is-shifted" style="--dx:${(toX - fromX).toFixed(1)}px"><rect x="${toX}" y="${y + 6}" width="${toW}" height="${laneH - 14}" rx="4"/><text x="${toX + 8}" y="${y + 21}">${esc(lot.id)}</text></g>`);
        bars.push(`<path class="ins2-arrow" d="M${fromX} ${y + 2} Q${(fromX + toX) / 2} ${y - 11} ${toX} ${y + 2}"/>`);
        const extraW = finite(consequences?.waterLitres) ? Math.round(consequences.waterLitres) : 0;
        const extraD = finite(consequences?.delayMinutes) ? Math.round(consequences.delayMinutes) : 0;
        const label = `Batch ${lot.id} moved ${Math.round(plan.fromMinute)} → ${Math.round(plan.toMinute)} min · +${extraW} L · +${extraD} min delay`;
        shiftCallout = `<text class="ins2-shift-callout" x="${Math.min(W - R, Math.max(L, (fromX + toX) / 2))}" y="${lanesTop - 10}" text-anchor="middle">${esc(label)}</text>`;
      } else {
        bars.push(`<g class="ins2-bar"><rect x="${clampX(start)}" y="${y + 6}" width="${Math.max(4, clampX(end) - clampX(start))}" height="${laneH - 14}" rx="4"/><text x="${clampX(start) + 8}" y="${y + 21}">${esc(lot.id)}</text></g>`);
      }
    }
  }

  // Overlap shading with one short label
  let overlapMarkup = '';
  if (topLanes.length >= 2) {
    const [sa, sb] = [spans[topLanes[0]], spans[topLanes[1]]];
    let labelled = false;
    for (const [a0, a1] of sa) {
      for (const [b0, b1] of sb) {
        const o0 = Math.max(a0, b0, t0);
        const o1 = Math.min(a1, b1, t1);
        if (o1 > o0) {
          overlapMarkup += `<rect class="ins2-overlap" x="${x(o0)}" y="${lanesTop - 2}" width="${x(o1) - x(o0)}" height="${lanesBottom - lanesTop + 2}"/>`;
          if (!labelled && x(o1) - x(o0) > 120) {
            labelled = true;
            overlapMarkup += `<text class="ins2-overlap-label" x="${(x(o0) + x(o1)) / 2}" y="${lanesBottom + 16}" text-anchor="middle">running together, so the meter sees only the total</text>`;
          }
        }
      }
    }
  }

  // 2) Meter chart (solid reading line + 2 candidate lines + merged/split shading)
  const values = [...series.flatMap(row => [row.a, row.b]), ...readings.map(row => row.v)].filter(finite);
  const lo = values.length ? Math.max(0, Math.floor(Math.min(...values) - 3)) : 0;
  const hi = values.length ? Math.ceil(Math.max(...values) + 4) : 60;
  const y = v => chartTop + chartH - (v - lo) / Math.max(1, hi - lo) * chartH;

  // 4 thin light horizontal gridlines
  const hGrid = [];
  for (let i = 0; i <= 3; i += 1) {
    const val = lo + ((hi - lo) * i) / 3;
    const gy = y(val);
    hGrid.push(`<line class="ins2-grid" x1="${L}" y1="${gy.toFixed(1)}" x2="${W - R}" y2="${gy.toFixed(1)}"/><text class="ins2-axis" x="${L - 12}" y="${(gy + 4).toFixed(1)}" text-anchor="end">${Math.round(val)}</text>`);
  }

  // Merged ambiguous band vs split shaded gap (pill label placed cleanly above curve, never colliding)
  const ambRows = series.filter(row => finite(row.a) && finite(row.b) && Math.abs(row.a - row.b) <= 0.5);
  const splitRows = series.filter(row => finite(row.a) && finite(row.b) && Math.abs(row.a - row.b) > 0.5);

  let ambBand = '';
  if (ambRows.length >= 2) {
    const midPath = ambRows.map((r, i) => `${i ? `H${x(r.t).toFixed(1)} V` : `M${x(r.t).toFixed(1)} `}${y((r.a + r.b) / 2).toFixed(1)}`).join(' ');
    const minAmbY = Math.min(...ambRows.map(r => y((r.a + r.b) / 2)));
    const pillX = Math.min(W - R - 110, Math.max(L + 110, x(ambRows[Math.floor(ambRows.length / 2)].t)));
    const pillY = Math.max(chartTop + 14, minAmbY - 18);
    ambBand = `<path class="ins2-amb-band" d="${midPath}"/><g transform="translate(${pillX.toFixed(1)} ${pillY.toFixed(1)})"><rect class="ins2-pill-bg" x="-96" y="-12" width="192" height="22" rx="11"/><text class="ins2-amb-label" x="0" y="3" text-anchor="middle">same prediction: ambiguous</text></g>`;
  }

  let splitGap = '';
  if (splitRows.length >= 2) {
    const topPts = splitRows.map((r, i) => `${i ? 'L' : 'M'}${x(r.t).toFixed(1)} ${y(Math.max(r.a, r.b)).toFixed(1)}`).join(' ');
    const botPts = [...splitRows].reverse().map(r => `L${x(r.t).toFixed(1)} ${y(Math.min(r.a, r.b)).toFixed(1)}`).join(' ');
    const midRow = splitRows[Math.floor(splitRows.length / 2)];
    const sx = Math.min(W - R - 165, Math.max(L + 165, x(midRow.t)));
    splitGap = `<path class="ins2-split-gap" d="${topPts} ${botPts} Z"/><g transform="translate(${sx.toFixed(1)} ${(chartTop + 14).toFixed(1)})"><rect class="ins2-pill-bg is-split" x="-156" y="-12" width="312" height="22" rx="11"/><text class="ins2-split-label" x="0" y="3" text-anchor="middle">now different — next reading tells them apart</text></g>`;
  } else if (splitRows.length === 1) {
    const r = splitRows[0];
    const sx = Math.min(W - R - 165, Math.max(L + 165, x(r.t)));
    splitGap = `<line class="ins2-split-gap" x1="${x(r.t)}" y1="${y(r.a)}" x2="${x(r.t)}" y2="${y(r.b)}"/><g transform="translate(${sx.toFixed(1)} ${(chartTop + 14).toFixed(1)})"><rect class="ins2-pill-bg is-split" x="-156" y="-12" width="312" height="22" rx="11"/><text class="ins2-split-label" x="0" y="3" text-anchor="middle">now different — next reading tells them apart</text></g>`;
  }

  const predLine = (key, cls) => {
    const pts = series.filter(row => finite(row[key]));
    return pts.length ? `<path class="${cls}" d="${pts.map((row, i) => `${i ? `H${x(row.t).toFixed(1)} V` : `M${x(row.t).toFixed(1)} `}${y(row[key]).toFixed(1)}`).join(' ')}"/>` : '';
  };

  // Direct labels at right end of the 2 prediction lines with color dots (no legend box)
  let directLabels = '';
  const lastPred = [...series].reverse().find(r => finite(r.a) && finite(r.b));
  if (lastPred) {
    const ya = y(lastPred.a);
    const yb = y(lastPred.b);
    const close = Math.abs(ya - yb) < 20;
    const laY = close ? Math.min(ya, yb) - 8 : ya + 4;
    const lbY = close ? Math.max(ya, yb) + 14 : yb + 4;
    const lx = x(lastPred.t) + 10;
    directLabels = `<circle cx="${lx.toFixed(1)}" cy="${(laY - 4).toFixed(1)}" r="4" fill="#ee5a24"/><text class="ins2-line-label is-a" x="${(lx + 9).toFixed(1)}" y="${laY.toFixed(1)}">${esc(names[0])}</text><circle cx="${lx.toFixed(1)}" cy="${(lbY - 4).toFixed(1)}" r="4" fill="#1f8a96"/><text class="ins2-line-label is-b" x="${(lx + 9).toFixed(1)}" y="${lbY.toFixed(1)}">${esc(names[1])}</text>`;
  }

  // Solid ink line + subtle gradient area under actual readings, leaving gaps where no reading exists
  const segs = [];
  let cur = [];
  let firstGap = null;
  for (const row of windowHistory) {
    if (row.validReading && finite(row.meter)) {
      cur.push(row);
    } else {
      if (!firstGap && row.t <= t) firstGap = row.t;
      if (cur.length) { segs.push(cur); cur = []; }
    }
  }
  if (cur.length) segs.push(cur);

  const baseY = (chartTop + chartH).toFixed(1);
  const readingAreas = segs.filter(seg => seg.length >= 2).map(seg => {
    const lineD = seg.map((r, i) => `${i ? 'L' : 'M'}${x(r.t).toFixed(1)} ${y(r.meter).toFixed(1)}`).join(' ');
    return `<path class="ins2-reading-area" d="${lineD} L${x(seg.at(-1).t).toFixed(1)} ${baseY} L${x(seg[0].t).toFixed(1)} ${baseY} Z"/>`;
  }).join('');

  const readingPaths = segs.map(seg => seg.length === 1
    ? `<circle class="ins2-reading-dot" cx="${x(seg[0].t).toFixed(1)}" cy="${y(seg[0].meter).toFixed(1)}" r="3.5"/>`
    : `<path class="ins2-reading-line" d="${seg.map((r, i) => `${i ? 'L' : 'M'}${x(r.t).toFixed(1)} ${y(r.meter).toFixed(1)}`).join(' ')}"/>`
  ).join('');

  const lastRead = readings.at(-1);
  const liveTip = lastRead && !splitRows.some(r => r.t === lastRead.t)
    ? `<circle class="ins2-live-ring" cx="${x(lastRead.t).toFixed(1)}" cy="${y(lastRead.v).toFixed(1)}" r="7"/><circle class="ins2-reading-dot" cx="${x(lastRead.t).toFixed(1)}" cy="${y(lastRead.v).toFixed(1)}" r="4"/>`
    : '';

  const gapLabel = firstGap != null
    ? `<text class="ins2-gap-label" x="${x(firstGap).toFixed(1)}" y="${(chartTop + chartH - 10).toFixed(1)}" text-anchor="middle">no reading yet</text>`
    : '';

  // Highlight new reading arriving inside/after the split window
  const splitStartT = splitRows[0]?.t;
  const confirmReading = splitStartT != null ? [...readings].reverse().find(r => r.t >= splitStartT) : null;
  let pulseMarkup = '';
  if (confirmReading) {
    const rx = x(confirmReading.t).toFixed(1);
    const ry = y(confirmReading.v).toFixed(1);
    const matchRow = splitRows.find(r => r.t === confirmReading.t);
    let snapLine = '';
    if (matchRow) {
      const targetY = Math.abs(confirmReading.v - matchRow.a) <= Math.abs(confirmReading.v - matchRow.b) ? y(matchRow.a) : y(matchRow.b);
      snapLine = `<line class="ins2-snap" x1="${rx}" y1="${ry}" x2="${rx}" y2="${targetY.toFixed(1)}"/>`;
    }
    pulseMarkup = `${snapLine}<circle class="ins2-pulse" cx="${rx}" cy="${ry}" r="10"/><circle class="ins2-reading-dot" cx="${rx}" cy="${ry}" r="4.5"/>`;
  }

  const nowLine = t >= t0 && t <= t1
    ? `<line class="ins2-now" x1="${x(t)}" y1="${lanesTop - 6}" x2="${x(t)}" y2="${chartTop + chartH}"/><text class="ins2-now-label" x="${x(t) + 5}" y="${lanesTop - 8}">now</text>`
    : '';

  const ticks = [];
  for (let v = Math.ceil(t0 / 10) * 10; v <= t1; v += 10) {
    ticks.push(`<text class="ins2-tick" x="${x(v)}" y="${chartTop + chartH + 20}" text-anchor="middle">${v}</text>`);
  }

  const caption = stageCaption(data, splitRows.length > 0, Boolean(confirmReading));

  return `<div class="ins-simple-view" ${showFullTechnical ? 'hidden' : ''}>
    <div class="ins2-top">
      <div class="ins2-title">
        <span class="ins2-kicker">Schedule as a sensor · simulated</span>
        <strong>${esc(names[0])} vs. ${esc(names[1])}</strong>
      </div>
      <div class="ins2-belief" aria-label="Engine belief">
        <div class="ins2-belief-head"><span>${esc(names[0])}: <b>${bel.pctA}%</b> · ${esc(names[1])}: <b>${bel.pctB}%</b></span><em>${esc(bel.words)}</em></div>
        <div class="ins2-belief-bars"><i class="is-a" style="width:${bel.pctA}%"></i><i class="is-b" style="width:${bel.pctB}%"></i></div>
      </div>
    </div>
    ${data.noSafeTest ? '<p class="ins2-calm">No safe schedule change available, so FABTRACE waits rather than guesses.</p>' : ''}
    <svg class="ins2-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Schedule and shared meter readings for ${esc(names[0])} and ${esc(names[1])}">
      <defs>
        <linearGradient id="ins2AreaGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#1b1a17" stop-opacity="0.14"/><stop offset="100%" stop-color="#1b1a17" stop-opacity="0.01"/></linearGradient>
      </defs>
      ${hGrid.join('')}
      ${overlapMarkup}${bars.join('')}${shiftCallout}
      ${ambBand}${splitGap}
      ${readingAreas}
      ${predLine('a', 'ins2-pred-a')}${predLine('b', 'ins2-pred-b')}
      ${readingPaths}${liveTip}${gapLabel}${pulseMarkup}${directLabels}${nowLine}
      <line class="ins2-axis-line" x1="${L}" y1="${chartTop + chartH}" x2="${W - R}" y2="${chartTop + chartH}"/>
      ${ticks.join('')}
      <text class="ins2-axis-title" x="${L - 12}" y="${chartTop - 12}" text-anchor="end">litres/min</text>
      <text class="ins2-axis-title" x="${(L + (W - R)) / 2}" y="${H - 4}" text-anchor="middle">minutes into the shift</text>
    </svg>
    <div class="ins2-bottom-bar">
      <p class="ins2-caption"><i class="ins2-cap-dot"></i>${esc(caption)}</p>
      <button type="button" class="ins2-tech-btn" data-ins-tech aria-pressed="${String(showFullTechnical)}">${showFullTechnical ? 'Back to story view' : 'Show full technical view'}</button>
    </div>
  </div>`;
}

function renderFullTechnicalView(data) {
  const { pair, plan, t0, t1, t, lanes, lots, series, readings, belief } = data;
  const x = v => L + (v - t0) / Math.max(1, t1 - t0) * (W - L - 24);
  const clampX = v => x(Math.max(t0, Math.min(t1, v)));
  const laneH = 34;
  const lanesTop = 26;
  const lanesBottom = lanesTop + lanes.length * laneH;
  const chartTop = lanesBottom + 46;
  const chartH = 150;
  const beliefTop = chartTop + chartH + 50;
  const beliefH = 56;
  const H = beliefTop + beliefH + 30;
  const names = [causeShort(pair[0]), causeShort(pair[1])];

  const bars = [];
  const spans = {};
  for (const [i, tool] of lanes.entries()) {
    const y = lanesTop + i * laneH;
    bars.push(`<text class="ins-lane-label" x="${L - 12}" y="${y + 21}" text-anchor="end">${esc(shortTool(tool))}</text><path class="ins-lane-rule" d="M${L} ${y + laneH - 2} H${W - 24}"/>`);
    spans[tool] = [];
    for (const lot of lots.filter(item => item.tool === tool)) {
      const start = lot.actualStart ?? lot.scheduledStart;
      const end = lot.finish ?? (start + lot.durationMin);
      if (!finite(start) || end < t0 || start > t1) continue;
      spans[tool].push([start, end]);
      const moved = plan && lot.id === plan.lot;
      bars.push(`<g class="ins-bar ${moved ? 'is-moved' : ''}"><rect x="${clampX(start)}" y="${y + 6}" width="${Math.max(2, clampX(end) - clampX(start))}" height="${laneH - 14}" rx="3"/><text x="${clampX(start) + 8}" y="${y + 22}">${esc(lot.id)}</text></g>`);
      if (moved && data.pending && finite(plan.toMinute)) {
        const ghost = plan.toMinute;
        const dur = lot.durationMin || (end - start);
        bars.push(`<g class="ins-ghost"><rect x="${clampX(ghost)}" y="${y + 6}" width="${Math.max(2, clampX(ghost + dur) - clampX(ghost))}" height="${laneH - 14}" rx="3"/><path class="ins-shift-arrow" d="M${clampX(start)} ${y + 2} C${clampX(start)} ${y - 10} ${clampX(ghost)} ${y - 10} ${clampX(ghost)} ${y + 2}"/><text class="ins-shift-label" x="${(clampX(start) + clampX(ghost)) / 2}" y="${y - 10}" text-anchor="middle">${plan.deltaMinutes > 0 ? '+' : ''}${esc(plan.deltaMinutes)} min</text></g>`);
      }
      if (moved && !data.pending && finite(plan.fromMinute) && plan.fromMinute !== start) {
        bars.push(`<rect class="ins-original" x="${clampX(plan.fromMinute)}" y="${y + 6}" width="${Math.max(2, clampX(plan.fromMinute + (lot.durationMin || 0)) - clampX(plan.fromMinute))}" height="${laneH - 14}" rx="3"/>`);
      }
    }
  }

  let overlap = '';
  if (lanes.length >= 2) {
    const [sa, sb] = [spans[lanes[0]], spans[lanes[1]]];
    for (const [a0, a1] of sa) for (const [b0, b1] of sb) {
      const o0 = Math.max(a0, b0, t0);
      const o1 = Math.min(a1, b1, t1);
      if (o1 > o0) overlap += `<rect class="ins-overlap" x="${x(o0)}" y="${lanesTop - 4}" width="${x(o1) - x(o0)}" height="${lanesBottom - lanesTop + 4}"/>${x(o1) - x(o0) > 150 ? `<text class="ins-overlap-label" x="${x(o1) - 6}" y="${lanesBottom + 12}" text-anchor="end">both running: the meter sees only the sum</text>` : ''}`;
    }
  }

  const values = [...series.flatMap(row => [row.a, row.b, row.expected]), ...readings.map(row => row.v)].filter(finite);
  const lo = values.length ? Math.max(0, Math.min(...values) - 3) : 0;
  const hi = values.length ? Math.max(...values) + 3 : 60;
  const y = v => chartTop + chartH - (v - lo) / Math.max(1, hi - lo) * chartH;
  const step = (key, cls) => { const pts = series.filter(row => finite(row[key])); return pts.length ? `<path class="${cls}" d="${pts.map((row, i) => `${i ? `H${x(row.t).toFixed(1)} V` : `M${x(row.t).toFixed(1)} `}${y(row[key]).toFixed(1)}`).join(' ')}"/>` : ''; };
  const dots = readings.map(row => `<circle class="ins-reading" cx="${x(row.t).toFixed(1)}" cy="${y(row.v).toFixed(1)}" r="3"/>`).join('');
  const nowLine = t >= t0 && t <= t1 ? `<path class="ins-now" d="M${x(t)} ${lanesTop - 8} V${beliefTop + beliefH}"/><text class="ins-now-label" x="${x(t) + 4}" y="${lanesTop - 12}">now</text>` : '';

  const splitRows = series.filter(row => finite(row.a) && finite(row.b) && Math.abs(row.a - row.b) > 0.5);
  let splitBand = '';
  if (splitRows.length) {
    const s0 = splitRows[0].t;
    const s1 = splitRows.at(-1).t + 1;
    splitBand = `<rect class="ins-split" x="${x(s0)}" y="${lanesTop - 6}" width="${Math.max(6, x(s1) - x(s0))}" height="${beliefTop + beliefH - lanesTop + 6}"/><text class="ins-split-label" x="${x(s1) + 6}" y="${chartTop + 14}">${s1 - s0 === 1 ? 'this minute' : `these ${s1 - s0} minutes`} tell them apart</text>`;
  }

  const bx = belief.map(row => x(row.t));
  const bline = key => belief.length ? `<path class="ins-belief-${key}" d="${belief.map((row, i) => `${i ? 'L' : 'M'}${bx[i].toFixed(1)} ${(beliefTop + beliefH - row[key] * beliefH).toFixed(1)}`).join(' ')}"/>` : '';
  const ticks = [];
  for (let v = Math.ceil(t0 / 10) * 10; v <= t1; v += 10) ticks.push(`<text class="ins-tick" x="${x(v)}" y="${H - 6}" text-anchor="middle">${v}</text><path class="ins-grid" d="M${x(v)} ${lanesTop - 4} V${beliefTop + beliefH}"/>`);

  return `<div class="ins-full-view" ${showFullTechnical ? '' : 'hidden'}>
    <svg class="ins-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Full technical schedule, meter predictions and engine belief for ${esc(names[0])} and ${esc(names[1])}">
      ${ticks.join('')}
      ${splitBand}
      <text class="ins-head" x="${L}" y="14">PRODUCTION SCHEDULE · suspect stations</text>
      ${overlap}${bars.join('')}
      <text class="ins-head" x="${L}" y="${chartTop - 16}">SHARED METER · what each explanation predicts</text>
      <path class="ins-frame" d="M${L} ${chartTop} V${chartTop + chartH} H${W - 24}"/>
      ${step('expected', 'ins-expected')}${step('a', 'ins-pred-a')}${step('b', 'ins-pred-b')}${dots}
      <text class="ins-axis" x="${L - 12}" y="${chartTop + 10}" text-anchor="end">${num(hi, 0)} L/min</text><text class="ins-axis" x="${L - 12}" y="${chartTop + chartH}" text-anchor="end">${num(lo, 0)}</text>
      <text class="ins-head" x="${L}" y="${beliefTop - 14}">FABTRACE BELIEF · how strongly the evidence points to each</text>
      <path class="ins-frame" d="M${L} ${beliefTop} V${beliefTop + beliefH} H${W - 24}"/>
      ${bline('a')}${bline('b')}
      <text class="ins-axis" x="${L - 12}" y="${beliefTop + 8}" text-anchor="end">certain</text><text class="ins-axis" x="${L - 12}" y="${beliefTop + beliefH}" text-anchor="end">ruled out</text>
      ${nowLine}
      <text class="ins-axis" x="${W - 24}" y="${H - 6}" text-anchor="end">shift minute</text>
    </svg>
    <div class="ins-legend"><span><i class="k-a"></i>if ${esc(names[0])} is at fault</span><span><i class="k-b"></i>if ${esc(names[1])} is at fault</span><span><i class="k-exp"></i>if nothing were wrong</span><span><i class="k-read"></i>actual meter reading</span><span><i class="k-ovl"></i>both stations running</span></div>
    <p class="ins-source">Lines: ${esc(data.source || 'no prediction series returned yet')}. Dots: the shared meter. Belief: engine probability. All from the live simulation.</p>
  </div>`;
}

export function renderInstrument(data) {
  if (!data) return '<p class="ins-empty">The engine has not named two explanations that the meter confuses, so there is nothing to separate yet.</p>';
  return `<div class="ins-wrap">
    ${renderSimpleView(data)}
    ${renderFullTechnicalView(data)}
    <div class="ins2-footer" ${showFullTechnical ? '' : 'hidden'}>
      <button type="button" class="ins2-tech-btn" data-ins-tech aria-pressed="${String(showFullTechnical)}">Back to story view</button>
    </div>
  </div>`;
}
