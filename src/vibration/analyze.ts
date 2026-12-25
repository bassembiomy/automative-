import { amplitudeSpectrum, bandEnvelope, decimate, type Spectrum } from './fft';
import { classify, MODEL_MIN, type ModelResult } from './model';
import { CHART_MAP, type ChartRow, type FaultId, type Rates } from './chart';

export type Situation = 'idle' | 'revving' | 'accelerating' | 'cruising' | 'coasting' | 'braking' | 'turning';
export const MOVING: Situation[] = ['accelerating', 'cruising', 'coasting', 'braking', 'turning'];
export const isMoving = (s: Situation): boolean => MOVING.includes(s);

export interface Conditions {
  situation: Situation;
  fuel: 'petrol' | 'diesel' | 'electric';
  cylinders: number;
  rpm?: number;
  speedKmh?: number;
  /** tyre rolling circumference in metres */
  tyreCircumference: number;
  drivetrain: 'fwd' | 'rwd' | 'awd';
  finalDrive: number;
}

export type Match = 'strong' | 'possible' | 'weak';

export interface Finding {
  fault: ChartRow;
  /** 0..1 strength of the match with the signature; not a probability */
  score: number;
  match: Match;
  evidence: string[];
}

export interface Peak {
  freq: number;
  /** dB relative to the strongest peak shown */
  db: number;
  /** relation to a known rotation speed, e.g. "2x crank" */
  label?: string;
}

export interface Analysis {
  seconds: number;
  rates: Rates;
  rpm?: number;
  rpmSource?: 'entered' | 'estimated';
  /** plain and A-weighted level in dB full scale (uncalibrated) */
  levelDb: number;
  levelDbA: number;
  crest: number;
  peaks: Peak[];
  /** amplitude spectrum in dB relative to its maximum: low = 0-250 Hz, high = 0-10 kHz */
  low: { freq: number; db: number }[];
  high: { freq: number; db: number }[];
  findings: Finding[];
  /** second opinion of the trained model; undefined when it does not apply (driving, electric, poor recording) */
  model?: ModelResult;
  warnings: string[];
}

const MAX_SAMPLES = 2 ** 20;
const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-9));
/** Linear ramp 0..1 between lo and hi. */
const ramp = (x: number, lo: number, hi: number) => Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const rms = (a: number[]) => Math.sqrt(mean(a.map((x) => x * x)));

/** "205/55 R16" -> rolling circumference in metres (about 3 % below the unloaded circumference). */
export function tyreCircumference(size: string): number | undefined {
  const m = /^\s*(\d{3})\s*\/\s*(\d{2})\s*Z?R?\s*(\d{2})\s*$/i.exec(size);
  if (!m) return undefined;
  const diameter = (Number(m[3]) * 25.4 + 2 * Number(m[1]) * (Number(m[2]) / 100)) / 1000;
  return Math.PI * diameter * 0.97;
}

/** IEC 61672 A-weighting in dB. */
export function aWeighting(f: number): number {
  const f2 = f * f;
  const r = (12194 ** 2 * f2 * f2) / ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2));
  return 20 * Math.log10(Math.max(r, 1e-12)) + 2;
}

interface Line {
  freq: number;
  level: number;
  /** height above the local noise floor in dB */
  prom: number;
}

/** Strongest bin around f and its height above the median of the neighbourhood. */
function lineAt(sp: Spectrum, f: number, tol = 0.012): Line {
  const { amp, df } = sp;
  const c = f / df;
  const w = Math.max(1, c * tol);
  let best = Math.min(amp.length - 1, Math.max(1, Math.round(c)));
  for (let k = Math.max(1, Math.ceil(c - w)); k <= Math.min(amp.length - 1, Math.floor(c + w)); k++) if (amp[k] > amp[best]) best = k;
  const span = Math.max(8, Math.round(c * 0.2));
  const around: number[] = [];
  for (let k = Math.max(1, best - span); k <= Math.min(amp.length - 1, best + span); k++) if (Math.abs(k - best) > 2) around.push(amp[k]);
  around.sort((a, b) => a - b);
  const floor = around[around.length >> 1] ?? 0;
  return { freq: best * df, level: amp[best], prom: db(amp[best]) - db(floor) };
}

