import type { Region } from '../data/makes';
import { findMake } from '../data/makes';

export interface ModuleDef {
  name: string;
  section: 'Powertrain' | 'Chassis' | 'Body' | 'Network';
  /** Request CAN id in hex: 3 digits (11-bit) or 8 digits (29-bit) */
  tx: string;
  /** Response CAN id in hex: 3 digits (11-bit) or 8 digits (29-bit) */
  rx: string;
  /** target byte for BMW extended addressing: all requests use 6F1, the first data byte selects the module */
  target?: string;
}

/** Standard OBD-II range 7E0-7E7 (responses 7E8-7EF). */
export const STANDARD_MODULES: ModuleDef[] = [
  { name: 'Engine control (ECM)', section: 'Powertrain', tx: '7E0', rx: '7E8' },
  { name: 'Transmission control (TCM)', section: 'Powertrain', tx: '7E1', rx: '7E9' },
  { name: 'Hybrid / battery control', section: 'Powertrain', tx: '7E2', rx: '7EA' },
  { name: 'Module 7E3 (ABS / chassis, brand dependent)', section: 'Chassis', tx: '7E3', rx: '7EB' },
  { name: 'Module 7E4', section: 'Powertrain', tx: '7E4', rx: '7EC' },
  { name: 'Module 7E5', section: 'Powertrain', tx: '7E5', rx: '7ED' },
  { name: 'Module 7E6', section: 'Powertrain', tx: '7E6', rx: '7EE' },
  { name: 'Module 7E7', section: 'Powertrain', tx: '7E7', rx: '7EF' },
];

/** ISO 15765-4 normal fixed addressing: request 18DA<ecu>F1, response 18DAF1<ecu>. */
const ext = (addr: string, name: string, section: ModuleDef['section']): ModuleDef => ({ name, section, tx: `18DA${addr}F1`, rx: `18DAF1${addr}` });

/** Modules for cars with 29-bit CAN identifiers (many Honda/Acura, Fiat/Alfa/Jeep/Chrysler, some Volvo and others). */
export const EXTENDED_MODULES: ModuleDef[] = [
  ext('10', 'Engine control (ECM)', 'Powertrain'),
  ext('11', 'Engine control 2', 'Powertrain'),
  ext('18', 'Transmission control (TCM)', 'Powertrain'),
  ext('1E', 'Transmission / CVT control', 'Powertrain'),
  ext('28', 'ABS / stability control', 'Chassis'),
  ext('30', 'Power steering (EPS)', 'Chassis'),
  ext('40', 'Body control / gateway', 'Body'),
  ext('53', 'Airbag (SRS)', 'Body'),
  ext('58', 'Airbag / restraints', 'Body'),
  ext('60', 'Instrument cluster', 'Body'),
];

const HYUNDAI_KIA: ModuleDef[] = [
  { name: 'ABS / ESC', section: 'Chassis', tx: '7D1', rx: '7D9' },
  { name: 'Airbag (SRS)', section: 'Body', tx: '7D2', rx: '7DA' },
  { name: 'Body control (BCM)', section: 'Body', tx: '770', rx: '778' },
  { name: 'Body / smart junction (alternative address)', section: 'Body', tx: '7A0', rx: '7A8' },
  { name: 'Power steering (MDPS)', section: 'Chassis', tx: '7D4', rx: '7DC' },
  { name: 'Instrument cluster', section: 'Body', tx: '7C6', rx: '7CE' },
];

const FORD_MAZDA: ModuleDef[] = [
  { name: 'ABS / ESC', section: 'Chassis', tx: '760', rx: '768' },
  { name: 'Airbag (SRS)', section: 'Body', tx: '737', rx: '73F' },
  { name: 'Body control (BCM)', section: 'Body', tx: '726', rx: '72E' },
  { name: 'Power steering (PSCM)', section: 'Chassis', tx: '730', rx: '738' },
  { name: 'Instrument cluster', section: 'Body', tx: '720', rx: '728' },
];

