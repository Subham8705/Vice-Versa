import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { noiseSuppressionAudioWorkletVitePlugin } from '@workadventure/noise-suppression/vite';

const PROJECT_ROOT = path.dirname(fileURLToPath(import.meta.url));
const CLOUDFLARE_MAX_ASSET_BYTES = 24 * 1024 * 1024; // Strictly under Cloudflare Pages 25 MiB limit
const MEDASR_CHUNKS_CACHE_DIR = path.resolve(
  PROJECT_ROOT,
  'node_modules/.cache/f2r-medasr/chunks'
);
const MEDASR_PUBLIC_BASE_PATH = '/models/medasr-780221e4';
const MEDASR_MAX_CHUNK_BYTES = 20 * 1024 * 1024;

/**
 * Strips oversized ONNX Runtime .wasm binaries from Rollup/Rolldown output bundles
 * so deployment artifacts never exceed Cloudflare Pages' 25 MiB single-file limit.
 * Runtime loads and caches the matching WASM binary from jsDelivr CDN.
 */
function excludeOversizedOrtWasm(): Plugin {
  return {
    name: 'exclude-oversized-ort-wasm',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const [fileName, item] of Object.entries(bundle)) {
        if (item.type !== 'asset') continue;
        const byteSize =
          typeof item.source === 'string'
            ? Buffer.byteLength(item.source, 'utf8')
            : item.source.byteLength;

        if (/ort-wasm.*\.wasm$/i.test(fileName) || /\.onnx$/i.test(fileName) || byteSize >= CLOUDFLARE_MAX_ASSET_BYTES) {
          delete bundle[fileName];
        }
      }
    },
  };
}

function f2rHandoverApiMiddleware(): Plugin {
  const envelopes = new Map<
    string,
    {
      handoverId: string;
      patientId: string;
      encounterId: string;
      encryptedEnvelope: string;
      payloadSha256: string;
      submittedAt: string;
      hlcTimestamp: string;
      receivedAt: string;
      acknowledgedAt?: string;
      acknowledgedBy?: string;
    }
  >();
  const auditLog: Array<{ at: string; action: string; encounterId: string; actor: string }> = [];

  const attachRoutes = (middlewares: {
    use: (
      path: string,
      handler: (
        req: {
          method?: string;
          url?: string;
          headers: Record<string, string | string[] | undefined>;
          on: (event: string, cb: (chunk: Buffer) => void) => void;
        },
        res: {
          statusCode: number;
          setHeader: (k: string, v: string) => void;
          end: (body?: string) => void;
        }
      ) => void
    ) => void;
  }) => {
    middlewares.use('/api/handover', (req, res) => {
      const auth = String(req.headers.authorization || '');
      if (!auth.startsWith('Bearer f2r-')) {
        res.statusCode = 401;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Unauthorized: valid F2R Bearer token required.' }));
        return;
      }

      const reqPath = (req.url || '/').split('?')[0];

      if (req.method === 'GET' && reqPath === '/pending') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            items: Array.from(envelopes.values()),
            auditCount: auditLog.length,
          })
        );
        return;
      }

      const ackMatch = /^\/([^/]+)\/ack$/.exec(reqPath);
      if (ackMatch && req.method === 'GET') {
        const encId = decodeURIComponent(ackMatch[1]);
        const item = envelopes.get(encId);
        res.statusCode = item ? 200 : 404;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify(
            item
              ? {
                encounterId: encId,
                acknowledged: Boolean(item.acknowledgedAt),
                acknowledgedAt: item.acknowledgedAt,
                acknowledgedBy: item.acknowledgedBy,
              }
              : { error: 'Encounter not found' }
          )
        );
        return;
      }

      if (req.method === 'POST') {
        let rawBody = '';
        req.on('data', (chunk) => {
          rawBody += chunk.toString('utf8');
        });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(rawBody || '{}') as Record<string, unknown>;
            if (ackMatch) {
              const encId = decodeURIComponent(ackMatch[1]);
              const existing = envelopes.get(encId);
              if (!existing) {
                res.statusCode = 404;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ error: 'Encounter not found' }));
                return;
              }
              const ackAt = new Date().toISOString();
              const ackBy = String(parsed.acknowledgedBy || 'ED Physician');
              existing.acknowledgedAt = ackAt;
              existing.acknowledgedBy = ackBy;
              auditLog.push({ at: ackAt, action: 'ED_ACK', encounterId: encId, actor: ackBy });
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: true, encounterId: encId, acknowledgedAt: ackAt }));
              return;
            }

            if (
              !parsed.handoverId ||
              !parsed.encounterId ||
              !parsed.encryptedEnvelope ||
              !parsed.payloadSha256
            ) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Missing required encrypted handover fields.' }));
              return;
            }

            const nowIso = new Date().toISOString();
            const encId = String(parsed.encounterId);
            envelopes.set(encId, {
              handoverId: String(parsed.handoverId),
              patientId: String(parsed.patientId || ''),
              encounterId: encId,
              encryptedEnvelope: String(parsed.encryptedEnvelope),
              payloadSha256: String(parsed.payloadSha256),
              submittedAt: String(parsed.submittedAt || nowIso),
              hlcTimestamp: String(parsed.hlcTimestamp || ''),
              receivedAt: nowIso,
            });
            auditLog.push({
              at: nowIso,
              action: 'ENVELOPE_STORED',
              encounterId: encId,
              actor: String(parsed.paramedicId || 'PARAMEDIC'),
            });

            res.statusCode = 202;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                ok: true,
                handoverId: parsed.handoverId,
                encounterId: encId,
                receivedAt: nowIso,
              })
            );
          } catch {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Invalid JSON payload' }));
          }
        });
        return;
      }

      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Method not allowed' }));
    });
  };

  return {
    name: 'f2r-handover-api-middleware',
    configureServer(server) {
      attachRoutes(server.middlewares);
    },
    configurePreviewServer(server) {
      attachRoutes(server.middlewares);
    },
  };
}

