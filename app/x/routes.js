// Discover, Challenge and Validate routes.
import { esc, finite, num, whole } from './plain.js';
<<<<<<< HEAD
import { modeSwitch, v4EvidenceSection } from './v4.js';
import { benchmarkTable, keyNumbers, simpleMethodBody } from './validate-simple.js';
=======
import { modeSwitch } from './v4.js';
import { keyNumbers } from './validate-simple.js';
>>>>>>> ed39313 (Simplify FABTRACE validation and investigation results)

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

const EASY_CHALLENGES = ['twins', 'shortage', 'leak', 'bias', 'normal'];
const TOUGH_CHALLENGES = ['frozen'];

const CASE_FILE_META = {
  twins: {
    num: '01',
    hard: 'Two rinse stations always start together, so one shared meter only sees their combined total.',
    svg: `<svg class="cf-svg cf-svg-twins" viewBox="0 0 220 96" aria-hidden="true">
      <line x1="8" y1="76" x2="212" y2="76" class="cf-axis"/>
      <path class="cf-pulse cf-pulse-a" d="M18 76 L46 76 L58 26 L98 26 L110 76 L202 76"/>
      <path class="cf-pulse cf-pulse-b" d="M18 76 L50 76 L62 32 L102 32 L114 76 L202 76"/>
      <text x="148" y="22" class="cf-note">T1 + T2</text>
    </svg>`,
  },
  shortage: {
    num: '02',
    hard: 'Fresh supply is capped at 18 L/min, so a falling tank reflects rationing rather than a leak.',
    svg: `<svg class="cf-svg cf-svg-dry" viewBox="0 0 140 68" aria-hidden="true">
      <line x1="8" y1="24" x2="132" y2="24" class="cf-cap"/>
      <path class="cf-supply" d="M10 56 C32 54, 42 26, 62 24 L130 24"/>
      <text x="86" y="17" class="cf-note">18 L/min cap</text>
    </svg>`,
  },
  leak: {
    num: '03',
    hard: 'Unexplained water leaves the system even while every rinse station appears to behave normally.',
    svg: `<svg class="cf-svg cf-svg-leak" viewBox="0 0 140 68" aria-hidden="true">
      <path class="cf-pipe" d="M10 22 H130"/>
      <line x1="70" y1="22" x2="70" y2="30" class="cf-pipe"/>
      <path class="cf-drip" d="M70 32 C74 39 76 43 76 47 a6 6 0 1 1 -12 0 c0-4 2-8 6-15Z"/>
      <line x1="46" y1="60" x2="94" y2="60" class="cf-axis"/>
    </svg>`,
  },
  bias: {
    num: '04',
    hard: 'A misreading meter produces the exact same alarm pattern as real physical water loss.',
    svg: `<svg class="cf-svg cf-svg-bias" viewBox="0 0 140 68" aria-hidden="true">
      <path class="cf-arc" d="M28 54 A42 42 0 0 1 112 54"/>
      <line x1="70" y1="12" x2="70" y2="20" class="cf-tick"/>
      <line x1="70" y1="54" x2="70" y2="18" class="cf-needle"/>
      <circle cx="70" cy="54" r="4" class="cf-hub"/>
    </svg>`,
  },
  normal: {
    num: '05',
    hard: 'Ordinary sensor noise and batch variation can look like an anomaly if thresholds are too eager.',
    svg: `<svg class="cf-svg cf-svg-quiet" viewBox="0 0 140 68" aria-hidden="true">
      <line x1="8" y1="36" x2="132" y2="36" class="cf-axis"/>
      <path class="cf-flat" d="M10 36 Q32 34 52 36 T94 35 T130 36"/>
    </svg>`,
  },
  frozen: {
    num: '06',
    hard: 'Every batch is a fixed-start priority lot, so no schedule shift is permitted at all.',
    svg: `<svg class="cf-svg cf-svg-frozen" viewBox="0 0 140 68" aria-hidden="true">
      <line x1="12" y1="54" x2="128" y2="54" class="cf-axis"/>
      <rect class="cf-block cf-block-a" x="20" y="22" width="38" height="22" rx="2"/>
      <rect class="cf-block cf-block-b" x="66" y="22" width="38" height="22" rx="2"/>
      <line x1="112" y1="14" x2="112" y2="52" class="cf-lockbar"/>
    </svg>`,
  },
};

