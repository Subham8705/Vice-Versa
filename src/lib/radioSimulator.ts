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
import type {
  RadioCompactAlert,
  RadioPriority,
  RadioQueueItem,
  RadioSimulationConfig,
  UnifiedClinicalHandoverRecord,
} from './types';

export const RADIO_SIMULATOR_LABEL = 'SIMULATED RADIO — PROTOTYPE MODE';
const RADIO_BROADCAST_CHANNEL = 'f2r_radio_sim_channel';
const RADIO_ALERT_TTL_MS = 30 * 60 * 1000; // 30 minutes

export interface RadioConnectionStatus {
  connected: boolean;
  mode: 'simulated-broadcast-channel' | 'hardware-bridge';
  label: string;
  signalStrengthPct: number;
  distanceKm: 1 | 3 | 5;
}

/**
 * Hardware-ready Radio Transport abstraction.
 * Future physical integration (e.g., LoRa / VHF / ambulance radio data modem via WebSerial or gateway)
 * implements this exact interface without modifying HandoverManager or UI workflows.
 */
export interface IRadioTransport {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  sendAlert(
    alert: RadioCompactAlert
  ): Promise<{ delivered: boolean; acked: boolean; reason?: string }>;
  receiveMessage(handler: (alert: RadioCompactAlert) => void): () => void;
  getConnectionStatus(): RadioConnectionStatus;
}

let simConfig: RadioSimulationConfig = {
  radioEnabled: true,
  distanceKm: 3,
  signalStrengthPct: 78,
  transmissionDelayMs: 60,
  packetLossPct: 0,
  receiverUnavailable: false,
  ackEnabled: true,
};

let sequenceCounter = 0;
const seenRadioMessageIds = new Set<string>();
const inProcessRadioListeners = new Set<(alert: RadioCompactAlert) => void>();

let radioBc: BroadcastChannel | null = null;
if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
  try {
    radioBc = new BroadcastChannel(RADIO_BROADCAST_CHANNEL);
  } catch {
    radioBc = null;
  }
}

export function getRadioSimulationConfig(): RadioSimulationConfig {
  return { ...simConfig };
}

export function updateRadioSimulationConfig(
  patch: Partial<RadioSimulationConfig>
): RadioSimulationConfig {
  simConfig = { ...simConfig, ...patch };
  return { ...simConfig };
}

export function resetRadioSimulatorStateForTests(): void {
  sequenceCounter = 0;
  seenRadioMessageIds.clear();
  simConfig = {
    radioEnabled: true,
    distanceKm: 3,
    signalStrengthPct: 78,
    transmissionDelayMs: 0,
    packetLossPct: 0,
    receiverUnavailable: false,
    ackEnabled: true,
  };
}

function computeDistanceSignal(distanceKm: 1 | 3 | 5, configuredSignal: number): number {
  const cap = distanceKm === 1 ? 100 : distanceKm === 3 ? 85 : 65;
  return Math.min(cap, Math.max(0, configuredSignal));
}

export async function computeRadioAlertSignature(
  alertWithoutSig: Omit<RadioCompactAlert, 'sig'>
): Promise<string> {
  const canonical = JSON.stringify(alertWithoutSig);
  const full = await sha256(`f2r-radio-integrity:${canonical}`);
  return full.slice(0, 16);
}

export async function verifyRadioAlertIntegrity(
  alert: RadioCompactAlert,
  nowMs: number = Date.now()
): Promise<{ valid: boolean; reason?: string }> {
  if (!alert || alert.v !== 1 || !alert.mid || !alert.eid || !alert.sig) {
    return { valid: false, reason: 'Malformed radio alert packet.' };
  }
  if (alert.exp && new Date(alert.exp).getTime() <= nowMs) {
    return { valid: false, reason: 'Radio alert expired before delivery.' };
  }
  const { sig, ...rest } = alert;
  const expected = await computeRadioAlertSignature(rest);
  if (sig !== expected) {
    return { valid: false, reason: 'Radio alert integrity check failed.' };
  }
  return { valid: true };
}

/**
 * Builds a strictly compact, non-identifying emergency radio alert.
 * Excludes patient name, medical history, audio, clinical notes, PDFs, FHIR bundles, and encryption keys.
 */
