import { sha256 } from './chain';
import {
  acknowledgeIncomingEncounterInED,
  getDB,
  upsertHospitalIncomingEncounter,
} from './db';
import {
  decodeEncryptedHandoverQRPayload,
  encodeEncryptedHandoverQRPayload,
} from './qrHandover';
import type {
  InternetQueueItem,
  RadioPriority,
  UnifiedClinicalHandoverRecord,
} from './types';

const INTERNET_CHANNEL_NAME = 'f2r_internet_handover_channel';
const DEFAULT_MAX_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 2000;
const AUTH_BEARER_TOKEN = 'f2r-ems-local-authenticated-session';

let simulatedOnlineOverride: boolean | null = null;
const internetListeners = new Set<(item: InternetQueueItem) => void>();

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

  const { encryptedPayload } = await encodeEncryptedHandoverQRPayload(handover);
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

async function tryHttpPostEncryptedEnvelope(item: InternetQueueItem, handover: UnifiedClinicalHandoverRecord): Promise<boolean> {
  if (typeof fetch !== 'function' || typeof window === 'undefined') {
    return false;
  }
  // Skip relative HTTP fetch inside test/jsdom without Vite middleware
  if (window.location.origin === 'null' || window.location.protocol === 'file:') {
    return false;
  }
  try {
    const resp = await fetch('/api/handover', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${AUTH_BEARER_TOKEN}`,
      },
      body: JSON.stringify({
        handoverId: item.handoverId,
        patientId: item.patientId,
        encounterId: item.encounterId,
        encryptedEnvelope: item.encryptedEnvelope,
        payloadSha256: item.payloadSha256,
        submittedAt: handover.submittedAt || handover.updatedAt,
        hlcTimestamp: handover.hlcTimestamp,
        paramedicId: handover.clinicalProfile.paramedicDetails.paramedicId || 'PM-001',
      }),
    });
    return resp.ok;
  } catch {
    return false;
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
    const verifiedDecoded = await decodeEncryptedHandoverQRPayload(item.encryptedEnvelope);
    if (!verifiedDecoded) {
      throw new Error('Encrypted handover envelope failed local integrity check.');
    }

    // Attempt authenticated HTTP API post (if Vite server middleware is running)
    await tryHttpPostEncryptedEnvelope(transmitting, handover);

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
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${AUTH_BEARER_TOKEN}`,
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
