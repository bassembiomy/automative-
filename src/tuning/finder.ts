import { linear } from './maps';
import type { Axis, MapDef } from './types';

const MIN = 5;
const MAX = 32;

/**
 * Look for maps without a definition file: two rising axes (optionally after their two lengths, as Bosch stores them)
 * followed by a smooth table. The meaning and scaling stay unknown, so results are only candidates.
 */
export function findMaps(data: Uint8Array, limit = 200): MapDef[] {
  const found: { map: MapDef; score: number; end: number }[] = [];
  for (const little of [false, true]) {
    const n = data.length >> 1;
    const w = new Uint16Array(n);
    for (let i = 0; i < n; i++) w[i] = little ? data[2 * i] | (data[2 * i + 1] << 8) : (data[2 * i] << 8) | data[2 * i + 1];
    // rise[i]: how many values from i on are strictly rising
    const rise = new Uint16Array(n + 1);
    for (let i = n - 1; i >= 0; i--) rise[i] = i + 1 < n && w[i + 1] > w[i] ? Math.min(MAX + 1, rise[i + 1] + 1) : 1;
    for (let i = 0; i + 2 < n; i++) {
      const a = w[i];
      const b = w[i + 1];
      if (a < MIN || a > MAX || b < MIN || b > MAX || i + 2 + a + b + a * b > n) continue;
      if (rise[i + 2] < a || rise[i + 2 + a] < b) continue;
      // First axis = rows, second = columns (or the other way round: keep the smoother reading).
      const at = i + 2 + a + b;
      const s1 = smoothness(w, at, a, b);
      const s2 = smoothness(w, at, b, a);
      const flip = s2 > s1;
      const score = Math.max(s1, s2);
      if (score < 0.75) continue;
      const first = Array.from(w.subarray(i + 2, i + 2 + a));
      const second = Array.from(w.subarray(i + 2 + a, at));
      const [rows, cols, y, x] = flip ? [b, a, second, first] : [a, b, first, second];
      found.push({
        score, end: (at + a * b) * 2,
        map: {
          id: `f${little ? 'l' : 'b'}${i * 2}`, title: `Candidate ${rows} x ${cols} at 0x${(at * 2).toString(16).toUpperCase()}`, role: 'other', address: at * 2, rows, cols,
          colStep: 2, rowStep: cols * 2, format: linear(16, 1, 0, { little, scaled: false }), unit: 'raw', x: axis(x), y: axis(y), source: 'finder',
        },
      });
    }
  }
  found.sort((p, q) => q.score - p.score);
  const kept: typeof found = [];
  for (const f of found) {
    if (kept.length >= limit) break;
    if (!kept.some((k) => f.map.address < k.end && k.map.address < f.end)) kept.push(f);
  }
  return kept.map((k) => k.map).sort((p, q) => p.address - q.address);
}

/** 0..1: small steps between neighbours in both directions compared with the range of the table. */
function smoothness(w: Uint16Array, at: number, rows: number, cols: number): number {
  let lo = Infinity;
  let hi = -Infinity;
  let sum = 0;
  let cnt = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = w[at + r * cols + c];
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
      if (c) { sum += Math.abs(v - w[at + r * cols + c - 1]); cnt++; }
      if (r) { sum += Math.abs(v - w[at + (r - 1) * cols + c]); cnt++; }
    }
  }
  return hi - lo < 8 ? 0 : 1 - sum / cnt / (hi - lo) / 0.4;
}

function axis(raw: number[]): Axis {
  const top = raw[raw.length - 1];
  for (const f of [1, 0.25, 0.5]) {
    if (top * f >= 3500 && top * f <= 9000 && raw[0] * f <= 1600 && raw[0] > 0) return { label: `Probably engine speed`, unit: 'rpm', values: raw.map((v) => v * f) };
  }
  return { label: 'Unknown axis', unit: 'raw', values: raw };
}
