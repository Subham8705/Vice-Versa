import { sha256 } from './chain';
import {
  getChannelState,
  getDB,
  saveChannelState,
  upsertHospitalIncomingEncounter,
} from './db';
import {
  enqueueInternetHandover,
  isInternetAvailable,
  processInternetQueue,
  setInternetSimulatedOnline,
  transmitInternetQueueItem,
} from './internetTransfer';
import {
  getRadioSimulationConfig,
  sendRadioEmergencyAlert,
} from './radioSimulator';
import type {
  HandoverChannel,
  HandoverChannelState,
  RadioPriority,
  UnifiedClinicalHandoverRecord,
} from './types';

export interface HandoverDispatchResult {
  selectedChannel: HandoverChannel;
  channelState: HandoverChannelState;
  summaryMessage: string;
}

/**
 * Computes a deterministic SHA-256 hash of clinical profile + verified treatments
 * so any post-QR edit reliably marks previously generated QRs as STALE.
 */
export async function computeClinicalSnapshotHash(
  handover: UnifiedClinicalHandoverRecord
): Promise<string> {
  const snapshot = {
    patientId: handover.patientId,
    encounterId: handover.encounterId,
    identification: handover.clinicalProfile.identification,
    emergency: handover.clinicalProfile.emergency,
    vitals: handover.clinicalProfile.vitals,
    clinicalAssessment: handover.clinicalProfile.clinicalAssessment,
    paramedicDetails: handover.clinicalProfile.paramedicDetails,
    verifiedRecords: handover.verifiedRecords.map((r) => ({
      id: r.id,
      drug: r.drug,
      dose: r.dose,
      unit: r.unit,
      route: r.route,
      administeredAt: r.administeredAt,
    })),
  };
  return sha256(JSON.stringify(snapshot));
}

/**
 * Central Three-Channel HandoverManager orchestrating:
 *   1. INTERNET (Full encrypted record + ACK + offline retry queue)
 *   2. SIMULATED RADIO (Compact pseudonymous emergency alert when offline)
 *   3. ENCRYPTED QR (Full encrypted offline record scanned at hospital ED)
 */
export async function initiateThreeChannelHandover(
  handover: UnifiedClinicalHandoverRecord,
  options?: { priority?: RadioPriority; eta?: string }
): Promise<HandoverDispatchResult> {
  const existingState = await getChannelState(handover.encounterId);
  const nowIso = new Date().toISOString();

  let selectedChannel: HandoverChannel = 'qr';
  let internetStatus: HandoverChannelState['internetStatus'] =
    existingState?.internetStatus ?? 'IDLE';
  let radioStatus: HandoverChannelState['radioStatus'] =
    existingState?.radioStatus ?? 'IDLE';
  let summaryMessage = '';

  // 1. FIRST CHANNEL: INTERNET
  if (isInternetAvailable()) {
    const netItem = await transmitInternetQueueItem(handover);
    internetStatus = netItem.status;
    if (netItem.status === 'TRANSMITTING' || netItem.status === 'DELIVERED') {
      selectedChannel = 'internet';
      summaryMessage =
        netItem.status === 'DELIVERED'
          ? 'Full encrypted handover delivered & acknowledged over Internet.'
          : 'Full encrypted handover sent over Internet (awaiting ED acknowledgement).';
    }
  } else {
    // Queue full encrypted record in IndexedDB for automatic upload when Internet returns
    const queued = await enqueueInternetHandover(handover);
    internetStatus = queued.status;
  }

  // 2. SECOND CHANNEL: SIMULATED RADIO (when Internet is unavailable or failed)
  if (selectedChannel !== 'internet') {
    const radioCfg = getRadioSimulationConfig();
    if (radioCfg.radioEnabled) {
      const radioItem = await sendRadioEmergencyAlert(handover, {
        priority: options?.priority,
        eta: options?.eta,
      });
      radioStatus = radioItem.status;
      if (
        radioItem.status === 'SENT_AWAITING_ACK' ||
        radioItem.status === 'ACKNOWLEDGED'
      ) {
        selectedChannel = 'radio';
        summaryMessage =
          radioItem.status === 'ACKNOWLEDGED'
            ? 'Internet unavailable — compact alert acknowledged via Simulated Radio; full record retained locally for Internet/QR.'
            : 'Internet unavailable — compact alert sent via Simulated Radio (awaiting ED ACK); full record queued locally.';
      }
    }
  }

  // 3. THIRD CHANNEL: ENCRYPTED QR FALLBACK (always preserved locally if neither Internet nor Radio succeeded)
  if (selectedChannel === 'qr') {
    await upsertHospitalIncomingEncounter({
      encounterId: handover.encounterId,
      patientId: handover.patientId,
      patientRef: handover.patientId,
      receivedThrough: 'qr',
      priority: options?.priority || 'URGENT',
      eta: options?.eta,
      status: 'AWAITING_QR',
      auditEvent: 'QR_FALLBACK_PREPARED',
      auditDetail:
        'Internet & Radio unavailable — full encrypted handover held locally for Encrypted QR scan at ED.',
    });
    summaryMessage =
      'Internet & Simulated Radio unavailable — complete encrypted record preserved locally for Encrypted QR handover.';
  }

  const nextState: HandoverChannelState = {
    encounterId: handover.encounterId,
    patientId: handover.patientId,
    handoverId: handover.handoverId,
    selectedChannel,
    internetStatus,
    radioStatus,
    qrStatus: existingState?.qrStatus === 'STALE' ? 'STALE' : 'READY',
    qrStaleReason: existingState?.qrStaleReason,
    qrGeneratedProfileHash: existingState?.qrGeneratedProfileHash,
    lastUpdatedAt: nowIso,
  };
  await saveChannelState(nextState);

  return {
    selectedChannel,
    channelState: nextState,
    summaryMessage,
  };
}

