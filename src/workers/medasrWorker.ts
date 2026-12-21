import {
  MEDASR_TOTAL_BYTES,
  ensureMedAsrAssetsCached,
  readCachedMedAsrModelBytes,
  readCachedMedAsrSmallAssetBuffer,
} from '../lib/medasrAssets';
import type { MedAsrProgressInfo } from '../lib/medasrTypes';

interface WorkerContext {
  postMessage: (message: unknown) => void;
  addEventListener: (type: 'message', listener: (event: MessageEvent) => void) => void;
}

const workerSelf = globalThis as unknown as WorkerContext;

type IncomingWorkerMessage =
  | { type: 'prepare' }
  | { type: 'transcribe'; audio: Float32Array; sampleRate: number };

interface OfflineStreamLike {
  acceptWaveform(sampleRate: number, samples: Float32Array): void;
  free(): void;
}

interface OfflineRecognizerLike {
  handle: number;
  createStream(): OfflineStreamLike;
  decode(stream: OfflineStreamLike): void;
  getResult(stream: OfflineStreamLike): { text?: string } | null;
  free(): void;
}

type OfflineRecognizerConstructor = new (
  configObj: Record<string, unknown>,
  moduleObj: Record<string, unknown>
) => OfflineRecognizerLike;

interface EmscriptenModuleLike extends Record<string, unknown> {
  FS_createPath?: (
    parent: string,
    path: string,
    canRead: boolean,
    canWrite: boolean
  ) => unknown;
  FS_createDataFile?: (
    parent: string,
    name: string,
    data: Uint8Array,
    canRead: boolean,
    canWrite: boolean,
    canOwn?: boolean
  ) => unknown;
  getPreloadedPackage?: (name: string, size: number) => ArrayBuffer;
  locateFile?: (path: string) => string;
  instantiateWasm?: (
    imports: WebAssembly.Imports,
    successCallback: (instance: WebAssembly.Instance, module?: WebAssembly.Module) => void
  ) => Record<string, unknown>;
  onRuntimeInitialized?: () => void;
  onAbort?: (what: unknown) => void;
  print?: (text: string) => void;
  printErr?: (text: string) => void;
}

let recognizerPromise: Promise<OfflineRecognizerLike> | null = null;
let lastPostedPercent = -1;
let lastPostedPhase = '';

function postProgress(info: MedAsrProgressInfo) {
  if (
    info.phase === 'downloading' ||
    info.percent !== lastPostedPercent ||
    info.phase !== lastPostedPhase
  ) {
    lastPostedPercent = info.percent;
    lastPostedPhase = info.phase;
    workerSelf.postMessage({ type: 'progress', info });
  }
}

