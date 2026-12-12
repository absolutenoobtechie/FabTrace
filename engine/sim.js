// The plant simulator: the only module that knows the hidden truth.
//
// One step = one minute. Each step: apply validated controller actions, start
// eligible batches, compute physical flows (tool draw, abnormal draw, leakage,
// make-up, reclaim, utility), enforce inventory physics, update a water ledger,
// then produce sensor readings. The controller sees only `observation()`.

import {
  UPW, RECLAIM, UTILITY, FRESH, P0_BAR, NT, NZ, TOOLS, ZONES,
  recipeProfile, generateWorkload, hiddenParams, faultComponents,
} from './plant.js';
import { normal, uniform, S } from './rng.js';
import { checkShift, checkReassign, checkPressure, checkAllocation, checkIsolationTest, toolIdle } from './constraints.js';

const EPS = 1e-9;

export class Plant {
  constructor(scn) {
    this.scn = scn;
    this.t = 0;
    this.hidden = hiddenParams(scn);
    // Fault components (V2: several may coexist, each with its own time profile).
    this.components = faultComponents(scn.fault).map(c => ({ ...c, active: false, cleared: null }));
    if (scn.fault.type === 'none') this.fault = { type: 'none', active: false, cleared: null };
    else if (scn.fault.components) this.fault = { type: scn.fault.type, targets: scn.fault.targets ? [...scn.fault.targets] : undefined, components: this.components, active: false, cleared: null };
    else this.fault = this.components[0];
    this.driftCache = TOOLS.map(() => [0]);
    this.batches = generateWorkload(scn);
    this.V = scn.upwInitial;          // UPW tank, L
    this.R = RECLAIM.initial;         // reclaim tank, L
    this.pressureCmds = [];           // {zone, value, from, to, purpose}
    this.outages = [];                // maintenance / isolation windows
    this.rejected = [];               // actions refused by the validator
    this.meterFlagged = false;
    this.ledger = {
      freshIn: 0, freshUPW: 0, freshUtil: 0, product: 0, reject: 0,
      toolNominal: 0, toolExcess: 0, leak: 0, reclaimIn: 0, reclaimUsed: 0,
      reclaimOverflow: 0, discharge: 0, utilityUse: 0, utilityShort: 0, starved: 0,
      flushDiagnostic: 0, flushMaintenance: 0,
      // V4 (additive): utility stage shortfalls, scrubbers served first from delivered utility water.
      scrubberShort: 0, scrubberShortUnavoidable: 0, coolingShort: 0, scrubberShortMinutes: 0, minUPW: scn.upwInitial, belowReserveMinutes: 0,
    };
    this.balanceErrors = [];
    this.trace = [];                  // per-minute truth (for evaluation & judge view)
    this.last = null;
  }

  // ---------- actions ----------
  apply(actions = []) {
    const t = this.t;
    for (const a of actions) {
      let res = { ok: true, reasons: [] };
      if (a.type === 'shift') {
        res = checkShift(this.batches, this.outages, a.id, a.start, t - 1);
        if (res.ok) this.batches.find(b => b.id === a.id).start = a.start;
      } else if (a.type === 'reassign') {
        res = checkReassign(this.batches, this.outages, a.id, a.tool, a.start, t - 1);
        if (res.ok) { const b = this.batches.find(x => x.id === a.id); b.tool = a.tool; b.start = a.start; b.reassigned = true; }
      } else if (a.type === 'pressure') {
        res = checkPressure(this.batches, this.outages, a.zone, a.value, a.from, Math.min(a.to, this.scn.horizon), t - 1, a.purpose, this.scn.horizon + 1e9);
        if (res.ok) this.pressureCmds.push({ zone: a.zone, value: a.value, from: a.from, to: a.to, purpose: a.purpose });
      } else if (a.type === 'outage') {
        const purpose = a.purpose || (a.kind === 'tool' ? 'maintenance' : 'repair');
        const fl = this.scn.flush;
        const flushMinutes = a.kind === 'zone' ? fl.zoneMinutes : fl.toolMinutes;
        const flushRate = a.kind === 'zone' ? fl.zoneRate : fl.toolRate;
        if (!['tool', 'zone'].includes(a.kind) || !Number.isInteger(a.target) || !(a.duration > 0)) res = { ok: false, reasons: ['malformed outage request'] };
        else if (purpose === 'test') res = checkIsolationTest(this.batches, this.outages, a.target, a.start, a.start + a.duration + flushMinutes, t - 1);
        if (res.ok) this.outages.push({ kind: a.kind, target: a.target, start: a.start, end: a.start + a.duration + flushMinutes, duration: a.duration, flushMinutes, flushRate, reason: a.reason, purpose, began: null, completedAt: null, ended: null });
      } else if (a.type === 'hold') {
        const b = this.batches.find(x => x.id === a.id);
        if (b && b.status === 'pending') b.hold = !!a.hold; else res = { ok: false, reasons: ['only pending lots can be held'] };
      } else if (a.type === 'flagMeter') {
        this.meterFlagged = true;
      } else {
        res = { ok: false, reasons: [`unknown action ${a.type}`] };
      }
      if (!res.ok) this.rejected.push({ t, action: a, reasons: res.reasons });
    }
  }

