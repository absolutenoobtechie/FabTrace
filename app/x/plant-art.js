// Illustrated cross-section of the simulated plant for Experience Mode.
// Built once; update() only changes attributes from the live engine snapshot.
// Only the shared meter (M1), make-up flow and tank levels are measured. Rinse-station
// flows are animated from the engine's schedule-based expectation and are labelled as such.

import { esc, finite, num, shortTool, zoneName } from './plain.js';

const NS = 'http://www.w3.org/2000/svg';
const TOOL_X = { T1: 528, T2: 578, T3: 638, T4: 688, T5: 748, T6: 798 };
const BAYS = [{ id: 'Z1', x: 512, tools: ['T1', 'T2'] }, { id: 'Z2', x: 622, tools: ['T3', 'T4'] }, { id: 'Z3', x: 732, tools: ['T5', 'T6'] }];

const PIPES = {
  feed: 'M118 436 H196 V372 H222',
  product: 'M340 372 H352 V300 H372',
  header: 'M436 262 H470 V238 H842',
  reject: 'M282 394 V476 H884 V452',
  rinse: 'M520 452 H884',
  util: 'M920 432 V412 H948',
  ...Object.fromEntries(Object.entries(TOOL_X).map(([id, x]) => [id, `M${x + 14} 238 V352`])),
};

function toolMarkup(id) {
  const x = TOOL_X[id];
  return `<g class="pa-tool" data-tool="${id}" transform="translate(${x} 352)">
    <rect class="pa-tool-shadow" x="2" y="4" width="30" height="78" rx="2"/>
    <rect class="pa-tool-body" width="30" height="78" rx="2"/>
    <rect class="pa-tool-window" x="5" y="8" width="20" height="22" rx="1"/>
    <path class="pa-tool-water" d="M8 27 Q15 21 22 27 V30 H8Z"/>
    <path class="pa-tool-nozzle" d="M15 0 V10"/>
    <rect class="pa-tool-led" x="5" y="38" width="20" height="3"/>
    <path class="pa-tool-grille" d="M6 52 H24 M6 58 H24 M6 64 H24"/>
    <text class="pa-tool-label" x="15" y="98" text-anchor="middle">${shortTool(id).replace('Station ', 'S')}</text>
    <g class="pa-tool-mark"><circle cx="15" cy="-22" r="11"/><text x="15" y="-18" text-anchor="middle">?</text></g>
  </g>`;
}

function tank(x, y, w, h, id, cls) {
  return `<g class="pa-tank ${cls}" data-tank="${id}">
    <path class="pa-tank-body" d="M${x} ${y + 8} V${y + h} Q${x + w / 2} ${y + h + 10} ${x + w} ${y + h} V${y + 8}"/>
    <clipPath id="clip-${id}"><path d="M${x} ${y + 8} V${y + h} Q${x + w / 2} ${y + h + 10} ${x + w} ${y + h} V${y + 8}Z"/></clipPath>
    <rect class="pa-tank-fill" clip-path="url(#clip-${id})" x="${x}" y="${y + h}" width="${w}" height="0" data-full-y="${y + 8}" data-h="${h}"/>
    <ellipse class="pa-tank-top" cx="${x + w / 2}" cy="${y + 8}" rx="${w / 2}" ry="8"/>
    <path class="pa-tank-ribs" d="M${x} ${y + h * 0.35} H${x + w} M${x} ${y + h * 0.7} H${x + w}"/>
  </g>`;
}