/**
 * Records that a QR was generated for the current clinical snapshot hash.
 */
export async function markQrGeneratedForEncounter(
  handover: UnifiedClinicalHandoverRecord
): Promise<HandoverChannelState> {
  const existing = await getChannelState(handover.encounterId);
  const hash = await computeClinicalSnapshotHash(handover);
  const next: HandoverChannelState = {
    encounterId: handover.encounterId,
    patientId: handover.patientId,
    handoverId: handover.handoverId,
    selectedChannel: existing?.selectedChannel ?? 'qr',
    internetStatus: existing?.internetStatus ?? 'IDLE',
    radioStatus: existing?.radioStatus ?? 'IDLE',
    qrStatus: 'READY',
    qrStaleReason: undefined,
    qrGeneratedProfileHash: hash,
    lastUpdatedAt: new Date().toISOString(),
  };
  return saveChannelState(next);
}

/**
 * Checks whether clinical data changed after the last QR was generated; if so, marks the previous QR STALE.
 */
export async function invalidateStaleQrIfChanged(
  handover: UnifiedClinicalHandoverRecord
): Promise<HandoverChannelState | null> {
  const existing = await getChannelState(handover.encounterId);
  if (!existing || !existing.qrGeneratedProfileHash) return null;
  const currentHash = await computeClinicalSnapshotHash(handover);
  if (currentHash === existing.qrGeneratedProfileHash) {
    return existing;
  }
  const stale: HandoverChannelState = {
    ...existing,
    qrStatus: 'STALE',
    qrStaleReason:
      'Patient record was modified after QR generation. Generate a new QR before handover.',
    lastUpdatedAt: new Date().toISOString(),
  };
  return saveChannelState(stale);
}

/**
 * Restores Internet connectivity (if simulated) and automatically uploads any queued
 * handovers (updating existing Radio-alert encounters by encounterId without duplication).
 */
export async function restoreInternetAndSync(options?: {
  force?: boolean;
  setSimulatedOnline?: boolean;
}): Promise<number> {
  if (options?.setSimulatedOnline !== undefined) {
    setInternetSimulatedOnline(options.setSimulatedOnline);
  }
  const synced = await processInternetQueue({ force: options?.force ?? true });
  const db = getDB();
  for (const item of synced) {
    const existing = await db.channelStates.get(item.encounterId);
    if (existing) {
      await saveChannelState({
        ...existing,
        selectedChannel:
          item.status === 'TRANSMITTING' || item.status === 'DELIVERED'
            ? 'internet'
            : existing.selectedChannel,
        internetStatus: item.status,
        lastUpdatedAt: new Date().toISOString(),
      });
    }
  }
  return synced.length;
}

/**
 * Merges a scanned ED QR handover into the `hospitalIncomingEncounters` hub
 * by `encounterId` so any prior Radio alert is updated rather than duplicated.
 */
export async function recordEDQRScanIntoIncomingHub(
  handover: UnifiedClinicalHandoverRecord,
  tokenId: string
): Promise<void> {
  await upsertHospitalIncomingEncounter({
    encounterId: handover.encounterId,
    patientId: handover.patientId,
    patientRef: handover.patientId,
    receivedThrough: 'qr',
    status: handover.edReconciled ? 'RECONCILED' : 'FULL_RECORD_RECEIVED',
    fullRecordHandover: handover,
    auditEvent: 'QR_FULL_RECORD_SCANNED',
    auditDetail: `Encrypted QR (${tokenId}) decoded in ED.`,
  });

  const existing = await getChannelState(handover.encounterId);
  if (existing) {
    await saveChannelState({
      ...existing,
      qrStatus: 'SCANNED',
      lastUpdatedAt: new Date().toISOString(),
    });
  }
}
