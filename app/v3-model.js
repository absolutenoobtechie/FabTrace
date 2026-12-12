const PHASE_LABELS = {
  monitoring: 'Monitoring',
  investigating: 'Finding the cause',
  experimenting: 'Running a test',
  'awaiting-approval': 'Your decision',
  correcting: 'Fix in progress',
  mitigating: 'Reducing the impact',
  verifying: 'Checking the fix',
  resolved: 'Measured result',
  'correction-deferred': 'Fix deferred',
  'insufficient-evidence': 'Not enough evidence',
  'no-model-fits': 'No explanation fits',
  'correction-declined': 'Fix declined',
  'alarm-only': 'Alarm only',
};

const EVENT_STAGES = [
  ['observe', ['anomaly.detected', 'anomaly.dismissed', 'supply.restricted', 'supply.restored']],
  ['investigate', ['anomaly.detected', 'experiment.none', 'diagnosis.held']],
  ['experiment', ['approval.requested', 'experiment.approved', 'experiment.started', 'experiment.observed', 'experiment.rejected', 'approval.expired', 'approval.invalidated']],
  ['diagnose', ['diagnosis.identified', 'diagnosis.abstained', 'correction.approved', 'correction.none', 'correction.rejected']],
  ['recover', ['correction.started', 'correction.executing', 'recovery.verifying', 'recovery.verified', 'recovery.partial', 'recovery.failed', 'recovery.unverified']],
];

export function phaseLabel(phase) {
  return PHASE_LABELS[phase] || String(phase || 'Monitoring');
}

export function phaseTone(phase) {
  if (phase === 'resolved') return 'safe';
  if (['insufficient-evidence', 'no-model-fits', 'correction-declined', 'correction-deferred'].includes(phase)) return 'warn';
  if (['awaiting-approval', 'investigating', 'experimenting', 'correcting', 'mitigating', 'verifying'].includes(phase)) return 'accent';
  return 'quiet';
}

export function storyProgress(snapshot, events = []) {
  const phase = snapshot?.status?.phase || 'monitoring';
  const pending = snapshot?.pendingApproval;
  const types = new Set(events.map(event => event.type));
  const hasAnomaly = types.has('anomaly.detected') || types.has('anomaly.dismissed');
  const hasExperiment = ['approval.requested', 'experiment.approved', 'experiment.started', 'experiment.observed', 'experiment.rejected'].some(type => types.has(type));
  const hasDiagnosis = ['diagnosis.identified', 'diagnosis.held', 'diagnosis.abstained'].some(type => types.has(type));
  const hasRecovery = ['correction.started', 'correction.executing', 'recovery.verifying', 'recovery.verified', 'recovery.partial', 'recovery.failed', 'recovery.unverified'].some(type => types.has(type));
  const activeIndex = pending?.category === 'experiment' || phase === 'experimenting'
    ? 2
    : pending?.category === 'correction' || ['correcting', 'mitigating'].includes(phase)
      ? 3
      : ['verifying', 'resolved', 'insufficient-evidence', 'no-model-fits', 'correction-declined', 'correction-deferred'].includes(phase) || hasRecovery
        ? 4
        : hasDiagnosis
          ? 3
          : hasExperiment
            ? 2
            : ['investigating', 'alarm-only'].includes(phase) || hasAnomaly
              ? 1
              : 0;
  const stageLabels = ['Observe', 'Investigate', 'Experiment', 'Diagnose', 'Recover'];
  return EVENT_STAGES.map(([id, stageEvents], index) => ({
    id,
    label: stageLabels[index],
    complete: stageEvents.some(type => types.has(type)) && index < activeIndex,
    active: index === activeIndex,
    reached: index <= activeIndex || stageEvents.some(type => types.has(type)),
  }));
}