const RENAULT_NISSAN: ModuleDef[] = [
  { name: 'ABS / ESP', section: 'Chassis', tx: '740', rx: '760' },
  { name: 'Airbag (SRS)', section: 'Body', tx: '752', rx: '772' },
  { name: 'Body control (BCM / UCH)', section: 'Body', tx: '745', rx: '765' },
  { name: 'Instrument cluster', section: 'Body', tx: '743', rx: '763' },
  { name: 'Power steering (EPS)', section: 'Chassis', tx: '742', rx: '762' },
];

const VAG: ModuleDef[] = [
  { name: 'Gateway', section: 'Network', tx: '710', rx: '77A' },
  { name: 'ABS / ESP', section: 'Chassis', tx: '713', rx: '77D' },
  { name: 'Airbag (SRS)', section: 'Body', tx: '715', rx: '77F' },
  { name: 'Power steering', section: 'Chassis', tx: '712', rx: '77C' },
  { name: 'Instrument cluster', section: 'Body', tx: '714', rx: '77E' },
];

const TOYOTA: ModuleDef[] = [
  { name: 'ABS / VSC', section: 'Chassis', tx: '7B0', rx: '7B8' },
  { name: 'Airbag (SRS)', section: 'Body', tx: '780', rx: '788' },
];

const bmw = (target: string, name: string, section: ModuleDef['section']): ModuleDef => ({ name, section, tx: '6F1', rx: `6${target}`, target });
/** BMW and Mini from about 2007 (D-CAN / F series gateway). */
const BMW: ModuleDef[] = [
  bmw('12', 'Engine (DME / DDE)', 'Powertrain'),
  bmw('18', 'Transmission (EGS)', 'Powertrain'),
  bmw('29', 'Stability control (DSC)', 'Chassis'),
  bmw('30', 'Power steering (EPS)', 'Chassis'),
  bmw('01', 'Airbag (ACSM / MRS)', 'Body'),
  bmw('40', 'Car access / body (CAS / FEM)', 'Body'),
  bmw('60', 'Instrument cluster (KOMBI)', 'Body'),
];

/**
 * Brand-specific extras. Addresses are common but not universal - modules that do not answer
 * standard UDS are simply reported as "not responding".
 */
const EXTRAS: Record<string, ModuleDef[]> = {
  Hyundai: HYUNDAI_KIA,
  Kia: HYUNDAI_KIA,
  Genesis: HYUNDAI_KIA,
  Volkswagen: VAG,
  Audi: VAG,
  Skoda: VAG,
  Seat: VAG,
  Cupra: VAG,
  Bentley: VAG,
  Lamborghini: VAG,
  BMW,
  Mini: BMW,
  Mercury: FORD_MAZDA,
  Porsche: VAG,
  Toyota: TOYOTA,
  Lexus: TOYOTA,
  Subaru: TOYOTA,
  Ford: FORD_MAZDA,
  Lincoln: FORD_MAZDA,
  Mazda: FORD_MAZDA,
  Nissan: RENAULT_NISSAN,
  Infiniti: RENAULT_NISSAN,
  Renault: RENAULT_NISSAN,
  Dacia: RENAULT_NISSAN,
};

export function candidateModules(make?: string, extended = false): ModuleDef[] {
  if (extended) return EXTENDED_MODULES;
  const extras = (make && EXTRAS[make]) || [];
  return [...STANDARD_MODULES, ...extras];
}

export function regionOfMake(make?: string): Region | undefined {
  return make ? findMake(make)?.region : undefined;
}

/** Unique per module; BMW modules share one request identifier. */
export const moduleKey = (m: ModuleDef): string => `${m.tx}/${m.rx}`;

/** Friendly name for an OBD response ECU id like 7E8. */
export function ecuLabel(ecu: string): string {
  const std = STANDARD_MODULES.find((m) => m.rx === ecu.toUpperCase());
  if (std) return `${std.name} [${ecu}]`;
  const e29 = EXTENDED_MODULES.find((m) => m.rx === ecu.toUpperCase());
  if (e29) return `${e29.name} [${ecu}]`;
  return /^[0-9A-F]{2}$/.test(ecu) ? `ECU ${ecu}` : ecu;
}