export async function buildCompactRadioAlert(
  handover: UnifiedClinicalHandoverRecord,
  options?: { priority?: RadioPriority; eta?: string }
): Promise<{ alert: RadioCompactAlert; payloadBytes: number }> {
  const seq = ++sequenceCounter;
  const nowMs = Date.now();
  const ts = new Date(nowMs).toISOString();
  const exp = new Date(nowMs + RADIO_ALERT_TTL_MS).toISOString();

  // Pseudonymous non-identifying patient reference
  const pseudoHash = (await sha256(`${handover.patientId}:${handover.encounterId}`)).slice(0, 8).toUpperCase();
  const pid = `PSEUDO-${pseudoHash}`;

  const cc = (handover.clinicalProfile.emergency.chiefComplaint || '').toLowerCase();
  const et = (handover.clinicalProfile.emergency.emergencyType || '').toLowerCase();
  const v0 = handover.clinicalProfile.vitals[0];

  const derivedPriority: RadioPriority =
    options?.priority ||
    (cc.includes('cardiac') ||
    cc.includes('arrest') ||
    et.includes('trauma') ||
    (v0?.spo2 !== null && v0?.spo2 !== undefined && v0.spo2 < 90)
      ? 'CRITICAL'
      : cc.includes('chest') || cc.includes('stroke') || cc.includes('seizure')
      ? 'URGENT'
      : 'PRIORITY');

  const vs: RadioCompactAlert['vs'] = {};
  if (v0) {
    if (v0.bloodPressureSystolic !== null || v0.bloodPressureDiastolic !== null) {
      vs.bp = `${v0.bloodPressureSystolic ?? '--'}/${v0.bloodPressureDiastolic ?? '--'}`;
    }
    if (v0.heartRate !== null) vs.hr = v0.heartRate;
    if (v0.spo2 !== null) vs.o2 = v0.spo2;
    if (v0.gcs !== null) vs.gcs = v0.gcs;
  }

  const base: Omit<RadioCompactAlert, 'sig'> = {
    v: 1,
    mid: `RAD-${nowMs.toString(36).toUpperCase()}-${String(seq).padStart(3, '0')}`,
    pid,
    eid: handover.encounterId,
    pri: derivedPriority,
    ...(options?.eta ? { eta: options.eta } : {}),
    ...(Object.keys(vs).length > 0 ? { vs } : {}),
    ts,
    seq,
    exp,
  };

  const sig = await computeRadioAlertSignature(base);
  const alert: RadioCompactAlert = { ...base, sig };
  const serialized = JSON.stringify(alert);
  const payloadBytes = new TextEncoder().encode(serialized).length;

  return { alert, payloadBytes };
}

/**
 * Software-simulated BroadcastChannel radio transport for prototype testing.
 * Clearly labeled SIMULATED RADIO — PROTOTYPE MODE; does not transmit over RF hardware.
 */
export class BroadcastChannelRadioTransport implements IRadioTransport {
  private connected = false;

