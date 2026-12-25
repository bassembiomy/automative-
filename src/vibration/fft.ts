/** In-place iterative radix-2 FFT. `re` and `im` must have the same power-of-two length. */
export function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  if (n === 0 || (n & (n - 1)) !== 0 || im.length !== n) throw new Error('FFT length must be a power of two');
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    // One twiddle table per stage: accurate, and fast enough for half a million points.
    const c = new Float64Array(half);
    const s = new Float64Array(half);
    for (let k = 0; k < half; k++) {
      const a = (sign * 2 * Math.PI * k) / len;
      c[k] = Math.cos(a);
      s[k] = Math.sin(a);
    }
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const p = i + k;
        const q = p + half;
        const tr = re[q] * c[k] - im[q] * s[k];
        const ti = re[q] * s[k] + im[q] * c[k];
        re[q] = re[p] - tr;
        im[q] = im[p] - ti;
        re[p] += tr;
        im[p] += ti;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

export interface Spectrum {
  /** frequency step in Hz */
  df: number;
  /** RMS-averaged amplitude per bin (same unit as the input) */
  amp: Float64Array;
}

const pow2AtMost = (n: number) => 2 ** Math.floor(Math.log2(Math.max(1, n)));

/** Welch amplitude spectrum: Hann window, 50 % overlap, power averaged over the segments. */
export function amplitudeSpectrum(x: Float64Array, rate: number, windowSeconds: number): Spectrum {
  const n = Math.max(16, Math.min(pow2AtMost(x.length), 2 ** Math.round(Math.log2(rate * windowSeconds))));
  const win = new Float64Array(n);
  let gain = 0;
  for (let i = 0; i < n; i++) {
    win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    gain += win[i];
  }
  const pow = new Float64Array(n / 2);
  let count = 0;
  for (let start = 0; start + n <= x.length; start += n / 2) {
    let mean = 0;
    for (let i = 0; i < n; i++) mean += x[start + i];
    mean /= n;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = (x[start + i] - mean) * win[i];
    fft(re, im);
    for (let k = 0; k < n / 2; k++) pow[k] += re[k] * re[k] + im[k] * im[k];
    count++;
  }
  const amp = new Float64Array(n / 2);
  for (let k = 0; k < n / 2; k++) amp[k] = (2 / gain) * Math.sqrt(pow[k] / Math.max(1, count));
  return { df: rate / n, amp };
}

/**
 * Envelope (amplitude demodulation) of the band lo..hi, decimated to about `outRate`.
 * Repeating knocks and clicks excite high-frequency ringing; the envelope shows how often they repeat.
 */
export function bandEnvelope(x: Float64Array, rate: number, lo: number, hi: number, outRate = 1000): { data: Float64Array; rate: number } {
  const n = pow2AtMost(x.length);
  const re = Float64Array.from(x.subarray(0, n));
  const im = new Float64Array(n);
  fft(re, im);
  const df = rate / n;
  for (let k = 0; k < n; k++) {
    const f = k * df;
    const keep = k > 0 && k < n / 2 && f >= lo && f <= hi;
    re[k] = keep ? 2 * re[k] : 0;
    im[k] = keep ? 2 * im[k] : 0;
  }
  fft(re, im, true);
  const step = Math.max(1, Math.round(rate / outRate));
  const out = new Float64Array(Math.floor(n / step));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let j = 0; j < step; j++) s += Math.hypot(re[i * step + j], im[i * step + j]);
    out[i] = s / step;
  }
  return { data: out, rate: rate / step };
}

/** Band-limited decimation for the low-frequency (order) analysis. */
export function decimate(x: Float64Array, rate: number, target: number): { data: Float64Array; rate: number } {
  const step = Math.max(1, Math.floor(rate / target));
  if (step === 1) return { data: x, rate };
  const n = pow2AtMost(x.length);
  const re = Float64Array.from(x.subarray(0, n));
  const im = new Float64Array(n);
  fft(re, im);
  const cut = (0.45 * rate) / step;
  for (let k = 0; k < n; k++) if (Math.min(k, n - k) * (rate / n) > cut) { re[k] = 0; im[k] = 0; }
  fft(re, im, true);
  const out = new Float64Array(Math.floor(n / step));
  for (let i = 0; i < out.length; i++) out[i] = re[i * step];
  return { data: out, rate: rate / step };
}
