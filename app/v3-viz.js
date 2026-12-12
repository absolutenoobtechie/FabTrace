const POSITIONS = {
  FRESH: { x: 34, y: 246, w: 126, h: 92, kind: 'source' },
  UPW_PLANT: { x: 208, y: 246, w: 156, h: 92, kind: 'plant' },
  UPW_TANK: { x: 412, y: 246, w: 128, h: 92, kind: 'tank' },
  HEADER: { x: 586, y: 246, w: 154, h: 92, kind: 'header' },
  Z1: { x: 792, y: 95, w: 148, h: 74, kind: 'zone' },
  Z2: { x: 792, y: 244, w: 148, h: 74, kind: 'zone' },
  Z3: { x: 792, y: 393, w: 148, h: 74, kind: 'zone' },
  T1: { x: 1005, y: 70, w: 112, h: 66, kind: 'tool' },
  T2: { x: 1140, y: 70, w: 112, h: 66, kind: 'tool' },
  T3: { x: 1005, y: 219, w: 112, h: 66, kind: 'tool' },
  T4: { x: 1140, y: 219, w: 112, h: 66, kind: 'tool' },
  T5: { x: 1005, y: 368, w: 112, h: 66, kind: 'tool' },
  T6: { x: 1140, y: 368, w: 112, h: 66, kind: 'tool' },
  RECLAIM_TANK: { x: 422, y: 474, w: 150, h: 82, kind: 'reclaim' },
  UTILITY: { x: 650, y: 474, w: 154, h: 82, kind: 'utility' },
  DRAIN: { x: 1028, y: 495, w: 150, h: 74, kind: 'drain' },
};

const TOOL_IDS = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'];
const ZONE_IDS = ['Z1', 'Z2', 'Z3'];
const NODE_IDS = ['FRESH', 'UPW_PLANT', 'UPW_TANK', 'HEADER', 'Z1', 'Z2', 'Z3', ...TOOL_IDS, 'RECLAIM_TANK', 'UTILITY', 'DRAIN'];
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const number = (value, digits = 1) => Number.isFinite(value) ? value.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '—';
const whole = value => Number.isFinite(value) ? Math.round(value).toLocaleString() : '—';

function center(id) {
  const position = POSITIONS[id] || { x: 0, y: 0, w: 0, h: 0 };
  return [position.x + position.w / 2, position.y + position.h / 2];
}

function pipePath(pipe) {
  const from = pipe.from;
  const to = pipe.to;
  const [sx, sy] = center(from);
  const [tx, ty] = center(to);
  if (!POSITIONS[from] || !POSITIONS[to]) return '';
  if (pipe.id === 'P_FEED' || pipe.id === 'P_PRODUCT' || pipe.id === 'P_HEADER') return `M ${sx} ${sy} H ${tx}`;
  if (pipe.id === 'P_REJECT' || pipe.id === 'P_OVERFLOW') return `M ${sx} ${sy + 10} C ${sx + 50} ${sy + 120} ${tx - 85} ${ty - 100} ${tx} ${ty}`;
  if (pipe.id === 'P_FRESH_UTIL') return `M ${sx + 50} ${sy + 35} C ${sx + 100} ${sy + 170} ${tx - 70} ${ty - 70} ${tx} ${ty}`;
  if (pipe.id === 'P_RECLAIM_UTIL') return `M ${sx + 75} ${sy} C ${sx + 85} ${sy - 80} ${tx - 65} ${ty + 80} ${tx} ${ty}`;
  if (pipe.id.includes('_RECLAIM')) return `M ${sx} ${sy + 5} C ${sx - 24} ${sy + 125} ${tx + 85} ${ty - 65} ${tx} ${ty}`;
  if (pipe.id.includes('_DRAIN') || pipe.id.includes('_FLUSH')) return `M ${sx} ${sy + 5} C ${sx + 30} ${sy + 115} ${tx - 92} ${ty - 65} ${tx} ${ty}`;
  if (ZONE_IDS.includes(from) && TOOL_IDS.includes(to)) return `M ${sx} ${sy} H ${tx}`;
  if (from === 'HEADER' && ZONE_IDS.includes(to)) return `M ${sx} ${sy} C ${sx + 32} ${sy} ${tx - 38} ${ty} ${tx} ${ty}`;
  return `M ${sx} ${sy} C ${sx + 44} ${sy} ${tx - 44} ${ty} ${tx} ${ty}`;
}

