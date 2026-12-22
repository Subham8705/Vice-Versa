import {
  describeActiveAudioStream,
  getPreferredMicDeviceId,
  openPreferredAudioStream,
  setPreferredMicDeviceId,
} from './audioInputDevice';
import { normalizeSpeechBufferForAsr } from './audioPipeline';
import {
  hasMeaningfulAsrSpeech,
  matchStrictVoiceCommand,
} from './commandMatcher';
import {
  KWS_TOTAL_BYTES,
  hasCachedKwsAssets,
} from './kwsAssets';
import {
  COMMAND_KEYWORD_ENTRIES,
  HEY_MEDDY_KEYWORD_ENTRY,
  type KwsCommandLabel,
  type KwsKeywordMode,
  type KwsKeywordSpec,
  type KwsProgressInfo,
  type KwsReadinessSnapshot,
  type KwsWakeDetection,
} from './kwsTypes';
import { getMedAsrTransport } from './medasrTransport';

export const KWS_SAMPLE_RATE = 16000;
const KWS_FRAME_MS = 100;
const WAKE_DEBOUNCE_MS = 1800;
const MAX_LEAD_IN_SAMPLES = KWS_SAMPLE_RATE * 2.5; // 2.5 s safety cap during handoff
const COMMAND_VAD_PRE_ROLL_CHUNKS = 5;
const COMMAND_VAD_MIN_SPEECH_SAMPLES = Math.round(KWS_SAMPLE_RATE * 0.28);
const COMMAND_VAD_SILENCE_HANGOVER_SAMPLES = Math.round(KWS_SAMPLE_RATE * 1.15);
const COMMAND_VAD_MAX_UTTERANCE_SAMPLES = Math.round(KWS_SAMPLE_RATE * 4.2);
const COMMAND_VAD_MIN_PEAK_RMS = 0.007;
const COMMAND_ROLLING_BUFFER_SAMPLES = Math.round(KWS_SAMPLE_RATE * 2.5);
const KWS_MAX_NORMALIZATION_GAIN = 3.8;
const KWS_TARGET_SPEECH_RMS = 0.065;

const KWS_TAP_PROCESSOR_NAME = 'f2r-kws-tap-processor';

const KWS_WORKLET_SOURCE = `
class F2RKwsTapProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const targetChunkSamples = Math.max(128, Number(options?.processorOptions?.chunkSamples) || 4800);
    this._chunkSize = targetChunkSamples;
    this._buffer = new Float32Array(targetChunkSamples);
    this._offset = 0;
  }

  process(inputs) {
    const channels = inputs?.[0];
    if (!channels || channels.length === 0 || !channels[0] || channels[0].length === 0) {
      return true;
    }

    const chCount = channels.length;
    const frameCount = channels[0].length;
    let readIndex = 0;
    while (readIndex < frameCount) {
      const remaining = this._chunkSize - this._offset;
      const toCopy = Math.min(remaining, frameCount - readIndex);
      if (chCount === 1) {
        this._buffer.set(channels[0].subarray(readIndex, readIndex + toCopy), this._offset);
      } else {
        for (let k = 0; k < toCopy; k += 1) {
          let sum = 0;
          for (let c = 0; c < chCount; c += 1) {
            sum += channels[c]?.[readIndex + k] || 0;
          }
          this._buffer[this._offset + k] = sum / chCount;
        }
      }
      this._offset += toCopy;
      readIndex += toCopy;

      if (this._offset >= this._chunkSize) {
        const out = this._buffer.slice();
        this._offset = 0;
        this.port.postMessage(out, [out.buffer]);
      }
    }

    return true;
  }
}

registerProcessor('${KWS_TAP_PROCESSOR_NAME}', F2RKwsTapProcessor);
`;

/**
 * Clamps PCM values into [-1, 1] and replaces non-finite values with 0 so
 * downstream WebAssembly KWS buffers never fail validation.
 */
export function clampPcmSamples(samples: Float32Array): Float32Array {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const val = samples[i];
    if (!Number.isFinite(val)) {
      out[i] = 0;
    } else if (val > 1) {
      out[i] = 1;
    } else if (val < -1) {
      out[i] = -1;
    } else {
      out[i] = val;
    }
  }
  return out;
}

/**
 * Box-averages / linearly resamples mono Float32 PCM from `inputSampleRate`
 * to 16 kHz for sherpa-onnx streaming KWS.
 */
export function downsampleFloat32To16k(
  input: Float32Array,
  inputSampleRate: number
): Float32Array {
  if (input.length === 0) {
    return new Float32Array(0);
  }

  if (inputSampleRate === KWS_SAMPLE_RATE) {
    return clampPcmSamples(input);
  }

  if (inputSampleRate <= 0 || !Number.isFinite(inputSampleRate)) {
    throw new RangeError(`Invalid input sampleRate: ${inputSampleRate}`);
  }

  const ratio = inputSampleRate / KWS_SAMPLE_RATE;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outputLength);

  if (Number.isInteger(ratio) && ratio > 1) {
    const factor = ratio;
    for (let i = 0; i < outputLength; i += 1) {
      const start = i * factor;
      let sum = 0;
      for (let k = 0; k < factor; k += 1) {
        const s = input[start + k];
        sum += Number.isFinite(s) ? s : 0;
      }
      const avg = sum / factor;
      out[i] = avg > 1 ? 1 : avg < -1 ? -1 : avg;
    }
    return out;
  }

  const halfWindow = ratio / 2;
  for (let i = 0; i < outputLength; i += 1) {
    const center = (i + 0.5) * ratio;
    const startIdx = Math.max(0, Math.floor(center - halfWindow));
    const endIdx = Math.min(input.length, Math.ceil(center + halfWindow));
    let sum = 0;
    let count = 0;
    for (let k = startIdx; k < endIdx; k += 1) {
      const s = input[k];
      sum += Number.isFinite(s) ? s : 0;
      count += 1;
    }
    const avg = count > 0 ? sum / count : 0;
    out[i] = avg > 1 ? 1 : avg < -1 ? -1 : avg;
  }

  return out;
}

