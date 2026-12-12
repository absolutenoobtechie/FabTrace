// "The schedule becomes a sensor" — synchronized lanes, meter predictions and belief,
// drawn only from engine data: lots (public schedule), experiment preview /
// traces (model predictions per explanation), history (meter readings) and
// probabilityHistory (engine belief). Nothing here knows the hidden fault.

import { causeShort, esc, finite, num, shortTool } from './plain.js';
import { ambiguousPair, proposalSeparation } from './stages.js';

const W = 1000; const L = 112; const R = 24;

function toolsFor(id, topology) {
  if (/^T\d$/.test(id)) return [id];
  if (/^Z\d$/.test(id)) return topology?.zones?.find(zone => zone.id === id)?.tools || [];
  return [];
}

export function instrumentData(snapshot, topology) {
  const incident = snapshot?.status?.incident;
  const pending = snapshot?.pendingApproval?.category === 'experiment' ? snapshot.pendingApproval : null;
  const experiment = [...(snapshot?.experiments || [])].reverse().find(item => item.incident === incident) || null;
  const pair = pending?.experiment && experiment?.status !== 'running' ? (ambiguousPair(snapshot) || experiment?.target?.pair) : (experiment?.target?.pair || ambiguousPair(snapshot));
  if (!pair) return null;
  const plan = pending?.experiment || experiment?.plan || null;
  const t = snapshot.clock.t;
  let series = null; let source = '';
  if (experiment?.preview && !pending) {
    series = experiment.preview.withChange.map(row => ({ t: row.t, expected: row.expected, a: row.a, b: row.b }));
    source = 'experiment preview (with the change)';
  } else if (snapshot.traces?.hypotheses?.includes(pair[0]) && snapshot.traces?.hypotheses?.includes(pair[1])) {
    series = [...(snapshot.traces.past || []), ...(snapshot.traces.future || [])].map(row => ({ t: row.t, expected: row.expected, a: row.byHypothesis?.[pair[0]], b: row.byHypothesis?.[pair[1]] }));
    source = 'engine predictions (current schedule)';
  }
  let t0; let t1;
  if (series?.length && experiment?.preview && !pending) {
    const split = series.filter(row => finite(row.a) && finite(row.b) && Math.abs(row.a - row.b) > 0.5);
    if (split.length) { t0 = split[0].t - 12; t1 = split.at(-1).t + 14; }
  }
  if (t0 == null && plan && finite(plan.fromMinute)) { t0 = Math.min(plan.fromMinute, plan.toMinute ?? plan.fromMinute) - 14; t1 = Math.max(plan.fromMinute, plan.toMinute ?? plan.fromMinute) + 22; }
  if (t0 == null) { t0 = t - 36; t1 = t + 24; }
  if (t1 - t0 < 30) { const mid = (t0 + t1) / 2; t0 = mid - 15; t1 = mid + 15; }
  t0 = Math.max(0, Math.round(t0)); t1 = Math.round(t1);
  const lanes = [...new Set([...toolsFor(pair[0], topology), ...toolsFor(pair[1], topology)])].slice(0, 4);
  const lots = (snapshot.lots || []).filter(lot => lanes.includes(lot.tool));
  const readings = (snapshot.history || []).filter(row => row.t >= t0 && row.t <= Math.min(t, t1) && row.validReading && finite(row.meter)).map(row => ({ t: row.t, v: row.meter }));
  const belief = (snapshot.investigation?.probabilityHistory || []).filter(row => row.t >= t0 && row.t <= t1).map(row => ({ t: row.t, a: row.p?.[pair[0]] ?? 0, b: row.p?.[pair[1]] ?? 0 }));
  const latestP = snapshot.investigation?.probabilityHistory?.at(-1)?.p || {};
  const sep = pending ? proposalSeparation(pending) : experiment?.rationale ? { without: experiment.rationale.separationWithoutSigma, with: experiment.rationale.separationWithSigma } : null;
  return { pair, plan, pending: Boolean(pending), experiment, series: series?.filter(row => row.t >= t0 && row.t <= t1) || [], source, t, t0, t1, lanes, lots, readings, belief, latestP, sep };
}

