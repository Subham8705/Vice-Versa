import {
  MEDASR_MODEL_ID,
  MEDASR_TOTAL_BYTES,
  hasCachedMedAsrAssets,
} from './medasrAssets';
import type {
  MedAsrProgressInfo,
  MedAsrReadinessSnapshot,
} from './medasrTypes';

export interface MedAsrTranscriptionResponse {
  text: string;
  model: string;
  latencyMs: number;
  durationSec?: number;
}

export interface MedAsrTransport {
  checkHealth(): Promise<boolean>;
  transcribeWav?(wavBlob: Blob): Promise<MedAsrTranscriptionResponse>;
  transcribeSamples?(
    samples: Float32Array,
    sampleRate: number
  ): Promise<MedAsrTranscriptionResponse>;
  inspectReadiness?(): Promise<MedAsrReadinessSnapshot>;
  prepare?(): Promise<void>;
  getSnapshot?(): MedAsrReadinessSnapshot;
  subscribe?(listener: (snapshot: MedAsrReadinessSnapshot) => void): () => void;
}

type WorkerOutMessage =
  | { type: 'progress'; info: MedAsrProgressInfo }
  | { type: 'ready' }
  | { type: 'result'; text: string; latencyMs: number }
  | { type: 'error'; message: string };

/**
 * In-browser WebAssembly + Web Worker transport running sherpa-onnx MedASR INT8
 * completely on-device without any local or remote server after initial caching.
 */
export class BrowserWasmMedAsrTransport implements MedAsrTransport {
  private workerInstance: Worker | null = null;
  private snapshot: MedAsrReadinessSnapshot = {
    status: 'checking',
    progress: 0,
    loadedBytes: 0,
    totalBytes: MEDASR_TOTAL_BYTES,
    bytesPerSec: 0,
    etaSeconds: null,
    modelLoadedInWorker: false,
    lastError: null,
  };

  private readonly listeners = new Set<(snapshot: MedAsrReadinessSnapshot) => void>();
  private pendingPrepare: {
    promise: Promise<void>;
    resolve: () => void;
    reject: (err: Error) => void;
  } | null = null;
  private pendingTranscribe: {
    resolve: (value: { text: string; latencyMs: number }) => void;
    reject: (err: Error) => void;
  } | null = null;
  private inspectPromise: Promise<MedAsrReadinessSnapshot> | null = null;

  private updateSnapshot(partial: Partial<MedAsrReadinessSnapshot>) {
    this.snapshot = { ...this.snapshot, ...partial };
    this.listeners.forEach((cb) => cb(this.snapshot));
  }

  getSnapshot(): MedAsrReadinessSnapshot {
    return this.snapshot;
  }

