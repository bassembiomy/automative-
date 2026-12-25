export type Region = 'Korean' | 'German' | 'Japanese' | 'Chinese' | 'American' | 'European' | 'Other';

export interface MakeInfo {
  name: string;
  region: Region;
  /** WMI prefixes (2 or 3 characters) used for offline VIN decoding. */
  wmi: string[];
}

export const MAKES: MakeInfo[] = [
  { name: 'Hyundai', region: 'Korean', wmi: ['KMH', '5NP', '5NM', 'KM8', 'TMA'] },
  { name: 'Kia', region: 'Korean', wmi: ['KNA', 'KND', 'KNM', 'KNC', '5XY', '5XX', 'U5Y'] },
  { name: 'Genesis', region: 'Korean', wmi: ['KMT', 'KMU'] },
  { name: 'Daewoo', region: 'Korean', wmi: ['KLA'] },
  { name: 'SsangYong', region: 'Korean', wmi: ['KPT', 'KPA', 'KPB'] },
  { name: 'Volkswagen', region: 'German', wmi: ['WVW', 'WVG', '3VW', '1VW', 'WV1', 'WV2', 'AAV'] },
  { name: 'Audi', region: 'German', wmi: ['WAU', 'WA1', 'WUA', 'TRU'] },
  { name: 'BMW', region: 'German', wmi: ['WBA', 'WBS', 'WBX', 'WBY', '5UX', '5YM', '4US'] },
  { name: 'Mini', region: 'German', wmi: ['WMW', 'WMZ'] },
  { name: 'Mercedes-Benz', region: 'German', wmi: ['WDB', 'WDD', 'WDC', 'W1K', 'W1N', 'W1V', '4JG', '55S'] },
  { name: 'Porsche', region: 'German', wmi: ['WP0', 'WP1'] },
  { name: 'Skoda', region: 'German', wmi: ['TMB'] },
  { name: 'Seat', region: 'German', wmi: ['VSS'] },
  { name: 'Cupra', region: 'German', wmi: [] }, // shares VSS with Seat
  { name: 'Smart', region: 'German', wmi: ['WME'] },
  { name: 'Opel', region: 'German', wmi: ['W0L', 'W0V'] },
  { name: 'Toyota', region: 'Japanese', wmi: ['JT', '4T', '5T', '2T', '1NX', 'SB1', 'JTD', 'JTE', 'JTM', 'JTN'] },
  { name: 'Lexus', region: 'Japanese', wmi: ['JTH', 'JTJ', '2T2'] },
  { name: 'Honda', region: 'Japanese', wmi: ['JHM', '1HG', '2HG', 'SHH', '5FN', 'SHS'] },
  { name: 'Acura', region: 'Japanese', wmi: ['19U', 'JH4', '19X'] },
  { name: 'Nissan', region: 'Japanese', wmi: ['JN', '1N', '3N', '5N1', 'SJN'] },
  { name: 'Infiniti', region: 'Japanese', wmi: ['JNK', 'JNR'] },
  { name: 'Mazda', region: 'Japanese', wmi: ['JM1', 'JM3', 'JMZ', '4F2'] },
  { name: 'Subaru', region: 'Japanese', wmi: ['JF1', 'JF2', '4S3', '4S4'] },
  { name: 'Mitsubishi', region: 'Japanese', wmi: ['JA3', 'JA4', 'ML3', 'JA'] },
  { name: 'Suzuki', region: 'Japanese', wmi: ['JS', 'TSM'] },
  { name: 'Isuzu', region: 'Japanese', wmi: ['JAA', 'JAL', 'JAN', 'MPA'] },
  { name: 'Daihatsu', region: 'Japanese', wmi: ['JDA'] },
  // MG: SAIC-built cars (LSJ) and 2002-2005 MG Rover cars built in the UK (SAR).
  { name: 'MG', region: 'Chinese', wmi: ['LSJ', 'SAR'] },
  { name: 'Chery', region: 'Chinese', wmi: ['LVV'] },
  { name: 'Geely', region: 'Chinese', wmi: ['L6T', 'LB3'] },
  { name: 'BYD', region: 'Chinese', wmi: ['LGX', 'LC0'] },
  { name: 'Great Wall / Haval', region: 'Chinese', wmi: ['LGW'] },
  { name: 'Changan', region: 'Chinese', wmi: ['LS5'] },
  { name: 'JAC', region: 'Chinese', wmi: ['LJ1'] },
  // Brands without a WMI here are chosen by hand: their codes are not certain enough to guess from the VIN.
  { name: 'Dongfeng', region: 'Chinese', wmi: ['LGJ'] },
  { name: 'BAIC', region: 'Chinese', wmi: ['LNB'] },
  { name: 'GAC', region: 'Chinese', wmi: ['LMG'] },
  { name: 'FAW / Bestune', region: 'Chinese', wmi: ['LFP'] },
  { name: 'Brilliance', region: 'Chinese', wmi: ['LSY'] },
  { name: 'Jetour', region: 'Chinese', wmi: [] },
  { name: 'Exeed / Omoda / Jaecoo', region: 'Chinese', wmi: [] },
  { name: 'Hongqi', region: 'Chinese', wmi: [] },
  { name: 'Lynk & Co / Zeekr', region: 'Chinese', wmi: [] },
  { name: 'Lifan', region: 'Chinese', wmi: [] },
  { name: 'Haima', region: 'Chinese', wmi: [] },
  { name: 'Maxus', region: 'Chinese', wmi: ['LSK'] },
  { name: 'Chevrolet', region: 'American', wmi: ['1G1', '1GC', '1GN', '2G1', '3G1', '3GN', 'KL1', 'KL7', 'KL8'] },
  { name: 'GMC', region: 'American', wmi: ['1GT', '1GK', '2GK', '2GT', '3GK', '3GT'] },
  { name: 'Cadillac', region: 'American', wmi: ['1G6', '1GY', '3GY'] },
  { name: 'Buick', region: 'American', wmi: ['1G4', '2G4', '5GA', 'KL4'] },
  { name: 'Ford', region: 'American', wmi: ['1FA', '1FB', '1FD', '1FM', '1FT', '2FA', '2FM', '2FT', '3FA', 'WF0', 'NM0', 'MAJ', 'MNA', '6FP'] },
  { name: 'Lincoln', region: 'American', wmi: ['1LN', '2LM', '3LN', '5LM'] },
  // 1C4 is shared by Jeep and some Dodge/Chrysler SUVs; Jeep is by far the most common.
  { name: 'Jeep', region: 'American', wmi: ['1J4', '1J8', '1C4', 'ZAC'] },
  { name: 'Dodge', region: 'American', wmi: ['1B3', '1D3', '1D4', '1D7', '2B3', '2C3', '2D4', '3D4'] },
  { name: 'Chrysler', region: 'American', wmi: ['1C3', '1C8', '2C4', '2C8', '3C4'] },
  { name: 'Ram', region: 'American', wmi: ['1C6', '3C6'] },
  { name: 'Pontiac', region: 'American', wmi: ['1G2', '2G2'] },
  { name: 'Saturn', region: 'American', wmi: ['1G8'] },
  { name: 'Hummer', region: 'American', wmi: ['5GR', '5GT'] },
  { name: 'Mercury', region: 'American', wmi: ['1ME', '2ME', '4M2'] },
  { name: 'Tesla', region: 'American', wmi: ['5YJ', '7SA', 'LRW', 'XP7'] },
  { name: 'Renault', region: 'European', wmi: ['VF1', 'VF2'] },
  { name: 'Dacia', region: 'European', wmi: ['UU1'] },
  { name: 'Peugeot', region: 'European', wmi: ['VF3', 'VR3'] },
  { name: 'Citroen', region: 'European', wmi: ['VF7', 'VR7'] },
  { name: 'Fiat', region: 'European', wmi: ['ZFA', '3C3'] },
  { name: 'Alfa Romeo', region: 'European', wmi: ['ZAR'] },
  { name: 'Volvo', region: 'European', wmi: ['YV1', 'YV4'] },
  { name: 'Land Rover', region: 'European', wmi: ['SAL'] },
  { name: 'Jaguar', region: 'European', wmi: ['SAJ', 'SAD'] },
  { name: 'DS', region: 'European', wmi: ['VR1'] },
  { name: 'Lancia', region: 'European', wmi: ['ZLA'] },
  { name: 'Saab', region: 'European', wmi: ['YS3'] },
  { name: 'Maserati', region: 'European', wmi: ['ZAM'] },
  { name: 'Ferrari', region: 'European', wmi: ['ZFF'] },
  { name: 'Lamborghini', region: 'European', wmi: ['ZHW', 'ZPB'] },
  { name: 'Bentley', region: 'European', wmi: ['SCB'] },
  { name: 'Rolls-Royce', region: 'European', wmi: ['SCA'] },
  { name: 'Aston Martin', region: 'European', wmi: ['SCF'] },
  { name: 'McLaren', region: 'European', wmi: ['SBM'] },
  { name: 'Lotus', region: 'European', wmi: ['SCC'] },
  { name: 'Lada', region: 'Other', wmi: ['XTA'] },
  { name: 'Tata', region: 'Other', wmi: ['MAT'] },
  { name: 'Mahindra', region: 'Other', wmi: ['MA1'] },
  { name: 'Proton', region: 'Other', wmi: ['PL1'] },
  { name: 'Perodua', region: 'Other', wmi: ['PM2'] },
  { name: 'Iran Khodro', region: 'Other', wmi: ['NAA'] },
  { name: 'Saipa', region: 'Other', wmi: ['NAS'] },
];

export const REGIONS: Region[] = ['Korean', 'German', 'Japanese', 'Chinese', 'American', 'European', 'Other'];

export const makesByRegion = (r: Region): MakeInfo[] => MAKES.filter((m) => m.region === r);
export const findMake = (name: string): MakeInfo | undefined => MAKES.find((m) => m.name.toLowerCase() === name.toLowerCase());

export function modelYears(from = 2002, to = new Date().getFullYear() + 1): number[] {
  const out: number[] = [];
  for (let y = to; y >= from; y--) out.push(y);
  return out;
}
