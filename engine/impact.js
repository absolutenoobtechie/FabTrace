// Environmental and economic impact, from litres to money, under documented and
// configurable assumptions.
//
// IMPORTANT: the default prices below are ILLUSTRATIVE PLACEHOLDERS chosen only so
// that the arithmetic can be demonstrated. They are not sourced industrial costs
// and must be replaced with site data before any figure is quoted as a saving.
// Every result produced here is a simulation estimate, never a verified saving.

import { UPW } from './plant.js';

export const COST_ASSUMPTIONS = {
  status: 'illustrative placeholder values — replace with site data; not sourced industrial prices',
  currency: 'USD',
  upwPerM3: 5.0,          // cost to produce 1 m³ of UPW (treatment, energy, consumables)
  freshPerM3: 1.5,        // purchase cost of 1 m³ of fresh feed water
  wastewaterPerM3: 3.0,   // cost to treat/discharge 1 m³ of wastewater
  lotDelayPerMin: 2.0,    // cost of one minute of lot start delay (WIP / cycle time)
  toolDowntimePerMin: 1.0, // cost of one minute of planned tool maintenance outage
  interventionFixed: 25,  // per experiment or corrective action (labour, change control)
};

/**
 * Cost of losing `litres` of UPW-grade water: the UPW itself, the extra fresh feed
 * it took to make it (product / recovery), and the wastewater it becomes.
 */
export function waterLossCost(litres, a = COST_ASSUMPTIONS) {
  const m3 = litres / 1000;
  return {
    upw: m3 * a.upwPerM3,
    feed: (m3 / UPW.recovery) * a.freshPerM3,
    wastewater: m3 * a.wastewaterPerM3,
    total: m3 * (a.upwPerM3 + a.freshPerM3 / UPW.recovery + a.wastewaterPerM3),
    freshFeedLitres: litres / UPW.recovery,
  };
}

/** Impact of one finished run (truth-based: evaluation and judge view only). */
export function runImpact(m, a = COST_ASSUMPTIONS) {
  const loss = waterLossCost(m.avoidableLoss, a);
  const diagWater = waterLossCost(m.diagnosticWater, a);
  const interventions = (m.experiments + m.corrections) * a.interventionFixed;
  const production = m.delayMinutes * a.lotDelayPerMin + m.maintenanceMinutes * a.toolDowntimePerMin;
  return {
    assumptions: a,
    avoidableLossL: m.avoidableLoss, freshFeedForLossL: loss.freshFeedLitres,
    diagnosticWaterL: m.diagnosticWater, maintenanceWaterL: m.maintenanceWater,
    costs: { waterLoss: loss.total, diagnosticWater: diagWater.total, interventions, production, total: loss.total + diagWater.total + interventions + production },
  };
}

/**
 * With-vs-without comparison of the same scenario under two policies. "Water
 * recovered" is the avoidable loss the counterfactual run suffered minus what
 * this run suffered (it can be negative). Both runs share workload, fault and
 * sensor noise, so the difference is attributable to the policy.
 */
export function compareImpact(withM, withoutM, a = COST_ASSUMPTIONS) {
  const w = runImpact(withM, a), wo = runImpact(withoutM, a);
  return {
    waterRecoveredL: withoutM.avoidableLoss - withM.avoidableLoss,
    netWaterSavedL: (withoutM.avoidableLoss + withoutM.diagnosticWater) - (withM.avoidableLoss + withM.diagnosticWater),
    extraDelayMin: withM.delayMinutes - withoutM.delayMinutes,
    lotsCompleted: { with: withM.batchesDone, without: withoutM.batchesDone },
    estimatedNetSaving: wo.costs.total - w.costs.total,
    with: w, without: wo,
    caveat: 'Simulation estimate on a synthetic plant with placeholder prices; not a verified saving.',
  };
}