  subscribe(listener: (snapshot: MedAsrReadinessSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private getWorker(): Worker {
    if (!this.workerInstance) {
      this.workerInstance = new Worker(
        new URL('../workers/medasrWorker.ts', import.meta.url),
        { type: 'module' }
      );

      this.workerInstance.addEventListener(
        'message',
        (event: MessageEvent<WorkerOutMessage>) => {
          const msg = event.data;
          if (!msg) return;

          if (msg.type === 'progress') {
            const { phase, percent, loadedBytes, totalBytes, bytesPerSec, etaSeconds } =
              msg.info;
            if (phase === 'ready') {
              this.updateSnapshot({
                status: 'offline_ready',
                progress: 100,
                loadedBytes: totalBytes,
                totalBytes,
                bytesPerSec: 0,
                etaSeconds: null,
                modelLoadedInWorker: true,
                lastError: null,
              });
            } else if (phase === 'initializing' || phase === 'verifying') {
              this.updateSnapshot({
                status: 'initializing',
                progress: phase === 'verifying' ? 99 : 100,
                loadedBytes: totalBytes,
                totalBytes,
                bytesPerSec: 0,
                etaSeconds: null,
                lastError: null,
              });
            } else {
              this.updateSnapshot({
                status: 'downloading',
                progress: percent,
                loadedBytes,
                totalBytes,
                bytesPerSec: bytesPerSec ?? 0,
                etaSeconds: etaSeconds ?? null,
                lastError: null,
              });
            }
            return;
          }

          if (msg.type === 'ready') {
            this.updateSnapshot({
              status: 'offline_ready',
              progress: 100,
              loadedBytes: MEDASR_TOTAL_BYTES,
              totalBytes: MEDASR_TOTAL_BYTES,
              bytesPerSec: 0,
              etaSeconds: null,
              modelLoadedInWorker: true,
              lastError: null,
            });
            if (this.pendingPrepare) {
              this.pendingPrepare.resolve();
              this.pendingPrepare = null;
            }
            return;
          }

          if (msg.type === 'result') {
            this.updateSnapshot({
              status: 'offline_ready',
              progress: 100,
              loadedBytes: MEDASR_TOTAL_BYTES,
              totalBytes: MEDASR_TOTAL_BYTES,
              bytesPerSec: 0,
              etaSeconds: null,
              modelLoadedInWorker: true,
              lastError: null,
            });
            if (this.pendingPrepare) {
              this.pendingPrepare.resolve();
              this.pendingPrepare = null;
            }
            if (this.pendingTranscribe) {
              this.pendingTranscribe.resolve({
                text: msg.text,
                latencyMs: msg.latencyMs,
              });
              this.pendingTranscribe = null;
            }
            return;
          }

          if (msg.type === 'error') {
            const err = new Error(
              msg.message || 'On-device MedASR failed — type your note instead.'
            );
            void hasCachedMedAsrAssets().then((cached) => {
              this.updateSnapshot({
                status: cached ? 'offline_ready' : 'error',
                progress: cached ? 100 : this.snapshot.progress,
                bytesPerSec: 0,
                etaSeconds: null,
                modelLoadedInWorker: false,
                lastError: err.message,
              });
            });
            if (this.pendingTranscribe) {
              this.pendingTranscribe.reject(err);
              this.pendingTranscribe = null;
            }
            if (this.pendingPrepare) {
              this.pendingPrepare.reject(err);
              this.pendingPrepare = null;
            }
          }
        }
      );

      this.workerInstance.addEventListener('error', (event: ErrorEvent) => {
        const err = new Error(
          event.message || 'On-device MedASR worker error — type your note instead.'
        );
        this.workerInstance = null;
        this.updateSnapshot({
          status: 'error',
          bytesPerSec: 0,
          etaSeconds: null,
          modelLoadedInWorker: false,
          lastError: err.message,
        });
        if (this.pendingTranscribe) {
          this.pendingTranscribe.reject(err);
          this.pendingTranscribe = null;
        }
        if (this.pendingPrepare) {
          this.pendingPrepare.reject(err);
          this.pendingPrepare = null;
        }
      });
    }

    return this.workerInstance;
  }

  async inspectReadiness(): Promise<MedAsrReadinessSnapshot> {
    if (
      this.snapshot.status === 'downloading' ||
      this.snapshot.status === 'initializing'
    ) {
      return this.snapshot;
    }

    if (!this.inspectPromise) {
      this.inspectPromise = hasCachedMedAsrAssets()
        .then((cached) => {
          // Do not clobber active download/init transitions
          if (
            this.snapshot.status !== 'downloading' &&
            this.snapshot.status !== 'initializing'
          ) {
            this.updateSnapshot({
              status: cached ? 'offline_ready' : 'needs_download',
              progress: cached ? 100 : 0,
              loadedBytes: cached ? MEDASR_TOTAL_BYTES : 0,
              totalBytes: MEDASR_TOTAL_BYTES,
              bytesPerSec: 0,
              etaSeconds: null,
              lastError: null,
            });
          }
          return this.snapshot;
        })
        .finally(() => {
          this.inspectPromise = null;
        });
    }

    return this.inspectPromise;
  }

  async checkHealth(): Promise<boolean> {
    const state = await this.inspectReadiness();
    return state.status === 'offline_ready';
  }

  async prepare(): Promise<void> {
    if (this.snapshot.modelLoadedInWorker && this.snapshot.status === 'offline_ready') {
      return;
    }

    if (this.pendingPrepare) {
      return this.pendingPrepare.promise;
    }

    const cached = await hasCachedMedAsrAssets();
    if (!cached && typeof navigator !== 'undefined' && !navigator.onLine) {
      const offlineMsg =
        'Offline — MedASR requires a one-time ~158 MB download while connected before offline speech works. Type your note instead.';
      this.updateSnapshot({
        status: 'needs_download',
        progress: 0,
        loadedBytes: 0,
        bytesPerSec: 0,
        etaSeconds: null,
        modelLoadedInWorker: false,
        lastError: offlineMsg,
      });
      throw new Error(offlineMsg);
    }

    this.updateSnapshot({
      status: cached ? 'initializing' : 'downloading',
      progress: cached ? 100 : 0,
      loadedBytes: cached ? MEDASR_TOTAL_BYTES : 0,
      totalBytes: MEDASR_TOTAL_BYTES,
      bytesPerSec: 0,
      etaSeconds: null,
      lastError: null,
    });

    const worker = this.getWorker();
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

  async transcribeSamples(
    samples: Float32Array,
    sampleRate: number
  ): Promise<MedAsrTranscriptionResponse> {
    if (this.pendingTranscribe) {
      throw new Error('MedASR transcription already in progress.');
    }

    await this.prepare();

    const worker = this.getWorker();
    const audioCopy = new Float32Array(samples);

    const workerResult = await new Promise<{ text: string; latencyMs: number }>(
      (resolve, reject) => {
        this.pendingTranscribe = { resolve, reject };
        worker.postMessage(
          { type: 'transcribe', audio: audioCopy, sampleRate },
          [audioCopy.buffer]
        );
      }
    );

    return {
      text: workerResult.text,
      model: MEDASR_MODEL_ID,
      latencyMs: workerResult.latencyMs,
      durationSec: samples.length / sampleRate,
    };
  }
}

const DEFAULT_LOOPBACK_MEDASR_URL = 'http://127.0.0.1:8765';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/**
 * Legacy helper retained for interface verification; not used as the active browser ASR path.
 */
export function resolveLoopbackMedAsrUrl(rawUrl?: string): string {
  const candidate = (rawUrl || DEFAULT_LOOPBACK_MEDASR_URL).trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(`Invalid local MedASR service URL: ${candidate}`);
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error(
      `Refusing non-loopback MedASR URL (${parsed.hostname}). Audio must stay on this device.`
    );
  }
  return parsed.toString().replace(/\/+$/, '');
}

/**
 * Legacy loopback transport retained unused by the app runtime.
 */
export class LoopbackMedAsrTransport implements MedAsrTransport {
  private readonly baseUrl: string;

  constructor(baseUrl?: string) {
    this.baseUrl = resolveLoopbackMedAsrUrl(baseUrl);
  }

  async checkHealth(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/health`, {
        method: 'GET',
      });
      if (!response.ok) return false;
      const data = (await response.json()) as { status?: string };
      return data.status === 'ready';
    } catch {
      return false;
    }
  }

  async transcribeWav(wavBlob: Blob): Promise<MedAsrTranscriptionResponse> {
    const formData = new FormData();
    formData.append('audio', wavBlob, 'recording.wav');

    const response = await fetch(`${this.baseUrl}/transcribe`, {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      let detail = `Local MedASR service returned HTTP ${response.status}`;
      try {
        const errBody = (await response.json()) as { detail?: string };
        if (errBody?.detail) {
          detail = errBody.detail;
        }
      } catch {
        // Ignore JSON parse failure
      }
      throw new Error(detail);
    }

    const payload = (await response.json()) as Partial<MedAsrTranscriptionResponse>;
    return {
      text: (payload.text || '').trim(),
      model: payload.model || 'google/medasr',
      latencyMs: typeof payload.latencyMs === 'number' ? payload.latencyMs : 0,
      durationSec: payload.durationSec,
    };
  }
}

let activeTransport: MedAsrTransport = new BrowserWasmMedAsrTransport();

export function getMedAsrTransport(): MedAsrTransport {
  return activeTransport;
}

export function setMedAsrTransport(transport: MedAsrTransport): void {
  activeTransport = transport;
}
