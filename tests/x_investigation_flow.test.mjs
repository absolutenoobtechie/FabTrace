// Regression tests for the guided Experience investigation and the reveal (fix/investigation-experience).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSession, listScenarios } from '../engine/api.js';
import { experienceStage, railStates, TERMINAL_PHASES } from '../app/x/stages.js';
import { revealComparison } from '../app/x/reveal.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const code = file => read(file).split('\n').filter(line => !/^\s*\/\//.test(line)).join('\n');

// Drive a session the way the guided Experience run does: no stop on internal decisions,
// stop for approvals (approved here), stop at the first terminal verdict or end of shift.
function guidedRun(id) {
  const s = createSession({ scenario: { preset: id }, policy: 'active', approval: 'interactive' });
  let snap = s.snapshot({ eventsSince: 0 }); let stops = 0; let prev = snap.status.phase;
  for (let guard = 0; guard < 800 && !snap.clock.done; guard++) {
    const r = s.step(1, { stopOnDecision: false });
    snap = s.snapshot({ eventsSince: 1e9 });
    if (r.stoppedBy === 'approval') { stops++; s.approve(snap.pendingApproval.id, { operator: 'test' }); snap = s.snapshot({ eventsSince: 1e9 }); continue; }
    if (TERMINAL_PHASES.has(snap.status.phase) && !TERMINAL_PHASES.has(prev)) break;
    prev = snap.status.phase;
  }
  return { s, snap, stops };
}

test('Guided run reaches a verdict or the end of shift in every scenario, stopping only for approvals', () => {
  for (const { id } of listScenarios()) {
    const { snap, stops } = guidedRun(id);
    assert.ok(snap.clock.done || TERMINAL_PHASES.has(snap.status.phase), `${id} ended at ${snap.status.phase}`);
    assert.ok(stops <= 4, `${id}: at most a handful of genuine approvals (${stops})`);
  }
});

test('Frozen schedule: guided run abstains (no guess), rail never marks a test or recovery as done', () => {
  const { snap } = guidedRun('frozen');
  assert.equal(snap.status.phase, 'insufficient-evidence');
  assert.equal(snap.investigation.diagnosis, null);
  const stage = experienceStage(snap, { autoExploreAfter: 3 });
  assert.equal(stage.outcome, 'abstained');
  const rail = railStates(snap, stage);
  assert.equal(rail[3], 'skipped', 'no test ran');
  assert.equal(rail[4], 'warn', 'identify ended without a confirmed cause');
  assert.equal(rail[5], 'skipped', 'recovery did not happen');
});

test('Twin tools: rail marks recovery done only after a verified recovery', () => {
  const { snap } = guidedRun('twins');
  const stage = experienceStage(snap);
  assert.equal(stage.n, 6); assert.equal(stage.outcome, 'resolved');
  assert.equal(snap.corrections.at(-1).status, 'verified');
  assert.deepEqual(railStates(snap, stage), ['done', 'done', 'done', 'done', 'done', 'done']);
  const failed = { ...snap, corrections: [{ ...snap.corrections.at(-1), status: 'partial' }] };
  assert.equal(railStates(failed, stage)[5], 'warn');
});

test('Alarm stage advances to causes by itself after a few minutes (no "Which machine" click)', () => {
  const snap = { status: { phase: 'investigating', incident: 1 }, clock: { t: 60 }, investigation: { alarm: { raisedAt: 58 } }, experiments: [] };
  assert.equal(experienceStage(snap, { autoExploreAfter: 3 }).n, 2);
  assert.equal(experienceStage({ ...snap, clock: { t: 61 } }, { autoExploreAfter: 3 }).n, 3);
  assert.equal(experienceStage({ ...snap, clock: { t: 99 } }).n, 2, 'manual mode unchanged without the option');
});

test('Reveal comparison is scenario-specific and comes from the current session truth', () => {
  const seen = new Map();
  for (const id of ['twins', 'frozen', 'normal', 'faint', 'bias']) {
    const s = createSession({ scenario: { preset: id }, policy: 'active', approval: 'auto' });
    s.runToEnd();
    const snap = s.snapshot({ eventsSince: 0 });
    const html = revealComparison(s.revealTruth(), s.results(), snap);
    assert.match(html, new RegExp(snap.session.scenario.name));
    seen.set(id, html);
  }
  assert.match(seen.get('twins'), /Rinse station 2 is drawing too much/);
  assert.match(seen.get('twins'), /got it right/);
  assert.match(seen.get('frozen'), /Rinse station 1 is drawing too much/);
  assert.match(seen.get('frozen'), /did not guess/);
  assert.match(seen.get('normal'), /Nothing was broken/);
  assert.match(seen.get('faint'), /Too small for FABTRACE to see/);
  assert.match(seen.get('bias'), /read about 6% high/);
  assert.equal(new Set(seen.values()).size, seen.size, 'no two scenarios render the same reveal');
});