export function computeRmsAmplitude(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    if (Number.isFinite(s)) {
      sumSq += s * s;
    }
  }
  return Math.sqrt(sumSq / samples.length);
}

export function concatFloat32Arrays(chunks: readonly Float32Array[]): Float32Array {
  let total = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    total += chunks[i].length;
  }
  const merged = new Float32Array(total);
  let offset = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    merged.set(chunks[i], offset);
    offset += chunks[i].length;
  }
  return merged;
}

type WorkerOutMessage =
  | { type: 'progress'; info: KwsProgressInfo }
  | { type: 'ready' }
  | { type: 'keywords_updated'; mode: KwsKeywordMode }
  | { type: 'detected'; detections: KwsWakeDetection[] }
  | { type: 'reset_done' }
  | { type: 'disposed' }
  | { type: 'error'; message: string };

export type WakeDetectionHandler = (context: {
  detection: KwsWakeDetection;
  sharedStream: MediaStream;
  consumeLeadInSamples: () => Float32Array | null;
  onRecorderStarted: () => void;
}) => void | Promise<void>;

export type CommandDetectionHandler = (
  command: KwsCommandLabel,
  detection: KwsWakeDetection
) => void | Promise<void>;

function stopMediaStreamTracks(stream: MediaStream | null): void {
  if (!stream) return;
  stream.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // Ignore track stop errors
    }
  });
}

class BrowserKwsWakeController {
  private worker: Worker | null = null;
  private audioCtx: AudioContext | null = null;
  private rawStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private tapNode: AudioNode | null = null;
  private zeroGainNode: GainNode | null = null;

  private pendingPrepare: {
    promise: Promise<void>;
    resolve: () => void;
    reject: (err: Error) => void;
  } | null = null;
  private pendingKeywordUpdate: {
    promise: Promise<void>;
    resolve: () => void;
    reject: (err: Error) => void;
  } | null = null;

  private mode: 'off' | 'listening' | 'handing_off' | 'paused' = 'off';
  private activeKeywordMode: KwsKeywordMode = 'wake';
  private cachedAssetsAvailable = false;
  private leadInChunks: Float32Array[] = [];
  private leadInSampleCount = 0;
  private lastWakeTimestamp = 0;
  private wakeHandler: WakeDetectionHandler | null = null;
  private commandHandler: CommandDetectionHandler | null = null;
  private commandUnrecognizedHandler: ((transcript: string) => void) | null = null;
  private enableGeneration = 0;
  private commandEpoch = 0;
  private commandAsrInFlight = false;
  private vadPreRoll: Float32Array[] = [];
  private vadSpeechChunks: Float32Array[] = [];
  private vadSpeaking = false;
  private vadSpeechSamples = 0;
  private vadSilenceSamples = 0;
  private vadNoiseFloorRms = 0.005;
  private vadPeakRms = 0;
  private tapNoiseFloorRms = 0.0035;
  private tapCurrentGain = 1.0;
  private lastRecentSpeechRms = 0;
  private commandRollingChunks: Float32Array[] = [];
  private commandRollingSamples = 0;
  private kwsCandidateHint: KwsCommandLabel | null = null;
  private deviceChangeListenerAttached = false;
  private rebindInProgress = false;

  private snapshot: KwsReadinessSnapshot = {
    enabled: false,
    status: 'off',
    keywordMode: 'wake',
    progress: 0,
    loadedBytes: 0,
    totalBytes: KWS_TOTAL_BYTES,
    modelLoadedInWorker: false,
    activeDeviceId: '',
    activeDeviceLabel: null,
    lastError: null,
    lastWakeAt: null,
  };

  private readonly handleDeviceChangeEvent = () => {
    void this.rebindActiveMicrophoneIfIdle();
  };

  private ensureDeviceChangeListener() {
    if (
      this.deviceChangeListenerAttached ||
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.addEventListener
    ) {
      return;
    }
    this.deviceChangeListenerAttached = true;
    navigator.mediaDevices.addEventListener('devicechange', this.handleDeviceChangeEvent);
  }

  private readonly listeners = new Set<(snapshot: KwsReadinessSnapshot) => void>();

  private updateSnapshot(partial: Partial<KwsReadinessSnapshot>) {
    this.snapshot = { ...this.snapshot, ...partial };
    this.listeners.forEach((cb) => cb(this.snapshot));
  }

  getSnapshot(): KwsReadinessSnapshot {
    return this.snapshot;
  }

