import {
  MEDASR_SAMPLE_RATE,
  encodeMono16kWav,
  prepareMono16kAudio,
} from './audioPipeline';
import { MEDASR_MODEL_ID } from './medasrAssets';
import { getMedAsrTransport } from './medasrTransport';
import {
  startDenoisedMicCapture,
  type DenoiserCaptureSession,
} from './noiseSuppression';
import type {
  MedAsrReadinessSnapshot,
  MedAsrTranscriptionResult,
} from './medasrTypes';

export { encodeMono16kWav, MEDASR_SAMPLE_RATE };
export type { MedAsrReadinessSnapshot, MedAsrTranscriptionResult };

// Allow DeepFilterNet3's ~71 ms buffered processing delay to flush into MediaRecorder on stop.
const DENOISER_TAIL_FLUSH_MS = 90;

let activeRawStream: MediaStream | null = null;
let activeCaptureSession: DenoiserCaptureSession | null = null;
let activeRecorder: MediaRecorder | null = null;
let recordedChunks: BlobPart[] = [];
let recorderMimeType = '';
let captureGeneration = 0;

function getBestAudioMimeType(): string | undefined {
  if (
    typeof MediaRecorder === 'undefined' ||
    typeof MediaRecorder.isTypeSupported !== 'function'
  ) {
    return undefined;
  }
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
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
      // Ignore track stop errors
    }
  });
}

function createStartedRecorder(stream: MediaStream): MediaRecorder {
  recordedChunks = [];
  const preferredMime = getBestAudioMimeType();
  const recorder = preferredMime
    ? new MediaRecorder(stream, { mimeType: preferredMime })
    : new MediaRecorder(stream);

  recorderMimeType = recorder.mimeType || preferredMime || 'audio/webm';
  recorder.ondataavailable = (event: BlobEvent) => {
    if (event.data && event.data.size > 0) {
      recordedChunks.push(event.data);
    }
  };

  recorder.start(250);
  return recorder;
}

export function getMedAsrSnapshot(): MedAsrReadinessSnapshot {
  const transport = getMedAsrTransport();
  if (transport.getSnapshot) {
    return transport.getSnapshot();
  }
  return {
    status: 'needs_download',
    progress: 0,
    loadedBytes: 0,
    totalBytes: 0,
    bytesPerSec: 0,
    etaSeconds: null,
    modelLoadedInWorker: false,
    lastError: null,
  };
}

export function subscribeMedAsrState(
  listener: (snapshot: MedAsrReadinessSnapshot) => void
): () => void {
  const transport = getMedAsrTransport();
  if (transport.subscribe) {
    return transport.subscribe(listener);
  }
  return () => {};
}

export async function inspectMedAsrReadiness(): Promise<MedAsrReadinessSnapshot> {
  const transport = getMedAsrTransport();
  if (transport.inspectReadiness) {
    return transport.inspectReadiness();
  }
  const ok = await transport.checkHealth();
  return {
    status: ok ? 'offline_ready' : 'needs_download',
    progress: ok ? 100 : 0,
    loadedBytes: 0,
    totalBytes: 0,
    bytesPerSec: 0,
    etaSeconds: null,
    modelLoadedInWorker: ok,
    lastError: null,
  };
}

export async function prepareMedAsr(): Promise<void> {
  const transport = getMedAsrTransport();
  if (transport.prepare) {
    await transport.prepare();
  }
}

export async function checkMedAsrReady(): Promise<boolean> {
  return getMedAsrTransport().checkHealth();
}

/**
 * Starts a clean mono microphone capture kept completely on-device, inserting
 * DeepFilterNet3 noise suppression when available and falling back to raw audio.
 */
export async function startRecording(): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone recording is not supported in this browser.');
  }

  if (typeof MediaRecorder === 'undefined') {
    throw new Error(
      'Voice recording is not supported on this device — type your note instead.'
    );
  }

  cancelRecording();
  const generation = captureGeneration;

  const rawStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  if (generation !== captureGeneration) {
    stopStreamTracks(rawStream);
    throw new Error('Recording cancelled.');
  }

  activeRawStream = rawStream;

  let captureSession = await startDenoisedMicCapture(rawStream, {
    isCancelled: () => generation !== captureGeneration,
  });

  if (generation !== captureGeneration) {
    await captureSession.dispose();
    stopStreamTracks(rawStream);
    if (activeRawStream === rawStream) {
      activeRawStream = null;
    }
    throw new Error('Recording cancelled.');
  }

  activeCaptureSession = captureSession;

  try {
    activeRecorder = createStartedRecorder(captureSession.stream);
  } catch (err) {
    if (captureSession.denoiserApplied) {
      console.warn(
        '[F2R Denoiser] MediaRecorder rejected denoised stream; falling back to raw mic:',
        err
      );
      await captureSession.dispose();
      captureSession = {
        stream: rawStream,
        denoiserApplied: false,
        fallbackReason: err instanceof Error ? err.message : String(err),
        wasOverloaded: () => false,
        dispose: async () => undefined,
      };
      activeCaptureSession = captureSession;

      try {
        activeRecorder = createStartedRecorder(rawStream);
      } catch (rawErr) {
        stopStreamTracks(rawStream);
        activeRawStream = null;
        activeCaptureSession = null;
        activeRecorder = null;
        recordedChunks = [];
        recorderMimeType = '';
        throw rawErr;
      }
    } else {
      stopStreamTracks(rawStream);
      activeRawStream = null;
      activeCaptureSession = null;
      activeRecorder = null;
      recordedChunks = [];
      recorderMimeType = '';
      throw err;
    }
  }
}