export function createPlantArt(root, { onSelectArea } = {}) {
  root.innerHTML = `<svg class="plant-art" viewBox="0 96 1000 444" role="img" aria-labelledby="paTitle paDesc" preserveAspectRatio="xMidYMid meet">
  <title id="paTitle">Illustrated water path through the simulated factory</title>
  <desc id="paDesc">Fresh water is purified and stored, sent through one shared meter to six rinse stations in three bays, and partly recovered for cooling and scrubbers.</desc>
  <defs>
    <linearGradient id="paSky" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#f6f0e6"/><stop offset="1" stop-color="#ede3d2"/></linearGradient>
    <linearGradient id="paWater" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#4fb7bd"/><stop offset="1" stop-color="#1c7d88"/></linearGradient>
    <linearGradient id="paReclaim" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#9db37e"/><stop offset="1" stop-color="#5f7d4a"/></linearGradient>
    <linearGradient id="paGlass" x1="0" x2="1"><stop offset="0" stop-color="#fbf7ef"/><stop offset="1" stop-color="#efe6d6"/></linearGradient>
    <pattern id="paHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V6" stroke="#cbbfa9" stroke-width="1.2"/></pattern>
  </defs>
  <rect width="1000" height="540" fill="url(#paSky)"/>
  <path class="pa-hills" d="M0 404 C120 380 210 392 300 400 S520 372 640 388 S860 380 1000 396 V452 H0Z"/>
  <rect class="pa-ground" x="0" y="452" width="1000" height="88"/>
  <path class="pa-ground-line" d="M0 452 H1000"/>
  <rect class="pa-under" x="0" y="453" width="1000" height="40" fill="url(#paHatch)" opacity=".5"/>

  <!-- 1 fresh water -->
  <g class="pa-area" data-area="fresh">
    <path class="pa-basin" d="M24 452 L44 428 H176 L196 452Z"/>
    <path class="pa-basin-water" d="M36 444 L48 432 H172 L184 444Z"/>
    <path class="pa-ripple" d="M62 438 q8 -3 16 0 t16 0 M112 440 q8 -3 16 0 t16 0"/>
    <g class="pa-pumphouse"><rect x="122" y="392" width="44" height="40"/><path d="M118 394 L144 378 L170 394Z"/><rect class="pa-door" x="138" y="410" width="12" height="22"/></g>
  </g>

  <!-- 2 purification + storage -->
  <g class="pa-area" data-area="purify">
    <rect class="pa-slab" x="208" y="444" width="236" height="8"/>
    <g class="pa-ro">${[0, 1, 2].map(i => `<rect x="222" y="${350 + i * 22}" width="118" height="16" rx="8"/><circle cx="230" cy="${358 + i * 22}" r="3"/><circle cx="332" cy="${358 + i * 22}" r="3"/>`).join('')}<path class="pa-ro-frame" d="M226 344 V444 M336 344 V444"/></g>
    <g class="pa-polisher"><rect x="352" y="318" width="14" height="126" rx="7"/><rect class="pa-polisher-band" x="352" y="352" width="14" height="5"/></g>
    ${tank(372, 254, 64, 190, 'UPW_TANK', 'upw')}
  </g>

  <!-- shared meter -->
  <g class="pa-meter" data-area="meter" transform="translate(470 238)">
    <circle class="pa-meter-ring" r="24"/><circle class="pa-meter-face" r="19"/>
    <path class="pa-meter-needle" d="M0 0 L0 -15"/><circle class="pa-meter-hub" r="3"/>
    <circle class="pa-meter-pulse" r="24"/>
  </g>

  <!-- 3 fab -->
  <g class="pa-area pa-fab" data-area="fab">
    <path class="pa-fab-shadow" d="M498 452 V214 L860 214 V452Z" transform="translate(10 6)"/>
    <path class="pa-fab-roof" d="M490 214 ${[0, 1, 2, 3, 4, 5].map(i => `L${490 + i * 62} 184 L${490 + (i + 1) * 62} 214`).join(' ')} Z"/>
    <path class="pa-fab-skylights" d="${[0, 1, 2, 3, 4, 5].map(i => `M${490 + i * 62 + 2} 186 L${490 + i * 62 + 2} 212`).join(' ')}"/>
    <rect class="pa-fab-wall" x="490" y="214" width="372" height="238"/>
    <rect class="pa-fab-clean" x="502" y="226" width="348" height="214"/>
    <path class="pa-fab-filters" d="${Array.from({ length: 11 }, (_, i) => `M${512 + i * 31} 228 h22`).join(' ')}"/>
    ${BAYS.map(bay => `<g class="pa-bay" data-zone="${bay.id}"><rect class="pa-bay-floor" x="${bay.x}" y="432" width="102" height="8"/><text class="pa-bay-label" x="${bay.x + 51}" y="292" text-anchor="middle">${zoneName(bay.id).toUpperCase()}</text><rect class="pa-bay-alert" x="${bay.x - 4}" y="300" width="110" height="140" rx="4"/></g>`).join('')}
    <path class="pa-bay-div" d="M617 300 V440 M727 300 V440"/>
  </g>

  <!-- 4 reclaim + reuse -->
  <g class="pa-area" data-area="reclaim">
    ${tank(866, 356, 46, 88, 'RECLAIM_TANK', 'reclaim')}
    <g class="pa-tower"><path d="M926 452 C936 410 930 376 940 330 H984 C994 376 988 410 998 452Z"/><path class="pa-tower-band" d="M934 404 H990"/></g>
    <g class="pa-steam"><circle cx="962" cy="316" r="10"/><circle cx="972" cy="300" r="13"/><circle cx="958" cy="284" r="9"/></g>
  </g>

  <g class="pa-pipes">${Object.entries(PIPES).map(([id, d]) => `<path class="pa-pipe pa-pipe-${/^T\d$/.test(id) ? 'drop' : id}" data-pipe="${id}" d="${d}"/>`).join('')}</g>
  <g class="pa-particles"></g>
  <g class="pa-tools">${Object.keys(TOOL_X).map(toolMarkup).join('')}</g>

  <g class="pa-captions">
    <g class="pa-cap" data-cap="fresh" transform="translate(30 116)"><text class="pa-cap-n">01</text><text class="pa-cap-t" y="22">Fresh water</text><text class="pa-cap-v" y="42" data-v="fresh">—</text></g>
    <g class="pa-cap" data-cap="purify" transform="translate(214 116)"><text class="pa-cap-n">02</text><text class="pa-cap-t" y="22">Purify &amp; store</text><text class="pa-cap-v" y="42" data-v="purify">—</text></g>
    <g class="pa-cap" data-cap="fab" transform="translate(500 116)"><text class="pa-cap-n">03</text><text class="pa-cap-t" y="22">Make chips</text><text class="pa-cap-v" y="42" data-v="fab">—</text></g>
    <g class="pa-cap" data-cap="reclaim" transform="translate(872 116)"><text class="pa-cap-n">04</text><text class="pa-cap-t" y="22">Recover</text><text class="pa-cap-v" y="42" data-v="reclaim">—</text></g>
    <path class="pa-cap-rule" d="M30 166 H990"/>
  </g>
  <g class="pa-meter-label" transform="translate(462 206)"><text class="pa-meter-t" text-anchor="end">SHARED METER</text><text class="pa-meter-v" text-anchor="end" y="-14" data-v="meter">—</text></g>
  <text class="pa-supply-flag" x="30" y="486" data-v="supply"></text>
  </svg>`;

  const svg = root.querySelector('svg');
  const particleLayer = svg.querySelector('.pa-particles');
  const pipes = Object.fromEntries([...svg.querySelectorAll('[data-pipe]')].map(path => [path.dataset.pipe, { path, length: path.getTotalLength(), flow: 0, dots: [] }]));
  for (const [id, pipe] of Object.entries(pipes)) {
    const count = Math.max(2, Math.round(pipe.length / 34));
    for (let i = 0; i < count; i += 1) {
      const dot = document.createElementNS(NS, 'circle');
      dot.setAttribute('r', /^T\d$/.test(id) ? 2.2 : 2.8);
      dot.setAttribute('class', `pa-dot pa-dot-${['reject', 'rinse', 'util'].includes(id) ? 'reclaim' : 'water'}`);
      particleLayer.append(dot);
      pipe.dots.push({ el: dot, offset: i / count });
    }
  }
  svg.querySelectorAll('[data-area]').forEach(node => node.addEventListener('click', () => onSelectArea?.(node.dataset.area)));

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let last = performance.now(); let frame = 0; let running = false;
  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    for (const pipe of Object.values(pipes)) {
      const speed = pipe.flow > 0 ? 18 + Math.min(70, pipe.flow * 1.4) : 0;
      for (const dot of pipe.dots) {
        if (speed > 0 && !reduced.matches) dot.offset = (dot.offset + speed * dt / pipe.length) % 1;
        const point = pipe.path.getPointAtLength(dot.offset * pipe.length);
        dot.el.setAttribute('cx', point.x.toFixed(1)); dot.el.setAttribute('cy', point.y.toFixed(1));
        dot.el.style.opacity = pipe.flow > 0.05 ? '' : '0';
      }
    }
    if (running) frame = requestAnimationFrame(tick);
  }
  function setRunning(value) {
    if (value === running) return;
    running = value;
    if (running) { last = performance.now(); frame = requestAnimationFrame(tick); } else cancelAnimationFrame(frame);
  }
  const visibility = new IntersectionObserver(entries => setRunning(entries.some(entry => entry.isIntersecting) && !document.hidden));
  visibility.observe(svg);
  document.addEventListener('visibilitychange', () => setRunning(!document.hidden && svg.isConnected && svg.getBoundingClientRect().width > 0));

  const setText = (key, text) => { const node = svg.querySelector(`[data-v="${key}"]`); if (node) node.textContent = text; };

  function update(snapshot, view) {
    const net = Object.fromEntries((snapshot?.network?.pipes || []).map(pipe => [pipe.id, pipe]));
    const plant = snapshot?.plant || {};
    const header = net.P_HEADER || {};
    const observed = finite(header.measuredLpm);
    pipes.feed.flow = net.P_FEED?.measuredLpm ?? net.P_FEED?.expectedLpm ?? 0;
    pipes.product.flow = net.P_PRODUCT?.measuredLpm ?? 0;
    pipes.header.flow = header.measuredLpm ?? 0;
    pipes.reject.flow = net.P_REJECT?.expectedLpm ?? 0;
    pipes.util.flow = net.P_RECLAIM_UTIL?.expectedLpm ?? 0;
    const tools = plant.tools || [];
    pipes.rinse.flow = tools.some(tool => tool.state === 'run') ? 6 : 0;
    for (const tool of tools) {
      if (pipes[tool.id]) pipes[tool.id].flow = tool.state === 'run' ? (net[`P_${tool.id}`]?.expectedLpm ?? 4) : tool.state === 'flushing' ? 3 : 0;
      const node = svg.querySelector(`[data-tool="${tool.id}"]`);
      if (!node) continue;
      node.dataset.state = tool.state || 'idle';
      node.dataset.mark = view.marks?.[tool.id] || '';
      node.querySelector('.pa-tool-mark text').textContent = node.dataset.mark === 'identified' ? '!' : '?';
    }
    for (const zone of plant.zones || []) {
      const node = svg.querySelector(`[data-zone="${zone.id}"]`);
      if (node) { node.dataset.state = zone.state || 'normal'; node.dataset.mark = view.marks?.[zone.id] || ''; }
    }
    for (const tankInfo of plant.tanks || []) {
      const fill = svg.querySelector(`[data-tank="${tankInfo.id}"] .pa-tank-fill`);
      if (!fill || !finite(tankInfo.levelL) || !finite(tankInfo.capacityL)) continue;
      const h = Number(fill.dataset.h); const top = Number(fill.dataset.fullY);
      const fraction = Math.max(0, Math.min(1, tankInfo.levelL / tankInfo.capacityL));
      const fillH = (h - 8) * fraction;
      fill.setAttribute('y', String(top + (h - 8) - fillH)); fill.setAttribute('height', String(fillH + 10));
    }
    const upw = (plant.tanks || []).find(item => item.id === 'UPW_TANK');
    const reclaim = (plant.tanks || []).find(item => item.id === 'RECLAIM_TANK');
    const running = tools.filter(tool => tool.state === 'run').length;
    const supply = plant.supply;
    setText('fresh', supply ? `${num(supply.freshAllowanceLpm, 0)} L/min allowed` : 'not started');
    setText('purify', upw ? `${num(upw.levelL / 1000, 1)} m³ ultrapure stored` : 'not started');
    setText('fab', snapshot?.clock?.t > 0 ? `${running} of 6 stations rinsing` : 'not started');
    setText('reclaim', reclaim ? `${num(reclaim.levelL / 1000, 1)} m³ for reuse` : 'not started');
    setText('meter', observed ? `${num(header.measuredLpm, 1)} L/min` : snapshot?.clock?.t > 0 ? 'no reading' : 'not reading yet');
    setText('supply', supply?.restricted ? `Fresh supply restricted to ${num(supply.freshAllowanceLpm, 0)} L/min` : '');
    svg.dataset.meter = view.meterAlert ? 'alert' : observed ? 'live' : 'idle';
    svg.dataset.focus = view.focus || '';
    const needle = svg.querySelector('.pa-meter-needle');
    const angle = observed ? Math.max(-130, Math.min(130, -130 + header.measuredLpm / 90 * 260)) : -130;
    needle.setAttribute('transform', `rotate(${angle.toFixed(1)})`);
    if (reduced.matches) tick(performance.now());
  }

  return { update, svg, destroy: () => { setRunning(false); visibility.disconnect(); } };
}

export function areaTitle(area) {
  return ({ fresh: 'Fresh water', purify: 'Purify & store', meter: 'The shared meter', fab: 'Make chips', reclaim: 'Recover & reuse' })[area] || esc(area);
}