  pressureFrac(zone, t) {
    let v = 1;
    for (const c of this.pressureCmds) if (c.zone === zone && t >= c.from && t < c.to) v = c.value;
    return v;
  }
  zoneIsolated(zone, t) {
    return this.outages.some(o => o.kind === 'zone' && o.target === zone && o.began != null && t >= o.began && t < o.began + o.duration);
  }
  zoneFlushing(zone, t) {
    return this.outages.some(o => o.kind === 'zone' && o.target === zone && o.began != null && t >= o.began + o.duration && t < o.began + o.duration + o.flushMinutes);
  }
  toolFlushing(tool, t) {
    return this.outages.some(o => o.kind === 'tool' && o.target === tool && o.began != null && t >= o.began + o.duration && t < o.began + o.duration + o.flushMinutes);
  }
  /** Tool unavailable: under maintenance or being flushed afterwards. */
  toolDown(tool, t) {
    return this.outages.some(o => o.kind === 'tool' && o.target === tool && o.began != null && t >= o.began && t < o.began + o.duration + o.flushMinutes);
  }
  supplyCap(t) {
    let cap = FRESH.nominalCap;
    for (const s of [this.scn.supply, ...(this.scn.supplyEvents || [])]) if (s && t >= s.start && t < s.end) cap = Math.min(cap, s.cap);
    return cap;
  }

  /** Activity level (0..1) of a fault component at minute t. */
  componentLevel(c, t) {
    if (c.cleared != null || t < c.onset) return 0;
    const k = t - c.onset;
    if (c.profile === 'ramp') return Math.min(1, (k + 1) / c.rampMinutes);
    if (c.profile === 'intermittent') return (k % c.period) < c.onMinutes ? 1 : 0;
    return 1;
  }

  /** Hidden slow drift of a tool's draw (random walk, hourly knots, linear in between). */
  drift(i, t) {
    const sd = this.scn.realism.driftPerHour;
    if (!sd) return 0;
    const knots = this.driftCache[i], h = Math.floor(t / 60);
    while (knots.length <= h + 1) knots.push(knots[knots.length - 1] + sd * normal(this.scn.seed, S.DRIFT, knots.length, i));
    const f = (t - 60 * h) / 60;
    return knots[h] * (1 - f) + knots[h + 1] * f;
  }
  lotDev(b) {
    const v = this.scn.realism.lotVar;
    return v ? v * normal(this.scn.seed, S.LOTVAR, b.id, 0) : 0;
  }
  drawFactor(i, t, b) { return 1 + this.hidden.mismatch[i] + this.drift(i, t) + this.lotDev(b); }

