import { compile, invert } from './expression';
import { fits, linear, rawRange, readRaw } from './maps';
import { roleOf } from './roles';
import type { Axis, Format, MapDef } from './types';

const num = (v: string | null | undefined, fallback = 0): number => {
  if (v === null || v === undefined || v.trim() === '') return fallback;
  const n = Number(v.trim());
  return Number.isFinite(n) ? n : fallback;
};
const text = (e: Element | null | undefined, tag: string) => Array.from(e?.children ?? []).find((c) => c.tagName === tag)?.textContent?.trim() ?? '';
const child = (e: Element, tag: string) => Array.from(e.children).find((c) => c.tagName === tag);

export interface XdfResult {
  name: string;
  maps: MapDef[];
  /** entries that could not be used, with the reason */
  skipped: { title: string; reason: string }[];
}

/** Read a TunerPro definition file (XDF, XML form) for a given binary. */
export function parseXdf(xml: string, data: Uint8Array): XdfResult {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const root = doc.documentElement;
  if (doc.getElementsByTagName('parsererror').length || root.tagName !== 'XDFFORMAT') throw new Error('This is not a readable XDF definition file. Old text-format or encrypted files must be saved again in TunerPro.');
  const header = child(root, 'XDFHEADER');
  const base = header && child(header, 'BASEOFFSET');
  const offset = base ? num(base.getAttribute('offset')) * (num(base.getAttribute('subtract')) ? -1 : 1) : num(text(header, 'baseoffset'));
  const defaults = header && child(header, 'DEFAULTS');
  const categories = new Map(Array.from(header?.children ?? []).filter((c) => c.tagName === 'CATEGORY').map((c) => [num(c.getAttribute('index')), c.getAttribute('name') ?? '']));

  const formatOf = (e: Element, axis: Element): Format => {
    const flagsText = e.getAttribute('mmedtypeflags');
    const flags = num(flagsText);
    const bits = num(e.getAttribute('mmedelementsizebits'), num(defaults?.getAttribute('datasizeinbits'), 8));
    if (bits !== 8 && bits !== 16 && bits !== 32) throw new Error(`${bits}-bit values are not supported`);
    const signed = flagsText === null ? !!num(defaults?.getAttribute('signed')) : !!(flags & 1);
    const little = flagsText === null ? !!num(defaults?.getAttribute('lsbfirst')) : !!(flags & 2);
    const f: Format = { ...linear(bits, 1, 0, { signed, little }), float: !!(flags & 0x10000) };
    const eq = child(axis, 'MATH')?.getAttribute('equation');
    if (eq) {
      f.toPhys = compile(eq);
      const [lo, hi] = f.float ? [-1e6, 1e6] : rawRange(f);
      f.toRaw = invert(f.toPhys, lo, hi);
    }
    return f;
  };
  const axisOf = (table: Element, id: string, count: number): Axis => {
    const e = Array.from(table.children).find((c) => c.tagName === 'XDFAXIS' && c.getAttribute('id') === id);
    const unit = text(e, 'units');
    const plain = { label: unit || id.toUpperCase(), unit, values: Array.from({ length: count }, (_, i) => i + 1) };
    if (!e) return plain;
    const emb = child(e, 'EMBEDDEDDATA');
    if (emb?.hasAttribute('mmedaddress')) {
      const f = formatOf(emb, e);
      const at = num(emb.getAttribute('mmedaddress')) + offset;
      const step = num(emb.getAttribute('mmedmajorstridebits')) > 0 ? num(emb.getAttribute('mmedmajorstridebits')) / 8 : f.bits / 8;
      if (at < 0 || at + (count - 1) * step + f.bits / 8 > data.length) throw new Error('its axis lies outside the file');
      return { ...plain, values: plain.values.map((_, i) => f.toPhys(readRaw(data, at + i * step, f))) };
    }
    const labels = Array.from(e.children).filter((c) => c.tagName === 'LABEL');
    const values = [...plain.values];
    for (const l of labels) {
      const i = num(l.getAttribute('index'), -1);
      const v = Number(l.getAttribute('value'));
      if (i >= 0 && i < count && Number.isFinite(v)) values[i] = v;
    }
    return { ...plain, values };
  };

  const maps: MapDef[] = [];
  const skipped: XdfResult['skipped'] = [];
  Array.from(root.children).forEach((e, n) => {
    if (e.tagName !== 'XDFTABLE' && e.tagName !== 'XDFCONSTANT') return;
    const title = text(e, 'title') || `Map ${n}`;
    try {
      const z = e.tagName === 'XDFTABLE' ? Array.from(e.children).find((c) => c.tagName === 'XDFAXIS' && c.getAttribute('id') === 'z') : e;
      const emb = z && child(z, 'EMBEDDEDDATA');
      if (!z || !emb?.hasAttribute('mmedaddress')) throw new Error('it has no address');
      const format = formatOf(emb, z);
      const rows = Math.max(1, num(emb.getAttribute('mmedrowcount'), 1));
      const cols = Math.max(1, num(emb.getAttribute('mmedcolcount'), 1));
      if (rows * cols > 4096) throw new Error('it is too large');
      const size = format.bits / 8;
      const columnMajor = !!(num(emb.getAttribute('mmedtypeflags')) & 4);
      const minor = num(emb.getAttribute('mmedminorstridebits'));
      const major = num(emb.getAttribute('mmedmajorstridebits'));
      const inner = minor > 0 ? minor / 8 : size;
      const outer = major > 0 ? major / 8 : inner * (columnMajor ? rows : cols);
      const cat = Array.from(e.children).filter((c) => c.tagName === 'CATEGORYMEM').map((c) => categories.get(num(c.getAttribute('category')) - 1) ?? '').join(' ');
      const map: MapDef = {
        id: `x${n}`, title, description: text(e, 'description'), role: roleOf(title, cat), address: num(emb.getAttribute('mmedaddress')) + offset, rows, cols,
        colStep: columnMajor ? outer : inner, rowStep: columnMajor ? inner : outer, format, unit: text(z, 'units'),
        x: axisOf(e, 'x', cols), y: axisOf(e, 'y', rows), source: 'definition',
      };
      if (!fits(map, data.length)) throw new Error('it lies outside the file: the definition does not belong to this file');
      maps.push(map);
    } catch (err) {
      skipped.push({ title, reason: err instanceof Error ? err.message : String(err) });
    }
  });
  if (!maps.length) throw new Error(skipped.length ? `No map could be used. First problem: "${skipped[0].title}": ${skipped[0].reason}.` : 'The definition file contains no maps.');
  return { name: text(header, 'deftitle') || 'Definition file', maps, skipped };
}
