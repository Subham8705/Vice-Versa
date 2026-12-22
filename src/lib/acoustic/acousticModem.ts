import {
  GGWave,
  GGWAVE_OPERATING_MODE_RX,
  GGWAVE_OPERATING_MODE_TX,
  GGWAVE_OPERATING_MODE_USE_DSS,
  ProtocolId,
  getDefaultParameters,
} from 'ggwave-js';

export type AcousticProtocolOption =
  | 'AUDIBLE_NORMAL'
  | 'AUDIBLE_FAST'
  | 'AUDIBLE_FASTEST'
  | 'MT_NORMAL'
  | 'DT_NORMAL';

export const ACOUSTIC_MAX_FRAME_BYTES = 136;
export const GGWAVE_CORE_SAMPLE_RATE = 48000;

export function resolveGGWaveProtocolId(opt: AcousticProtocolOption = 'AUDIBLE_FAST'): number {
  switch (opt) {
    case 'AUDIBLE_NORMAL':
      return ProtocolId.GGWAVE_PROTOCOL_AUDIBLE_NORMAL;
    case 'AUDIBLE_FASTEST':
      return ProtocolId.GGWAVE_PROTOCOL_AUDIBLE_FASTEST;
    case 'MT_NORMAL':
      return ProtocolId.GGWAVE_PROTOCOL_MT_NORMAL;
    case 'DT_NORMAL':
      return ProtocolId.GGWAVE_PROTOCOL_DT_NORMAL;
    case 'AUDIBLE_FAST':
    default:
      return ProtocolId.GGWAVE_PROTOCOL_AUDIBLE_FAST;
  }
}

/**
 * Linearly resamples mono Float32 PCM samples from `fromRate` to `toRate`.
 * Required because ggwave-js's Rx FFT runs at 48000 Hz without internal Rx resampling.
 */
export function resampleMonoFloat32(
  samples: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate || samples.length === 0 || fromRate <= 0 || toRate <= 0) {
    return samples;
  }
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = samples[idx] ?? 0;
    const s1 = samples[Math.min(idx + 1, samples.length - 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

export interface EncodeWaveformOptions {
  sampleRate?: number;
  protocol?: AcousticProtocolOption;
  volume?: number;
  useDSS?: boolean;
}

/**
 * Encodes raw bytes (up to 136 bytes) into a 48000 Hz F32 audio waveform using ggwave-js
 * with Reed-Solomon ECC and Direct Sequence Spread (DSS).
 */
export function encodeBytesToWaveform(
  payload: Uint8Array,
  options: EncodeWaveformOptions = {}
): Float32Array {
  if (payload.byteLength === 0) {
    throw new Error('Cannot encode an empty acoustic payload.');
  }
  if (payload.byteLength > ACOUSTIC_MAX_FRAME_BYTES) {
    throw new Error(
      `Acoustic payload (${payload.byteLength} bytes) exceeds ggwave single-frame limit (${ACOUSTIC_MAX_FRAME_BYTES} bytes).`
    );
  }

  const params = getDefaultParameters();
  params.sampleRateOut = GGWAVE_CORE_SAMPLE_RATE;
  params.sampleRate = GGWAVE_CORE_SAMPLE_RATE;
  params.operatingMode =
    GGWAVE_OPERATING_MODE_TX | (options.useDSS !== false ? GGWAVE_OPERATING_MODE_USE_DSS : 0);

  const gg = new GGWave(params);
  const protocolId = resolveGGWaveProtocolId(options.protocol ?? 'AUDIBLE_FAST');
  const volume = Math.min(100, Math.max(10, options.volume ?? 55));
  gg.initTx(payload, protocolId, volume);
  const waveform = gg.encode();
  if (!waveform || waveform.length === 0) {
    throw new Error('ggwave failed to synthesize audio waveform.');
  }
  return waveform;
}

export function encodeTextToWaveform(
  text: string,
  options: EncodeWaveformOptions = {}
): Float32Array {
  return encodeBytesToWaveform(new TextEncoder().encode(text), options);
}

/**
 * Stateful ggwave-js receiver instance running at 48000 Hz (resampling input if needed).
 */
export class AcousticRxDecoder {
  private readonly gg: GGWave;
  private readonly inputSampleRate: number;
  private readonly samplesPerFrame: number;
  private pending = new Float32Array(0);

  constructor(options: { sampleRate?: number; useDSS?: boolean } = {}) {
    this.inputSampleRate = options.sampleRate ?? GGWAVE_CORE_SAMPLE_RATE;
    const params = getDefaultParameters();
    params.sampleRateInp = GGWAVE_CORE_SAMPLE_RATE;
    params.sampleRate = GGWAVE_CORE_SAMPLE_RATE;
    params.operatingMode =
      GGWAVE_OPERATING_MODE_RX | (options.useDSS !== false ? GGWAVE_OPERATING_MODE_USE_DSS : 0);
    this.gg = new GGWave(params);
    this.samplesPerFrame = params.samplesPerFrame || 1024;
  }

  resetPending(): void {
    this.pending = new Float32Array(0);
  }

  /**
   * Feeds arbitrary-length Float32 mono PCM samples and returns any decoded frames.
   */
  feedSamples(chunk: Float32Array): Uint8Array[] {
    if (chunk.length === 0) return [];
    const normalized =
      this.inputSampleRate !== GGWAVE_CORE_SAMPLE_RATE
        ? resampleMonoFloat32(chunk, this.inputSampleRate, GGWAVE_CORE_SAMPLE_RATE)
        : chunk;

    const combined = new Float32Array(this.pending.length + normalized.length);
    combined.set(this.pending, 0);
    combined.set(normalized, this.pending.length);

    const decodedFrames: Uint8Array[] = [];
    let offset = 0;
    while (offset + this.samplesPerFrame <= combined.length) {
      const frame = combined.subarray(offset, offset + this.samplesPerFrame);
      this.gg.decode(frame);
      const data = this.gg.rxTakeData();
      if (data && data.byteLength > 0) {
        decodedFrames.push(new Uint8Array(data));
      }
      offset += this.samplesPerFrame;
    }
    this.pending = combined.subarray(offset);
    return decodedFrames;
  }

  /**
   * Flushes any trailing partial frame with zero-padding (useful for complete buffers in tests).
   */
  flush(): Uint8Array[] {
    if (this.pending.length === 0) return [];
    const padded = new Float32Array(this.samplesPerFrame);
    padded.set(this.pending, 0);
    this.pending = new Float32Array(0);
    this.gg.decode(padded);
    const data = this.gg.rxTakeData();
    return data && data.byteLength > 0 ? [new Uint8Array(data)] : [];
  }
}

export function decodeWaveformToFrames(
  waveform: Float32Array,
  options: { sampleRate?: number; useDSS?: boolean } = {}
): Uint8Array[] {
  const rx = new AcousticRxDecoder(options);
  const frames = rx.feedSamples(waveform);
  const tail = rx.flush();
  return [...frames, ...tail];
}