export function renderChallenge(root, api) {
  const scenarios = api.state().scenarios || [];
  const current = api.state().snap?.session?.scenario?.id;
  const byId = Object.fromEntries(scenarios.map(item => [item.id, item]));
  const flagship = byId.twins;
  const rows = EASY_CHALLENGES.filter(id => id !== 'twins').map(id => byId[id]).filter(Boolean);
  const frozen = byId[TOUGH_CHALLENGES[0]];

  const flagshipMarkup = item => {
    const meta = CASE_FILE_META[item.id];
    const isCurrent = item.id === current;
    return `<article class="cf-flagship ${isCurrent ? 'is-current' : ''}" data-case="${esc(item.id)}">
      <div class="cf-flagship-copy">
        <div class="cf-index"><span>CASE ${meta.num}</span><em>Flagship demonstration</em>${isCurrent ? '<b>Active</b>' : ''}</div>
        <h2>${esc(item.name)}</h2>
        <p class="cf-summary">${esc(item.description)}</p>
        <p class="cf-hard">${esc(meta.hard)}</p>
        <button type="button" class="cf-action" data-launch="${esc(item.id)}">${isCurrent ? 'Return to this case' : 'Open case file'} <span aria-hidden="true">→</span></button>
      </div>
      <div class="cf-flagship-art">${meta.svg}</div>
    </article>`;
  };

  const rowMarkup = item => {
    const meta = CASE_FILE_META[item.id] || { num: '—', hard: '', svg: '' };
    const isCurrent = item.id === current;
    return `<article class="cf-row ${isCurrent ? 'is-current' : ''}" data-case="${esc(item.id)}">
      <div class="cf-row-num">${meta.num}</div>
      <div class="cf-row-main">
        <div class="cf-row-head"><h3>${esc(item.name)}</h3>${isCurrent ? '<span class="cf-active">Active</span>' : ''}</div>
        <p class="cf-summary">${esc(item.description)}</p>
        <p class="cf-hard">${esc(meta.hard)}</p>
      </div>
      <div class="cf-row-art">${meta.svg}</div>
      <div class="cf-row-act">
        <button type="button" class="cf-action" data-launch="${esc(item.id)}">${isCurrent ? 'Return' : 'Start case'} <span aria-hidden="true">→</span></button>
      </div>
    </article>`;
  };

  const toughMarkup = item => {
    const meta = CASE_FILE_META[item.id];
    const isCurrent = item.id === current;
    return `<article class="cf-tough ${isCurrent ? 'is-current' : ''}" data-case="${esc(item.id)}">
      <div class="cf-tough-copy">
        <div class="cf-index"><span>CASE ${meta.num}</span><em>Hard constraint · abstention</em>${isCurrent ? '<b>Active</b>' : ''}</div>
        <h3>${esc(item.name)}</h3>
        <p class="cf-summary">${esc(item.description)}</p>
        <p class="cf-hard">${esc(meta.hard)}</p>
      </div>
      <div class="cf-tough-art">${meta.svg}</div>
      <div class="cf-tough-act">
        <button type="button" class="cf-action cf-action-light" data-launch="${esc(item.id)}">${isCurrent ? 'Return to this case' : 'Test this limit'} <span aria-hidden="true">→</span></button>
      </div>
    </article>`;
  };

  root.innerHTML = `
  <header class="ch-hero">
    <p class="kicker">Challenge · six curated case files</p>
    <h1>Six tests of water forensics.</h1>
    <p class="lede">Each case runs live on the simulation engine. Nothing is scripted.</p>
  </header>
  ${scenarios.length ? '' : '<p class="empty-note">Connecting to the engine catalogue…</p>'}
  ${flagship ? flagshipMarkup(flagship) : ''}
  ${rows.length ? `<section class="cf-list" aria-label="Additional case files">${rows.map(rowMarkup).join('')}</section>` : ''}
  ${frozen ? toughMarkup(frozen) : ''}
  ${api.state().allocationModes?.length ? `<section class="ch-group ch-alloc"><h2>Allocation mode</h2><p class="ch-sub">Default is V3 priority; V4 constrained allocation is opt-in under supply restriction.</p>${modeSwitch(api.state().allocationModes, api.state().snap?.session?.allocation || api.state().allocMode)}</section>` : ''}`;

  root.querySelectorAll('[data-launch]').forEach(button => {
    button.addEventListener('click', () => {
      const card = button.closest('[data-case]');
      card?.classList.add('is-launching');
      api.launch(button.dataset.launch);
    });
  });
}

