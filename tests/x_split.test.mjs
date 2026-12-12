// With vs Without FABTRACE split view and "Play the story". Drives the real engine
// exactly as app/x/split.js does (two sessions, same preset, lockstep) and checks that
// the presentation model follows real engine output and never reads hidden truth.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSession, listPolicies } from '../engine/api.js';
import { BEATS, SIDES, SPLIT_CASES, litresLost, nextBeat, recentRate, sideMarks, sideStatus } from '../app/x/split-model.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** Lockstep run like the UI's story mode: one minute at a time, approve on the right. */
function runStory(preset) {
  const sides = Object.fromEntries(Object.entries(SIDES).map(([key, side]) => [key, createSession({ scenario: { preset }, policy: side.policy, approval: side.approval })]));
  const events = { with: [], without: [] }, seq = { with: 0, without: 0 }, series = { with: [], without: [] };
  const snaps = {};
  const shown = new Set(), beats = [];
  const refresh = () => {
    for (const key of ['with', 'without']) {
      const snap = sides[key].snapshot({ include: ['events'], eventsSince: seq[key] });
      snaps[key] = snap; events[key].push(...snap.events); seq[key] = snap.lastEventSeq;
      series[key].push({ t: snap.clock.t, litres: litresLost(snap) });
    }
  };
  const ctx = () => ({ caseName: preset, withSnap: snaps.with, withoutSnap: snaps.without, withEvents: events.with, withoutEvents: events.without });
  const leftStates = [], leftMarks = [];
  refresh();
  for (let guard = 0; guard < 2000; guard += 1) {
    let beat;
    while ((beat = nextBeat(shown, ctx()))) { shown.add(beat.id); beats.push({ id: beat.id, t: snaps.with.clock.t, caption: beat.caption(ctx()) }); }
    if (shown.has('end')) break;
    const p = snaps.with.pendingApproval;
    if (p) { assert.ok(sides.with.approve(p.id, { operator: 'test' }).ok); refresh(); continue; }
    if (!sides.with.done) sides.with.step(1, { stopOnDecision: false });
    const lag = sides.with.t - sides.without.t;
    if (lag > 0) sides.without.step(lag, { stopOnDecision: false, stopOnApproval: false });
    else if (sides.with.done && !sides.without.done) sides.without.step(1, { stopOnApproval: false });
    refresh();
    assert.equal(snaps.with.clock.t, snaps.without.clock.t, 'both sides stay on the same minute');
    leftStates.push(sideStatus(snaps.without).key); leftMarks.push(sideMarks(snaps.without));
  }
  return { sides, snaps, beats, series, leftStates, leftMarks, events };
}

test('split view uses real engine policies: passive (no tests) versus active FABTRACE', () => {
  const ids = listPolicies().map(policy => policy.id);
  assert.ok(ids.includes(SIDES.without.policy) && ids.includes(SIDES.with.policy));
  assert.equal(SIDES.without.policy, 'passive');
  assert.equal(SIDES.with.policy, 'active');
  const passive = listPolicies().find(policy => policy.id === 'passive');
  assert.equal(passive.experiments, false, 'the Without side never runs experiments');
  assert.deepEqual(SPLIT_CASES, ['twins', 'leak', 'leakZ3']);
});