export function storyPrompt(snapshot) {
  const phase = snapshot?.status?.phase || 'monitoring';
  const pending = snapshot?.pendingApproval;
  if (pending) return pending.category === 'experiment'
    ? 'FABTRACE has a safe test ready. Decide whether to run it.'
    : 'FABTRACE has a recommended fix ready. Decide whether to apply it.';
  if (phase === 'monitoring') return snapshot?.clock?.t > 0
    ? 'The meter is being compared with the production schedule.'
    : 'Start with the first real plant observations.';
  if (phase === 'investigating') return 'Something changed. The engine is comparing possible causes.';
  if (phase === 'experimenting') return 'The schedule change is creating a measurement that can separate the causes.';
  if (phase === 'correcting' || phase === 'mitigating') return 'The approved action is running. Approval is not proof yet.';
  if (phase === 'verifying') return 'Fresh readings will show whether the action worked.';
  if (phase === 'resolved') return 'The engine has measured the outcome. Review the result or open Judge view.';
  if (['insufficient-evidence', 'no-model-fits'].includes(phase)) return 'The evidence is not strong enough for a safe equipment action.';
  if (phase === 'correction-deferred') return 'The engine deferred maintenance because the evidence or water balance did not justify acting yet.';
  if (phase === 'correction-declined') return 'The proposed fix was declined; the investigation remains honest.';
  return snapshot?.status?.detail || 'The engine is monitoring the section.';
}

export function displayValue(value, digits = 1, suffix = '') {
  return Number.isFinite(value) ? `${value.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits })}${suffix}` : '—';
}

export function wholeValue(value, suffix = '') {
  return Number.isFinite(value) ? `${Math.round(value).toLocaleString()}${suffix}` : '—';
}

export function percentValue(value) {
  return Number.isFinite(value) ? `${(value * 100).toFixed(value >= 0.995 ? 0 : 1)}%` : '—';
}

export function labelText(value) {
  return String(value || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/-/g, ' ');
}

export function headerPipe(snapshot) {
  return snapshot?.network?.pipes?.find(pipe => pipe.id === 'P_HEADER') || {};
}

export function benchmarkRows(evidence, suite = 'benchmark') {
  const per = evidence?.[suite]?.summary?.per || {};
  return Object.entries(per).map(([id, row]) => ({ id, ...row }));
}

export function v3BenchmarkRows(evidence, setName = 'fresh-stress') {
  const per = evidence?.sets?.[setName]?.summary?.per || {};
  return Object.entries(per).map(([id, row]) => ({ id, ...row }));
}

export function v3PairedLoss(evidence, setName = 'fresh-stress', comparison = 'active − v2') {
  return evidence?.sets?.[setName]?.summary?.pairedLoss?.[comparison] || null;
}

export function frontierMatrix(frontier) {
  const magnitudes = frontier?.magnitudes || [];
  const noises = frontier?.noises || [];
  const cells = frontier?.cells || [];
  return magnitudes.map((magnitude, rowIndex) => noises.map((noise, columnIndex) => {
    const raw = Array.isArray(cells[rowIndex]) ? cells[rowIndex][columnIndex] : cells[rowIndex * noises.length + columnIndex];
    return { magnitude, noise, ...(raw || {}) };
  }));
}

export function comparisonRows(comparison, policy) {
  const reference = comparison?.reference;
  const other = comparison?.others?.find(item => item.policy === policy) || comparison?.others?.[0];
  if (!reference || !other) return [];
  const saved = other.versusReference?.netWaterSavedL;
  const completed = other.versusReference?.lotsCompleted;
  return [
    ['Avoidable water loss', wholeValue(reference.metrics?.avoidableLoss, ' L'), wholeValue(other.metrics?.avoidableLoss, ' L')],
    ['Excess avoidable loss vs active reference', '0 L (reference)', Number.isFinite(saved) ? `+${wholeValue(saved, ' L')} vs active` : '—'],
    ['Identified cause', reference.metrics?.identified || '—', other.metrics?.identified || '—'],
    ['Production delay', wholeValue(reference.metrics?.delayMinutes, ' min'), wholeValue(other.metrics?.delayMinutes, ' min')],
    ['Lots completed', completed ? `${completed.with ?? '—'} completed` : '—', completed ? `${completed.without ?? '—'} completed` : '—'],
    ['Outcome', reference.metrics?.outcome || '—', other.metrics?.outcome || '—'],
  ];
}

export function recoverySummary(snapshot) {
  const corrections = snapshot?.corrections || [];
  return corrections[corrections.length - 1] || null;
}

