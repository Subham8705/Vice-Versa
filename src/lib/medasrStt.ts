import { getMedAsrTransport } from './medasrTransport';

export interface MedAsrTranscriptionResult {
  text: string;
  latencyMs: number;
  durationSec: number;
  model: string;
}

export const MEDASR_SAMPLE_RATE = 16000;
const MIN_DURATION_SEC = 0.3;
const MIN_PEAK_AMPLITUDE = 0.005;

let activeStream: MediaStream | null = null;
let activeRecorder: MediaRecorder | null = null;
let recordedChunks: BlobPart[] = [];
let recorderMimeType = '';

function getBestAudioMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = ['audio/webm;codecs=opus', 'audio/webm'];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return undefined;
}

function stopStreamTracks(stream: MediaStream | null) {
  if (!stream) return;
  stream.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // ignore track stop errors
    }
  });
}

function getAudioContextConstructor(): typeof AudioContext {
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctx = win.AudioContext || win.webkitAudioContext;
  if (!Ctx) {
    throw new Error('Audio processing is unavailable on this device — type your note instead.');
  }
  return Ctx;
}

function computePeakAmplitude(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
  }
  return peak;
}

/**
 * Encodes mono Float32 PCM samples into standard 16-bit PCM RIFF WAVE bytes
 * at MedASR's required 16,000 Hz mono format.
 */
export function encodeMono16kWav(
  samples: Float32Array,
  sampleRate: number = MEDASR_SAMPLE_RATE
): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const dataByteLength = samples.length * numChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // Linear PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export async function checkMedAsrReady(): Promise<boolean> {
  return getMedAsrTransport().checkHealth();
}

/**
 * Starts a single clean getUserMedia microphone recording stream.
 * Never connects the microphone stream to audioContext.destination (zero speaker feedback).
 */
export async function startRecording(): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone recording is not supported in this browser.');
  }

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Voice recording is not supported on this device — type your note instead.');
  }

  cancelRecording();

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const mimeType = getBestAudioMimeType();
  const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

  recordedChunks = [];
  recorderMimeType = mimeType || recorder.mimeType || 'audio/webm';
  activeStream = stream;
  activeRecorder = recorder;

  recorder.ondataavailable = (event: BlobEvent) => {
    if (event.data && event.data.size > 0) {
      recordedChunks.push(event.data);
    }
  };

  recorder.start(200);
}

/**
 * Cancels an active recording without transcribing and releases the mic immediately.
 */
export function cancelRecording(): void {
  if (activeRecorder && activeRecorder.state !== 'inactive') {
    try {
      activeRecorder.stop();
    } catch {
      // ignore
    }
  }
  stopStreamTracks(activeStream);
  activeRecorder = null;
  activeStream = null;
  recordedChunks = [];
}

/**
 * Stops recording, releases the mic indicator immediately, resamples audio to
 * MedASR's 16 kHz mono PCM16 WAV format, checks for silence, and sends locally
 * through the configured MedASR transport.
 */
export async function stopAndTranscribe(): Promise<MedAsrTranscriptionResult> {
  const recorder = activeRecorder;
  const stream = activeStream;

  if (!recorder) {
    throw new Error('No active recording to transcribe.');
  }

  const audioBlob = await new Promise<Blob>((resolve, reject) => {
    const handleStop = () => {
      stopStreamTracks(stream);
      const blob = new Blob(recordedChunks, { type: recorderMimeType || 'audio/webm' });
      activeRecorder = null;
      activeStream = null;
      recordedChunks = [];
      resolve(blob);
    };

    const handleError = () => {
      stopStreamTracks(stream);
      activeRecorder = null;
      activeStream = null;
      recordedChunks = [];
      reject(new Error('Failed to capture audio from microphone.'));
    };

    recorder.addEventListener('stop', handleStop, { once: true });
    recorder.addEventListener('error', handleError, { once: true });

    if (recorder.state === 'inactive') {
      handleStop();
    } else {
      recorder.stop();
      stopStreamTracks(stream);
    }
  });

  if (audioBlob.size === 0) {
    throw new Error('No audio detected — check microphone input');
  }

  const arrayBuffer = await audioBlob.arrayBuffer();
  const AudioCtx = getAudioContextConstructor();
  const audioCtx = new AudioCtx();

  let decoded: AudioBuffer;
  try {
    decoded = await audioCtx.decodeAudioData(arrayBuffer);
  } finally {
    await audioCtx.close().catch(() => undefined);
  }

  const durationSec = Number(decoded.duration.toFixed(2));
  if (decoded.duration < MIN_DURATION_SEC) {
    throw new Error('No audio detected — check microphone input');
  }

  const targetLength = Math.max(1, Math.ceil(decoded.duration * MEDASR_SAMPLE_RATE));
  const offlineCtx = new OfflineAudioContext(1, targetLength, MEDASR_SAMPLE_RATE);
  const bufferSource = offlineCtx.createBufferSource();
  bufferSource.buffer = decoded;
  bufferSource.connect(offlineCtx.destination);
  bufferSource.start(0);

  const rendered = await offlineCtx.startRendering();
  const pcmMono = new Float32Array(rendered.getChannelData(0));

  if (computePeakAmplitude(pcmMono) < MIN_PEAK_AMPLITUDE) {
    throw new Error('No audio detected — check microphone input');
  }

  const wavBlob = encodeMono16kWav(pcmMono, MEDASR_SAMPLE_RATE);
  const response = await getMedAsrTransport().transcribeWav(wavBlob);

  return {
    text: response.text,
    latencyMs: response.latencyMs,
    durationSec,
    model: response.model,
  };
}