  // ---------- physics ----------
  step(alloc) {
    const t = this.t, scn = this.scn, h = this.hidden;
    const f = this.fault, comps = this.components;
    for (const c of comps) if (!c.active && c.cleared == null && t >= c.onset) c.active = true;

    // Begin outages whose window has arrived and whose equipment is idle.
    for (const o of this.outages) {
      if (o.began != null || t < o.start) continue;
      const tools = o.kind === 'tool' ? [o.target] : ZONES[o.target].tools;
      if (tools.every(ti => !this.batches.some(b => b.tool === ti && b.status === 'running'))) o.began = t;
    }
    // Complete outages: maintenance or repair removes a real fault only if it is there.
    // Flushing (if any) follows; the outage has `ended` once the flush is over.
    for (const o of this.outages) {
      if (o.began == null) continue;
      if (o.completedAt == null && t >= o.began + o.duration) {
        o.completedAt = t;
        for (const c of comps) {
          if (!c.active) continue;
          const fixes = (o.kind === 'tool' && c.type === 'tool' && c.target === o.target) ||
            (o.kind === 'zone' && o.purpose === 'repair' && c.type === 'leak' && c.target === o.target);
          if (fixes) { c.active = false; c.cleared = t; }
        }
      }
      if (o.ended == null && t >= o.began + o.duration + o.flushMinutes) o.ended = t;
    }
    if (f.components) {
      f.active = comps.some(c => c.active);
      if (f.targets) f.targets = comps.filter(c => c.cleared == null).map(c => c.target);
      if (f.cleared == null && comps.every(c => c.cleared != null)) f.cleared = t;
    }

    // Start batches.
    for (const b of this.batches) {
      if (b.status !== 'pending' || b.hold || t < b.start) continue;
      const zn = TOOLS[b.tool].zone;
      if (this.toolDown(b.tool, t) || this.zoneIsolated(zn, t) || this.zoneFlushing(zn, t)) continue;
      if (this.batches.some(o => o.tool === b.tool && o.status === 'running')) continue;
      b.status = 'running'; b.actualStart = t; b.progress = 0;
    }

    // Tool draws.
    const draw = new Array(NT).fill(0), nominalDraw = new Array(NT).fill(0), excess = new Array(NT).fill(0);
    const reclaimable = new Array(NT).fill(0), running = new Array(NT).fill(null);
    for (const b of this.batches) {
      if (b.status !== 'running') continue;
      const p = recipeProfile(b.recipe);
      const need = p.draw[b.progress];
      const fac = this.drawFactor(b.tool, t, b);
      nominalDraw[b.tool] = need;
      draw[b.tool] = need * fac;
      running[b.tool] = b;
      if (p.reclaim[b.progress]) reclaimable[b.tool] = need * fac;
    }
    for (const c of comps) {
      if (!c.active || c.type !== 'tool' || !running[c.target]) continue;
      excess[c.target] += c.magnitude * this.componentLevel(c, t);
    }
    const leak = new Array(NZ).fill(0), pFrac = new Array(NZ).fill(1);
    for (let z = 0; z < NZ; z++) {
      const iso = this.zoneIsolated(z, t);
      pFrac[z] = iso ? 0 : this.pressureFrac(z, t);
      for (const c of comps) {
        if (!c.active || c.type !== 'leak' || c.target !== z) continue;
        const lvl = this.componentLevel(c, t);
        leak[z] += iso ? c.magnitude * lvl * scn.realism.leakBy : c.magnitude * lvl * Math.pow(pFrac[z], h.n1);
      }
    }
    // Commanded post-outage flushes (public, known flows straight to drain).
    const zoneFlush = new Array(NZ).fill(0), toolFlush = new Array(NT).fill(0);
    let flushDiag = 0, flushMaint = 0;
    for (const o of this.outages) {
      if (o.began == null || !(t >= o.began + o.duration && t < o.began + o.duration + o.flushMinutes)) continue;
      if (o.kind === 'zone') zoneFlush[o.target] += o.flushRate; else toolFlush[o.target] += o.flushRate;
      if (o.purpose === 'test') flushDiag += o.flushRate; else flushMaint += o.flushRate;
    }
    const flushTot = flushDiag + flushMaint;

    // Fresh supply and UPW make-up (allocation decided by the controller, clipped by physics).
    const ok = checkAllocation(alloc || { product: 0, utilFromReclaim: 0, utilFromFresh: 0 });
    if (!ok.ok) { this.rejected.push({ t, action: { type: 'alloc', alloc }, reasons: ok.reasons }); alloc = { product: 0, utilFromReclaim: 0, utilFromFresh: 0 }; }
    const cap = this.supplyCap(t);
    let demand = draw.reduce((a, b) => a + b, 0) + excess.reduce((a, b) => a + b, 0) + leak.reduce((a, b) => a + b, 0) + flushTot;
    let product = Math.max(0, Math.min(alloc.product, UPW.productCap, cap * UPW.recovery));
    product = Math.min(product, Math.max(0, UPW.capacity - this.V + demand));
    const freshUPW = product / UPW.recovery, reject = freshUPW - product;

    // Inventory physics: water cannot be drawn that does not exist.
    const available = this.V + product;
    let scale = 1;
    if (demand > available + EPS) {
      scale = available / demand;
      for (const b of this.batches) if (b.status === 'running') b.starved = true;
      this.ledger.starved += demand - available;
    }
    let toolNom = 0, toolEx = 0, leakTot = 0, recIn = reject, discharge = 0;
    for (let i = 0; i < NT; i++) {
      const d = draw[i] * scale, e = excess[i] * scale;
      toolNom += d; toolEx += e;
      const rc = reclaimable[i] * scale * RECLAIM.fraction;
      recIn += rc;
      discharge += d - rc + e;               // abnormal draw goes straight to drain
      if (running[i]) running[i].delivered += nominalDraw[i] * scale;
    }
    for (let z = 0; z < NZ; z++) leakTot += leak[z] * scale;
    const flushOut = flushTot * scale;
    discharge += flushOut;
    const outflow = toolNom + toolEx + leakTot + flushOut;
    this.V = this.V + product - outflow;
    if (this.V < 0) this.V = 0; // numerical guard only (scale already enforces this)

    // Reclaim tank and utility allocation. Reclaim only ever feeds utility users.
    let R = this.R + recIn;
    const utilRec = Math.max(0, Math.min(alloc.utilFromReclaim, UTILITY.demand, R));
    R -= utilRec;
    const utilFresh = Math.max(0, Math.min(alloc.utilFromFresh, UTILITY.demand - utilRec, cap - freshUPW));
    const overflow = Math.max(0, R - RECLAIM.capacity);
    R -= overflow; discharge += overflow;
    this.R = R;
    const utilShort = UTILITY.demand - utilRec - utilFresh;

    // Ledger.
    const L = this.ledger;
    const freshIn = freshUPW + utilFresh;
    L.freshIn += freshIn; L.freshUPW += freshUPW; L.freshUtil += utilFresh; L.product += product; L.reject += reject;
    L.toolNominal += toolNom; L.toolExcess += toolEx; L.leak += leakTot; L.reclaimIn += recIn;
    L.reclaimUsed += utilRec; L.reclaimOverflow += overflow; L.discharge += discharge;
    L.utilityUse += utilRec + utilFresh; L.utilityShort += Math.max(0, utilShort);
    const scrubShort = Math.max(0, UTILITY.scrubberMin - utilRec - utilFresh);
    // Unavoidable at this minute: even all reclaim in the tank plus the whole fresh
    // allowance could not have covered the scrubber minimum. The rest of any
    // shortfall was an allocation choice (preventable).
    // The controller acts on last minute's reading, so supply that appeared only this
    // minute (a restriction lifting) could not have been used: min of both minutes.
    const capSeen = Math.min(cap, t > 0 ? this.supplyCap(t - 1) : cap);
    const scrubUnavoid = Math.min(scrubShort, Math.max(0, UTILITY.scrubberMin - capSeen - (R + utilRec)));
    L.scrubberShortUnavoidable += scrubUnavoid;
    L.scrubberShort += scrubShort; L.coolingShort += Math.max(0, utilShort - scrubShort);
    if (scrubShort > 1e-9) L.scrubberShortMinutes++;
    L.minUPW = Math.min(L.minUPW, this.V);
    if (this.V < UPW.reserve - 1e-9) L.belowReserveMinutes++;
    L.flushDiagnostic += flushDiag * scale; L.flushMaintenance += flushMaint * scale;

    // Advance batches.
    for (const b of this.batches) {
      if (b.status !== 'running') continue;
      b.progress++;
      if (b.starved) { b.status = 'scrapped'; b.finish = t + 1; continue; }
      if (b.progress >= b.duration) { b.status = b.delivered + 1e-6 >= b.required ? 'done' : 'scrapped'; b.finish = t + 1; }
    }

    // Sensors. Noise is indexed by (seed, stream, minute, channel) only.
    const n = scn.noise, sd = scn.seed, RZ = scn.realism;
    let bias = 0;
    for (const c of comps) if (c.active && c.type === 'bias') bias += c.magnitude * this.componentLevel(c, t);
    const meterTrue = outflow;
    let meter = (1 + bias) * meterTrue + n.meter * RZ.noiseScale * normal(sd, S.METER, t, 0);
    if (RZ.spikeProb && uniform(sd, S.SPIKE, t, 0) < RZ.spikeProb) meter += (uniform(sd, S.SPIKE, t, 1) < 0.5 ? -1 : 1) * RZ.spikeSize * n.meter;
    if (RZ.dropout && uniform(sd, S.DROPOUT, t, 0) < RZ.dropout) meter = null;
    const flows = {
      t, product, freshUPW, reject, freshIn, utilRec, utilFresh, utilShort, overflow, discharge,
      toolDraw: draw.map((d, i) => d * scale + excess[i] * scale), excess: excess.map(e => e * scale),
      leak: leak.map(l => l * scale), leakTotal: leakTot, flush: flushOut, outflow, V: this.V, R: this.R, pFrac, supplyCap: cap,
    };
    const obs = {
      t,
      meter,
      level: this.V + n.level * normal(sd, S.LEVEL, t, 0),
      makeup: product + n.makeup * normal(sd, S.MAKEUP, t, 0),
      pressure: pFrac.map((p, z) => P0_BAR * p + n.pressure * normal(sd, S.PRESSURE, t, z)),
      reclaimLevel: this.R + 4 * normal(sd, S.RECLAIM, t, 0),
      supplyCap: cap,
      utility: { fromReclaim: utilRec, fromFresh: utilFresh, short: Math.max(0, utilShort) },
      tools: TOOLS.map((_, i) => {
        const b = running[i];
        if (this.toolFlushing(i, t)) return { state: 'flushing', flushRate: toolFlush[i] };
        if (this.toolDown(i, t)) return { state: 'maintenance' };
        if (this.zoneIsolated(TOOLS[i].zone, t)) return { state: 'isolated' };
        return b ? { state: 'run', batch: b.id, minute: b.progress - 1 } : { state: 'idle' };
      }),
      zones: ZONES.map((_, z) => (this.zoneIsolated(z, t) ? { state: 'isolated', flushRate: 0 } : zoneFlush[z] ? { state: 'flushing', flushRate: zoneFlush[z] } : { state: 'normal', flushRate: 0 })),
    };
    this.last = { flows, obs };
    this.trace.push({
      t, meterTrue, meter: obs.meter, V: this.V, R: this.R, leak: leakTot, excess: toolEx, flush: flushOut,
      toolDraw: flows.toolDraw, pFrac, product, utilRec, utilFresh, utilShort: Math.max(0, utilShort), supplyCap: cap,
      faultActive: comps.some(c => c.active), bias,
    });
    this.checkBalance(freshIn, product, outflow, recIn, utilRec, utilFresh, overflow, discharge, leakTot, toolNom, toolEx, flushOut);
    this.t = t + 1;
    return obs;
  }

