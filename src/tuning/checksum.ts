export interface Checksum {
  name: string;
  /** address of the stored value */
  at: number;
  fix: (data: Uint8Array) => Uint8Array;
}

let table: Uint32Array | undefined;
export function crc32(data: Uint8Array): number {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  let c = 0xffffffff;
  for (const b of data) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const sum = (d: Uint8Array, bytes: 1 | 2 | 4, little: boolean) => {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  let s = 0;
  for (let i = 0; i + bytes <= d.length; i += bytes) s = (s + (bytes === 1 ? d[i] : bytes === 2 ? v.getUint16(i, little) : v.getUint32(i, little))) >>> 0;
  return s;
};

/**
 * Recognise a simple checksum at the end of the file by testing it on the unmodified data. Engine computers mostly use
 * several manufacturer-specific checksums; when none matches here, the flashing tool has to correct them.
 */
export function detectChecksum(data: Uint8Array): Checksum | undefined {
  if (data.length < 64) return undefined;
  const at = data.length - 4;
  const calc: [string, (d: Uint8Array) => number][] = [
    ['CRC-32', crc32],
    ...([1, 2, 4] as const).flatMap((b) => (b === 1 ? [false] : [false, true]).map((l): [string, (d: Uint8Array) => number] => [`${b * 8}-bit sum${b > 1 ? (l ? ' (little endian)' : ' (big endian)') : ''}`, (d) => sum(d, b, l)])),
  ];
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const body = data.subarray(0, at);
  for (const [name, f] of calc) {
    const v = f(body);
    if (v === 0 || v === 0xffffffff) continue;
    for (const little of [false, true]) {
      if (view.getUint32(at, little) !== v) continue;
      return {
        name, at,
        fix: (d) => {
          const out = d.slice();
          new DataView(out.buffer).setUint32(at, f(out.subarray(0, at)), little);
          return out;
        },
      };
    }
  }
  return undefined;
}
