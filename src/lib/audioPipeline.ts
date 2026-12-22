export const MEDASR_SAMPLE_RATE = 16000;
export const MIN_RECORDING_DURATION_SEC = 0.3;
export const MIN_SPEECH_PEAK_AMPLITUDE = 0.003;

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
 * Applies gentle, strictly bounded gain normalization to soft speech buffers
 * before MedASR inference so quiet headsets stay legible without clipping or
 * amplifying true background silence.
 */
export function normalizeSpeechBufferForAsr(samples: Float32Array): Float32Array {
  if (samples.length === 0) return samples;
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    const abs = Math.abs(s);
    if (abs > peak) peak = abs;
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  // Do not amplify quiet room noise when no genuine vocal peak is present.
  if (peak < 0.008 || rms < 0.002 || rms >= 0.075 || peak >= 0.55) {
    return samples;
  }

  const targetGain = Math.min(3.5, 0.075 / rms, 0.85 / peak);
  if (targetGain <= 1.08) {
    return samples;
  }

  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const v = samples[i] * targetGain;
    out[i] = v > 0.98 ? 0.98 : v < -0.98 ? -0.98 : v;
  }
  return out;
}

/**
 * Matches wake lead-in RMS level to the recorded Denoiser/Opus buffer and smoothly
 * cross-fades the boundary so MedASR does not clip or split the opening syllable.
 */
export function blendLeadInWithRecordedSpeech(
  leadInSamples: Float32Array,
  recordedSamples: Float32Array
): Float32Array {
  if (leadInSamples.length === 0) return recordedSamples;
  if (recordedSamples.length === 0) return leadInSamples;

  const computeRms = (buf: Float32Array) => {
    let sum = 0;
    for (let i = 0; i < buf.length; i += 1) sum += buf[i] * buf[i];
    return Math.sqrt(sum / Math.max(1, buf.length));
  };

  const leadRms = computeRms(leadInSamples);
  const recRms = computeRms(recordedSamples);
  const scale =
    leadRms >= 0.002 && recRms >= 0.002
      ? Math.max(0.35, Math.min(3.2, recRms / leadRms))
      : 1;

  const fadeSamples = Math.min(120, leadInSamples.length, recordedSamples.length);
  const merged = new Float32Array(leadInSamples.length + recordedSamples.length - fadeSamples);

  const nonOverlapLead = leadInSamples.length - fadeSamples;
  for (let i = 0; i < nonOverlapLead; i += 1) {
    const v = leadInSamples[i] * scale;
    merged[i] = v > 0.98 ? 0.98 : v < -0.98 ? -0.98 : v;
  }
  for (let k = 0; k < fadeSamples; k += 1) {
    const alpha = (k + 1) / (fadeSamples + 1);
    const a = leadInSamples[nonOverlapLead + k] * scale;
    const b = recordedSamples[k];
    const v = a * (1 - alpha) + b * alpha;
    merged[nonOverlapLead + k] = v > 0.98 ? 0.98 : v < -0.98 ? -0.98 : v;
  }
  merged.set(recordedSamples.subarray(fadeSamples), nonOverlapLead + fadeSamples);
  return merged;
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