test('Controller: Judge view does not rebuild on every simulated minute and pauses the case', () => {
  const main = read('app/v3-main.js');
  assert.match(main, /if \(key === state\.judgeKey && root\.childElementCount\) return;/);
  assert.match(main, /VALIDATE_VIEWS\.has\(view\) && state\.playing\) \{ clearPlayback\(\)/);
  // Revealed truth/results are re-read whenever the clock moved, never served from an older minute or case.
  assert.match(main, /if \(state\.truth && state\.truthAt !== snapshot\.clock\.t\) await loadTruth\(token\)/);
  assert.match(main, /if \(token !== state\.epoch \|\| session !== state\.session\) return;/);
});

test('Controller: restart opens a fresh session and per-session operator state is cleared', () => {
  const main = read('app/v3-main.js');
  assert.match(main, /async function resetSession\(\) \{\n  const id = [^\n]+\n  await startSession\(id\);/);
  assert.match(main, /state\.standingApproval = false; state\.truthAt = null; state\.judgeKey = '';/);
  const xp = read('app/x/experience.js');
  assert.match(xp, /if \(ui\.epoch !== s\.epoch\) \{/, 'Experience UI state is keyed to the session epoch');
});

test('Guided mode never auto-pauses on internal decisions and only auto-approves after an explicit standing approval', () => {
  const main = read('app/v3-main.js');
  assert.match(main, /stopOnDecision: guided \? false : state\.pauseOnDecision/);
  assert.match(main, /if \(guided && state\.standingApproval && state\.snap\?\.pendingApproval\)/);
  assert.match(main, /if \(decision === 'approve' && standing\) state\.standingApproval = true;/);
  const xp = code('app/x/experience.js');
  assert.doesNotMatch(xp, /Keep watching|Look for a safe test|Which machine could it be\?/);
  assert.match(xp, /api\.decide\(p\.id, 'approve', \{ standing: true \}\)/);
  assert.doesNotMatch(xp, /revealTruth|trueLossSeries|\.ledger\b|hiddenPlant/, 'Experience still never reads truth itself');
});

test('Mid-shift reveal is labelled a snapshot, never scored right or wrong before the verdict', () => {
  const s = createSession({ scenario: { preset: 'twins' }, policy: 'active', approval: 'interactive' });
  s.step(8);
  const html = revealComparison(s.revealTruth(), s.results(), s.snapshot({ eventsSince: 0 }));
  assert.match(html, /Too early to score/);
  assert.match(html, /not started yet/);
  assert.doesNotMatch(html, /got it right|got this one wrong|Too small for FABTRACE/);
});

test('With vs Without: one playback control, one serialized loop, captions never freeze the simulation', () => {
  const split = code('app/x/split.js');
  assert.doesNotMatch(split, /data-sp="play"/, 'no second, conflicting Play button');
  assert.doesNotMatch(split, /beat\.hold|st\.holding/, 'story captions do not pause playback');
  assert.match(split, /const enqueue = job => \(st\.chain = st\.chain\.then\(job, job\)/, 'all engine calls serialized');
  assert.match(split, /if \(!st\.playing \|\| loop !== st\.loop \|\| token !== st\.epoch \|\| !st\.ready\) return;/, 'stale ticks stop');
  assert.match(split, /if \(st\.playing\) schedule\(0\)/, 'speed change applies immediately');
  assert.match(split, /leave\(\) \{ if \(st\.playing\) pause\(\); \}/);
});

test('Reloading on a secondary page stays there instead of jumping to Operate', () => {
  const main = read('app/v3-main.js');
  assert.match(main, /if \(state\.view === 'investigate'\) setView\('investigate', \{ updateHash: false \}\);/);
  assert.doesNotMatch(main, /if \(!\['entrance', 'discover', 'challenge', 'validate'\]\.includes\(state\.view\)\) setView\('investigate'\)/);
});
