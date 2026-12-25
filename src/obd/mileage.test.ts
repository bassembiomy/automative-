import { describe, expect, it } from 'vitest';
import { DiagnosticService } from './service';
import { SimulatorTransport } from './transport/SimulatorTransport';
import { assessMileage } from './odometer';
import { demoCalibration } from '../tuning/demo';

const connect = async (id: string) => {
  const s = new DiagnosticService(new SimulatorTransport(id, { latencyMs: [0, 0] }), { resetDelayMs: 0 });
  await s.connect();
  return s;
};

describe('mileage', () => {
  it('reads the cluster values, VINs per module and restores normal addressing', async () => {
    const s = await connect('golf-2012');
    const d = await s.readMileage('Volkswagen');
    expect(d.readings).toEqual([expect.objectContaining({ km: 187420, basis: 'community' })]);
    expect(d.vins.find((v) => v.module.startsWith('ABS'))?.vin).toBe('WVWZZZ1KZBW654321');
    expect((await s.readAllCodes()).stored).toHaveLength(3);
    const f = assessMileage(98000, d, []);
    expect(f.some((x) => x.level === 'check' && /89,420 km more/.test(x.text))).toBe(true);
    expect(f.some((x) => /another VIN/.test(x.text))).toBe(true);
  });
  it('decodes the Hyundai layout and the standard value', async () => {
    expect((await (await connect('elantra-2015')).readMileage('Hyundai')).readings[0].km).toBe(142380);
    expect((await (await connect('mgzs-2021')).readMileage('MG')).readings).toEqual([expect.objectContaining({ km: 61250.4, basis: 'standard' })]);
  });
  it('gives no value on cars that offer none', async () => {
    expect((await (await connect('sorento-2006')).readMileage('Kia')).readings).toEqual([]);
  });
  it('finds contradictions in records and counters', () => {
    const none = { readings: [], vins: [] };
    expect(assessMileage(90000, none, [{ date: '2022-01-01', km: 120000 }, { date: '2024-01-01', km: 85000 }]).filter((x) => x.level === 'alert')).toHaveLength(2);
    expect(assessMileage(5000, { ...none, sinceClear: 30000 }, [])[0].level).toBe('alert');
    expect(assessMileage(100000, { ...none, engineHours: 2500 }, [])[0].level).toBe('info');
    expect(assessMileage(30000, { ...none, engineHours: 9000 }, [])[0].level).toBe('check');
    expect(assessMileage(undefined, null, [])).toEqual([]);
  });
});

describe('engine computer', () => {
  it('reads identification', async () => {
    const id = await (await connect('golf-2012')).readEcuIdentity();
    expect(id.map((x) => x.label).join()).toMatch(/Calibration ID.*Calibration verification.*Software number/);
    expect(id.find((x) => /verification/.test(x.label))?.value).toBe('5A17C32E');
  });
  it('reads open memory exactly and explains a locked one', async () => {
    const s = await connect('golf-2012');
    const seen: number[] = [];
    const mem = await s.readMemory(0x2000, 1000, (n) => seen.push(n));
    expect(mem).toEqual(demoCalibration().data.slice(0x2000, 0x2000 + 1000));
    expect(seen.at(-1)).toBe(1000);
    await expect((await connect('civic-2010')).readMemory(0, 256)).rejects.toThrow(/security access denied/);
  });
  it('can be cancelled', async () => {
    const s = await connect('golf-2012');
    const c = new AbortController();
    await expect(s.readMemory(0, 4096, () => c.abort(), c.signal)).rejects.toThrow(/cancelled/);
    expect((await s.readAllCodes()).stored).toHaveLength(3);
  });
});

describe('BMW extended addressing', () => {
  it('scans the modules behind 6F1 and returns to standard addressing', async () => {
    const s = await connect('320i-2018');
    const r = await s.scanModules('BMW');
    const dsc = r.find((m) => m.module.target === '29')!;
    expect(dsc.status).toBe('ok');
    expect(dsc.dtcs.map((d) => `${d.code}-${d.failureType}`)).toEqual(['C0040-13', 'C0035-64']);
    expect(r.find((m) => m.module.target === '60')!.status).toBe('ok');
    expect(r.find((m) => m.module.target === '18')!.status).toBe('no-response');
    expect(await s.clearModule(dsc.module)).toEqual({ ok: true });
    expect((await s.readAllCodes()).stored).toHaveLength(2);
    expect((await s.scanModules('BMW')).find((m) => m.module.tx === '7E0')!.dtcs.length).toBeGreaterThan(0);
  });
});
