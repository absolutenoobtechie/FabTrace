// Discover, Challenge and Validate routes.
import { esc, finite, num, whole } from './plain.js';
import { CATEGORY_COPY, FEATURED_ORDER, SCENARIO_COPY } from './scenarios.js';
import { modeSwitch } from './v4.js';

const ICON = {
  wafer: '<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="44" class="i-fill"/><path d="M60 16 V104 M16 60 H104 M29 29 L91 91 M91 29 L29 91" class="i-grid"/><path d="M34 88 h52" class="i-ink"/><g class="i-drops"><path d="M40 8 q4 7 0 10 q-4 -3 0 -10Z"/><path d="M60 2 q4 7 0 10 q-4 -3 0 -10Z"/><path d="M80 8 q4 7 0 10 q-4 -3 0 -10Z"/></g></svg>',
  drop: '<svg viewBox="0 0 120 120" aria-hidden="true"><path d="M60 12 C78 40 92 58 92 76 a32 32 0 0 1 -64 0 C28 58 42 40 60 12Z" class="i-water"/><circle cx="86" cy="84" r="22" class="i-lens"/><path d="M101 99 L114 112" class="i-ink thick"/><text x="86" y="89" text-anchor="middle" class="i-txt">0</text></svg>',
  drift: '<svg viewBox="0 0 120 120" aria-hidden="true"><path d="M10 84 H110" class="i-ink"/><path d="M10 70 C30 70 40 70 52 66 S80 46 110 38" class="i-orange"/><path d="M10 70 H110" class="i-dash"/><circle cx="52" cy="66" r="4" class="i-dot"/></svg>',
};

export function renderDiscover(root, api) {
  root.innerHTML = `
  <header class="dc-hero">
    <p class="kicker">Discover · six short chapters</p>
    <h1>Every chip is washed in water<br><em>cleaner than anything you drink.</em></h1>
    <p class="lede">And when a factory starts using more of it than planned, finding out <em>where</em> is surprisingly hard. This is what FABTRACE is for.</p>
  </header>
  <ol class="dc-chapters">
    <li class="dc-ch"><div class="dc-art">${ICON.wafer}</div><div><span class="dc-n">01</span><h2>Chips need water.</h2><p>Silicon wafers are rinsed between many process steps to strip away chemicals and particles. That makes chip fabs some of the most water-hungry factories in the world.</p></div></li>
    <li class="dc-ch"><div class="dc-art">${ICON.drop}</div><div><span class="dc-n">02</span><h2>Not just clean: ultrapure.</h2><p>Ultrapure water has had almost everything removed: minerals, particles, bacteria. Making it takes reverse osmosis and polishing, so every unexplained litre has a real cost.</p></div></li>
    <li class="dc-ch"><div class="dc-art">${ICON.drift}</div><div><span class="dc-n">03</span><h2>Usage quietly drifts.</h2><p>A valve sticks open, a flow controller drifts, a pipe starts to leak, or the meter itself begins to misread. Each one looks like the factory using “a bit more water”.</p></div></li>
    <li class="dc-ch dc-ch-wide"><div class="dc-puzzle" data-puzzle>
        <div class="dc-puzzle-head"><span class="dc-n">04</span><h2>One meter, many machines.</h2><p>Suppose <b>Station 2</b> secretly draws 3 L/min too much. Each station should use 10 L/min. Choose what runs, and watch what the single shared meter can tell you.</p></div>
        <div class="dc-puzzle-controls" role="group" aria-label="Choose which stations run">
          <button type="button" data-run="both" class="is-on">Both run together</button><button type="button" data-run="1">Only Station 1</button><button type="button" data-run="2">Only Station 2</button>
        </div>
        <div class="dc-puzzle-stage">
          <div class="dc-st" data-st="1"><i></i><span>Station 1</span></div>
          <div class="dc-st" data-st="2"><i></i><span>Station 2</span></div>
          <div class="dc-meter"><small>Shared meter</small><strong data-reading>23 L/min</strong><span data-plan>plan: 20 L/min</span></div>
          <p class="dc-verdict" data-verdict></p>
        </div>
        <p class="dc-caveat">Illustration with made-up round numbers. Not simulation output.</p>
    </div></li>
    <li class="dc-ch"><div class="dc-art dc-art-sched"><svg viewBox="0 0 160 120" aria-hidden="true"><rect x="12" y="22" width="90" height="16" rx="3" class="i-bar"/><rect x="12" y="50" width="90" height="16" rx="3" class="i-bar"/><rect x="30" y="50" width="90" height="16" rx="3" class="i-bar ghost dc-slide"/><path d="M12 104 C40 104 50 82 70 82 S110 82 150 82" class="i-water-line"/><path d="M12 104 C40 104 50 92 70 92 S110 92 150 82" class="i-orange-line"/></svg></div><div><span class="dc-n">05</span><h2>Use the schedule as an instrument.</h2><p>If two machines always start together, FABTRACE can propose starting one a couple of minutes earlier, inside its permitted window. For those minutes the two explanations predict <b>different</b> meter readings, and the real readings pick between them.</p></div></li>
    <li class="dc-ch"><div class="dc-art dc-art-hand"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="40" class="i-fill"/><path d="M42 62 L55 75 L80 46" class="i-ink thick"/></svg></div><div><span class="dc-n">06</span><h2>Act responsibly, or not at all.</h2><p>A person approves every test and every repair. Ultrapure water stays reserved for production. Reclaimed water only goes to cooling and scrubbers. When the evidence is not strong enough, FABTRACE says so and asks for an inspection instead of guessing.</p></div></li>
  </ol>
  <footer class="dc-next"><p>Ready to see it work on a live simulated factory?</p><button type="button" class="btn-primary" data-intent="operate">Enter the factory</button><button type="button" class="btn-ghost" data-intent="challenge">Try a hard case</button></footer>`;
  const puzzle = root.querySelector('[data-puzzle]');
  const set = mode => {
    puzzle.querySelectorAll('[data-run]').forEach(b => b.classList.toggle('is-on', b.dataset.run === mode));
    const on1 = mode !== '2'; const on2 = mode !== '1';
    puzzle.querySelector('[data-st="1"]').classList.toggle('is-on', on1); puzzle.querySelector('[data-st="2"]').classList.toggle('is-on', on2);
    const plan = (on1 ? 10 : 0) + (on2 ? 10 : 0); const reading = plan + (on2 ? 3 : 0);
    puzzle.querySelector('[data-reading]').textContent = `${reading} L/min`; puzzle.querySelector('[data-plan]').textContent = `plan: ${plan} L/min`;
    puzzle.querySelector('.dc-meter').classList.toggle('is-high', reading > plan);
    puzzle.querySelector('[data-verdict]').textContent = mode === 'both' ? 'The meter is 3 L/min high, but it cannot say which station. Both explanations predict exactly 23.' : mode === '1' ? 'Station 1 alone matches the plan. If the extra water had been Station 1, the meter would read 13.' : 'Station 2 alone reads 3 L/min high. Now the evidence points at Station 2.';
  };
  puzzle.querySelectorAll('[data-run]').forEach(b => b.addEventListener('click', () => set(b.dataset.run)));
  set('both');
  bindIntents(root, api);
}

