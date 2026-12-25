import type { Conditions } from './analyze';
import type { FaultId } from './chart';

/** Small deterministic random generator so that samples and tests are reproducible. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type SynthKind = FaultId | 'healthy' | 'noise';

export const BASE_CONDITIONS: Conditions = {
  situation: 'idle', fuel: 'petrol', cylinders: 4, rpm: 800, tyreCircumference: 1.93, drivetrain: 'fwd', finalDrive: 4.1,
};

/**
 * Simulated car sound with one fault. Used by the demo and the tests: it follows textbook signatures and is
 * not a recording of a real car.
 */
export function synthesize(kind: SynthKind, c: Conditions, rate = 44100, seconds = 8, seed = 1): Float32Array {
  const rand = rng(seed);
  const n = Math.floor(rate * seconds);
  const out = new Float64Array(n);
  const f = (c.rpm ?? 800) / 60;
  const fo = c.cylinders / 2;
  const wheel = (c.speedKmh ?? 0) / 3.6 / c.tyreCircumference;
  const tone = (freq: number, a: number) => {
    const ph = rand() * 2 * Math.PI;
    for (let i = 0; i < n; i++) out[i] += a * Math.sin(ph + (2 * Math.PI * freq * i) / rate);
  };
  /** decaying ringing repeated at `hz`; jitter in fractions of the period */
  const hits = (hz: number, ring: number, a: number, decay: number, jitter = 0.01) => {
    for (let t = rand() / hz; t < seconds; t += (1 / hz) * (1 + (rand() - 0.5) * 2 * jitter)) {
      const start = Math.floor(t * rate);
      const amp = a * (0.85 + 0.3 * rand());
      const len = Math.min(n - start, Math.floor(rate * decay * 6));
      for (let i = 0; i < len; i++) out[start + i] += amp * Math.exp(-i / (rate * decay)) * Math.sin((2 * Math.PI * ring * i) / rate);
    }
  };
  /** band-shaped noise with an optional amplitude modulation */
  const noise = (a: number, tilt: number, mod: (t: number) => number = () => 1) => {
    let y = 0;
    for (let i = 0; i < n; i++) {
      const w = rand() * 2 - 1;
      y += tilt * (w - y);
      out[i] += a * mod(i / rate) * (tilt < 0 ? w : y);
    }
  };

  noise(0.05, 0.08); // dull background
  noise(0.004, 1);
  if (kind !== 'noise' && c.fuel !== 'electric') {
    [0.1, 0.05, 0.025, 0.012].forEach((a, i) => tone(f * fo * (i + 1), a));
    tone(f, 0.004);
    if (c.fuel === 'diesel') hits(f * fo, 3500, 0.05, 0.002, 0.005);
  }
  switch (kind) {
    case 'misfire': [0.5, 1, 1.5, 2.5, 3, 3.5].forEach((k) => tone(k * f, 0.04)); break;
    case 'crank-imbalance': tone(f, 0.16); tone(2 * f, 0.02); break;
    case 'mounts': tone(f * fo, 0.45); break;
    case 'rod-knock': hits(f, 900, 0.5, 0.004); break;
    case 'valve-tick': hits(f / 2, 5200, 0.25, 0.0015); break;
    case 'detonation': hits(f * fo, 6500, 0.3, 0.0015); break;
    case 'exhaust-leak': noise(0.12, 1, (t) => 0.5 + 0.5 * Math.cos(2 * Math.PI * f * fo * t)); break;
    case 'rattle': hits(13.7, 2600, 0.4, 0.003, 0.9); break;
    case 'air-leak': noise(0.15, 1); break;
    case 'belt-squeal': tone(2350, 0.15); break;
    case 'accessory-whine': tone(437, 0.12); break;
    case 'high-whine': tone(7200, 0.08); break;
    case 'wheel-imbalance': tone(wheel, 0.12); break;
    case 'tyre-shape': tone(wheel, 0.03); tone(2 * wheel, 0.1); tone(3 * wheel, 0.05); break;
    case 'wheel-bearing': noise(0.35, 0.25, (t) => 1 + 0.6 * Math.cos(2 * Math.PI * wheel * t) + 0.3 * Math.cos(4 * Math.PI * wheel * t)); break;
    case 'tyre-hum': tone(68 * wheel, 0.12); break;
    case 'propshaft': tone(wheel * c.finalDrive, 0.15); break;
    case 'u-joint': tone(2 * wheel * c.finalDrive, 0.15); break;
    case 'cv-joint': hits(wheel, 1500, 0.5, 0.004); break;
    case 'brake-judder': tone(wheel, 0.12); tone(2 * wheel, 0.06); break;
    case 'brake-squeal': tone(3100, 0.15); break;
    default: break;
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  return Float32Array.from(out, (v) => (v / peak) * 0.8);
}