export function renderValidate(root, api) {
  const s = api.state();
  const k = keyNumbers(s.evidenceV4);
  const st = k?.stress, sh = k?.shortage;
  const outcomes = st && sh ? `<div class="vr-outcomes">
      <article class="vr-outcome">
        <p class="eyebrow">01 / FINDING THE PROBLEM</p>
        <h2>Hidden problems found</h2>
        <strong class="vr-big">${whole(st.fab.correct)} <small>of ${whole(st.fab.faulty)}</small></strong>
        <p>FABTRACE named the cause. Watching the meter alone found ${whole(st.meter.correct)}; a conventional step test found ${whole(st.step.correct)}.</p>
        <div class="vr-mini-bars"><span style="--bar:${Math.round(st.meter.correct / Math.max(1, st.meter.faulty) * 100)}%"><i></i>meter only</span><span style="--bar:${Math.round(st.step.correct / Math.max(1, st.step.faulty) * 100)}%"><i></i>step test</span><span class="is-key" style="--bar:${Math.round(st.fab.correct / Math.max(1, st.fab.faulty) * 100)}%"><i></i>FABTRACE</span></div>
      </article>
      <article class="vr-outcome">
        <p class="eyebrow">02 / TEST WATER</p>
        <h2>Less water to investigate</h2>
        <strong class="vr-big">${num(st.fab.meanDiagnosticWater, 0)} <small>L per case</small></strong>
        <p>The same four-test budget used ${num(st.step.meanDiagnosticWater, 0)} L per case with a conventional step test.</p>
        <div class="vr-water-compare"><span><i style="width:${Math.min(100, st.fab.meanDiagnosticWater / Math.max(1, st.step.meanDiagnosticWater) * 100)}%"></i>FABTRACE</span><span><i class="is-muted" style="width:100%"></i>step test</span></div>
      </article>
      <article class="vr-outcome">
        <p class="eyebrow">03 / WHEN WATER RUNS SHORT</p>
        <h2>Protect the safety stage</h2>
        <strong class="vr-big">${whole(sh.rule.preventableHardViolations)} → ${whole(sh.opt.preventableHardViolations)}</strong>
        <p>Preventable safety violations under the default rule versus constrained allocation. The cost was ${whole(sh.lateness.meanDiff)} min more weighted lateness per shift and ${whole(sh.rule.lotsCompleted - sh.opt.lotsCompleted)} fewer lots.</p>
      </article>
    </div>` : `<p class="vr-loading">${s.evidenceV4Error ? `Stored evidence could not be loaded: ${esc(s.evidenceV4Error)}` : 'Loading stored results…'}</p>`;
  root.innerHTML = `
<<<<<<< HEAD
  <header class="vr-hero"><p class="kicker">Validate · simulated results</p><h1>Does it work?</h1></header>
  ${numbers}
  ${benchmarkTable(s.evidenceV4)}
  <div class="vr-foot">
    <p class="vr-how"><b>How we tested.</b> ${st ? `${whole(st.fab.faulty)} hard simulated faults (noisy meter, on-and-off and double faults)` : 'Hard simulated faults'}${sh ? ` and ${whole(sh.runs)} water-shortage shifts` : ''}, each run with and without FABTRACE on the same plant, fault and noise. Simulated plant, not a real factory.</p>
    ${st ? `<p class="vr-how"><b>Limits.</b> ${whole(st.fab.unresolved)} of ${whole(st.fab.faulty)} hard faults stay unresolved (FABTRACE says “not sure”), ${whole(st.fab.wrongFirst)} were first blamed on the wrong cause, and prices are placeholders.</p>` : ''}
    <div class="vr-actions"><button type="button" class="btn-primary" data-intent="judge">${s.truth ? 'See the revealed truth' : 'Reveal the hidden fault'}</button><button type="button" class="btn-ghost" data-intent="operate">Watch it live</button></div>
  </div>
  <details class="technical-details vr-more"><summary>How it works and full technical evidence</summary>${simpleMethodBody()}${s.evidenceV4 ? `<div class="secondary-grid">${v4EvidenceSection(s.evidenceV4.shortage, s.evidenceV4.steptest)}</div>` : ''}</details>`;
=======
  <header class="vr-hero"><p class="kicker">Validate · current engine results</p><h1>Does FABTRACE actually work?</h1><p class="vr-lede">Three plain answers from stored factory simulations: can it find a hidden problem, how much water does testing use, and what happens when supply runs short?</p></header>
  ${outcomes}
  <p class="vr-note">These results come from simulated factory scenarios, not an industrial deployment. <a class="vr-doc-link" href="https://github.com/absolutenoobtechie/FabTrace/blob/main/docs/v4/VALIDATION_REPORT_V4.md" target="_blank" rel="noreferrer">Read the technical evidence</a>.</p>
  <div class="vr-actions"><button type="button" class="btn-primary" data-intent="operate">Watch it live</button></div>`;
>>>>>>> ed39313 (Simplify FABTRACE validation and investigation results)
  bindIntents(root, api);
}

function bindIntents(root, api) { root.querySelectorAll('[data-intent]').forEach(button => button.addEventListener('click', () => api.go(button.dataset.intent))); }