interface Envelope {
  sp: Spectrum;
  mean: number;
  /** 99th percentile / median of the envelope: about 1.3 for steady noise, above 3 for knocks */
  impulse: number;
}

function envelopeOf(x: Float64Array, rate: number, lo: number, hi: number): Envelope {
  const env = bandEnvelope(x, rate, lo, Math.min(hi, rate * 0.45));
  const m = env.data.reduce((s, v) => s + v, 0) / env.data.length;
  const sorted = Float64Array.from(env.data).sort();
  return {
    sp: amplitudeSpectrum(env.data, env.rate, 3),
    mean: m,
    impulse: sorted[Math.floor(sorted.length * 0.99)] / Math.max(1e-12, sorted[sorted.length >> 1]),
  };
}

/** Modulation depth (0..1) of the envelope at a frequency; 0 when the line does not stand out. */
function depthAt(e: Envelope, f: number, minProm = 9): number {
  const l = lineAt(e.sp, f);
  return l.prom >= minProm ? l.level / Math.max(1e-12, e.mean) : 0;
}

interface OrderClasses {
  fire: number[];
  /** whole crank orders that are not firing orders */
  one: number[];
  /** half orders */
  half: number[];
}

function orderClasses(firingOrder: number): OrderClasses {
  const out: OrderClasses = { fire: [], one: [], half: [] };
  for (let k = 0.5; k <= Math.max(4, 2 * firingOrder) + 0.01; k += 0.5) {
    if (Math.abs(k / firingOrder - Math.round(k / firingOrder)) < 1e-6) out.fire.push(k);
    else if (Number.isInteger(k)) out.one.push(k);
    else out.half.push(k);
  }
  return out;
}

/** Combined evidence that the crank runs at `f`: firing harmonics must stand out and be strong. */
function crankScore(sp: Spectrum, f: number, firingOrder: number, top: number): number {
  const ls = [1, 2, 3].map((m) => lineAt(sp, f * firingOrder * m, 0.004));
  return mean(ls.map((l) => Math.min(30, Math.max(0, l.prom)))) + 0.7 * db(Math.max(...ls.map((l) => l.level)) / top);
}

function findCrank(sp: Spectrum, firingOrder: number, lo: number, hi: number): { f: number; score: number } {
  let top = 1e-12;
  for (let k = Math.ceil(10 / sp.df); k < Math.min(sp.amp.length, 300 / sp.df); k++) top = Math.max(top, sp.amp[k]);
  let best = { f: (lo + hi) / 2, score: -Infinity };
  const step = Math.max(0.02, ((lo + hi) / 2) * 0.002);
  for (let f = lo; f <= hi; f += step) {
    const score = crankScore(sp, f, firingOrder, top);
    if (score > best.score) best = { f, score };
  }
  // The search tolerance leaves a small plateau: take the exact value from the visible harmonics, the higher the finer.
  let num = 0;
  let den = 0;
  for (const m of [1, 2, 3]) {
    const l = lineAt(sp, best.f * firingOrder * m, 0.008);
    if (l.prom < 12) continue;
    num += (l.freq / (firingOrder * m)) * m;
    den += m;
  }
  return den ? { ...best, f: num / den } : best;
}

