import type { Format, MapDef } from './types';

export const linear = (bits: Format['bits'], factor = 1, offset = 0, o: { signed?: boolean; little?: boolean; scaled?: boolean } = {}): Format => ({
  bits, signed: !!o.signed, little: !!o.little, scaled: o.scaled ?? true,
  toPhys: (r) => r * factor + offset,
  toRaw: (p) => (p - offset) / factor,
});

export function readRaw(data: Uint8Array, at: number, f: Format): number {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (f.float) return v.getFloat32(at, f.little);
  if (f.bits === 8) return f.signed ? v.getInt8(at) : v.getUint8(at);
  if (f.bits === 16) return f.signed ? v.getInt16(at, f.little) : v.getUint16(at, f.little);
  return f.signed ? v.getInt32(at, f.little) : v.getUint32(at, f.little);
}

export function rawRange(f: Format): [number, number] {
  if (f.float) return [-3.4e38, 3.4e38];
  return f.signed ? [-(2 ** (f.bits - 1)), 2 ** (f.bits - 1) - 1] : [0, 2 ** f.bits - 1];
}

/** Write a raw value, rounded and limited to the storage range. Returns the value written. */
export function writeRaw(data: Uint8Array, at: number, f: Format, raw: number): number {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const [lo, hi] = rawRange(f);
  const r = f.float ? raw : Math.min(hi, Math.max(lo, Math.round(raw)));
  if (f.float) v.setFloat32(at, r, f.little);
  else if (f.bits === 8) v.setUint8(at, r & 0xff);
  else if (f.bits === 16) v.setUint16(at, r & 0xffff, f.little);
  else v.setUint32(at, r >>> 0, f.little);
  return r;
}

export const cellAddress = (m: MapDef, row: number, col: number): number => m.address + row * m.rowStep + col * m.colStep;

export function fits(m: MapDef, size: number): boolean {
  const last = cellAddress(m, m.rows - 1, m.cols - 1) + m.format.bits / 8;
  return m.rows > 0 && m.cols > 0 && m.address >= 0 && last <= size;
}

export function readMap(data: Uint8Array, m: MapDef): number[][] {
  return Array.from({ length: m.rows }, (_, r) => Array.from({ length: m.cols }, (_, c) => m.format.toPhys(readRaw(data, cellAddress(m, r, c), m.format))));
}

export interface CellEdit { row: number; col: number; value: number }

/** Copy of the file with some cells of one map changed (physical values). */
export function editMap(data: Uint8Array, m: MapDef, edits: CellEdit[]): Uint8Array {
  const out = data.slice();
  for (const e of edits) {
    if (!Number.isFinite(e.value) || e.row < 0 || e.col < 0 || e.row >= m.rows || e.col >= m.cols) continue;
    writeRaw(out, cellAddress(m, e.row, e.col), m.format, m.format.toRaw(e.value));
  }
  return out;
}

export interface MapChange { map: MapDef; cells: number; minPct: number; maxPct: number; minDelta: number; maxDelta: number }

export function compareMaps(before: Uint8Array, after: Uint8Array, maps: MapDef[]): MapChange[] {
  const out: MapChange[] = [];
  for (const map of maps) {
    const a = readMap(before, map).flat();
    const b = readMap(after, map).flat();
    const d = a.map((v, i) => b[i] - v);
    const idx = d.flatMap((v, i) => (v !== 0 ? [i] : []));
    if (!idx.length) continue;
    const pct = idx.filter((i) => a[i] !== 0).map((i) => (d[i] / Math.abs(a[i])) * 100);
    out.push({ map, cells: idx.length, minPct: Math.min(0, ...pct), maxPct: Math.max(0, ...pct), minDelta: Math.min(...idx.map((i) => d[i])), maxDelta: Math.max(...idx.map((i) => d[i])) });
  }
  return out;
}

export const changedBytes = (a: Uint8Array, b: Uint8Array): number => a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
