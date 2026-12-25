import { decodeDtc } from './dtc';

export interface UdsDtc {
  code: string;
  /** Failure type byte (third byte of the 3-byte UDS DTC) as two hex digits, shown as "-XX". */
  failureType: string;
  status: number;
}

export type UdsReadResult =
  | { ok: true; statusMask: number; dtcs: UdsDtc[] }
  | { ok: false; nrc: number; reason: string };

export const UDS_READ_DTC_REQUEST = '1902FF';
export const UDS_CLEAR_DTC_REQUEST = '14FFFFFF';
/** KWP2000 services (ISO 14230-3) used over CAN by many 2003-2010 modules that predate UDS. */
export const KWP_READ_DTC_REQUEST = '1800FF00';
export const KWP_CLEAR_DTC_REQUEST = '14FF00';

/**
 * Status bits that mean a fault is or was present: failed now / this cycle / pending / confirmed / failed since
 * clear / lamp on. Bits 4 and 6 only say "test not completed": modules that list every supported code
 * set just those, and showing them would report faults the car does not have.
 */
const FAULT_BITS = 0xaf;

const NRC: Record<number, string> = {
  0x10: 'General reject',
  0x11: 'Service not supported',
  0x12: 'Sub-function not supported',
  0x13: 'Incorrect message length',
  0x22: 'Conditions not correct',
  0x31: 'Request out of range',
  0x24: 'Request sequence error',
  0x33: 'Security access denied',
  0x35: 'Invalid key',
  0x70: 'Upload/download not accepted',
  0x7e: 'Not available in this session',
  0x7f: 'Service not available in this session',
  0x78: 'Response pending',
};

export function nrcText(nrc: number): string {
  return NRC[nrc] ?? `Negative response 0x${nrc.toString(16).toUpperCase().padStart(2, '0')}`;
}

/** Parse the data of a UDS ReadDTCInformation (0x19 0x02) reply: `59 02 <mask> [DTC(3) status]...` or `7F 19 <nrc>`. */
export function parseUdsReadDtc(data: number[]): UdsReadResult {
  if (data[0] === 0x7f) {
    const nrc = data[2] ?? 0;
    return { ok: false, nrc, reason: nrcText(nrc) };
  }
  if (data[0] !== 0x59 || data[1] !== 0x02) return { ok: false, nrc: 0, reason: 'Unexpected response' };
  const statusMask = data[2] ?? 0;
  const dtcs: UdsDtc[] = [];
  for (let i = 3; i + 3 < data.length; i += 4) {
    const code = decodeDtc(data[i], data[i + 1]);
    if (!code || !(data[i + 3] & FAULT_BITS)) continue;
    dtcs.push({ code, failureType: data[i + 2].toString(16).toUpperCase().padStart(2, '0'), status: data[i + 3] });
  }
  return { ok: true, statusMask, dtcs };
}

/** Parse KWP2000 ReadDTCByStatus: `58 <count> [DTC(2) status]...`. The status is mapped to the UDS bits used by the UI. */
export function parseKwpReadDtc(data: number[]): UdsReadResult {
  if (data[0] === 0x7f) {
    const nrc = data[2] ?? 0;
    return { ok: false, nrc, reason: nrcText(nrc) };
  }
  if (data[0] !== 0x58) return { ok: false, nrc: 0, reason: 'Unexpected response' };
  const dtcs: UdsDtc[] = [];
  const end = Math.min(data.length, 2 + (data[1] ?? 0) * 3);
  for (let i = 2; i + 2 < end; i += 3) {
    const code = decodeDtc(data[i], data[i + 1]);
    if (!code) continue;
    const s = data[i + 2];
    // bits 6-5: 01 stored, 10 maturing/intermittent, 11 present and stored; bit 7: warning lamp
    const state = [0x08, 0x08, 0x04, 0x09][(s >> 5) & 0x03];
    dtcs.push({ code, failureType: '', status: state | (s & 0x80) });
  }
  return { ok: true, statusMask: 0xff, dtcs };
}

export interface UdsClearResult {
  ok: boolean;
  reason?: string;
}

export function parseUdsClear(data: number[]): UdsClearResult {
  if (data[0] === 0x54) return { ok: true };
  if (data[0] === 0x7f) return { ok: false, reason: nrcText(data[2] ?? 0) };
  return { ok: false, reason: 'Unexpected response' };
}

/** Human-readable status bits of a UDS DTC status byte. */
export function describeStatus(status: number): string[] {
  const out: string[] = [];
  if (status & 0x01) out.push('test failed');
  if (status & 0x08) out.push('confirmed');
  if (status & 0x04) out.push('pending');
  if (status & 0x80) out.push('warning light requested');
  return out.length ? out : ['history'];
}
