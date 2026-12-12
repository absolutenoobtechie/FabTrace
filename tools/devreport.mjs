// Summary table for development runs (shared by devbench and the V3 bench).
const mean = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
export function report(rows, arms, { suite, verbose } = {}) {
  rows.sort((a, b) => a.seed - b.seed);
  console.log(`\n${suite} n=${new Set(rows.map(r => r.seed)).size}`);
  for (const a of arms) {
    const R = rows.filter(r => r.policy === a), F = R.filter(r => r.faultType !== 'none'), N = R.filter(r => r.faultType === 'none');
    const c = o => F.filter(r => r.outcome === o).length;
    const wrongAll = R.reduce((s, r) => s + (r.wrongIdentifications || 0), 0);
    const inter = F.filter(r => r.profile && r.profile.includes('intermittent'));
    const multi = F.filter(r => r.components > 1);
    console.log(`${a.padEnd(26)} correct ${c('correct')}/${F.length} (${(100 * c('correct') / F.length).toFixed(1)}%) wrong1st ${c('incorrect')} wrongAll ${wrongAll} unres ${c('uncertain') + c('missed')} det ${F.filter(r => r.detected).length} | normal FI ${N.filter(r => r.outcome === 'false-identification').length}/${N.length} normInterv ${N.reduce((s, r) => s + (r.normalInterventions || 0), 0)} openEnd ${N.filter(r => r.outcome === 'false-alarm').length} | loss ${mean(R.map(r => r.avoidableLoss)).toFixed(1)} diagW ${mean(R.map(r => r.diagnosticWater)).toFixed(1)} maintW ${mean(R.map(r => r.maintenanceWater)).toFixed(1)} delay ${mean(R.map(r => r.delayMinutes)).toFixed(1)} | inter ${inter.filter(r => r.outcome === 'correct').length}/${inter.length} multi ${multi.reduce((s, r) => s + r.componentsFound, 0)}/${multi.reduce((s, r) => s + r.components, 0)} | viol ${R.reduce((s, r) => s + r.violations + r.rejectedActions + r.balanceErrors, 0)} ms ${mean(R.map(r => r.runtimeMs)).toFixed(0)}`);
    const V = R.flatMap(r => r.verify || []); const vc = (st, e) => V.filter(v => (Array.isArray(st) ? st.includes(v.status) : v.status === st) && v.effective === e).length;
    if (V.length) console.log(`${''.padEnd(26)} verification: fixes ${V.length} | verified ok ${vc('verified', true)} verified-but-ineffective ${vc('verified', false)} | failed/partial on effective fix ${vc(['failed','partial'], true)} on ineffective ${vc(['failed','partial'], false)} (of which other faults still active ${V.filter(v => ['failed','partial'].includes(v.status) && v.effective && v.others).length}) | unverified ${V.filter(v => v.status === 'unverified').length} | other ${V.filter(v => !['verified','failed','partial','unverified'].includes(v.status)).length}`);
  }
  if (verbose) for (const a of arms) for (const r of rows.filter(r => r.policy === a)) for (const v of r.verify || []) if (['failed','partial'].includes(v.status) && v.effective && !v.others) console.log('  falsefail', a, v.seed, v.status, v.profile);
  if (verbose && arms.length >= 2) {
    const [x, y] = arms;
    for (const r of rows.filter(r => r.policy === x)) {
      const o = rows.find(q => q.policy === y && q.seed === r.seed);
      if (o && (o.outcome !== r.outcome || o.identifiedAll.join() !== r.identifiedAll.join())) console.log(`  ${r.seed} ${r.faultType}/${r.profile} truth ${r.truthIds.join('+') || '-'}: ${x} ${r.outcome} [${r.identifiedAll}] ${r.avoidableLoss.toFixed(0)}L | ${y} ${o.outcome} [${o.identifiedAll}] ${o.avoidableLoss.toFixed(0)}L`);
    }
  }
}