  subscribe(listener: (snapshot: KwsReadinessSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setWakeHandler(handler: WakeDetectionHandler | null): void {
    this.wakeHandler = handler;
  }

  setCommandHandler(handler: CommandDetectionHandler | null): void {
    this.commandHandler = handler;
  }

  setCommandUnrecognizedHandler(handler: ((transcript: string) => void) | null): void {
    this.commandUnrecognizedHandler = handler;
  }

  private resetCommandVad(): void {
    this.vadPreRoll = [];
    this.vadSpeechChunks = [];
    this.vadSpeaking = false;
    this.vadSpeechSamples = 0;
    this.vadSilenceSamples = 0;
    this.vadPeakRms = 0;
    this.commandRollingChunks = [];
    this.commandRollingSamples = 0;
    this.kwsCandidateHint = null;
  }

  async inspectReadiness(): Promise<KwsReadinessSnapshot> {
    if (
      this.snapshot.status === 'downloading' ||
      this.snapshot.status === 'initializing' ||
      this.snapshot.enabled
    ) {
      return this.snapshot;
    }

    const cached = await hasCachedKwsAssets();
    this.cachedAssetsAvailable = cached;
    if (!this.snapshot.enabled) {
      this.updateSnapshot({
        status: cached ? 'offline_ready' : 'off',
        progress: cached ? 100 : 0,
        loadedBytes: cached ? KWS_TOTAL_BYTES : 0,
        totalBytes: KWS_TOTAL_BYTES,
        lastError: null,
      });
    }
    return this.snapshot;
  }

  private getOrCreateWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(
        new URL('../workers/kwsWorker.ts', import.meta.url),
        { type: 'module' }
      );

      this.worker.addEventListener(
        'message',
        (event: MessageEvent<WorkerOutMessage>) => {
          const msg = event.data;
          if (!msg) return;

          if (msg.type === 'progress') {
            const { phase, percent, loadedBytes, totalBytes } = msg.info;
            if (phase === 'ready') {
              this.cachedAssetsAvailable = true;
              this.updateSnapshot({
                progress: 100,
                loadedBytes: totalBytes,
                totalBytes,
                modelLoadedInWorker: true,
                lastError: null,
              });
            } else if (phase === 'initializing') {
              this.updateSnapshot({
                status: 'initializing',
                progress: 100,
                loadedBytes: totalBytes,
                totalBytes,
                lastError: null,
              });
            } else {
              this.updateSnapshot({
                status: 'downloading',
                progress: percent,
                loadedBytes,
                totalBytes,
                lastError: null,
              });
            }
            return;
          }

          if (msg.type === 'ready') {
            this.cachedAssetsAvailable = true;
            this.updateSnapshot({
              status:
                this.mode === 'listening'
                  ? 'listening'
                  : this.mode === 'paused' || this.mode === 'handing_off'
                  ? 'paused'
                  : 'offline_ready',
              keywordMode: this.activeKeywordMode,
              progress: 100,
              loadedBytes: KWS_TOTAL_BYTES,
              totalBytes: KWS_TOTAL_BYTES,
              modelLoadedInWorker: true,
              lastError: null,
            });
            if (this.pendingPrepare) {
              this.pendingPrepare.resolve();
              this.pendingPrepare = null;
            }
            return;
          }

          if (msg.type === 'keywords_updated') {
            this.activeKeywordMode = msg.mode;
            this.updateSnapshot({
              keywordMode: msg.mode,
              lastError: null,
            });
            if (this.pendingKeywordUpdate) {
              this.pendingKeywordUpdate.resolve();
              this.pendingKeywordUpdate = null;
            }
            return;
          }

          if (msg.type === 'detected') {
            const hit = msg.detections[0];
            if (!hit) return;
            void this.handleDetection(hit);
            return;
          }

          if (msg.type === 'error') {
            const err = new Error(
              msg.message || 'Wake-word engine error — use tap-to-speak instead.'
            );
            this.updateSnapshot({
              status: 'error',
              modelLoadedInWorker: false,
              lastError: err.message,
            });
            if (this.pendingPrepare) {
              this.pendingPrepare.reject(err);
              this.pendingPrepare = null;
            }
            if (this.pendingKeywordUpdate) {
              this.pendingKeywordUpdate.reject(err);
              this.pendingKeywordUpdate = null;
            }
          }
        }
      );

      this.worker.addEventListener('error', (event: ErrorEvent) => {
        const err = new Error(
          event.message || 'Wake-word worker crashed — use tap-to-speak instead.'
        );
        this.worker = null;
        this.activeKeywordMode = 'wake';
        this.updateSnapshot({
          enabled: false,
          status: 'error',
          keywordMode: 'wake',
          modelLoadedInWorker: false,
          lastError: err.message,
        });
        if (this.pendingPrepare) {
          this.pendingPrepare.reject(err);
          this.pendingPrepare = null;
        }
        if (this.pendingKeywordUpdate) {
          this.pendingKeywordUpdate.reject(err);
          this.pendingKeywordUpdate = null;
        }
        void this.teardownAudioGraphOnly();
      });
    }

    return this.worker;
  }

  private async prepareWorker(): Promise<void> {
    if (this.snapshot.modelLoadedInWorker) {
      return;
    }
    if (this.pendingPrepare) {
      return this.pendingPrepare.promise;
    }

    const cached = await hasCachedKwsAssets();
    this.cachedAssetsAvailable = cached;
    if (!cached && typeof navigator !== 'undefined' && !navigator.onLine) {
      const msg =
        'Offline — "Hey Meddy" wake detection needs a one-time ~18.5 MB download while online.';
      this.updateSnapshot({
        enabled: false,
        status: 'needs_download',
        progress: 0,
        loadedBytes: 0,
        modelLoadedInWorker: false,
        lastError: msg,
      });
      throw new Error(msg);
    }

    this.updateSnapshot({
      status: cached ? 'initializing' : 'downloading',
      progress: cached ? 100 : 0,
      loadedBytes: cached ? KWS_TOTAL_BYTES : 0,
      totalBytes: KWS_TOTAL_BYTES,
      lastError: null,
    });

    const worker = this.getOrCreateWorker();
    let resolveFn!: () => void;
    let rejectFn!: (err: Error) => void;
    const promise = new Promise<void>((resolve, reject) => {
      resolveFn = resolve;
      rejectFn = reject;
    });
    this.pendingPrepare = { promise, resolve: resolveFn, reject: rejectFn };
    worker.postMessage({ type: 'prepare' });
    return promise;
  }

  private appendLeadInSamples(samples16k: Float32Array): void {
    if (this.leadInSampleCount >= MAX_LEAD_IN_SAMPLES) return;
    const remaining = MAX_LEAD_IN_SAMPLES - this.leadInSampleCount;
    const slice =
      samples16k.length <= remaining ? samples16k : samples16k.slice(0, remaining);
    this.leadInChunks.push(slice);
    this.leadInSampleCount += slice.length;
  }