function gradeClass(grade) {
  const value = String(grade || '').toLowerCase();
  if (value.includes('upw')) return 'upw';
  if (value.includes('fresh')) return 'fresh';
  if (value.includes('reclaim') || value.includes('utility')) return 'reclaim';
  if (value.includes('spent') || value.includes('flush')) return 'spent';
  return 'drain';
}

function flowFor(snapshot, id) {
  return snapshot?.network?.pipes?.find(pipe => pipe.id === id) || {};
}

function nodeData(id, snapshot) {
  const tools = snapshot?.plant?.tools || [];
  const zones = snapshot?.plant?.zones || [];
  const tanks = snapshot?.plant?.tanks || [];
  const pipe = flowFor(snapshot, 'P_HEADER');
  const tool = tools.find(item => item.id === id);
  const zone = zones.find(item => item.id === id);
  const tank = tanks.find(item => item.id === id);
  const diagnosis = snapshot?.investigation?.diagnosis;
  if (tool) return {
    id, kind: 'tool',
    line1: tool.state === 'run' ? `${tool.lot || 'running'} · ${tool.phase || 'process'}` : tool.state,
    line2: `${number(tool.expectedDrawLpm)} L/min model`,
    suspicion: tool.suspicion || 0,
    confirmed: diagnosis?.location?.id === id,
    status: tool.state,
  };
  if (zone) return {
    id, kind: 'zone', line1: `${number(zone.pressureBar, 2)} bar`,
    line2: zone.isolatable ? 'isolation permitted' : 'shared / not isolatable',
    suspicion: zone.leakSuspicion || 0, confirmed: diagnosis?.location?.id === id, status: zone.state,
  };
  if (id === 'HEADER') return { id, kind: 'header', line1: 'M1 · shared meter', line2: Number.isFinite(pipe.unexplainedLpm) ? `Δ ${number(pipe.unexplainedLpm)} L/min` : 'reading unavailable', suspicion: Math.abs(pipe.unexplainedLpm || 0) > 0.8 ? 0.2 : 0, confirmed: false, status: 'meter' };
  if (id === 'FRESH') return { id, kind: 'source', line1: snapshot?.plant?.supply?.restricted ? 'restricted supply' : 'nominal supply', line2: `${number(snapshot?.plant?.supply?.freshAllowanceLpm)} L/min allowance`, status: 'source' };
  if (id === 'UPW_PLANT') return { id, kind: 'plant', line1: 'RO + polishing', line2: `${number((snapshot?.plant?.allocation?.productionCapLpm || 0))} L/min cap`, status: 'process' };
  if (id === 'UPW_TANK') return { id, kind: 'tank', line1: 'process grade', line2: `${whole(tank?.levelL)} L`, status: 'tank' };
  if (id === 'RECLAIM_TANK') return { id, kind: 'reclaim', line1: 'utility grade only', line2: `${whole(tank?.levelL)} L`, status: 'tank' };
  if (id === 'UTILITY') return { id, kind: 'utility', line1: 'reclaim before fresh', line2: `${number(snapshot?.plant?.allocation?.utilityFromReclaimLpm)} L/min reclaim`, status: 'utility' };
  return { id, kind: 'drain', line1: 'spent + flush water', line2: 'discharge boundary', status: 'drain' };
}

