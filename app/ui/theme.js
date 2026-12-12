// Colour and line semantics shared by every canvas. Each hypothesis slot has a
// colour AND a dash pattern so meaning never depends on colour alone.
export const C = {
  paper: '#f1ede2', paper2: '#e9e4d6', ink: '#17150f', graphite: '#5b574d', faint: '#9a9483', rule: '#d2c9b4',
  loss: '#d4461a', sodium: '#f2b600', sodiumWash: 'rgba(242,182,0,0.26)', ok: '#2e6a4d', hypA: '#27378c', hypB: '#9c2a69', hypC: '#6d6324',
  band: 'rgba(23,21,15,0.06)', done: '#8d877a', upwFill: 'rgba(23,21,15,0.08)',
  text: "'Source Sans 3', system-ui, sans-serif", hand: "'Crimson Text', Georgia, serif", display: "'Archivo Black', sans-serif",
};
export const HYP_STYLE = {
  0: { color: C.hypA, dash: [], width: 2 },
  1: { color: C.hypB, dash: [7, 4], width: 2 },
  2: { color: C.hypC, dash: [2, 3], width: 2 },
  forkA: { color: C.hypA, dash: [], width: 2.4 },
  forkB: { color: C.hypB, dash: [7, 4], width: 2.4 },
};
export const hypColor = k => (HYP_STYLE[k] || HYP_STYLE[2]).color;
