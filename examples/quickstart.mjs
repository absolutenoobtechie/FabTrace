// Headless walkthrough of the FABTRACE engine API (contract v2).
//   node examples/quickstart.mjs [presetId]
// Plays a shift in interactive mode, printing each decision and approving every
// proposal, then prints the judge view and a with/without comparison.
import { createSession, getTopology, listScenarios } from '../engine/api.js';

const preset = process.argv[2] || 'twins';
console.log('Scenarios:', listScenarios().map(s => s.id).join(', '));
console.log('Tools:', getTopology().tools.map(t => `${t.id}@${t.zone}`).join(' '));

const s = createSession({ scenario: { preset }, policy: 'active', approval: 'interactive' });
while (!s.done) {
  const r = s.runToNextDecision();
  for (const e of r.events) if (e.type !== 'allocation.hold' && e.type !== 'allocation.release') console.log(`t=${String(e.t).padStart(3)} ${e.type.padEnd(22)} ${e.title}`);
  if (r.pendingApproval) {
    const p = r.pendingApproval;
    console.log(`        ↳ approval needed (${p.category}): ${p.title}; delay ${p.consequences.delayMinutes} min, water ${p.consequences.waterLitres} L`);
    s.approve(p.id, { operator: 'demo', note: 'approved in quickstart' });
  }
}
const snap = s.snapshot({ include: [] });
console.log('\nFinal status:', snap.status.headline);
console.log('FABTRACE water estimate:', snap.water.unexplainedVolumeL, 'L unexplained');
const truth = s.revealTruth();
console.log('Truth:', JSON.stringify(truth.components), 'true avoidable loss', truth.ledger.avoidableLossL, 'L');
const cmp = s.compare(['unmonitored', 'passive']);
for (const o of cmp.others) console.log(`vs ${o.label}: water recovered ${o.versusReference.waterRecoveredL.toFixed(0)} L, extra delay ${o.versusReference.extraDelayMin} min`);