function tankMarkup(id, position, snapshot, data) {
  const tank = (snapshot?.plant?.tanks || []).find(item => item.id === id);
  const ratio = Number.isFinite(tank?.levelL) && Number.isFinite(tank?.capacityL) && tank.capacityL > 0 ? Math.max(0, Math.min(1, tank.levelL / tank.capacityL)) : 0;
  const liquidHeight = Math.max(3, (position.h - 30) * ratio);
  return `<rect class="machine-shell" x="${position.x}" y="${position.y}" width="${position.w}" height="${position.h}" rx="7"/><path class="tank-top" d="M${position.x + 18} ${position.y + 18} Q${position.x + position.w / 2} ${position.y - 5} ${position.x + position.w - 18} ${position.y + 18}"/><rect class="tank-liquid" x="${position.x + 15}" y="${position.y + position.h - 15 - liquidHeight}" width="${position.w - 30}" height="${liquidHeight}" rx="3"/><text class="machine-title" x="${position.x + 12}" y="${position.y + 31}">${esc(data.id === 'RECLAIM_TANK' ? 'RECLAIM TANK' : 'UPW TANK')}</text><text class="machine-sub" x="${position.x + 12}" y="${position.y + 48}">${esc(data.line1)}</text><text class="machine-value" x="${position.x + 12}" y="${position.y + 68}">${esc(data.line2)}</text>`;
}

function nodeMarkup(id, snapshot, selected) {
  const position = POSITIONS[id];
  const data = nodeData(id, snapshot);
  const classes = ['factory-node', `node-${data.kind}`, selected === id ? 'is-selected' : '', data.suspicion > 0.18 ? 'is-suspect' : '', data.confirmed ? 'is-confirmed' : '', data.status === 'maintenance' ? 'is-maintenance' : '', data.status === 'run' ? 'is-running' : '', data.status === 'idle' ? 'is-idle' : '', data.status === 'isolated' || data.status === 'flushing' ? 'is-constrained' : ''].filter(Boolean).join(' ');
  let body;
  if (data.kind === 'tank' || data.kind === 'reclaim') body = tankMarkup(id, position, snapshot, data);
  else if (data.kind === 'tool') body = `<rect class="machine-shell" x="${position.x}" y="${position.y}" width="${position.w}" height="${position.h}" rx="5"/><rect class="tool-window" x="${position.x + 10}" y="${position.y + 13}" width="18" height="18" rx="2"/><circle class="state-light" cx="${position.x + position.w - 14}" cy="${position.y + 17}" r="4"/><text class="machine-title" x="${position.x + 38}" y="${position.y + 26}">${esc(id)}</text><text class="machine-sub" x="${position.x + 10}" y="${position.y + 47}">${esc(data.line1)}</text><text class="machine-value" x="${position.x + 10}" y="${position.y + 59}">${esc(data.line2)}</text>`;
  else if (data.kind === 'zone') body = `<rect class="machine-shell" x="${position.x}" y="${position.y}" width="${position.w}" height="${position.h}" rx="5"/><path class="zone-roof" d="M${position.x + 11} ${position.y + 16} H${position.x + position.w - 11}"/><text class="machine-title" x="${position.x + 12}" y="${position.y + 32}">${esc(id)} · ZONE</text><text class="machine-sub" x="${position.x + 12}" y="${position.y + 49}">${esc(data.line1)}</text><text class="machine-value" x="${position.x + 12}" y="${position.y + 65}">${esc(data.line2)}</text>`;
  else body = `<rect class="machine-shell" x="${position.x}" y="${position.y}" width="${position.w}" height="${position.h}" rx="5"/><path class="machine-glyph" d="M${position.x + 17} ${position.y + 58} V${position.y + 33} L${position.x + 34} ${position.y + 17} L${position.x + 51} ${position.y + 33} V${position.y + 58}"/><text class="machine-title" x="${position.x + 62}" y="${position.y + 31}">${esc(id === 'UPW_PLANT' ? 'UPW PLANT' : id === 'FRESH' ? 'FRESH' : id)}</text><text class="machine-sub" x="${position.x + 62}" y="${position.y + 48}">${esc(data.line1)}</text><text class="machine-value" x="${position.x + 62}" y="${position.y + 65}">${esc(data.line2)}</text>`;
  return `<g class="${classes}" data-node="${esc(id)}" tabindex="0" role="button" aria-label="${esc(data.id)}: ${esc(data.line1)}. ${esc(data.line2)}">${body}</g>`;
}

