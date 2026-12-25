import { crc32, detectChecksum } from './checksum';
import { changedBytes, compareMaps } from './maps';
import { ROLE_LABELS, type MapDef } from './types';

export interface Project {
  name: string;
  original: Uint8Array;
  data: Uint8Array;
  undo: Uint8Array[];
  redo: Uint8Array[];
  maps: MapDef[];
  definition?: string;
  simulated?: boolean;
}

export const MAX_FILE = 16 * 1024 * 1024;

export const newProject = (name: string, original: Uint8Array): Project => ({ name, original, data: original, undo: [], redo: [], maps: [] });

export function change(p: Project, data: Uint8Array): Project {
  // Large files: keep the history within about 200 MB.
  const depth = Math.max(5, Math.min(50, Math.floor(200e6 / data.length)));
  return { ...p, data, undo: [...p.undo, p.data].slice(-depth), redo: [] };
}
export const undo = (p: Project): Project => (p.undo.length ? { ...p, data: p.undo[p.undo.length - 1], undo: p.undo.slice(0, -1), redo: [...p.redo, p.data] } : p);
export const redo = (p: Project): Project => (p.redo.length ? { ...p, data: p.redo[p.redo.length - 1], redo: p.redo.slice(0, -1), undo: [...p.undo, p.data] } : p);

/** File to save: with a corrected checksum when the original has a verified one. */
export function exportFile(p: Project): { data: Uint8Array; checksum?: string } {
  const c = detectChecksum(p.original);
  return c ? { data: c.fix(p.data), checksum: c.name } : { data: p.data };
}

const hex = (n: number) => n.toString(16).toUpperCase().padStart(8, '0');

export function report(p: Project, notes: string[] = []): string {
  const out = exportFile(p);
  const signed = (v: number, d: number) => `${v > 0 ? '+' : ''}${v.toFixed(d)}`;
  return [
    'AutoScan tuning report', new Date().toISOString(), '',
    `File: ${p.name} (${p.original.length} bytes)`,
    `CRC-32 original: ${hex(crc32(p.original))}`, `CRC-32 modified: ${hex(crc32(out.data))}`,
    `Changed bytes: ${changedBytes(p.original, out.data)}`,
    out.checksum ? `Checksum: ${out.checksum}, corrected` : 'Checksum: NOT corrected. The flashing tool must correct the checksums before writing.',
    ...(p.definition ? [`Definition: ${p.definition}`] : []), ...notes, '', 'Changed maps:',
    ...compareMaps(p.original, p.data, p.maps).map((c) => `- ${c.map.title} [${ROLE_LABELS[c.map.role]}] at 0x${c.map.address.toString(16).toUpperCase()}: ${c.cells} cells, ${signed(c.minDelta, 2)} to ${signed(c.maxDelta, 2)} ${c.map.unit} (${signed(c.minPct, 1)} % to ${signed(c.maxPct, 1)} %)`),
    '', 'Keep the original file. Write only with a professional tool, a stable 13 V or higher supply, and check on a dynamometer with knock, exhaust temperature and mixture monitoring.', '',
  ].join('\n');
}