function medasrChunksPlugin(): Plugin {
  const mimeFor = (fileName: string) =>
    fileName.endsWith('.json')
      ? 'application/json; charset=utf-8'
      : 'application/octet-stream';

  return {
    name: 'f2r-medasr-chunks',
    configureServer(server) {
      server.middlewares.use(MEDASR_PUBLIC_BASE_PATH, (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        const rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '');
        if (!rel || rel.includes('..') || rel.includes('/') || rel.includes('\\')) {
          res.statusCode = 404;
          res.end('Not found');
          return;
        }
        const target = path.join(MEDASR_CHUNKS_CACHE_DIR, rel);
        if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
          res.statusCode = 404;
          res.end('MedASR local chunk cache not present; using dev fallback.');
          return;
        }
        const stat = fs.statSync(target);
        res.statusCode = 200;
        res.setHeader('Content-Type', mimeFor(rel));
        res.setHeader('Content-Length', String(stat.size));
        res.setHeader('Cache-Control', rel.endsWith('.bin') ? 'public, max-age=31536000, immutable' : 'no-cache');
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        fs.createReadStream(target).pipe(res);
      });
    },
    buildStart() {
      const manifestPath = path.join(MEDASR_CHUNKS_CACHE_DIR, 'manifest.json');
      if (!fs.existsSync(manifestPath)) {
        execFileSync(
          process.execPath,
          [path.resolve(PROJECT_ROOT, 'scripts/prepare-medasr-chunks.mjs')],
          { stdio: 'inherit' }
        );
      }
    },
    writeBundle(outputOptions) {
      const outDir = outputOptions.dir
        ? path.resolve(outputOptions.dir)
        : path.resolve(PROJECT_ROOT, 'dist');
      const manifestPath = path.join(MEDASR_CHUNKS_CACHE_DIR, 'manifest.json');
      if (!fs.existsSync(manifestPath)) {
        throw new Error(
          `MedASR chunk manifest missing at ${manifestPath}. Run scripts/prepare-medasr-chunks.mjs first.`
        );
      }

      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
        chunks?: Array<{ file: string; bytes: number }>;
      };
      if (!Array.isArray(manifest.chunks) || manifest.chunks.length === 0) {
        throw new Error('Invalid MedASR chunk manifest.');
      }

      const targetDir = path.join(outDir, 'models', 'medasr-780221e4');
      fs.mkdirSync(targetDir, { recursive: true });
      fs.copyFileSync(manifestPath, path.join(targetDir, 'manifest.json'));

      for (const chunk of manifest.chunks) {
        const srcChunk = path.join(MEDASR_CHUNKS_CACHE_DIR, chunk.file);
        if (!fs.existsSync(srcChunk)) {
          throw new Error(`Missing MedASR chunk file: ${srcChunk}`);
        }
        const stat = fs.statSync(srcChunk);
        if (stat.size > MEDASR_MAX_CHUNK_BYTES) {
          throw new Error(
            `MedASR chunk ${chunk.file} exceeds 20 MiB (${stat.size} bytes).`
          );
        }
        fs.copyFileSync(srcChunk, path.join(targetDir, chunk.file));
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    noiseSuppressionAudioWorkletVitePlugin(),
    f2rHandoverApiMiddleware(),
    medasrChunksPlugin(),
    excludeOversizedOrtWasm(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'pwa-icon.svg', 'pwa-192x192.png', 'pwa-512x512.png'],
      manifest: {
        name: 'F2R – Field-to-Record',
        short_name: 'F2R',
        description: 'Offline paramedic voice-to-record medication logger with cryptographic audit trail',
        theme_color: '#0E7C86',
        background_color: '#F7FAFC',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        globIgnores: ['**/ort-wasm*.wasm', '**/*.onnx', '**/deepfilternet*', '**/noiseSuppression*', '**/models/**'],
        runtimeCaching: [
          {
            urlPattern:
              /\/assets\/(?:deepfilternet|noiseSuppression|df_bg|DeepFilterNet3)[^/]*\.(?:js|wasm|gz)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'f2r-deepfilternet-v1',
              expiration: {
                maxEntries: 8,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern:
              /^https:\/\/cdn\.jsdelivr\.net\/npm\/(?:onnxruntime-web|@xenova\/transformers|@huggingface\/transformers)@.*\/dist\/.*\.(?:wasm|mjs|js)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'f2r-onnx-wasm-runtime-v1',
              expiration: {
                maxEntries: 12,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  preview: {
    allowedHosts: true,
    host: true,
    port: 4173,
  },
  server: {
    allowedHosts: true,
  },
  worker: {
    format: 'es',
    plugins: () => [excludeOversizedOrtWasm()],
  },
});
