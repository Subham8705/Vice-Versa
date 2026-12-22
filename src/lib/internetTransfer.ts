import { sha256 } from './chain';
import {
  buildApiHeaders,
  markLegacyApiUnauthorized,
  shouldSkipLegacyApiPolling,
} from './apiAuthGuard';
import {
  acknowledgeIncomingEncounterInED,
  getDB,
  upsertHospitalIncomingEncounter,
} from './db';
import {
  decodeEncryptedFullInternetHandover,
  encodeEncryptedFullInternetHandover,
} from './qrHandover';
import type {
  InternetQueueItem,
  RadioPriority,
  UnifiedClinicalHandoverRecord,
} from './types';

const INTERNET_CHANNEL_NAME = 'f2r_internet_handover_channel';
const DEFAULT_MAX_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 2000;

let simulatedOnlineOverride: boolean | null = null;
const internetListeners = new Set<(item: InternetQueueItem) => void>();

export interface InternetTransferDiagnostics {
  lastUploadStatus: number | null;
  lastRetrievalStatus: number | null;
  lastTransferError: string | null;
  lastDecryptionError: string | null;
  lastEncounterId: string | null;
  backendReachable: boolean | null;
}

const diagnosticsState: InternetTransferDiagnostics = {
  lastUploadStatus: null,
  lastRetrievalStatus: null,
  lastTransferError: null,
  lastDecryptionError: null,
  lastEncounterId: null,
  backendReachable: null,
};

export function getInternetTransferDiagnostics(): InternetTransferDiagnostics {
  return { ...diagnosticsState };
}

let bc: BroadcastChannel | null = null;
if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
  try {
    bc = new BroadcastChannel(INTERNET_CHANNEL_NAME);
  } catch {
    bc = null;
  }
}

export function setInternetSimulatedOnline(online: boolean | null): void {
  simulatedOnlineOverride = online;
}

export function isInternetAvailable(): boolean {
  if (simulatedOnlineOverride !== null) return simulatedOnlineOverride;
  if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    return navigator.onLine;
  }
  return true;
}

export function getInternetSimulatedOverride(): boolean | null {
  return simulatedOnlineOverride;
}

export function subscribeInternetQueueUpdates(
  cb: (item: InternetQueueItem) => void
): () => void {
  internetListeners.add(cb);
  return () => {
    internetListeners.delete(cb);
  };
}

function notifyQueueListeners(item: InternetQueueItem): void {
  internetListeners.forEach((fn) => fn(item));
}

function derivePriorityFromHandover(handover: UnifiedClinicalHandoverRecord): RadioPriority {
  const cc = (handover.clinicalProfile.emergency.chiefComplaint || '').toLowerCase();
  const et = (handover.clinicalProfile.emergency.emergencyType || '').toLowerCase();
  const v = handover.clinicalProfile.vitals[0];
  if (
    cc.includes('cardiac') ||
    cc.includes('arrest') ||
    et.includes('trauma') ||
    (v?.spo2 !== null && v?.spo2 !== undefined && v.spo2 < 90) ||
    (v?.gcs !== null && v?.gcs !== undefined && v.gcs <= 8)
  ) {
    return 'CRITICAL';
  }
  if (cc.includes('chest') || cc.includes('stroke') || cc.includes('seizure')) {
    return 'URGENT';
  }
  return 'PRIORITY';
}

/**
 * Encrypts the complete handover record locally (AES-256-GCM + DEFLATE) and
 * persists it in IndexedDB's `internetQueue` (deduplicated by `handoverId`).
 * Never exposes encryption keys in API requests or URLs.
 */
