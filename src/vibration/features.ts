import { fft } from './fft';

/**
 * Condition-monitoring features of a short sound window. They describe rhythm and impulsiveness per frequency band
 * rather than loudness, so they depend as little as possible on the phone, the distance and the room.
 */

const BANDS: [number, number][] = [[40, 120], [120, 300], [300, 700], [700, 1500], [1500, 3000], [3000, 6000], [6000, 11000]];
/** sampling rate of the band envelopes; keeps modulation up to 200 Hz */
const ENV_RATE = 400;
export const WINDOW_SECONDS = 3;

export const FEATURE_NAMES: string[] = [
  ...BANDS.flatMap(([lo]) => ['share', 'kurt', 'crest', 'cv', 'periodic', 'even', 'low', 'high'].map((n) => `${n}@${lo}`)),
  'flat-lo', 'flat-mid', 'flat-hi', 'tone-mid', 'tone-hi', 'centroid', 'slope', 'sync', 'best-lag', 'cycle-var',
];

const mean = (a: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return s / Math.max(1, a.length);
};

/** Normalised autocorrelation for lags 0..maxLag. */
function autocorr(x: Float64Array, maxLag: number): Float64Array {
  let n = 1;
  while (n < x.length + maxLag + 1) n *= 2;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  re.set(x);
  fft(re, im);
  for (let i = 0; i < n; i++) {
    re[i] = re[i] * re[i] + im[i] * im[i];
    im[i] = 0;
  }
  fft(re, im); // spectrum is real and even: forward and inverse transform agree up to the factor n
  const out = new Float64Array(maxLag + 1);
  const r0 = re[0] / x.length || 1e-30;
  for (let k = 0; k <= maxLag; k++) out[k] = re[k] / (x.length - k) / r0;
  return out;
}

/** Highest local maximum of the autocorrelation between two lags. */
function peakLag(r: Float64Array, lo: number, hi: number): { lag: number; v: number } {
  let best = { lag: 0, v: 0 };
  for (let k = Math.max(1, Math.ceil(lo)); k < Math.min(r.length - 1, hi); k++) {
    if (r[k] >= r[k - 1] && r[k] >= r[k + 1] && r[k] > best.v) best = { lag: k, v: r[k] };
  }
  return best;
}

