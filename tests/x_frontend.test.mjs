// Frontend tests for the redesigned Experience Mode (app/x/). They drive the real
// engine through its public API and check that the presentation layer follows real
// engine states, never fabricates data, and keeps the hidden truth sealed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSession, listScenarios } from '../engine/api.js';
import { experienceStage, ambiguousPair, proposalSeparation } from '../app/x/stages.js';
import { instrumentData, renderInstrument } from '../app/x/instrument.js';
import { causeName, plainText } from '../app/x/plain.js';
import { SCENARIO_COPY } from '../app/x/scenarios.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const topology = { zones: [{ id: 'Z1', tools: ['T1', 'T2'] }, { id: 'Z2', tools: ['T3', 'T4'] }, { id: 'Z3', tools: ['T5', 'T6'] }] };

function walk(preset, decide = 'approve') {
  const s = createSession({ scenario: { preset }, policy: 'active', approval: 'interactive' });
  const explored = new Set();
  const stages = [experienceStage(s.snapshot(), { explored }).n];
  for (let i = 0; i < 80 && !s.done; i += 1) {
    s.runToNextDecision();
    const snap = s.snapshot();
    const stage = experienceStage(snap, { explored });
    stages.push(stage.n);
    if (stage.n === 2) { explored.add(snap.status.incident); stages.push(experienceStage(snap, { explored }).n); }
    const p = s.pendingApproval();
    if (p) (decide === 'approve' ? s.approve(p.id, {}) : s.reject(p.id, {}));
  }
  return { s, stages, final: experienceStage(s.snapshot(), { explored }) };
}

test('Experience stages follow the real Twin tools investigation through all six steps', () => {
  const { stages, final } = walk('twins');
  for (const n of [1, 2, 3, 4, 5, 6]) assert.ok(stages.includes(n), `stage ${n} reached`);
  assert.equal(final.n, 6);
  assert.equal(final.outcome, 'resolved');
  // Stage numbers never come from a script: Twin tools never goes backwards from 6.
  assert.equal(stages.at(-1), 6);
});

test('Frozen schedule ends honestly in abstention, not success', () => {
  const { final, s } = walk('frozen');
  assert.equal(final.n, 5);
  assert.equal(final.outcome, 'abstained');
  assert.equal(s.snapshot().corrections.length, 0);
});

test('Quiet shift, Too faint and Dry spell never invent an alarm stage', () => {
  for (const preset of ['normal', 'faint', 'shortage']) {
    const { stages, final } = walk(preset);
    assert.ok(stages.every(n => n === 1), `${preset} stays in stage 1`);
    assert.equal(final.outcome, 'shift-ended');
  }
});

test('Declining every test keeps the investigation open instead of claiming a fix', () => {
  const { stages, final } = walk('twins', 'reject');
  assert.ok(!stages.includes(6));
  assert.equal(final.n, 5);
  assert.equal(final.outcome, 'abstained');
});

test('Schedule-as-a-sensor view only draws engine data for the engine-selected experiment', () => {
  const s = createSession({ scenario: { preset: 'twins' }, policy: 'active', approval: 'interactive' });
  while (!s.pendingApproval()) s.runToNextDecision();
  const pending = s.snapshot();
  const sep = proposalSeparation(pending.pendingApproval);
  assert.ok(sep && sep.with > sep.without, 'engine-reported separation is parsed, not invented');
  const beforeData = instrumentData(pending, topology);
  assert.deepEqual(beforeData.pair, ['T1', 'T2']);
  assert.equal(beforeData.plan.lot, pending.pendingApproval.experiment.lot);
  s.approve(pending.pendingApproval.id, {});
  const running = s.snapshot();
  const data = instrumentData(running, topology);
  const exp = running.experiments.at(-1);
  // Every prediction point is a row from the engine preview.
  const previewByT = new Map(exp.preview.withChange.map(row => [row.t, row]));
  for (const row of data.series) { assert.equal(row.a, previewByT.get(row.t).a); assert.equal(row.b, previewByT.get(row.t).b); }
  // The window contains the minutes where the explanations disagree.
  assert.ok(data.series.some(row => Math.abs(row.a - row.b) > 0.5));
  const svg = renderInstrument(data);
  assert.match(svg, /tell them apart/);
  assert.doesNotMatch(svg, /truth|hidden fault/i);
});

test('Plain-language layer renames identifiers without changing engine numbers', () => {
  assert.equal(causeName({ id: 'T2' }), 'Rinse station 2 is drawing too much');
  assert.equal(causeName({ id: 'MB' }), 'The shared meter itself is misreading');
  assert.equal(plainText('Move lot L112 on T1 from 92 to 90 min'), 'Move batch L112 on Rinse station 1 from 92 to 90 min');
  const s = createSession({ scenario: { preset: 'twins' }, policy: 'active', approval: 'interactive' });
  while (!s.pendingApproval()) s.runToNextDecision();
  assert.ok(ambiguousPair(s.snapshot()).every(id => /^T\d$/.test(id)));
});

test('Challenge copy covers the whole engine catalogue and never names a hidden fault', () => {
  const ids = listScenarios().map(item => item.id);
  for (const id of ids) assert.ok(SCENARIO_COPY[id], `copy for ${id}`);
  const text = JSON.stringify(SCENARIO_COPY);
  assert.doesNotMatch(text, /\b(T[1-6]|Z[1-3]) (is|has) (the )?(fault|leak)/);
});

test('Redesigned shell: four intents, Experience default, sealed truth needs an explicit click', () => {
  const html = read('index.html');
  const main = read('app/v3-main.js');
  const xp = read('app/x/experience.js');
  assert.match(html, /What would you like to explore\?/);
  assert.match(html, /data-mode-set="experience" aria-pressed="true"/);
  assert.match(html, /app\/x\/fabtrace\.css/);
  assert.doesNotMatch(xp, /revealTruth/);
  assert.match(main, /\$\('truthButton'\)\.onclick = \(\) => setView\('judge'\)/);
  assert.doesNotMatch(main, /key\.toLowerCase\(\) === 't'/, 'no single-key truth reveal');
  assert.match(main, /history\.pushState/);
  assert.match(main, /replaySession/);
});

test('Static package contains every runtime asset and no tests or private docs', () => {
  const out = path.join(ROOT, 'deploy', 'static');
  if (!fs.existsSync(out)) return;
  for (const file of ['index.html', 'app/v3-main.js', 'app/x/experience.js', 'app/x/fabtrace.css', 'app/fonts/ArchivoBlack-Regular.ttf', 'app/data/evidence.json', 'evidence/evidence-v3.json', 'engine/worker.js', 'engine/api.js', 'netlify.toml', '_headers']) assert.ok(fs.existsSync(path.join(out, file)), file);
  for (const file of ['tests', 'docs', 'package.json', 'CODEX_HANDOVER.md']) assert.ok(!fs.existsSync(path.join(out, file)), `${file} excluded`);
  // Every relative asset referenced by index.html exists in the package.
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  for (const [, ref] of html.matchAll(/(?:href|src)="((?:app|engine|evidence)\/[^"]+)"/g)) assert.ok(fs.existsSync(path.join(out, ref)), ref);
});
