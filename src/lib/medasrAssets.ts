import type { MedAsrProgressInfo } from './medasrTypes';

export const MEDASR_MODEL_ID = 'sherpa-onnx-medasr-ctc-en-int8-2025-12-25';
export const MEDASR_MODEL_LICENSE_URL =
  'https://developers.google.com/health-ai-developer-foundations/terms';

export const MEDASR_CACHE_NAME = 'f2r-medasr-assets-v1';
const MEDASR_CACHE_MANIFEST_PATH = '/__f2r_cache__/medasr-manifest-v1.json';

const SHERPA_WASM_SPACE_COMMIT = '9d5fc71d88ab1222ed1af2274fb194592af48455';
const MEDASR_HF_MODEL_COMMIT = '780221e413159bd82fcbd728632213cdf1b2bc81';

export const MEDASR_MODEL_MANIFEST_PATH = '/models/medasr-780221e4/manifest.json';
export const MEDASR_MODEL_BYTES = 154106419;
export const MEDASR_MODEL_SHA256 =
  '2c20f03265ee6144c566fd18b0f7bbb4f0d005d11ce9440dd641920210f4c33a';
const MEDASR_MAX_CHUNK_BYTES = 20 * 1024 * 1024;
const CHUNK_DOWNLOAD_CONCURRENCY = 4;

export type MedAsrSmallAssetId =
  | 'wasmBinary'
  | 'wasmGlueJs'
  | 'asrApiJs'
  | 'tokens';

export type MedAsrAssetId = MedAsrSmallAssetId | 'modelOnnx';

export interface MedAsrSmallAssetSpec {
  id: MedAsrSmallAssetId;
  label: string;
  vfsPath: string | null;
  url: string;
  expectedBytes: number;
  expectedSha256: string;
  contentType: string;
}

export const MEDASR_SMALL_ASSETS: readonly MedAsrSmallAssetSpec[] = [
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
] as const;

export const MEDASR_TOTAL_BYTES =
  MEDASR_SMALL_ASSETS.reduce((sum, asset) => sum + asset.expectedBytes, 0) +
  MEDASR_MODEL_BYTES;

interface MedAsrModelChunkSpec {
  index: number;
  file: string;
  bytes: number;
  sha256: string;
}

interface MedAsrModelManifest {
  version: number;
  modelId: string;
  commit: string;
  totalBytes: number;
  fullSha256: string;
  chunkSizeBytes: number;
  basePath: string;
  chunks: MedAsrModelChunkSpec[];
}

interface MedAsrCacheManifestV2 {
  version: 2;
  modelId: string;
  commit: string;
  cachedAtIso: string;
  smallAssets: Array<{ id: MedAsrSmallAssetId; sha256: string; bytes: number }>;
  modelSource:
    | {
        kind: 'chunks';
        basePath: string;
        totalBytes: number;
        fullSha256: string;
        chunks: MedAsrModelChunkSpec[];
      }
    | {
        kind: 'single';
        url: string;
        totalBytes: number;
        fullSha256: string;
      };
}

interface LegacyCacheManifestV1 {
  version: 1;
  modelId: string;
  assets: Array<{ id: MedAsrAssetId; sha256: string; bytes: number }>;
}

function getOriginUrl(): string {
  return typeof self !== 'undefined' && self.location?.origin
    ? self.location.origin
    : 'https://localhost';
}

function getCacheManifestUrl(): string {
  return `${getOriginUrl()}${MEDASR_CACHE_MANIFEST_PATH}`;
}

function resolveChunkUrl(basePath: string, fileName: string): string {
  const normalizedBase = basePath.replace(/\/+$/, '');
  return `${getOriginUrl()}${normalizedBase}/${fileName}`;
}

function getDevFallbackModelUrl(): string {
  return `https://huggingface.co/csukuangfj/sherpa-onnx-medasr-ctc-en-int8-2025-12-25/resolve/${MEDASR_HF_MODEL_COMMIT}/model.int8.onnx`;
}

export function getMedAsrSmallAssetSpec(id: MedAsrSmallAssetId): MedAsrSmallAssetSpec {
  const spec = MEDASR_SMALL_ASSETS.find((item) => item.id === id);
  if (!spec) {
    throw new Error(`Unknown MedASR runtime asset spec: ${id}`);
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

function toArrayBuffer(data: Uint8Array): ArrayBuffer {
  if (
    data.byteOffset === 0 &&
    data.byteLength === data.buffer.byteLength &&
    data.buffer instanceof ArrayBuffer
  ) {
    return data.buffer;
  }
  return data.slice().buffer;
}

async function computeSha256Hex(data: Uint8Array): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error(
      'Web Crypto SHA-256 verification requires a secure context (HTTPS or localhost).'
    );
  }
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(data));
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