export function analyze(input: ArrayLike<number>, sampleRate: number, c: Conditions, codes: string[] = []): Analysis {
  if (input.length < sampleRate * 2) throw new Error('The recording is too short. Record at least 5 seconds of steady sound.');
  // Use the middle of long recordings: the start and end usually contain handling noise.
  const n = Math.min(input.length, MAX_SAMPLES);
  const off = (input.length - n) >> 1;
  const x = new Float64Array(n);
  let sum = 0;
  let clipped = 0;
  for (let i = 0; i < n; i++) {
    x[i] = input[off + i];
    sum += x[i];
    if (Math.abs(x[i]) > 0.985) clipped++;
  }
  const dc = sum / n;
  let energy = 0;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    x[i] -= dc;
    energy += x[i] * x[i];
    peak = Math.max(peak, Math.abs(x[i]));
  }
  const total = Math.sqrt(energy / n);
  if (!(total > 1e-5)) throw new Error('The recording is silent. Check the microphone and record again.');

  const warnings: string[] = [];
  const seconds = input.length / sampleRate;
  if (seconds < 5) warnings.push('Short recording: 10-20 seconds of steady sound give a more reliable result.');
  if (clipped / n > 0.001) warnings.push('The recording is clipped (too loud). Move the phone away: clipping creates false peaks.');
  if (sampleRate < 16000) warnings.push('Low sample rate: high-frequency faults (squeal, valve tick, leaks) cannot be judged.');

  // Steadiness: level of half-second blocks
  const block = Math.floor(sampleRate / 2);
  const levels: number[] = [];
  for (let s = 0; s + block <= n; s += block) {
    let e = 0;
    for (let i = s; i < s + block; i++) e += x[i] * x[i];
    levels.push(db(Math.sqrt(e / block)));
  }
  const lm = mean(levels);
  if (Math.sqrt(mean(levels.map((l) => (l - lm) ** 2))) > 4) warnings.push('The sound level changes a lot. Keep engine speed and road speed constant while recording.');

  const moving = isMoving(c.situation);
  const engineOn = c.fuel !== 'electric';
  const lowSig = decimate(x, sampleRate, 2000);
  const low = amplitudeSpectrum(lowSig.data, lowSig.rate, 2);
  const high = amplitudeSpectrum(x, sampleRate, 0.18);

  // ---- rotation speeds ------------------------------------------------------------------
  const rates: Rates = {};
  let rpmSource: Analysis['rpmSource'];
  const fo = c.cylinders / 2;
  if (engineOn) {
    rates.firingOrder = fo;
    if (c.rpm) {
      // The rev counter is only roughly right: refine it on the firing harmonics, but only if they are visible.
      const f0 = c.rpm / 60;
      const fit = findCrank(low, fo, f0 * 0.94, f0 * 1.06);
      rates.crank = fit.score > 6 ? fit.f : f0;
      rpmSource = 'entered';
    } else if (c.situation === 'idle') {
      const fit = findCrank(low, fo, 560 / 60, 1100 / 60);
      if (fit.score > 6) {
        rates.crank = fit.f;
        rpmSource = 'estimated';
        warnings.push('Engine speed was estimated from the sound. Enter the rpm from the rev counter for a more reliable result.');
      }
    }
    if (!rates.crank) warnings.push('Engine speed is unknown, so engine orders (misfire, knock, imbalance) could not be checked. Enter the rpm.');
  }
  const midEnv = envelopeOf(x, sampleRate, 300, 2500);
  const highEnv = envelopeOf(x, sampleRate, 2500, 9000);
  const bodyEnv = envelopeOf(x, sampleRate, 40, 300);
  if (moving) {
    if (c.speedKmh) {
      const f0 = c.speedKmh / 3.6 / c.tyreCircumference;
      // Speedometers read up to a few percent high: look for the best wheel comb nearby.
      let best = { f: f0, s: 0 };
      for (let f = f0 * 0.93; f <= f0 * 1.02; f += f0 * 0.0025) {
        const s = [1, 2].reduce((a, m) => a + [low, midEnv.sp, bodyEnv.sp].reduce((b, sp) => b + ramp(lineAt(sp, f * m, 0.004).prom, 10, 30), 0), 0);
        if (s > best.s) best = { f, s };
      }
      rates.wheel = best.f;
      if (c.drivetrain !== 'fwd') rates.prop = best.f * c.finalDrive;
    } else {
      warnings.push('Road speed is unknown, so wheel, tyre and driveline orders could not be checked. Enter the speed.');
    }
  }

  // ---- evidence ----------------------------------------------------------------------------
  const found = new Map<FaultId, { score: number; evidence: string[] }>();
  const add = (id: FaultId, score: number, ...evidence: string[]) => {
    const old = found.get(id);
    if (!old || score > old.score) found.set(id, { score, evidence });
  };
  const hz = (f: number) => `${f < 100 ? f.toFixed(1) : Math.round(f)} Hz`;
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  // Limits set on 400 real recordings of normally running cars: 95 % stay below 4.0 (mid) and 4.5-5.7 (high).
  const midImp = ramp(midEnv.impulse, 3.2, 6);
  const highImp = ramp(highEnv.impulse, 3.6, 6.8);
  let rhythm = 0; // strongest regular impact pattern, used to separate irregular rattles

  if (rates.crank) {
    const f = rates.crank;
    const cls = orderClasses(fo);
    const lines = (orders: number[]) => orders.map((k) => lineAt(low, k * f, 0.006));
    const [lFire, lOne, lHalf] = [lines(cls.fire), lines(cls.one), lines(cls.half)];
    const visible = (ls: Line[]) => (ls.length ? ls.filter((l) => l.prom > 10).length / ls.length : 0);
    const level = (ls: Line[]) => rms(ls.map((l) => (l.prom > 10 ? l.level : 0)));
    const fireL = Math.max(level(lFire), 1e-9);
    const halfRatio = level(lHalf) / fireL;
    const oneRatio = level(lOne) / fireL;
    const impact = Math.max(midImp, highImp);

    const mis = ramp(halfRatio, 0.12, 0.6) * ramp(visible(lHalf), 0.2, 0.7) * (1 - 0.7 * impact);
    add('misfire', mis, `Half-order peaks reach ${pct(Math.min(halfRatio, 9.99))} of the firing peaks (an even-running engine stays below about 10 %)`, `First half order at ${hz(0.5 * f)}, firing frequency ${hz(fo * f)}`);

    if (cls.one.length) {
      const first = lOne[0];
      const imb = ramp(first.level / fireL, 0.6, 2) * ramp(first.prom, 12, 25) * (1 - ramp(halfRatio / Math.max(oneRatio, 1e-9), 0.4, 1)) * (1 - 0.7 * impact);
      if (cls.one[0] === 1) add('crank-imbalance', imb, `Peak at 1x crank speed (${hz(f)}) is ${pct(first.level / fireL)} of the firing peaks`);
    }

    const main = lFire[0];
    const others = rms([...lOne, ...lHalf].map((l) => l.level)) / main.level;
    const share = ((main.level ** 2) / 2) / (total * total);
    // Every healthy engine has this peak and sound alone cannot tell how much reaches the body, so it stays a weak hint.
    // On the road, road noise and load make this peak meaningless.
    if (!moving) add('mounts', 0.38 * ramp(share, 0.45, 0.75) * ramp(main.prom, 20, 35) * (1 - ramp(others, 0.1, 0.4)), `${pct(share)} of the sound energy sits in one clean peak at the firing frequency (${hz(main.freq)})`);

    // Impact rhythm in the two envelopes
    const depth = (e: Envelope, orders: number[]) => mean(orders.slice(0, 4).map((k) => depthAt(e, k * f)));
    const rate = (e: Envelope) => ({ half: depth(e, cls.half), one: depth(e, cls.one), fire: depth(e, cls.fire) });
    const mid = rate(midEnv);
    const hi = rate(highEnv);
    rhythm = Math.max(mid.half, mid.one, mid.fire, hi.half, hi.one, hi.fire);
    const midShare = midEnv.impulse / (midEnv.impulse + highEnv.impulse);
    const slow = (r: { half: number; one: number }) => Math.max(r.half, r.one);
    const rhythmText = (r: { half: number; one: number }) => (r.half > 0.5 * r.one ? `every second crank turn (${hz(f / 2)})` : `once per crank turn (${hz(f)})`);
    add('rod-knock', midImp * ramp(slow(mid), 0.05, 0.25) * ramp(midShare, 0.35, 0.55), `Impacts in the 300-2500 Hz band repeat ${rhythmText(mid)}`, `Impact strength ${midEnv.impulse.toFixed(1)}x the background (normally running cars: 2-4x)`);
    // Several ticking valves together repeat at the firing frequency; under load that pattern means spark knock instead.
    const tick = c.fuel === 'petrol' && c.situation !== 'accelerating' ? Math.max(slow(hi), hi.fire) : slow(hi);
    add('valve-tick', highImp * ramp(tick, 0.05, 0.25) * ramp(1 - midShare, 0.4, 0.6), `Clicks above 2500 Hz repeat ${tick > slow(hi) ? `at the firing frequency (${hz(fo * f)})` : rhythmText(hi)}`, `Click strength ${highEnv.impulse.toFixed(1)}x the background`);
    const onlyFire = ramp(hi.fire, 0.05, 0.25) * (1 - ramp(slow(hi) / Math.max(hi.fire, 1e-9), 0.4, 1));
    const fireText = `High-frequency bursts repeat at the firing frequency (${hz(fo * f)})`;
    if (c.fuel === 'diesel') add('diesel-knock', Math.min(0.38, highImp * onlyFire), fireText, 'Normal diesel noise has the same pattern: compare the loudness with a healthy car');
    else if (c.situation === 'accelerating') add('detonation', highImp * onlyFire, fireText, 'Recorded under load');
    // Every diesel pulses like this at the firing frequency, so only petrol engines are judged.
    if (c.fuel !== 'diesel') add('exhaust-leak', Math.min(0.6, ramp(hi.fire, 0.35, 0.65) * onlyFire * (1 - 0.5 * highImp)), `Hiss above 2500 Hz pulses at the firing frequency (${hz(fo * f)}), depth ${pct(hi.fire)}`);
  }

  if (rates.wheel) {
    const f = rates.wheel;
    // Peaks that coincide with an engine or shaft order cannot be assigned to one source.
    const clash = (freq: number, orders: number[], base?: number) => !!base && orders.some((k) => Math.abs(k * base - freq) < Math.max(low.df, freq * 0.02));
    const engineOrders = [0.5, 1, 1.5, 2, fo, 2 * fo];
    const amb = (freq: number) => (clash(freq, engineOrders, rates.crank) ? 0.5 : 1);
    const ambText = (freq: number) => (amb(freq) < 1 ? ['Close to an engine order at this speed: repeat at another gear or coast in neutral'] : []);
    const w = [1, 2, 3].map((m) => {
      const l = lineAt(low, m * f, 0.01);
      const strength = ramp(l.prom, 14, 28) * ramp(db(l.level / total), -45, -25);
      return Math.max(strength, ramp(depthAt(bodyEnv, m * f, 14), 0.08, 0.35)) * amb(m * f);
    });
    const text = `Peak at wheel speed: 1x = ${hz(f)}, 2x = ${hz(2 * f)}`;
    if (c.situation === 'braking') add('brake-judder', Math.max(w[0], w[1]), text, 'Recorded while braking');
    else {
      add('wheel-imbalance', w[0] * (1 - 0.6 * ramp(Math.max(w[1], w[2]), 0.3, 0.9)), text, ...ambText(f));
      add('tyre-shape', Math.max(w[1], w[2]), `Peaks at 2x/3x wheel speed (${hz(2 * f)}, ${hz(3 * f)})`, ...ambText(2 * f));
    }
    const growl = mean([1, 2, 3].map((m) => depthAt(midEnv, m * f, 11)).sort((a, b) => b - a).slice(0, 2));
    rhythm = Math.max(rhythm, growl);
    if (c.situation === 'turning') {
      const clicks = Math.max(growl, mean([5, 6, 7, 8].map((m) => depthAt(midEnv, m * f, 11)).sort((a, b) => b - a).slice(0, 1)));
      rhythm = Math.max(rhythm, clicks);
      // At low speed the dense wheel harmonics also hit crank orders. A pattern that repeats at wheel speed is not an engine knock.
      if (growl > 0.05) for (const id of ['rod-knock', 'valve-tick'] as const) { const e = found.get(id); if (e) e.score *= 0.3; }
      add('cv-joint', Math.max(midImp, highImp) * ramp(clicks, 0.05, 0.25), `Clicks repeat with wheel speed (${hz(f)}) while turning`);
    }
    if (c.situation !== 'braking') add('wheel-bearing', ramp(growl, 0.06, 0.25) * (1 - 0.6 * midImp), `Growl in 300-2500 Hz pulses with wheel speed (${hz(f)}), depth ${pct(growl)}`);
    if (rates.prop) {
      for (const [id, m] of [['propshaft', 1], ['u-joint', 2]] as const) {
        const l = lineAt(low, m * rates.prop, 0.01);
        const same = clash(m * rates.prop, engineOrders, rates.crank);
        add(id, ramp(l.prom, 14, 28) * ramp(db(l.level / total), -45, -22) * (same ? 0.4 : 1), `Peak at ${m}x propshaft speed (${hz(m * rates.prop)}), ${Math.round(l.prom)} dB above the background`, ...(same ? ['Same frequency as an engine order in this gear: repeat in another gear or coast in neutral'] : []));
      }
    }
  }

  const irregular = Math.max(midImp, highImp) * (1 - ramp(rhythm, 0.03, 0.12));
  add('rattle', Math.min(0.75, irregular), 'Impacts are present but follow no engine or wheel rhythm', ...(rates.crank || rates.wheel ? [] : ['Enter rpm or speed: without them no rhythm can be recognised']));

  // ---- tones ---------------------------------------------------------------------------------
  let tone: Line | undefined;
  for (let k = Math.ceil(250 / high.df); k < Math.min(high.amp.length - 1, 14000 / high.df); k++) {
    if (high.amp[k] < high.amp[k - 1] || high.amp[k] < high.amp[k + 1]) continue;
    // Quick reject before the median: a tone must also be a relevant part of the sound.
    if (db(high.amp[k] / total) < -30) continue;
    const l = lineAt(high, k * high.df, 0);
    // Low tones may be higher firing harmonics: these belong to the engine, not to an accessory.
    if (l.freq < 1000 && rates.crank && Math.abs(l.freq / (rates.crank * 0.5) - Math.round(l.freq / (rates.crank * 0.5))) * rates.crank * 0.5 < high.df && lineAt(high, l.freq + rates.crank * fo).prom > 8) continue;
    if (l.prom > 18 && (!tone || l.level > tone.level)) tone = l;
  }
  if (tone) {
    const s = ramp(tone.prom, 16, 34) * ramp(db(tone.level / total), -30, -14);
    const text = `Tone at ${hz(tone.freq)}, ${Math.round(tone.prom)} dB above the background`;
    const tread = rates.wheel ? tone.freq / rates.wheel : 0;
    if (c.situation === 'braking' && tone.freq >= 1000) add('brake-squeal', s, text, 'Recorded while braking');
    else if (tread >= 50 && tread <= 90) add('tyre-hum', Math.min(0.7, s), text, `Equals ${Math.round(tread)}x wheel speed, typical for tread blocks`);
    else if (tone.freq < 1000) add('accessory-whine', s, text);
    else if (tone.freq < 4500) add('belt-squeal', engineOn ? s : 0.3 * s, text);
    else add('high-whine', s, text);
  }

  // ---- hiss ----------------------------------------------------------------------------------
  let hf = 0;
  let all = 0;
  let logSum = 0;
  let linSum = 0;
  let cnt = 0;
  for (let k = 1; k < high.amp.length; k++) {
    const p = high.amp[k] ** 2;
    const fr = k * high.df;
    all += p;
    if (fr >= 3000 && fr <= 10000) { hf += p; logSum += Math.log(p + 1e-20); linSum += p; cnt++; }
  }
  if (cnt) {
    const share = hf / all;
    const flat = Math.exp(logSum / cnt) / (linSum / cnt + 1e-20);
    add('air-leak', Math.min(0.7, ramp(share, 0.45, 0.65) * ramp(flat, 0.35, 0.6) * (1 - ramp(rhythm, 0.05, 0.2)) * (1 - highImp)), `${pct(share)} of the sound energy is steady hiss between 3 and 10 kHz`);
  }

  // ---- trained model ---------------------------------------------------------------------------
  const model = engineOn && !moving && sampleRate >= 16000 && n >= 3 * sampleRate ? classify(x, sampleRate) : undefined;
  if (model?.known) {
    const text = (q: number, what: string) => `Trained model: ${pct(q)} similar to real recordings of ${what}`;
    const second = (id: FaultId, q: number, max: number, what: string) => {
      if (q < MODEL_MIN) return;
      const s = Math.min(max, 0.45 + (q - MODEL_MIN));
      const old = found.get(id);
      // Two independent methods that agree are worth more than either alone.
      if (old && old.score >= 0.2) found.set(id, { score: 1 - (1 - old.score) * (1 - s), evidence: [...old.evidence, text(q, what)] });
      else add(id, s, text(q, what));
    };
    second('misfire', model.probs.misfire, 0.5, 'misfiring engines (the least reliable class: confirm with a code scan)');
    second('valve-tick', model.probs.tappet, 0.75, 'engines with tappet noise');
    second('belt-squeal', model.probs.belt, 0.75, 'worn or slipping drive belts');
  }

  // ---- result ----------------------------------------------------------------------------------
  const upper = codes.map((x2) => x2.toUpperCase());
  const findings: Finding[] = [];
  for (const [id, { score, evidence }] of found) {
    if (score < 0.2) continue;
    const fault = CHART_MAP.get(id)!;
    const support = fault.codes ? upper.filter((k) => fault.codes!.test(k)) : [];
    const s = support.length ? 1 - (1 - score) * 0.6 : score;
    findings.push({
      fault,
      score: s,
      match: s >= 0.65 ? 'strong' : s >= 0.4 ? 'possible' : 'weak',
      evidence: support.length ? [...evidence, `Supported by stored trouble code ${[...new Set(support)].join(', ')}`] : evidence,
    });
  }
  findings.sort((a, b) => b.score - a.score);

  let treble = 0;
  for (let k = Math.ceil(4500 / high.df); k < Math.min(high.amp.length, 7500 / high.df); k++) treble = Math.max(treble, high.amp[k]);
  if (sampleRate >= 16000 && db(treble / total) < -90) warnings.push('The file contains nothing above about 4.5 kHz (phone-call or voice-message quality). Squeal, valve tick and leaks cannot be judged: use a normal recording app.');

  let eA = 0;
  let eZ = 0;
  for (let k = 1; k < high.amp.length; k++) {
    const p = high.amp[k] ** 2;
    eZ += p;
    eA += p * 10 ** (aWeighting(k * high.df) / 10);
  }
  const levelDb = db(total);

  return {
    seconds, rates, rpm: rates.crank ? rates.crank * 60 : undefined, rpmSource,
    levelDb, levelDbA: levelDb + 10 * Math.log10(eA / eZ),
    crest: peak / total,
    peaks: topPeaks(low, rates),
    low: toPoints(low, 250, 500), high: toPoints(high, Math.min(10000, sampleRate * 0.45), 500),
    findings, model, warnings,
  };
}

