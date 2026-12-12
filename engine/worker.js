// FABTRACE engine in a Web Worker (contract v2). Optional: the API is fast enough
// to run on the main thread, but a worker keeps long runs (compare, benchmark)
// off the UI thread. Protocol: request { id, method, args } → reply { id, ok, result | error }.
// Progress messages for long jobs: { id, progress, total }.
//
//   const w = new Worker(new URL('./engine/worker.js', import.meta.url), { type: 'module' });
//   // or use engine/client.js, which wraps this protocol in promises.

import { createSession, getTopology, listScenarios, listPolicies, listAllocationModes, validateScenario, CONTRACT_VERSION } from './api.js';
import { runBenchmark } from './bench.js';

const sessions = new Map();
let nextId = 1;

const handlers = {
  version: () => CONTRACT_VERSION,
  getTopology: () => getTopology(),
  listScenarios: opts => listScenarios(opts),
  listPolicies: () => listPolicies(),
  listAllocationModes: () => listAllocationModes(), // V4 (2.2.0)
  validateScenario: spec => validateScenario(spec),
  createSession: config => { const sid = `S${nextId++}`; sessions.set(sid, createSession(config)); return { sessionId: sid }; },
  closeSession: sid => sessions.delete(sid),
  benchmark: (opts, id) => {
    const res = runBenchmark({ ...opts, onProgress: (i, N) => self.postMessage({ id, progress: i, total: N }) });
    return { config: res.config, summary: res.summary, wallMs: res.wallMs };
  },
};
const SESSION_METHODS = ['reset', 'step', 'runToNextDecision', 'runToEnd', 'snapshot', 'eventsSince', 'pendingApproval', 'approve', 'reject', 'revealTruth', 'results', 'compare', 'compareAllocation', 'exportReplay'];

self.onmessage = e => {
  const { id, method, args = [] } = e.data || {};
  try {
    let result;
    if (handlers[method]) result = handlers[method](...args, id);
    else if (method === 'session') {
      const [sid, name, ...rest] = args;
      const s = sessions.get(sid);
      if (!s) throw new Error(`unknown session ${sid}`);
      if (!SESSION_METHODS.includes(name)) throw new Error(`unknown session method ${name}`);
      result = s[name](...rest);
      if (name === 'reset') result = { t: s.t };
    } else throw new Error(`unknown method ${method}`);
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err.message });
  }
};
