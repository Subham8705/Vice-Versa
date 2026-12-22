import type { DeepFilterNetAudioWorkletHandle } from '@workadventure/noise-suppression/deepfilternet';

export const DEEPFILTERNET_SAMPLE_RATE = 48000;
export const DEEPFILTERNET_CACHE_NAME = 'f2r-deepfilternet-v1';

// Dev server URLs registered by noiseSuppressionAudioWorkletVitePlugin()
const DEV_DEEPFILTERNET_ASSETS = {
  moduleUrl: '/__workadventure_noise_suppression/deepfilternet/worklet-processor.js',
  wasmUrl: '/__workadventure_noise_suppression/deepfilternet/df_bg.wasm',
  modelUrl: '/__workadventure_noise_suppression/deepfilternet/DeepFilterNet3_onnx.tar.gz',
} as const;

export interface DenoiserCaptureSession {
  stream: MediaStream;
  denoiserApplied: boolean;
  fallbackReason?: string;
  wasOverloaded: () => boolean;
  getRmsLevel?: () => number | null;
  dispose: () => Promise<void>;
}

function stopMediaStreamTracks(stream: MediaStream | null): void {
  if (!stream) return;
  stream.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // Ignore track cleanup failures
    }
  });
}

async function cacheLoadedDeepFilterNetAssets(): Promise<void> {
  if (
    import.meta.env.DEV ||
    typeof caches === 'undefined' ||
    typeof performance === 'undefined' ||
    typeof performance.getEntriesByType !== 'function'
  ) {
    return;
  }

  try {
    const cache = await caches.open(DEEPFILTERNET_CACHE_NAME);
    const assetPattern =
      /\/assets\/(?:deepfilternet|noiseSuppression|df_bg|DeepFilterNet3)[^/]*\.(?:js|wasm|gz)$/i;

    const resourceUrls = new Set<string>();
    for (const entry of performance.getEntriesByType('resource')) {
      if (assetPattern.test(entry.name)) {
        resourceUrls.add(entry.name);
      }
    }

    await Promise.all(
      Array.from(resourceUrls).map(async (url) => {
        const existing = await cache.match(url);
        if (!existing) {
          await cache.add(url).catch(() => undefined);
        }
      })
    );
  } catch {
    // Non-fatal: Workbox runtimeCaching still handles online/offline requests
  }
}

/**
 * Attaches a lightweight read-only RMS monitor to a raw fallback stream so
 * silence auto-stop still functions on devices/headsets where DeepFilterNet3 falls back.
 */
export function createFallbackRmsSession(
  rawStream: MediaStream,
  fallbackReason?: string
): DenoiserCaptureSession {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioCtx) {
    return {
      stream: rawStream,
      denoiserApplied: false,
      fallbackReason,
      wasOverloaded: () => false,
      dispose: async () => undefined,
    };
  }

  let audioCtx: AudioContext | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let analyserNode: AnalyserNode | null = null;
  let analyserBuffer: Float32Array<ArrayBuffer> | null = null;

  try {
    audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => undefined);
    }
    sourceNode = audioCtx.createMediaStreamSource(rawStream);
    analyserNode = audioCtx.createAnalyser();
    analyserNode.fftSize = 512;
    analyserBuffer = new Float32Array(analyserNode.fftSize);
    sourceNode.connect(analyserNode);
  } catch {
    analyserNode = null;
    analyserBuffer = null;
  }

  const getRmsLevel = (): number | null => {
    if (!analyserNode || !analyserBuffer) return null;
    analyserNode.getFloatTimeDomainData(analyserBuffer);
    let sumSq = 0;
    for (let i = 0; i < analyserBuffer.length; i += 1) {
      const s = analyserBuffer[i];
      sumSq += s * s;
    }
    return Math.sqrt(sumSq / analyserBuffer.length);
  };

  let disposed = false;
  return {
    stream: rawStream,
    denoiserApplied: false,
    fallbackReason,
    wasOverloaded: () => false,
    getRmsLevel,
    dispose: async () => {
      if (disposed) return;
      disposed = true;
      try {
        analyserNode?.disconnect();
        sourceNode?.disconnect();
      } catch {
        // Ignore disconnect failures
      }
      analyserNode = null;
      analyserBuffer = null;
      sourceNode = null;
      if (audioCtx && audioCtx.state !== 'closed') {
        await audioCtx.close().catch(() => undefined);
      }
      audioCtx = null;
    },
  };
}

/**
 * Attaches DeepFilterNet3 AudioWorklet noise suppression between the raw
 * microphone MediaStream and a fresh MediaStreamAudioDestinationNode at 48 kHz.
 * Falls back cleanly to `rawStream` with a lightweight RMS monitor if unsupported.
 */
