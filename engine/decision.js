// V3: should FABTRACE intervene now? A correct diagnosis does not by itself justify
// maintenance. This module weighs, for a proposed corrective plan, the water it is
// expected to save against the water it costs, and reports the production impact and
// (placeholder-priced) economics transparently. Controller-side: it uses only the
// diagnosis, the public schedule and the public flush procedure.
//
// Decision rule (water first; PS09 is about vanishing water):
//   saved_low  = P(diagnosis) × max(0, θ − sd) × minutes the source would be active
//                between the end of the fix and the planning horizon
//   cost       = flush water the intervention itself sends to drain
//   intervene now          if saved_low > cost
//   mitigate now           (leak, no repair window) pressure reduction costs no water
//   defer and keep monitoring otherwise; re-assessed every 15 min, and the
//   recommendation names what would change the decision.
// The lower bound (θ − 1 sd) makes the rule cautious: an intervention is proposed
// when it is likely (≈ 84 %) to save more water than it uses.
// Money is NOT part of the rule: the default prices are placeholders, and a rule
// driven by them would encode an invented economy. Economics are reported with a
// break-even water price instead.

import { HYPOTHESES, TOOLS, ZONES } from './plant.js';
import { COST_ASSUMPTIONS, waterLossCost } from './impact.js';

export const DECISION = { reassessEvery: 15 };

/** Minutes in [from, to) during which tool i is scheduled to run (public schedule). */
function toolActiveMinutes(schedule, i, from, to) {
  let m = 0;
  for (const b of schedule) {
    if (b.tool !== i || b.status === 'done' || b.status === 'scrapped') continue;
    const s = b.status === 'running' ? b.actualStart : b.start;
    m += Math.max(0, Math.min(to, s + b.duration) - Math.max(from, s));
  }
  return m;
}

/**
 * @param d     diagnosis { h, theta, sd, p, profile }
 * @param plan  recovery plan from planRecovery
 * @param ctx   { t, horizon, schedule, flush, pressureLeakFactor }
 */
export function assessIntervention(d, plan, ctx) {
  const H = HYPOTHESES[d.h];
  const a = COST_ASSUMPTIONS;
  if (H.kind === 'bias' || plan.kind === 'flag') {
    return { option: 'act-now', reason: 'Flagging the meter costs no water and no production time.', expectedWaterSavedL: 0, expectedWaterSavedLowL: 0, interventionWaterL: 0, netWaterL: 0, activeMinutesAfterFix: null, delayMinutes: 0, downtimeMinutes: 0, economics: null, alternatives: [] };
  }
  const w = plan.window;
  const fixEnd = w ? w.start + w.duration + (w.flushMinutes || 0) : ctx.t + 1;
  const end = ctx.horizon;
  let active;
  if (H.kind === 'tool') active = toolActiveMinutes(ctx.schedule, H.index, fixEnd, end);
  else active = Math.max(0, end - fixEnd);
  const thetaLow = Math.max(0, d.theta - (Number.isFinite(d.sd) ? d.sd : 0));
  const savedMean = d.p * Math.max(0, d.theta) * active;
  const savedLow = d.p * thetaLow * active;
  const water = plan.waterCost || 0;
  const delay = plan.delayMinutes || 0;
  const downtime = w ? w.duration + (w.flushMinutes || 0) : 0;
  // Economics under placeholder prices (display only).
  const perL = waterLossCost(1, a).total;
  const valueSaved = savedMean * perL, waterSpent = water * perL;
  const fixed = a.interventionFixed, prod = delay * a.lotDelayPerMin + (H.kind === 'tool' ? downtime * a.toolDowntimePerMin : 0);
  const net = valueSaved - waterSpent - fixed - prod;
  // Price per m³ of lost UPW at which this intervention breaks even (all other prices fixed).
  const netWaterM3 = (savedMean - water) / 1000;
  const breakEvenPerM3 = netWaterM3 > 0 ? (fixed + prod) / netWaterM3 : null;
  const economics = {
    status: a.status, currency: a.currency,
    waterSavedValue: valueSaved, interventionWaterValue: waterSpent, interventionFixed: fixed, productionCost: prod, net,
    breakEvenWaterCostPerM3: breakEvenPerM3, currentWaterCostPerM3: perL * 1000,
    note: 'Placeholder prices. A positive water balance can still cost money at these prices; the decision rule uses water, not money.',
  };
  const target = H.kind === 'tool' ? TOOLS[H.index].name : ZONES[H.index].name;
  const alternatives = [];
  let option, reason;
  if (plan.kind === 'mitigate') {
    option = 'mitigate'; reason = `No isolation window for ${target}; reducing its pressure costs no water and no production time.`;
  } else if (plan.kind === 'avoid') {
    option = 'mitigate'; reason = `No maintenance window for ${target}; routing future lots away is the least disruptive way to stop the loss.`;
  } else if (savedLow > water) {
    option = 'act-now';
    reason = `Expected to save about ${savedMean.toFixed(0)} L (at least ${savedLow.toFixed(0)} L at the cautious size estimate) over the ${active} min ${H.kind === 'tool' ? `that ${target} is scheduled to run` : 'left'} after the fix, against ${water.toFixed(0)} L of flush water.`;
  } else {
    option = 'defer';
    reason = active === 0
      ? `${target} is not scheduled to run again before the planning horizon after the earliest fix, so fixing it now would save no water in this period but cost ${water.toFixed(0)} L of flush water. Maintenance is recommended at the next planned opportunity; monitoring continues.`
      : `At the cautious size estimate the fix would save about ${savedLow.toFixed(0)} L over the ${active} min ${H.kind === 'tool' ? `${target} still runs` : 'left'}, less than the ${water.toFixed(0)} L its flush uses. Maintenance is recommended at the next planned opportunity; monitoring continues and the decision is re-assessed every ${DECISION.reassessEvery} min.`;
  }
  alternatives.push({ option: 'act-now', netWaterL: savedMean - water, netWaterLowL: savedLow - water, delayMinutes: delay, downtimeMinutes: downtime, chosen: option === 'act-now' });
  alternatives.push({ option: 'defer', netWaterL: 0, netWaterLowL: 0, delayMinutes: 0, downtimeMinutes: 0, note: 'loss continues until a later maintenance opportunity', chosen: option === 'defer' });
  if (plan.kind === 'mitigate' || plan.kind === 'avoid') alternatives.push({ option: 'mitigate', chosen: true });
  return {
    option, reason, expectedWaterSavedL: savedMean, expectedWaterSavedLowL: savedLow, interventionWaterL: water, netWaterL: savedMean - water,
    activeMinutesAfterFix: active, delayMinutes: delay, downtimeMinutes: downtime, confidence: d.p, economics, alternatives,
  };
}