export function renderFactory(svg, { topology, snapshot, selectedNode, onSelect }) {
  if (!svg || !topology || !snapshot) return;
  const pipes = (topology.pipes || []).map(pipe => ({ ...pipe, d: pipePath(pipe) })).filter(pipe => pipe.d);
  const pipeMarkup = pipes.map(pipe => {
    const flow = flowFor(snapshot, pipe.id);
    const amount = Number.isFinite(flow.measuredLpm) ? flow.measuredLpm : flow.expectedLpm;
    const state = amount > 0.05 ? 'is-flowing' : 'is-still';
    const suspect = pipe.id === 'P_HEADER' && Number.isFinite(flow.unexplainedLpm) && Math.abs(flow.unexplainedLpm) > 0.8 ? 'is-suspect' : '';
    return `<path class="factory-pipe ${gradeClass(pipe.grade)} ${state} ${suspect}" d="${pipe.d}" data-pipe="${esc(pipe.id)}" marker-end="url(#arrow-${gradeClass(pipe.grade)})"><title>${esc(pipe.id)} · ${Number.isFinite(amount) ? number(amount) + ' L/min' : 'reading unavailable'}</title></path>`;
  }).join('');
  const zoneTitles = `<text class="zone-label" x="792" y="81">ZONE 01 · PROCESS</text><text class="zone-label" x="792" y="230">ZONE 02 · SHARED RETURN</text><text class="zone-label" x="792" y="379">ZONE 03 · PROCESS</text>`;
  const labels = `<text class="pipe-label" x="600" y="232">M1 · SHARED METER</text><text class="pipe-label" x="38" y="231">FRESH FEED</text><text class="pipe-label" x="640" y="462">UTILITY · RECLAIM</text><text class="pipe-label" x="1028" y="482">SPENT / FLUSH</text>`;
  const nodes = NODE_IDS.map(id => nodeMarkup(id, snapshot, selectedNode)).join('');
  svg.innerHTML = `<defs><marker id="arrow-upw" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 Z" fill="#16858c"/></marker><marker id="arrow-fresh" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 Z" fill="#5a9b8e"/></marker><marker id="arrow-reclaim" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 Z" fill="#6f9368"/></marker><marker id="arrow-spent" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 Z" fill="#9a8f80"/></marker><marker id="arrow-drain" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 Z" fill="#9a8f80"/></marker></defs><g class="factory-background"><rect x="0" y="0" width="1280" height="610" fill="#eee6d8"/><path d="M780 52 H1265 M780 201 H1265 M780 350 H1265" class="zone-guide"/>${zoneTitles}${labels}</g><g class="factory-pipes">${pipeMarkup}</g><g class="factory-nodes">${nodes}</g>`;
  svg.querySelectorAll('[data-node]').forEach(node => {
    const select = () => onSelect?.(node.dataset.node);
    node.addEventListener('click', select);
    node.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(); } });
  });
}

function canvasContext(canvas) {
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  const context = canvas.getContext('2d');
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { context, width: rect.width, height: rect.height };
}

function drawGroups(context, rows, key, x, y, color, width = 2, dash = []) {
  context.strokeStyle = color;
  context.lineWidth = width;
  context.setLineDash(dash);
  let group = [];
  const flush = () => {
    if (!group.length) return;
    context.beginPath();
    group.forEach((row, index) => index ? context.lineTo(x(row.t), y(row[key])) : context.moveTo(x(row.t), y(row[key])));
    context.stroke();
    group = [];
  };
  rows.forEach(row => Number.isFinite(row[key]) ? group.push(row) : flush());
  flush();
  context.setLineDash([]);
}

