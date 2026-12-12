// Promise-based client for engine/worker.js (contract v2). Mirrors the
// in-thread API in engine/api.js, except every call returns a Promise.
//
//   import { EngineClient } from './engine/client.js';
//   const eng = new EngineClient(new Worker(new URL('./engine/worker.js', import.meta.url), { type: 'module' }));
//   const s = await eng.createSession({ scenario: { preset: 'twins' } });
//   const r = await s.runToNextDecision();
//   const snap = await s.snapshot();

export class EngineClient {
  constructor(worker) {
    this.worker = worker; this.seq = 0; this.waiting = new Map();
    worker.onmessage = e => {
      const m = e.data, w = this.waiting.get(m.id);
      if (!w) return;
      if (m.progress != null) { w.onProgress?.(m.progress, m.total); return; }
      this.waiting.delete(m.id);
      if (m.ok) w.resolve(m.result); else w.reject(new Error(m.error));
    };
  }
  call(method, args = [], onProgress) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => { this.waiting.set(id, { resolve, reject, onProgress }); this.worker.postMessage({ id, method, args }); });
  }
  version() { return this.call('version'); }
  getTopology() { return this.call('getTopology'); }
  listScenarios(opts) { return this.call('listScenarios', [opts]); }
  listPolicies() { return this.call('listPolicies'); }
  listAllocationModes() { return this.call('listAllocationModes'); } // V4 (2.2.0)
  validateScenario(spec) { return this.call('validateScenario', [spec]); }
  benchmark(opts, onProgress) { return this.call('benchmark', [opts], onProgress); }
  async createSession(config) {
    const { sessionId } = await this.call('createSession', [config]);
    const call = (name, ...args) => this.call('session', [sessionId, name, ...args]);
    return {
      id: sessionId,
      reset: () => call('reset'),
      step: (n, opts) => call('step', n, opts),
      runToNextDecision: opts => call('runToNextDecision', opts),
      runToEnd: () => call('runToEnd'),
      snapshot: opts => call('snapshot', opts),
      eventsSince: seq => call('eventsSince', seq),
      pendingApproval: () => call('pendingApproval'),
      approve: (id, opts) => call('approve', id, opts),
      reject: (id, opts) => call('reject', id, opts),
      revealTruth: () => call('revealTruth'),
      results: opts => call('results', opts),
      compare: (policies, opts) => call('compare', policies, opts),
      compareAllocation: () => call('compareAllocation'), // V4 (2.2.0), truth-based: Judge view only
      exportReplay: () => call('exportReplay'),
      close: () => this.call('closeSession', [sessionId]),
    };
  }
}