/** Name a frequency after the rotation it belongs to. */
export function orderLabel(freq: number, rates: Rates, df: number): string | undefined {
  const near = (base: number | undefined, orders: number[], name: string) => {
    if (!base) return undefined;
    const k = orders.find((o) => Math.abs(o * base - freq) <= Math.max(df, freq * 0.008));
    return k ? `${k}x ${name}` : undefined;
  };
  if (rates.crank && rates.firingOrder) {
    const fire = near(rates.crank * rates.firingOrder, [1, 2, 3, 4], 'firing');
    if (fire) return fire;
  }
  return near(rates.crank, [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6], 'crank') ?? near(rates.wheel, [1, 2, 3], 'wheel') ?? near(rates.prop, [1, 2], 'propshaft');
}

function topPeaks(sp: Spectrum, rates: Rates): Peak[] {
  const cand: Line[] = [];
  const kMax = Math.min(sp.amp.length - 1, Math.floor(250 / sp.df));
  for (let k = Math.max(2, Math.ceil(4 / sp.df)); k < kMax; k++) {
    if (sp.amp[k] > sp.amp[k - 1] && sp.amp[k] >= sp.amp[k + 1]) {
      const l = lineAt(sp, k * sp.df, 0);
      if (l.prom > 10) cand.push(l);
    }
  }
  cand.sort((a, b) => b.level - a.level);
  const top = cand[0]?.level ?? 1;
  return cand.slice(0, 8).map((l) => ({ freq: l.freq, db: db(l.level / top), label: orderLabel(l.freq, rates, sp.df) }));
}

/** Reduce a spectrum to at most `maxPoints`, keeping the maximum of each group so no peak is lost. */
function toPoints(sp: Spectrum, fMax: number, maxPoints: number): { freq: number; db: number }[] {
  const kMax = Math.min(sp.amp.length - 1, Math.floor(fMax / sp.df));
  const group = Math.max(1, Math.ceil(kMax / maxPoints));
  const raw: { freq: number; a: number }[] = [];
  for (let k = 1; k <= kMax; k += group) {
    let b = k;
    for (let j = k; j < k + group && j <= kMax; j++) if (sp.amp[j] > sp.amp[b]) b = j;
    raw.push({ freq: b * sp.df, a: sp.amp[b] });
  }
  const top = Math.max(...raw.map((p) => p.a), 1e-12);
  return raw.map((p) => ({ freq: p.freq, db: Math.max(-80, db(p.a / top)) }));
}
