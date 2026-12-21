export const MEDASR_SAMPLE_RATE = 16000;
export const MIN_RECORDING_DURATION_SEC = 0.3;
export const MIN_SPEECH_PEAK_AMPLITUDE = 0.005;

export interface PreparedMedAsrAudio {
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
  peakAmplitude: number;
  isSilent: boolean;
}

/**
 * Optional pre-ASR conditioning stage (e.g., future noise suppression or VAD)
 * operating on mono 16 kHz Float32 PCM before MedASR inference.
 */
export type AudioConditioningStage = (
  samples: Float32Array,
  sampleRate: number
) => Promise<Float32Array> | Float32Array;

function computePeakAmplitude(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) {
      peak = abs;
    }
  }
  return peak;
}

/**
 * Decodes captured microphone audio, resamples/downmixes to MedASR's required
 * mono 16 kHz Float32 PCM format, and applies any pre-ASR conditioning stage.
 */
export async function prepareMono16kAudio(
  recordedBlob: Blob,
  conditioner?: AudioConditioningStage
): Promise<PreparedMedAsrAudio> {
  const audioBufferBytes = await recordedBlob.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

  if (!AudioCtx) {
    throw new Error('Web Audio decoding is unavailable in this browser.');
  }

  const audioCtx = new AudioCtx();
  let decodedBuffer: AudioBuffer;
  try {
    decodedBuffer = await audioCtx.decodeAudioData(audioBufferBytes);
  } finally {
    await audioCtx.close().catch(() => {});
  }

  const durationSec = decodedBuffer.duration;
  const targetLength = Math.max(1, Math.ceil(durationSec * MEDASR_SAMPLE_RATE));
  const offlineCtx = new OfflineAudioContext(1, targetLength, MEDASR_SAMPLE_RATE);

  const source = offlineCtx.createBufferSource();
  source.buffer = decodedBuffer;
  source.connect(offlineCtx.destination);
  source.start(0);

  const rendered = await offlineCtx.startRendering();
  let samples: Float32Array = new Float32Array(rendered.getChannelData(0));

  if (conditioner) {
    samples = await conditioner(samples, MEDASR_SAMPLE_RATE);
  }

  const peakAmplitude = computePeakAmplitude(samples);
  const isSilent =
    durationSec < MIN_RECORDING_DURATION_SEC || peakAmplitude < MIN_SPEECH_PEAK_AMPLITUDE;

  return {
    samples,
    sampleRate: MEDASR_SAMPLE_RATE,
    durationSec,
    peakAmplitude,
    isSilent,
  };
}

/**
 * Encodes mono Float32 PCM samples (normalized [-1, 1]) into a standard
 * 16 kHz, 16-bit signed linear PCM mono RIFF WAV Blob.
 */
export function encodeMono16kWav(
  samples: Float32Array,
  sampleRate = MEDASR_SAMPLE_RATE
): Blob {
  const numSamples = samples.length;
  const dataByteLength = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt subchunk size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, 1, true); // Mono (1 channel)
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate = sampleRate * 1 * 2
  view.setUint16(32, 2, true); // Block align = 1 * 2
  view.setUint16(34, 16, true); // 16-bit PCM
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(offset, Math.round(int16), true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}
