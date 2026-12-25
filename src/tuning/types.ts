export type Role =
  | 'boostTarget' | 'boostLimit' | 'torqueRequest' | 'torqueLimit' | 'fuelQuantity' | 'smokeLimit' | 'railPressure' | 'injectionTiming'
  | 'ignition' | 'lambda' | 'revLimit' | 'speedLimit' | 'protected' | 'other';

export const ROLE_LABELS: Record<Role, string> = {
  boostTarget: 'Boost target', boostLimit: 'Boost limiter', torqueRequest: 'Driver torque request', torqueLimit: 'Torque limiter',
  fuelQuantity: 'Injection quantity', smokeLimit: 'Smoke limiter', railPressure: 'Rail pressure', injectionTiming: 'Injection timing',
  ignition: 'Ignition timing', lambda: 'Lambda / air-fuel target', revLimit: 'Rev limiter', speedLimit: 'Speed limiter',
  protected: 'Emissions / safety (left alone)', other: 'Not identified',
};

/** Storage format of a number in the file and its conversion to a physical value. */
export interface Format {
  bits: 8 | 16 | 32;
  signed: boolean;
  /** least significant byte first */
  little: boolean;
  float?: boolean;
  toPhys: (raw: number) => number;
  toRaw: (phys: number) => number;
  /** true when factor and unit are known; finder results only have raw numbers */
  scaled: boolean;
}

export interface Axis {
  label: string;
  unit: string;
  values: number[];
}

export interface MapDef {
  id: string;
  title: string;
  description?: string;
  role: Role;
  address: number;
  rows: number;
  cols: number;
  /** bytes between two cells in a row / between two rows */
  colStep: number;
  rowStep: number;
  format: Format;
  unit: string;
  x: Axis;
  y: Axis;
  source: 'definition' | 'finder' | 'demo';
}