export async function enqueueInternetHandover(
  handover: UnifiedClinicalHandoverRecord
): Promise<InternetQueueItem> {
  const db = getDB();
  const existing = await db.internetQueue.get(handover.handoverId);
  if (existing && existing.status === 'DELIVERED') {
    return existing;
  }

  const encryptedPayload = await encodeEncryptedFullInternetHandover(handover);
  const payloadSha256 = await sha256(encryptedPayload);
  const nowIso = new Date().toISOString();

  const item: InternetQueueItem = {
    handoverId: handover.handoverId,
    patientId: handover.patientId,
    encounterId: handover.encounterId,
    encryptedEnvelope: encryptedPayload,
    payloadSha256,
    status: 'QUEUED',
    attempts: existing?.attempts ?? 0,
    maxAttempts: DEFAULT_MAX_ATTEMPTS,
    nextRetryAt: Date.now(),
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  await db.internetQueue.put(item);
  notifyQueueListeners(item);
  return item;
}

async function tryHttpPostEncryptedEnvelope(
  item: InternetQueueItem,
  handover: UnifiedClinicalHandoverRecord
): Promise<{ ok: boolean; status?: number; error?: string; skippedLocalTest?: boolean }> {
  if (typeof fetch !== 'function' || typeof window === 'undefined') {
    return { ok: false, skippedLocalTest: true };
  }
  // Skip relative HTTP fetch inside test/jsdom without Vite middleware
  if (window.location.origin === 'null' || window.location.protocol === 'file:') {
    return { ok: false, skippedLocalTest: true };
  }
  try {
    const resp = await fetch('/api/handover', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        handoverId: item.handoverId,
        patientId: item.patientId,
        encounterId: item.encounterId,
        encryptedEnvelope: item.encryptedEnvelope,
        payloadSha256: item.payloadSha256,
        submittedAt: handover.submittedAt || handover.updatedAt,
        hlcTimestamp: handover.hlcTimestamp,
      }),
    });
    diagnosticsState.lastUploadStatus = resp.status;
    diagnosticsState.lastEncounterId = item.encounterId;
    diagnosticsState.backendReachable = true;
    if (resp.ok) {
      diagnosticsState.lastTransferError = null;
      console.info('[F2R Handover] Internet upload accepted by server:', {
        handoverId: item.handoverId,
        encounterId: item.encounterId,
        status: resp.status,
      });
      return { ok: true, status: resp.status };
    }
    console.warn('[F2R Handover] Server rejected Internet upload:', {
      handoverId: item.handoverId,
      encounterId: item.encounterId,
      status: resp.status,
    });
    if (resp.status === 401 || resp.status === 403) {
      diagnosticsState.lastTransferError = 'Authentication expired. Please log in again.';
      return {
        ok: false,
        status: resp.status,
        error: 'Authentication expired. Please log in again.',
      };
    }
    diagnosticsState.lastTransferError = `Server returned HTTP ${resp.status}.`;
    return {
      ok: false,
      status: resp.status,
      error: 'Patient record could not be uploaded.',
    };
  } catch (err) {
    diagnosticsState.backendReachable = false;
    diagnosticsState.lastEncounterId = item.encounterId;
    diagnosticsState.lastTransferError = err instanceof Error ? err.message : 'Network error';
    console.warn('[F2R Handover] Internet upload network error:', {
      handoverId: item.handoverId,
      encounterId: item.encounterId,
      error: err instanceof Error ? err.message : 'Network error',
    });
    return { ok: false, error: 'Cannot connect to the handover server.' };
  }
}

/**
 * Attempts to transmit a queued encrypted handover over the Internet channel.
 * Marks status as `TRANSMITTING` (awaiting ED acknowledgement), NEVER `DELIVERED`
 * until the hospital explicitly acknowledges receipt.
 */