export function renderChallenge(root, api) {
  const scenarios = api.state().scenarios || [];
  const current = api.state().snap?.session?.scenario?.id;
  const byId = Object.fromEntries(scenarios.map(item => [item.id, item]));
  const card = (item, featured) => {
    const copy = SCENARIO_COPY[item.id] || {};
    return `<article class="ch-card ${featured ? 'is-featured' : ''} ${item.id === current ? 'is-current' : ''}">
      <h3>${esc(item.name)}</h3>
      <p class="ch-desc">${esc(item.description)}</p>
      ${copy.tests ? `<dl><div><dt>Tests</dt><dd>${esc(copy.tests)}</dd></div><div><dt>Why it’s hard</dt><dd>${esc(copy.hard)}</dd></div></dl>` : ''}
      <button type="button" class="ch-go" data-launch="${esc(item.id)}">${item.id === current ? 'Return to this case' : 'Start this case'} <span aria-hidden="true">→</span></button>
    </article>`;
  };
  const featured = FEATURED_ORDER.map(id => byId[id]).filter(Boolean);
  const groups = Object.entries(CATEGORY_COPY).map(([cat, [title, sub]]) => ({ title, sub, items: scenarios.filter(item => item.category === cat && !FEATURED_ORDER.includes(item.id)) })).filter(group => group.items.length);
  root.innerHTML = `
  <header class="ch-hero"><p class="kicker">Challenge · ${scenarios.length || '—'} real engine scenarios</p><h1>Make it hard for FABTRACE.</h1><p class="lede">Each case is a preset in the simulation engine, with a hidden fault (or none) sealed inside. Nothing is prerecorded: what you see is what the engine does. A case that ends with “not enough evidence” is a result, not a failure.</p></header>
  ${scenarios.length ? '' : '<p class="empty-note">Connecting to the engine catalogue…</p>'}
  <section class="ch-group"><h2>Start here</h2><div class="ch-grid ch-grid-featured">${featured.map(item => card(item, true)).join('')}</div></section>
  ${groups.map(group => `<section class="ch-group"><h2>${esc(group.title)}</h2><p class="ch-sub">${esc(group.sub)}</p><div class="ch-grid">${group.items.map(item => card(item, false)).join('')}</div></section>`).join('')}
  <section class="ch-group ch-alloc"><h2>Allocation mode for the next case</h2><p class="ch-sub">The default is the V3 priority rule. The V4 constrained allocation is opt-in: it acts only while supply is restricted, protects the scrubber minimum first and plans lot starts. It costs lateness and some completed lots; the Judge view shows both sides.</p>${modeSwitch(api.state().allocationModes, api.state().snap?.session?.allocation || api.state().allocMode)}<p class="ch-note">Switching restarts the current case from minute 0. Engine ${esc(api.state().version || '—')}.</p></section>`;
  root.querySelectorAll('[data-launch]').forEach(button => button.addEventListener('click', () => api.launch(button.dataset.launch)));
}

