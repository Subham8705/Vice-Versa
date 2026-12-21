import type { MedAsrProgressInfo } from './medasrTypes';

export const MEDASR_MODEL_ID = 'sherpa-onnx-medasr-ctc-en-int8-2025-12-25';
export const MEDASR_MODEL_LICENSE_URL =
  'https://developers.google.com/health-ai-developer-foundations/terms';

export const MEDASR_CACHE_NAME = 'f2r-medasr-assets-v1';
const MEDASR_CACHE_MANIFEST_PATH = '/__f2r_cache__/medasr-manifest-v1.json';

const SHERPA_WASM_SPACE_COMMIT = '9d5fc71d88ab1222ed1af2274fb194592af48455';
const MEDASR_HF_MODEL_COMMIT = '780221e413159bd82fcbd728632213cdf1b2bc81';

export type MedAsrAssetId =
  | 'wasmBinary'
  | 'wasmGlueJs'
  | 'asrApiJs'
  | 'tokens'
  | 'modelOnnx';

export interface MedAsrAssetSpec {
  id: MedAsrAssetId;
  label: string;
  vfsPath: string | null;
  url: string;
  expectedBytes: number;
  expectedSha256: string;
  contentType: string;
}

export const MEDASR_ASSETS: readonly MedAsrAssetSpec[] = [
  {
    id: 'wasmGlueJs',
    label: 'sherpa-onnx WASM loader',
    vfsPath: null,
    url: `https://huggingface.co/spaces/k2-fsa/web-assembly-vad-asr-sherpa-onnx-zh-zipformer-ctc/resolve/${SHERPA_WASM_SPACE_COMMIT}/sherpa-onnx-wasm-main-vad-asr.js`,
    expectedBytes: 95308,
    expectedSha256:
      '8a7f50a3e4e5930749e8aff9ad98f03753b87490e7796c576947611439dae9d0',
    contentType: 'text/javascript; charset=utf-8',
  },
  {
    id: 'asrApiJs',
    label: 'sherpa-onnx ASR runtime',
    vfsPath: null,
    url: `https://huggingface.co/spaces/k2-fsa/web-assembly-vad-asr-sherpa-onnx-zh-zipformer-ctc/resolve/${SHERPA_WASM_SPACE_COMMIT}/sherpa-onnx-asr.js`,
    expectedBytes: 47391,
    expectedSha256:
      '6297ed7520e0b4569486cd89be89045146728605418254fec4172194abc36c8d',
    contentType: 'text/javascript; charset=utf-8',
  },
  {
    id: 'wasmBinary',
    label: 'sherpa-onnx WebAssembly binary',
    vfsPath: null,
    url: `https://huggingface.co/spaces/k2-fsa/web-assembly-vad-asr-sherpa-onnx-zh-zipformer-ctc/resolve/${SHERPA_WASM_SPACE_COMMIT}/sherpa-onnx-wasm-main-vad-asr.wasm`,
    expectedBytes: 11722172,
    expectedSha256:
      'e4dead1d159c531282e635069fa9e028175dee71f3f90908186994655425b3ce',
    contentType: 'application/wasm',
  },
  {
    id: 'tokens',
    label: 'MedASR vocabulary',
    vfsPath: '/medasr/tokens.txt',
    url: `https://huggingface.co/csukuangfj/sherpa-onnx-medasr-ctc-en-int8-2025-12-25/resolve/${MEDASR_HF_MODEL_COMMIT}/tokens.txt`,
    expectedBytes: 4712,
    expectedSha256:
      'b43987c0f8f660068a166d155f02b1e439d1f03dda36d50759b4e282e98814f2',
    contentType: 'text/plain; charset=utf-8',
  },
  {
    id: 'modelOnnx',
    label: 'MedASR INT8 ONNX model',
    vfsPath: '/medasr/model.int8.onnx',
    url: `https://huggingface.co/csukuangfj/sherpa-onnx-medasr-ctc-en-int8-2025-12-25/resolve/${MEDASR_HF_MODEL_COMMIT}/model.int8.onnx`,
    expectedBytes: 154106419,
    expectedSha256:
      '2c20f03265ee6144c566fd18b0f7bbb4f0d005d11ce9440dd641920210f4c33a',
    contentType: 'application/octet-stream',
  },
] as const;

export const MEDASR_TOTAL_BYTES = MEDASR_ASSETS.reduce(
  (sum, asset) => sum + asset.expectedBytes,
  0
);

interface MedAsrCacheManifest {
  version: number;
  modelId: string;
  cachedAtIso: string;
  assets: Array<{ id: MedAsrAssetId; sha256: string; bytes: number }>;
}

function getManifestUrl(): string {
  const origin =
    typeof self !== 'undefined' && self.location?.origin
      ? self.location.origin
      : 'https://localhost';
  return `${origin}${MEDASR_CACHE_MANIFEST_PATH}`;
}

