import { build, type Row } from './build';
import { buildBrandNotes, type BrandRow } from './brandHelpers';
import type { DtcInfo } from './types';

const GM = ['Chevrolet', 'GMC', 'Cadillac', 'Buick'];
const FORD = ['Ford', 'Lincoln'];
const FCA = ['Jeep', 'Dodge', 'Chrysler', 'Ram'];
const ALL = [...GM, ...FORD, ...FCA];

const gm: Row[] = [
  ['P1101', 'Intake Air Flow System Performance', 'medium', 'maf', 'GM code: measured airflow (MAF, MAP and throttle) does not match the calculated value.', ['Air leak or restriction in the intake duct', 'Dirty MAF sensor', 'Split PCV diaphragm in the valve cover']],
  ['P1133', 'HO2S Insufficient Switching (Bank 1 Sensor 1)', 'medium', 'o2response', 'GM code: the upstream oxygen sensor on bank 1 switches too rarely.'],
  ['P1153', 'HO2S Insufficient Switching (Bank 2 Sensor 1)', 'medium', 'o2response', 'GM code: the upstream oxygen sensor on bank 2 switches too rarely.'],
  ['P1336', 'Crankshaft Position System Variation Not Learned', 'medium', 'crank', 'GM code: the crankshaft variation relearn has not been done, so misfire detection is limited.', ['Relearn not done after sensor, ECM or engine work']],
  ['P1345', 'Crankshaft Position - Camshaft Position Correlation', 'high', 'camTiming', 'GM code: crankshaft and camshaft signals do not match.', ['Distributor installed out of position (V6/V8 with distributor)', 'Worn timing chain or gear']],
  ['P1404', 'EGR Valve Closed Position Performance', 'medium', 'egr', 'GM code: the EGR valve does not return to its learned closed position.', ['Carbon holding the EGR pintle open']],
  ['P1441', 'EVAP System Flow During Non-Purge', 'low', 'evap', 'GM code: vacuum is present in the EVAP system when the purge valve should be closed.', ['Purge valve leaking or stuck open']],
  ['P1516', 'Throttle Actuator Control Module Throttle Actuator Position Performance', 'high', 'throttle', 'GM code: the throttle does not reach the commanded position; reduced power mode is common.'],
  ['P1626', 'Theft Deterrent Fuel Enable Signal Not Received', 'high', 'immo', 'GM code: the engine module did not receive the anti-theft release signal.', undefined, 'The engine may not start. Try the anti-theft relearn procedure or another key.'],
  ['P1682', 'Ignition 1 Switch Circuit 2', 'high', 'voltage', 'GM code: the two ignition supply voltages of the engine module differ.', ['Failing ignition/powertrain relay']],
  ['P1811', 'Maximum Adapt and Long Shift', 'high', 'trans', 'GM code: the transmission shifts too slowly even at maximum pressure adaptation.', ['Worn clutches', 'Pressure control solenoid fault']],
  ['P1870', 'Transmission Component Slipping', 'high', 'trans', 'GM code: the transmission slips, frequently from a worn torque converter clutch valve bore.', ['Worn TCC regulator valve bore in the valve body']],
];

const ford: Row[] = [
  ['P1000', 'OBD Systems Readiness Test Not Complete', 'low', 'ecm', 'Ford code: the self-tests have not finished after a battery disconnect or code clearing. This is not a fault.'],
  ['P1131', 'Lack of HO2S Switches - Sensor Indicates Lean (Bank 1 Sensor 1)', 'medium', 'fuelTrim', 'Ford code: the upstream sensor on bank 1 stays lean at the fuel-trim limit.', ['Vacuum leak', 'Dirty MAF sensor']],
  ['P1151', 'Lack of HO2S Switches - Sensor Indicates Lean (Bank 2 Sensor 1)', 'medium', 'fuelTrim', 'Ford code: the upstream sensor on bank 2 stays lean at the fuel-trim limit.', ['Vacuum leak', 'Dirty MAF sensor']],
  ['P1260', 'Theft Detected - Vehicle Immobilized', 'high', 'immo', 'Ford code: the PATS anti-theft system disabled the engine.', undefined, 'The engine will not run. Try another programmed key.'],
  ['P1285', 'Cylinder Head Over Temperature Condition', 'critical', 'fan', 'Ford code: the cylinder head overheated.', ['Low coolant', 'Cooling fan, thermostat or water pump failure'], 'Stop and let the engine cool. Do not continue until the cause is fixed.'],
  ['P1299', 'Cylinder Head Over Temperature Protection Active', 'critical', 'fan', 'Ford code: the engine cuts cylinders to protect itself from overheating.', ['Low coolant', 'Cooling fan, thermostat or water pump failure'], 'Stop and let the engine cool. Do not continue until the cause is fixed.'],
  ['P1450', 'Unable to Bleed Up Fuel Tank Vacuum', 'low', 'evap', 'Ford code: too much vacuum builds up in the fuel tank.', ['Purge valve stuck open', 'Blocked canister vent']],
  ['P1504', 'Idle Air Control Circuit Malfunction', 'medium', 'idle', 'Ford code: the idle air control valve circuit has a fault.'],
  ['P1506', 'Idle Air Control Overspeed Error', 'medium', 'idle', 'Ford code: idle speed is higher than commanded.', ['Vacuum leak', 'IAC valve stuck open']],
  ['P1633', 'Keep Alive Memory Voltage Too Low', 'medium', 'voltage', 'Ford code: the permanent supply of the engine module is interrupted or low.'],
  ['P1744', 'Torque Converter Clutch System Performance', 'high', 'tcc', 'Ford code: the torque converter clutch slips or does not lock as commanded.'],
];

const fca: Row[] = [
  ['P1281', 'Engine Is Cold Too Long', 'low', 'thermostat', 'Chrysler/Jeep/Dodge code: the engine does not warm up in the expected time, usually a thermostat stuck open.'],
  ['P1391', 'Intermittent Loss of CMP or CKP', 'high', 'crank', 'Chrysler/Jeep/Dodge code: the camshaft or crankshaft signal drops out from time to time.'],
  ['P1494', 'Leak Detection Pump Switch or Mechanical Fault', 'low', 'evap', 'Chrysler/Jeep/Dodge code: the EVAP leak detection pump or its switch does not work correctly.'],
  ['P1684', 'Battery Loss in the Last 50 Starts', 'low', 'voltage', 'Chrysler/Jeep/Dodge code: the battery or module supply was disconnected recently. Informational.'],
];

const notes: BrandRow[] = [
  ['P0171', 'medium', 'fuelTrim', 'Bank 1 too lean. On American-brand engines check for vacuum leaks (intake gaskets, PCV hose) and clean the MAF sensor first.', ['Leaking intake manifold gasket or PCV elbow']],
  ['P0174', 'medium', 'fuelTrim', 'Bank 2 too lean. When P0171 is stored too, look for a cause shared by both banks: vacuum leak, dirty MAF or low fuel pressure.', ['Leaking intake manifold gasket or PCV elbow']],
  ['P0300', 'high', 'misfire', 'Random misfire. Check plugs, coils and vacuum leaks first; on V8 engines with cylinder deactivation also check for a collapsed lifter.', ['Collapsed lifter on engines with cylinder deactivation'], 'Drive gently to a workshop. Stop if the check-engine light is flashing.'],
  ['P0700', 'medium', 'trans', 'The transmission module stored its own fault. Read the TCM codes with the module scan and check fluid level and condition.'],
];

export const american: DtcInfo[] = [...build(gm, GM), ...build(ford, FORD), ...build(fca, FCA), ...buildBrandNotes(notes, ALL)];
