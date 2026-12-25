import { describe, expect, it } from 'vitest';
import { bmep, CYLINDERS, planTune, rpmWeight, type EngineProfile } from './autotune';
import { detectChecksum } from './checksum';
import { demoCalibration } from './demo';
import { compile, invert } from './expression';
import { findMaps } from './finder';
import { changedBytes, compareMaps, editMap, linear, readMap } from './maps';
import { roleOf } from './roles';
import type { MapDef } from './types';
import { parseXdf } from './xdf';

const { data, maps } = demoCalibration();
const by = (role: string) => maps.find((m) => m.role === role)!;
const engine: EngineProfile = { kind: 'turbo', cylinders: 4, displacement: 1.4, torque: 200, power: 90, octane: 98 };

describe('map access', () => {
  it('changes only the chosen cell and leaves the original alone', () => {
    const m = by('boostTarget');
    const copy = data.slice();
    const out = editMap(data, m, [{ row: 7, col: 5, value: 1700 }, { row: 99, col: 0, value: 1 }, { row: 0, col: 0, value: NaN }]);
    expect(readMap(out, m)[7][5]).toBe(1700);
    expect(changedBytes(data, out)).toBeLessThanOrEqual(2);
    expect(data).toEqual(copy);
    expect(compareMaps(data, out, maps)).toHaveLength(1);
  });

  it('limits values to the storage range instead of wrapping around', () => {
    const m = by('boostTarget');
    expect(readMap(editMap(data, m, [{ row: 0, col: 0, value: 1e6 }]), m)[0][0]).toBe(65535);
    expect(readMap(editMap(data, m, [{ row: 0, col: 0, value: -5 }]), m)[0][0]).toBe(0);
  });
});

describe('formulas', () => {
  it('evaluates and inverts linear and reciprocal formulas', () => {
    const f = compile('(X*0.75) - 48');
    expect(f(100)).toBe(27);
    expect(invert(f, 0, 255)(27)).toBeCloseTo(100);
    const g = compile('14.7/(X/128)');
    expect(invert(g, 0, 255)(g(140))).toBeCloseTo(140, 3);
    expect(compile('2-3-4')(0)).toBe(-5);
  });
  it('rejects code and formulas without an inverse', () => {
    for (const t of ['alert(1)', 'X+Y', '', '2*(X', 'CELL(1)']) expect(() => compile(t), t).toThrow();
    expect(() => invert(compile('(X-10)*(X-10)'), 0, 255)).toThrow();
  });
});

describe('definition files', () => {
  const xdf = (extra = '') => `<?xml version="1.0"?><XDFFORMAT version="1.60"><XDFHEADER><deftitle>Test ECU</deftitle><BASEOFFSET offset="4096" subtract="0"/>
    <DEFAULTS datasizeinbits="16" signed="0" lsbfirst="0" float="0"/><CATEGORY index="0x0" name="Boost"/><CATEGORY index="0x1" name="EGR"/></XDFHEADER>
    <XDFTABLE uniqueid="0x1"><title>Boost pressure target</title><CATEGORYMEM index="0" category="1"/>
      <XDFAXIS id="x"><EMBEDDEDDATA mmedaddress="0x1014" mmedelementsizebits="16"/><units>rpm</units><indexcount>12</indexcount><MATH equation="X"><VAR id="X"/></MATH></XDFAXIS>
      <XDFAXIS id="y"><units>%</units><indexcount>8</indexcount><LABEL index="0" value="10"/><LABEL index="7" value="100"/><MATH equation="X"/></XDFAXIS>
      <XDFAXIS id="z"><EMBEDDEDDATA mmedaddress="0x102C" mmedelementsizebits="16" mmedrowcount="8" mmedcolcount="12" mmedmajorstridebits="0" mmedminorstridebits="0"/><units>bar</units><MATH equation="X/1000"><VAR id="X"/></MATH></XDFAXIS></XDFTABLE>
    <XDFTABLE uniqueid="0x2"><title>Valve map</title><CATEGORYMEM index="0" category="2"/><XDFAXIS id="z"><EMBEDDEDDATA mmedaddress="0x1000" mmedrowcount="2" mmedcolcount="2"/></XDFAXIS></XDFTABLE>${extra}</XDFFORMAT>`;

  it('reads addresses, base offset, axes, scaling and purpose', () => {
    const r = parseXdf(xdf('<XDFCONSTANT><title>Too far</title><EMBEDDEDDATA mmedaddress="0xFFFFFF"/></XDFCONSTANT>'), data);
    expect(r.name).toBe('Test ECU');
    const [m, valve] = r.maps;
    expect(m.role).toBe('boostTarget');
    expect(m.address).toBe(by('boostTarget').address);
    expect(m.x.values).toEqual(by('boostTarget').x.values);
    expect(m.y.values[7]).toBe(100);
    expect(readMap(data, m)[7][5]).toBeCloseTo(readMap(data, by('boostTarget'))[7][5] / 1000);
    expect(valve.role).toBe('protected');
    expect(r.skipped).toEqual([{ title: 'Too far', reason: expect.stringMatching(/outside the file/) }]);
  });

  it('explains files it cannot use', () => {
    expect(() => parseXdf('hello', data)).toThrow(/not a readable XDF/);
    expect(() => parseXdf(xdf(), new Uint8Array(64))).toThrow(/outside the file/);
  });
});

