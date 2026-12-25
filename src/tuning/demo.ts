import { crc32 } from './checksum';
import { linear, writeRaw } from './maps';
import { roleOf } from './roles';
import type { Axis, MapDef } from './types';

const RPM = [800, 1200, 1600, 2000, 2500, 3000, 3500, 4000, 4500, 5000, 5500, 6200];
const LOAD = [10, 20, 30, 40, 55, 70, 85, 100];
let cache: { data: Uint8Array; maps: MapDef[] } | undefined;

/** Invented calibration file of a small turbo petrol engine for trying the studio. It belongs to no real car. */
export function demoCalibration(): { data: Uint8Array; maps: MapDef[] } {
  if (cache) return cache;
  const data = new Uint8Array(32768);
  let s = 7;
  for (let i = 0; i < data.length; i++) data[i] = (s = (s * 1103515245 + 12345) >>> 0) >>> 24; // code-like filling
  const maps: MapDef[] = [];
  const u16 = linear(16);
  const bell = (rpm: number) => Math.max(0.55, 1 - ((rpm - 3000) / 5200) ** 2);
  const put = (at: number, title: string, unit: string, factor: number, offset: number, load: number[], loadUnit: string, f: (rpm: number, load: number) => number) => {
    writeRaw(data, at, u16, load.length);
    writeRaw(data, at + 2, u16, RPM.length);
    load.forEach((v, i) => writeRaw(data, at + 4 + 2 * i, u16, v));
    RPM.forEach((v, i) => writeRaw(data, at + 4 + 2 * (load.length + i), u16, v));
    const address = at + 4 + 2 * (load.length + RPM.length);
    const format = linear(16, factor, offset);
    load.forEach((l, r) => RPM.forEach((n, c) => writeRaw(data, address + 2 * (r * RPM.length + c), format, format.toRaw(f(n, l)))));
    const x: Axis = { label: 'Engine speed', unit: 'rpm', values: RPM };
    const y: Axis = { label: loadUnit === '%' ? 'Load' : 'Gear', unit: loadUnit, values: load };
    maps.push({ id: `d${at}`, title, role: roleOf(title), address, rows: load.length, cols: RPM.length, colStep: 2, rowStep: 2 * RPM.length, format, unit, x, y, source: 'demo' });
  };
  put(0x2000, 'Boost target (absolute)', 'mbar', 1, 0, LOAD, '%', (n, l) => 1000 + 900 * bell(n) * Math.max(0, (l - 25) / 75));
  put(0x2400, 'Boost limiter', 'mbar', 1, 0, LOAD, '%', (n) => 1250 + 850 * bell(n));
  put(0x2800, 'Torque limiter', 'Nm', 0.1, 0, [1, 2, 3, 4, 5, 6], '', (n, g) => (g < 2 ? 210 : 260) * bell(n) + 5);
  put(0x2c00, 'Driver torque request', 'Nm', 0.1, 0, LOAD, '%', (n, l) => 255 * bell(n) * (l / 100) ** 0.8);
  put(0x3000, 'Ignition timing', '° before TDC', 0.1, -40, LOAD, '%', (n, l) => 14 + 20 * Math.min(1, n / 4000) - 0.16 * l);
  put(0x3400, 'Lambda target', 'lambda', 0.001, 0, LOAD, '%', (n, l) => (l < 70 ? 1 : 1 - 0.004 * (l - 70) - 0.00001 * Math.max(0, n - 4000)));
  put(0x3800, 'EGR valve position', '%', 0.1, 0, LOAD, '%', (n, l) => Math.max(0, 30 - 0.3 * l) * bell(n));
  new DataView(data.buffer).setUint32(data.length - 4, crc32(data.subarray(0, data.length - 4)));
  cache = { data, maps };
  return cache;
}