export async function transmitInternetQueueItem(
  handover: UnifiedClinicalHandoverRecord
): Promise<InternetQueueItem> {
  const db = getDB();
  let item = await enqueueInternetHandover(handover);
  if (item.status === 'DELIVERED') {
    return item;
  }

  if (!isInternetAvailable()) {
    const queued: InternetQueueItem = {
      ...item,
      status: 'QUEUED',
      updatedAt: new Date().toISOString(),
      lastError: 'Internet unavailable — queued in IndexedDB for automatic retry.',
    };
    await db.internetQueue.put(queued);
    notifyQueueListeners(queued);
    return queued;
  }

  const nowMs = Date.now();
  const nextAttempt = item.attempts + 1;
  const transmitting: InternetQueueItem = {
    ...item,
    status: 'TRANSMITTING',
    attempts: nextAttempt,
    updatedAt: new Date(nowMs).toISOString(),
  };
  await db.internetQueue.put(transmitting);
  notifyQueueListeners(transmitting);

  try {
    // Verify decryption & integrity before dispatching to ED
    const verifiedDecoded = await decodeEncryptedFullInternetHandover(item.encryptedEnvelope);
    if (!verifiedDecoded) {
      throw new Error('Encrypted handover envelope failed local integrity check.');
    }

    // Attempt authenticated HTTP API post (if Vite server middleware is running)
    const postResult = await tryHttpPostEncryptedEnvelope(transmitting, handover);
    if (!postResult.ok && !postResult.skippedLocalTest) {
      throw new Error(postResult.error || 'Patient record could not be uploaded.');
    }

    // Deliver encrypted envelope to same-origin ED IndexedDB encounter hub (merging by encounterId)
    const v0 = handover.clinicalProfile.vitals[0];
    await upsertHospitalIncomingEncounter({
      encounterId: handover.encounterId,
      patientId: handover.patientId,
      patientRef: handover.patientId,
      receivedThrough: 'internet',
      priority: derivePriorityFromHandover(handover),
      essentialVitals: v0
        ? {
            bp:
              v0.bloodPressureSystolic !== null || v0.bloodPressureDiastolic !== null
                ? `${v0.bloodPressureSystolic ?? '--'}/${v0.bloodPressureDiastolic ?? '--'}`
                : undefined,
            hr: v0.heartRate ?? undefined,
            o2: v0.spo2 ?? undefined,
            gcs: v0.gcs ?? undefined,
          }
        : undefined,
      status: 'FULL_RECORD_RECEIVED',
      fullRecordHandover: handover,
      payloadIntegritySha256: item.payloadSha256,
      auditEvent: 'INTERNET_FULL_RECORD_RECEIVED',
      auditDetail: `Encrypted envelope (${item.payloadSha256.slice(0, 10)}) received; awaiting ED acknowledgement.`,
    });

    if (bc) {
      try {
        bc.postMessage({
          type: 'INTERNET_HANDOVER_RECEIVED',
          encounterId: handover.encounterId,
          handoverId: handover.handoverId,
        });
      } catch {
        // ignore cross-tab post errors
      }
    }

    // Remains TRANSMITTING until ED explicitly acknowledges receipt!
    item = {
      ...transmitting,
      lastError: undefined,
      updatedAt: new Date().toISOString(),
    };
    await db.internetQueue.put(item);
    notifyQueueListeners(item);
    return item;
  } catch (err) {
    const backoffMs = BASE_BACKOFF_MS * Math.pow(2, Math.min(nextAttempt, 5));
    const failed: InternetQueueItem = {
      ...transmitting,
      status: nextAttempt >= item.maxAttempts ? 'FAILED' : 'QUEUED',
      nextRetryAt: nowMs + backoffMs,
      updatedAt: new Date().toISOString(),
      lastError: err instanceof Error ? err.message : 'Internet handover transfer failed.',
    };
    await db.internetQueue.put(failed);
    notifyQueueListeners(failed);
    return failed;
  }
}

/**
 * Explicit Hospital ED acknowledgement of an Internet handover.
 * Only this transitions the Internet queue record to `DELIVERED`.
 */
export async function acknowledgeInternetHandover(
  encounterId: string,
  acknowledgedBy: string = 'ED Physician · Trauma Bay 1'
): Promise<InternetQueueItem | null> {
  const db = getDB();
  const rows = await db.internetQueue.where('encounterId').equals(encounterId).toArray();
  const target = rows[0];
  const nowIso = new Date().toISOString();

  await acknowledgeIncomingEncounterInED(encounterId, acknowledgedBy);

  if (typeof fetch === 'function' && typeof window !== 'undefined' && window.location.origin !== 'null') {
    fetch(`/api/handover/${encodeURIComponent(encounterId)}/ack`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ acknowledgedBy }),
    }).catch(() => undefined);
  }

  if (!target) return null;

  const delivered: InternetQueueItem = {
    ...target,
    status: 'DELIVERED',
    deliveredAt: target.deliveredAt || nowIso,
    acknowledgedBy,
    updatedAt: nowIso,
    lastError: undefined,
  };
  await db.internetQueue.put(delivered);
  notifyQueueListeners(delivered);
  return delivered;
}

/**
 * Processes all pending/queued Internet handover items when connectivity returns.
 */
export async function processInternetQueue(options?: { force?: boolean }): Promise<InternetQueueItem[]> {
  if (!isInternetAvailable()) return [];
  const db = getDB();
  const all = await db.internetQueue.toArray();
  const nowMs = Date.now();
  const due = all.filter(
    (q) =>
      (q.status === 'QUEUED' || (options?.force && q.status === 'FAILED')) &&
      (options?.force || q.nextRetryAt <= nowMs)
  );

  const results: InternetQueueItem[] = [];
  for (const item of due) {
    const handover = await db.handoverRecords.get(item.handoverId);
    if (!handover) continue;
    const res = await transmitInternetQueueItem(handover);
    results.push(res);
  }
  return results;
}

