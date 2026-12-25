import { lookup } from '../data/dtc';

export interface Snapshot {
  codes: string[];
  /** freeze frame of the first fault and current live values, by PID */
  freeze: Record<number, number>;
  live: Record<number, number>;
  battery?: number;
  make?: string;
}

export interface Cause {
  id: string;
  title: string;
  /** codes this cause accounts for */
  explains: string[];
  evidence: string[];
  checks: string[];
  fix: string;
  /** do not drive until repaired */
  stop?: boolean;
  /** probably follows from another cause in the list */
  consequence?: boolean;
}

interface Rule {
  id: string;
  title: string;
  codes: RegExp;
  /** at least this many different codes */
  min?: number;
  /** repair order: supply and bus first, consequences last */
  stage: number;
  checks: string[];
  fix: string;
  stop?: boolean;
  /** extra clues; return undefined to drop the rule */
  look?: (s: Snapshot, hit: string[]) => { evidence?: string[]; consequence?: boolean; title?: string; alsoExplains?: RegExp } | undefined;
}

const has = (s: Snapshot, re: RegExp) => s.codes.some((c) => re.test(c));
const at = (s: Snapshot, pid: number) => s.freeze[pid] ?? s.live[pid];
const MISFIRE = /^P03(0\d|1[0-2])$/;
const LEAN = /^P(0171|0174|2187|2189|2177|2179)$/;