export async function startDenoisedMicCapture(
  rawStream: MediaStream,
  options?: { isCancelled?: () => boolean }
): Promise<DenoiserCaptureSession> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioCtx || typeof WebAssembly === 'undefined') {
    return {
      stream: rawStream,
      denoiserApplied: false,
      fallbackReason: 'AudioContext or WebAssembly unsupported',
      wasOverloaded: () => false,
      dispose: async () => undefined,
    };
  }

  let audioCtx: AudioContext | null = null;
  let workletHandle: DeepFilterNetAudioWorkletHandle | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let destinationNode: MediaStreamAudioDestinationNode | null = null;
  let analyserNode: AnalyserNode | null = null;
  let analyserBuffer: Float32Array<ArrayBuffer> | null = null;
  let overloaded = false;

  const cleanupPartial = async () => {
    try {
      workletHandle?.dispose();
    } catch {
      // Ignore dispose failure
    }
    workletHandle = null;

    try {
      analyserNode?.disconnect();
    } catch {
      // Ignore disconnect failure
    }
    analyserNode = null;
    analyserBuffer = null;

    try {
      sourceNode?.disconnect();
    } catch {
      // Ignore disconnect failure
    }
    sourceNode = null;

    try {
      destinationNode?.disconnect();
    } catch {
      // Ignore disconnect failure
    }
    stopMediaStreamTracks(destinationNode?.stream ?? null);
    destinationNode = null;

    if (audioCtx && audioCtx.state !== 'closed') {
      await audioCtx.close().catch(() => undefined);
    }
    audioCtx = null;
  };

  try {
    audioCtx = new AudioCtx({ sampleRate: DEEPFILTERNET_SAMPLE_RATE });
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }

    if (options?.isCancelled?.()) {
      await cleanupPartial();
      throw new Error('Recording cancelled.');
    }

    if (
      !audioCtx.audioWorklet ||
      typeof audioCtx.createMediaStreamDestination !== 'function' ||
      audioCtx.sampleRate !== DEEPFILTERNET_SAMPLE_RATE
    ) {
      const reason =
        audioCtx.sampleRate !== DEEPFILTERNET_SAMPLE_RATE
          ? `AudioContext sample rate is ${audioCtx.sampleRate} Hz (DeepFilterNet3 requires 48000 Hz)`
          : 'AudioWorklet or MediaStreamAudioDestinationNode unavailable';
      await cleanupPartial();
      return createFallbackRmsSession(rawStream, reason);
    }

    const { createDeepFilterNetAudioWorklet } = await import(
      '@workadventure/noise-suppression/deepfilternet'
    );

    if (options?.isCancelled?.()) {
      await cleanupPartial();
      throw new Error('Recording cancelled.');
    }

    const assetOverrides = import.meta.env.DEV ? DEV_DEEPFILTERNET_ASSETS : {};

    workletHandle = await createDeepFilterNetAudioWorklet(audioCtx, {
      ...assetOverrides,
      bypassUntilReady: true,
      readyTimeoutMs: 15000,
      onOverload: (load) => {
        overloaded = true;
        console.warn('[F2R Denoiser] DeepFilterNet3 CPU overload detected:', {
          load: Number(load.toFixed(2)),
        });
      },
    });

    await workletHandle.ready;

    if (options?.isCancelled?.()) {
      await cleanupPartial();
      throw new Error('Recording cancelled.');
    }

    sourceNode = audioCtx.createMediaStreamSource(rawStream);
    destinationNode = audioCtx.createMediaStreamDestination();
    try {
      destinationNode.channelCount = 1;
      destinationNode.channelCountMode = 'explicit';
    } catch {
      // Some WebKit/Safari builds keep default channel configuration; downstream resamples to mono
    }

    // Never connect to audioCtx.destination to avoid speaker feedback.
    sourceNode.connect(workletHandle.node).connect(destinationNode);

    if (typeof audioCtx.createAnalyser === 'function') {
      try {
        analyserNode = audioCtx.createAnalyser();
        analyserNode.fftSize = 512;
        analyserBuffer = new Float32Array(analyserNode.fftSize);
        workletHandle.node.connect(analyserNode);
      } catch {
        analyserNode = null;
        analyserBuffer = null;
      }
    }

    const processedTracks = destinationNode.stream.getAudioTracks();
    if (processedTracks.length === 0) {
      throw new Error('DeepFilterNet3 destination produced no audio tracks.');
    }

    void cacheLoadedDeepFilterNetAssets();

    let disposed = false;
    const dispose = async () => {
      if (disposed) return;
      disposed = true;
      await cleanupPartial();
    };

    const getRmsLevel = (): number | null => {
      if (!analyserNode || !analyserBuffer) return null;
      analyserNode.getFloatTimeDomainData(analyserBuffer);
      let sumSq = 0;
      for (let i = 0; i < analyserBuffer.length; i += 1) {
        const s = analyserBuffer[i];
        sumSq += s * s;
      }
      return Math.sqrt(sumSq / analyserBuffer.length);
    };

    return {
      stream: destinationNode.stream,
      denoiserApplied: true,
      wasOverloaded: () => overloaded,
      getRmsLevel,
      dispose,
    };
  } catch (err) {
    await cleanupPartial();
    if (options?.isCancelled?.()) {
      throw err instanceof Error ? err : new Error(String(err));
    }
    const reason = err instanceof Error ? err.message : String(err);
    console.warn('[F2R Denoiser] Falling back to raw microphone input:', reason);
    return createFallbackRmsSession(rawStream, reason);
  }
}
