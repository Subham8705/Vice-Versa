import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { VitePWA } from 'vite-plugin-pwa';
import {
  F2RAuthBackend,
  parseCookies,
  SESSION_COOKIE_NAME,
  type AccountStatus,
} from './server/authServer.js';
import { noiseSuppressionAudioWorkletVitePlugin } from '@workadventure/noise-suppression/vite';

const CLOUDFLARE_MAX_ASSET_BYTES = 24 * 1024 * 1024; // Strictly under Cloudflare Pages 25 MiB limit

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
  const backend = new F2RAuthBackend();
  if (process.env.NODE_ENV !== 'production' && !process.env.F2R_ADMIN_KEY) {
    console.info(`[F2R Auth] Admin provisioning key (dev): ${backend.getAdminKey()}`);
  }

  const readJsonBody = (req: {
    on: (event: string, cb: (chunk: Buffer) => void) => void;
  }): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk.toString('utf8');
      });
      req.on('end', () => {
        try {
          resolve(JSON.parse(raw || '{}') as Record<string, unknown>);
        } catch (err) {
          reject(err);
        }
      });
    });

  const sendJson = (
    res: {
      statusCode: number;
      setHeader: (k: string, v: string | string[]) => void;
      end: (body?: string) => void;
    },
    statusCode: number,
    payload: unknown
  ) => {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(payload));
  };

  const buildCookieHeader = (
    reqHeaders: Record<string, string | string[] | undefined>,
    token: string,
    maxAgeSec?: number
  ): string => {
    const isHttps =
      reqHeaders['x-forwarded-proto'] === 'https' ||
      String(reqHeaders.origin || '').startsWith('https://');
    const parts = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      'HttpOnly',
      'SameSite=Lax',
      'Path=/',
    ];
    if (typeof maxAgeSec === 'number') {
      parts.push(`Max-Age=${maxAgeSec}`);
    }
    if (isHttps) {
      parts.push('Secure');
    }
    return parts.join('; ');
  };

  const attachRoutes = (middlewares: {
    use: (
      path: string,
      handler: (
        req: {
          method?: string;
          url?: string;
          headers: Record<string, string | string[] | undefined>;
          socket?: { remoteAddress?: string };
          on: (event: string, cb: (chunk: Buffer) => void) => void;
        },
        res: {
          statusCode: number;
          setHeader: (k: string, v: string | string[]) => void;
          end: (body?: string) => void;
        }
      ) => void
    ) => void;
  }) => {
    // 1. Auth Routes (/api/auth/*)
    middlewares.use('/api/auth', async (req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      const cookies = parseCookies(req.headers.cookie);
      const sessionToken = cookies[SESSION_COOKIE_NAME];

      if (req.method === 'GET' && reqPath === '/me') {
        const auth = backend.authenticateSession(sessionToken);
        if (!auth.ok) {
          sendJson(res, auth.statusCode, { error: auth.error });
          return;
        }
        sendJson(res, 200, {
          user: auth.user,
          agencyKeyBase64Url: backend.getOrCreateOrganisationKeyBase64Url(auth.user.organisationId),
          session: {
            sessionId: auth.session.sessionId,
            expiresAt: auth.session.expiresAt,
            idleExpiresAt: auth.session.idleExpiresAt,
          },
        });
        return;
      }

      if (req.method === 'GET' && reqPath === '/agency-key') {
        const resKey = backend.getAgencyKeyForSession(sessionToken);
        if (!resKey.ok) {
          sendJson(res, resKey.statusCode, { error: resKey.error });
          return;
        }
        sendJson(res, 200, {
          organisationId: resKey.organisationId,
          agencyKeyBase64Url: resKey.agencyKeyBase64Url,
        });
        return;
      }

      if (req.method === 'POST' && reqPath === '/register') {
        try {
          const body = await readJsonBody(req);
          const user = backend.registerAccount({
            fullName: String(body.fullName || ''),
            email: String(body.email || ''),
            password: String(body.password || ''),
            role: body.role === 'ED' ? 'ED' : 'PARAMEDIC',
            organisationId: String(body.organisationId || 'ORG-METRO-ED'),
            staffId: String(body.staffId || ''),
          });
          sendJson(res, 201, { user });
        } catch (err) {
          sendJson(res, 400, {
            error: err instanceof Error ? err.message : 'Unable to register account.',
          });
        }
        return;
      }

      if (req.method === 'POST' && reqPath === '/login') {
        try {
          const body = await readJsonBody(req);
          const result = backend.login({
            email: String(body.email || ''),
            password: String(body.password || ''),
            ip: req.socket?.remoteAddress || 'local',
            deviceLabel: String(body.deviceLabel || req.headers['user-agent'] || 'Browser').slice(0, 80),
          });
          if (!result.ok) {
            sendJson(res, result.statusCode, { error: result.error });
            return;
          }
          res.setHeader(
            'Set-Cookie',
            buildCookieHeader(req.headers, result.sessionToken, 12 * 60 * 60)
          );
          sendJson(res, 200, {
            user: result.user,
            agencyKeyBase64Url: backend.getOrCreateOrganisationKeyBase64Url(result.user.organisationId),
            session: {
              sessionId: result.session.sessionId,
              expiresAt: result.session.expiresAt,
              idleExpiresAt: result.session.idleExpiresAt,
            },
          });
        } catch {
          sendJson(res, 400, { error: 'Invalid JSON request.' });
        }
        return;
      }

      if (req.method === 'POST' && reqPath === '/logout') {
        backend.logout(sessionToken);
        res.setHeader('Set-Cookie', buildCookieHeader(req.headers, '', 0));
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === 'POST' && reqPath === '/refresh') {
        const auth = backend.authenticateSession(sessionToken);
        if (!auth.ok) {
          sendJson(res, auth.statusCode, { error: auth.error });
          return;
        }
        sendJson(res, 200, {
          user: auth.user,
          agencyKeyBase64Url: backend.getOrCreateOrganisationKeyBase64Url(auth.user.organisationId),
          session: {
            sessionId: auth.session.sessionId,
            expiresAt: auth.session.expiresAt,
            idleExpiresAt: auth.session.idleExpiresAt,
          },
        });
        return;
      }

      if (req.method === 'POST' && reqPath === '/forgot-password') {
        try {
          const body = await readJsonBody(req);
          const resp = backend.requestPasswordReset(String(body.email || ''));
          sendJson(res, 200, {
            ok: true,
            message: 'If an active account matches that email, a reset token has been issued.',
            ...(resp.resetToken ? { devResetToken: resp.resetToken } : {}),
          });
        } catch {
          sendJson(res, 400, { error: 'Invalid JSON request.' });
        }
        return;
      }

      if (req.method === 'POST' && reqPath === '/reset-password') {
        try {
          const body = await readJsonBody(req);
          const resp = backend.completePasswordReset({
            token: String(body.token || ''),
            newPassword: String(body.newPassword || ''),
          });
          if (!resp.ok) {
            sendJson(res, resp.statusCode, { error: resp.error });
            return;
          }
          sendJson(res, 200, { ok: true, message: 'Password updated. Please sign in.' });
        } catch {
          sendJson(res, 400, { error: 'Invalid JSON request.' });
        }
        return;
      }

      sendJson(res, 404, { error: 'Auth endpoint not found.' });
    });

    // 2. Administrator Provisioning Routes (/api/admin/*)
    middlewares.use('/api/admin', async (req, res) => {
      if (!backend.verifyAdminKey(req.headers['x-f2r-admin-key'])) {
        sendJson(res, 403, { error: 'Forbidden: valid administrator key required.' });
        return;
      }
      const reqPath = (req.url || '/').split('?')[0];

      if (req.method === 'POST' && reqPath === '/verify') {
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === 'GET' && reqPath === '/devices') {
        sendJson(res, 200, { devices: backend.listEnrolledDevices() });
        return;
      }

      if (req.method === 'POST' && reqPath === '/devices/enroll') {
        try {
          const body = await readJsonBody(req);
          const deviceId = String(body.deviceId || '').trim();
          const fp = String(body.fingerprint || '').trim();
          if (!deviceId || !fp) {
            sendJson(res, 400, { error: 'deviceId and non-secret fingerprint are required.' });
            return;
          }
          const device = backend.enrollDeviceByAdmin({
            deviceId,
            role: body.role === 'ED' ? 'ED' : 'PARAMEDIC',
            organisationId: String(body.organisationId || 'ORG-METRO-ED'),
            label: body.label ? String(body.label) : undefined,
            fingerprint: fp,
            keyVersion: typeof body.keyVersion === 'number' ? body.keyVersion : 1,
          });
          sendJson(res, 201, { ok: true, device });
        } catch {
          sendJson(res, 400, { error: 'Invalid JSON request.' });
        }
        return;
      }

      const revokeMatch = /^\/devices\/([^/]+)\/revoke$/.exec(reqPath);
      if (revokeMatch && req.method === 'POST') {
        const devId = decodeURIComponent(revokeMatch[1]);
        const updated = backend.revokeDeviceByAdmin(devId);
        if (!updated) {
          sendJson(res, 404, { error: 'Device not found.' });
          return;
        }
        sendJson(res, 200, { ok: true, device: updated });
        return;
      }

      if (req.method === 'POST' && reqPath === '/key-fingerprint') {
        try {
          const body = await readJsonBody(req);
          const fp = String(body.fingerprint || '').trim();
          if (!fp) {
            sendJson(res, 400, { error: 'Non-secret key fingerprint is required.' });
            return;
          }
          const entry = backend.setAgencyKeyFingerprint({
            organisationId: String(body.organisationId || 'ORG-METRO-ED'),
            fingerprint: fp,
            keyVersion: typeof body.keyVersion === 'number' ? body.keyVersion : 1,
          });
          sendJson(res, 200, { ok: true, ...entry });
        } catch {
          sendJson(res, 400, { error: 'Invalid JSON request.' });
        }
        return;
      }

      if (req.method === 'POST' && reqPath === '/users') {
        try {
          const body = await readJsonBody(req);
          const user = backend.createUserByAdmin({
            fullName: String(body.fullName || ''),
            email: String(body.email || ''),
            password: String(body.password || ''),
            role: body.role === 'ED' ? 'ED' : 'PARAMEDIC',
            organisationId: String(body.organisationId || 'ORG-METRO-ED'),
            staffId: String(body.staffId || ''),
            status: (body.status as AccountStatus) || 'Active',
          });
          sendJson(res, 201, { user });
        } catch (err) {
          sendJson(res, 400, {
            error: err instanceof Error ? err.message : 'Unable to create user.',
          });
        }
        return;
      }

      const statusMatch = /^\/users\/([^/]+)\/status$/.exec(reqPath);
      if (req.method === 'PATCH' && statusMatch) {
        try {
          const body = await readJsonBody(req);
          const user = backend.updateUserStatusByAdmin(
            decodeURIComponent(statusMatch[1]),
            body.status as AccountStatus
          );
          sendJson(res, 200, { user });
        } catch (err) {
          sendJson(res, 400, {
            error: err instanceof Error ? err.message : 'Unable to update status.',
          });
        }
        return;
      }

      const resetMatch = /^\/users\/([^/]+)\/reset-token$/.exec(reqPath);
      if (req.method === 'POST' && resetMatch) {
        try {
          const resetToken = backend.issuePasswordResetByAdmin(decodeURIComponent(resetMatch[1]));
          sendJson(res, 200, { resetToken });
        } catch (err) {
          sendJson(res, 404, {
            error: err instanceof Error ? err.message : 'User not found.',
          });
        }
        return;
      }

      if (req.method === 'GET' && reqPath === '/audit') {
        sendJson(res, 200, { items: backend.getAuditLogs() });
        return;
      }

      sendJson(res, 404, { error: 'Admin endpoint not found.' });
    });

    // 3. Role-Protected Handover Routes (/api/handover/*)
    middlewares.use('/api/handover', async (req, res) => {
      const cookies = parseCookies(req.headers.cookie);
      const sessionToken = cookies[SESSION_COOKIE_NAME];
      const reqPath = (req.url || '/').split('?')[0];

      if (req.method === 'GET' && reqPath === '/device-status') {
        const auth = backend.authenticateSession(sessionToken);
        if (!auth.ok) {
          sendJson(res, auth.statusCode, { error: auth.error });
          return;
        }
        const rawUrl = new URL(req.url || '/', 'http://localhost');
        const deviceId = rawUrl.searchParams.get('deviceId') || '';
        sendJson(res, 200, backend.getDeviceEnrollmentStatus(deviceId));
        return;
      }

      if (req.method === 'GET' && reqPath === '/key-status') {
        const result = backend.getAgencyKeyStatus(sessionToken);
        if (!result.ok) {
          sendJson(res, result.statusCode, { error: result.error });
          return;
        }
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'GET' && reqPath === '/pending') {
        const result = backend.getPendingHandoversForED(sessionToken);
        if (!result.ok) {
          sendJson(res, result.statusCode, { error: result.error });
          return;
        }
        sendJson(res, 200, { items: result.items });
        return;
      }

      const statusMatch = /^\/([^/]+)\/status$/.exec(reqPath);
      if (statusMatch && req.method === 'GET') {
        const encId = decodeURIComponent(statusMatch[1]);
        const result = backend.getEncounterTransferStatusForParamedic({
          sessionToken,
          encounterId: encId,
        });
        if (!result.ok) {
          sendJson(res, result.statusCode, { error: result.error });
          return;
        }
        sendJson(res, 200, result);
        return;
      }

      const ackMatch = /^\/([^/]+)\/(ack|reconcile)$/.exec(reqPath);
      if (ackMatch && req.method === 'POST') {
        const encId = decodeURIComponent(ackMatch[1]);
        const action = ackMatch[2] as 'ack' | 'reconcile';
        const result = backend.acknowledgeOrReconcileByED({
          sessionToken,
          encounterId: encId,
          action,
        });
        if (!result.ok) {
          sendJson(res, result.statusCode, { error: result.error });
          return;
        }
        sendJson(res, 200, { ok: true, envelope: result.envelope });
        return;
      }

      if (req.method === 'POST') {
        try {
          const parsed = await readJsonBody(req);
          if (
            !parsed.handoverId ||
            !parsed.encounterId ||
            !parsed.encryptedEnvelope ||
            !parsed.payloadSha256
          ) {
            sendJson(res, 400, { error: 'Missing required encrypted handover fields.' });
            return;
          }
          const result = backend.submitHandoverEnvelope({
            sessionToken,
            handoverId: String(parsed.handoverId),
            patientId: String(parsed.patientId || ''),
            encounterId: String(parsed.encounterId),
            encryptedEnvelope: String(parsed.encryptedEnvelope),
            payloadSha256: String(parsed.payloadSha256),
            submittedAt: parsed.submittedAt ? String(parsed.submittedAt) : undefined,
            hlcTimestamp: parsed.hlcTimestamp ? String(parsed.hlcTimestamp) : undefined,
          });
          if (!result.ok) {
            sendJson(res, result.statusCode, { error: result.error });
            return;
          }
          sendJson(res, 202, {
            ok: true,
            handoverId: result.envelope.handoverId,
            encounterId: result.envelope.encounterId,
            receivedAt: result.envelope.receivedAt,
          });
        } catch {
          sendJson(res, 400, { error: 'Invalid JSON payload' });
        }
        return;
      }

      sendJson(res, 405, { error: 'Method not allowed' });
    });

    // 4. Role-Protected Cross-Device Simulated Radio Relay (/api/radio/*)
    middlewares.use('/api/radio', async (req, res) => {
      const cookies = parseCookies(req.headers.cookie);
      const sessionToken = cookies[SESSION_COOKIE_NAME];
      const reqPath = (req.url || '/').split('?')[0];

      if (req.method === 'GET' && reqPath === '/device-status') {
        const auth = backend.authenticateSession(sessionToken);
        if (!auth.ok) {
          sendJson(res, auth.statusCode, { error: auth.error });
          return;
        }
        const rawUrl = new URL(req.url || '/', 'http://localhost');
        const deviceId = rawUrl.searchParams.get('deviceId') || '';
        sendJson(res, 200, backend.getDeviceEnrollmentStatus(deviceId));
        return;
      }

      if (req.method === 'GET' && reqPath === '/key-status') {
        const result = backend.getAgencyKeyStatus(sessionToken);
        if (!result.ok) {
          sendJson(res, result.statusCode, { error: result.error });
          return;
        }
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'GET' && reqPath === '/pending') {
        const result = backend.getPendingRadioAlertsForED(sessionToken);
        if (!result.ok) {
          sendJson(res, result.statusCode, { error: result.error });
          return;
        }
        sendJson(res, 200, { items: result.items });
        return;
      }

      const ackMatch = /^\/([^/]+)\/ack$/.exec(reqPath);
      if (ackMatch && req.method === 'POST') {
        const encId = decodeURIComponent(ackMatch[1]);
        const result = backend.acknowledgeRadioAlertByED({
          sessionToken,
          encounterId: encId,
        });
        if (!result.ok) {
          sendJson(res, result.statusCode, { error: result.error });
          return;
        }
        sendJson(res, 200, { ok: true, alertRecord: result.alertRecord });
        return;
      }

      if (req.method === 'POST' && reqPath === '/alert') {
        try {
          const parsed = await readJsonBody(req);
          const result = backend.submitRadioAlert({
            sessionToken,
            alert: (parsed.alert as Record<string, unknown>) || {},
            payloadBytes: Number(parsed.payloadBytes || 0),
          });
          if (!result.ok) {
            sendJson(res, result.statusCode, { error: result.error });
            return;
          }
          sendJson(res, 202, {
            ok: true,
            messageId: result.alertRecord.messageId,
            encounterId: result.alertRecord.encounterId,
            duplicate: Boolean(result.duplicate),
          });
        } catch {
          sendJson(res, 400, { error: 'Invalid JSON payload' });
        }
        return;
      }

      sendJson(res, 405, { error: 'Method not allowed' });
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

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    ...(mode === 'https' || process.env.F2R_HTTPS === '1' ? [basicSsl()] : []),
    react(),
    noiseSuppressionAudioWorkletVitePlugin(),
    f2rHandoverApiMiddleware(),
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
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        globIgnores: ['**/ort-wasm*.wasm', '**/kws*.wasm', '**/*.onnx', '**/deepfilternet*', '**/noiseSuppression*'],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/kws[^/]*\.wasm$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'f2r-kws-wasm-v1',
              expiration: {
                maxEntries: 4,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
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
  optimizeDeps: {
    exclude: ['@sherpaw/kws'],
  },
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
}));
