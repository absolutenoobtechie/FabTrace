// Targeted regression test for the final integrated release:
// verifies that 3D Twin (shreetam/main), V4 allocation engine (contract 2.2.0),
// and With vs Without split-view coexist cleanly with sealed truth and 2D fallback.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTRACT_VERSION, listAllocationModes, listScenarios } from '../engine/api.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('Final integration preserves 3D Twin, V4 contract 2.2.0, and Split-View together', () => {
  assert.equal(CONTRACT_VERSION, '2.2.0');
  const modes = listAllocationModes().map(m => m.id);
  assert.ok(modes.includes('v3-rule') && modes.includes('optimized'), 'V4 allocation modes exposed');
  const presets = listScenarios().map(s => s.id);
  assert.ok(presets.includes('twins') && presets.includes('shortage') && presets.includes('severeDrySpell') && presets.includes('scrubberSqueeze'), 'core + V4 shortage presets present');

  const html = read('index.html');
  assert.match(html, /type="importmap"/, 'Three.js importmap preserved');
  assert.match(html, /id="entrance3dHost"/, '3D entrance host preserved');
  assert.match(html, /id="factory3dHost"/, '3D factory host preserved');
  assert.match(html, /id="factorySvg"/, '2D SVG fallback preserved');
  assert.match(html, /app\/x\/split\.css/, 'Split-view stylesheet included');
  assert.match(html, /id="view-compare"/, 'Split-view route container included');

  const main = read('app/v3-main.js');
  assert.match(main, /createEntrance3D/, '3D entrance integrated');
  assert.match(main, /createFactory3D/, '3D factory integrated');
  assert.match(main, /handle3dFallback/, '2D fallback handler preserved');
  assert.match(main, /createSplit/, 'Split-view integrated');
  assert.match(main, /compareAllocation/, 'V4 allocation comparison integrated');
  assert.match(main, /listAllocationModes/, 'V4 allocation mode discovery integrated');
});

test('Final static build ships 3D, V4, and Split-View runtime files without tests or archive docs', () => {
  const out = path.join(ROOT, 'deploy', 'static');
  if (!fs.existsSync(out)) return;
  for (const rel of [
    'index.html',
    'app/v3-3d.js',
    'app/v3-main.js',
    'app/x/v4.js',
    'app/x/split.js',
    'app/x/split-model.js',
    'app/x/split.css',
    'engine/scheduler.js',
    'engine/worker.js',
    'evidence/evidence-v3.json',
    'evidence/evidence-v4-shortage.json',
    'evidence/evidence-v4-steptest.json',
  ]) {
    assert.ok(fs.existsSync(path.join(out, rel)), `static build includes ${rel}`);
  }
  assert.ok(!fs.existsSync(path.join(out, 'docs')), 'docs excluded from static build');
  assert.ok(!fs.existsSync(path.join(out, 'tests')), 'tests excluded from static build');
});