  async connect(): Promise<void> {
    this.connected = simConfig.radioEnabled;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  getConnectionStatus(): RadioConnectionStatus {
    return {
      connected: this.connected && simConfig.radioEnabled && !simConfig.receiverUnavailable,
      mode: 'simulated-broadcast-channel',
      label: RADIO_SIMULATOR_LABEL,
      signalStrengthPct: computeDistanceSignal(simConfig.distanceKm, simConfig.signalStrengthPct),
      distanceKm: simConfig.distanceKm,
    };
  }

  receiveMessage(handler: (alert: RadioCompactAlert) => void): () => void {
    inProcessRadioListeners.add(handler);
    const bcHandler = (evt: MessageEvent) => {
      if (evt.data?.type === 'RADIO_COMPACT_ALERT' && evt.data?.alert) {
        handler(evt.data.alert as RadioCompactAlert);
      }
    };
    if (radioBc) {
      radioBc.addEventListener('message', bcHandler);
    }
    return () => {
      inProcessRadioListeners.delete(handler);
      if (radioBc) {
        radioBc.removeEventListener('message', bcHandler);
      }
    };
  }

  async sendAlert(
    alert: RadioCompactAlert
  ): Promise<{ delivered: boolean; acked: boolean; reason?: string }> {
    if (!simConfig.radioEnabled) {
      return { delivered: false, acked: false, reason: 'Simulated Radio is switched OFF.' };
    }
    if (simConfig.transmissionDelayMs > 0) {
      await new Promise((r) => setTimeout(r, simConfig.transmissionDelayMs));
    }
    if (simConfig.receiverUnavailable) {
      return {
        delivered: false,
        acked: false,
        reason: 'Simulated Hospital Radio Receiver is unavailable.',
      };
    }
    if (simConfig.packetLossPct > 0 && Math.random() * 100 < simConfig.packetLossPct) {
      return {
        delivered: false,
        acked: false,
        reason: `Simulated packet loss (${simConfig.packetLossPct}%) dropped radio frame at ${simConfig.distanceKm} km.`,
      };
    }

    // Dispatch over BroadcastChannel + in-process listeners (same device)
    if (radioBc) {
      try {
        radioBc.postMessage({ type: 'RADIO_COMPACT_ALERT', alert });
      } catch {
        // ignore
      }
    }
    inProcessRadioListeners.forEach((fn) => fn(alert));

    // Also relay over HTTP /api/radio/alert so a second physical device (e.g. Android ED) receives it
    if (
      typeof fetch === 'function' &&
      typeof window !== 'undefined' &&
      window.location.origin !== 'null' &&
      window.location.protocol !== 'file:'
    ) {
      try {
        const payloadBytes = new TextEncoder().encode(JSON.stringify(alert)).length;
        const resp = await fetch('/api/radio/alert', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ alert, payloadBytes }),
        });
        console.info('[F2R Radio Relay] Sent compact alert:', {
          messageId: alert.mid,
          encounterId: alert.eid,
          status: resp.status,
        });
      } catch (err) {
        console.warn('[F2R Radio Relay] HTTP relay unavailable:', {
          messageId: alert.mid,
          encounterId: alert.eid,
          error: err instanceof Error ? err.message : 'Network error',
        });
      }
    }

    return {
      delivered: true,
      acked: false, // ED must explicitly acknowledge receipt
    };
  }
}

const defaultTransport = new BroadcastChannelRadioTransport();

/**
 * Processes an incoming radio alert on the Hospital ED side with integrity check,
 * expiration check, and duplicate-message protection (never creating duplicate encounters).
 */
export async function receiveSimulatedRadioAlertInED(
  alert: RadioCompactAlert,
  actualPatientIdHint?: string
): Promise<{ accepted: boolean; duplicate?: boolean; reason?: string }> {
  const integrity = await verifyRadioAlertIntegrity(alert);
  if (!integrity.valid) {
    return { accepted: false, reason: integrity.reason };
  }

  if (seenRadioMessageIds.has(alert.mid)) {
    return { accepted: true, duplicate: true };
  }
  seenRadioMessageIds.add(alert.mid);

  await upsertHospitalIncomingEncounter({
    encounterId: alert.eid,
    patientId: actualPatientIdHint || alert.pid,
    patientRef: alert.pid,
    receivedThrough: 'radio',
    priority: alert.pri,
    eta: alert.eta,
    essentialVitals: alert.vs,
    status: 'ALERT_RECEIVED',
    radioMessageId: alert.mid,
    payloadIntegritySha256: alert.sig,
    auditEvent: 'RADIO_ALERT_RECEIVED',
    auditDetail: `Simulated radio alert ${alert.mid} (${alert.pri}) received.`,
  });

  return { accepted: true };
}

/**
 * Sends a compact emergency alert over the simulated radio channel and tracks it in `db.radioQueue`.
 * Full clinical record stays safely in Paramedic IndexedDB.
 */
