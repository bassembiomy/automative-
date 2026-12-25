import type { Row, TplKey } from './build';
import type { Severity } from './types';

/**
 * SAE J2012 circuit faults come in regular families (circuit / range / low / high / intermittent),
 * so they are declared per component and the plain-language text is derived from the kind of fault.
 */
export type Kind = 'circuit' | 'open' | 'range' | 'low' | 'high' | 'intermittent' | 'noSignal' | 'stuckOff' | 'stuckOn' | 'electrical';

const KIND: Record<Kind, { suffix: string; text: string; causes: string[] }> = {
  circuit: { suffix: 'Circuit', text: 'The control module detected an electrical fault in this circuit.', causes: ['Damaged wiring or a loose, corroded connector', 'Failed component'] },
  open: { suffix: 'Circuit/Open', text: 'The control module detected an open or faulty circuit.', causes: ['Broken wire or unplugged connector', 'Blown fuse or failed component with an open winding'] },
  range: { suffix: 'Circuit Range/Performance', text: 'The signal or response is electrically present but not plausible for the operating conditions.', causes: ['Component drifting out of calibration or sticking', 'High resistance in the connector or wiring'] },
  low: { suffix: 'Circuit Low', text: 'The circuit voltage is lower than the module expects.', causes: ['Wire shorted to ground', 'Missing supply voltage or internally shorted component'] },
  high: { suffix: 'Circuit High', text: 'The circuit voltage is higher than the module expects.', causes: ['Wire shorted to supply voltage or open ground', 'Failed component'] },
  intermittent: { suffix: 'Circuit Intermittent', text: 'The signal drops out or jumps from time to time.', causes: ['Loose connector or chafed wire that moves with vibration'] },
  noSignal: { suffix: 'Circuit No Signal', text: 'The module receives no signal at all.', causes: ['Unplugged or failed sensor', 'Broken signal wire'] },
  stuckOff: { suffix: 'Performance or Stuck Off', text: 'It does not switch on when commanded.', causes: ['Sticking valve or contaminated fluid/oil'] },
  stuckOn: { suffix: 'Stuck On', text: 'It stays engaged when it should be off.', causes: ['Sticking valve or contaminated fluid/oil'] },
  electrical: { suffix: 'Electrical', text: 'There is an open or short in its electrical circuit.', causes: ['Damaged internal harness or connector', 'Failed solenoid coil'] },
};

/** Next code in a family. P/C/B/U numbers without a hex letter are counted in decimal (P0209 -> P0210), the others in hex (P203A -> P203B). */
const inc = (code: string, by: number) =>
  code[0] + (/[A-F]/.test(code.slice(1)) ? (parseInt(code.slice(1), 16) + by).toString(16).toUpperCase() : String(Number(code.slice(1)) + by)).padStart(4, '0');

/** Consecutive codes for one component, e.g. fam('P0225', 'Throttle ... "C"', 'high', 'throttle', ['circuit','range',...]). `null` skips a number. */
export function fam(start: string, name: string, severity: Severity, tpl: TplKey, kinds: (Kind | null)[], where = ''): Row[] {
  return kinds.flatMap((k, i): Row[] => {
    if (!k) return [];
    const { suffix, text, causes } = KIND[k];
    const loc = where ? ` (${where})` : '';
    return [[inc(start, i), `${name} ${suffix}${loc}`, severity, tpl, `${name}${loc}: ${text}`, causes]];
  });
}

/** Decimal numbering helper: P0209 is followed by P0210. */
export const dec = (n: number) => `P${String(n).padStart(4, '0')}`;

export const one = (code: string, title: string, severity: Severity, tpl: TplKey, description: string, causes?: string[], drive?: string): Row => [code, title, severity, tpl, description, causes, drive];

export const FULL: Kind[] = ['circuit', 'range', 'low', 'high', 'intermittent'];
export const OPEN4: Kind[] = ['open', 'range', 'low', 'high'];
export const OLH: Kind[] = ['open', 'low', 'high'];
export const CLH: Kind[] = ['circuit', 'low', 'high'];