  private normalizeKwsTapChunk(rawSamples: Float32Array): Float32Array {
    if (rawSamples.length === 0) return new Float32Array(0);

    let peak = 0;
    let sumSq = 0;
    for (let i = 0; i < rawSamples.length; i += 1) {
      const val = Number.isFinite(rawSamples[i]) ? rawSamples[i] : 0;
      const abs = Math.abs(val);
      if (abs > peak) peak = abs;
      sumSq += val * val;
    }
    const rawRms = Math.sqrt(sumSq / rawSamples.length);

    const speechGate = Math.max(0.0028, this.tapNoiseFloorRms * 1.45);
    const isVocalChunk = rawRms >= speechGate || peak >= Math.max(0.014, this.tapNoiseFloorRms * 3.5);

    let targetGain = 1.0;
    if (isVocalChunk) {
      targetGain = Math.min(
        KWS_MAX_NORMALIZATION_GAIN,
        KWS_TARGET_SPEECH_RMS / Math.max(rawRms, 0.004),
        0.88 / Math.max(peak, 0.01)
      );
      if (targetGain < 1.0) targetGain = 1.0;
    } else {
      // Track slow ambient floor only during non-speech chunks so background hum isn't amplified.
      this.tapNoiseFloorRms = this.tapNoiseFloorRms * 0.94 + rawRms * 0.06;
    }

    this.tapCurrentGain = this.tapCurrentGain * 0.65 + targetGain * 0.35;
    const gain = this.tapCurrentGain;

    const out = new Float32Array(rawSamples.length);
    for (let i = 0; i < rawSamples.length; i += 1) {
      const s = Number.isFinite(rawSamples[i]) ? rawSamples[i] * gain : 0;
      out[i] = s > 0.98 ? 0.98 : s < -0.98 ? -0.98 : s;
    }

    const effectiveRms = rawRms * gain;
    this.lastRecentSpeechRms = isVocalChunk
      ? Math.max(effectiveRms, this.lastRecentSpeechRms * 0.85)
      : this.lastRecentSpeechRms * 0.72;

    return out;
  }

  private handleIncomingTapSamples(rawSamples: Float32Array, sourceRate: number): void {
    if (this.mode !== 'listening' && this.mode !== 'handing_off') {
      return;
    }

    if (this.mode === 'handing_off') {
      const samples16k = downsampleFloat32To16k(rawSamples, sourceRate);
      if (samples16k.length > 0) {
        this.appendLeadInSamples(samples16k);
      }
      return;
    }

    const conditionedSamples = this.normalizeKwsTapChunk(rawSamples);

    let commandChunk16k: Float32Array | null = null;
    if (this.activeKeywordMode === 'command') {
      commandChunk16k = downsampleFloat32To16k(conditionedSamples, sourceRate);
    }

    if (this.worker && this.snapshot.modelLoadedInWorker) {
      // Feed native AudioContext sampleRate so sherpa-onnx's Kaiser C++ resampler avoids
      // per-chunk fractional truncation (especially at 44.1 kHz or ScriptProcessor 4096).
      if (conditionedSamples.length > 0) {
        const clampedRate = Math.min(192000, Math.max(8000, Math.round(sourceRate)));
        this.worker.postMessage(
          { type: 'audio', samples: conditionedSamples, sampleRate: clampedRate },
          [conditionedSamples.buffer]
        );
      }
    }

    if (commandChunk16k && commandChunk16k.length > 0) {
      this.processCommandVadChunk(commandChunk16k);
    }
  }

  private appendCommandRollingChunk(samples16k: Float32Array): void {
    this.commandRollingChunks.push(samples16k);
    this.commandRollingSamples += samples16k.length;
    while (
      this.commandRollingChunks.length > 1 &&
      this.commandRollingSamples > COMMAND_ROLLING_BUFFER_SAMPLES
    ) {
      const removed = this.commandRollingChunks.shift();
      if (removed) {
        this.commandRollingSamples -= removed.length;
      }
    }
  }

  private processCommandVadChunk(samples16k: Float32Array): void {
    if (
      this.mode !== 'listening' ||
      this.activeKeywordMode !== 'command' ||
      this.commandAsrInFlight
    ) {
      return;
    }

    this.appendCommandRollingChunk(samples16k);

    const rms = computeRmsAmplitude(samples16k);
    const speechThreshold = Math.max(
      COMMAND_VAD_MIN_PEAK_RMS,
      Math.min(0.045, this.vadNoiseFloorRms * 2.3)
    );

    if (!this.vadSpeaking) {
      this.vadPreRoll.push(samples16k);
      if (this.vadPreRoll.length > COMMAND_VAD_PRE_ROLL_CHUNKS) {
        this.vadPreRoll.shift();
      }

      if (rms >= speechThreshold) {
        this.vadSpeaking = true;
        this.vadSpeechChunks = [...this.vadPreRoll];
        this.vadSpeechSamples = this.vadSpeechChunks.reduce((sum, c) => sum + c.length, 0);
        this.vadSilenceSamples = 0;
        this.vadPeakRms = rms;
        this.vadPreRoll = [];
      } else {
        this.vadNoiseFloorRms = this.vadNoiseFloorRms * 0.92 + rms * 0.08;
      }
      return;
    }

    this.vadSpeechChunks.push(samples16k);
    this.vadSpeechSamples += samples16k.length;
    if (rms > this.vadPeakRms) {
      this.vadPeakRms = rms;
    }

    if (rms >= speechThreshold * 0.75) {
      this.vadSilenceSamples = 0;
    } else {
      this.vadSilenceSamples += samples16k.length;
    }

    if (
      this.vadSilenceSamples >= COMMAND_VAD_SILENCE_HANGOVER_SAMPLES ||
      this.vadSpeechSamples >= COMMAND_VAD_MAX_UTTERANCE_SAMPLES
    ) {
      const totalSamples = this.vadSpeechSamples;
      const peakRms = this.vadPeakRms;
      const capturedChunks = this.vadSpeechChunks;
      const candidateHint = this.kwsCandidateHint;
      this.resetCommandVad();

      if (
        totalSamples < COMMAND_VAD_MIN_SPEECH_SAMPLES ||
        peakRms < COMMAND_VAD_MIN_PEAK_RMS
      ) {
        if (candidateHint) {
          this.commandUnrecognizedHandler?.(candidateHint);
        }
        return;
      }

      const utterance16k = concatFloat32Arrays(capturedChunks);
      const epoch = this.commandEpoch;
      void this.runCommandAsrRecognition(utterance16k, epoch, candidateHint);
    }
  }