describe('map purpose from the name', () => {
  it('knows common names and protects emission and safety maps', () => {
    expect(roleOf('Torque limiter gear 1')).toBe('torqueLimit');
    expect(roleOf('KFZW_1')).toBe('ignition');
    expect(roleOf('Smoke limitation by MAF')).toBe('smokeLimit');
    expect(roleOf('LDRXN')).toBe('boostTarget');
    for (const t of ['EGR hysteresis', 'DTC enable P0420', 'DPF regeneration torque limiter', 'Boost fault threshold']) expect(roleOf(t), t).toBe('protected');
  });
});

describe('map finder', () => {
  it('finds the tables of the demo file without a definition and few others', () => {
    const f = findMaps(data);
    const hit = maps.filter((m) => f.some((x) => x.address === m.address && x.rows === m.rows && x.cols === m.cols));
    expect(hit.length).toBeGreaterThanOrEqual(5); // the nearly constant lambda table may be missed
    expect(f.length).toBeLessThanOrEqual(maps.length + 2);
    expect(f.every((x) => x.role === 'other' && !x.format.scaled)).toBe(true);
  });
});

describe('checksum', () => {
  it('recognises and corrects a verified checksum, and stays silent otherwise', () => {
    const c = detectChecksum(data)!;
    expect(c.name).toBe('CRC-32');
    const edited = editMap(data, by('boostTarget'), [{ row: 1, col: 1, value: 1234 }]);
    expect(detectChecksum(edited)).toBeUndefined();
    expect(detectChecksum(c.fix(edited))?.name).toBe('CRC-32');
  });
});

describe('automatic tune', () => {
  it('raises the right maps under load only and never touches protected ones', () => {
    const p = planTune(data, maps, engine, 'stage1');
    expect(p.blockers).toEqual([]);
    expect(p.ok).toBe(true);
    const ch = compareMaps(data, p.data!, maps);
    expect(ch.map((c) => c.map.role).sort()).toEqual(['boostLimit', 'boostTarget', 'lambda', 'torqueLimit', 'torqueRequest']);
    expect(Math.max(...ch.map((c) => c.maxPct))).toBeLessThanOrEqual(18.1);
    const a = readMap(data, by('boostTarget'));
    const b = readMap(p.data!, by('boostTarget'));
    expect(b[0]).toEqual(a[0]); // lowest load
    expect(b.map((r) => r[0])).toEqual(a.map((r) => r[0])); // idle speed
    expect(b[7][5]).toBeGreaterThan(a[7][5] * 1.1);
    // the target must stay below the limiter
    const lim = readMap(p.data!, by('boostLimit'));
    b.forEach((r, i) => r.forEach((v, c) => { if (a[i][c] < readMap(data, by('boostLimit'))[i][c]) expect(v).toBeLessThan(lim[i][c]); }));
    expect(detectChecksum(data)).toBeDefined();
  });

  it('scales with the load per cylinder, from 2 to 16 cylinders', () => {
    for (const cylinders of CYLINDERS) {
      const same = planTune(data, maps, { ...engine, cylinders, displacement: 0.35 * cylinders, torque: 50 * cylinders, power: 22 * cylinders }, 'stage1');
      expect(same.gain, `${cylinders}`).toBeCloseTo(0.18);
      expect(same.after.bmep).toBeLessThanOrEqual(24);
    }
    const hot = planTune(data, maps, { ...engine, cylinders: 8, displacement: 4, torque: 700, power: 330 }, 'stage1');
    expect(hot.gain).toBeCloseTo(24 / bmep(700, 4) - 1);
    expect(hot.limitedBy).toMatch(/pressure/);
  });

  it('respects fuel, gearbox and factory limits', () => {
    expect(planTune(data, maps, { ...engine, octane: 95 }, 'stage1').limitedBy).toMatch(/octane/);
    expect(planTune(data, maps, { ...engine, gearboxTorque: 210 }, 'stage1').gain).toBeCloseTo(0.05);
    expect(planTune(data, maps, { ...engine, gearboxTorque: 190 }, 'stage1').blockers.join()).toMatch(/safe limit/);
  });

  it('refuses with faults, missing maps, bad data or full storage', () => {
    expect(planTune(data, maps, engine, 'mild', ['P0302', 'P0171']).blockers.join()).toMatch(/P0302, P0171/);
    expect(planTune(data, maps, engine, 'mild', ['B1234', 'U0100']).ok).toBe(true);
    expect(planTune(data, maps.filter((m) => m.role !== 'boostTarget'), engine, 'mild').blockers.join()).toMatch(/boost target/);
    expect(planTune(data, maps, { ...engine, kind: 'diesel' }, 'mild').blockers.join()).toMatch(/injection quantity/);
    expect(planTune(data, maps, { ...engine, torque: 0 }, 'mild').ok).toBe(false);
    expect(planTune(data, maps, { ...engine, cylinders: 12 }, 'mild').blockers.join()).toMatch(/per cylinder/);
    const tight: MapDef = { ...by('boostTarget'), format: linear(8), colStep: 1, rowStep: 12 };
    const full = data.slice().fill(250, tight.address, tight.address + 96);
    const p = planTune(full, [tight, ...maps.filter((m) => m.role !== 'boostTarget')], engine, 'stage1');
    expect(p.ok).toBe(false);
    expect(p.data).toBeUndefined();
    expect(p.blockers.join()).toMatch(/cannot hold/);
  });

  it('leaves idle alone and fades out before the limiter', () => {
    expect(rpmWeight(850, 6200)).toBe(0);
    expect(rpmWeight(3000, 6200)).toBe(1);
    expect(rpmWeight(6200, 6200)).toBeCloseTo(0.4);
  });
});
