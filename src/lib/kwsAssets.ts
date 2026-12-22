import kwsWasmAssetUrl from '@sherpaw/kws/module.wasm?url';
import type { KwsProgressInfo } from './kwsTypes';

export const KWS_MODEL_ID = 'sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01';
export const KWS_MODEL_LICENSE = 'Apache-2.0 (GigaSpeech XL non-commercial dataset provenance)';

export const KWS_ASSETS_CACHE_NAME = 'f2r-kws-assets-v1';
export const KWS_WASM_CACHE_NAME = 'f2r-kws-wasm-v1';
const KWS_CACHE_MANIFEST_PATH = '/__f2r_cache__/kws-manifest-v1.json';

const KWS_HF_MODEL_COMMIT = 'e8ca74a794ce66e38a100e7c60c0214189ff4100';
const KWS_HF_BASE_URL = `https://huggingface.co/mobilebytesensei/sherpa-onnx-kws-zipformer-gigaspeech-3.3M/resolve/${KWS_HF_MODEL_COMMIT}`;

export type KwsAssetId =
  | 'wasmBinary'
  | 'tokens'
  | 'encoder'
  | 'decoder'
  | 'joiner';

export interface KwsAssetSpec {
  id: KwsAssetId;
  label: string;
  cacheName: string;
  vfsPath: string | null;
  url: string;
  expectedBytes: number;
  expectedSha256: string;
  contentType: string;
}

export const KWS_ASSETS: readonly KwsAssetSpec[] = [
  {
    id: 'wasmBinary',
    label: '@sherpaw/kws WebAssembly runtime',
    cacheName: KWS_WASM_CACHE_NAME,
    vfsPath: null,
    url: kwsWasmAssetUrl,
    expectedBytes: 12481468,
    expectedSha256:
      'b75814d1f900cc99efc7de51ae561ffb2517456307488ec4387689c953b9b983',
    contentType: 'application/wasm',
  },
  {
    id: 'tokens',
    label: 'KWS English BPE vocabulary',
    cacheName: KWS_ASSETS_CACHE_NAME,
    vfsPath: '/kws/tokens.txt',
    url: `${KWS_HF_BASE_URL}/tokens.txt`,
    expectedBytes: 5006,
    expectedSha256:
      'fd2ded4050a55d2b1578870ba8697d02371980217806b7558bd0a5cc60f3ba53',
    contentType: 'text/plain; charset=utf-8',
  },
  {
    id: 'encoder',
    label: 'KWS Zipformer encoder (INT8)',
    cacheName: KWS_ASSETS_CACHE_NAME,
    vfsPath: '/kws/encoder.int8.onnx',
    url: `${KWS_HF_BASE_URL}/encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx`,
    expectedBytes: 4807159,
    expectedSha256:
      '1e721676515bcd42a186979733981213c66c80db680e1cc582dfedf3be76e678',
    contentType: 'application/octet-stream',
  },
  {
    id: 'decoder',
    label: 'KWS Zipformer decoder',
    cacheName: KWS_ASSETS_CACHE_NAME,
    vfsPath: '/kws/decoder.onnx',
    url: `${KWS_HF_BASE_URL}/decoder-epoch-12-avg-2-chunk-16-left-64.onnx`,
    expectedBytes: 1063189,
    expectedSha256:
      'f61ebd3eed3773a44d088d53dfae92dbb6aec4839f4dcaee2d402414741663a3',
    contentType: 'application/octet-stream',
  },
  {
    id: 'joiner',
    label: 'KWS Zipformer joiner (INT8)',
    cacheName: KWS_ASSETS_CACHE_NAME,
    vfsPath: '/kws/joiner.int8.onnx',
    url: `${KWS_HF_BASE_URL}/joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx`,
    expectedBytes: 163380,
    expectedSha256:
      'eae9da0c7e1e6c6a3f4cc42d167899c388f6c6701b94cb96320e4f55df79624c',
    contentType: 'application/octet-stream',
  },
] as const;

export const KWS_TOTAL_BYTES = KWS_ASSETS.reduce(
  (sum, asset) => sum + asset.expectedBytes,
  0
);

interface KwsCacheManifest {
  version: number;
  modelId: string;
  cachedAtIso: string;
  assets: Array<{ id: KwsAssetId; sha256: string; bytes: number }>;
}