  private async runCommandAsrRecognition(
    utterance16k: Float32Array,
    epoch: number,
    candidateHint: KwsCommandLabel | null
  ): Promise<void> {
    if (
      this.commandAsrInFlight ||
      epoch !== this.commandEpoch ||
      this.mode !== 'listening' ||
      this.activeKeywordMode !== 'command'
    ) {
      return;
    }

    const transport = getMedAsrTransport();
    let medAsrReady = false;
    try {
      medAsrReady = await transport.checkHealth();
    } catch {
      medAsrReady = false;
    }
    if (
      !medAsrReady ||
      !transport.transcribeSamples ||
      epoch !== this.commandEpoch ||
      this.mode !== 'listening' ||
      this.activeKeywordMode !== 'command'
    ) {
      return;
    }

    this.commandAsrInFlight = true;
    try {
      const preparedCommand = normalizeSpeechBufferForAsr(utterance16k);
      const res = await transport.transcribeSamples(preparedCommand, KWS_SAMPLE_RATE);
      if (
        epoch !== this.commandEpoch ||
        this.mode !== 'listening' ||
        this.activeKeywordMode !== 'command'
      ) {
        return;
      }

      const matched = matchStrictVoiceCommand(res.text);
      if (matched) {
        this.commandEpoch += 1;
        this.resetCommandVad();
        this.mode = 'paused';
        this.leadInChunks = [];
        this.leadInSampleCount = 0;
        if (this.audioCtx && this.audioCtx.state === 'running') {
          await this.audioCtx.suspend().catch(() => undefined);
        }
        this.worker?.postMessage({ type: 'reset' });
        this.updateSnapshot({ status: 'paused', lastError: null });

        if (this.commandHandler) {
          await this.commandHandler(matched, {
            label: matched,
            tokens: [],
            timestamps: [],
            startTime: 0,
          });
        }
        return;
      }

      if (hasMeaningfulAsrSpeech(res.text) || candidateHint) {
        this.commandUnrecognizedHandler?.(res.text || candidateHint || '');
      }
    } catch {
      // Leave draft unchanged and continue listening on transient audio/ASR failure.
    } finally {
      this.commandAsrInFlight = false;
      this.resetCommandVad();
    }
  }

  private async startAudioGraph(stream: MediaStream): Promise<void> {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;

    if (!AudioCtx) {
      throw new Error('Web Audio API is unavailable for wake-word monitoring.');
    }

    const audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }

    const chunkSamples = Math.max(
      128,
      Math.round((audioCtx.sampleRate * KWS_FRAME_MS) / 1000)
    );
    const sourceNode = audioCtx.createMediaStreamSource(stream);
    const zeroGainNode = audioCtx.createGain();
    zeroGainNode.gain.value = 0;