export function getMedAsrAssetSpec(id: MedAsrAssetId): MedAsrAssetSpec {
  const spec = MEDASR_ASSETS.find((item) => item.id === id);
  if (!spec) {
    throw new Error(`Unknown MedASR asset spec: ${id}`);
  }
  return spec;
}

function isQuotaError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'QuotaExceededError') {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /quota/i.test(msg);
}

async function computeSha256Hex(data: Uint8Array): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error(
      'Web Crypto SHA-256 verification requires a secure context (HTTPS or localhost).'
    );
  }
  // Copy into a dedicated ArrayBuffer slice view if needed for strict BufferSource typing
  const buffer =
    data.byteOffset === 0 &&
    data.byteLength === data.buffer.byteLength &&
    data.buffer instanceof ArrayBuffer
      ? data.buffer
      : data.slice().buffer;
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

async function openMedAsrCache(): Promise<Cache> {
  if (typeof caches === 'undefined') {
    throw new Error(
      'Browser Cache Storage is unavailable in this context (requires HTTPS or localhost) — type your note instead.'
    );
  }
  return caches.open(MEDASR_CACHE_NAME);
}

async function isAssetValidInCache(
  cache: Cache,
  spec: MedAsrAssetSpec
): Promise<boolean> {
  const res = await cache.match(spec.url);
  if (!res) return false;
  const cl = Number(res.headers.get('Content-Length') || '0');
  if (Number.isFinite(cl) && cl > 0) {
    return cl === spec.expectedBytes;
  }
  return true;
}

/**
 * Checks quickly whether the pinned sherpa-onnx WASM runtime and MedASR model
 * are fully cached in persistent CacheStorage without allocating WASM memory.
 */
