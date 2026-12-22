import {
  createKeywordSpotter,
  initKWSModule,
  type Detection,
  type KeywordSpotter,
  type KWSModule,
} from '@sherpaw/kws/core';
import {
  KWS_TOTAL_BYTES,
  ensureKwsAssetsCached,
  readCachedKwsAssetBuffer,
} from '../lib/kwsAssets';
import {
  HEY_MEDDY_KEYWORD_ENTRY,
  type KwsKeywordMode,
  type KwsKeywordSpec,
  type KwsProgressInfo,
} from '../lib/kwsTypes';

interface WorkerContext {
  postMessage: (message: unknown) => void;
  addEventListener: (type: 'message', listener: (event: MessageEvent) => void) => void;
}

const workerSelf = globalThis as unknown as WorkerContext;

type IncomingWorkerMessage =
  | { type: 'prepare' }
  | { type: 'audio'; samples: Float32Array; sampleRate: number }
  | { type: 'set_keywords'; keywords: KwsKeywordSpec[]; mode: KwsKeywordMode }
  | { type: 'reset' }
  | { type: 'dispose' };

interface SpotterRuntime {
  module: KWSModule;
  spotter: KeywordSpotter;
}

let runtimePromise: Promise<SpotterRuntime> | null = null;
let lastPostedPercent = -1;
let lastPostedPhase = '';

function postProgress(info: KwsProgressInfo) {
  if (info.percent !== lastPostedPercent || info.phase !== lastPostedPhase) {
    lastPostedPercent = info.percent;
    lastPostedPhase = info.phase;
    workerSelf.postMessage({ type: 'progress', info });
  }
}

function writeModelFile(module: KWSModule, path: string, buffer: ArrayBuffer): void {
  const bytes = new Uint8Array(buffer);
  const existing = module.FS.analyzePath(path);
  if (existing.exists) {
    try {
      module.FS.unlink(path);
    } catch {
      // Ignore unlink failure and overwrite directly
    }
  }
  module.FS.writeFile(path, bytes);
}

async function createSpotterRuntime(): Promise<SpotterRuntime> {
  await ensureKwsAssetsCached((info) => {
    postProgress(info);
  });

  postProgress({
    phase: 'initializing',
    percent: 100,
    loadedBytes: KWS_TOTAL_BYTES,
    totalBytes: KWS_TOTAL_BYTES,
  });

  const [module, tokensBuf, encoderBuf, decoderBuf, joinerBuf] = await Promise.all([
    initKWSModule(),
    readCachedKwsAssetBuffer('tokens'),
    readCachedKwsAssetBuffer('encoder'),
    readCachedKwsAssetBuffer('decoder'),
    readCachedKwsAssetBuffer('joiner'),
  ]);

  try {
    module.FS.mkdir('/kws');
  } catch {
    // Directory already exists in Emscripten MEMFS
  }

  writeModelFile(module, '/kws/tokens.txt', tokensBuf);
  writeModelFile(module, '/kws/encoder.int8.onnx', encoderBuf);
  writeModelFile(module, '/kws/decoder.onnx', decoderBuf);
  writeModelFile(module, '/kws/joiner.int8.onnx', joinerBuf);

  const spotter = createKeywordSpotter(module, {
    model: {
      encoder: '/kws/encoder.int8.onnx',
      decoder: '/kws/decoder.onnx',
      joiner: '/kws/joiner.int8.onnx',
      tokens: '/kws/tokens.txt',
    },
    keywords: [HEY_MEDDY_KEYWORD_ENTRY],
    maxActivePaths: 6,
  });

  postProgress({
    phase: 'ready',
    percent: 100,
    loadedBytes: KWS_TOTAL_BYTES,
    totalBytes: KWS_TOTAL_BYTES,
  });

  return { module, spotter };
}

function getRuntime(): Promise<SpotterRuntime> {
  if (!runtimePromise) {
    lastPostedPercent = -1;
    lastPostedPhase = '';
    runtimePromise = createSpotterRuntime().catch((err) => {
      runtimePromise = null;
      throw err;
    });
  }
  return runtimePromise;
}

function sanitizePcmInPlace(samples: Float32Array): Float32Array {
  for (let i = 0; i < samples.length; i += 1) {
    const val = samples[i];
    if (!Number.isFinite(val)) {
      samples[i] = 0;
    } else if (val > 1) {
      samples[i] = 1;
    } else if (val < -1) {
      samples[i] = -1;
    }
  }
  return samples;
}

let taskQueue: Promise<void> = Promise.resolve();

function enqueueWorkerTask<T>(fn: () => Promise<T>): Promise<T> {
  const next = taskQueue.then(fn, fn);
  taskQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

workerSelf.addEventListener('message', (event: MessageEvent<IncomingWorkerMessage>) => {
  const data = event.data;
  if (!data) return;

  enqueueWorkerTask(async () => {
    try {
      if (data.type === 'prepare') {
        await getRuntime();
        workerSelf.postMessage({ type: 'ready' });
        return;
      }

      if (data.type === 'audio') {
        const runtime = await getRuntime();
        const sanitized = sanitizePcmInPlace(data.samples);
        const detections: Detection[] = runtime.spotter.processAudio(
          sanitized,
          data.sampleRate
        );
        if (detections.length > 0) {
          workerSelf.postMessage({ type: 'detected', detections });
        }
        return;
      }

      if (data.type === 'set_keywords') {
        const runtime = await getRuntime();
        await runtime.spotter.setKeywords(data.keywords);
        workerSelf.postMessage({ type: 'keywords_updated', mode: data.mode });
        return;
      }

      if (data.type === 'reset') {
        if (runtimePromise) {
          const runtime = await runtimePromise;
          runtime.spotter.reset();
        }
        workerSelf.postMessage({ type: 'reset_done' });
        return;
      }

      if (data.type === 'dispose') {
        const current = runtimePromise;
        runtimePromise = null;
        if (current) {
          try {
            const runtime = await current;
            runtime.spotter.dispose();
          } catch {
            // Ignore cleanup failures from partially initialized runtimes
          }
        }
        workerSelf.postMessage({ type: 'disposed' });
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : String(err || 'KWS worker failed.');
      workerSelf.postMessage({ type: 'error', message });
    }
  });
});