export async function sendRadioEmergencyAlert(
  handover: UnifiedClinicalHandoverRecord,
  options?: { priority?: RadioPriority; eta?: string; transport?: IRadioTransport }
): Promise<RadioQueueItem> {
  const db = getDB();
  const transport = options?.transport ?? defaultTransport;
  await transport.connect();

  const { alert, payloadBytes } = await buildCompactRadioAlert(handover, {
    priority: options?.priority,
    eta: options?.eta,
  });

  const nowIso = new Date().toISOString();
  const existingRows = await db.radioQueue.where('encounterId').equals(handover.encounterId).toArray();
  const existingActive = existingRows.find((r) => r.status === 'ACKNOWLEDGED');
  if (existingActive) {
    return existingActive;
  }

  const queueItem: RadioQueueItem = {
    messageId: alert.mid,
    patientId: handover.patientId,
    encounterId: handover.encounterId,
    alert,
    payloadBytes,
    status: 'TRANSMITTING',
    attempts: (existingRows[0]?.attempts ?? 0) + 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await db.radioQueue.put(queueItem);

  const txResult = await transport.sendAlert(alert);
  if (!txResult.delivered) {
    const failed: RadioQueueItem = {
      ...queueItem,
      status: 'FAILED',
      updatedAt: new Date().toISOString(),
      lastError: txResult.reason || 'Radio alert transmission failed.',
    };
    await db.radioQueue.put(failed);
    return failed;
  }

  // Deliver to ED incoming encounter hub (deduplicated by encounterId)
  await receiveSimulatedRadioAlertInED(alert, handover.patientId);

  const awaitingAck: RadioQueueItem = {
    ...queueItem,
    status: simConfig.ackEnabled ? 'SENT_AWAITING_ACK' : 'ACKNOWLEDGED',
    updatedAt: new Date().toISOString(),
    ...(simConfig.ackEnabled ? {} : { acknowledgedAt: new Date().toISOString(), acknowledgedBy: 'Auto-ACK Disabled' }),
  };
  await db.radioQueue.put(awaitingAck);
  return awaitingAck;
}

/**
 * Explicit Hospital ED acknowledgement of a simulated radio alert.
 */
export async function acknowledgeRadioAlertInED(
  encounterId: string,
  acknowledgedBy: string = 'ED Physician · Trauma Bay 1'
): Promise<RadioQueueItem | null> {
  const db = getDB();
  await acknowledgeIncomingEncounterInED(encounterId, acknowledgedBy);

  if (
    typeof fetch === 'function' &&
    typeof window !== 'undefined' &&
    window.location.origin !== 'null' &&
    window.location.protocol !== 'file:'
  ) {
    fetch(`/api/radio/${encodeURIComponent(encounterId)}/ack`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
      .then((r) => {
        if (r.ok) {
          console.info('[F2R Radio Relay] ED acknowledged alert on server:', { encounterId });
        }
      })
      .catch(() => undefined);
  }

  const rows = await db.radioQueue.where('encounterId').equals(encounterId).toArray();
  const target = rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (!target) return null;

  const nowIso = new Date().toISOString();
  const acked: RadioQueueItem = {
    ...target,
    status: 'ACKNOWLEDGED',
    acknowledgedAt: target.acknowledgedAt || nowIso,
    acknowledgedBy,
    updatedAt: nowIso,
    lastError: undefined,
  };
  await db.radioQueue.put(acked);
  return acked;
}

/**
 * Polls `/api/radio/pending` on the ED device and imports any new simulated radio alerts
 * sent from another physical device.
 */
export async function syncPendingRadioAlertsForED(): Promise<number> {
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
    const resp = await fetch('/api/radio/pending', {
      method: 'GET',
      credentials: 'include',
      headers,
    });
    if (resp.status === 401 || resp.status === 403) {
      markLegacyApiUnauthorized();
      return 0;
    }
    if (!resp.ok) return 0;
    const data = (await resp.json()) as {
      items?: Array<{
        messageId: string;
        encounterId: string;
        alert: RadioCompactAlert;
      }>;
    };
    let count = 0;
    for (const item of data.items ?? []) {
      const res = await receiveSimulatedRadioAlertInED(item.alert);
      if (res.accepted && !res.duplicate) {
        count++;
        console.info('[F2R Radio Relay] ED imported simulated radio alert:', {
          messageId: item.messageId,
          encounterId: item.encounterId,
        });
      }
    }
    return count;
  } catch {
    return 0;
  }
}

export async function getRadioQueueItems(): Promise<RadioQueueItem[]> {
  const db = getDB();
  const rows = await db.radioQueue.toArray();
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
