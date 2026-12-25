import type { Role } from './types';

/** Never changed automatically, whatever else the name contains. */
const PROTECTED = /\b(egr|agr|dpf|fap|gpf|opf|scr|adblue|urea|nox|catalyst|catalytic|cat\b|o2 (rear|heater)|lambda (rear|post)|evap|dtc|fault|error|diagnos|knock (thresh|sens|detect)|limp|airbag|abs\b|esp\b|overheat|coolant temp|egt|exhaust gas temp|component protection|kflbts)/i;

const RULES: [RegExp, Role][] = [
  [/\b(vmax|speed (limit|governor)|max(imum)? (vehicle )?speed|geschwindigkeitsbegrenz)/i, 'speedLimit'],
  [/\b(nmax|rev(olution)? ?limit|rpm limit|engine speed limit|drehzahlbegrenz)/i, 'revLimit'],
  [/\b(smoke|rauch)/i, 'smokeLimit'],
  [/\b(rail pressure|raildruck|common rail)/i, 'railPressure'],
  [/\b((boost|turbo|charge|ladedruck)\D*(limit|max|cut|begrenz)|kfldhbn|single value boost limiter)/i, 'boostLimit'],
  [/\b(boost|charge pressure|ladedruck|ldrxn|manifold pressure (target|setpoint|desired))/i, 'boostTarget'],
  [/\b(torque\D*(limit|max)|(limit|max)\D*torque|drehmomentbegrenz)/i, 'torqueLimit'],
  [/\b(driver'?s? (wish|request|demand)|torque request|requested torque|pedal|fahrerwunsch|kfmirl)/i, 'torqueRequest'],
  [/\b(start of injection|injection (timing|advance|angle)|soi\b|spritzbeginn)/i, 'injectionTiming'],
  [/\b(ignition|spark (advance|timing)|kfzw\w*|z(ü|ue)ndwinkel)/i, 'ignition'],
  [/\b(lambda|afr\b|air.?fuel|lamfa)/i, 'lambda'],
  [/\b(inject(ion|ed) (quantity|amount|mass)|fuel (quantity|mass)|einspritzmenge)/i, 'fuelQuantity'],
];

/** Purpose of a map from its name in the definition file (TunerPro names, common Bosch names). */
export function roleOf(title: string, category = ''): Role {
  const text = title.replace(/_/g, ' ');
  if (PROTECTED.test(text) || PROTECTED.test(category)) return 'protected';
  return RULES.find(([re]) => re.test(text))?.[1] ?? 'other';
}