test('Play the story on Twin tools: every beat fires in order, from real events', () => {
  const { beats, snaps, series, leftStates, leftMarks, events } = runStory('twins');
  assert.deepEqual(beats.map(beat => beat.id), ['intro', 'alarm', 'test', 'fix', 'verified', 'stuck', 'end']);
  // Same detection on both sides at the same minute.
  const alarmAt = side => events[side].find(e => e.type === 'anomaly.detected').t;
  assert.equal(alarmAt('with'), alarmAt('without'));
  // Right side: names T2, repairs and verifies. Left side: never names a station.
  assert.equal(snaps.with.investigation.diagnosis.hypothesis, 'T2');
  assert.equal(snaps.with.corrections.at(-1).status, 'verified');
  assert.equal(snaps.without.investigation.diagnosis, null);
  assert.ok(!leftStates.includes('identified') && !leftStates.includes('verified'));
  assert.ok(leftMarks.every(marks => !Object.values(marks).some(mark => mark === 'identified' || mark === 'fixed')));
  assert.deepEqual([...snaps.without.investigation.credibleSet].sort(), ['T1', 'T2']);
  assert.equal(sideStatus(snaps.without).key, 'stuck');
  assert.equal(sideMarks(snaps.with).T2, 'fixed');
  // Counters: equal before the alarm, left far higher at the end, right flat after verification.
  const L = litresLost(snaps.without), R = litresLost(snaps.with);
  assert.ok(L > 2 * R, `without ${L} vs with ${R}`);
  const verifiedAt = beats.find(beat => beat.id === 'verified').t;
  const after = series.with.filter(point => point.t >= verifiedAt).map(point => point.litres);
  assert.ok(Math.max(...after) - Math.min(...after) < 15, 'FABTRACE counter stops after verification');
  assert.ok(recentRate(series.without) > 1, 'left counter still rising at end of shift');
  assert.ok(recentRate(series.with) < 0.4, 'right counter flat at end of shift');
  // Captions quote the engine's own numbers.
  const end = beats.find(beat => beat.id === 'end').caption;
  assert.match(end, new RegExp(`${Math.round(L).toLocaleString()} L lost without FABTRACE`));
  assert.match(end, /Simulated/);
});

test('Play the story on Hidden leak: FABTRACE isolates idle bays; the monitor cannot pick a bay', () => {
  const { beats, snaps } = runStory('leak');
  const ids = beats.map(beat => beat.id);
  for (const id of ['intro', 'alarm', 'test', 'fix', 'verified', 'stuck', 'end']) assert.ok(ids.includes(id), id);
  assert.equal(ids.at(-1), 'end');
  assert.match(snaps.with.investigation.diagnosis.hypothesis, /^Z\d$/);
  assert.equal(snaps.without.investigation.diagnosis, null);
  assert.ok(snaps.without.investigation.credibleSet.length > 1);
  assert.ok(litresLost(snaps.without) > litresLost(snaps.with));
});

test('counters are the sessions’ own meter accounting, never hidden truth', () => {
  const s = createSession({ scenario: { preset: 'twins' }, policy: 'passive', approval: 'auto' });
  s.step(120);
  const snap = s.snapshot({ include: [] });
  assert.equal(litresLost(snap), Math.max(0, snap.water.unexplainedVolumeL));
  assert.equal(snap.session.truthRevealed, false);
  assert.equal(litresLost({ water: { unexplainedVolumeL: -3 } }), 0);
  assert.equal(litresLost(null), 0);
  assert.equal(recentRate([{ t: 0, litres: 0 }, { t: 5, litres: 10 }]), null, 'needs at least 10 minutes');
  assert.equal(recentRate([{ t: 0, litres: 0 }, { t: 30, litres: 60 }]), 2);
  for (const file of ['app/x/split.js', 'app/x/split-model.js']) {
    const code = read(file);
    assert.doesNotMatch(code, /revealTruth|trueLossSeries|\.ledger\b|hiddenPlant|judgeNote/, `${file} never reads truth`);
  }
});

test('entry points: route, nav, entrance and Experience buttons, styles', () => {
  const html = read('index.html');
  const main = read('app/v3-main.js');
  const xp = read('app/x/experience.js');
  assert.match(html, /id="view-compare"/);
  assert.match(html, /data-view="compare">With vs Without</);
  assert.match(html, /data-intent="story"/);
  assert.match(html, /app\/x\/split\.css/);
  assert.match(main, /'validate', 'compare'\]\)/);
  assert.match(main, /createSplit\(\$\('compareContent'\)/);
  assert.match(main, /split\?\.leave\(\)/);
  assert.match(xp, /data-xp="story"/);
  assert.match(xp, /api\.playStory/);
  assert.ok(BEATS.every(beat => typeof beat.caption === 'function'));
});
