import { cellAddress, editMap, readMap, readRaw, rawRange, type CellEdit } from './maps';
import type { Axis, MapDef, Role } from './types';

export type EngineKind = 'na' | 'turbo' | 'diesel';
export type Goal = 'mild' | 'stage1';

export interface EngineProfile {
  kind: EngineKind;
  cylinders: number;
  /** litres */
  displacement: number;
  /** factory torque in Nm and power in kW */
  torque: number;
  power: number;
  /** highest torque the gearbox or clutch may carry, Nm */
  gearboxTorque?: number;
  octane: 95 | 98;
}

export const CYLINDERS = [2, 3, 4, 5, 6, 8, 10, 12, 16];

/**
 * Upper limits for an otherwise standard engine. BMEP (mean pressure, bar) and power per cylinder make engines of
 * different size and cylinder count comparable: a 3-cylinder and a V12 are judged by the load on each cylinder.
 */
const LIMITS: Record<EngineKind, { bmep: number; kwPerCyl: number; gain: number }> = {
  na: { bmep: 13.5, kwPerCyl: 48, gain: 0.05 },
  turbo: { bmep: 24, kwPerCyl: 52, gain: 0.18 },
  diesel: { bmep: 24, kwPerCyl: 42, gain: 0.18 },
};

export const bmep = (torque: number, litres: number): number => (4 * Math.PI * torque) / (litres * 100);

interface Rule {
  role: Role;
  /** relative change at full strength, as a share of the torque gain */
  share?: number;
  /** absolute change in degrees or lambda, needs a known scale */
  add?: number;
  /** load (share of the axis maximum) where the change starts and where it is complete */
  load: [number, number];
}

const RULES: Record<EngineKind, Rule[]> = {
  na: [
    { role: 'torqueLimit', share: 1, load: [0, 0] },
    { role: 'ignition', add: 1.5, load: [0.6, 0.85] },
    { role: 'lambda', add: -0.02, load: [0.8, 0.95] },
  ],
  turbo: [
    { role: 'boostTarget', share: 0.85, load: [0.5, 0.85] },
    { role: 'boostLimit', share: 0.85, load: [0, 0] },
    { role: 'torqueLimit', share: 1, load: [0, 0] },
    { role: 'torqueRequest', share: 1, load: [0.5, 0.85] },
    { role: 'lambda', add: -0.03, load: [0.7, 0.95] },
    // More boost brings the engine closer to knock: timing is never advanced together with it.
  ],
  diesel: [
    { role: 'fuelQuantity', share: 1, load: [0.5, 0.85] },
    { role: 'torqueRequest', share: 1, load: [0.5, 0.85] },
    { role: 'boostTarget', share: 0.7, load: [0.5, 0.85] },
    { role: 'boostLimit', share: 0.7, load: [0, 0] },
    { role: 'smokeLimit', share: 0.8, load: [0, 0] },
    { role: 'torqueLimit', share: 1, load: [0, 0] },
    { role: 'railPressure', share: 0.25, load: [0.6, 0.9] },
  ],
};

/** Without these maps a tune would be incomplete: the engine would ignore it or run outside its limits. */
export const REQUIRED: Record<EngineKind, Role[]> = {
  na: ['ignition'],
  turbo: ['boostTarget', 'torqueLimit'],
  diesel: ['fuelQuantity', 'torqueLimit', 'smokeLimit'],
};

export interface TunePlan {
  ok: boolean;
  /** reasons why no file was made */
  blockers: string[];
  warnings: string[];
  /** torque gain in the plan (0.1 = 10 %) */
  gain: number;
  limitedBy: string;
  before: { torque: number; power: number; bmep: number };
  after: { torque: number; power: number; bmep: number };
  data?: Uint8Array;
  steps: { map: MapDef; text: string }[];
}