export async function getInternetQueueItems(): Promise<InternetQueueItem[]> {
  const db = getDB();
  const rows = await db.internetQueue.toArray();
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * Polls `/api/handover/pending` on the ED device, decrypts incoming encrypted envelopes
 * using the device's provisioned AES-256-GCM key, and imports them into ED IndexedDB.
 */
export async function syncPendingInternetHandoversForED(): Promise<number> {
  if (
    typeof fetch !== 'function' ||
    typeof window === 'undefined' ||
    window.location.origin === 'null' ||
    window.location.protocol === 'file:' ||
    shouldSkipLegacyApiPolling()
  ) {
    return 0;
  }

  try {
    const headers = await buildApiHeaders();
    const resp = await fetch('/api/handover/pending', {
      method: 'GET',
      credentials: 'include',
      headers,
    });
    diagnosticsState.lastRetrievalStatus = resp.status;
    diagnosticsState.backendReachable = true;
    if (resp.status === 401 || resp.status === 403) {
      markLegacyApiUnauthorized();
      diagnosticsState.lastTransferError = null;
      return 0;
    }
    if (!resp.ok) {
      diagnosticsState.lastTransferError = `ED pending fetch returned HTTP ${resp.status}.`;
      return 0;
    }

    const data = (await resp.json()) as {
      items?: Array<{
        handoverId: string;
        patientId: string;
        encounterId: string;
        encryptedEnvelope: string;
        payloadSha256: string;
        acknowledgedAt?: string;
        acknowledgedBy?: string;
        reconciledAt?: string;
        reconciledBy?: string;
      }>;
    };

    const items = data.items ?? [];
    const db = getDB();
    let importedCount = 0;

    for (const item of items) {
      const existing = await db.hospitalIncomingEncounters.get(item.encounterId);
      if (
        existing?.fullRecordHandover &&
        existing.payloadIntegritySha256 === item.payloadSha256 &&
        Boolean(existing.reconciled) === Boolean(item.reconciledAt) &&
        Boolean(existing.alertAcknowledged) === Boolean(item.acknowledgedAt)
      ) {
        continue;
      }

      try {
        diagnosticsState.lastEncounterId = item.encounterId;
        const decodedHandover = await decodeEncryptedFullInternetHandover(item.encryptedEnvelope);
        diagnosticsState.lastDecryptionError = null;

        const v0 = decodedHandover.clinicalProfile.vitals[0];
        await upsertHospitalIncomingEncounter({
          encounterId: item.encounterId,
          patientId: decodedHandover.patientId,
          patientRef: decodedHandover.patientId,
          receivedThrough: 'internet',
          priority: derivePriorityFromHandover(decodedHandover),
          essentialVitals: v0
            ? {
                bp:
                  v0.bloodPressureSystolic !== null || v0.bloodPressureDiastolic !== null
                    ? `${v0.bloodPressureSystolic ?? '--'}/${v0.bloodPressureDiastolic ?? '--'}`
                    : undefined,
                hr: v0.heartRate ?? undefined,
                o2: v0.spo2 ?? undefined,
                gcs: v0.gcs ?? undefined,
              }
            : undefined,
          status: item.reconciledAt
            ? 'RECONCILED'
            : item.acknowledgedAt
            ? 'ACCEPTED'
            : 'FULL_RECORD_RECEIVED',
          alertStatus: item.acknowledgedAt ? 'Acknowledged' : 'Received',
          fullRecordStatus: 'Received',
          decryptionVerified: true,
          fullRecordHandover: decodedHandover,
          payloadIntegritySha256: item.payloadSha256,
          auditEvent: 'INTERNET_CROSS_DEVICE_IMPORTED',
          auditDetail: `Imported & decrypted complete handover ${item.handoverId} from backend.`,
        });
        importedCount++;
        console.info('[F2R Handover] ED imported full record from backend:', {
          encounterId: item.encounterId,
          handoverId: item.handoverId,
        });
      } catch (err) {
        const rawErr =
          err instanceof Error
            ? err.message
            : 'Awaiting secure key provisioning: unable to decrypt incoming handover.';
        const clinicalErr =
          'This device is not authorized for secure handover. Please contact your system administrator.';
        diagnosticsState.lastEncounterId = item.encounterId;
        diagnosticsState.lastDecryptionError = rawErr;
        await upsertHospitalIncomingEncounter({
          encounterId: item.encounterId,
          patientId: item.patientId || item.encounterId,
          patientRef: item.patientId || item.encounterId,
          receivedThrough: 'internet',
          status: 'TRANSFER_FAILED',
          // Backend delivered the encrypted envelope; only decryption failed
          alertStatus: existing?.alertAcknowledged ? 'Acknowledged' : 'Received',
          fullRecordStatus: 'Failed',
          decryptionVerified: false,
          decryptionError: clinicalErr,
          payloadIntegritySha256: item.payloadSha256,
          auditEvent: 'INTERNET_DECRYPT_FAILED',
          auditDetail: rawErr,
        });
        console.warn('[F2R Handover] ED decryption failed for incoming envelope:', {
          encounterId: item.encounterId,
          error: rawErr,
        });
      }
    }

    return importedCount;
  } catch {
    return 0;
  }
}

/**
 * Notifies the backend when ED accepts & reconciles an encounter so the Paramedic device
 * sees Stage 6 & 7 (`ED Accepted`, `Reconciled`) across devices.
 */
export async function notifyServerEDReconcile(encounterId: string): Promise<void> {
  if (
    typeof fetch !== 'function' ||
    typeof window === 'undefined' ||
    window.location.origin === 'null' ||
    window.location.protocol === 'file:' ||
    shouldSkipLegacyApiPolling()
  ) {
    return;
  }
  try {
    const headers = await buildApiHeaders({ 'Content-Type': 'application/json' });
    const resp = await fetch(`/api/handover/${encodeURIComponent(encounterId)}/reconcile`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({}),
    });
    if (resp.status === 401 || resp.status === 403) {
      markLegacyApiUnauthorized();
      return;
    }
    if (resp.ok) {
      console.info('[F2R Handover] ED reconciliation synced to server:', { encounterId });
    }
  } catch {
    // ignore offline error
  }
}

