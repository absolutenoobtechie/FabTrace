// Benchmark view: a simple, current-engine comparison table read only from stored evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { benchmarkTable, simpleEvidence } from '../app/x/validate-simple.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const steptest = JSON.parse(read('evidence/evidence-v4-steptest.json'));
const shortage = JSON.parse(read('evidence/evidence-v4-shortage.json'));
const v4 = { steptest, shortage };
const per = steptest.sets['steptest-stress'].summary.per;
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('benchmark table shows all three approaches with values from the stored stress set', () => {
  const html = benchmarkTable(v4);
  assert.match(html, /data-benchmark-table/);
  const t = text(html);
  for (const label of ['Just watching the meter', 'Conventional step test', 'FABTRACE']) assert.ok(t.includes(label), label);
  for (const key of ['passive', 'stepTest', 'active']) {
    const c = per[key];
    for (const v of [c.correct, c.unresolved, c.wrongFirst, c.falseIdentification]) assert.ok(t.includes(` ${v} `), `${key} ${v}`);
    assert.ok(t.includes(`${Math.round(c.meanDiagnosticWater)} L`), `${key} water`);
  }
  assert.ok(t.includes(`${per.active.faulty} hard`));
});

test('benchmark table is labelled as simulated and has no engine-version talk', () => {
  const t = text(benchmarkTable(v4));
  assert.match(t, /SIMULATED BENCHMARK/);
  assert.match(t, /Not real-factory data/);
  assert.doesNotMatch(t, /\bV[1-4]\b/);
});

test('benchmark table renders nothing until evidence is loaded', () => {
  assert.equal(benchmarkTable(null), '');
  assert.equal(benchmarkTable({}), '');
});

test('benchmark is visible: on the Results page and as a Benchmark tab', () => {
  assert.match(read('app/x/routes.js'), /\$\{benchmarkTable\(s\.evidenceV4\)\}/);
  assert.match(simpleEvidence(v4), /data-benchmark-table/);
  const html = read('index.html');
  assert.match(html, /<button class="nav-button sub" type="button" data-view="evidence">Benchmark<\/button>/);
});