export function drawSignalChart(canvas, snapshot) {
  const box = canvasContext(canvas);
  if (!box) return;
  const { context, width, height } = box;
  context.clearRect(0, 0, width, height);
  const rows = snapshot?.history || [];
  const values = rows.flatMap(row => [row.meter, row.expected]).filter(Number.isFinite);
  const max = Math.max(20, ...values, 1) * 1.1;
  const minT = rows[0]?.t ?? 0;
  const maxT = rows.at(-1)?.t ?? Math.max(1, snapshot?.clock?.horizon || 1);
  const x = time => ((time - minT) / Math.max(1, maxT - minT)) * width;
  const y = value => height - 18 - (value / max) * Math.max(10, height - 30);
  context.strokeStyle = '#d5ccbd';
  context.lineWidth = 1;
  for (let i = 1; i < 4; i += 1) { const lineY = i * height / 4; context.beginPath(); context.moveTo(0, lineY); context.lineTo(width, lineY); context.stroke(); }
  drawGroups(context, rows, 'expected', x, y, '#16858c', 1.5, [5, 4]);
  drawGroups(context, rows, 'meter', x, y, '#171711', 2);
  rows.forEach(row => {
    if (Number.isFinite(row.meter) && Number.isFinite(row.expected) && Number.isFinite(row.residual) && Math.abs(row.residual) > 0.6) {
      context.strokeStyle = '#f05c2b'; context.globalAlpha = 0.4; context.beginPath(); context.moveTo(x(row.t), y(row.expected)); context.lineTo(x(row.t), y(row.meter)); context.stroke(); context.globalAlpha = 1;
    }
  });
  context.fillStyle = '#736e64'; context.font = '11px Source Sans 3, sans-serif'; context.fillText(`${Math.round(max)} L/min`, 7, 13); context.fillText(`t=${minT}`, 7, height - 4); context.fillText(`t=${maxT}`, Math.max(7, width - 40), height - 4);
}

export function drawProbabilityChart(canvas, snapshot) {
  const box = canvasContext(canvas);
  if (!box) return;
  const { context, width, height } = box;
  context.clearRect(0, 0, width, height);
  const rows = snapshot?.investigation?.probabilityHistory || [];
  if (!rows.length) { context.fillStyle = '#736e64'; context.font = '13px Source Sans 3, sans-serif'; context.fillText('Confidence appears after an anomaly.', 10, 24); return; }
  const top = (snapshot.investigation.hypotheses || []).slice(0, 3).map(hypothesis => hypothesis.id);
  const colors = ['#f05c2b', '#16858c', '#171711'];
  const x = index => rows.length < 2 ? 0 : index / (rows.length - 1) * width;
  const y = value => height - 8 - value * (height - 19);
  top.forEach((id, index) => {
    context.strokeStyle = colors[index]; context.lineWidth = index === 0 ? 2.3 : 1.4; context.beginPath();
    rows.forEach((row, rowIndex) => { const value = Number.isFinite(row.p?.[id]) ? row.p[id] : 0; rowIndex ? context.lineTo(x(rowIndex), y(value)) : context.moveTo(x(rowIndex), y(value)); });
    context.stroke();
  });
}

export function previewSvg(experiment) {
  const preview = experiment?.preview;
  if (!preview) return '<div class="chart-empty">The engine has not provided a prediction preview.</div>';
  const rowsA = preview.withoutChange || [];
  const rowsB = preview.withChange || [];
  const rows = [...rowsA, ...rowsB];
  const values = rows.flatMap(row => [row.a, row.b, row.expected]).filter(Number.isFinite);
  if (!values.length) return '<div class="chart-empty">No preview readings are available.</div>';
  const minT = rows[0]?.t || 0;
  const maxT = rows.at(-1)?.t || minT + 1;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const x = time => 18 + (time - minT) / Math.max(1, maxT - minT) * 484;
  const y = value => 134 - (value - low) / Math.max(0.1, high - low) * 106;
  const line = (items, key) => items.map((row, index) => `${index ? 'L' : 'M'}${x(row.t).toFixed(1)},${y(row[key]).toFixed(1)}`).join(' ');
  return `<svg class="preview-svg" viewBox="0 0 520 162" role="img" aria-label="The engine's predicted meter readings before and after the proposed schedule change"><path d="M18 135H502" class="preview-axis"/><path d="${line(rowsA, 'a')}" class="preview-before preview-line"/><path d="${line(rowsA, 'b')}" class="preview-before preview-line"/><path d="${line(rowsB, 'a')}" class="preview-a preview-line"/><path d="${line(rowsB, 'b')}" class="preview-b preview-line"/><text x="18" y="16" class="preview-label">without change · predictions overlap</text><text x="18" y="153" class="preview-label">with change · predictions separate</text></svg>`;
}

