// Simplified Validate pages (judge-facing). Current engine only (contract 2.2.0).
// Pure rendering: every number is read from the stored V4 evidence files
// (evidence/evidence-v4-steptest.json, evidence/evidence-v4-shortage.json) or from
// the engine's compareAllocation() result. Nothing is estimated by the page.
// Older engine generations (V1/V2/V3 benchmark files) are not shown here.
import { esc, finite, num, whole } from './plain.js';

const signed = (v, d = 0, unit = '') => finite(v) ? `${v > 0 ? '+' : v < 0 ? '−' : '±'}${num(Math.abs(v), d)}${unit}` : '—';
const share = (a, b) => finite(a) && finite(b) && b > 0 ? `${Math.round(a / b * 100)}%` : '—';

/** Key current-engine numbers, or null when the stored files are missing. */
export function keyNumbers(v4) {
  const stress = v4?.steptest?.sets?.['steptest-stress']?.summary;
  const clean = v4?.steptest?.sets?.['steptest-standard']?.summary;
  const short = v4?.shortage?.sets?.['shortage-fresh']?.summary;
  if (!stress && !short) return null;
  const pair = key => short?.paired?.[`optimized − v3Rule: ${key}`] || {};
  return {
    stress: stress ? { fab: stress.per.active, step: stress.per.stepTest, meter: stress.per.passive } : null,
    clean: clean ? { fab: clean.per.active, step: clean.per.stepTest, meter: clean.per.passive } : null,
    shortage: short ? { rule: short.per.v3Rule, opt: short.per.optimized, runs: short.per.v3Rule?.runs, lateness: pair('weightedTardiness'), lots: pair('lotsCompleted') } : null,
  };
}

function bars(rows) {
  const max = Math.max(1, ...rows.map(r => r.total || 0));
  return `<div class="vs-bars">${rows.map(r => `<div class="vs-bar ${r.key ? 'is-key' : ''}"><span class="vs-bar-label">${esc(r.label)}</span><span class="vs-bar-track"><i style="width:${Math.max(1, Math.min(100, (r.value || 0) / max * 100))}%"></i></span><span class="vs-bar-value"><b>${whole(r.value)}</b> / ${whole(r.total)}</span></div>`).join('')}</div>`;
}

/**
 * Benchmark at a glance: one small table, three approaches, same stored hard cases.
 * Every cell is read from evidence-v4-steptest.json (set steptest-stress); nothing is computed
 * beyond display rounding. Returns '' when the stored file is not loaded.
 */
