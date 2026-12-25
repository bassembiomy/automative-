import type { Severity } from '../data/dtc';

export type FaultId =
  | 'misfire' | 'crank-imbalance' | 'mounts' | 'rod-knock' | 'valve-tick' | 'detonation' | 'diesel-knock' | 'exhaust-leak' | 'rattle' | 'air-leak'
  | 'belt-squeal' | 'accessory-whine' | 'high-whine' | 'wheel-imbalance' | 'tyre-shape' | 'wheel-bearing' | 'tyre-hum' | 'propshaft' | 'u-joint'
  | 'cv-joint' | 'brake-judder' | 'brake-squeal';

/** Rotation speeds (Hz) known for a recording. */
export interface Rates {
  crank?: number;
  /** firing order, i.e. combustion events per crank turn (cylinders / 2) */
  firingOrder?: number;
  wheel?: number;
  prop?: number;
}

export interface ChartRow {
  id: FaultId;
  title: string;
  group: 'Engine' | 'Accessories' | 'Wheels & tyres' | 'Driveline' | 'Brakes';
  severity: Severity;
  /** what the amplitude spectrum shows */
  signature: string;
  /** expected frequencies for the given speeds, empty when the speed is unknown */
  expected: (r: Rates) => number[];
  causes: string[];
  /** ordered checks that separate this fault from look-alikes */
  checks: string[];
  fix: string;
  canDrive: string;
  /** trouble codes that support this diagnosis */
  codes?: RegExp;
}

const crank = (...orders: number[]) => (r: Rates) => (r.crank ? orders.map((o) => o * r.crank!) : []);
const firing = (...m: number[]) => (r: Rates) => (r.crank && r.firingOrder ? m.map((o) => o * r.crank! * r.firingOrder!) : []);
const wheel = (...m: number[]) => (r: Rates) => (r.wheel ? m.map((o) => o * r.wheel!) : []);
const prop = (...m: number[]) => (r: Rates) => (r.prop ? m.map((o) => o * r.prop!) : []);
const none = () => [];

