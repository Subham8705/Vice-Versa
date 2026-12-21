import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export const MEDASR_MODEL_ID = 'sherpa-onnx-medasr-ctc-en-int8-2025-12-25';
export const MEDASR_COMMIT = '780221e413159bd82fcbd728632213cdf1b2bc81';
export const MEDASR_GITHUB_ARCHIVE_URL =
  'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-medasr-ctc-en-int8-2025-12-25.tar.bz2';
export const MEDASR_GITHUB_ARCHIVE_ENTRY = `${MEDASR_MODEL_ID}/model.int8.onnx`;
export const MEDASR_MODEL_HF_URL = `https://huggingface.co/csukuangfj/sherpa-onnx-medasr-ctc-en-int8-2025-12-25/resolve/${MEDASR_COMMIT}/model.int8.onnx`;

export const MEDASR_EXPECTED_BYTES = 154106419;
export const MEDASR_EXPECTED_SHA256 =
  '2c20f03265ee6144c566fd18b0f7bbb4f0d005d11ce9440dd641920210f4c33a';

// 19 MiB per chunk: <= 20 MiB requirement and comfortably under Cloudflare Pages' 25 MiB cap.
export const MEDASR_CHUNK_SIZE_BYTES = 19 * 1024 * 1024;
export const MEDASR_PUBLIC_BASE_PATH = '/models/medasr-780221e4';

export const MEDASR_CACHE_DIR = path.join(ROOT_DIR, 'node_modules', '.cache', 'f2r-medasr');
export const MEDASR_CHUNKS_DIR = path.join(MEDASR_CACHE_DIR, 'chunks');
const CACHED_RAW_MODEL_PATH = path.join(
  MEDASR_CACHE_DIR,
  `model.int8.${MEDASR_COMMIT.slice(0, 8)}.onnx`
);

const RANGE_DOWNLOAD_CONCURRENCY = 4;
const STALL_TIMEOUT_MS = 25000;

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function verifyChunksDir(chunksDir) {
  const manifestPath = path.join(chunksDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) return false;

  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (
      manifest.version !== 1 ||
      manifest.modelId !== MEDASR_MODEL_ID ||
      manifest.commit !== MEDASR_COMMIT ||
      manifest.totalBytes !== MEDASR_EXPECTED_BYTES ||
      manifest.fullSha256 !== MEDASR_EXPECTED_SHA256 ||
      !Array.isArray(manifest.chunks) ||
      manifest.chunks.length === 0
    ) {
      return false;
    }

    let summedBytes = 0;
    for (const chunk of manifest.chunks) {
      const chunkPath = path.join(chunksDir, chunk.file);
      if (!fs.existsSync(chunkPath)) return false;
      const stat = fs.statSync(chunkPath);
      if (stat.size !== chunk.bytes || stat.size > 20 * 1024 * 1024) return false;
      const digest = await sha256File(chunkPath);
      if (digest !== chunk.sha256) return false;
      summedBytes += stat.size;
    }

    return summedBytes === MEDASR_EXPECTED_BYTES;
  } catch {
    return false;
  }
}