export async function hasCachedMedAsrAssets(): Promise<boolean> {
  if (typeof caches === 'undefined') {
    return false;
  }

  try {
    const cache = await caches.open(MEDASR_CACHE_NAME);
    const manifestRes = await cache.match(getManifestUrl());
    if (!manifestRes) {
      return false;
    }

    const manifest = (await manifestRes.json()) as Partial<MedAsrCacheManifest>;
    if (
      manifest.version !== 1 ||
      manifest.modelId !== MEDASR_MODEL_ID ||
      !Array.isArray(manifest.assets) ||
      manifest.assets.length !== MEDASR_ASSETS.length
    ) {
      return false;
    }

    for (const spec of MEDASR_ASSETS) {
      const ok = await isAssetValidInCache(cache, spec);
      if (!ok) {
        await cache.delete(getManifestUrl());
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

async function downloadAndVerifyAsset(
  spec: MedAsrAssetSpec,
  baseLoadedBytes: number,
  onProgress?: (info: MedAsrProgressInfo) => void
): Promise<Uint8Array> {
  const response = await fetch(spec.url, {
    mode: 'cors',
    credentials: 'omit',
  });

  if (!response.ok) {
    throw new Error(
      `Failed to download ${spec.label} (HTTP ${response.status}). Check your internet connection or type your note instead.`
    );
  }

  let bytes: Uint8Array;
  const reader = response.body?.getReader();

  if (reader) {
    const contentLength = Number(response.headers.get('Content-Length') || '0');
    const preallocSize =
      Number.isFinite(contentLength) && contentLength > 0
        ? contentLength
        : spec.expectedBytes;

    let buffer = new Uint8Array(preallocSize);
    let offset = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      if (offset + value.byteLength > buffer.byteLength) {
        const grown = new Uint8Array(
          Math.max(buffer.byteLength * 2, offset + value.byteLength)
        );
        grown.set(buffer.subarray(0, offset));
        buffer = grown;
      }

      buffer.set(value, offset);
      offset += value.byteLength;

      const loaded = Math.min(MEDASR_TOTAL_BYTES, baseLoadedBytes + offset);
      onProgress?.({
        phase: 'downloading',
        percent: Math.min(99, Math.round((loaded / MEDASR_TOTAL_BYTES) * 100)),
        loadedBytes: loaded,
        totalBytes: MEDASR_TOTAL_BYTES,
        currentFile: spec.label,
      });
    }

    bytes = offset === buffer.byteLength ? buffer : buffer.slice(0, offset);
  } else {
    const arrayBuf = await response.arrayBuffer();
    bytes = new Uint8Array(arrayBuf);
  }

  if (bytes.byteLength !== spec.expectedBytes) {
    throw new Error(
      `Downloaded ${spec.label} size mismatch (${bytes.byteLength} bytes vs expected ${spec.expectedBytes} bytes).`
    );
  }

  onProgress?.({
    phase: 'verifying',
    percent: Math.min(
      99,
      Math.round(((baseLoadedBytes + spec.expectedBytes) / MEDASR_TOTAL_BYTES) * 100)
    ),
    loadedBytes: Math.min(MEDASR_TOTAL_BYTES, baseLoadedBytes + spec.expectedBytes),
    totalBytes: MEDASR_TOTAL_BYTES,
    currentFile: spec.label,
  });

  const digest = await computeSha256Hex(bytes);
  if (digest !== spec.expectedSha256) {
    throw new Error(
      `Integrity verification failed for ${spec.label} (SHA-256 mismatch).`
    );
  }

  return bytes;
}

/**
 * Ensures all pinned MedASR runtime and model files are present locally in
 * persistent CacheStorage, downloading and SHA-256 verifying missing files online.
 */
export async function ensureMedAsrAssetsCached(
  onProgress?: (info: MedAsrProgressInfo) => void
): Promise<{ downloadedAny: boolean }> {
  const cache = await openMedAsrCache();
  const alreadyReady = await hasCachedMedAsrAssets();
  if (alreadyReady) {
    onProgress?.({
      phase: 'initializing',
      percent: 100,
      loadedBytes: MEDASR_TOTAL_BYTES,
      totalBytes: MEDASR_TOTAL_BYTES,
    });
    return { downloadedAny: false };
  }

  const missingSpecs: MedAsrAssetSpec[] = [];
  let cachedBytes = 0;

  for (const spec of MEDASR_ASSETS) {
    const valid = await isAssetValidInCache(cache, spec);
    if (valid) {
      cachedBytes += spec.expectedBytes;
    } else {
      missingSpecs.push(spec);
    }
  }

  if (missingSpecs.length > 0 && typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error(
      'Offline — MedASR needs a one-time ~158 MB download while internet is available before offline dictation works. Type your note instead.'
    );
  }

  // Request persistent storage best-effort so browsers retain the ~158 MB offline cache
  try {
    await navigator.storage?.persist?.();
  } catch {
    // Ignore unsupported persistence requests
  }

  let cumulativeLoaded = cachedBytes;

  for (const spec of missingSpecs) {
    const verifiedBytes = await downloadAndVerifyAsset(
      spec,
      cumulativeLoaded,
      onProgress
    );

    const payloadBuffer =
      verifiedBytes.byteOffset === 0 &&
      verifiedBytes.byteLength === verifiedBytes.buffer.byteLength &&
      verifiedBytes.buffer instanceof ArrayBuffer
        ? verifiedBytes.buffer
        : verifiedBytes.slice().buffer;

    onProgress?.({
      phase: 'caching',
      percent: Math.min(
        99,
        Math.round(((cumulativeLoaded + spec.expectedBytes) / MEDASR_TOTAL_BYTES) * 100)
      ),
      loadedBytes: cumulativeLoaded + spec.expectedBytes,
      totalBytes: MEDASR_TOTAL_BYTES,
      currentFile: spec.label,
    });

    try {
      await cache.put(
        spec.url,
        new Response(payloadBuffer, {
          status: 200,
          headers: {
            'Content-Type': spec.contentType,
            'Content-Length': String(spec.expectedBytes),
          },
        })
      );
    } catch (err) {
      await cache.delete(getManifestUrl()).catch(() => {});
      if (isQuotaError(err)) {
        throw new Error(
          'Not enough free browser storage space to cache offline MedASR (~160 MB required). Free up device space or type your note instead.'
        );
      }
      throw err;
    }

    cumulativeLoaded += spec.expectedBytes;
  }

  const manifest: MedAsrCacheManifest = {
    version: 1,
    modelId: MEDASR_MODEL_ID,
    cachedAtIso: new Date().toISOString(),
    assets: MEDASR_ASSETS.map((a) => ({
      id: a.id,
      sha256: a.expectedSha256,
      bytes: a.expectedBytes,
    })),
  };

  await cache.put(
    getManifestUrl(),
    new Response(JSON.stringify(manifest), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  );

  onProgress?.({
    phase: 'initializing',
    percent: 100,
    loadedBytes: MEDASR_TOTAL_BYTES,
    totalBytes: MEDASR_TOTAL_BYTES,
  });

  return { downloadedAny: missingSpecs.length > 0 };
}

/**
 * Reads a single verified asset directly from persistent CacheStorage.
 */
export async function readCachedMedAsrAssetBuffer(
  id: MedAsrAssetId
): Promise<ArrayBuffer> {
  const spec = getMedAsrAssetSpec(id);
  const cache = await openMedAsrCache();
  const res = await cache.match(spec.url);
  if (!res) {
    await cache.delete(getManifestUrl()).catch(() => {});
    throw new Error(`Cached MedASR asset missing (${spec.label}). Reconnect to restore offline speech.`);
  }
  const buffer = await res.arrayBuffer();
  if (buffer.byteLength !== spec.expectedBytes) {
    await cache.delete(spec.url).catch(() => {});
    await cache.delete(getManifestUrl()).catch(() => {});
    throw new Error(`Cached MedASR asset corrupted (${spec.label}). Reconnect to re-download.`);
  }
  return buffer;
}
