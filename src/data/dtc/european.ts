import { buildBrandNotes, type BrandRow } from './brandHelpers';
import type { DtcInfo } from './types';

/**
 * Notes on standard SAE codes for French, Italian, Swedish and British brands. Their manufacturer-defined
 * codes vary by ECU supplier and are not reliably documented in public, so none are listed here.
 */
const RENAULT = ['Renault', 'Dacia'];
const PSA = ['Peugeot', 'Citroen'];
const FIAT = ['Fiat', 'Alfa Romeo'];
const ALL = [...RENAULT, ...PSA, ...FIAT, 'Volvo', 'Land Rover', 'Jaguar'];

const renault: BrandRow[] = [
  ['P0011', 'medium', 'camTiming', 'Intake cam timing over-advanced. On Renault petrol engines with a cam dephaser (for example 1.6 16V), a worn dephaser pulley also causes a diesel-like rattle at start-up.', ['Worn camshaft dephaser pulley', 'Clogged dephaser solenoid valve']],
  ['P0335', 'high', 'crank', 'Crankshaft position sensor circuit. On Renault/Dacia cars the sensor connector at the flywheel housing is a frequent cause of no-start and stalling.', ['Loose or dirty crankshaft (TDC) sensor connector']],
];
const psa: BrandRow[] = [
  ['P0011', 'medium', 'camTiming', 'Intake cam timing over-advanced. On Peugeot/Citroen VTi and THP engines check oil level and the timing solenoid, then timing chain stretch.', ['Stretched timing chain (EP6 family)', 'Clogged camshaft timing solenoid']],
  ['P0016', 'high', 'camTiming', 'Crankshaft/camshaft correlation. Peugeot/Citroen EP6 (VTi/THP) engines are known for timing chain stretch, heard as a rattle on cold start.', ['Stretched timing chain or worn tensioner']],
  ['P0087', 'high', 'fuelSystem', 'Rail pressure too low. On THP petrol engines suspect the high-pressure pump; on HDi diesels the filter, pump regulator or injector leak-off.', ['Worn high-pressure pump (THP)', 'Clogged diesel filter (HDi)']],
  ['P2002', 'medium', 'dpf', 'DPF efficiency below threshold. Many HDi engines use a fuel additive (Eolys) for regeneration; check the additive level as well.', ['Empty additive tank']],
];
const fiat: BrandRow[] = [
  ['P0335', 'high', 'crank', 'Crankshaft position sensor circuit on a Fiat/Alfa Romeo; check the sensor air gap and wiring, then the phonic wheel relearn.'],
  ['P0401', 'medium', 'egr', 'Insufficient EGR flow, typical on MultiJet/JTD diesels when the EGR valve clogs with soot.'],
];
const shared: BrandRow[] = [
  ['P0171', 'medium', 'fuelTrim', 'Bank 1 too lean. On European engines the crankcase breather (oil separator) and intake hoses are frequent leak points.', ['Split crankcase breather hose or diaphragm']],
  ['P0300', 'high', 'misfire', 'Random misfire. Check spark plugs and the coil pack or coil rail first, then injectors and compression.', ['Failing coil pack / coil rail'], 'Drive gently to a workshop. Stop if the check-engine light is flashing.'],
  ['P0299', 'medium', 'turbo', 'Turbo underboost. Check intercooler hoses, the vacuum/boost control solenoid and the variable vanes on diesels.', ['Split intercooler hose', 'Sticking variable vanes']],
  ['P0420', 'medium', 'cat', 'Catalyst efficiency low. Rule out exhaust leaks, misfire and oil consumption before replacing the converter.'],
  ['P2463', 'high', 'dpf', 'DPF soot accumulation. Short trips prevent regeneration: take a sustained highway drive or have a forced regeneration done.'],
];

export const european: DtcInfo[] = [
  ...buildBrandNotes(renault, RENAULT),
  ...buildBrandNotes(psa, PSA),
  ...buildBrandNotes(fiat, FIAT),
  ...buildBrandNotes(shared, ALL),
];
