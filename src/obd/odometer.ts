import type { ModuleDef } from './modules';

export interface OdometerSource {
  makes: string[];
  module: ModuleDef;
  /** UDS data identifier as four hex digits */
  did: string;
  /** km from the bytes after `62 <did>` */
  km: (d: number[]) => number | undefined;
}

const u24 = (at: number) => (d: number[]) => (d.length >= at + 3 ? (d[at] << 16) | (d[at + 1] << 8) | d[at + 2] : undefined);
const cluster = (tx: string, rx: string): ModuleDef => ({ name: 'Instrument cluster', section: 'Body', tx, rx });

/**
 * Manufacturer identifiers for the mileage stored in the instrument cluster. They come from public community
 * documentation, not from the manufacturers, and do not exist on every model.
 */
export const ODOMETER_SOURCES: OdometerSource[] = [
  { makes: ['Volkswagen', 'Audi', 'Skoda', 'Seat', 'Cupra'], module: cluster('714', '77E'), did: '2203', km: u24(0) },
  { makes: ['Hyundai', 'Kia', 'Genesis'], module: cluster('7C6', '7CE'), did: 'B002', km: u24(6) },
  { makes: ['Ford', 'Lincoln'], module: cluster('720', '728'), did: 'DD01', km: u24(0) },
  { makes: ['Nissan', 'Infiniti'], module: cluster('743', '763'), did: '0E01', km: u24(0) },
];

export interface OdometerReading {
  source: string;
  km: number;
  /** standard = defined by SAE J1979; community = manufacturer identifier from public documentation */
  basis: 'standard' | 'community';
  raw: string;
}

export interface MileageData {
  readings: OdometerReading[];
  /** km since the codes were last cleared / with the warning light on (stops at 65535) */
  sinceClear?: number;
  withMil?: number;
  /** total engine running time in hours */
  engineHours?: number;
  vins: { module: string; vin: string }[];
  obdVin?: string;
}

export interface ServiceRecord {
  /** ISO date */
  date: string;
  km: number;
}

export interface MileageFinding {
  level: 'alert' | 'check' | 'ok' | 'info';
  text: string;
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

/** Compare every independent mileage clue. A difference is a reason to investigate, not proof of fraud. */
export function assessMileage(dash: number | undefined, d: MileageData | null, records: ServiceRecord[]): MileageFinding[] {
  const out: MileageFinding[] = [];
  const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date));
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].km < sorted[i - 1].km) {
      out.push({ level: 'alert', text: `The record of ${sorted[i].date} (${fmt(sorted[i].km)} km) is lower than the one of ${sorted[i - 1].date} (${fmt(sorted[i - 1].km)} km).` });
    }
  }
  const highest = sorted.reduce<ServiceRecord | undefined>((a, r) => (!a || r.km > a.km ? r : a), undefined);
  if (dash !== undefined && highest && highest.km > dash) {
    out.push({ level: 'alert', text: `The dashboard shows ${fmt(dash)} km, but a record of ${highest.date} already had ${fmt(highest.km)} km.` });
  }
  if (d) {
    const tol = (km: number) => Math.max(50, km * 0.002);
    if (dash !== undefined) {
      for (const r of d.readings) {
        const diff = r.km - dash;
        if (diff > tol(dash)) out.push({ level: r.basis === 'standard' ? 'alert' : 'check', text: `${r.source} stores ${fmt(r.km)} km, ${fmt(diff)} km more than the dashboard.${r.basis === 'community' ? ' Confirm the value with a dealer tool: the identifier is not official.' : ''}` });
        else if (diff < -tol(dash)) out.push({ level: 'check', text: `${r.source} stores ${fmt(r.km)} km, ${fmt(-diff)} km less than the dashboard. The module may have been replaced, or it counts differently.` });
        else out.push({ level: 'ok', text: `${r.source} agrees with the dashboard (${fmt(r.km)} km).` });
      }
      for (const [km, what] of [[d.sinceClear, 'since the codes were last cleared'], [d.withMil, 'with the warning light on']] as const) {
        if (km !== undefined && km > dash + 10) out.push({ level: 'alert', text: `The engine computer counted ${fmt(km)} km ${what}. That is more than the ${fmt(dash)} km on the dashboard.` });
      }
      if (d.engineHours !== undefined && d.engineHours > 20) {
        const avg = dash / d.engineHours;
        out.push({ level: avg < 12 ? 'check' : 'info', text: `${fmt(d.engineHours)} engine hours give an average of ${avg.toFixed(0)} km/h over the car's life.${avg < 12 ? ' That is very low for this mileage, unless the car idled a lot (taxi, police, delivery).' : ''}` });
      }
    }
    if (d.readings.length > 1) {
      const kms = d.readings.map((r) => r.km);
      const spread = Math.max(...kms) - Math.min(...kms);
      if (spread > tol(Math.max(...kms))) out.push({ level: 'check', text: `The control units disagree with each other by ${fmt(spread)} km.` });
    }
    const reference = d.obdVin;
    for (const v of d.vins) {
      if (reference && v.vin !== reference) out.push({ level: 'check', text: `${v.module} carries another VIN (${v.vin}). The part probably comes from a different car.` });
    }
  }
  return out;
}