const isRpm = (a: Axis) => /rpm|1\/min|u\/min|min-1/i.test(`${a.unit} ${a.label}`) || /engine speed|drehzahl/i.test(a.label);
const smooth = (v: number, lo: number, hi: number) => {
  if (hi <= lo) return 1;
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/** Share of the change for an engine speed: nothing near idle, full in the middle, fading out before the limiter. */
export const rpmWeight = (rpm: number, max: number): number => smooth(rpm, Math.min(1500, 0.22 * max), Math.min(2300, 0.36 * max)) * (1 - 0.6 * smooth(rpm, 0.78 * max, max));

/** Codes that must be repaired before more load is put on the engine. */
const FAULTS = /^P(0[01]\d\d|02[0-9]\d|03\d\d|0[45]\d\d|052\d|06\d\d|2\d\d\d|1326)/;

export function planTune(data: Uint8Array, maps: MapDef[], e: EngineProfile, goal: Goal, storedCodes: string[] = []): TunePlan {
  const lim = LIMITS[e.kind];
  const now = { torque: e.torque, power: e.power, bmep: bmep(e.torque, e.displacement) };
  const plan: TunePlan = { ok: false, blockers: [], warnings: [], gain: 0, limitedBy: '', before: now, after: now, steps: [] };
  const numbers = [e.cylinders, e.displacement, e.torque, e.power];
  if (numbers.some((v) => !(v > 0) || !Number.isFinite(v))) {
    plan.blockers.push('Enter displacement, factory torque and factory power of the engine.');
    return plan;
  }
  const perCyl = e.displacement / e.cylinders;
  if (perCyl < 0.12 || perCyl > 1.2) plan.blockers.push(`${e.displacement} L with ${e.cylinders} cylinders gives ${perCyl.toFixed(2)} L per cylinder. Check the engine data.`);
  // Peak power cannot need more torque than the engine has at a plausible top speed.
  if ((e.power * 9549) / e.torque > 9500) plan.blockers.push('Factory power and torque do not fit together. Check the values (kW and Nm).');
  const bad = [...new Set(storedCodes)].filter((c) => FAULTS.test(c));
  if (bad.length) plan.blockers.push(`Repair the stored engine faults first (${bad.join(', ')}). More load on a faulty engine can destroy it.`);

  // Every single limit is turned into a permitted gain; the smallest one decides.
  const caps: [number, string][] = [
    [lim.gain * (goal === 'mild' ? 0.5 : 1), goal === 'mild' ? 'mild setting' : 'stage 1 setting'],
    [lim.bmep / now.bmep - 1, `cylinder pressure limit (${lim.bmep} bar mean pressure)`],
    [(lim.kwPerCyl * e.cylinders) / e.power - 1, `power per cylinder limit (${lim.kwPerCyl} kW)`],
  ];
  if (e.gearboxTorque) caps.push([e.gearboxTorque / e.torque - 1, 'gearbox torque limit']);
  if (e.kind !== 'diesel' && e.octane === 95) caps.push([lim.gain * (goal === 'mild' ? 0.35 : 0.65), '95 octane fuel']);
  caps.sort((a, b) => a[0] - b[0]);
  plan.gain = caps[0][0];
  plan.limitedBy = caps[0][1];
  if (plan.gain < 0.01) plan.blockers.push(`This engine is already at a safe limit from the factory (${plan.limitedBy}).`);

  const roles = new Set(maps.map((m) => m.role));
  const names: Partial<Record<Role, string>> = { ignition: 'ignition timing', boostTarget: 'boost target', torqueLimit: 'torque limiter', fuelQuantity: 'injection quantity', smokeLimit: 'smoke limiter' };
  const missing = REQUIRED[e.kind].filter((r) => !roles.has(r));
  if (missing.length) plan.blockers.push(`These maps are not identified: ${missing.map((r) => names[r] ?? r).join(', ')}. Load a definition file (XDF) for this software, or assign the maps by hand.`);
  if (e.kind !== 'na' && !roles.has('boostLimit')) plan.warnings.push('No boost limiter map was found. The engine computer may cut power (overboost, P0234) or ignore the higher target.');
  if (e.kind === 'turbo' && !roles.has('lambda')) plan.warnings.push('No lambda target map was found. Check the mixture under full load with a wideband sensor.');
  if (plan.blockers.length) return plan;

  let out = data;
  const strength = plan.gain / lim.gain;
  for (const map of maps) {
    const rule = RULES[e.kind].find((r) => r.role === map.role);
    if (!rule) continue;
    if (!map.format.scaled) {
      plan.warnings.push(`${map.title} was left alone: its scale is unknown. Enter factor and offset first.`);
      continue;
    }
    const xr = isRpm(map.x);
    const yr = isRpm(map.y);
    if (!xr && !yr) {
      plan.warnings.push(`${map.title} was left alone: it has no engine-speed axis.`);
      continue;
    }
    const [speed, other] = xr ? [map.x, map.y] : [map.y, map.x];
    const top = Math.max(...speed.values);
    const loadTop = Math.max(...other.values);
    const before = readMap(data, map);
    const edits: CellEdit[] = [];
    let clipped = 0;
    const [rawLo, rawHi] = rawRange(map.format);
    before.forEach((line, row) => line.forEach((v, col) => {
      const rpm = speed.values[xr ? col : row];
      const load = loadTop > 0 ? other.values[xr ? row : col] / loadTop : 1;
      const k = rpmWeight(rpm, top) * (rule.load[1] === 0 ? 1 : smooth(load, rule.load[0], rule.load[1]));
      if (k < 0.02) return;
      let value: number;
      if (rule.add !== undefined) value = v + rule.add * strength * k;
      // Absolute pressures are measured from vacuum: only the part above the atmosphere is boost, so the share is of the total.
      else value = v * (1 + (rule.share ?? 1) * plan.gain * k);
      if (map.role === 'lambda') value = Math.max(Math.min(v, 0.8), value);
      const raw = Math.round(map.format.toRaw(value));
      if (!map.format.float && (raw > rawHi || raw < rawLo)) clipped++;
      if (raw !== readRaw(data, cellAddress(map, row, col), map.format)) edits.push({ row, col, value });
    }));
    if (clipped) {
      // A limited number would leave the maps inconsistent with each other.
      plan.blockers.push(`${map.title} cannot hold the higher values. This file cannot be tuned automatically.`);
      return { ...plan, steps: [] };
    }
    if (!edits.length) continue;
    out = editMap(out, map, edits);
    plan.steps.push({ map, text: rule.add !== undefined ? `up to ${rule.add * strength > 0 ? '+' : ''}${(rule.add * strength).toFixed(map.role === 'lambda' ? 3 : 1)}${map.role === 'lambda' ? ' lambda' : '°'}` : `up to +${((rule.share ?? 1) * plan.gain * 100).toFixed(1)} %` });
  }
  const done = new Set(plan.steps.map((s) => s.map.role));
  const undone = REQUIRED[e.kind].filter((r) => !done.has(r));
  if (undone.length) {
    plan.blockers.push(`A required map could not be changed: ${undone.map((r) => names[r] ?? r).join(', ')}.`);
    return { ...plan, steps: [] };
  }
  const torque = e.torque * (1 + plan.gain);
  // The change fades out towards the limiter, so power grows less than torque.
  const power = e.power * (1 + plan.gain * 0.75);
  return { ...plan, ok: true, data: out, after: { torque, power, bmep: bmep(torque, e.displacement) } };
}