async function fetchRangeWithStallGuard(url, start, end, totalBytesForFullFallback) {
  const expectedLen = end - start + 1;
  const maxAttempts = 4;
  let lastErr;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    let stallTimer = setTimeout(() => {
      controller.abort(new Error(`Stalled reading range ${start}-${end}`));
    }, STALL_TIMEOUT_MS);

    const resetStallTimer = () => {
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        controller.abort(new Error(`Stalled reading range ${start}-${end}`));
      }, STALL_TIMEOUT_MS);
    };

    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'f2r-pages-build',
          Range: `bytes=${start}-${end}`,
        },
        signal: controller.signal,
      });

      if (res.status !== 206 && res.status !== 200) {
        throw new Error(`HTTP ${res.status} for byte range ${start}-${end}`);
      }
      if (!res.body) {
        throw new Error(`Empty response body for range ${start}-${end}`);
      }

      const allocSize = res.status === 206 ? expectedLen : totalBytesForFullFallback;
      const out = Buffer.allocUnsafe(allocSize);
      let offset = 0;
      const reader = res.body.getReader();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        resetStallTimer();
        if (offset + value.byteLength > out.length) {
          throw new Error(`Range overflow at ${start}-${end}`);
        }
        Buffer.from(value.buffer, value.byteOffset, value.byteLength).copy(out, offset);
        offset += value.byteLength;
      }

      clearTimeout(stallTimer);

      if (res.status === 200) {
        if (offset !== totalBytesForFullFallback) {
          throw new Error(`Full stream truncated at ${offset}/${totalBytesForFullFallback}`);
        }
        return out.subarray(start, end + 1);
      }

      if (offset !== expectedLen) {
        throw new Error(`Range ${start}-${end} incomplete: ${offset}/${expectedLen}`);
      }
      return out;
    } catch (err) {
      clearTimeout(stallTimer);
      lastErr = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

async function resolveDownloadUrlAndSize(url) {
  const probeController = new AbortController();
  const timer = setTimeout(() => probeController.abort(), STALL_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { 'User-Agent': 'f2r-pages-build', Range: 'bytes=0-0' },
      redirect: 'follow',
      signal: probeController.signal,
    });
    if (res.body) {
      await res.body.cancel().catch(() => {});
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} resolving ${url}`);
    }
    const contentRange = res.headers.get('content-range');
    const crMatch = contentRange ? /\/(\d+)$/.exec(contentRange) : null;
    const totalBytes = crMatch
      ? Number(crMatch[1])
      : Number(res.headers.get('content-length') || '0');
    return {
      resolvedUrl: res.url || url,
      supportsRange: res.status === 206 && totalBytes > 0,
      totalBytes,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function downloadParallelToFile(url, expectedTotalBytes, outPath) {
  const { resolvedUrl, supportsRange, totalBytes } = await resolveDownloadUrlAndSize(url);
  const effectiveTotal = totalBytes > 0 ? totalBytes : expectedTotalBytes;
  if (!effectiveTotal) {
    throw new Error(`Could not determine file size for ${url}`);
  }

  const fullBuf = Buffer.allocUnsafe(effectiveTotal);
  const rangeSize = 16 * 1024 * 1024;
  const totalRanges = Math.ceil(effectiveTotal / rangeSize);

  if (supportsRange) {
    console.log(
      `[prepare-medasr-chunks] Downloading ${totalRanges} parts (${effectiveTotal} bytes total, concurrency=${RANGE_DOWNLOAD_CONCURRENCY})`
    );
    let nextIndex = 0;
    const workers = Array.from(
      { length: Math.min(RANGE_DOWNLOAD_CONCURRENCY, totalRanges) },
      async () => {
        while (true) {
          const i = nextIndex;
          nextIndex += 1;
          if (i >= totalRanges) break;
          const start = i * rangeSize;
          const end = Math.min(effectiveTotal - 1, start + rangeSize - 1);
          const partBuf = await fetchRangeWithStallGuard(
            resolvedUrl,
            start,
            end,
            effectiveTotal
          );
          partBuf.copy(fullBuf, start);
          console.log(
            `[prepare-medasr-chunks] Downloaded part ${i + 1}/${totalRanges} (${partBuf.byteLength} bytes)`
          );
        }
      }
    );
    await Promise.all(workers);
  } else {
    const part = await fetchRangeWithStallGuard(
      resolvedUrl,
      0,
      effectiveTotal - 1,
      effectiveTotal
    );
    part.copy(fullBuf, 0);
  }

  fs.writeFileSync(outPath, fullBuf);
}

function canExtractTarBz2() {
  try {
    execFileSync('tar', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function downloadViaGitHubReleaseArchive(destPath) {
  if (!canExtractTarBz2()) {
    throw new Error('tar CLI unavailable for .tar.bz2 extraction');
  }

  const archivePath = `${destPath}.tar.bz2`;
  const extractDir = path.join(MEDASR_CACHE_DIR, 'extract_tmp');
  fs.rmSync(archivePath, { force: true });
  fs.rmSync(extractDir, { recursive: true, force: true });
  fs.mkdirSync(extractDir, { recursive: true });

  try {
    console.log(
      `[prepare-medasr-chunks] Downloading official archive from ${MEDASR_GITHUB_ARCHIVE_URL}`
    );
    await downloadParallelToFile(MEDASR_GITHUB_ARCHIVE_URL, 0, archivePath);
    execFileSync(
      'tar',
      ['-xjf', archivePath, '-C', extractDir, MEDASR_GITHUB_ARCHIVE_ENTRY],
      { stdio: 'inherit' }
    );
    const extractedModel = path.join(extractDir, MEDASR_GITHUB_ARCHIVE_ENTRY);
    if (!fs.existsSync(extractedModel)) {
      throw new Error(`Extracted archive missing ${MEDASR_GITHUB_ARCHIVE_ENTRY}`);
    }
    const stat = fs.statSync(extractedModel);
    const digest = await sha256File(extractedModel);
    if (stat.size !== MEDASR_EXPECTED_BYTES || digest !== MEDASR_EXPECTED_SHA256) {
      throw new Error(
        `GitHub release model verification failed (size=${stat.size}, sha256=${digest})`
      );
    }
    fs.renameSync(extractedModel, destPath);
    console.log(
      `[prepare-medasr-chunks] Verified extracted MedASR model (${stat.size} bytes, sha256=${digest.slice(0, 12)}...)`
    );
  } finally {
    fs.rmSync(archivePath, { force: true });
    fs.rmSync(extractDir, { recursive: true, force: true });
  }
}

async function downloadDirectFromPinnedHf(destPath) {
  const tmpPath = `${destPath}.tmp`;
  fs.rmSync(tmpPath, { force: true });
  try {
    console.log(
      `[prepare-medasr-chunks] Downloading pinned ONNX directly from ${MEDASR_MODEL_HF_URL}`
    );
    await downloadParallelToFile(MEDASR_MODEL_HF_URL, MEDASR_EXPECTED_BYTES, tmpPath);
    const stat = fs.statSync(tmpPath);
    const digest = await sha256File(tmpPath);
    if (stat.size !== MEDASR_EXPECTED_BYTES || digest !== MEDASR_EXPECTED_SHA256) {
      throw new Error(
        `HF model verification failed (size=${stat.size}, sha256=${digest})`
      );
    }
    fs.renameSync(tmpPath, destPath);
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
}

async function resolveVerifiedRawModelPath() {
  const overrideUrl = process.env.F2R_MEDASR_MODEL_URL?.trim();
  const overridePath = process.env.F2R_MEDASR_MODEL_PATH?.trim();

  if (overridePath && fs.existsSync(overridePath)) {
    const stat = fs.statSync(overridePath);
    if (stat.size === MEDASR_EXPECTED_BYTES) {
      const digest = await sha256File(overridePath);
      if (digest === MEDASR_EXPECTED_SHA256) {
        console.log('[prepare-medasr-chunks] Using verified local F2R_MEDASR_MODEL_PATH');
        return overridePath;
      }
    }
    throw new Error(
      `F2R_MEDASR_MODEL_PATH failed exact size/SHA-256 verification: ${overridePath}`
    );
  }

  if (fs.existsSync(CACHED_RAW_MODEL_PATH)) {
    const stat = fs.statSync(CACHED_RAW_MODEL_PATH);
    if (stat.size === MEDASR_EXPECTED_BYTES) {
      const digest = await sha256File(CACHED_RAW_MODEL_PATH);
      if (digest === MEDASR_EXPECTED_SHA256) {
        return CACHED_RAW_MODEL_PATH;
      }
    }
    fs.rmSync(CACHED_RAW_MODEL_PATH, { force: true });
  }

  fs.mkdirSync(MEDASR_CACHE_DIR, { recursive: true });
  fs.rmSync(`${CACHED_RAW_MODEL_PATH}.tmp`, { force: true });

  if (overrideUrl) {
    const tmpPath = `${CACHED_RAW_MODEL_PATH}.tmp`;
    await downloadParallelToFile(overrideUrl, MEDASR_EXPECTED_BYTES, tmpPath);
    const stat = fs.statSync(tmpPath);
    const digest = await sha256File(tmpPath);
    if (stat.size !== MEDASR_EXPECTED_BYTES || digest !== MEDASR_EXPECTED_SHA256) {
      fs.rmSync(tmpPath, { force: true });
      throw new Error('F2R_MEDASR_MODEL_URL failed size/SHA-256 verification.');
    }
    fs.renameSync(tmpPath, CACHED_RAW_MODEL_PATH);
    return CACHED_RAW_MODEL_PATH;
  }

  try {
    await downloadViaGitHubReleaseArchive(CACHED_RAW_MODEL_PATH);
  } catch (ghErr) {
    console.warn(
      `[prepare-medasr-chunks] GitHub release archive fetch/extract failed (${
        ghErr instanceof Error ? ghErr.message : String(ghErr)
      }), falling back to pinned HF commit.`
    );
    await downloadDirectFromPinnedHf(CACHED_RAW_MODEL_PATH);
  }

  return CACHED_RAW_MODEL_PATH;
}

export async function ensurePreparedMedAsrChunks() {
  if (await verifyChunksDir(MEDASR_CHUNKS_DIR)) {
    const existingManifest = JSON.parse(
      fs.readFileSync(path.join(MEDASR_CHUNKS_DIR, 'manifest.json'), 'utf8')
    );
    console.log(
      `[prepare-medasr-chunks] Reusing ${existingManifest.chunks.length} verified cached chunks in ${MEDASR_CHUNKS_DIR}`
    );
    return existingManifest;
  }

  const rawModelPath = await resolveVerifiedRawModelPath();
  const modelBuffer = fs.readFileSync(rawModelPath);

  if (modelBuffer.byteLength !== MEDASR_EXPECTED_BYTES) {
    throw new Error(
      `Unexpected model byte length: ${modelBuffer.byteLength} (expected ${MEDASR_EXPECTED_BYTES})`
    );
  }

  const fullHash = crypto.createHash('sha256').update(modelBuffer).digest('hex');
  if (fullHash !== MEDASR_EXPECTED_SHA256) {
    throw new Error(`Full model SHA-256 mismatch: ${fullHash}`);
  }

  fs.rmSync(MEDASR_CHUNKS_DIR, { recursive: true, force: true });
  fs.mkdirSync(MEDASR_CHUNKS_DIR, { recursive: true });

  const chunks = [];
  const commitPrefix = MEDASR_COMMIT.slice(0, 8);
  const totalChunks = Math.ceil(modelBuffer.byteLength / MEDASR_CHUNK_SIZE_BYTES);

  for (let index = 0; index < totalChunks; index += 1) {
    const start = index * MEDASR_CHUNK_SIZE_BYTES;
    const end = Math.min(modelBuffer.byteLength, start + MEDASR_CHUNK_SIZE_BYTES);
    const slice = modelBuffer.subarray(start, end);
    const chunkSha256 = crypto.createHash('sha256').update(slice).digest('hex');
    const paddedIndex = String(index).padStart(2, '0');
    const file = `model.int8.${commitPrefix}.part-${paddedIndex}-${chunkSha256.slice(0, 8)}.bin`;

    fs.writeFileSync(path.join(MEDASR_CHUNKS_DIR, file), slice);
    chunks.push({
      index,
      file,
      bytes: slice.byteLength,
      sha256: chunkSha256,
    });
  }

  const manifest = {
    version: 1,
    modelId: MEDASR_MODEL_ID,
    commit: MEDASR_COMMIT,
    totalBytes: MEDASR_EXPECTED_BYTES,
    fullSha256: MEDASR_EXPECTED_SHA256,
    chunkSizeBytes: MEDASR_CHUNK_SIZE_BYTES,
    basePath: MEDASR_PUBLIC_BASE_PATH,
    chunks,
  };

  fs.writeFileSync(
    path.join(MEDASR_CHUNKS_DIR, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n'
  );

  console.log(
    `[prepare-medasr-chunks] Generated ${chunks.length} immutable chunks (${MEDASR_EXPECTED_BYTES} bytes total)`
  );
  return manifest;
}

const isCliEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isCliEntry) {
  ensurePreparedMedAsrChunks().catch((err) => {
    console.error('[prepare-medasr-chunks] FAILED:', err);
    process.exit(1);
  });
}
