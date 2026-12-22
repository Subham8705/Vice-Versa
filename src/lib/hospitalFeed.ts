import type {
  ConfirmedRecord,
  AmbulanceTelemetryEvent,
  UnifiedClinicalHandoverRecord,
} from './types';
import { buildFHIRBundle, buildFHIRMedicationAdministration } from './fhir';
import { computeDeterministicEventIdSync, nextHLCTimestamp, sortRecordsByHLC } from './hlc';

const BROADCAST_CHANNEL_NAME = 'f2r_hospital_ed_feed';

const inProcessTelemetryListeners = new Set<(event: AmbulanceTelemetryEvent) => void>();
const inProcessHandoverListeners = new Set<(handover: UnifiedClinicalHandoverRecord) => void>();

let broadcastChannel: BroadcastChannel | null = null;
if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
  try {
    broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
  } catch (e) {
    console.warn('BroadcastChannel not supported in this context', e);
  }
}

/**
 * Broadcasts a confirmed entry from Paramedic View to Hospital ED View using BroadcastChannel and CustomEvent.
 * Durable state lives in IndexedDB (Dexie), avoiding localStorage volatility.
 */
export function broadcastConfirmedMedication(record: ConfirmedRecord): AmbulanceTelemetryEvent {
  const fhirJson = record.fhirResource || buildFHIRMedicationAdministration(record);
  const event: AmbulanceTelemetryEvent = {
    id:
      record.captureGroupId ||
      record.eventId ||
      `telemetry-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    captureGroupId: record.captureGroupId,
    timestamp: Date.now(),
    record,
    records: [record],
    fhirJson,
    receivedAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('f2r:incoming_ambulance', { detail: event }));
    } catch {
      // ignore
    }

    if (broadcastChannel) {
      try {
        broadcastChannel.postMessage({ type: 'INCOMING_AMBULANCE_UPDATE', event });
      } catch (e) {
        console.warn('Failed to post to BroadcastChannel:', e);
      }
    }
  } else {
    inProcessTelemetryListeners.forEach((fn) => fn(event));
  }

  return event;
}

/**
 * Broadcasts only a clinical handover update event without emitting an incoming
 * medication telemetry alert (used for patient-details-only updates).
 */
export function broadcastHandoverUpdated(handover: UnifiedClinicalHandoverRecord): void {
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('f2r:handover_updated', { detail: handover }));
    } catch {
      // ignore
    }

    if (broadcastChannel) {
      try {
        broadcastChannel.postMessage({ type: 'CLINICAL_HANDOVER_UPDATED', handover });
      } catch (e) {
        console.warn('Failed to post clinical handover update to BroadcastChannel:', e);
      }
    }
  } else {
    inProcessHandoverListeners.forEach((fn) => fn(handover));
  }
}

/**
 * Broadcasts a complete UnifiedClinicalHandoverRecord from Paramedic View to Hospital ED View.
 */
export function broadcastClinicalHandover(
  handover: UnifiedClinicalHandoverRecord,
  options?: {
    batchRecords?: ConfirmedRecord[];
    captureGroupId?: string;
  }
): AmbulanceTelemetryEvent {
  const explicitBatch = options?.batchRecords?.length
    ? sortRecordsByHLC(options.batchRecords, 'asc')
    : null;
  const latestRec = handover.verifiedRecords[0];
  const resolvedGroupId =
    options?.captureGroupId ||
    explicitBatch?.[0]?.captureGroupId ||
    latestRec?.captureGroupId;

  // Scope alert interventions strictly to the current dictation batch, never all prior patient records.
  const currentBatchRecords = explicitBatch
    ? explicitBatch
    : resolvedGroupId
    ? sortRecordsByHLC(
        handover.verifiedRecords.filter((r) => r.captureGroupId === resolvedGroupId),
        'asc'
      )
    : latestRec
    ? [latestRec]
    : [];

  const primaryRec = currentBatchRecords[0];
  const fallbackRecord: ConfirmedRecord = primaryRec || {
    id: `handover-alert-${handover.handoverId}`,
    eventId: handover.handoverId,
    hlcTimestamp: handover.hlcTimestamp,
    patientId: handover.patientId,
    encounterId: handover.encounterId,
    patientLabel:
      handover.clinicalProfile.identification.fullName.trim() || handover.patientId,
    unitInfo: handover.clinicalProfile.paramedicDetails.ambulanceId || 'MEDIC-04 · ALS Rescue',
    intervention:
      handover.clinicalProfile.emergency.chiefComplaint.trim() ||
      handover.clinicalProfile.emergency.emergencyType.trim() ||
      'Structured Clinical Handover',
    drug:
      handover.clinicalProfile.emergency.chiefComplaint.trim() ||
      'Structured Clinical Handover',
    dose: 0,
    unit: 'N/A',
    route: 'N/A',
    reason: handover.clinicalProfile.emergency.emergencyType.trim() || 'other medical',
    isProcedure: true,
    procedureName:
      handover.clinicalProfile.emergency.chiefComplaint.trim() ||
      'Structured Clinical Handover',
    administeredAt: handover.submittedAt || handover.updatedAt,
    capturedAt: handover.createdAt,
    rawText:
      handover.paramedicNarrative ||
      handover.clinicalProfile.clinicalAssessment.paramedicAssessmentNotes ||
      'Structured prehospital handover submitted',
    previousHash: '0'.repeat(64),
    hash: handover.handoverId,
    timestamp: Date.now(),
    safetyWarnings: [],
    safetyAcknowledged: true,
    syncStatus: 'PENDING',
    edReconciled: handover.edReconciled,
    isReconciled: handover.edReconciled,
  };

  const batchRecordsForEvent =
    currentBatchRecords.length > 0 ? currentBatchRecords : [fallbackRecord];

  const event: AmbulanceTelemetryEvent = {
    id: resolvedGroupId || handover.handoverId,
    captureGroupId: resolvedGroupId,
    timestamp: Date.now(),
    record: fallbackRecord,
    records: batchRecordsForEvent,
    fhirJson:
      batchRecordsForEvent.length > 1
        ? buildFHIRBundle(batchRecordsForEvent)
        : handover.fhirBundle,
    receivedAt: new Date().toISOString(),
    handoverRecord: handover,
  };

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('f2r:incoming_ambulance', { detail: event }));
    } catch {
      // ignore
    }

    if (broadcastChannel) {
      try {
        broadcastChannel.postMessage({ type: 'INCOMING_AMBULANCE_UPDATE', event });
      } catch (e) {
        console.warn('Failed to post clinical handover to BroadcastChannel:', e);
      }
    }
  } else {
    inProcessTelemetryListeners.forEach((fn) => fn(event));
  }

  broadcastHandoverUpdated(handover);

  return event;
}

/**
 * Subscribes to handover lifecycle updates (submitted, reconciled, acknowledged) across tabs.
 */
export function subscribeToHandoverUpdates(
  onHandover: (handover: UnifiedClinicalHandoverRecord) => void
): () => void {
  if (typeof window === 'undefined') {
    inProcessHandoverListeners.add(onHandover);
    return () => {
      inProcessHandoverListeners.delete(onHandover);
    };
  }

  const handleCustom = (e: Event) => {
    const custom = e as CustomEvent<UnifiedClinicalHandoverRecord>;
    if (custom.detail) onHandover(custom.detail);
  };

  const handleBroadcast = (e: MessageEvent) => {
    if (e.data && e.data.type === 'CLINICAL_HANDOVER_UPDATED' && e.data.handover) {
      onHandover(e.data.handover);
    }
  };

  window.addEventListener('f2r:handover_updated', handleCustom);
  if (broadcastChannel) {
    broadcastChannel.addEventListener('message', handleBroadcast);
  }

  return () => {
    window.removeEventListener('f2r:handover_updated', handleCustom);
    if (broadcastChannel) {
      broadcastChannel.removeEventListener('message', handleBroadcast);
    }
  };
}

const acknowledgedEventIds = new Set<string>();

/**
 * Checks if an in-session telemetry alert has already been acknowledged.
 */
export function isEventAcknowledged(id: string): boolean {
  return acknowledgedEventIds.has(id);
}

/**
 * Marks a live telemetry alert as acknowledged and notifies sibling tabs.
 */
export function acknowledgeEvent(id: string): void {
  acknowledgedEventIds.add(id);
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('f2r:event_acknowledged', { detail: { id } }));
    if (broadcastChannel) {
      broadcastChannel.postMessage({ type: 'EVENT_ACKNOWLEDGED', id });
    }
  } catch {
    // ignore
  }
}

/**
 * Subscribes to incoming ambulance transmissions in the same tab and across tabs.
 */
export function subscribeToHospitalFeed(onUpdate: (event: AmbulanceTelemetryEvent) => void): () => void {
  if (typeof window === 'undefined') {
    inProcessTelemetryListeners.add(onUpdate);
    return () => {
      inProcessTelemetryListeners.delete(onUpdate);
    };
  }

  const handleCustomEvent = (e: Event) => {
    const custom = e as CustomEvent<AmbulanceTelemetryEvent>;
    if (custom.detail) {
      onUpdate(custom.detail);
    }
  };

  const handleBroadcastMessage = (e: MessageEvent) => {
    if (e.data && e.data.type === 'INCOMING_AMBULANCE_UPDATE' && e.data.event) {
      onUpdate(e.data.event);
    }
  };

  window.addEventListener('f2r:incoming_ambulance', handleCustomEvent);
  if (broadcastChannel) {
    broadcastChannel.addEventListener('message', handleBroadcastMessage);
  }

  return () => {
    window.removeEventListener('f2r:incoming_ambulance', handleCustomEvent);
    if (broadcastChannel) {
      broadcastChannel.removeEventListener('message', handleBroadcastMessage);
    }
  };
}

/**
 * Generates a simulated prehospital transmission for testing the Hospital ED Monitor.
 */
export function createMockAmbulanceTransmission(
  scenario: 'seizure' | 'anaphylaxis' | 'cardiac_arrest' | 'cpr' = 'seizure'
): AmbulanceTelemetryEvent {
  const now = new Date();
  const hlcTimestamp = nextHLCTimestamp(now.getTime());

  const scenarios: Record<string, Partial<ConfirmedRecord>> = {
    seizure: {
      drug: 'Midazolam',
      dose: 2,
      unit: 'mg',
      route: 'IV push',
      reason: 'seizure',
      rawText: 'Gave two milligrams midazolam IV push just now for active seizure',
    },
    anaphylaxis: {
      drug: 'Epinephrine',
      dose: 0.5,
      unit: 'mg',
      route: 'IM',
      reason: 'anaphylaxis',
      rawText: 'Administered 0.5 mg Epinephrine IM for severe anaphylaxis with airway stridor',
    },
    cardiac_arrest: {
      drug: 'Epinephrine',
      dose: 1,
      unit: 'mg',
      route: 'IV push',
      reason: 'cardiac arrest',
      rawText: 'Administered one milligram Epinephrine IV push cycle 2 of cardiac arrest',
    },
    cpr: {
      isProcedure: true,
      procedureName: 'CPR (Cardiopulmonary Resuscitation)',
      drug: 'CPR (Compressions)',
      dose: 1,
      unit: 'N/A',
      route: 'N/A',
      reason: 'cardiac arrest',
      rawText: 'Started immediate CPR chest compressions for unwitnessed cardiac arrest',
    },
  };

  const data = scenarios[scenario];
  const intervention = data.procedureName || data.drug || 'Midazolam';
  const eventId = computeDeterministicEventIdSync({
    hlcTimestamp,
    patientId: 'PAT-001',
    intervention,
    dose: data.dose ?? 1,
    unit: data.unit ?? 'mg',
    route: data.route ?? 'IV push',
    reason: data.reason ?? 'seizure',
    administeredAt: now.toISOString(),
    rawText: data.rawText || '',
  });

  const rec: ConfirmedRecord = {
    id: `sim-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    eventId,
    hlcTimestamp,
    patientId: 'PAT-001',
    encounterId: 'PAT-001',
    patientLabel: 'Patient 1',
    unitInfo: 'MEDIC-04 · ALS Rescue',
    intervention,
    drug: data.drug || 'Midazolam',
    dose: data.dose ?? 2,
    unit: data.unit || 'mg',
    route: data.route || 'IV push',
    reason: data.reason || 'seizure',
    isProcedure: data.isProcedure,
    procedureName: data.procedureName,
    administeredAt: now.toISOString(),
    capturedAt: now.toISOString(),
    rawText: data.rawText || '',
    previousHash: '0'.repeat(64),
    hash: Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join(''),
    timestamp: now.getTime(),
    safetyWarnings: [],
    safetyAcknowledged: false,
    syncStatus: 'PENDING',
    edReconciled: false,
    isReconciled: false,
  };

  return broadcastConfirmedMedication(rec);
}
