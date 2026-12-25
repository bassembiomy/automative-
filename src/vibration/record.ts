
export const canRecord = (): boolean => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

export interface ActiveRecording {
  /** stop and return the recorded file */
  stop: () => Promise<File>;
  cancel: () => void;
}

/** Record from the microphone with the phone's voice processing off: noise suppression removes engine sound. */
export async function startRecording(): Promise<ActiveRecording> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch {
    throw new Error('The microphone is not available. Allow microphone access for this page.');
  }
  const type = ['audio/webm;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 192000 });
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  const release = () => stream.getTracks().forEach((t) => t.stop());
  rec.start();
  return {
    stop: () => new Promise((resolve) => {
      rec.onstop = () => {
        release();
        resolve(new File(parts, `Microphone ${new Date().toLocaleTimeString()}`, { type: rec.mimeType }));
      };
      rec.stop();
    }),
    cancel: () => {
      if (rec.state !== 'inactive') rec.stop();
      release();
    },
  };
}

