import { describe, expect, it } from 'vitest';
import { amplitudeSpectrum, bandEnvelope, fft } from './fft';
import { analyze, aWeighting, orderLabel, tyreCircumference, type Conditions } from './analyze';
import { CHART, type FaultId } from './chart';
import { BASE_CONDITIONS, synthesize } from './synth';

const RATE = 22050;
const base = BASE_CONDITIONS;
const road: Conditions = { ...base, situation: 'cruising', rpm: 2350, speedKmh: 100 };
const cases: [FaultId, Conditions][] = [
  ['misfire', base], ['crank-imbalance', base], ['mounts', base], ['rod-knock', base], ['valve-tick', base],
  ['detonation', { ...base, situation: 'accelerating', rpm: 2600, speedKmh: 60 }],
  ['diesel-knock', { ...base, fuel: 'diesel' }],
  ['exhaust-leak', base], ['rattle', base], ['air-leak', base], ['belt-squeal', base], ['accessory-whine', base], ['high-whine', base],
  ['wheel-imbalance', road], ['tyre-shape', road], ['wheel-bearing', road], ['tyre-hum', road],
  ['propshaft', { ...road, drivetrain: 'rwd' }], ['u-joint', { ...road, drivetrain: 'rwd' }],
  ['cv-joint', { ...base, situation: 'turning', rpm: 1300, speedKmh: 15 }],
  ['brake-judder', { ...road, situation: 'braking', rpm: 1700, speedKmh: 80 }], ['brake-squeal', { ...road, situation: 'braking', rpm: 1000, speedKmh: 30 }],
];
const run = (kind: Parameters<typeof synthesize>[0], c: Conditions, seed = 1, told: Partial<Conditions> = {}, codes?: string[]) =>
  analyze(synthesize(kind, c, RATE, 8, seed), RATE, { ...c, ...told }, codes);

describe('signal processing', () => {
  it('inverse FFT restores the signal', () => {
    const x = Float64Array.from({ length: 256 }, (_, i) => Math.sin(i * 0.3) + (i % 7));
    const re = Float64Array.from(x);
    const im = new Float64Array(256);
    fft(re, im);
    fft(re, im, true);
    re.forEach((v, i) => expect(v).toBeCloseTo(x[i], 9));
    expect(() => fft(new Float64Array(100), new Float64Array(100))).toThrow(/power of two/);
  });
  it('measures frequency and amplitude of a tone', () => {
    const x = Float64Array.from({ length: 8192 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 100 * i) / 2048));
    const s = amplitudeSpectrum(x, 2048, 1);
    const k = s.amp.indexOf(Math.max(...s.amp));
    expect(k * s.df).toBeCloseTo(100, 5);
    expect(s.amp[k]).toBeCloseTo(0.5, 3);
  });
  it('recovers the repetition rate of clicks from the envelope', () => {
    const x = Float64Array.from({ length: 65536 }, (_, i) => (1 + 0.5 * Math.cos((2 * Math.PI * 12 * i) / 16384)) * Math.sin((2 * Math.PI * 3000 * i) / 16384));
    const e = bandEnvelope(x, 16384, 2000, 4000);
    const s = amplitudeSpectrum(e.data, e.rate, 4);
    expect(s.amp.indexOf(Math.max(...s.amp)) * s.df).toBeCloseTo(12, 0);
  });
  it('A-weighting and tyre size match reference values', () => {
    expect(aWeighting(1000)).toBeCloseTo(0, 1);
    expect(aWeighting(100)).toBeCloseTo(-19.1, 1);
    expect(tyreCircumference('205/55 R16')).toBeCloseTo(1.925, 2);
    expect(tyreCircumference('abc')).toBeUndefined();
  });
  it('names engine and wheel orders', () => {
    expect(orderLabel(26.7, { crank: 13.33, firingOrder: 2 }, 0.5)).toBe('1x firing');
    expect(orderLabel(6.7, { crank: 13.33, firingOrder: 2 }, 0.3)).toBe('0.5x crank');
  });
});

describe('fault detection on simulated sounds', () => {
  for (const [id, c] of cases) {
    it(`ranks ${id} first`, () => {
      for (const seed of [1, 2, 3]) {
        const r = run(id === 'diesel-knock' ? 'healthy' : id, c, seed);
        expect(r.findings.map((x) => `${x.fault.id} ${x.score.toFixed(2)}`)[0], `seed ${seed}: ${r.findings.map((x) => `${x.fault.id} ${x.score.toFixed(2)}`)}`).toMatch(new RegExp(`^${id} `));
        expect(r.findings[0].score).toBeGreaterThanOrEqual(id === 'mounts' || id === 'diesel-knock' ? 0.2 : 0.4); // normal on many cars, so only a hint
      }
    });
  }

  it('works for 3, 5, 6 and 8 cylinders', () => {
    for (const cylinders of [3, 5, 6, 8]) {
      for (const id of ['misfire', 'rod-knock', 'valve-tick'] as const) expect(run(id, { ...base, cylinders }).findings[0]?.fault.id, `${id} ${cylinders}`).toBe(id);
    }
  });

  it('tolerates an inaccurate rev counter and speedometer', () => {
    expect(run('misfire', base, 1, { rpm: 830 }).rpm).toBeCloseTo(800, -1);
    expect(run('misfire', base, 1, { rpm: 830 }).findings[0].fault.id).toBe('misfire');
    expect(run('wheel-imbalance', road, 1, { speedKmh: 104 }).findings[0].fault.id).toBe('wheel-imbalance');
  });

  it('estimates idle speed when it is not given, and says so', () => {
    const r = run('healthy', base, 1, { rpm: undefined });
    expect(r.rpmSource).toBe('estimated');
    expect(r.rpm).toBeCloseTo(800, -1);
    expect(r.warnings.join()).toMatch(/estimated/);
    expect(run('noise', base, 1, { rpm: undefined }).rpm).toBeUndefined();
  });

  it('uses matching trouble codes as support, never on their own', () => {
    const plain = run('misfire', base);
    const with301 = run('misfire', base, 1, {}, ['P0301']);
    expect(with301.findings[0].evidence.join()).toMatch(/P0301/);
    expect(with301.findings[0].score).toBeGreaterThanOrEqual(plain.findings[0].score);
    expect(run('healthy', base, 1, {}, ['P0301']).findings.some((f) => f.fault.id === 'misfire')).toBe(false);
  });

  it('rejects unusable recordings and warns about clipping', () => {
    expect(() => analyze(new Float32Array(RATE), RATE, base)).toThrow(/too short/);
    expect(() => analyze(new Float32Array(RATE * 5), RATE, base)).toThrow(/silent/);
    const loud = synthesize('healthy', base, RATE).map((v) => Math.max(-1, Math.min(1, v * 4)));
    expect(analyze(loud, RATE, base).warnings.join()).toMatch(/clipped/);
  });

  it('has complete chart entries', () => {
    expect(new Set(CHART.map((r) => r.id)).size).toBe(CHART.length);
    for (const r of CHART) {
      expect(r.causes.length && r.checks.length, r.id).toBeGreaterThan(0);
      expect(cases.some(([id]) => id === r.id), r.id).toBe(true);
    }
  });
});