export function benchmarkTable(v4) {
  const s = keyNumbers(v4)?.stress;
  if (!s) return '';
  const cols = [['Just watching the meter', s.meter], ['Conventional step test', s.step], ['FABTRACE', s.fab]];
  const n = s.fab.faulty;
  const maxW = Math.max(1, ...cols.map(([, c]) => c.meanDiagnosticWater || 0));
  const bar = (v, max) => `<span class="bt-track"><i style="width:${Math.max(0, Math.min(100, (v || 0) / max * 100))}%"></i></span>`;
  const rows = [
    ['Hidden faults correctly named', `out of ${whole(n)} hard cases · higher is better`, c => `<b>${whole(c.correct)}</b>${bar(c.correct, n)}`],
    ['Test water used per case', 'lower is better', c => `<b>${num(c.meanDiagnosticWater, 0)} L</b>${bar(c.meanDiagnosticWater, maxW)}`],
    ['Left as “not sure”', `out of ${whole(n)}`, c => `<b>${whole(c.unresolved)}</b>`],
    ['First blamed the wrong cause', `out of ${whole(n)}`, c => `<b>${whole(c.wrongFirst)}</b>`],
    ['False alarms on healthy runs', `out of ${whole(s.fab.normal)}`, c => `<b>${whole(c.falseIdentification)}</b>`],
  ];
  return `<section class="bt" data-benchmark-table aria-label="Simulated benchmark comparison">
  <div class="bt-head"><div class="eyebrow">SIMULATED BENCHMARK · STORED RUNS</div><h2>Three ways to find a hidden water fault</h2><p>The same ${whole(n)} hard simulated cases (noisy meter, on-and-off and double faults) run three ways on the same synthetic plant. Not real-factory data.</p></div>
  <table class="bt-table"><thead><tr><th></th>${cols.map(([label], i) => `<th class="${i === 2 ? 'is-key' : ''}">${esc(label)}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(([label, hint, cell]) => `<tr><th scope="row">${esc(label)}<small>${esc(hint)}</small></th>${cols.map(([, c], i) => `<td class="${i === 2 ? 'is-key' : ''}">${cell(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>
  <p class="bt-note">Source: stored simulation file <code>evidence/evidence-v4-steptest.json</code>. Step test and FABTRACE had the same budget of 4 tests per case.</p></section>`;
}

/** Simplified Benchmark evidence page (stored simulations, current engine only). */
export function simpleEvidence(v4) {
  const k = keyNumbers(v4);
  const intro = `<div class="secondary-intro"><div><div class="eyebrow">EVIDENCE / CURRENT ENGINE</div><h1>Does FABTRACE actually work?</h1><p>Three simple outcomes from stored factory simulations. These are not measurements from a real factory.</p></div></div>`;
  if (!k) return `${intro}<div class="empty-state">Loading stored benchmark evidence…</div>`;
  const s = k.stress, c = k.clean, sh = k.shortage;
  const diag = s ? `<section class="vs-card"><div class="eyebrow">01 / FINDING THE PROBLEM</div><h2>Hidden problems found</h2>
    <p class="vs-lede">FABTRACE named the cause in ${whole(s.fab.correct)} of ${whole(s.fab.faulty)} hard cases.</p>
    ${bars([{ label: 'Only watching the meter', value: s.meter.correct, total: s.meter.faulty }, { label: 'Conventional step test', value: s.step.correct, total: s.step.faulty }, { label: 'FABTRACE', value: s.fab.correct, total: s.fab.faulty, key: true }])}
<<<<<<< HEAD
    <div class="vs-facts"><div><b>${num(s.fab.meanDiagnosticWater, 0)} L</b><span>test water per run with FABTRACE</span></div><div><b>${num(s.step.meanDiagnosticWater, 0)} L</b><span>test water per run with a step test (same 4-test budget)</span></div>${c ? `<div><b>${whole(c.fab.correct)} / ${whole(c.fab.faulty)}</b><span>easier clean cases solved (step test ${whole(c.step.correct)}, meter only ${whole(c.meter.correct)})</span></div>` : ''}</div></section>` : '';
  const alloc = sh ? `<section class="vs-card"><div class="eyebrow">WHEN WATER RUNS SHORT</div><h2>Safety stage protected, at an honest cost.</h2>
    <p class="vs-lede">${whole(sh.runs)} simulated water-shortage shifts. The exhaust scrubbers have a hard safety minimum. Default priority rule versus the optional constrained allocation:</p>
    <div class="vs-big"><b>${whole(sh.rule.preventableHardViolations)} → ${whole(sh.opt.preventableHardViolations)}</b><span>shifts where the scrubber minimum was broken although another split of the same water could have met it</span></div>
    <div class="vs-facts is-cost"><div><b>${signed(sh.lateness.meanDiff, 0, ' min')}</b><span>more weighted lateness per shift (${esc(ciText(sh.lateness.ci, 0))})</span></div><div><b>${whole(sh.rule.lotsCompleted - sh.opt.lotsCompleted)} fewer lots</b><span>${whole(sh.opt.lotsCompleted)} vs ${whole(sh.rule.lotsCompleted)} completed out of ${whole(sh.rule.lotsTotal)}</span></div></div>
    <p class="vs-note">The default rule stays on; the constrained allocation is opt-in because it trades production for safety.</p></section>` : '';
  const limits = s ? `<section class="vs-card vs-limits"><div class="eyebrow">LIMITS WE STATE OPENLY</div><ul>
    <li>${whole(s.fab.unresolved)} of ${whole(s.fab.faulty)} hard cases stay unresolved (${share(s.fab.unresolved, s.fab.faulty)}); FABTRACE says “not sure” instead of guessing.</li>
    <li>${whole(s.fab.wrongFirst)} hard cases were first blamed on the wrong cause; ${whole(s.fab.falseIdentification)} of ${whole(s.fab.normal)} healthy runs raised a false identification.</li>
    <li>Synthetic six-tool plant, placeholder prices, no real-factory validation yet.</li></ul></section>` : '';
  return `${intro}${benchmarkTable(v4)}<div class="vs-grid">${diag}${alloc}</div>${limits}`;
=======
    <div class="vs-facts"><div><b>${num(s.fab.meanDiagnosticWater, 0)} L</b><span>test water per run with FABTRACE</span></div><div><b>${num(s.step.meanDiagnosticWater, 0)} L</b><span>test water per run with a step test</span></div></div></section>` : '';
  const alloc = sh ? `<section class="vs-card"><div class="eyebrow">03 / WHEN WATER RUNS SHORT</div><h2>Protect the safety stage</h2>
    <p class="vs-lede">The constrained allocation reduced preventable safety violations from ${whole(sh.rule.preventableHardViolations)} to ${whole(sh.opt.preventableHardViolations)}.</p>
    <div class="vs-big"><b>${whole(sh.rule.preventableHardViolations)} → ${whole(sh.opt.preventableHardViolations)}</b><span>default priority rule → constrained allocation</span></div>
    <div class="vs-facts is-cost"><div><b>${signed(sh.lateness.meanDiff, 0, ' min')}</b><span>more weighted lateness per shift</span></div><div><b>${whole(sh.rule.lotsCompleted - sh.opt.lotsCompleted)} fewer lots</b><span>completed in the stored comparison</span></div></div></section>` : '';
  const limits = s ? `<section class="vs-card vs-limits"><div class="eyebrow">THE HONEST LIMIT</div><p class="vs-lede">${whole(s.fab.unresolved)} of ${whole(s.fab.faulty)} hard cases stayed unresolved. FABTRACE says “not sure” instead of guessing.</p></section>` : '';
  return `${intro}<div class="vs-grid">${diag}${alloc}</div>${limits}<p class="simulation-note">Simulation only — no real-factory deployment is claimed.</p>`;
>>>>>>> ed39313 (Simplify FABTRACE validation and investigation results)
}

/** Simplified Method page body (the heading is set by the caller). */
export function simpleMethodBody() {
  return `<div class="vs-steps">${[
    ['Watch', 'Read the shared water meter, tank levels and production schedule every minute.'],
    ['Spot', 'Notice when water use rises above what the running batches should need.'],
    ['Test', 'Propose a small, permitted schedule shift so each suspect would move the meter differently. An operator approves it.'],
    ['Fix &amp; verify', 'Name the cause only when the evidence is strong, fix it, then check the meter actually came back down.'],
  ].map(([t, d], i) => `<div class="vs-step"><span>${i + 1}</span><b>${t}</b><p>${d}</p></div>`).join('')}</div>
  <div class="method-columns"><section class="method-section"><h3>What it measures</h3><p>One shared meter for several tools, plus tank levels and the production schedule. Per-tool flows are estimates, not separate sensors.</p></section>
  <section class="method-section"><h3>What it can find</h3><ul><li>a tool using too much water</li><li>a leak in a zone</li><li>a drifting meter</li><li>or “not sure yet”</li></ul></section>
  <section class="method-section"><h3>When water runs short</h3><p>Ultrapure water goes to production first; reclaimed water only to utility uses such as scrubbers and cooling. Batches wait instead of draining the reserve.</p></section></div>
  <div class="vs-glossary"><span><b>UPW</b> ultrapure water used in production</span><span><b>Reclaim</b> recovered water for utility use only</span><span><b>Lot</b> one production batch</span><span><b>Operator in the loop</b> every test and fix needs approval</span></div>`;
}

const KEY_ROWS = [
  ['scrubberShortPreventableL', 'Scrubber shortfall another split could avoid', 'L', 1, 'lower is safer'],
  ['lotsCompleted', 'Lots completed', '', 0, 'higher is better'],
  ['weightedTardiness', 'Weighted lateness', 'min', 0, 'lower is better'],
  ['minUPW', 'Lowest ultrapure tank level', 'L', 0, 'reserve is 600 L'],
];

/** Judge allocation summary, key rows only; no secondary table is shown. */
export function simpleAllocationComparison(cmp) {
  if (!cmp?.modes) return '';
  const a = cmp.modes['v3-rule'] || {}, b = cmp.modes.optimized || {};
  const same = KEY_ROWS.every(([key]) => a[key] === b[key]);
  return `<div class="ir-allocation-summary"><div class="ir-flow"><span>UPW → production</span><span>Reclaim → utility</span><span>Lots wait when supply is tight</span></div><p>${same ? 'No meaningful shortage difference in this case.' : 'Same case, same fault and noise; the allocation policy changes the water split.'}</p><div class="ir-allocation-facts"><span><b>${finite(a.scrubberShortPreventableL) ? num(a.scrubberShortPreventableL, 0) : '—'} L</b>preventable scrubber shortfall, default</span><span><b>${finite(b.scrubberShortPreventableL) ? num(b.scrubberShortPreventableL, 0) : '—'} L</b>preventable scrubber shortfall, constrained</span></div></div>`;
}