  // Per-step balance, recomputed independently of the ledger update above.
  checkBalance(freshIn, product, outflow, recIn, utilRec, utilFresh, overflow, discharge, leak, toolNom, toolEx, flush = 0) {
    const t = this.t;
    if (this.V < -EPS || this.V > UPW.capacity + 1e-6) this.balanceErrors.push(`t=${t}: UPW inventory ${this.V.toFixed(2)} out of bounds`);
    if (this.R < -EPS || this.R > RECLAIM.capacity + 1e-6) this.balanceErrors.push(`t=${t}: reclaim inventory out of bounds`);
    if (Math.abs(outflow - (toolNom + toolEx + leak + flush)) > 1e-6) this.balanceErrors.push(`t=${t}: outflow mismatch`);
    // Boundary: fresh in = utility use + discharge + leak + stock change (both tanks).
    this._prevStock ??= this.scn.upwInitial + RECLAIM.initial;
    const stock = this.V + this.R;
    const lhs = freshIn;
    const rhs = (utilRec + utilFresh) + discharge + leak + (stock - this._prevStock);
    if (Math.abs(lhs - rhs) > 1e-6) this.balanceErrors.push(`t=${t}: boundary balance off by ${(lhs - rhs).toFixed(6)} L`);
    this._prevStock = stock;
  }

  /** Public schedule snapshot (what the MES knows). No hidden fields. */
  publicSchedule() {
    return this.batches.map(b => ({
      id: b.id, lot: b.lot, tool: b.tool, recipe: b.recipe, duration: b.duration, required: b.required,
      planned: b.planned, start: b.start, earliest: b.earliest, latest: b.latest, deadline: b.deadline,
      locked: b.locked, status: b.status, actualStart: b.actualStart, finish: b.finish, progress: b.progress,
      hold: b.hold, reassigned: !!b.reassigned,
    }));
  }
  publicOutages() { return this.outages.map(o => ({ ...o })); }
}

export { toolIdle };
