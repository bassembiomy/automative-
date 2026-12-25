import { describe, expect, it } from 'vitest';
import { analyze, type Conditions } from './analyze';
import { BASE_CONDITIONS, synthesize } from './synth';

const RATE = 22050;
const base = BASE_CONDITIONS;
const road: Conditions = { ...base, situation: 'cruising', rpm: 2350, speedKmh: 100 };
const run = (kind: Parameters<typeof synthesize>[0], c: Conditions, seed = 1) => analyze(synthesize(kind, c, RATE, 8, seed), RATE, c);

/** Make a clean sound look like a phone recording: engine speed hunting by about 1 %, weak bass, extra noise. */
function degrade(x: Float32Array): Float32Array {
  const out = new Float32Array(x.length);
  let lp = 0;
  const k = (2 * Math.PI * 70) / RATE; // first-order high-pass at 70 Hz
  for (let i = 0; i < x.length; i++) {
    const p = i + RATE * 0.004 * Math.sin((2 * Math.PI * 0.4 * i) / RATE);
    const j = Math.min(x.length - 2, Math.max(0, Math.floor(p)));
    const v = x[j] + (x[j + 1] - x[j]) * (p - j);
    lp += k * (v - lp);
    out[i] = v - lp + 0.01 * Math.sin(i * i * 12.9898);
  }
  return out;
}

describe('robustness', () => {
  it.each([1, 2, 3])('stays quiet on healthy engines and plain noise (seed %i)', (seed) => {
    for (const c of [base, road, { ...road, drivetrain: 'rwd' as const }, { ...road, situation: 'turning' as const, speedKmh: 20 }, { ...base, cylinders: 3 }, { ...base, cylinders: 6 }]) {
      for (const kind of ['healthy', 'noise'] as const) {
        const bad = run(kind, c, seed).findings.filter((f) => f.score >= 0.4).map((f) => `${f.fault.id} ${f.score.toFixed(2)}`);
        expect(bad, `${kind} ${c.situation} ${c.cylinders} cyl`).toEqual([]);
      }
    }
  }, 20_000);

  it('still recognises the main engine faults in a degraded phone-like recording', () => {
    for (const id of ['misfire', 'rod-knock', 'valve-tick', 'belt-squeal', 'exhaust-leak'] as const) {
      const r = analyze(degrade(synthesize(id, base, RATE, 10)), RATE, base);
      expect(r.findings[0]?.fault.id, `${id}: ${r.findings.map((f) => `${f.fault.id} ${f.score.toFixed(2)}`)}`).toBe(id);
    }
    const h = analyze(degrade(synthesize('healthy', base, RATE, 10)), RATE, base);
    expect(h.findings.filter((f) => f.score >= 0.4)).toEqual([]);
  });
});