export function renderInstrument(data) {
  if (!data) return '<p class="ins-empty">The engine has not named two explanations that the meter confuses, so there is nothing to separate yet.</p>';
  const { pair, plan, t0, t1, t, lanes, lots, series, readings, belief } = data;
  const x = v => L + (v - t0) / Math.max(1, t1 - t0) * (W - L - R);
  const clampX = v => x(Math.max(t0, Math.min(t1, v)));
  const laneH = 34; const lanesTop = 26; const lanesBottom = lanesTop + lanes.length * laneH;
  const chartTop = lanesBottom + 46; const chartH = 150; const beliefTop = chartTop + chartH + 50; const beliefH = 56; const H = beliefTop + beliefH + 30;
  const names = [causeShort(pair[0]), causeShort(pair[1])];

  // Lanes: real lot bars from the public schedule.
  const bars = []; const spans = {};
  for (const [i, tool] of lanes.entries()) {
    const y = lanesTop + i * laneH;
    bars.push(`<text class="ins-lane-label" x="${L - 12}" y="${y + 21}" text-anchor="end">${esc(shortTool(tool))}</text><path class="ins-lane-rule" d="M${L} ${y + laneH - 2} H${W - R}"/>`);
    spans[tool] = [];
    for (const lot of lots.filter(item => item.tool === tool)) {
      const start = lot.actualStart ?? lot.scheduledStart; const end = lot.finish ?? (start + lot.durationMin);
      if (!finite(start) || end < t0 || start > t1) continue;
      spans[tool].push([start, end]);
      const moved = plan && lot.id === plan.lot;
      bars.push(`<g class="ins-bar ${moved ? 'is-moved' : ''}"><rect x="${clampX(start)}" y="${y + 6}" width="${Math.max(2, clampX(end) - clampX(start))}" height="${laneH - 14}" rx="3"/><text x="${clampX(start) + 8}" y="${y + 22}">${esc(lot.id)}</text></g>`);
      if (moved && data.pending && finite(plan.toMinute)) {
        const ghost = plan.toMinute; const dur = lot.durationMin || (end - start);
        bars.push(`<g class="ins-ghost"><rect x="${clampX(ghost)}" y="${y + 6}" width="${Math.max(2, clampX(ghost + dur) - clampX(ghost))}" height="${laneH - 14}" rx="3"/><path class="ins-shift-arrow" d="M${clampX(start)} ${y + 2} C${clampX(start)} ${y - 10} ${clampX(ghost)} ${y - 10} ${clampX(ghost)} ${y + 2}"/><text class="ins-shift-label" x="${(clampX(start) + clampX(ghost)) / 2}" y="${y - 10}" text-anchor="middle">${plan.deltaMinutes > 0 ? '+' : ''}${esc(plan.deltaMinutes)} min</text></g>`);
      }
      if (moved && !data.pending && finite(plan.fromMinute) && plan.fromMinute !== start) {
        bars.push(`<rect class="ins-original" x="${clampX(plan.fromMinute)}" y="${y + 6}" width="${Math.max(2, clampX(plan.fromMinute + (lot.durationMin || 0)) - clampX(plan.fromMinute))}" height="${laneH - 14}" rx="3"/>`);
      }
    }
  }
  // Where the lanes overlap, the meter sees only the sum.
  let overlap = '';
  if (lanes.length >= 2) {
    const [sa, sb] = [spans[lanes[0]], spans[lanes[1]]];
    for (const [a0, a1] of sa) for (const [b0, b1] of sb) {
      const o0 = Math.max(a0, b0, t0); const o1 = Math.min(a1, b1, t1);
      if (o1 > o0) overlap += `<rect class="ins-overlap" x="${x(o0)}" y="${lanesTop - 4}" width="${x(o1) - x(o0)}" height="${lanesBottom - lanesTop + 4}"/>${x(o1) - x(o0) > 150 ? `<text class="ins-overlap-label" x="${x(o1) - 6}" y="${lanesBottom + 12}" text-anchor="end">both running: the meter sees only the sum</text>` : ''}`;
    }
  }

  // Meter panel.
  const values = [...series.flatMap(row => [row.a, row.b, row.expected]), ...readings.map(row => row.v)].filter(finite);
  const lo = values.length ? Math.max(0, Math.min(...values) - 3) : 0; const hi = values.length ? Math.max(...values) + 3 : 60;
  const y = v => chartTop + chartH - (v - lo) / Math.max(1, hi - lo) * chartH;
  const line = (key, cls) => { const pts = series.filter(row => finite(row[key])); return pts.length ? `<path class="${cls}" d="${pts.map((row, i) => `${i ? 'L' : 'M'}${x(row.t).toFixed(1)} ${y(row[key]).toFixed(1)}`).join(' ')}"/>` : ''; };
  const step = (key, cls) => { const pts = series.filter(row => finite(row[key])); return pts.length ? `<path class="${cls}" d="${pts.map((row, i) => `${i ? `H${x(row.t).toFixed(1)} V` : `M${x(row.t).toFixed(1)} `}${y(row[key]).toFixed(1)}`).join(' ')}"/>` : ''; };
  const dots = readings.map(row => `<circle class="ins-reading" cx="${x(row.t).toFixed(1)}" cy="${y(row.v).toFixed(1)}" r="3"/>`).join('');
  const nowLine = t >= t0 && t <= t1 ? `<path class="ins-now" d="M${x(t)} ${lanesTop - 8} V${beliefTop + beliefH}"/><text class="ins-now-label" x="${x(t) + 4}" y="${lanesTop - 12}">now</text>` : '';

  // Minutes where the two explanations predict different readings: the evidence that decides it.
  const splitRows = series.filter(row => finite(row.a) && finite(row.b) && Math.abs(row.a - row.b) > 0.5);
  let splitBand = '';
  if (splitRows.length) {
    const s0 = splitRows[0].t; const s1 = splitRows.at(-1).t + 1;
    splitBand = `<rect class="ins-split" x="${x(s0)}" y="${lanesTop - 6}" width="${Math.max(6, x(s1) - x(s0))}" height="${beliefTop + beliefH - lanesTop + 6}"/><text class="ins-split-label" x="${x(s1) + 6}" y="${chartTop + 14}">${s1 - s0 === 1 ? 'this minute' : `these ${s1 - s0} minutes`} tell them apart</text>`;
  }
  // Belief panel: engine probability for each explanation.
  const bx = belief.map(row => x(row.t));
  const bline = key => belief.length ? `<path class="ins-belief-${key}" d="${belief.map((row, i) => `${i ? 'L' : 'M'}${bx[i].toFixed(1)} ${(beliefTop + beliefH - row[key] * beliefH).toFixed(1)}`).join(' ')}"/>` : '';
  const ticks = []; for (let v = Math.ceil(t0 / 10) * 10; v <= t1; v += 10) ticks.push(`<text class="ins-tick" x="${x(v)}" y="${H - 6}" text-anchor="middle">${v}</text><path class="ins-grid" d="M${x(v)} ${lanesTop - 4} V${beliefTop + beliefH}"/>`);

  return `<svg class="ins-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Schedule, meter predictions and engine belief for ${esc(names[0])} and ${esc(names[1])}">
    ${ticks.join('')}
    ${splitBand}
    <text class="ins-head" x="${L}" y="14">PRODUCTION SCHEDULE · suspect stations</text>
    ${overlap}${bars.join('')}
    <text class="ins-head" x="${L}" y="${chartTop - 16}">SHARED METER · what each explanation predicts</text>
    <path class="ins-frame" d="M${L} ${chartTop} V${chartTop + chartH} H${W - R}"/>
    ${step('expected', 'ins-expected')}${step('a', 'ins-pred-a')}${step('b', 'ins-pred-b')}${dots}
    <text class="ins-axis" x="${L - 12}" y="${chartTop + 10}" text-anchor="end">${num(hi, 0)} L/min</text><text class="ins-axis" x="${L - 12}" y="${chartTop + chartH}" text-anchor="end">${num(lo, 0)}</text>
    <text class="ins-head" x="${L}" y="${beliefTop - 14}">FABTRACE BELIEF · how strongly the evidence points to each</text>
    <path class="ins-frame" d="M${L} ${beliefTop} V${beliefTop + beliefH} H${W - R}"/>
    ${bline('a')}${bline('b')}
    <text class="ins-axis" x="${L - 12}" y="${beliefTop + 8}" text-anchor="end">certain</text><text class="ins-axis" x="${L - 12}" y="${beliefTop + beliefH}" text-anchor="end">ruled out</text>
    ${nowLine}
    <text class="ins-axis" x="${W - R}" y="${H - 6}" text-anchor="end">shift minute</text>
  </svg>
  <div class="ins-legend"><span><i class="k-a"></i>if ${esc(names[0])} is at fault</span><span><i class="k-b"></i>if ${esc(names[1])} is at fault</span><span><i class="k-exp"></i>if nothing were wrong</span><span><i class="k-read"></i>actual meter reading</span><span><i class="k-ovl"></i>both stations running</span></div>
  <p class="ins-source">Lines: ${esc(data.source || 'no prediction series returned yet')}. Dots: the shared meter. Belief: engine probability. All from the live simulation.</p>`;
}
