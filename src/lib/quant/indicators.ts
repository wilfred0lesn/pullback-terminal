// Indikatorer med samme semantik som Pine Script v6 (ta.sma, ta.stdev, ta.rma, ta.atr).
// NaN bruges som Pines `na`.

/** ta.sma: NaN indtil der er `len` gyldige værdier i vinduet. */
export function sma(src: ArrayLike<number>, len: number): Float64Array {
  const n = src.length;
  const out = new Float64Array(n).fill(NaN);
  let sum = 0;
  let bad = 0;
  for (let i = 0; i < n; i++) {
    const v = src[i];
    if (Number.isNaN(v)) bad++;
    else sum += v;
    if (i >= len) {
      const old = src[i - len];
      if (Number.isNaN(old)) bad--;
      else sum -= old;
    }
    if (i >= len - 1 && bad === 0) out[i] = sum / len;
  }
  return out;
}

/** ta.stdev (biased = true): populations-standardafvigelse over `len` bars. */
export function stdevPop(src: ArrayLike<number>, len: number): Float64Array {
  const n = src.length;
  const out = new Float64Array(n).fill(NaN);
  for (let i = len - 1; i < n; i++) {
    let sum = 0;
    let ok = true;
    for (let j = i - len + 1; j <= i; j++) {
      const v = src[j];
      if (Number.isNaN(v)) {
        ok = false;
        break;
      }
      sum += v;
    }
    if (!ok) continue;
    const mean = sum / len;
    let ss = 0;
    for (let j = i - len + 1; j <= i; j++) {
      const dv = src[j] - mean;
      ss += dv * dv;
    }
    out[i] = Math.sqrt(ss / len);
  }
  return out;
}

/** ta.rma (Wilder): første værdi = SMA af de første `len`, derefter alpha = 1/len. */
export function rma(src: ArrayLike<number>, len: number): Float64Array {
  const n = src.length;
  const out = new Float64Array(n).fill(NaN);
  const alpha = 1 / len;
  let prev = NaN;
  let seedSum = 0;
  let seedCount = 0;
  for (let i = 0; i < n; i++) {
    const v = src[i];
    if (Number.isNaN(prev)) {
      if (Number.isNaN(v)) {
        seedSum = 0;
        seedCount = 0;
        continue;
      }
      seedSum += v;
      seedCount++;
      if (seedCount === len) {
        prev = seedSum / len;
        out[i] = prev;
      }
    } else {
      prev = alpha * v + (1 - alpha) * prev;
      out[i] = prev;
    }
  }
  return out;
}

/** ta.tr(true): første bar bruger high − low. */
export function trueRange(
  high: ArrayLike<number>,
  low: ArrayLike<number>,
  close: ArrayLike<number>,
): Float64Array {
  const n = high.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (i === 0) {
      out[i] = high[i] - low[i];
    } else {
      const pc = close[i - 1];
      out[i] = Math.max(high[i] - low[i], Math.abs(high[i] - pc), Math.abs(low[i] - pc));
    }
  }
  return out;
}

/** ta.atr(len) = rma(tr(true), len). */
export function atr(
  high: ArrayLike<number>,
  low: ArrayLike<number>,
  close: ArrayLike<number>,
  len: number,
): Float64Array {
  return rma(trueRange(high, low, close), len);
}

/** Samme klemte tanh som f_tanh i Pine-scriptet. */
export function tanhClamped(x: number): number {
  if (Number.isNaN(x)) return NaN;
  const xc = Math.max(Math.min(x, 10), -10);
  const e2 = Math.exp(2 * xc);
  return (e2 - 1) / (e2 + 1);
}
