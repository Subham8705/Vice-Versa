import { AcousticMessageValidator } from './acousticMessageValidator';
import { AcousticRxDecoder } from './acousticModem';
import { deserializeAcousticFrame, type AcousticPayload } from './acousticProtocol';

export type AcousticRxState =
  | 'Idle'
  | 'Microphone ready'
  | 'Listening'
  | 'Signal detected'
  | 'Message decoded'
  | 'Message validated'
  | 'Microphone error';

export interface AcousticAudioDevice {
  deviceId: string;
  label: string;
}

export interface AcousticRxDiagnostics {
  micPermission: 'granted' | 'denied' | 'prompt' | 'unknown';
  streamState: 'active' | 'inactive';
  selectedDeviceLabel: string;
  audioContextState: string;
  audioBufferActivity: 'active' | 'muted-half-duplex' | 'idle';
  actualSampleRate: number | null;
  inputRms: number;
  peakAmplitude: number;
  framesProcessed: number;
  decodedFramesCount: number;
  lastDecodingError: string | null;
  lastDecodedMessageId: string | null;
}

export interface StartListeningOptions {
  deviceId?: string;
  decryptTestMessage?: boolean;
  validator?: AcousticMessageValidator;
  onStateChange?: (state: AcousticRxState, detail?: string) => void;
  onSignalLevel?: (rmsLevel: number, peakLevel: number) => void;
  onDiagnostics?: (diag: AcousticRxDiagnostics) => void;
  onMessage?: (payload: AcousticPayload, rawBytesLength: number) => void;
  onRejected?: (reason: string) => void;
}

export function checkMicrophoneSupport(): { supported: boolean; reason?: string } {
  if (typeof window === 'undefined') {
    return { supported: false, reason: 'Browser environment unavailable.' };
  }
  if (!window.isSecureContext) {
    return {
      supported: false,
      reason:
        'Microphone access requires HTTPS on mobile/LAN browsers. Start F2R with `npm run dev:https` or open on localhost.',
    };
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return {
      supported: false,
      reason: 'Browser does not support microphone capture (getUserMedia).',
    };
  }
  return { supported: true };
}

