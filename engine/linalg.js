// Minimal dense linear algebra for small symmetric positive-definite systems (n = 6).

export function zeros(n) { return new Float64Array(n); }
export function matZeros(n) { return Array.from({ length: n }, () => new Float64Array(n)); }
export function identity(n, s = 1) { const m = matZeros(n); for (let i = 0; i < n; i++) m[i][i] = s; return m; }
export function matAdd(a, b) { return a.map((r, i) => r.map((v, j) => v + b[i][j])); }
export function matCopy(a) { return a.map(r => Float64Array.from(r)); }

/** Cholesky factor L (lower) with a small jitter if needed. */
export function cholesky(A) {
  const n = A.length;
  for (let jitter = 0; jitter < 6; jitter++) {
    const L = matZeros(n);
    const add = jitter ? 1e-9 * Math.pow(10, jitter) : 0;
    let ok = true;
    for (let i = 0; i < n && ok; i++) {
      for (let j = 0; j <= i; j++) {
        let s = A[i][j] + (i === j ? add : 0);
        for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
        if (i === j) { if (s <= 0) { ok = false; break; } L[i][i] = Math.sqrt(s); }
        else L[i][j] = s / L[j][j];
      }
    }
    if (ok) return L;
  }
  throw new Error('matrix not positive definite');
}

/** Solve (L Lᵀ) x = b. */
export function cholSolve(L, b) {
  const n = L.length, y = new Float64Array(n), x = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; }
  for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
  return x;
}
export function dot(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
export function matVec(A, x) { return Float64Array.from(A.map(r => dot(r, x))); }
/** xᵀ (L Lᵀ)⁻¹ x */
export function quadInv(L, x) { return dot(x, cholSolve(L, x)); }
export function logSumExp(xs) { const m = Math.max(...xs); if (!Number.isFinite(m)) return m; let s = 0; for (const x of xs) s += Math.exp(x - m); return m + Math.log(s); }
