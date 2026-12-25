export interface Recording {
  name: string;
  samples: Float32Array;
  rate: number;
  simulated: boolean;
}

export const MAX_FILE_MB = 60;
const RATE = 44100;

/** Decode an audio file with the browser's own decoder (WAV, MP3, M4A/AAC, OGG... depending on the browser) to mono. */
export async function decodeFile(file: File): Promise<Recording> {
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`The file is larger than ${MAX_FILE_MB} MB. Cut it to 10-30 seconds of steady sound.`);
  if (typeof OfflineAudioContext === 'undefined') throw new Error('This browser cannot decode audio files.');
  const ctx = new OfflineAudioContext(1, 1, RATE);
  let buf: AudioBuffer;
  try {
    buf = await ctx.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error('This file could not be read as audio. Use WAV, MP3, M4A or OGG.');
  }
  // Take the louder channel. Averaging two microphones can cancel part of the sound.
  let best = buf.getChannelData(0);
  let bestE = -1;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    let e = 0;
    for (let i = 0; i < d.length; i++) e += d[i] * d[i];
    if (e > bestE) { best = d; bestE = e; }
  }
  return { name: file.name, samples: best, rate: buf.sampleRate, simulated: false };
}