/** Troubleshooting chart: vibration signature -> source -> what to check. */
export const CHART: ChartRow[] = [
  {
    id: 'misfire', title: 'Misfire / one weak cylinder', group: 'Engine', severity: 'high',
    signature: 'Peaks at half orders of crank speed (0.5x, 1.5x, 2.5x) next to the firing frequency; uneven, loping beat',
    expected: crank(0.5, 1.5),
    causes: ['Worn spark plug or failed ignition coil', 'Clogged or leaking injector', 'Low compression in one cylinder', 'Vacuum leak near one intake port'],
    checks: ['Read the trouble codes: P0301-P0312 names the cylinder', 'Unplug one coil (petrol) or injector (diesel) at a time: the bad cylinder makes no difference to the sound', 'Swap the suspect coil or plug with its neighbour and record again', 'Compression or leak-down test if ignition and fuel are fine'],
    fix: 'Replace the failed plug, coil or injector; repair the compression fault if that is the cause.',
    canDrive: 'Drive gently to a workshop only. Stop if the check-engine light flashes: raw fuel destroys the catalytic converter.',
    codes: /^P03(0\d|1[0-46])$|^P035\d$|^P02(0\d|1[0-2]|[6-9]\d)$/,
  },
  {
    id: 'crank-imbalance', title: 'Crankshaft-speed imbalance (pulley, flywheel, clutch)', group: 'Engine', severity: 'medium',
    signature: 'Dominant peak at 1x crank speed that rises with rpm, also at standstill',
    expected: crank(1),
    causes: ['Crank pulley / harmonic damper with separated rubber', 'Dual-mass flywheel or clutch pressure plate out of balance', 'Damaged torque converter or flexplate', 'Fan or accessory pulley running out of true'],
    checks: ['Rev in neutral: if it follows rpm without the car moving, the wheels are ruled out', 'Watch the crank pulley for wobble with the engine idling', 'Press the clutch pedal: a change points to clutch or flywheel', 'Remove the accessory belt briefly (seconds only) and record again'],
    fix: 'Replace the damper or pulley, or the flywheel/clutch parts that run out of balance.',
    canDrive: 'Short trips are possible, but a failing damper or flywheel can break. Have it checked soon.',
  },
  {
    id: 'mounts', title: 'Firing pulses passed to the body (engine / gearbox mounts)', group: 'Engine', severity: 'medium',
    signature: 'One very strong clean peak at the firing frequency with little else: smooth but strong booming',
    expected: firing(1),
    causes: ['Collapsed or oil-leaking engine or gearbox mount', 'Exhaust touching the body', 'Idle speed too low'],
    checks: ['Compare P/N with D (brake held): much worse in gear points to the mounts', 'Look for cracked rubber or leaking fluid on the mounts', 'Check that the exhaust hangs free', 'Compare the idle speed with the specification'],
    fix: 'Replace the collapsed mount or free the exhaust. Every engine has this peak, so confirm that the vibration is really felt.',
    canDrive: 'Safe for short trips. A broken mount should be replaced soon.',
    codes: /^P050[56]$/,
  },
  {
    id: 'rod-knock', title: 'Deep engine knock (rod or main bearing, piston)', group: 'Engine', severity: 'critical',
    signature: 'Heavy impacts in 300-2500 Hz that repeat once per crank turn (1x) or every second turn (0.5x)',
    expected: crank(0.5, 1),
    causes: ['Worn connecting-rod or main bearing', 'Piston slap or worn piston pin', 'Low oil level or pressure', 'Loose flywheel or torque converter bolts'],
    checks: ['Stop the engine and check the oil level', 'Measure oil pressure with a mechanical gauge', 'Listen under load at about 2000 rpm: bearing knock gets louder', 'Disable one cylinder at a time: rod knock becomes quieter on the bad cylinder', 'Look for metal flakes in the oil and filter'],
    fix: 'Do not keep running it. Bearing or piston repair, or engine replacement, depending on the damage.',
    canDrive: 'Stop the engine. Continued running can destroy it: have the car towed.',
    codes: /^P1326$|^P052[0-4]$|^P032[4-9]$|^P033[0-4]$/,
  },
  {
    id: 'valve-tick', title: 'Valve-train tick (lifter, rocker, cam follower)', group: 'Engine', severity: 'medium',
    signature: 'Light, sharp clicks above 2500 Hz at half crank speed (0.5x) and its multiples',
    expected: crank(0.5),
    causes: ['Collapsed or dirty hydraulic lifter', 'Excess valve clearance', 'Worn cam lobe or follower', 'Low or wrong oil', 'Spark plug leaking past its seat'],
    checks: ['Check the oil level and grade', 'See if it fades when the engine is warm (lifters fill)', 'Listen along the valve cover with a stethoscope', 'Check valve clearance if it is adjustable'],
    fix: 'Correct the oil first; then adjust the valves or replace the lifter or follower.',
    canDrive: 'Drive gently after checking the oil level. Have it checked soon.',
    codes: /^P001[1-4]$|^P052[0-4]$/,
  },
  {
    id: 'detonation', title: 'Spark knock / pinging', group: 'Engine', severity: 'high',
    signature: 'Metallic bursts above 2500 Hz at the firing frequency, only under load',
    expected: firing(1),
    causes: ['Fuel with too low octane', 'Lean mixture', 'Carbon deposits', 'Engine running hot', 'Faulty knock sensor'],
    checks: ['Try higher-octane fuel and record again under the same load', 'Read codes and fuel trims (lean?)', 'Check the coolant temperature', 'Inspect for carbon with a borescope'],
    fix: 'Use the right fuel, cure the lean or hot condition, clean deposits, repair the knock sensor circuit.',
    canDrive: 'Avoid full load and high rpm until fixed: pinging can melt or crack pistons.',
    codes: /^P032[4-9]$|^P033[0-4]$|^P0171$|^P0174$|^P23(3[6-9]|4[0-7])$/,
  },
  {
    id: 'diesel-knock', title: 'Diesel combustion knock / injector clatter', group: 'Engine', severity: 'medium',
    signature: 'Hard bursts at the firing frequency. A certain level is normal on every diesel',
    expected: firing(1),
    causes: ['Injector over-fuelling or leaking', 'Air or water in the fuel', 'Wrong injection timing', 'Failed glow plugs when cold'],
    checks: ['Compare with an identical healthy car or an older recording', 'Read injector correction values', 'Disable injectors one at a time', 'Check the fuel filter for water and the lines for air bubbles'],
    fix: 'Service the fuel filter; test or replace the faulty injector.',
    canDrive: 'Usually safe if the level is normal. Have it checked if it became louder recently.',
    codes: /^P02(0\d|1[0-2]|[6-9]\d)$|^P067[0-6]$|^P008[78]$/,
  },
  {
    id: 'exhaust-leak', title: 'Exhaust leak near the engine (puffing)', group: 'Engine', severity: 'medium',
    signature: 'Hiss above 2500 Hz that pulses at the firing frequency',
    expected: firing(1),
    causes: ['Leaking manifold gasket or cracked manifold', 'Broken manifold stud', 'Leaking flex pipe or flange'],
    checks: ['Listen at a cold start: it is loudest then and may fade when hot', 'Look for black soot marks at the joints', 'Hold a rag over the tailpipe for a moment: the leak becomes louder', 'Rule out normal injector ticking on direct-injection engines'],
    fix: 'Replace the gasket, stud or cracked part.',
    canDrive: 'Keep the windows open and do not leave the engine running in a closed space: exhaust gas is poisonous.',
    codes: /^P013\d$|^P04[23]0$|^P0171$/,
  },
  {
    id: 'rattle', title: 'Irregular rattle (heat shield, chain, loose part)', group: 'Engine', severity: 'medium',
    signature: 'Impacts without a fixed rhythm: high peaks but no clear order',
    expected: none,
    causes: ['Loose heat shield, bracket or exhaust clamp', 'Loose timing chain or weak tensioner (cold start)', 'Broken catalyst substrate', 'Worn suspension joint on rough roads'],
    checks: ['Tap the cold exhaust and heat shields with a rubber mallet', 'Record a cold start: a chain rattles for the first seconds', 'Check the crank/cam correlation codes P0016-P0019', 'On the road, compare smooth and rough surfaces'],
    fix: 'Secure or replace the loose part; replace the chain and tensioner when they are worn.',
    canDrive: 'A shield is harmless; a rattling timing chain is not. Find the source before long trips.',
    codes: /^P001[6-9]$|^P000[89]$/,
  },
  {
    id: 'air-leak', title: 'Hiss (vacuum, boost or air leak)', group: 'Engine', severity: 'medium',
    signature: 'Steady broadband noise above 3000 Hz without rhythm or single tone',
    expected: none,
    causes: ['Split vacuum or PCV hose', 'Leaking intake gasket', 'Loose or split turbo hose', 'Normal noise: fan, wind or road'],
    checks: ['Record again with the climate fan off and windows closed', 'Smoke-test the intake', 'Check fuel trims: strongly positive at idle means a vacuum leak', 'Inspect turbo hoses for oil traces'],
    fix: 'Replace the split hose or gasket.',
    canDrive: 'Usually safe for short trips. Expect rough idle or low power.',
    codes: /^P017[14]$|^P050[57]$|^P0299$|^P2279$|^P218[79]$|^P2177$/,
  },
  {
    id: 'belt-squeal', title: 'Drive belt noise (squeal, chirp, slip)', group: 'Accessories', severity: 'medium',
    signature: 'Single strong tone about 1000-4500 Hz, often at cold start or when steering',
    expected: none,
    causes: ['Worn, glazed or wet accessory belt', 'Weak belt tensioner', 'Misaligned or seizing pulley (alternator, A/C, pump)'],
    checks: ['Spray a little water on the ribbed side: noise stops for a moment = alignment; gets louder = tension', 'Switch A/C, lights and steering load on and off', 'With the engine off, spin each pulley by hand'],
    fix: 'Replace the belt together with the weak tensioner or noisy pulley.',
    canDrive: 'Drive to a workshop soon. If the belt breaks you lose charging and maybe cooling and steering assist.',
    codes: /^P0562$|^P250[2-4]$/,
  },
  {
    id: 'accessory-whine', title: 'Pump, alternator or gear whine', group: 'Accessories', severity: 'medium',
    signature: 'Single tone about 250-1000 Hz that follows rpm (or road speed for gears)',
    expected: none,
    causes: ['Low power-steering fluid or worn pump', 'Worn alternator, water pump or idler bearing', 'Gearbox or differential bearing/gear wear', 'In-tank fuel pump'],
    checks: ['Record at two engine speeds: the tone must move with rpm', 'Turn the steering at standstill: pump whine changes', 'Coast in neutral: a tone that stays belongs to the driveline', 'Check fluid levels', 'Listen at each accessory with a stethoscope'],
    fix: 'Top up or replace the fluid, then replace the noisy accessory or bearing.',
    canDrive: 'Normally yes for short trips. Low gearbox oil or a failing water pump needs attention at once.',
    codes: /^P0562$|^P250[2-4]$/,
  },
  {
    id: 'high-whine', title: 'High whistle (turbo, boost leak, electric drive)', group: 'Accessories', severity: 'medium',
    signature: 'Single tone above about 4500 Hz',
    expected: none,
    causes: ['Worn turbocharger bearing or damaged wheel', 'Boost leak at a clamp or gasket', 'Alternator electrical noise', 'Normal inverter noise on hybrids and electric cars'],
    checks: ['Check if the tone rises with boost', 'Check the turbo shaft for play with the engine off', 'Pressure-test the boost pipes', 'Record with headlights and heated screen on and off'],
    fix: 'Seal the boost leak or replace the turbocharger if the shaft has play.',
    canDrive: 'Avoid high load until a turbo fault is ruled out.',
    codes: /^P0299$|^P0234$|^P226[1-3]$|^P0049$/,
  },
  {
    id: 'wheel-imbalance', title: 'Wheel out of balance', group: 'Wheels & tyres', severity: 'medium',
    signature: 'Peak at 1x wheel speed; strongest at one road speed, often 90-120 km/h',
    expected: wheel(1),
    causes: ['Lost balance weight', 'Mud or snow inside the rim', 'Bent rim', 'Uneven tyre wear'],
    checks: ['Coast in neutral at the same speed: vibration stays = wheels', 'Steering wheel shakes = front, seat shakes = rear', 'Clean the inside of the rims', 'Balance all wheels, road-force balance if possible'],
    fix: 'Balance the wheels; straighten or replace a bent rim.',
    canDrive: 'Yes at moderate speed. Fix it soon: it wears tyres and suspension.',
  },
  {
    id: 'tyre-shape', title: 'Out-of-round or flat-spotted tyre', group: 'Wheels & tyres', severity: 'high',
    signature: 'Strong peaks at 2x and 3x wheel speed, not only 1x',
    expected: wheel(2, 3),
    causes: ['Separated tyre belt (bulge)', 'Flat spot from hard braking or long parking', 'Bent or oval rim'],
    checks: ['Inspect every tyre for bulges and uneven tread now', 'Lift the car, spin the wheel and watch tread run-out', 'Swap front and rear wheels and record again'],
    fix: 'Replace the damaged tyre or rim.',
    canDrive: 'Do not drive on a tyre with a bulge: it can burst.',
  },
  {
    id: 'wheel-bearing', title: 'Worn wheel bearing', group: 'Wheels & tyres', severity: 'high',
    signature: 'Growl in 300-2500 Hz that pulses with wheel speed; changes when the car leans in a bend',
    expected: wheel(1, 2),
    causes: ['Worn or water-damaged wheel bearing', 'Bearing damaged by a pothole or wrong installation'],
    checks: ['Swerve gently left and right on an empty road: louder in a right bend = left bearing, and vice versa', 'Lift the car and rock the wheel at 12 and 6 o\'clock', 'Spin the wheel with a hand on the spring to feel roughness', 'Swap the tyres front to rear to rule out tread noise'],
    fix: 'Replace the bearing or hub unit.',
    canDrive: 'Short trips to a workshop only. A badly worn bearing can fail and affect steering and braking.',
    codes: /^C00(35|40|45|50)$|^C02[24]\d$/,
  },
  {
    id: 'tyre-hum', title: 'Tyre tread or bearing hum', group: 'Wheels & tyres', severity: 'low',
    signature: 'Tone at 50-90 x wheel speed (tread blocks) that follows road speed, not rpm',
    expected: (r) => (r.wheel ? [50 * r.wheel, 90 * r.wheel] : []),
    causes: ['Sawtooth or cupped tyre wear', 'Coarse or winter tread', 'Worn dampers or wrong alignment that cause the wear', 'Wheel bearing'],
    checks: ['Run a hand over the tread in both directions to feel sawtooth wear', 'Compare on a different road surface', 'Rotate the tyres and record again'],
    fix: 'Rotate or replace the tyres and correct alignment or dampers.',
    canDrive: 'Yes, if the tread and tyre condition are fine.',
  },
  {
    id: 'propshaft', title: 'Propshaft (cardan) imbalance', group: 'Driveline', severity: 'high',
    signature: 'Peak at 1x propshaft speed (wheel speed x final-drive ratio)',
    expected: prop(1),
    causes: ['Lost balance weight or dented shaft', 'Worn centre support bearing', 'Shaft refitted in the wrong position'],
    checks: ['Coast in neutral: if it stays, the engine is ruled out', 'Inspect the shaft for dents, undercoating or missing weights', 'Check the centre bearing and flexible coupling'],
    fix: 'Balance or replace the shaft; replace the centre bearing.',
    canDrive: 'Only slowly to a workshop. A failing shaft can come loose.',
  },
  {
    id: 'u-joint', title: 'Universal joint wear or wrong angle', group: 'Driveline', severity: 'high',
    signature: 'Peak at 2x propshaft speed, worse under load; clunk when taking up drive',
    expected: prop(2),
    causes: ['Worn or dry universal joint', 'Wrong driveline angle after a lift or a broken mount'],
    checks: ['Hold the shaft and twist it: feel for play in the joints', 'Look for rust dust around the bearing caps', 'Check ride height and the gearbox mount'],
    fix: 'Replace the joint and correct the angle.',
    canDrive: 'Only slowly to a workshop. A broken joint can drop the shaft.',
  },
  {
    id: 'cv-joint', title: 'Outer CV joint click', group: 'Driveline', severity: 'high',
    signature: 'Clicks that repeat in step with wheel speed while turning',
    expected: wheel(1, 6),
    causes: ['Torn boot and dry, worn outer CV joint'],
    checks: ['Drive slow full-lock circles both ways: the outer wheel side clicks', 'Inspect the boots for splits and thrown grease'],
    fix: 'Replace the CV joint or the drive shaft.',
    canDrive: 'Short, gentle trips only. A joint that breaks leaves you without drive.',
  },
  {
    id: 'brake-judder', title: 'Brake judder (disc thickness or run-out)', group: 'Brakes', severity: 'high',
    signature: 'Peaks at 1x and 2x wheel speed that appear only while braking',
    expected: wheel(1, 2),
    causes: ['Disc with uneven thickness or run-out', 'Pad deposits on the disc', 'Seized caliper', 'Rust or dirt on the hub face'],
    checks: ['Steering wheel shakes = front discs, pedal/seat = rear', 'Measure disc run-out and thickness variation', 'Check that the caliper slides move freely', 'Clean the hub face'],
    fix: 'Replace discs and pads as a set and free the caliper.',
    canDrive: 'Brake early and drive to a workshop. Do not ignore it if the pedal feels soft or the car pulls.',
  },
  {
    id: 'brake-squeal', title: 'Brake squeal', group: 'Brakes', severity: 'medium',
    signature: 'Single strong tone 1000-12000 Hz only while braking',
    expected: none,
    causes: ['Pad wear indicator touching the disc', 'Glazed pads', 'Missing anti-squeal shims or dry slide pins'],
    checks: ['Measure pad thickness first', 'Inspect discs for scoring', 'Clean and grease the slide pins and shims'],
    fix: 'Replace worn pads; clean and lubricate the hardware.',
    canDrive: 'Check pad thickness at once. Grinding metal noise means: do not drive.',
  },
];

export const CHART_MAP: ReadonlyMap<FaultId, ChartRow> = new Map(CHART.map((r) => [r.id, r]));
