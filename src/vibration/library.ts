import { readJson, writeJson } from '../state/storage';
import type { FaultId } from './chart';

/** A recording whose cause was confirmed by the user. Only the feature vector is kept, never the sound. */
export interface Reference {
  id: string;
  label: FaultId | 'healthy';
  car: string;
  time: number;
  features: number[];
}

export interface Similar {
  ref: Reference;
  /** RMS distance in standard deviations; below about 0.5 the two sounds are nearly the same */
  distance: number;
}

const KEY = 'autoscan.sounds.v1';
const LIMIT = 300;
export const CLOSE = 0.6;

const valid = (r: unknown): r is Reference => {
  const x = r as Reference;
  return !!x && typeof x.id === 'string' && typeof x.label === 'string' && Array.isArray(x.features) && x.features.every(Number.isFinite);
};

export function loadLibrary(): Reference[] {
  const list = readJson<unknown>(KEY, []);
  return Array.isArray(list) ? list.filter(valid) : [];
}

export function saveReference(r: Omit<Reference, 'id' | 'time'>): Reference[] {
  const time = Date.now();
  const list = [{ ...r, features: r.features.map((v) => Math.round(v * 1000) / 1000), id: `${time}-${Math.floor(Math.random() * 1e6)}`, time }, ...loadLibrary()].slice(0, LIMIT);
  writeJson(KEY, list);
  return list;
}

export function removeReference(id: string): Reference[] {
  const list = loadLibrary().filter((r) => r.id !== id);
  writeJson(KEY, list);
  return list;
}

const dist = (a: number[], b: number[]) => Math.sqrt(a.reduce((s, v, i) => s + Math.min(3, Math.abs(v - b[i])) ** 2, 0) / a.length);

/** Confirmed recordings that sound most like this one, closest first. */
export function nearest(features: number[], list: Reference[], count = 3): Similar[] {
  return list
    .filter((r) => r.features.length === features.length)
    .map((ref) => ({ ref, distance: dist(features, ref.features) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count);
}