export async function listAcousticMicrophones(): Promise<AcousticAudioDevice[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'audioinput')
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Microphone ${idx + 1}`,
      }));
  } catch {
    return [];
  }
}

/**
 * Captures live microphone audio via Web Audio API (4096-sample buffer for mobile stability),
 * resamples to 48000 Hz if needed, and feeds ggwave-js for real-time demodulation.
 */
export class AcousticReceiverService {
  private audioCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private decoder: AcousticRxDecoder | null = null;
  private listening = false;
  private mutedForHalfDuplex = false;
  private visibilityHandler: (() => void) | null = null;
  private diag: AcousticRxDiagnostics = {
    micPermission: 'unknown',
    streamState: 'inactive',
    selectedDeviceLabel: 'Default Microphone',
    audioContextState: 'closed',
    audioBufferActivity: 'idle',
    actualSampleRate: null,
    inputRms: 0,
    peakAmplitude: 0,
    framesProcessed: 0,
    decodedFramesCount: 0,
    lastDecodingError: null,
    lastDecodedMessageId: null,
  };

  isListening(): boolean {
    return this.listening;
  }

  getDiagnostics(): AcousticRxDiagnostics {
    return { ...this.diag };
  }

  /**
   * Half-duplex guard: temporarily ignores local speaker output while transmitting,
   * and flushes pending Rx samples when unmuting.
   */
  setHalfDuplexMuted(muted: boolean): void {
    this.mutedForHalfDuplex = muted;
    this.diag.audioBufferActivity = !this.listening
      ? 'idle'
      : muted
        ? 'muted-half-duplex'
        : 'active';
    if (!muted) {
      this.decoder?.resetPending();
    }
  }

  async start(options: StartListeningOptions = {}): Promise<void> {
    if (this.listening) return;

    const support = checkMicrophoneSupport();
    if (!support.supported) {
      options.onStateChange?.('Microphone error', support.reason);
      throw new Error(support.reason);
    }

    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) {
      const msg = 'Web Audio API is not supported in this browser.';
      options.onStateChange?.('Microphone error', msg);
      throw new Error(msg);
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: options.deviceId ? { exact: options.deviceId } : undefined,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
      });
      this.diag.micPermission = 'granted';
      this.diag.streamState = 'active';
      const trackLabel = this.stream.getAudioTracks()[0]?.label;
      if (trackLabel) this.diag.selectedDeviceLabel = trackLabel;
    } catch (err) {
      const isDenied = err instanceof Error && err.name === 'NotAllowedError';
      this.diag.micPermission = isDenied ? 'denied' : 'unknown';
      this.diag.streamState = 'inactive';
      options.onDiagnostics?.(this.getDiagnostics());
      const msg = isDenied
        ? 'Microphone permission was denied. Allow microphone access in browser settings.'
        : err instanceof Error
          ? `Microphone capture failed: ${err.message}`
          : 'Microphone capture failed.';
      options.onStateChange?.('Microphone error', msg);
      throw new Error(msg);
    }

    options.onStateChange?.('Microphone ready');

    try {
      this.audioCtx = new Ctor({ sampleRate: 48000 });
    } catch {
      this.audioCtx = new Ctor();
    }
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    const sampleRate = this.audioCtx.sampleRate || 48000;
    this.diag.audioContextState = this.audioCtx.state;
    this.diag.actualSampleRate = sampleRate;
    this.decoder = new AcousticRxDecoder({ sampleRate, useDSS: true });
    const validator = options.validator ?? new AcousticMessageValidator();

    this.source = this.audioCtx.createMediaStreamSource(this.stream);
    // 4096-sample buffer prevents mobile Chrome audio dropouts
    this.processor = this.audioCtx.createScriptProcessor(4096, 1, 1);
    // Non-zero micro-gain keeps Chromium's audio graph active without audible feedback
    this.silentGain = this.audioCtx.createGain();
    this.silentGain.gain.value = 0.00001;

    let signalActive = false;

    this.processor.onaudioprocess = (event) => {
      if (!this.listening || this.mutedForHalfDuplex || !this.decoder) return;
      const input = event.inputBuffer.getChannelData(0);

      let sumSq = 0;
      let peak = 0;
      for (let i = 0; i < input.length; i++) {
        const abs = Math.abs(input[i]);
        if (abs > peak) peak = abs;
        sumSq += input[i] * input[i];
      }
      const rms = Math.sqrt(sumSq / input.length);
      this.diag.inputRms = Number(rms.toFixed(4));
      this.diag.peakAmplitude = Number(peak.toFixed(4));
      this.diag.framesProcessed += 1;
      this.diag.audioContextState = this.audioCtx?.state ?? 'unknown';

      options.onSignalLevel?.(rms, peak);
      if (rms > 0.015 && !signalActive) {
        signalActive = true;
        options.onStateChange?.('Signal detected');
      } else if (rms <= 0.008 && signalActive) {
        signalActive = false;
        options.onStateChange?.('Listening');
      }

      const frames = this.decoder.feedSamples(input);
      for (const frameBytes of frames) {
        this.diag.decodedFramesCount += 1;
        options.onStateChange?.('Message decoded', `${frameBytes.byteLength} bytes`);
        void deserializeAcousticFrame(frameBytes, {
          decryptTestMessage: options.decryptTestMessage,
        })
          .then((payload) => {
            const check = validator.validate(payload);
            if (!check.valid || !check.payload) {
              const reason = check.reason || 'Message validation failed.';
              this.diag.lastDecodingError = reason;
              options.onDiagnostics?.(this.getDiagnostics());
              options.onRejected?.(reason);
              return;
            }
            this.diag.lastDecodingError = null;
            this.diag.lastDecodedMessageId = payload.id;
            options.onDiagnostics?.(this.getDiagnostics());
            options.onStateChange?.('Message validated', payload.id);
            options.onMessage?.(check.payload, frameBytes.byteLength);
          })
          .catch((err) => {
            const reason =
              err instanceof Error ? err.message : 'Unable to authenticate decoded acoustic frame.';
            this.diag.lastDecodingError = reason;
            options.onDiagnostics?.(this.getDiagnostics());
            options.onRejected?.(reason);
          });
      }

      if (this.diag.framesProcessed % 4 === 0) {
        options.onDiagnostics?.(this.getDiagnostics());
      }
    };

    this.source.connect(this.processor);
    this.processor.connect(this.silentGain);
    this.silentGain.connect(this.audioCtx.destination);
    this.listening = true;
    this.diag.audioBufferActivity = 'active';

    // Resume AudioContext if mobile/desktop browser suspends on tab switch
    if (typeof document !== 'undefined') {
      this.visibilityHandler = () => {
        if (
          document.visibilityState === 'visible' &&
          this.listening &&
          this.audioCtx &&
          this.audioCtx.state === 'suspended'
        ) {
          void this.audioCtx.resume().then(() => {
            this.diag.audioContextState = this.audioCtx?.state ?? 'unknown';
            options.onDiagnostics?.(this.getDiagnostics());
          });
        }
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    options.onDiagnostics?.(this.getDiagnostics());
    options.onStateChange?.('Listening', `Sample rate: ${sampleRate} Hz`);
  }

  async stop(): Promise<void> {
    this.listening = false;
    this.diag.streamState = 'inactive';
    this.diag.audioContextState = 'closed';
    this.diag.audioBufferActivity = 'idle';
    this.diag.inputRms = 0;
    this.diag.peakAmplitude = 0;
    if (typeof document !== 'undefined' && this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    try {
      this.processor?.disconnect();
      this.source?.disconnect();
      this.silentGain?.disconnect();
    } catch {
      // ignore disconnect errors
    }
    this.processor = null;
    this.source = null;
    this.silentGain = null;
    this.decoder = null;

    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      try {
        await this.audioCtx.close();
      } catch {
        // ignore close errors
      }
    }
    this.audioCtx = null;
  }
}