export function cancelRecording(): void {
  captureGeneration += 1;

  if (activeRecorder) {
    activeRecorder.ondataavailable = null;
    activeRecorder.onstop = null;
    activeRecorder.onerror = null;
    if (activeRecorder.state !== 'inactive') {
      try {
        activeRecorder.stop();
      } catch {
        // Ignore stop error during cleanup
      }
    }
    activeRecorder = null;
  }

  const session = activeCaptureSession;
  activeCaptureSession = null;
  if (session) {
    void session.dispose();
  }

  stopStreamTracks(activeRawStream);
  activeRawStream = null;
  recordedChunks = [];
  recorderMimeType = '';
}

/**
 * Stops microphone capture, releases Web Audio/worklet/stream resources,
 * resamples to mono 16 kHz PCM, and transcribes on-device via MedASR.
 */
export async function stopAndTranscribe(): Promise<MedAsrTranscriptionResult> {
  const recorder = activeRecorder;
  const rawStream = activeRawStream;
  const captureSession = activeCaptureSession;
  const generation = captureGeneration;

  if (!recorder) {
    throw new Error('No active microphone recording.');
  }

  if (captureSession?.denoiserApplied && recorder.state !== 'inactive') {
    await new Promise((resolve) => setTimeout(resolve, DENOISER_TAIL_FLUSH_MS));
    if (generation !== captureGeneration) {
      throw new Error('Recording cancelled.');
    }
  }

  let recordedBlob: Blob;
  try {
    recordedBlob = await new Promise<Blob>((resolve, reject) => {
      const finalize = () => {
        const chunks = recordedChunks;
        const mime = recorderMimeType || 'audio/webm';
        activeRecorder = null;
        activeRawStream = null;
        activeCaptureSession = null;
        recordedChunks = [];
        recorderMimeType = '';

        if (chunks.length === 0) {
          reject(new Error('No audio detected — check microphone input'));
          return;
        }

        resolve(new Blob(chunks, { type: mime }));
      };

      recorder.onstop = finalize;
      recorder.onerror = () => {
        activeRecorder = null;
        activeRawStream = null;
        activeCaptureSession = null;
        recordedChunks = [];
        recorderMimeType = '';
        reject(new Error('Recording failed — type your note instead.'));
      };

      if (recorder.state === 'inactive') {
        finalize();
      } else {
        recorder.stop();
      }
    });
  } finally {
    await captureSession?.dispose().catch(() => undefined);
    stopStreamTracks(rawStream);
    if (activeCaptureSession === captureSession) {
      activeCaptureSession = null;
    }
    if (activeRawStream === rawStream) {
      activeRawStream = null;
    }
  }

  console.info('[F2R Audio Capture]', {
    denoiser: captureSession?.denoiserApplied ? 'deepfilternet3' : 'raw-fallback',
    fallbackReason: captureSession?.fallbackReason ?? null,
    overloaded: captureSession?.wasOverloaded() ?? false,
  });

  const prepared = await prepareMono16kAudio(recordedBlob);
  if (prepared.isSilent) {
    return {
      text: '',
      latencyMs: 0,
      durationSec: prepared.durationSec,
      model: MEDASR_MODEL_ID,
    };
  }

  const transport = getMedAsrTransport();
  if (transport.transcribeSamples) {
    const response = await transport.transcribeSamples(
      prepared.samples,
      prepared.sampleRate
    );
    return {
      text: response.text,
      latencyMs: response.latencyMs,
      durationSec: response.durationSec ?? prepared.durationSec,
      model: response.model,
    };
  }

  if (transport.transcribeWav) {
    const wavBlob = encodeMono16kWav(prepared.samples, prepared.sampleRate);
    const response = await transport.transcribeWav(wavBlob);
    return {
      text: response.text,
      latencyMs: response.latencyMs,
      durationSec: response.durationSec ?? prepared.durationSec,
      model: response.model,
    };
  }

  throw new Error('No on-device MedASR transcription transport is configured.');
}
