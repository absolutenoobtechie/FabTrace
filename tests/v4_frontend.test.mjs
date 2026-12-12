import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSession, listScenarios } from '../engine/api.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('V4 entrance exposes four intent routes without replacing the live shell', () => {
  const html = read('index.html');
  const main = read('app/v3-main.js');
  assert.match(html, /id="entranceView"/);
  for (const intent of ['discover', 'operate', 'challenge', 'validate']) assert.match(html, new RegExp(`data-intent="${intent}"`));
  for (const view of ['view-discover', 'view-challenge', 'view-validate', 'view-investigate', 'view-evidence', 'view-judge']) assert.match(html, new RegExp(`id="${view}"`));
  assert.match(main, /const routeNames = new Set/);
  assert.match(main, /state\.engine\.createSession/);
  assert.match(main, /state\.scenarios/);
  assert.match(main, /The schedule becomes a sensor|schedule as a sensor/i);
});

test('challenge intent is backed by the complete engine catalogue and real snapshots', () => {
  const ids = new Set(listScenarios().map(item => item.id));
  assert.ok(ids.has('twins') && ids.has('shortage') && ids.has('frozen'));
  for (const id of ['twins', 'shortage', 'frozen', 'faint']) {
    const session = createSession({ scenario: { preset: id }, policy: 'active', approval: 'interactive' });
    const snapshot = session.snapshot();
    assert.equal(snapshot.session.scenario.id, id);
    assert.equal(snapshot.session.truthRevealed, false);
    assert.ok(snapshot.plant?.tools?.length, `${id} exposes plant tools`);
    session.step(1, { stopOnDecision: false });
    const live = session.snapshot();
    assert.ok(live.plant?.allocation, `${id} exposes live allocation after observation`);
    assert.ok(live.plant?.supply, `${id} exposes live supply after observation`);
  }
});

test('frontend copy keeps the evidence boundary and additive contract promise visible', () => {
  const html = read('index.html');
  const main = read('app/v3-main.js');
  const docs = read('docs/v4/INTEGRATION_2_2.md');
  assert.match(html, /SCIENTIFIC PROTOTYPE · NO REAL-FACTORY CLAIM/);
  assert.match(main, /All benchmark values are simulations|stored simulations/);
  assert.match(main, /if \(!state\.truth\)/);
  assert.match(docs, /contract 2\.2\.0/);
  assert.match(docs, /Do not substitute hardcoded examples/);
});
