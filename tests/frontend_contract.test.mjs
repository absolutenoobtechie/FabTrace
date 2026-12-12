import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('V2 implementation remains preserved behind the V3 shell', () => {
  const html = read('index.html');
  const main = read('app/v2-main.js');
  assert.match(html, /app\/v3-main\.js/);
  assert.ok(fs.existsSync(path.join(ROOT, 'app/v2-main.js')));
  assert.ok(fs.existsSync(path.join(ROOT, 'app/v2-style.css')));
  assert.ok(fs.existsSync(path.join(ROOT, 'reference/v1.html')));
  assert.match(main, /from ['"]\.\.\/engine\/client\.js['"]/);
  assert.match(main, /\.\.\/engine\/worker\.js/);
  assert.doesNotMatch(main, /\.\.\/engine\/(?:controller|episode|sim|infer|design)\.js/);
});

test('frontend exposes an interactive, sealed-truth session', () => {
  const main = read('app/v2-main.js');
  for (const token of ['approval: \'interactive\'', 'eventsSince', 'pendingApproval', 'session.approve', 'session.reject', 'runToNextDecision', 'session.compare', 'revealTruth']) {
    assert.match(main, new RegExp(token.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')));
  }
  assert.match(main, /state\.truth = await session\.revealTruth\(\)/);
  assert.match(main, /if \(!state\.truth\)/);
});

test('scenario, evidence and reference surfaces are present', () => {
  const html = read('index.html');
  const main = read('app/v2-main.js');
  assert.match(main, /listScenarios\(\)/);
  assert.match(main, /scenarioSelect/);
  assert.match(main, /fetch\('app\/data\/evidence\.json'/);
  assert.ok(fs.existsSync(path.join(ROOT, 'app/data/evidence.json')));
  assert.ok(fs.existsSync(path.join(ROOT, 'reference/v1.html')));
  assert.match(html, /data-view="judge"/);
  assert.match(html, /data-view="evidence"/);
  assert.match(html, /data-view="method"/);
});

