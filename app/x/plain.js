// Plain-language vocabulary for Experience Mode. Pure presentation: every value
// still comes from the engine snapshot; this file only renames identifiers.

const TOOL_NAMES = { T1: 'Rinse station 1', T2: 'Rinse station 2', T3: 'Rinse station 3', T4: 'Rinse station 4', T5: 'Rinse station 5', T6: 'Rinse station 6' };
const ZONE_NAMES = { Z1: 'Bay A', Z2: 'Bay B', Z3: 'Bay C' };

export const finite = value => Number.isFinite(value);
export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
export const num = (value, digits = 1) => finite(value) ? value.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '—';
export const whole = value => finite(value) ? Math.round(value).toLocaleString() : '—';

export function toolName(id) { return TOOL_NAMES[id] || id; }
export function zoneName(id) { return ZONE_NAMES[id] || id; }
export function shortTool(id) { return TOOL_NAMES[id] ? `Station ${id.slice(1)}` : id; }

/** Plain description of an engine hypothesis. Identifier kept as a quiet suffix. */
export function causeName(hypothesis) {
  if (!hypothesis) return 'Unknown';
  const id = hypothesis.id ?? hypothesis;
  if (/^T\d$/.test(id)) return `${toolName(id)} is drawing too much`;
  if (/^Z\d$/.test(id)) return `A leak in the ${zoneName(id)} pipework`;
  if (id === 'MB') return 'The shared meter itself is misreading';
  if (id === 'H0') return 'Nothing is wrong';
  return hypothesis.label || String(id);
}

export function causeShort(id) {
  if (/^T\d$/.test(id)) return shortTool(id);
  if (/^Z\d$/.test(id)) return `${zoneName(id)} leak`;
  if (id === 'MB') return 'Meter error';
  if (id === 'H0') return 'Normal';
  return id;
}

/** Replace engine identifiers inside engine-authored sentences with plain names, keeping the ID in brackets once. */
export function plainText(text) {
  return String(text || '')
    .replace(/“?\b(T[1-6]) over-consuming”?/g, (_, id) => `${toolName(id)} over-drawing`)
    .replace(/\blot (L\d{3}) on (T[1-6])\b/g, (_, lot, id) => `batch ${lot} on ${toolName(id)}`)
    .replace(/\bMaintain (T[1-6])\b/g, (_, id) => `Service ${toolName(id)}`)
    .replace(/Inventory now covers (L\d{3}); it may start\.?/g, (_, lot) => `Tank water is back up — batch ${lot} can start.`)
    .replace(/Holding (L\d{3})[^.]*\.?/g, (_, lot) => `Paused batch ${lot} to save tank water.`)
    .replace(/Held (L\d{3})[^.]*\.?/g, (_, lot) => `Paused batch ${lot} to save tank water.`);
}

export function minutes(t) { return finite(t) ? `minute ${Math.round(t)}` : '—'; }

/** Clock as shift time: the engine counts minutes from shift start. */
export function shiftClock(t) {
  if (!finite(t)) return '—';
  const h = Math.floor(t / 60); const m = Math.round(t % 60);
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function equipmentName(id) {
  if (/^T\d$/.test(id || '')) return toolName(id);
  if (/^Z\d$/.test(id || '')) return `the ${zoneName(id)} pipework`;
  if (id === 'M1' || id === 'MB') return 'the shared meter';
  return 'the equipment';
}