const RULES: Rule[] = [
  {
    id: 'supply', title: 'Weak battery, charging fault or bad ground', codes: /^(P056[0-3]|P0620|P0621|P0622|B1318|U3003|C0800|C0900)$/, stage: 0,
    checks: ['Measure the battery: 12.4 V or more at rest, 13.8-14.7 V with the engine running.', 'Load test the battery and clean both terminals.', 'Measure the voltage drop from the engine block to battery minus while cranking: below 0.2 V.', 'Check the alternator belt and the alternator plug.'],
    fix: 'Repair the supply first. Low voltage alone can set codes in many control units, so clear and read again afterwards.',
    look: (s) => ({ evidence: s.battery !== undefined ? [`Battery voltage is ${s.battery.toFixed(1)} V`] : [] }),
  },
  {
    id: 'bus', title: 'Data bus fault or a control unit without power', codes: /^U0[01]\d\d$/, min: 2, stage: 0,
    checks: ['Find the one control unit that all the others report as missing and check its fuse, power and ground.', 'With the battery disconnected, measure between pins 6 and 14 of the OBD port: about 60 ohm.', 'Unplug recently added devices (alarm, tracker, radio) and test again.', 'Look for water in connectors under the carpet and in the engine bay.'],
    fix: 'Restore power or the damaged bus wire. Replace a control unit only after its supply and wiring are proven good.',
  },
  {
    id: 'reference', title: 'Sensor supply (5 V reference) shorted', codes: /^P(064[1-3]|065[1-3]|069[7-9]|06A3)$/, stage: 0,
    checks: ['Measure the 5 V supply at one of the affected sensors.', 'Unplug the sensors on this supply one by one until 5 V returns: the last one is shorted.', 'Check the harness where it touches the exhaust or the engine block.'],
    fix: 'Replace the shorted sensor or repair the wire. Other sensor codes stored at the same time normally disappear.',
    look: () => ({ alsoExplains: /^P(01[0-2]\d|0190|0191|0192|0193|05[23]\d|2122|2127|2138|2135)$/ }),
  },
  {
    id: 'oil', title: 'Oil pressure too low', codes: /^P(052[0-4]|06DD|164A)$/, stage: 1, stop: true,
    checks: ['Switch the engine off and check the oil level.', 'Measure the real oil pressure with a mechanical gauge before restarting for longer.', 'Pressure is good: replace the pressure sensor and check its plug.', 'Pressure is low: check the filter, the pickup strainer and the pump.'],
    fix: 'Repair what the mechanical gauge shows. Running without oil pressure destroys the engine within minutes.',
  },
  {
    id: 'cooling-hot', title: 'Engine overheating', codes: /^P(0217|0218|1299|2181|0480|0481|0691|0692)$/, stage: 1, stop: true,
    checks: ['Let the engine cool down, then check the coolant level.', 'Pressure test the system and look for leaks.', 'Check that the fan runs with the air conditioning on.', 'Check the thermostat and the water pump flow.', 'Bubbles in the coolant or white smoke: test for a leaking head gasket.'],
    fix: 'Repair the leak, fan, thermostat or pump and bleed the system.',
    look: (s) => ({ evidence: at(s, 0x05) !== undefined ? [`Coolant temperature is ${Math.round(at(s, 0x05))} °C`] : [] }),
  },
  {
    id: 'thermostat', title: 'Thermostat stuck open', codes: /^P(0125|0128|0126)$/, stage: 3,
    checks: ['Check the coolant level.', 'From a cold start the coolant should reach 80 °C within about 10-15 minutes of driving.', 'Feel the lower radiator hose: it must stay cool until the engine is warm.', 'Compare the temperature sensor with an infrared thermometer.'],
    fix: 'Replace the thermostat and refill the correct coolant.',
    look: (s) => ({ evidence: at(s, 0x05) !== undefined ? [`Coolant was ${Math.round(at(s, 0x05))} °C`] : [] }),
  },
  {
    id: 'timing', title: 'Camshaft timing: chain, belt or adjuster', codes: /^P(001[0-9]|002[0-9]|1349|1345|1341|000[89])$/, stage: 2,
    checks: ['Check the oil level and condition: old or low oil is a common cause of adjuster codes.', 'Test the oil control valve (resistance and free movement) and its filter screen.', 'P0016-P0019: compare crankshaft and camshaft signals with a scope, or check the timing marks.', 'Listen for chain rattle in the first seconds after a cold start.'],
    fix: 'Change the oil and clean or replace the control valve first. Replace a stretched chain with guides and tensioner. Do not keep driving with a rattling chain.',
    look: () => ({ alsoExplains: /^P03(35|36|4[0-9])$/ }),
  },
  {
    id: 'crank-cam', title: 'Crankshaft or camshaft sensor signal', codes: /^P03(3[5-9]|4[0-9]|6[5-9]|9[0-4])$/, stage: 2,
    checks: ['Watch engine speed while cranking: 0 rpm points to the crankshaft sensor circuit.', 'Check the sensor plug for oil and the wire near the exhaust.', 'Check the gap and the toothed wheel for damage or metal dust.', 'Both sensors reported together: check their common supply, then the timing chain or belt.'],
    fix: 'Repair the wiring or fit an original-quality sensor. Cheap copies often cause the same code again.',
    look: (_, hit) => ({ evidence: hit.some((c) => /^P033/.test(c)) && hit.some((c) => /^P034/.test(c)) ? ['Both sensors are reported: a shared supply or a jumped timing chain fits better than two dead sensors'] : [] }),
  },
  {
    id: 'boost', title: 'Boost leak or turbo control fault', codes: /^P(0299|0234|0235|0236|0243|0244|0245|0246|2262|2263|0033|0034|0035|2563|0045|0046)$/, stage: 3,
    checks: ['Look for oily or loose hoses between turbo, intercooler and throttle.', 'Smoke or pressure test the intake up to about 1 bar.', 'Test the wastegate or vane actuator: it must move smoothly over its full travel.', 'Check the vacuum lines and the boost control valve.', 'Last: check the turbo shaft for play and the wheel for damage.'],
    fix: 'Seal the leak or replace the hose, valve or actuator. Replace the turbo only when these are proven good.',
    look: (s, hit) => ({
      evidence: [...(hit.includes('P0299') && has(s, LEAN) ? ['Low boost together with a lean mixture: air measured by the sensor escapes before the engine'] : []), ...(at(s, 0x0b) !== undefined && at(s, 0x04) > 60 ? [`Manifold pressure was only ${Math.round(at(s, 0x0b))} kPa at ${Math.round(at(s, 0x04))} % load`] : [])],
      alsoExplains: hit.includes('P0299') ? /^P(0171|0174|010[16]|1101)$/ : undefined,
    }),
  },
  {
    id: 'lean', title: 'Unmetered air or too little fuel', codes: LEAN, stage: 3,
    checks: ['Smoke test the intake, including the crankcase breather and brake booster hose.', 'Clean the air flow sensor with the proper spray and compare its value with the specification.', 'Measure fuel pressure at idle and under load.', 'Look at the long-term trim at idle and at 2500 rpm: high only at idle = air leak, high under load = fuel delivery or air flow sensor.'],
    fix: 'Seal the leak or restore fuel pressure, then clear the codes so the fuel trims are learned again.',
    look: (s, hit) => ({
      evidence: [
        ...(at(s, 0x07) !== undefined ? [`Long-term fuel trim is ${at(s, 0x07) > 0 ? '+' : ''}${at(s, 0x07).toFixed(1)} %${at(s, 0x07) > 10 ? ': the engine adds a lot of fuel' : ''}`] : []),
        ...(hit.includes('P0171') && hit.includes('P0174') ? ['Both banks are lean: look for a common cause (air flow sensor, fuel pressure, large leak) before the single bank'] : []),
        ...(has(s, /^P(0087|0191|0230|0627)$/) ? ['A fuel pressure code is stored too: start with the fuel supply'] : []),
      ],
      alsoExplains: /^P(0300|0101|0087)$/,
    }),
  },
  {
    id: 'fuel-pressure', title: 'Fuel pressure too low or too high', codes: /^P(008[78]|0089|019[0-4]|0230|0231|0627|1093|2293|2294)$/, stage: 3,
    checks: ['Compare target and actual rail pressure while accelerating.', 'Measure the low-pressure supply before the high-pressure pump.', 'Replace an old fuel filter.', 'Diesel: do an injector leak-back test.', 'Check the pressure regulator and the sensor plug.'],
    fix: 'Replace the part that fails the test: filter, low-pressure pump, regulator, injectors, high-pressure pump.',
  },
  {
    id: 'rich', title: 'Too much fuel', codes: /^P(0172|0175|2188|2190|2178|2180)$/, stage: 3,
    checks: ['Check the air filter and clean the air flow sensor.', 'Compare the coolant temperature with the real one: a sensor that reads cold enriches the mixture.', 'Check for a leaking injector and too high fuel pressure.', 'Smell the oil: fuel in the oil also makes the mixture rich.', 'Check that the EVAP purge valve closes.'],
    fix: 'Replace the leaking injector, sensor or valve. Change the oil when it contains fuel.',
    look: (s) => ({ evidence: at(s, 0x07) !== undefined ? [`Long-term fuel trim is ${at(s, 0x07).toFixed(1)} %`] : [] }),
  },
  {
    id: 'misfire', title: 'Misfire', codes: MISFIRE, stage: 4,
    checks: ['Move the coil of the affected cylinder to another one. The code follows the coil: replace it.', 'Do the same with the spark plug; check its gap and colour.', 'Swap the injector or listen to it and measure its resistance.', 'Measure compression: all cylinders within about 10-15 % of each other.', 'Several cylinders at once: check fuel pressure and air leaks first.'],
    fix: 'Replace the part the swap test points to. Do not drive long distances with a flashing engine light: unburned fuel melts the catalytic converter.',
    look: (s, hit) => {
      const cyl = hit.filter((c) => c !== 'P0300').map((c) => Number(c.slice(3)));
      return {
        title: cyl.length === 1 ? `Misfire on cylinder ${cyl[0]}: coil, plug, injector or compression` : 'Misfire on several cylinders',
        evidence: [
          cyl.length === 1 ? 'Only one cylinder is named: the cause is most likely on this cylinder' : cyl.length ? `Cylinders ${cyl.join(', ')} are named: look for something they share` : 'No single cylinder is named: look for a common cause (fuel, air, timing)',
          ...(at(s, 0x0c) !== undefined ? [`First recorded at ${Math.round(at(s, 0x0c))} rpm${at(s, 0x04) !== undefined ? ` and ${Math.round(at(s, 0x04))} % load` : ''}`] : []),
        ],
        consequence: cyl.length === 0 && has(s, LEAN),
      };
    },
  },
  {
    id: 'knock', title: 'Engine knock or knock sensor', codes: /^P(032[4-9]|033[0-4]|1326)$/, stage: 2,
    checks: ['Fill up with the fuel grade given by the manufacturer.', 'Listen for a deep knock that follows engine speed: stop driving if there is one.', 'Check the oil level and look for metal in the oil.', 'Check the knock sensor torque and plug.'],
    fix: 'A quiet engine needs the sensor or wiring repaired. A knocking engine needs the bearings inspected before it is driven again.',
    look: (_, hit) => ({ title: hit.includes('P1326') ? 'Connecting rod bearing wear detected (Hyundai / Kia knock detection)' : undefined }),
  },
  {
    id: 'throttle', title: 'Throttle body or accelerator pedal', codes: /^P(012[0-4]|022[0-9]|2100|2101|2110|2111|2112|2118|2119|2122|2123|2127|2128|2135|2138|0638|050[5-7])$/, stage: 3,
    checks: ['Clean the throttle plate and run the basic setting (adaptation).', 'Compare both pedal signals: they must rise together without jumps.', 'Check the plugs for oil, water and bent pins.', 'Check the 5 V supply of both sensors.'],
    fix: 'Clean and adapt first; replace the throttle body or pedal when the signal jumps.',
  },
  {
    id: 'maf', title: 'Air flow or manifold pressure sensor', codes: /^P(010[0-9]|1101)$/, stage: 3,
    checks: ['Check the air filter and the hose after the sensor for cracks.', 'Clean the sensor with the proper spray.', 'Ignition on, engine off: manifold pressure must equal the weather pressure (about 100 kPa at sea level).', 'Check supply, ground and signal at the plug.'],
    fix: 'Repair the hose or wiring; replace the sensor when its value stays wrong.',
  },
  {
    id: 'egr', title: 'EGR valve or passage blocked', codes: /^P(040[0-9]|1406|2413|0486|0487|0488|0489|0490)$/, stage: 3,
    checks: ['Command or press the valve open at idle: the engine must run rough or stall.', 'Remove the valve and check it and the passages for carbon.', 'Check the EGR cooler for leaks (coolant loss, white deposits).', 'Check the vacuum supply or the motor and its plug.'],
    fix: 'Clean or replace the valve and clean the passages. The system has to keep working for the emission test.',
  },
  {
    id: 'flap', title: 'Intake manifold flap', codes: /^P(200[4-9]|201[0-9]|202[01])$/, stage: 3,
    checks: ['Move the flap lever by hand: it must move freely over its full travel.', 'Check for a worn lever or broken end stop.', 'Check the vacuum actuator with a hand pump, or the motor plug.', 'Look for heavy carbon in the ports.'],
    fix: 'Clean the ports and repair the lever, or replace the manifold when the shafts are worn.',
  },
  {
    id: 'dpf', title: 'Diesel particulate filter loaded', codes: /^P(2002|2003|242F|2463|2452|2453|2454|2455|244A|244B|1471|2458|2459)$/, stage: 5,
    checks: ['Read soot mass and differential pressure at idle and at 3000 rpm.', 'Check the hoses and the sensor for the differential pressure.', 'Find out why the filter could not clean itself: short trips, EGR, injector, boost leak or thermostat faults.', 'When the soot mass is below the limit, start a regeneration with a workshop tool.'],
    fix: 'Repair the original fault first, then regenerate, professionally clean or replace the filter. Removing it is illegal on the road.',
    look: (s) => (has(s, /^P(0299|040\d|0128|0201|0202|0203|0204)$/) ? { consequence: true, evidence: ['Another stored fault prevents the filter from cleaning itself'] } : {}),
  },
  {
    id: 'scr', title: 'AdBlue / NOx system', codes: /^P(20EE|20E8|204F|2200|2201|2202|229F|2BA[79]|203F|20FE|208A|2047|1314)$/, stage: 5,
    checks: ['Check the AdBlue level and quality (32.5 % with a refractometer).', 'Measure the injected quantity into a measuring glass.', 'Look for white crystals at the injector and in the pipe.', 'Compare the NOx sensors before and after the catalytic converter.'],
    fix: 'Clean or replace the dosing injector, pump or NOx sensor. Fill only ISO 22241 AdBlue.',
  },
  {
    id: 'o2', title: 'Oxygen sensor, heater or its wiring', codes: /^P(00[3-6]\d|01[3-6]\d|219[5-9]|22[34]\d|2A0\d)$/, stage: 4,
    checks: ['Heater code: check the fuse, then the heater resistance (usually 2-15 ohm).', 'Check the wire for contact with the exhaust.', 'Look for exhaust leaks before the sensor.', 'Watch the signal: a front sensor must react within a second to more fuel.'],
    fix: 'Repair the wiring or leak, or replace the sensor of the named bank and position.',
  },
  {
    id: 'cat', title: 'Catalytic converter efficiency too low', codes: /^P(04[23]\d)$/, stage: 5,
    checks: ['Repair misfires and mixture faults first, then clear and drive again.', 'Look for exhaust leaks up to the rear oxygen sensor.', 'Watch the rear oxygen sensor when warm: a steady signal means the converter works, fast swings mean it is worn.', 'Compare the temperature before and after the converter.'],
    fix: 'Replace the converter only after the cause of its damage is repaired, otherwise the new one fails too.',
    look: (s) => {
      const why = [...(has(s, MISFIRE) ? ['misfire'] : []), ...(has(s, LEAN) ? ['lean mixture'] : []), ...(has(s, /^P017[25]$/) ? ['rich mixture'] : [])];
      return why.length ? { consequence: true, evidence: [`Also stored: ${why.join(' and ')}. This damages the converter or falsifies its test`] } : {};
    },
  },
  {
    id: 'evap', title: 'Fuel vapour system leak', codes: /^P(044\d|045\d|049[6-9]|145[05-7]|2418|2419|2420)$/, stage: 5,
    checks: ['Check that the fuel cap clicks and its seal is intact.', 'Smoke test the system.', 'Purge valve: must hold vacuum without power.', 'Vent valve: check for dirt and corrosion.'],
    fix: 'Replace the cap, hose or valve that leaks.',
  },
  {
    id: 'glow', title: 'Glow plug system', codes: /^P(038[0-4]|067\d|068[0-4])$/, stage: 4,
    checks: ['Measure each glow plug: usually below 2 ohm.', 'Check the supply at the plugs during preheating.', 'Check the glow control unit and its fuse.'],
    fix: 'Replace the open glow plugs, preferably with a warm engine so they do not snap.',
  },
  {
    id: 'injector', title: 'Injector circuit', codes: /^P(02[0-1]\d|026[1-9]|027\d|028\d|029[0-8]|062[89]|214[6-9]|215\d)$/, stage: 4,
    checks: ['Check the injector plug and the harness under the cover for chafing or oil.', 'Compare the resistance with the other injectors.', 'Swap two injectors where possible and see if the code moves.'],
    fix: 'Repair the harness or replace the injector. Many diesel and direct injectors must be coded afterwards.',
  },
  {
    id: 'trans', title: 'Transmission', codes: /^P(07\d\d|08\d\d|09\d\d|17\d\d|27\d\d)$/, stage: 3,
    checks: ['Check the fluid level at the specified temperature and its colour and smell.', 'Look for a leaking or oily plug at the transmission.', 'Read line pressure and the clutch adaptation values.', 'Compare input and output speed while driving.'],
    fix: 'Start with fluid, filter and plug, then the solenoid or valve body the code names. Reset the adaptation afterwards.',
  },
  {
    id: 'hybrid', title: 'High-voltage system', codes: /^P(0A\w\w|0B\w\w|0C\w\w|0D\w\w|1A\w\w|3000)$/, stage: 1, stop: true,
    checks: ['Do not touch orange cables. Only trained staff may open the system.', 'Check the battery cooling fan and its filter.', 'Compare the voltages of all battery blocks.', 'Measure the insulation resistance with the right tool.'],
    fix: 'Have a workshop with high-voltage training repair the named component.',
  },
  {
    id: 'wheel', title: 'Wheel speed sensor', codes: /^C00(3[0-9A-F]|4[0-9A-F]|5[0-8])$/, stage: 3,
    checks: ['Compare all four wheel speeds in live data while driving slowly.', 'Check the wire where it bends with the suspension.', 'Clean the sensor tip; check the ring or magnetic bearing seal.', 'Check the wheel bearing for play.'],
    fix: 'Replace the sensor, wire or bearing with its built-in ring.',
  },
  {
    id: 'airbag', title: 'Airbag or belt tensioner circuit', codes: /^B(00\d\d|1[0-9A-F]\d\d)$/, stage: 1,
    checks: ['Do not measure airbag connectors with a multimeter: it can fire the airbag.', 'Disconnect the battery and wait at least 10 minutes before touching a plug.', 'Check the yellow plugs under the seats.', 'Steering wheel codes: check the clock spring; horn and wheel buttons often fail too.'],
    fix: 'Have the named circuit repaired. Until then the airbag may not work in a crash.',
  },
];