/** Feature vector of one window (about 3 s). */
export function windowFeatures(x: ArrayLike<number>, rate: number): number[] {
  let n = 1;
  while (n < x.length) n *= 2;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const dc = mean(x);
  for (let i = 0; i < x.length; i++) re[i] = x[i] - dc;
  fft(re, im);
  const df = rate / n;
  const pow = (k: number) => re[k] * re[k] + im[k] * im[k];
  const nyq = n / 2;

  let total = 0;
  for (let k = Math.ceil(40 / df); k < Math.min(nyq, 11000 / df); k++) total += pow(k);
  total = Math.max(total, 1e-30);

  const out: number[] = [];
  const envs: Float64Array[] = [];
  for (const [lo, hi] of BANDS) {
    const a = Math.ceil(lo / df);
    const b = Math.min(nyq - 1, Math.floor(hi / df));
    // Analytic band signal, shifted to zero and computed at a low rate: |z| is the envelope.
    const m = Math.max(1, b - a + 1);
    let size = 1;
    while (size < m) size *= 2;
    const zr = new Float64Array(size);
    const zi = new Float64Array(size);
    let e = 0;
    for (let k = 0; k < m && a + k < nyq; k++) {
      zr[k] = re[a + k];
      zi[k] = -im[a + k]; // conjugate input = inverse transform with a forward FFT
      e += pow(a + k);
    }
    fft(zr, zi);
    const envRate = size * df;
    const step = Math.max(1, envRate / ENV_RATE);
    const len = Math.floor((x.length / rate) * envRate / step);
    const env = new Float64Array(len);
    for (let i = 0; i < len; i++) {
      const s = Math.floor(i * step);
      const t = Math.max(s + 1, Math.floor((i + 1) * step));
      let acc = 0;
      for (let j = s; j < t && j < size; j++) acc += zr[j] * zr[j] + zi[j] * zi[j];
      env[i] = Math.sqrt(acc / (t - s));
    }
    const mu = Math.max(mean(env), 1e-30);
    let m2 = 0;
    let m4 = 0;
    for (let i = 0; i < len; i++) {
      env[i] = env[i] / mu - 1;
      m2 += env[i] ** 2;
      m4 += env[i] ** 4;
    }
    m2 /= len;
    m4 /= len;
    const sorted = Float64Array.from(env).sort();
    const er = len / (x.length / rate);
    const r = autocorr(env, Math.floor(er * 0.32));
    // One engine cycle lasts 0.1-0.25 s at idle, one firing 0.02-0.06 s.
    const cyc = peakLag(r, er * 0.1, er * 0.3);
    const fire = peakLag(r, er * 0.012, er * 0.07);
    // Share of slow (below the firing rate) and fast modulation
    let sz = 1;
    while (sz < len) sz *= 2;
    const er2 = new Float64Array(sz);
    const ei2 = new Float64Array(sz);
    er2.set(env);
    fft(er2, ei2);
    let slow = 0;
    let fast = 0;
    let all = 1e-30;
    for (let k = 1; k < sz / 2; k++) {
      const f = (k * er) / sz;
      const p = er2[k] ** 2 + ei2[k] ** 2;
      if (f > 3) all += p;
      if (f > 3 && f < 18) slow += p;
      if (f > 40) fast += p;
    }
    out.push(
      Math.log10(Math.max(e / total, 1e-7)), Math.log(Math.max(m4 / Math.max(m2 * m2, 1e-12), 1)), Math.log(1 + sorted[Math.floor(len * 0.99)]), Math.log(Math.sqrt(m2) + 1e-3),
      cyc.v, fire.v - cyc.v, slow / all, fast / all,
    );
    envs.push(env);
  }

  // Spectral shape on a coarse grid (about 20 Hz) so single lines do not dominate
  const g = Math.max(1, Math.round(20 / df));
  const grid: { f: number; p: number }[] = [];
  for (let k = Math.ceil(100 / df); k + g < Math.min(nyq, 11000 / df); k += g) {
    let p = 0;
    for (let j = 0; j < g; j++) p += pow(k + j);
    grid.push({ f: (k + g / 2) * df, p: p / g + 1e-30 });
  }
  const flat = (lo: number, hi: number) => {
    const s = grid.filter((q) => q.f >= lo && q.f < hi).map((q) => q.p);
    return s.length ? Math.log10(Math.exp(mean(s.map(Math.log))) / mean(s)) : 0;
  };
  const tone = (lo: number, hi: number) => {
    let best = 0;
    for (let i = 6; i < grid.length - 6; i++) {
      if (grid[i].f < lo || grid[i].f >= hi) continue;
      const near = [];
      for (let j = -6; j <= 6; j++) if (Math.abs(j) > 1) near.push(grid[i + j].p);
      near.sort((a, b) => a - b);
      best = Math.max(best, Math.log10(grid[i].p / near[near.length >> 1]));
    }
    return best;
  };
  const gp = grid.reduce((s, q) => s + q.p, 0) || 1e-30;
  const lx = grid.map((q) => Math.log10(q.f));
  const ly = grid.map((q) => Math.log10(q.p));
  const mx = mean(lx);
  const my = mean(ly);
  const slope = lx.reduce((s, v, i) => s + (v - mx) * (ly[i] - my), 0) / (lx.reduce((s, v) => s + (v - mx) ** 2, 0) || 1);

  // Do the bands pulse together (combustion, impacts) or independently (friction, flow)?
  const len = Math.min(...envs.map((e) => e.length));
  const corr = (a: Float64Array, b: Float64Array) => {
    let ab = 0;
    let aa = 1e-12;
    let bb = 1e-12;
    for (let i = 0; i < len; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
    return ab / Math.sqrt(aa * bb);
  };
  const sum = new Float64Array(len);
  for (const e of envs) {
    let v = 1e-12;
    for (let i = 0; i < len; i++) v += e[i] * e[i];
    for (let i = 0; i < len; i++) sum[i] += e[i] / Math.sqrt(v / len);
  }
  const er = len / (x.length / rate);
  const best = peakLag(autocorr(sum, Math.floor(er * 0.32)), er * 0.1, er * 0.3);
  // Cycle-to-cycle variation: spread of the strongest pulse per cycle
  let cv = 0;
  if (best.lag > 0) {
    const peaks: number[] = [];
    for (let i = 0; i + best.lag <= len; i += best.lag) peaks.push(Math.max(...sum.subarray(i, i + best.lag)));
    const pm = mean(peaks);
    cv = Math.sqrt(mean(peaks.map((p) => (p - pm) ** 2))) / Math.max(pm, 1e-6);
  }
  out.push(
    flat(100, 700), flat(700, 3000), flat(3000, 10000), tone(700, 3000), tone(3000, 9000),
    Math.log10(grid.reduce((s, q) => s + q.f * q.p, 0) / gp), slope, mean([corr(envs[2], envs[4]), corr(envs[3], envs[5]), corr(envs[1], envs[4])]), best.lag / er, cv,
  );
  return out.map((v) => (Number.isFinite(v) ? v : 0));
}

/** Feature vectors of overlapping windows over the whole recording (at most `max`, evenly spread). */
export function recordingFeatures(x: Float32Array | Float64Array, rate: number, max = 12): number[][] {
  const w = Math.min(x.length, Math.round(WINDOW_SECONDS * rate));
  const span = x.length - w;
  const count = Math.min(max, Math.max(1, Math.floor(span / (w / 2)) + 1));
  return Array.from({ length: count }, (_, i) => {
    const s = count === 1 ? span >> 1 : Math.round((span * i) / (count - 1));
    return windowFeatures(x.subarray(s, s + w), rate);
  });
}