    let tapNode: AudioNode;
    if (audioCtx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      const workletBlob = new Blob([KWS_WORKLET_SOURCE], {
        type: 'application/javascript',
      });
      const workletUrl = URL.createObjectURL(workletBlob);
      try {
        await audioCtx.audioWorklet.addModule(workletUrl);
      } finally {
        URL.revokeObjectURL(workletUrl);
      }
      const workletNode = new AudioWorkletNode(audioCtx, KWS_TAP_PROCESSOR_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { chunkSamples },
      });
      workletNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
        if (event.data instanceof Float32Array) {
          this.handleIncomingTapSamples(event.data, audioCtx.sampleRate);
        }
      };
      tapNode = workletNode;
    } else if (typeof audioCtx.createScriptProcessor === 'function') {
      const processor = audioCtx.createScriptProcessor(4096, 2, 1);
      processor.onaudioprocess = (event) => {
        const chCount = event.inputBuffer.numberOfChannels;
        if (chCount <= 1) {
          this.handleIncomingTapSamples(
            new Float32Array(event.inputBuffer.getChannelData(0)),
            audioCtx.sampleRate
          );
          return;
        }
        const ch0 = event.inputBuffer.getChannelData(0);
        const ch1 = event.inputBuffer.getChannelData(1);
        const mixed = new Float32Array(ch0.length);
        for (let i = 0; i < ch0.length; i += 1) {
          mixed[i] = (ch0[i] + ch1[i]) * 0.5;
        }
        this.handleIncomingTapSamples(mixed, audioCtx.sampleRate);
      };
      tapNode = processor;
    } else {
      await audioCtx.close().catch(() => undefined);
      throw new Error('AudioWorklet is unavailable in this browser.');
    }

    // Silent sink keeps AudioWorklet active across Chrome/Android/Safari without feedback.
    sourceNode.connect(tapNode);
    tapNode.connect(zeroGainNode);
    zeroGainNode.connect(audioCtx.destination);

    this.audioCtx = audioCtx;
    this.sourceNode = sourceNode;
    this.tapNode = tapNode;
    this.zeroGainNode = zeroGainNode;
  }

  private async teardownAudioGraphOnly(): Promise<void> {
    this.mode = 'off';
    this.leadInChunks = [];
    this.leadInSampleCount = 0;

    const tapNode = this.tapNode;
    const sourceNode = this.sourceNode;
    const zeroGainNode = this.zeroGainNode;
    const audioCtx = this.audioCtx;
    const rawStream = this.rawStream;

    this.sourceNode = null;
    this.tapNode = null;
    this.zeroGainNode = null;
    this.audioCtx = null;
    this.rawStream = null;

    if (tapNode && 'port' in tapNode) {
      try {
        (tapNode as AudioWorkletNode).port.onmessage = null;
      } catch {
        // Ignore cleanup failures
      }
    }
    if (tapNode && 'onaudioprocess' in tapNode) {
      try {
        (tapNode as ScriptProcessorNode).onaudioprocess = null;
      } catch {
        // Ignore cleanup failures
      }
    }

    try {
      sourceNode?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    try {
      tapNode?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    try {
      zeroGainNode?.disconnect();
    } catch {
      // Ignore disconnect errors
    }

    stopMediaStreamTracks(rawStream);

    if (audioCtx && audioCtx.state !== 'closed') {
      await audioCtx.close().catch(() => undefined);
    }
  }

  private async setWorkerKeywords(
    keywords: readonly KwsKeywordSpec[],
    mode: KwsKeywordMode
  ): Promise<void> {
    if (!this.worker || !this.snapshot.modelLoadedInWorker) {
      throw new Error('KWS worker is not ready to update keywords.');
    }

    if (this.pendingKeywordUpdate) {
      this.pendingKeywordUpdate.reject(new Error('Superseded by newer keyword update.'));
      this.pendingKeywordUpdate = null;
    }

    let resolveFn!: () => void;
    let rejectFn!: (err: Error) => void;
    const promise = new Promise<void>((resolve, reject) => {
      resolveFn = resolve;
      rejectFn = reject;
    });
    this.pendingKeywordUpdate = { promise, resolve: resolveFn, reject: rejectFn };
    this.worker.postMessage({ type: 'set_keywords', keywords, mode });
    await promise;
  }

  private async handleDetection(detection: KwsWakeDetection): Promise<void> {
    const now = Date.now();
    if (this.mode !== 'listening' || !this.snapshot.enabled || !this.rawStream) {
      return;
    }

    if (this.activeKeywordMode === 'command') {
      if (
        detection.label !== 'Confirm entry' &&
        detection.label !== 'Cancel entry' &&
        detection.label !== 'Repeat details' &&
        detection.label !== 'Spell name'
      ) {
        return;
      }

      // Gate all command paths through local MedASR transcription + matchStrictVoiceCommand().
      // KWS only provides a candidate hint and ensures quiet utterances still run through VAD -> MedASR.
      this.kwsCandidateHint = detection.label;
      if (!this.vadSpeaking && !this.commandAsrInFlight && this.commandRollingChunks.length > 0) {
        this.vadSpeaking = true;
        this.vadSpeechChunks = [...this.commandRollingChunks];
        this.vadSpeechSamples = this.commandRollingSamples;
        this.vadSilenceSamples = 0;
        this.vadPeakRms = Math.max(
          COMMAND_VAD_MIN_PEAK_RMS,
          ...this.vadSpeechChunks.map((chunk) => computeRmsAmplitude(chunk))
        );
        this.vadPreRoll = [];
      }
      return;
    }

    if (now - this.lastWakeTimestamp < WAKE_DEBOUNCE_MS) {
      return;
    }
    // Require minimal speech energy relative to idle floor before accepting low-threshold wakes.
    if (this.lastRecentSpeechRms < Math.max(0.004, this.tapNoiseFloorRms * 1.3)) {
      return;
    }
    this.lastWakeTimestamp = now;

    // Collect post-wake lead-in samples while the existing DeepFilterNet3 + MediaRecorder spins up.
    this.mode = 'handing_off';
    this.leadInChunks = [];
    this.leadInSampleCount = 0;
    this.worker?.postMessage({ type: 'reset' });

    this.updateSnapshot({
      status: 'paused',
      lastWakeAt: now,
      lastError: null,
    });

    try {
      navigator.vibrate?.(40);
    } catch {
      // Ignore unsupported vibration
    }

    const consumeLeadInSamples = (): Float32Array | null => {
      if (this.leadInChunks.length === 0) return null;
      const combined = concatFloat32Arrays(this.leadInChunks);
      this.leadInChunks = [];
      this.leadInSampleCount = 0;
      return combined;
    };

    const onRecorderStarted = () => {
      if (this.mode === 'handing_off') {
        this.mode = 'paused';
      }
      if (this.audioCtx && this.audioCtx.state === 'running') {
        void this.audioCtx.suspend().catch(() => undefined);
      }
    };

    if (!this.wakeHandler) {
      await this.resumeAfterRecording();
      return;
    }

    try {
      await this.wakeHandler({
        detection,
        sharedStream: this.rawStream,
        consumeLeadInSamples,
        onRecorderStarted,
      });
    } catch (err) {
      this.leadInChunks = [];
      this.leadInSampleCount = 0;
      const message =
        err instanceof Error ? err.message : 'Unable to start recording after wake trigger.';
      this.updateSnapshot({ lastError: message });
      await this.resumeAfterRecording();
    }
  }

  /**
   * Starts "Hey Meddy" wake listening once microphone permission is granted:
   * downloads/verifies ~18.5 MB assets lazily if missing, opens a single shared
   * mic stream, and starts KWS standby.
   */
  async enable(): Promise<void> {
    if (
      this.snapshot.enabled &&
      (this.mode === 'listening' ||
        this.snapshot.status === 'downloading' ||
        this.snapshot.status === 'initializing')
    ) {
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone recording is not supported in this browser.');
    }

    const gen = ++this.enableGeneration;
    this.ensureDeviceChangeListener();
    this.updateSnapshot({ enabled: true, lastError: null });

    try {
      await this.prepareWorker();
      if (gen !== this.enableGeneration) {
        return;
      }

      if (
        !this.rawStream ||
        !this.rawStream.getAudioTracks().some((track) => track.readyState === 'live')
      ) {
        stopMediaStreamTracks(this.rawStream);
        const stream = await openPreferredAudioStream(getPreferredMicDeviceId());
        if (gen !== this.enableGeneration) {
          stopMediaStreamTracks(stream);
          return;
        }
        stream.getAudioTracks().forEach((track) => {
          track.onended = () => {
            if (this.snapshot.enabled) {
              void this.disable(
                'Microphone access ended — allow microphone in browser to resume wake listening.'
              );
            }
          };
        });
        this.rawStream = stream;
        const activeInfo = describeActiveAudioStream(stream);
        console.info('[F2R Audio Input]', activeInfo);
        this.updateSnapshot({
          activeDeviceId: activeInfo?.deviceId || '',
          activeDeviceLabel: activeInfo?.label || null,
        });
      } else {
        const activeInfo = describeActiveAudioStream(this.rawStream);
        this.updateSnapshot({
          activeDeviceId: activeInfo?.deviceId || '',
          activeDeviceLabel: activeInfo?.label || null,
        });
      }

      if (!this.audioCtx) {
        await this.startAudioGraph(this.rawStream);
      } else if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }

      if (gen !== this.enableGeneration) {
        await this.teardownAudioGraphOnly();
        return;
      }

      this.activeKeywordMode = 'wake';
      this.worker?.postMessage({ type: 'reset' });
      this.mode = 'listening';
      this.updateSnapshot({
        enabled: true,
        status: 'listening',
        keywordMode: 'wake',
        progress: 100,
        loadedBytes: KWS_TOTAL_BYTES,
        totalBytes: KWS_TOTAL_BYTES,
        modelLoadedInWorker: true,
        lastError: null,
      });
    } catch (err) {
      if (gen === this.enableGeneration) {
        await this.teardownAudioGraphOnly();
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to start "Hey Meddy" wake detection.';
        this.updateSnapshot({
          enabled: false,
          status:
            !this.cachedAssetsAvailable && /offline/i.test(message)
              ? 'needs_download'
              : 'error',
          lastError: message,
        });
      }
      throw err;
    }
  }

  /**
   * Suspends KWS audio processing during manual tap-to-record and lends the
   * already-open raw MediaStream so only one microphone capture runs at a time.
   */
  async pauseForManualRecording(): Promise<MediaStream | null> {
    if (!this.snapshot.enabled || !this.rawStream) {
      return null;
    }
    const hasLiveTrack = this.rawStream
      .getAudioTracks()
      .some((track) => track.readyState === 'live');
    if (!hasLiveTrack) {
      return null;
    }

    this.mode = 'paused';
    this.leadInChunks = [];
    this.leadInSampleCount = 0;
    this.worker?.postMessage({ type: 'reset' });
    if (this.audioCtx && this.audioCtx.state === 'running') {
      await this.audioCtx.suspend().catch(() => undefined);
    }
    this.updateSnapshot({ status: 'paused' });
    return this.rawStream;
  }

  /**
   * Pauses KWS audio ingestion while TTS readback speaks so synthesized
   * audio does not self-trigger wake or voice commands.
   */
  async pauseForReadback(): Promise<void> {
    this.commandEpoch += 1;
    this.resetCommandVad();
    if (!this.snapshot.enabled) {
      return;
    }
    this.mode = 'paused';
    this.leadInChunks = [];
    this.leadInSampleCount = 0;
    this.worker?.postMessage({ type: 'reset' });
    if (this.audioCtx && this.audioCtx.state === 'running') {
      await this.audioCtx.suspend().catch(() => undefined);
    }
    this.updateSnapshot({ status: 'paused' });
  }

  /**
   * Switches active command listening cleanly to "Confirm entry", "Cancel entry",
   * and "Repeat details" using KWS fast-path when available plus local VAD + MedASR
   * command recognition on the existing microphone stream.
   */
  async startCommandListening(): Promise<boolean> {
    this.commandEpoch += 1;
    this.resetCommandVad();

    let kwsWorkerAvailable = false;
    if (this.snapshot.enabled && this.worker && this.snapshot.modelLoadedInWorker) {
      kwsWorkerAvailable = true;
    } else {
      try {
        await this.enable();
        kwsWorkerAvailable = Boolean(this.worker && this.snapshot.modelLoadedInWorker);
      } catch {
        kwsWorkerAvailable = false;
      }
    }

    const medAsrReady = await getMedAsrTransport().checkHealth().catch(() => false);
    // Strict safety rule: NEVER allow command mode if local MedASR is unavailable,
    // because KWS label-only confirmations are explicitly forbidden.
    if (!medAsrReady) {
      return false;
    }

    // Ensure shared mic stream & audio graph are open when running MedASR-only command path.
    if (
      !this.rawStream ||
      !this.rawStream.getAudioTracks().some((track) => track.readyState === 'live')
    ) {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        return false;
      }
      stopMediaStreamTracks(this.rawStream);
      try {
        const stream = await openPreferredAudioStream(getPreferredMicDeviceId());
        stream.getAudioTracks().forEach((track) => {
          track.onended = () => {
            if (this.snapshot.enabled) {
              void this.disable(
                'Microphone access ended — allow microphone in browser to resume voice commands.'
              );
            }
          };
        });
        this.rawStream = stream;
        const activeInfo = describeActiveAudioStream(stream);
        this.updateSnapshot({
          activeDeviceId: activeInfo?.deviceId || '',
          activeDeviceLabel: activeInfo?.label || null,
        });
      } catch {
        return false;
      }
    }

    if (!this.audioCtx) {
      try {
        await this.startAudioGraph(this.rawStream);
      } catch {
        return false;
      }
    }

    this.mode = 'paused';
    this.leadInChunks = [];
    this.leadInSampleCount = 0;
    if (this.audioCtx && this.audioCtx.state === 'running') {
      await this.audioCtx.suspend().catch(() => undefined);
    }

    if (kwsWorkerAvailable && this.worker && this.snapshot.modelLoadedInWorker) {
      await this.setWorkerKeywords(COMMAND_KEYWORD_ENTRIES, 'command');
      this.worker?.postMessage({ type: 'reset' });
    } else {
      this.activeKeywordMode = 'command';
    }

    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume().catch(() => undefined);
    }

    this.mode = 'listening';
    this.updateSnapshot({
      enabled: true,
      status: 'listening',
      keywordMode: 'command',
      lastError: null,
    });
    return true;
  }

  /**
   * Resumes "Hey Meddy" wake standby after recording or readback/command flow completes.
   */
  async resumeAfterRecording(): Promise<void> {
    this.commandEpoch += 1;
    this.resetCommandVad();
    if (!this.snapshot.enabled) {
      return;
    }

    if (!this.worker || !this.snapshot.modelLoadedInWorker) {
      await this.disable(null);
      return;
    }

    const hasLiveTrack = Boolean(
      this.rawStream?.getAudioTracks().some((track) => track.readyState === 'live')
    );

    if (!hasLiveTrack) {
      await this.disable('Microphone disconnected — reconnect mic or tap to restart.');
      return;
    }

    this.leadInChunks = [];
    this.leadInSampleCount = 0;
    if (this.activeKeywordMode !== 'wake' && this.worker && this.snapshot.modelLoadedInWorker) {
      if (this.audioCtx && this.audioCtx.state === 'running') {
        await this.audioCtx.suspend().catch(() => undefined);
      }
      await this.setWorkerKeywords([HEY_MEDDY_KEYWORD_ENTRY], 'wake');
    }
    this.worker?.postMessage({ type: 'reset' });

    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume().catch(() => undefined);
    }

    this.mode = 'listening';
    this.updateSnapshot({
      status: 'listening',
      keywordMode: 'wake',
      lastError: null,
    });
  }

  /**
   * Stops wake listening, releases the shared mic and AudioContext, and terminates
   * the KWS worker to free WASM heap memory while keeping CacheStorage intact.
   */
  async disable(errorMessage: string | null = null): Promise<void> {
    const disableGen = ++this.enableGeneration;
    this.commandEpoch += 1;
    this.resetCommandVad();
    if (this.pendingPrepare) {
      const rejectFn = this.pendingPrepare.reject;
      this.pendingPrepare = null;
      rejectFn(new Error(errorMessage || 'Wake listening stopped.'));
    }
    if (this.pendingKeywordUpdate) {
      const rejectKw = this.pendingKeywordUpdate.reject;
      this.pendingKeywordUpdate = null;
      rejectKw(new Error(errorMessage || 'Wake listening stopped.'));
    }
    this.activeKeywordMode = 'wake';

    const worker = this.worker;
    this.worker = null;
    if (worker) {
      try {
        worker.terminate();
      } catch {
        // Ignore worker termination failure
      }
    }

    await this.teardownAudioGraphOnly();
    if (this.enableGeneration !== disableGen) {
      return;
    }

    const cached = await hasCachedKwsAssets();
    if (this.enableGeneration !== disableGen) {
      return;
    }
    this.cachedAssetsAvailable = cached;

    this.updateSnapshot({
      enabled: false,
      status: errorMessage ? 'error' : cached ? 'offline_ready' : 'off',
      keywordMode: 'wake',
      progress: cached ? 100 : 0,
      loadedBytes: cached ? KWS_TOTAL_BYTES : 0,
      totalBytes: KWS_TOTAL_BYTES,
      modelLoadedInWorker: false,
      activeDeviceId: '',
      activeDeviceLabel: null,
      lastError: errorMessage,
    });
  }

  /**
   * Rebinds the live KWS/command stream to `deviceId` (or default when `' '`)
   * without restarting workers or touching saved settings.
   */
  async switchMicrophoneDevice(deviceId: string): Promise<void> {
    setPreferredMicDeviceId(deviceId);
    await this.rebindActiveMicrophoneIfIdle(true);
  }

  private async rebindActiveMicrophoneIfIdle(force = false): Promise<void> {
    if (this.rebindInProgress || !this.snapshot.enabled) {
      return;
    }
    if (this.mode !== 'listening' && this.mode !== 'paused') {
      return;
    }

    const preferredId = getPreferredMicDeviceId();
    const currentInfo = describeActiveAudioStream(this.rawStream);
    if (!force && preferredId && currentInfo?.deviceId === preferredId) {
      return;
    }

    this.rebindInProgress = true;
    const prevMode = this.mode;
    const prevKeywordMode = this.activeKeywordMode;
    try {
      const nextStream = await openPreferredAudioStream(preferredId);
      if (!this.snapshot.enabled || (this.mode !== prevMode && !force)) {
        stopMediaStreamTracks(nextStream);
        return;
      }
      nextStream.getAudioTracks().forEach((track) => {
        track.onended = () => {
          if (this.snapshot.enabled) {
            void this.disable(
              'Microphone access ended — allow microphone in browser to resume wake listening.'
            );
          }
        };
      });

      await this.teardownAudioGraphOnly();
      this.rawStream = nextStream;
      this.tapNoiseFloorRms = 0.0035;
      this.tapCurrentGain = 1.0;
      this.lastRecentSpeechRms = 0;

      await this.startAudioGraph(nextStream);
      this.activeKeywordMode = prevKeywordMode;
      this.worker?.postMessage({ type: 'reset' });
      if (prevMode === 'paused' && this.audioCtx?.state === 'running') {
        await this.audioCtx.suspend().catch(() => undefined);
      }
      this.mode = prevMode;

      const activeInfo = describeActiveAudioStream(nextStream);
      console.info('[F2R Audio Input Switched]', activeInfo);
      this.updateSnapshot({
        status: prevMode === 'paused' ? 'paused' : 'listening',
        activeDeviceId: activeInfo?.deviceId || '',
        activeDeviceLabel: activeInfo?.label || null,
        lastError: null,
      });
    } catch (err) {
      console.warn('[F2R Audio Input] Failed to rebind microphone:', err);
    } finally {
      this.rebindInProgress = false;
    }
  }
}