/** Group the stored codes into probable root causes, in the order in which they should be repaired. */
export function findCauses(input: Snapshot): Cause[] {
  const s = { ...input, codes: [...new Set(input.codes)] };
  const found: { rule: Rule; cause: Cause }[] = [];
  for (const rule of RULES) {
    const hit = s.codes.filter((c) => rule.codes.test(c));
    if (hit.length < (rule.min ?? 1)) continue;
    const extra = rule.look ? rule.look(s, hit) : {};
    if (!extra) continue;
    const also = extra.alsoExplains ? s.codes.filter((c) => extra.alsoExplains!.test(c) && !hit.includes(c)) : [];
    found.push({
      rule,
      cause: { id: rule.id, title: extra.title ?? rule.title, explains: [...hit, ...also], evidence: extra.evidence ?? [], checks: rule.checks, fix: rule.fix, stop: rule.stop, consequence: extra.consequence },
    });
  }
  // A cause whose codes are all explained by an earlier repair is listed as its consequence.
  found.sort((a, b) => Number(!!a.cause.consequence) - Number(!!b.cause.consequence) || a.rule.stage - b.rule.stage || b.cause.explains.length - a.cause.explains.length);
  const seen = new Set<string>();
  for (const { cause } of found) {
    if (seen.size && cause.explains.every((c) => seen.has(c))) cause.consequence = true;
    if (!cause.consequence) cause.explains.forEach((c) => seen.add(c));
  }
  const out = [...found.filter((f) => !f.cause.consequence), ...found.filter((f) => f.cause.consequence)].map((f) => f.cause);
  const covered = new Set(out.flatMap((c) => c.explains));
  for (const code of s.codes.filter((c) => !covered.has(c))) {
    const info = lookup(code, s.make);
    out.push({ id: code, title: info.title, explains: [code], evidence: [], checks: info.causes.map((c) => `Check: ${c}`), fix: info.fixes.join('. '), stop: info.severity === 'critical' });
  }
  return out;
}