function resolveAssetRequestUrl(rawUrl: string): string {
  if (/^https?:\/\//i.test(rawUrl)) {
    return rawUrl;
  }
  const origin =
    typeof self !== 'undefined' && self.location?.origin
      ? self.location.origin
      : 'https://localhost';
  return new URL(rawUrl, origin).href;
}

function getManifestUrl(): string {
  return resolveAssetRequestUrl(KWS_CACHE_MANIFEST_PATH);
}

export function getKwsAssetSpec(id: KwsAssetId): KwsAssetSpec {
  const spec = KWS_ASSETS.find((item) => item.id === id);
  if (!spec) {
    throw new Error(`Unknown KWS asset spec: ${id}`);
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

async function openKwsCache(name: string): Promise<Cache> {
  if (typeof caches === 'undefined') {
    throw new Error(
      'Browser Cache Storage is unavailable in this context (requires HTTPS or localhost).'
    );
  }
  return caches.open(name);
}

async function isAssetValidInCache(spec: KwsAssetSpec): Promise<boolean> {
  const cache = await caches.open(spec.cacheName);
  const requestUrl = resolveAssetRequestUrl(spec.url);
  const res =
    (await cache.match(requestUrl)) ??
    (spec.id === 'wasmBinary'
      ? await cache.match(requestUrl, { ignoreSearch: true })
      : undefined);
  if (!res) return false;
  const cl = Number(res.headers.get('Content-Length') || '0');
  if (Number.isFinite(cl) && cl > 0) {
    return cl === spec.expectedBytes;
  }
  const buf = await res.clone().arrayBuffer();
  return buf.byteLength === spec.expectedBytes;
}

/**
 * Checks quickly whether the pinned @sherpaw/kws WASM binary and English Zipformer
 * KWS model are cached locally in persistent CacheStorage without loading WASM.
 */
export async function hasCachedKwsAssets(): Promise<boolean> {
  if (typeof caches === 'undefined') {
    return false;
  }

  try {
    const manifestCache = await caches.open(KWS_ASSETS_CACHE_NAME);
    const manifestRes = await manifestCache.match(getManifestUrl());
    if (!manifestRes) {
      return false;
    }

    const manifest = (await manifestRes.json()) as Partial<KwsCacheManifest>;
    if (
      manifest.version !== 1 ||
      manifest.modelId !== KWS_MODEL_ID ||
      !Array.isArray(manifest.assets) ||
      manifest.assets.length !== KWS_ASSETS.length
    ) {
      return false;
    }

    for (let i = 0; i < KWS_ASSETS.length; i += 1) {
      const spec = KWS_ASSETS[i];
      const entry = manifest.assets.find((item) => item.id === spec.id);
      if (
        !entry ||
        entry.sha256 !== spec.expectedSha256 ||
        entry.bytes !== spec.expectedBytes
      ) {
        await manifestCache.delete(getManifestUrl());
        return false;
      }
      const ok = await isAssetValidInCache(spec);
      if (!ok) {
        await manifestCache.delete(getManifestUrl());
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

async function downloadAndVerifyAsset(
  spec: KwsAssetSpec,
  baseLoadedBytes: number,
  onProgress?: (info: KwsProgressInfo) => void
): Promise<Uint8Array> {
  const requestUrl = resolveAssetRequestUrl(spec.url);
  const isCrossOrigin = /^https?:\/\//i.test(spec.url) && !spec.url.startsWith(resolveAssetRequestUrl('/'));
  const response = await fetch(requestUrl, {
    mode: isCrossOrigin ? 'cors' : 'same-origin',
    credentials: isCrossOrigin ? 'omit' : 'same-origin',
  });

  if (!response.ok) {
    throw new Error(
      `Failed to download ${spec.label} (HTTP ${response.status}). Check your internet connection.`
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

      const loaded = Math.min(KWS_TOTAL_BYTES, baseLoadedBytes + offset);
      onProgress?.({
        phase: 'downloading',
        percent: Math.min(99, Math.round((loaded / KWS_TOTAL_BYTES) * 100)),
        loadedBytes: loaded,
        totalBytes: KWS_TOTAL_BYTES,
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
      Math.round(((baseLoadedBytes + spec.expectedBytes) / KWS_TOTAL_BYTES) * 100)
    ),
    loadedBytes: Math.min(KWS_TOTAL_BYTES, baseLoadedBytes + spec.expectedBytes),
    totalBytes: KWS_TOTAL_BYTES,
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
 * Lazily downloads, SHA-256 verifies, and caches @sherpaw/kws WASM + English
 * Zipformer KWS model assets when the user opts into "Hey Meddy" wake mode.
 */
export async function ensureKwsAssetsCached(
  onProgress?: (info: KwsProgressInfo) => void
): Promise<{ downloadedAny: boolean }> {
  const manifestCache = await openKwsCache(KWS_ASSETS_CACHE_NAME);
  const alreadyReady = await hasCachedKwsAssets();
  if (alreadyReady) {
    onProgress?.({
      phase: 'initializing',
      percent: 100,
      loadedBytes: KWS_TOTAL_BYTES,
      totalBytes: KWS_TOTAL_BYTES,
    });
    return { downloadedAny: false };
  }

  const missingSpecs: KwsAssetSpec[] = [];
  let cachedBytes = 0;

  for (const spec of KWS_ASSETS) {
    const valid = await isAssetValidInCache(spec);
    if (valid) {
      cachedBytes += spec.expectedBytes;
    } else {
      missingSpecs.push(spec);
    }
  }

  if (missingSpecs.length > 0 && typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error(
      'Offline — "Hey Meddy" wake detection needs a one-time ~18.5 MB download while connected before offline wake mode works.'
    );
  }

  try {
    await navigator.storage?.persist?.();
  } catch {
    // Best-effort storage persistence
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
        Math.round(((cumulativeLoaded + spec.expectedBytes) / KWS_TOTAL_BYTES) * 100)
      ),
      loadedBytes: cumulativeLoaded + spec.expectedBytes,
      totalBytes: KWS_TOTAL_BYTES,
      currentFile: spec.label,
    });

    const targetCache = await openKwsCache(spec.cacheName);
    const requestUrl = resolveAssetRequestUrl(spec.url);

    try {
      await targetCache.put(
        requestUrl,
        new Response(payloadBuffer, {
          status: 200,
          headers: {
            'Content-Type': spec.contentType,
            'Content-Length': String(spec.expectedBytes),
          },
        })
      );
    } catch (err) {
      await manifestCache.delete(getManifestUrl()).catch(() => {});
      if (isQuotaError(err)) {
        throw new Error(
          'Not enough free browser storage space to cache offline "Hey Meddy" wake assets (~19 MB required).'
        );
      }
      throw err;
    }

    cumulativeLoaded += spec.expectedBytes;
  }

  const manifest: KwsCacheManifest = {
    version: 1,
    modelId: KWS_MODEL_ID,
    cachedAtIso: new Date().toISOString(),
    assets: KWS_ASSETS.map((a) => ({
      id: a.id,
      sha256: a.expectedSha256,
      bytes: a.expectedBytes,
    })),
  };

  await manifestCache.put(
    getManifestUrl(),
    new Response(JSON.stringify(manifest), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  );

  onProgress?.({
    phase: 'initializing',
    percent: 100,
    loadedBytes: KWS_TOTAL_BYTES,
    totalBytes: KWS_TOTAL_BYTES,
  });

  return { downloadedAny: missingSpecs.length > 0 };
}

/**
 * Reads a verified cached KWS model asset directly from persistent CacheStorage.
 */
export async function readCachedKwsAssetBuffer(
  id: Exclude<KwsAssetId, 'wasmBinary'>
): Promise<ArrayBuffer> {
  const spec = getKwsAssetSpec(id);
  const cache = await openKwsCache(spec.cacheName);
  const manifestCache = await openKwsCache(KWS_ASSETS_CACHE_NAME);
  const requestUrl = resolveAssetRequestUrl(spec.url);
  const res = await cache.match(requestUrl);
  if (!res) {
    await manifestCache.delete(getManifestUrl()).catch(() => {});
    throw new Error(
      `Cached KWS asset missing (${spec.label}). Reconnect once to restore offline wake detection.`
    );
  }
  const buffer = await res.arrayBuffer();
  if (buffer.byteLength !== spec.expectedBytes) {
    await cache.delete(requestUrl).catch(() => {});
    await manifestCache.delete(getManifestUrl()).catch(() => {});
    throw new Error(
      `Cached KWS asset corrupted (${spec.label}). Reconnect once to re-download.`
    );
  }
  return buffer;
}