async function isResponseValidInCache(
  cache: Cache,
  url: string,
  expectedBytes: number
): Promise<boolean> {
  const res = await cache.match(url);
  if (!res) return false;
  const cl = Number(res.headers.get('Content-Length') || '0');
  if (Number.isFinite(cl) && cl > 0) {
    return cl === expectedBytes;
  }
  return true;
}

class ThroughputMeter {
  private startMs = performance.now();
  private lastSampleMs = 0;
  private lastBytes = 0;
  private lastEmitMs = 0;
  private smoothedBps = 0;

  sample(
    networkBytesDone: number,
    totalNetworkBytes: number,
    force = false
  ): { bytesPerSec: number; etaSeconds: number | null; shouldEmit: boolean } {
    const now = performance.now();
    if (this.lastSampleMs === 0) {
      this.startMs = now;
      this.lastSampleMs = now;
    }

    const dt = (now - this.lastSampleMs) / 1000;
    if (dt >= 0.25) {
      const instantBps = Math.max(0, (networkBytesDone - this.lastBytes) / dt);
      const avgBps = networkBytesDone / Math.max(0.1, (now - this.startMs) / 1000);
      this.smoothedBps =
        this.smoothedBps > 0 ? this.smoothedBps * 0.55 + instantBps * 0.45 : avgBps;
      this.lastBytes = networkBytesDone;
      this.lastSampleMs = now;
    } else if (this.smoothedBps === 0 && networkBytesDone > 0) {
      const elapsed = Math.max(0.1, (now - this.startMs) / 1000);
      this.smoothedBps = networkBytesDone / elapsed;
    }

    const shouldEmit =
      force ||
      this.lastEmitMs === 0 ||
      now - this.lastEmitMs >= 180 ||
      networkBytesDone >= totalNetworkBytes;

    if (shouldEmit) {
      this.lastEmitMs = now;
    }

    const bps = networkBytesDone >= 128 * 1024 ? Math.round(this.smoothedBps) : 0;
    const remaining = Math.max(0, totalNetworkBytes - networkBytesDone);
    const etaSeconds =
      bps >= 1024 && remaining > 0
        ? Math.max(1, Math.round(remaining / bps))
        : null;

    return { bytesPerSec: bps, etaSeconds, shouldEmit };
  }
}

/**
 * Checks quickly whether the pinned sherpa-onnx WASM runtime and MedASR model
 * (chunked v2 or cached legacy v1) are completely present in CacheStorage.
 */