async function importScriptAsModule(source: string): Promise<Record<string, unknown>> {
  const blob = new Blob([source], { type: 'text/javascript' });
  const blobUrl = URL.createObjectURL(blob);
  try {
    return (await import(/* @vite-ignore */ blobUrl)) as Record<string, unknown>;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

function formatMedAsrTranscript(rawText: string): string {
  return rawText
    .replace(/<(?:blk|unk)>/gi, ' ')
    .replace(/\[BLANK\]/gi, ' ')
    .replace(/\{new paragraph\}|\{new line\}/gi, '\n')
    .replace(/\{period\}/gi, '.')
    .replace(/\{comma\}/gi, ',')
    .replace(/\{colon\}/gi, ':')
    .replace(/\{semicolon\}/gi, ';')
    .replace(/\{question mark\}/gi, '?')
    .replace(/\{exclamation (?:mark|point)\}/gi, '!')
    .replace(/\{(?:hyphen|dash)\}/gi, '-')
    .replace(/\s+([.,:;?!])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .trim();
}

async function createMedAsrRecognizer(): Promise<OfflineRecognizerLike> {
  const { modelBytes: downloadedModelBytes } = await ensureMedAsrAssetsCached((info) => {
    postProgress(info);
  });

  postProgress({
    phase: 'initializing',
    percent: 100,
    loadedBytes: MEDASR_TOTAL_BYTES,
    totalBytes: MEDASR_TOTAL_BYTES,
    bytesPerSec: 0,
    etaSeconds: null,
  });

  const [glueBuf, asrBuf] = await Promise.all([
    readCachedMedAsrSmallAssetBuffer('wasmGlueJs'),
    readCachedMedAsrSmallAssetBuffer('asrApiJs'),
  ]);

  const decoder = new TextDecoder('utf-8');
  const wasmGlueCode = decoder.decode(glueBuf);
  const asrApiCode = decoder.decode(asrBuf);
  let wasmBuf: ArrayBuffer | null = await readCachedMedAsrSmallAssetBuffer('wasmBinary');

  const runtimeModule = await new Promise<EmscriptenModuleLike>((resolve, reject) => {
    const mod: EmscriptenModuleLike = {
      print: (line: string) => {
        if (line.trim()) {
          console.debug('[F2R MedASR WASM]', line);
        }
      },
      printErr: (line: string) => {
        if (line.trim()) {
          console.warn('[F2R MedASR WASM stderr]', line);
        }
      },
      // Bypass unrelated upstream demo .data bundle; load MedASR weights into MEMFS below.
      getPreloadedPackage: () => new ArrayBuffer(0),
      locateFile: (path: string) => path,
      instantiateWasm(imports, successCallback) {
        const bytes = wasmBuf;
        wasmBuf = null;
        if (!bytes) {
          reject(new Error('Cached MedASR WebAssembly binary was empty.'));
          return {};
        }
        WebAssembly.instantiate(bytes, imports)
          .then((result) => {
            successCallback(result.instance, result.module);
          })
          .catch((err) => {
            reject(err instanceof Error ? err : new Error(String(err)));
          });
        return {};
      },
      onAbort(what: unknown) {
        reject(new Error(`MedASR WebAssembly runtime aborted: ${String(what)}`));
      },
      onRuntimeInitialized() {
        resolve(mod);
      },
    };

    const g = globalThis as Record<string, unknown>;
    g.__f2rSherpaModule = mod;

    const wrappedGlue = `var Module = globalThis.__f2rSherpaModule;\n${wasmGlueCode}\nglobalThis.__f2rSherpaModule = Module;\nexport {};\n`;
    importScriptAsModule(wrappedGlue).catch((err) => {
      reject(err instanceof Error ? err : new Error(String(err)));
    });
  });

  try {
    runtimeModule.FS_createPath?.('/', 'medasr', true, true);
  } catch {
    // Directory already exists in Emscripten MEMFS
  }

  if (typeof runtimeModule.FS_createDataFile !== 'function') {
    throw new Error('Emscripten MEMFS filesystem unavailable in MedASR WASM runtime.');
  }

  {
    const tokensBuf = await readCachedMedAsrSmallAssetBuffer('tokens');
    runtimeModule.FS_createDataFile(
      '/medasr',
      'tokens.txt',
      new Uint8Array(tokensBuf),
      true,
      true,
      true
    );
  }

  {
    const modelBytes = downloadedModelBytes ?? (await readCachedMedAsrModelBytes());
    runtimeModule.FS_createDataFile(
      '/medasr',
      'model.int8.onnx',
      modelBytes,
      true,
      true,
      true
    );
  }

  const wrappedAsr = `${asrApiCode}\nexport { OfflineRecognizer };\n`;
  const asrExports = await importScriptAsModule(wrappedAsr);
  const OfflineRecognizerCtor = asrExports.OfflineRecognizer as
    | OfflineRecognizerConstructor
    | undefined;

  if (typeof OfflineRecognizerCtor !== 'function') {
    throw new Error('sherpa-onnx OfflineRecognizer class missing from cached ASR runtime.');
  }

  const recognizer = new OfflineRecognizerCtor(
    {
      featConfig: {
        sampleRate: 16000,
        featureDim: 80,
      },
      modelConfig: {
        medasr: {
          model: '/medasr/model.int8.onnx',
        },
        tokens: '/medasr/tokens.txt',
        numThreads: 1,
        debug: 0,
      },
    },
    runtimeModule
  );

  if (!recognizer || !recognizer.handle) {
    throw new Error('MedASR OfflineRecognizer failed to allocate a valid runtime handle.');
  }

  postProgress({
    phase: 'ready',
    percent: 100,
    loadedBytes: MEDASR_TOTAL_BYTES,
    totalBytes: MEDASR_TOTAL_BYTES,
  });

  return recognizer;
}

function getRecognizer(): Promise<OfflineRecognizerLike> {
  if (!recognizerPromise) {
    lastPostedPercent = -1;
    lastPostedPhase = '';
    recognizerPromise = createMedAsrRecognizer().catch((err) => {
      recognizerPromise = null;
      throw err;
    });
  }
  return recognizerPromise;
}

let decodeQueue: Promise<void> = Promise.resolve();

function enqueueWorkerTask<T>(fn: () => Promise<T>): Promise<T> {
  const next = decodeQueue.then(fn, fn);
  decodeQueue = next.then(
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
        await getRecognizer();
        workerSelf.postMessage({ type: 'ready' });
        return;
      }

      if (data.type === 'transcribe') {
        const recognizer = await getRecognizer();
        const startTime = performance.now();
        const stream = recognizer.createStream();
        try {
          stream.acceptWaveform(data.sampleRate, data.audio);
          recognizer.decode(stream);
          const result = recognizer.getResult(stream);
          const latencyMs = Math.round(performance.now() - startTime);
          const text = formatMedAsrTranscript(result?.text ?? '');
          workerSelf.postMessage({
            type: 'result',
            text,
            latencyMs,
          });
        } finally {
          stream.free();
        }
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : String(err || 'MedASR inference failed.');
      workerSelf.postMessage({
        type: 'error',
        message,
      });
    }
  });
});
