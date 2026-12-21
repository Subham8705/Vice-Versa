import {
  GGWAVE_CORE_SAMPLE_RATE,
  encodeBytesToWaveform,
  type AcousticProtocolOption,
} from './acousticModem';
import {
  serializeAcousticFrame,
  type AcousticPayload,
} from './acousticProtocol';

export type AcousticTxState =
  | 'Idle'
  | 'Encoding'
  | 'Transmitting'
  | 'Transmitted (awaiting ACK)'
  | 'Acknowledgement received'
  | 'Transmission failed';

export interface TransmitAcousticOptions {
  protocol?: AcousticProtocolOption;
  volume?: number;
  encryptTestMessage?: boolean;
  onStateChange?: (state: AcousticTxState, detail?: string) => void;
  /** Optional hook to pause half-duplex RX while speaker is playing */
  onBeforePlay?: () => void;
  onAfterPlay?: () => void;
}

export interface TransmitAcousticResult {
  bytesLength: number;
  sampleRate: number;
  durationMs: number;
  waveform: Float32Array;
}

let sharedTxAudioCtx: AudioContext | null = null;

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

export function isWebAudioPlaybackSupported(): boolean {
  return Boolean(getAudioContextCtor());
}

/**
 * Synthesizes a 48000 Hz acoustic waveform from a protocol payload and plays it
 * through the device speaker via Web Audio API.
 * Waits 250ms after playback ends before releasing half-duplex RX so room echo decays.
 */
export async function transmitAcousticPayload(
  payload: AcousticPayload,
  options: TransmitAcousticOptions = {}
): Promise<TransmitAcousticResult> {
  const Ctor = getAudioContextCtor();
  if (!Ctor) {
    options.onStateChange?.('Transmission failed', 'Web Audio API is not supported in this browser.');
    throw new Error('Web Audio API is not supported in this browser.');
  }

  options.onStateChange?.('Encoding');

  if (!sharedTxAudioCtx || sharedTxAudioCtx.state === 'closed') {
    try {
      sharedTxAudioCtx = new Ctor({ sampleRate: GGWAVE_CORE_SAMPLE_RATE });
    } catch {
      sharedTxAudioCtx = new Ctor();
    }
  }
  if (sharedTxAudioCtx.state === 'suspended') {
    await sharedTxAudioCtx.resume();
  }

  const frameBytes = await serializeAcousticFrame(payload, {
    encryptTestMessage: options.encryptTestMessage,
  });

  // Always synthesize at 48000 Hz; Web Audio natively resamples AudioBuffer to hardware rate
  const waveform = encodeBytesToWaveform(frameBytes, {
    sampleRate: GGWAVE_CORE_SAMPLE_RATE,
    protocol: options.protocol ?? 'AUDIBLE_FAST',
    volume: options.volume ?? 55,
    useDSS: true,
  });

  const buffer = sharedTxAudioCtx.createBuffer(1, waveform.length, GGWAVE_CORE_SAMPLE_RATE);
  buffer.getChannelData(0).set(waveform);

  const source = sharedTxAudioCtx.createBufferSource();
  source.buffer = buffer;
  source.connect(sharedTxAudioCtx.destination);

  const durationMs = Math.round((waveform.length / GGWAVE_CORE_SAMPLE_RATE) * 1000);
  options.onStateChange?.(
    'Transmitting',
    `${frameBytes.byteLength} bytes (${durationMs} ms @ ${sharedTxAudioCtx.sampleRate} Hz)`
  );
  options.onBeforePlay?.();

  try {
    await new Promise<void>((resolve) => {
      source.onended = () => resolve();
      source.start(0);
    });
    // Allow room speaker echo to decay before re-enabling RX microphone
    await new Promise((resolve) => setTimeout(resolve, 250));
  } finally {
    options.onAfterPlay?.();
  }

  options.onStateChange?.('Transmitted (awaiting ACK)');
  return {
    bytesLength: frameBytes.byteLength,
    sampleRate: GGWAVE_CORE_SAMPLE_RATE,
    durationMs,
    waveform,
  };
}