export async function hasCachedMedAsrAssets(): Promise<boolean> {
  if (typeof caches === 'undefined') {
    return false;
  }

  try {
    const cache = await caches.open(MEDASR_CACHE_NAME);
    const manifestRes = await cache.match(getCacheManifestUrl());
    if (!manifestRes) {
      return false;
    }

    const parsed = (await manifestRes.json()) as
      | Partial<MedAsrCacheManifestV2>
      | Partial<LegacyCacheManifestV1>;

    if (parsed.version === 1) {
      const v1 = parsed as Partial<LegacyCacheManifestV1>;
      if (
        v1.modelId !== MEDASR_MODEL_ID ||
        !Array.isArray(v1.assets) ||
        v1.assets.length !== 5
      ) {
        return false;
      }
      for (const spec of MEDASR_SMALL_ASSETS) {
        if (!(await isResponseValidInCache(cache, spec.url, spec.expectedBytes))) {
          return false;
        }
      }
      return isResponseValidInCache(cache, getDevFallbackModelUrl(), MEDASR_MODEL_BYTES);
    }

    const v2 = parsed as Partial<MedAsrCacheManifestV2>;
    if (
      v2.version !== 2 ||
      v2.modelId !== MEDASR_MODEL_ID ||
      !Array.isArray(v2.smallAssets) ||
      v2.smallAssets.length !== MEDASR_SMALL_ASSETS.length ||
      !v2.modelSource
    ) {
      return false;
    }

    for (const spec of MEDASR_SMALL_ASSETS) {
      if (!(await isResponseValidInCache(cache, spec.url, spec.expectedBytes))) {
        await cache.delete(getCacheManifestUrl());
        return false;
      }
    }

    if (v2.modelSource.kind === 'chunks') {
      if (
        v2.modelSource.totalBytes !== MEDASR_MODEL_BYTES ||
        v2.modelSource.fullSha256 !== MEDASR_MODEL_SHA256 ||
        !Array.isArray(v2.modelSource.chunks) ||
        v2.modelSource.chunks.length === 0
      ) {
        return false;
      }
      for (const chunk of v2.modelSource.chunks) {
        const chunkUrl = resolveChunkUrl(v2.modelSource.basePath, chunk.file);
        if (!(await isResponseValidInCache(cache, chunkUrl, chunk.bytes))) {
          await cache.delete(getCacheManifestUrl());
          return false;
        }
      }
      return true;
    }

    if (v2.modelSource.kind === 'single') {
      if (!(await isResponseValidInCache(cache, v2.modelSource.url, MEDASR_MODEL_BYTES))) {
        await cache.delete(getCacheManifestUrl());
        return false;
      }
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

const CHUNK_STALL_TIMEOUT_MS = 20000;
const CHUNK_FETCH_RETRIES = 2;

async function fetchAndVerifyBytesOnce(
  url: string,
  label: string,
  expectedBytes: number,
  expectedSha256: string,
  onChunkDelta: (deltaBytes: number) => void,
  sameOrigin = false
): Promise<Uint8Array> {
  const controller = new AbortController();
  let stallTimer = setTimeout(() => {
    controller.abort(new Error(`Timed out waiting for ${label}`));
  }, CHUNK_STALL_TIMEOUT_MS);

  const resetStallTimer = () => {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      controller.abort(new Error(`Stalled downloading ${label}`));
    }, CHUNK_STALL_TIMEOUT_MS);
  };

  try {
    const response = await fetch(url, {
      mode: sameOrigin ? 'same-origin' : 'cors',
      credentials: sameOrigin ? 'same-origin' : 'omit',
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(
        `Failed to download ${label} (HTTP ${response.status}). Check your internet connection or type your note instead.`
      );
    }

    let bytes: Uint8Array;
    const reader = response.body?.getReader();

    if (reader) {
      const contentLength = Number(response.headers.get('Content-Length') || '0');
      const preallocSize =
        Number.isFinite(contentLength) && contentLength > 0
          ? contentLength
          : expectedBytes;

      let buffer = new Uint8Array(preallocSize);
      let offset = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        resetStallTimer();

        if (offset + value.byteLength > buffer.byteLength) {
          const grown = new Uint8Array(
            Math.max(buffer.byteLength * 2, offset + value.byteLength)
          );
          grown.set(buffer.subarray(0, offset));
          buffer = grown;
        }

        buffer.set(value, offset);
        offset += value.byteLength;
        onChunkDelta(value.byteLength);
      }

      bytes = offset === buffer.byteLength ? buffer : buffer.slice(0, offset);
    } else {
      const arrayBuf = await response.arrayBuffer();
      bytes = new Uint8Array(arrayBuf);
      onChunkDelta(bytes.byteLength);
    }

    if (bytes.byteLength !== expectedBytes) {
      throw new Error(
        `Downloaded ${label} size mismatch (${bytes.byteLength} bytes vs expected ${expectedBytes} bytes).`
      );
    }

    const digest = await computeSha256Hex(bytes);
    if (digest !== expectedSha256) {
      throw new Error(
        `Integrity verification failed for ${label} (SHA-256 mismatch).`
      );
    }

    return bytes;
  } finally {
    clearTimeout(stallTimer);
  }
}

async function fetchAndVerifyBytes(
  url: string,
  label: string,
  expectedBytes: number,
  expectedSha256: string,
  onChunkDelta: (deltaBytes: number) => void,
  sameOrigin = false
): Promise<Uint8Array> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= CHUNK_FETCH_RETRIES; attempt += 1) {
    let attemptBytes = 0;
    try {
      return await fetchAndVerifyBytesOnce(
        url,
        label,
        expectedBytes,
        expectedSha256,
        (delta) => {
          attemptBytes += delta;
          onChunkDelta(delta);
        },
        sameOrigin
      );
    } catch (err) {
      if (attemptBytes > 0) {
        onChunkDelta(-attemptBytes);
      }
      lastErr = err;
      if (attempt < CHUNK_FETCH_RETRIES) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

function validateModelManifest(raw: unknown): MedAsrModelManifest {
  const m = raw as Partial<MedAsrModelManifest>;
  if (
    !m ||
    m.version !== 1 ||
    m.modelId !== MEDASR_MODEL_ID ||
    m.commit !== MEDASR_HF_MODEL_COMMIT ||
    m.totalBytes !== MEDASR_MODEL_BYTES ||
    m.fullSha256 !== MEDASR_MODEL_SHA256 ||
    typeof m.basePath !== 'string' ||
    !Array.isArray(m.chunks) ||
    m.chunks.length === 0
  ) {
    throw new Error('Invalid MedASR chunk manifest metadata.');
  }

  let total = 0;
  for (let i = 0; i < m.chunks.length; i += 1) {
    const chunk = m.chunks[i];
    if (
      !chunk ||
      chunk.index !== i ||
      typeof chunk.file !== 'string' ||
      !chunk.file ||
      typeof chunk.bytes !== 'number' ||
      chunk.bytes <= 0 ||
      chunk.bytes > MEDASR_MAX_CHUNK_BYTES ||
      typeof chunk.sha256 !== 'string' ||
      chunk.sha256.length !== 64
    ) {
      throw new Error(`Invalid MedASR chunk entry at index ${i}.`);
    }
    total += chunk.bytes;
  }

  if (total !== MEDASR_MODEL_BYTES) {
    throw new Error(
      `MedASR chunk manifest byte sum mismatch (${total} vs ${MEDASR_MODEL_BYTES}).`
    );
  }

  return m as MedAsrModelManifest;
}

async function resolveModelDownloadSource(): Promise<
  | { kind: 'chunks'; manifest: MedAsrModelManifest }
  | { kind: 'single'; url: string }
> {
  const manifestUrl = `${getOriginUrl()}${MEDASR_MODEL_MANIFEST_PATH}`;
  try {
    const res = await fetch(manifestUrl, {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (res.ok) {
      const json: unknown = await res.json();
      return { kind: 'chunks', manifest: validateModelManifest(json) };
    }
  } catch (err) {
    if (!import.meta.env.DEV) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Unable to load deployed MedASR model chunks (${detail}). Reload while online or type your note instead.`
      );
    }
  }

  if (import.meta.env.DEV) {
    return { kind: 'single', url: getDevFallbackModelUrl() };
  }

  throw new Error(
    `Deployed MedASR chunk manifest is missing at ${MEDASR_MODEL_MANIFEST_PATH}. Rebuild the Pages deployment with npm run build.`
  );
}

async function cachePutChecked(
  cache: Cache,
  url: string,
  bytes: Uint8Array,
  contentType: string
): Promise<void> {
  try {
    await cache.put(
      url,
      new Response(toArrayBuffer(bytes), {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(bytes.byteLength),
        },
      })
    );
  } catch (err) {
    await cache.delete(getCacheManifestUrl()).catch(() => {});
    if (isQuotaError(err)) {
      throw new Error(
        'Not enough free browser storage space to cache offline MedASR (~160 MB required). Free up device space or type your note instead.'
      );
    }
    throw err;
  }
}

async function reconstructAndVerifyModelChunks(
  cache: Cache,
  basePath: string,
  chunks: readonly MedAsrModelChunkSpec[]
): Promise<Uint8Array> {
  const reconstructed = new Uint8Array(MEDASR_MODEL_BYTES);
  let offset = 0;

  for (const chunk of chunks) {
    const chunkUrl = resolveChunkUrl(basePath, chunk.file);
    const res = await cache.match(chunkUrl);
    if (!res) {
      await cache.delete(getCacheManifestUrl()).catch(() => {});
      throw new Error(
        `Cached MedASR chunk ${chunk.index + 1}/${chunks.length} is missing. Reconnect to resume download.`
      );
    }

    const buf = await res.arrayBuffer();
    if (buf.byteLength !== chunk.bytes || offset + buf.byteLength > MEDASR_MODEL_BYTES) {
      await cache.delete(chunkUrl).catch(() => {});
      await cache.delete(getCacheManifestUrl()).catch(() => {});
      throw new Error(
        `Cached MedASR chunk ${chunk.index + 1}/${chunks.length} was incomplete. Reconnect to re-download it.`
      );
    }

    reconstructed.set(new Uint8Array(buf), offset);
    offset += chunk.bytes;
  }

  if (offset !== MEDASR_MODEL_BYTES) {
    await cache.delete(getCacheManifestUrl()).catch(() => {});
    throw new Error('Reconstructed MedASR model size mismatch.');
  }

  const fullDigest = await computeSha256Hex(reconstructed);
  if (fullDigest !== MEDASR_MODEL_SHA256) {
    await cache.delete(getCacheManifestUrl()).catch(() => {});
    for (const chunk of chunks) {
      await cache.delete(resolveChunkUrl(basePath, chunk.file)).catch(() => {});
    }
    throw new Error(
      'Integrity verification failed for reconstructed MedASR model (full SHA-256 mismatch).'
    );
  }

  return reconstructed;
}

/**
 * Ensures all pinned MedASR runtime assets and chunked model parts are verified
 * and cached in persistent CacheStorage, returning reconstructed model bytes when
 * downloaded or verified.
 */
export async function ensureMedAsrAssetsCached(
  onProgress?: (info: MedAsrProgressInfo) => void
): Promise<{ downloadedAny: boolean; modelBytes: Uint8Array | null }> {
  const cache = await openMedAsrCache();
  const alreadyReady = await hasCachedMedAsrAssets();
  if (alreadyReady) {
    onProgress?.({
      phase: 'initializing',
      percent: 100,
      loadedBytes: MEDASR_TOTAL_BYTES,
      totalBytes: MEDASR_TOTAL_BYTES,
      bytesPerSec: 0,
      etaSeconds: null,
    });
    return { downloadedAny: false, modelBytes: null };
  }

  const missingSmallSpecs: MedAsrSmallAssetSpec[] = [];
  let cachedSmallBytes = 0;

  for (const spec of MEDASR_SMALL_ASSETS) {
    if (await isResponseValidInCache(cache, spec.url, spec.expectedBytes)) {
      cachedSmallBytes += spec.expectedBytes;
    } else {
      missingSmallSpecs.push(spec);
    }
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error(
      'Offline — MedASR needs a one-time ~158 MB download while internet is available before offline dictation works. Type your note instead.'
    );
  }

  const modelSource = await resolveModelDownloadSource();

  let missingChunkSpecs: MedAsrModelChunkSpec[] = [];
  let cachedChunkBytes = 0;
  let needSingleFallback = false;

  if (modelSource.kind === 'chunks') {
    for (const chunk of modelSource.manifest.chunks) {
      const chunkUrl = resolveChunkUrl(modelSource.manifest.basePath, chunk.file);
      if (await isResponseValidInCache(cache, chunkUrl, chunk.bytes)) {
        cachedChunkBytes += chunk.bytes;
      } else {
        missingChunkSpecs.push(chunk);
      }
    }
  } else {
    if (await isResponseValidInCache(cache, modelSource.url, MEDASR_MODEL_BYTES)) {
      cachedChunkBytes += MEDASR_MODEL_BYTES;
    } else {
      needSingleFallback = true;
    }
  }

  try {
    await navigator.storage?.persist?.();
  } catch {
    // Ignore unsupported persistence requests
  }

  const preCachedBytes = cachedSmallBytes + cachedChunkBytes;
  const totalNetworkBytes = Math.max(0, MEDASR_TOTAL_BYTES - preCachedBytes);
  let downloadedNetworkBytes = 0;
  const meter = new ThroughputMeter();

  const reportProgress = (
    phase: MedAsrProgressInfo['phase'],
    currentFile?: string,
    force = false
  ) => {
    const { bytesPerSec, etaSeconds, shouldEmit } = meter.sample(
      downloadedNetworkBytes,
      totalNetworkBytes,
      force
    );
    if (!shouldEmit) return;
    const loadedBytes = Math.min(
      MEDASR_TOTAL_BYTES,
      preCachedBytes + downloadedNetworkBytes
    );
    const percent = Math.min(
      99,
      Math.round((loadedBytes / MEDASR_TOTAL_BYTES) * 100)
    );
    onProgress?.({
      phase,
      percent,
      loadedBytes,
      totalBytes: MEDASR_TOTAL_BYTES,
      bytesPerSec,
      etaSeconds,
      currentFile,
    });
  };

  if (missingSmallSpecs.length > 0 || missingChunkSpecs.length > 0 || needSingleFallback) {
    reportProgress('downloading', 'Connecting...', true);
  }

  for (const spec of missingSmallSpecs) {
    const verified = await fetchAndVerifyBytes(
      spec.url,
      spec.label,
      spec.expectedBytes,
      spec.expectedSha256,
      (delta) => {
        downloadedNetworkBytes += delta;
        reportProgress('downloading', spec.label);
      },
      false
    );
    await cachePutChecked(cache, spec.url, verified, spec.contentType);
  }

  if (modelSource.kind === 'chunks') {
    const { basePath, chunks } = modelSource.manifest;
    if (missingChunkSpecs.length > 0) {
      let queueIndex = 0;
      const workerCount = Math.min(
        CHUNK_DOWNLOAD_CONCURRENCY,
        missingChunkSpecs.length
      );

      const workers = Array.from({ length: workerCount }, async () => {
        while (true) {
          const idx = queueIndex;
          queueIndex += 1;
          if (idx >= missingChunkSpecs.length) break;

          const chunk = missingChunkSpecs[idx];
          const url = resolveChunkUrl(basePath, chunk.file);
          const label = `MedASR part ${chunk.index + 1}/${chunks.length}`;

          const chunkBytes = await fetchAndVerifyBytes(
            url,
            label,
            chunk.bytes,
            chunk.sha256,
            (delta) => {
              downloadedNetworkBytes += delta;
              reportProgress('downloading', label);
            },
            true
          );

          await cachePutChecked(cache, url, chunkBytes, 'application/octet-stream');
          reportProgress('downloading', label, true);
        }
      });

      await Promise.all(workers);
    }

    onProgress?.({
      phase: 'verifying',
      percent: 99,
      loadedBytes: MEDASR_TOTAL_BYTES,
      totalBytes: MEDASR_TOTAL_BYTES,
      bytesPerSec: 0,
      etaSeconds: null,
      currentFile: 'Verifying model integrity...',
    });

    const reconstructed = await reconstructAndVerifyModelChunks(cache, basePath, chunks);

    const cacheManifest: MedAsrCacheManifestV2 = {
      version: 2,
      modelId: MEDASR_MODEL_ID,
      commit: MEDASR_HF_MODEL_COMMIT,
      cachedAtIso: new Date().toISOString(),
      smallAssets: MEDASR_SMALL_ASSETS.map((a) => ({
        id: a.id,
        sha256: a.expectedSha256,
        bytes: a.expectedBytes,
      })),
      modelSource: {
        kind: 'chunks',
        basePath,
        totalBytes: MEDASR_MODEL_BYTES,
        fullSha256: MEDASR_MODEL_SHA256,
        chunks: [...chunks],
      },
    };

    await cache.put(
      getCacheManifestUrl(),
      new Response(JSON.stringify(cacheManifest), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    onProgress?.({
      phase: 'initializing',
      percent: 100,
      loadedBytes: MEDASR_TOTAL_BYTES,
      totalBytes: MEDASR_TOTAL_BYTES,
      bytesPerSec: 0,
      etaSeconds: null,
    });

    return {
      downloadedAny: missingSmallSpecs.length > 0 || missingChunkSpecs.length > 0,
      modelBytes: reconstructed,
    };
  }

  // DEV-only single-URL fallback when local chunks haven't been prepared yet
  let singleModelBytes: Uint8Array;
  if (needSingleFallback) {
    singleModelBytes = await fetchAndVerifyBytes(
      modelSource.url,
      'MedASR INT8 ONNX model',
      MEDASR_MODEL_BYTES,
      MEDASR_MODEL_SHA256,
      (delta) => {
        downloadedNetworkBytes += delta;
        reportProgress('downloading', 'MedASR INT8 ONNX model');
      },
      false
    );
    await cachePutChecked(
      cache,
      modelSource.url,
      singleModelBytes,
      'application/octet-stream'
    );
  } else {
    const cachedRes = await cache.match(modelSource.url);
    if (!cachedRes) {
      throw new Error('Cached MedASR model missing.');
    }
    singleModelBytes = new Uint8Array(await cachedRes.arrayBuffer());
  }

  const cacheManifest: MedAsrCacheManifestV2 = {
    version: 2,
    modelId: MEDASR_MODEL_ID,
    commit: MEDASR_HF_MODEL_COMMIT,
    cachedAtIso: new Date().toISOString(),
    smallAssets: MEDASR_SMALL_ASSETS.map((a) => ({
      id: a.id,
      sha256: a.expectedSha256,
      bytes: a.expectedBytes,
    })),
    modelSource: {
      kind: 'single',
      url: modelSource.url,
      totalBytes: MEDASR_MODEL_BYTES,
      fullSha256: MEDASR_MODEL_SHA256,
    },
  };

  await cache.put(
    getCacheManifestUrl(),
    new Response(JSON.stringify(cacheManifest), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  );

  onProgress?.({
    phase: 'initializing',
    percent: 100,
    loadedBytes: MEDASR_TOTAL_BYTES,
    totalBytes: MEDASR_TOTAL_BYTES,
    bytesPerSec: 0,
    etaSeconds: null,
  });

  return {
    downloadedAny: missingSmallSpecs.length > 0 || needSingleFallback,
    modelBytes: singleModelBytes,
  };
}

/**
 * Reads a cached small runtime asset directly from persistent CacheStorage.
 */
export async function readCachedMedAsrSmallAssetBuffer(
  id: MedAsrSmallAssetId
): Promise<ArrayBuffer> {
  const spec = getMedAsrSmallAssetSpec(id);
  const cache = await openMedAsrCache();
  const res = await cache.match(spec.url);
  if (!res) {
    await cache.delete(getCacheManifestUrl()).catch(() => {});
    throw new Error(
      `Cached MedASR asset missing (${spec.label}). Reconnect to restore offline speech.`
    );
  }
  const buffer = await res.arrayBuffer();
  if (buffer.byteLength !== spec.expectedBytes) {
    await cache.delete(spec.url).catch(() => {});
    await cache.delete(getCacheManifestUrl()).catch(() => {});
    throw new Error(
      `Cached MedASR asset corrupted (${spec.label}). Reconnect to re-download.`
    );
  }
  return buffer;
}

/**
 * Reconstructs and verifies the full MedASR INT8 ONNX model from cached chunks
 * (or dev/v1 single entry) in persistent CacheStorage for offline worker init.
 */
export async function readCachedMedAsrModelBytes(): Promise<Uint8Array> {
  const cache = await openMedAsrCache();
  const manifestRes = await cache.match(getCacheManifestUrl());
  if (!manifestRes) {
    throw new Error(
      'MedASR offline cache manifest is missing. Connect once to download offline speech.'
    );
  }

  const parsed = (await manifestRes.json()) as
    | Partial<MedAsrCacheManifestV2>
    | Partial<LegacyCacheManifestV1>;

  if (parsed.version === 1) {
    const res = await cache.match(getDevFallbackModelUrl());
    if (!res) {
      await cache.delete(getCacheManifestUrl()).catch(() => {});
      throw new Error('Cached MedASR model missing. Reconnect to restore offline speech.');
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (
      bytes.byteLength !== MEDASR_MODEL_BYTES ||
      (await computeSha256Hex(bytes)) !== MEDASR_MODEL_SHA256
    ) {
      await cache.delete(getDevFallbackModelUrl()).catch(() => {});
      await cache.delete(getCacheManifestUrl()).catch(() => {});
      throw new Error('Cached MedASR model failed verification. Reconnect to re-download.');
    }
    return bytes;
  }

  const v2 = parsed as Partial<MedAsrCacheManifestV2>;
  if (v2.version !== 2 || !v2.modelSource) {
    await cache.delete(getCacheManifestUrl()).catch(() => {});
    throw new Error('Cached MedASR manifest is invalid. Reconnect to restore offline speech.');
  }

  if (v2.modelSource.kind === 'chunks') {
    return reconstructAndVerifyModelChunks(
      cache,
      v2.modelSource.basePath,
      v2.modelSource.chunks
    );
  }

  const res = await cache.match(v2.modelSource.url);
  if (!res) {
    await cache.delete(getCacheManifestUrl()).catch(() => {});
    throw new Error('Cached MedASR model missing. Reconnect to restore offline speech.');
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (
    bytes.byteLength !== MEDASR_MODEL_BYTES ||
    (await computeSha256Hex(bytes)) !== MEDASR_MODEL_SHA256
  ) {
    await cache.delete(v2.modelSource.url).catch(() => {});
    await cache.delete(getCacheManifestUrl()).catch(() => {});
    throw new Error('Cached MedASR model failed verification. Reconnect to re-download.');
  }
  return bytes;
}
