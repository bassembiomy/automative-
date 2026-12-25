import { recordingFeatures } from './features';
import { MODEL } from './modelData';

export const MODEL_CLASSES = ['healthy', 'misfire', 'tappet', 'belt'] as const;
export type ModelClass = (typeof MODEL_CLASSES)[number];

/** Below this probability the model does not name a fault. */
export const MODEL_MIN = 0.7;

/**
 * Measured on recordings the model had not seen: whole groups of similar recordings were left out in turn, so that
 * it could not simply recognise the same car. Share of recordings named correctly at MODEL_MIN.
 */
export const MODEL_QUALITY = {
  recordings: 641,
  caught: { misfire: 0.33, tappet: 0.85, belt: 0.78 },
  /** normally running cars wrongly called faulty: large fleet / phone recordings */
  falseAlarm: { fleet: 0, phone: 0.17 },
};

export interface ModelResult {
  probs: Record<ModelClass, number>;
  /** distance from the training recordings; above MODEL.maxNovelty the sound is unlike anything the model knows */
  novelty: number;
  known: boolean;
  /** share of the 3 s windows that agree with the overall winner */
  agreement: number;
  best: ModelClass;
  /** average feature vector, standardised (used by the personal library) */
  features: number[];
}

export function classify(x: Float32Array | Float64Array, rate: number): ModelResult {
  const windows = recordingFeatures(x, rate).map((f) => f.map((v, i) => (v - MODEL.mean[i]) / MODEL.scale[i]));
  const p = windows.map((z) => {
    const s = MODEL.coef.map((w, c) => w.reduce((a, v, i) => a + v * z[i], MODEL.bias[c]));
    const top = Math.max(...s);
    const e = s.map((v) => Math.exp(v - top));
    const sum = e.reduce((a, b) => a + b, 0);
    return e.map((v) => v / sum);
  });
  const avg = MODEL_CLASSES.map((_, c) => p.reduce((a, q) => a + q[c], 0) / p.length);
  const win = avg.indexOf(Math.max(...avg));
  const features = windows[0].map((_, i) => windows.reduce((a, z) => a + z[i], 0) / windows.length);
  const novelty = Math.sqrt(features.reduce((a, v) => a + Math.min(9, Math.abs(v)) ** 2, 0) / features.length);
  return {
    probs: Object.fromEntries(MODEL_CLASSES.map((k, c) => [k, avg[c]])) as ModelResult['probs'],
    novelty,
    known: novelty <= MODEL.maxNovelty,
    agreement: p.filter((q) => q.indexOf(Math.max(...q)) === win).length / p.length,
    best: MODEL_CLASSES[win],
    features,
  };
}
