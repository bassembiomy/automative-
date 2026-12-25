import { describe, expect, it } from 'vitest';
import { allEntries } from '../data/dtc';
import { SIM_VEHICLES } from '../obd/transport/simulatorVehicles';
import { findCauses, type Snapshot } from './rules';

const snap = (codes: string[], o: Partial<Snapshot> = {}): Snapshot => ({ codes, freeze: {}, live: {}, ...o });
const ids = (codes: string[], o?: Partial<Snapshot>) => findCauses(snap(codes, o)).map((c) => c.id);

describe('root causes', () => {
  it('puts the cause before its consequence', () => {
    const r = findCauses(snap(['P0420', 'P0171', 'P0301']));
    expect(r.map((c) => c.id)).toEqual(['lean', 'misfire', 'cat']);
    expect(r[2].consequence).toBe(true);
    expect(r[1].title).toMatch(/cylinder 1/);
  });
  it('treats a low boost leak as the reason for a lean mixture', () => {
    const r = findCauses(snap(['P0171', 'P0299'], { freeze: { 0x0b: 118, 0x04: 71 } }));
    expect(r[0].id).toBe('boost');
    expect(r[0].explains).toContain('P0171');
    expect(r[0].evidence.join()).toMatch(/118 kPa/);
    expect(r[1].consequence).toBe(true);
  });
  it('starts with supply and bus faults and warns about oil pressure', () => {
    expect(ids(['P0420', 'U0100', 'U0121', 'P0562'])[0]).toMatch(/supply|bus/);
    expect(findCauses(snap(['P0524']))[0].stop).toBe(true);
  });
  it('explains every code of every simulated car and of the whole database', () => {
    for (const v of SIM_VEHICLES) {
      const codes = [...v.stored, ...v.pending].map((d) => d.code);
      const r = findCauses(snap(codes, { make: v.make, freeze: v.freeze?.values ?? {} }));
      expect(codes.every((c) => r.some((x) => x.explains.includes(c))), v.id).toBe(true);
      expect(r.some((x) => !x.consequence), v.id).toBe(true);
    }
    for (const e of allEntries) {
      const r = findCauses(snap([e.code], { make: e.makes?.[0] }));
      expect(r.length > 0 && r.every((x) => x.checks.length > 0 && x.fix), e.code).toBe(true);
    }
  });
  it('returns nothing without codes', () => expect(ids([])).toEqual([]));
});