export function renderValidate(root, api, { v3Rows, percentValue }) {
  const s = api.state();
  const snap = s.snap;
  const active = s.evidenceV3 ? v3Rows(s.evidenceV3, 'fresh-stress').find(row => row.id === 'active') : null;
  const v2 = s.evidenceV3 ? v3Rows(s.evidenceV3, 'fresh-stress').find(row => row.id === 'v2') : null;
  const ci = active?.correctCI ? ` (95% CI ${(active.correctCI[0] * 100).toFixed(0)}–${(active.correctCI[1] * 100).toFixed(0)}%)` : '';
  root.innerHTML = `
  <header class="va-hero"><p class="kicker">Validate · for technical evaluators</p><h1>What the evidence supports,<br><em>and where it stops.</em></h1><p class="lede">Everything below comes from a simulation. Live results come from the run you are watching. Historical results are stored benchmark files that this page reads but never changes.</p></header>
  <div class="va-grid">
    <section class="va-block va-live"><h2><span>A</span>Live simulation</h2>
      <p>${snap ? `<b>${esc(snap.session?.scenario?.name)}</b> at shift minute ${esc(snap.clock.t)} of ${esc(snap.clock.horizon)}. ${esc(s.events.length)} engine events so far. Hidden fault: <b>${s.truth ? 'revealed' : 'sealed'}</b>.` : 'Connecting to the engine…'}</p>
      <div class="va-actions"><button type="button" class="btn-ghost" data-intent="operate">Open the live run</button><button type="button" class="btn-ghost" data-mode="engineering">Engineering mode</button></div></section>
    <section class="va-block va-bench"><h2><span>B</span>Historical benchmark <small>stored simulations</small></h2>
      ${active ? `<div class="va-stats"><div><b>${percentValue(active.correctRate)}</b><span>correct outcome on the fresh stress set${esc(ci)}</span></div><div><b>${whole(active.falseIdentification)}</b><span>false identifications</span></div><div><b>${whole(active.unnecessaryInterventions)}</b><span>unnecessary maintenance jobs</span></div>${v2 ? `<div><b>${percentValue(v2.correctRate)}</b><span>frozen V2 policy, same set</span></div>` : ''}</div>` : `<p>${s.evidenceError ? `Stored evidence could not be loaded: ${esc(s.evidenceError)}` : 'Loading stored evidence…'}</p>`}
      <p class="va-small">All benchmark values are simulations, not measurements from an operating semiconductor factory.</p>
      <div class="va-actions"><button type="button" class="btn-ghost" data-intent="evidence">Full benchmark evidence</button></div></section>
    <section class="va-block"><h2><span>C</span>Methodology</h2><p>CUSUM change detection on the shared meter, Bayesian comparison of 11 explanations, credible sets, and experiments (schedule shifts, pressure steps, isolation tests) ranked by expected information minus cost under hard production constraints. A person approves every action; recovery is verified from new data.</p><div class="va-actions"><button type="button" class="btn-ghost" data-intent="method">How it works</button></div></section>
    <section class="va-block"><h2><span>D</span>Assumptions</h2><ul><li>A synthetic six-station, three-bay wet-process section. No real plant data.</li><li>Only the shared meter, make-up flow, tank levels and bay pressures are measured. Station flows are model estimates.</li><li>Pressure limits, tank sizes, recipe profiles and the “Bay B cannot be isolated” rule are modelling choices.</li><li>Money values are illustrative placeholders; decisions are made on water, not price.</li></ul></section>
    <section class="va-block"><h2><span>E</span>Limitations</h2><ul><li>One fault at a time is modelled; two at once leads to abstention.</li><li>Hydraulics are simplified; water quality is represented by grade rules only.</li><li>Shortage allocation: the V3 priority rule is the default. The opt-in V4 constrained allocation removed preventable scrubber violations (37 → 0 over 150 stored simulations) at a cost of more lateness and 46 fewer completed lots.</li><li>“Optimal” only ever means optimal within the planning model, and only when the plan's certificate holds.</li><li>“Unavoidable” shortfall means unavoidable under the model's restriction rule, not proven for every policy.</li><li>Schedule-based diagnosis has prior art (for example a 2002 AMD patent). We do not claim it is new.</li><li>Water quality is grade separation (ultrapure vs utility), not a chemical model.</li></ul></section>
    <section class="va-block va-judge"><h2><span>F</span>Judge verification</h2><p>The controller never sees the hidden fault. Opening the Judge view reveals it for the current run only, together with the simulated truth ledger and a paired policy comparison.</p><div class="va-actions"><button type="button" class="btn-primary" data-intent="judge">${s.truth ? 'Open Judge view' : 'Go to the sealed Judge view'}</button></div></section>
  </div>`;
  bindIntents(root, api);
  root.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => { api.setMode(b.dataset.mode); api.setView('investigate'); }));
}

function bindIntents(root, api) { root.querySelectorAll('[data-intent]').forEach(button => button.addEventListener('click', () => api.go(button.dataset.intent))); }