/**
 * Polls `/api/handover/:encounterId/status` on the Paramedic device so ED acknowledgements
 * and reconciliations from another device update the Paramedic 7-stage tracker.
 */
export async function syncParamedicEncounterStatuses(encounterId: string): Promise<boolean> {
  if (
    !encounterId ||
    typeof fetch !== 'function' ||
    typeof window === 'undefined' ||
    window.location.origin === 'null' ||
    window.location.protocol === 'file:' ||
    shouldSkipLegacyApiPolling()
  ) {
    return false;
  }
  try {
    const headers = await buildApiHeaders();
    const resp = await fetch(`/api/handover/${encodeURIComponent(encounterId)}/status`, {
      method: 'GET',
      credentials: 'include',
      headers,
    });
    if (resp.status === 401 || resp.status === 403) {
      markLegacyApiUnauthorized();
      return false;
    }
    if (!resp.ok) return false;
    const st = (await resp.json()) as {
      internetReceived: boolean;
      internetAcked: boolean;
      internetAcknowledgedBy?: string;
      reconciled: boolean;
      reconciledBy?: string;
      radioReceived: boolean;
      radioAcked: boolean;
      radioAcknowledgedBy?: string;
    };

    const db = getDB();
    let changed = false;
    const nowIso = new Date().toISOString();

    if (st.internetAcked) {
      const qRows = await db.internetQueue.where('encounterId').equals(encounterId).toArray();
      for (const q of qRows) {
        if (q.status !== 'DELIVERED') {
          await db.internetQueue.put({
            ...q,
            status: 'DELIVERED',
            deliveredAt: q.deliveredAt || nowIso,
            acknowledgedBy: st.internetAcknowledgedBy || 'ED Physician',
            updatedAt: nowIso,
          });
          changed = true;
        }
      }
    }

    if (st.radioAcked) {
      const rRows = await db.radioQueue.where('encounterId').equals(encounterId).toArray();
      for (const r of rRows) {
        if (r.status !== 'ACKNOWLEDGED') {
          await db.radioQueue.put({
            ...r,
            status: 'ACKNOWLEDGED',
            acknowledgedAt: r.acknowledgedAt || nowIso,
            acknowledgedBy: st.radioAcknowledgedBy || 'ED Physician',
            updatedAt: nowIso,
          });
          changed = true;
        }
      }
    }

    const enc = await db.hospitalIncomingEncounters.get(encounterId);
    if (enc) {
      const nextAcked = Boolean(enc.alertAcknowledged || st.internetAcked || st.radioAcked);
      const nextAccepted = Boolean(enc.hospitalAccepted || st.reconciled || st.internetAcked);
      const nextReconciled = Boolean(enc.reconciled || st.reconciled);
      if (
        nextAcked !== Boolean(enc.alertAcknowledged) ||
        nextAccepted !== Boolean(enc.hospitalAccepted) ||
        nextReconciled !== Boolean(enc.reconciled)
      ) {
        await db.hospitalIncomingEncounters.put({
          ...enc,
          alertAcknowledged: nextAcked,
          hospitalAccepted: nextAccepted,
          reconciled: nextReconciled,
          status: nextReconciled
            ? 'RECONCILED'
            : nextAccepted
            ? 'ACCEPTED'
            : nextAcked
            ? 'AWAITING_FULL_RECORD'
            : enc.status,
          updatedAt: nowIso,
        });
        changed = true;
      }
    }

    return changed;
  } catch {
    return false;
  }
}