const controller = new BrowserKwsWakeController();

export function getKwsSnapshot(): KwsReadinessSnapshot {
  return controller.getSnapshot();
}

export function subscribeKwsState(
  listener: (snapshot: KwsReadinessSnapshot) => void
): () => void {
  return controller.subscribe(listener);
}

export function inspectKwsReadiness(): Promise<KwsReadinessSnapshot> {
  return controller.inspectReadiness();
}

export function setKwsWakeHandler(handler: WakeDetectionHandler | null): void {
  controller.setWakeHandler(handler);
}

export function setKwsCommandHandler(handler: CommandDetectionHandler | null): void {
  controller.setCommandHandler(handler);
}

export function setKwsCommandUnrecognizedHandler(
  handler: ((transcript: string) => void) | null
): void {
  controller.setCommandUnrecognizedHandler(handler);
}

export function pauseKwsForReadback(): Promise<void> {
  return controller.pauseForReadback();
}

export function startKwsCommandListening(): Promise<boolean> {
  return controller.startCommandListening();
}

export function enableHandsFreeWake(): Promise<void> {
  return controller.enable();
}

export function disableHandsFreeWake(): Promise<void> {
  return controller.disable(null);
}

export function pauseKwsForManualRecording(): Promise<MediaStream | null> {
  return controller.pauseForManualRecording();
}

export function resumeKwsAfterRecording(): Promise<void> {
  return controller.resumeAfterRecording();
}

export function switchKwsMicrophoneDevice(deviceId: string): Promise<void> {
  return controller.switchMicrophoneDevice(deviceId);
}
