// Runs the paired benchmark off the main thread so the interface stays responsive.
import { runBenchmark } from '../engine/bench.js';

self.onmessage = e => {
  const { n, seedBase } = e.data;
  try {
    const res = runBenchmark({ n, seedBase, onProgress: (i, N) => self.postMessage({ progress: i, total: N }) });
    self.postMessage({ done: true, benchmark: { config: res.config, summary: res.summary, rows: res.rows }, wallMs: res.wallMs });
  } catch (err) {
    self.postMessage({ error: err.message });
  }
};
