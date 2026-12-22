import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {
  addVitalSignObservation,
  clearAllRecords,
  createPatient,
  ensureDefaultPatient,
  generateUnifiedClinicalHandover,
  getAllHandoverRecords,
  getEntriesByPatient,
  getHandoverById,
  getPatientClinicalProfile,
  reconcileHandoverRecord,
  resetDatabaseInstanceForTests,
  savePatientClinicalProfile,
  saveRecord,
} from '../db';
import { calculateRecordHash, GENESIS_HASH } from '../chain';
import { extractMedicationNER } from '../ner';
import { displayOrUnknown } from '../fhir';
import { nextHLCTimestamp, compareHLC } from '../hlc';
import {
  broadcastClinicalHandover,
  subscribeToHandoverUpdates,
  subscribeToHospitalFeed,
} from '../hospitalFeed';
import {
  readFileSync,
} from 'node:fs';
import path from 'node:path';
import {
  authenticateDemoClinician,
  buildCompactEmergencyPayload,
  checkTransportSecurity,
  clearProvisionedQRKeys,
  decodeEncryptedHandoverQRPayload,
  decodeHandoverQRPayload,
  DEFAULT_PARAMEDIC_ACTOR,
  doctorAcknowledgeQRHandover,
  encodeEncryptedHandoverQRPayload,
  encodeHandoverQRPayload,
  extractOpaqueTokenFromScanInput,
  formatHandoverQRText,
  generateAndProvisionQRKey,
  generateParamedicPatientQRToken,
  generatePatientQRToken,
  getQRAccessLogs,
  getTokensForHandover,
  parseHandoverQRText,
  provisionQRHandoverKey,
  provisionQRHandoverPassphrase,
  QRHandoverError,
  regeneratePatientQRToken,
  resolveEDScannedQR,
  resolveQRTokenAccess,
  revokePatientQRToken,
} from '../qrHandover';
import { sha256 } from '../chain';
import type { AuthenticatedClinician, ConfirmedRecord } from '../types';

const ED_DOCTOR: AuthenticatedClinician = {
  userId: 'ED-101',
  displayName: 'Dr. Alan Reyes',
  role: 'ED_PHYSICIAN',
  authenticatedAt: '2026-12-14T10:00:00.000Z',
  sessionType: 'local-demo-auth',
};

const ATTENDING_DOCTOR: AuthenticatedClinician = {
  userId: 'DR-402',
  displayName: 'Dr. Maya Lin',
  role: 'ATTENDING_DOCTOR',
  authenticatedAt: '2026-12-14T10:05:00.000Z',
  sessionType: 'local-demo-auth',
};

const CLERK_USER: AuthenticatedClinician = {
  userId: 'CLK-008',
  displayName: 'Jordan Vance',
  role: 'ADMIN_CLERK',
  authenticatedAt: '2026-12-14T10:05:00.000Z',
  sessionType: 'local-demo-auth',
};

const NURSE_USER: AuthenticatedClinician = {
  userId: 'NUR-114',
  displayName: 'RN Samira Patel',
  role: 'TRIAGE_NURSE',
  authenticatedAt: '2026-12-14T10:05:00.000Z',
  sessionType: 'local-demo-auth',
};

async function createSignedEntry(
  patientId: string,
  overrides: Partial<ConfirmedRecord>
): Promise<ConfirmedRecord> {
  const nowIso = overrides.administeredAt || '2026-12-14T10:00:00.000Z';
  const base = {
    id: overrides.id || `rec-${Math.random().toString(36).slice(2, 8)}`,
    drug: overrides.drug || 'Midazolam',
    dose: overrides.dose ?? 2,
    unit: overrides.unit || ('mg' as const),
    route: overrides.route || ('IV push' as const),
    reason: overrides.reason || ('seizure' as const),
    administeredAt: nowIso,
    capturedAt: overrides.capturedAt || nowIso,
    rawText: overrides.rawText || 'Gave 2 mg midazolam IV push for active seizure',
    previousHash: overrides.previousHash || GENESIS_HASH,
  };
  const hash = await calculateRecordHash(base);
  return {
    ...base,
    ...overrides,
    patientId,
    hash,
    timestamp: overrides.timestamp ?? Date.now(),
    hlcTimestamp: overrides.hlcTimestamp || nextHLCTimestamp(),
    safetyWarnings: [],
    safetyAcknowledged: true,
    extractionSource: overrides.extractionSource || 'fallback-parser',
    verifiedByParamedic: true,
  };
}

describe('QR-Based Structured Patient Clinical Handover System', () => {
  beforeEach(async () => {
    await resetDatabaseInstanceForTests();
    await ensureDefaultPatient();
    await clearAllRecords();
  });

  it('1-2. Creates structured patient clinical record with validation and never fabricates missing fields', async () => {
    const profile = await getPatientClinicalProfile('PAT-001');
    expect(profile.patientId).toBe('PAT-001');
    expect(profile.identification.identificationStatus).toBe('Unidentified');
    expect(displayOrUnknown(profile.identification.fullName, 'Unknown')).toBe('Unknown');
    expect(displayOrUnknown(profile.emergency.chiefComplaint)).toBe('Not Recorded');

    profile.identification.fullName = 'Alex Mercer';
    profile.identification.age = 44;
    profile.identification.gender = 'Male';
    profile.identification.identificationStatus = 'Identified';
    profile.emergency.emergencyType = 'Cardiac';
    profile.emergency.chiefComplaint = 'Crushing substernal chest pain';
    profile.medicalHistory.knownAllergies = 'Penicillin';

    const saved = await savePatientClinicalProfile(profile);
    expect(saved.identification.fullName).toBe('Alex Mercer');
    expect(saved.hlcTimestamp).toBeTruthy();

    const reloaded = await getPatientClinicalProfile('PAT-001');
    expect(reloaded.emergency.chiefComplaint).toBe('Crushing substernal chest pain');
    expect(reloaded.medicalHistory.knownAllergies).toBe('Penicillin');
    // Unfilled fields remain empty / Not Recorded rather than fabricated
    expect(displayOrUnknown(reloaded.emergency.mechanismOfInjury)).toBe('Not Recorded');

    // Transport security check validates HTTPS in production and allows localhost
    expect(checkTransportSecurity({ protocol: 'https:', hostname: 'f2r.hospital.org' }).isSecure).toBe(true);
    expect(checkTransportSecurity({ protocol: 'http:', hostname: 'f2r.hospital.org' }).isSecure).toBe(false);
  });

  it('3. Persists multiple timestamped vital-sign observations in HLC order', async () => {
    await addVitalSignObservation('PAT-001', {
      bloodPressureSystolic: 88,
      bloodPressureDiastolic: 56,
      heartRate: 118,
      respiratoryRate: 24,
      spo2: 91,
      temperature: 36.8,
      temperatureUnit: 'C',
      gcs: 13,
      bloodGlucose: 112,
      recordedAt: '2026-12-14T10:02:00.000Z',
      source: 'manual',
    });

    await addVitalSignObservation('PAT-001', {
      bloodPressureSystolic: 106,
      bloodPressureDiastolic: 68,
      heartRate: 98,
      respiratoryRate: 18,
      spo2: 97,
      temperature: 36.9,
      temperatureUnit: 'C',
      gcs: 15,
      bloodGlucose: null,
      recordedAt: '2026-12-14T10:12:00.000Z',
      source: 'manual',
    });

    const profile = await getPatientClinicalProfile('PAT-001');
    expect(profile.vitals).toHaveLength(2);
    // Newest HLC first
    expect(compareHLC(profile.vitals[0].hlcTimestamp, profile.vitals[1].hlcTimestamp)).toBeGreaterThan(0);
    expect(profile.vitals[0].spo2).toBe(97);
    expect(profile.vitals[1].spo2).toBe(91);
  });

  it('4-7. Integrates verified medications & procedures without duplication, builds HL7 FHIR R4 Bundle, and preserves HLC', async () => {
    const medRec = await createSignedEntry('PAT-001', {
      id: 'rec-med-1',
      drug: 'Aspirin',
      dose: 324,
      unit: 'mg',
      route: 'oral',
      reason: 'chest pain',
      rawText: 'Gave 324 mg aspirin oral for chest pain',
      extractionSource: 'ai-ner',
    });
    const procRec = await createSignedEntry('PAT-001', {
      id: 'rec-proc-1',
      drug: '12-Lead ECG Acquisition',
      procedureName: '12-Lead ECG Acquisition',
      isProcedure: true,
      dose: 1,
      unit: 'N/A',
      route: 'N/A',
      reason: 'chest pain',
      rawText: 'Acquired 12-lead ECG on scene',
      extractionSource: 'fallback-parser',
    });

    await saveRecord(medRec, false);
    await saveRecord(procRec, false);

    await addVitalSignObservation('PAT-001', {
      bloodPressureSystolic: 142,
      bloodPressureDiastolic: 88,
      heartRate: 92,
      respiratoryRate: 18,
      spo2: 98,
      temperature: 37.0,
      temperatureUnit: 'C',
      gcs: 15,
      bloodGlucose: 105,
      source: 'manual',
    });

    const handover = await generateUnifiedClinicalHandover('PAT-001', {
      submit: false,
      markVerified: true,
      broadcast: false,
    });

    // Reuses exact entries without duplicating
    const entriesInDb = await getEntriesByPatient('PAT-001');
    expect(entriesInDb).toHaveLength(2);
    expect(handover.verifiedRecords).toHaveLength(2);
    expect(handover.provenanceSummary.aiExtractedCount).toBe(2);
    expect(handover.provenanceSummary.humanVerifiedCount).toBeGreaterThanOrEqual(2);

    // FHIR R4 Bundle checks
    expect(handover.fhirBundle.resourceType).toBe('Bundle');
    const resourceTypes = handover.fhirBundle.entry.map((e: any) => e.resource.resourceType);
    expect(resourceTypes).toContain('Patient');
    expect(resourceTypes).toContain('Encounter');
    expect(resourceTypes).toContain('Observation');
    expect(resourceTypes).toContain('MedicationAdministration');
    expect(resourceTypes).toContain('Procedure');
    expect(handover.hlcTimestamp).toBeTruthy();
  });

  it('8-11. Broadcasts handover to ED, blocks QR before reconciliation, enables unique opaque QR after Accept & Reconcile', async () => {
    const med = await createSignedEntry('PAT-001', {
      id: 'rec-ed-1',
      drug: 'Epinephrine',
      dose: 0.5,
      unit: 'mg',
      route: 'IM',
      reason: 'anaphylaxis',
    });
    await saveRecord(med, false);

    let receivedTelemetry: any = null;
    let receivedHandover: any = null;
    const unsubFeed = subscribeToHospitalFeed((ev) => {
      receivedTelemetry = ev;
    });
    const unsubHandover = subscribeToHandoverUpdates((h) => {
      receivedHandover = h;
    });

    const submitted = await generateUnifiedClinicalHandover('PAT-001', {
      submit: true,
      markVerified: true,
      broadcast: true,
    });
    expect(submitted.status).toBe('SUBMITTED');
    expect(receivedTelemetry?.handoverRecord?.handoverId).toBe(submitted.handoverId);
    expect(receivedHandover?.handoverId).toBe(submitted.handoverId);

    const directBroadcast = broadcastClinicalHandover(submitted);
    expect(directBroadcast.handoverRecord?.handoverId).toBe(submitted.handoverId);

    unsubFeed();
    unsubHandover();

    // Must NOT allow QR generation before Accept & Reconcile
    await expect(
      generatePatientQRToken({
        handoverId: submitted.handoverId,
        actor: ED_DOCTOR,
      })
    ).rejects.toMatchObject({ code: 'UNRECONCILED' });

    // Perform ED Accept & Reconcile
    const reconciled = await reconcileHandoverRecord(submitted.handoverId, ED_DOCTOR.displayName);
    expect(reconciled?.edReconciled).toBe(true);
    expect(reconciled?.status).toBe('RECONCILED');

    const qr1 = await generatePatientQRToken({
      handoverId: submitted.handoverId,
      actor: ED_DOCTOR,
      origin: 'https://f2r.hospital.local',
    });
    const qr2 = await generatePatientQRToken({
      handoverId: submitted.handoverId,
      actor: ED_DOCTOR,
      origin: 'https://f2r.hospital.local',
    });

    // ONE QR per handover: repeated call returns the exact same single active QR
    expect(qr2.rawToken).toBe(qr1.rawToken);
    expect(qr2.tokenRecord.tokenHash).toBe(qr1.tokenRecord.tokenHash);
    expect(qr1.qrPayloadUrl).toBe(`https://f2r.hospital.local/#/emergency-record/${qr1.rawToken}`);
    expect(qr1.qrPayloadUrl).not.toContain('PAT-001');
    expect(qr1.qrPayloadUrl).not.toContain('?');
    expect(extractOpaqueTokenFromScanInput(qr1.qrPayloadUrl)).toBe(qr1.rawToken);

    const storedTokens = await getTokensForHandover(submitted.handoverId);
    expect(storedTokens).toHaveLength(1);
    expect(storedTokens[0].tokenHash).toBe(await sha256(qr1.rawToken));
    expect(storedTokens[0].qrPayloadUrl).toBe(qr1.qrPayloadUrl);

    // Real QR encode -> RGBA pixel buffer -> jsQR decode -> patient resolution
    const qrMatrix = QRCode.create(qr1.qrPayloadUrl, { errorCorrectionLevel: 'M' });
    const scale = 6;
    const quiet = 4;
    const modules = qrMatrix.modules.size;
    const imgSize = (modules + quiet * 2) * scale;
    const rgba = new Uint8ClampedArray(imgSize * imgSize * 4);
    rgba.fill(255);
    for (let r = 0; r < modules; r++) {
      for (let c = 0; c < modules; c++) {
        if (qrMatrix.modules.get(r, c)) {
          for (let dy = 0; dy < scale; dy++) {
            for (let dx = 0; dx < scale; dx++) {
              const py = (r + quiet) * scale + dy;
              const px = (c + quiet) * scale + dx;
              const idx = (py * imgSize + px) * 4;
              rgba[idx] = 15;
              rgba[idx + 1] = 23;
              rgba[idx + 2] = 42;
              rgba[idx + 3] = 255;
            }
          }
        }
      }
    }
    const decodedFromQR = jsQR(rgba, imgSize, imgSize);
    expect(decodedFromQR?.data).toBe(qr1.qrPayloadUrl);

    // Resolve the scanned QR payload and verify page-refresh re-resolution keeps token valid
    const firstScan = await resolveQRTokenAccess({
      scanInput: decodedFromQR!.data,
      actor: ATTENDING_DOCTOR,
    });
    expect(firstScan.handover.patientId).toBe('PAT-001');

    const refreshedScan = await resolveQRTokenAccess({
      scanInput: decodedFromQR!.data,
      actor: ATTENDING_DOCTOR,
    });
    expect(refreshedScan.handover.handoverId).toBe(submitted.handoverId);
    expect(refreshedScan.tokenRecord.accessCount).toBe(2);

    // Distinct patient handover gets a distinct unique QR token
    const p2 = await createPatient('Second Patient');
    const h2 = await generateUnifiedClinicalHandover(p2.id, {
      submit: true,
      markVerified: true,
      broadcast: false,
    });
    await reconcileHandoverRecord(h2.handoverId, ED_DOCTOR.displayName);
    const qrOtherPatient = await generatePatientQRToken({
      handoverId: h2.handoverId,
      actor: ED_DOCTOR,
      origin: 'https://f2r.hospital.local',
    });
    expect(qrOtherPatient.rawToken).not.toBe(qr1.rawToken);
  });

  it('12-15. Enforces QR token resolution, expiration, revocation, regeneration, RBAC authorization, and access logging', async () => {
    const med = await createSignedEntry('PAT-001', { id: 'rec-sec-1' });
    await saveRecord(med, false);
    const submitted = await generateUnifiedClinicalHandover('PAT-001', {
      submit: true,
      markVerified: true,
      broadcast: false,
    });
    await reconcileHandoverRecord(submitted.handoverId, ED_DOCTOR.displayName);

    const qr = await generatePatientQRToken({
      handoverId: submitted.handoverId,
      actor: ED_DOCTOR,
      ttlMs: 60 * 60 * 1000, // 1 hour
    });

    // Unauthenticated scan denied
    await expect(
      resolveQRTokenAccess({ scanInput: qr.qrPayloadUrl, actor: null })
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });

    // Unauthorized role (Admin Clerk & Triage Nurse) denied
    await expect(
      resolveQRTokenAccess({ scanInput: qr.qrPayloadUrl, actor: CLERK_USER })
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(
      resolveQRTokenAccess({ scanInput: qr.qrPayloadUrl, actor: NURSE_USER })
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    // Authorized Doctor resolves opaque QR token cleanly
    const resolved = await resolveQRTokenAccess({
      scanInput: qr.qrPayloadUrl,
      actor: ATTENDING_DOCTOR,
    });
    expect(resolved.handover.handoverId).toBe(submitted.handoverId);
    expect(resolved.tokenRecord.accessCount).toBe(1);

    // Unknown / tampered opaque token rejected with specific error
    await expect(
      resolveQRTokenAccess({
        scanInput: 'https://f2r.hospital.local/#/emergency-record/f2r_unknown_token_1234567890abcdef',
        actor: ATTENDING_DOCTOR,
      })
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN' });

    // Expiration check (simulate scan 2 hours in future)
    await expect(
      resolveQRTokenAccess({
        scanInput: qr.qrPayloadUrl,
        actor: ATTENDING_DOCTOR,
        nowMs: Date.now() + 2 * 60 * 60 * 1000,
      })
    ).rejects.toMatchObject({ code: 'EXPIRED' });

    // Issue fresh token then test Revocation & Regeneration
    const qrActive = await generatePatientQRToken({
      handoverId: submitted.handoverId,
      actor: ED_DOCTOR,
      forceNew: true,
    });
    const revoked = await revokePatientQRToken({
      tokenId: qrActive.tokenRecord.tokenId,
      actor: ED_DOCTOR,
      reason: 'Wristband replaced',
    });
    expect(revoked.status).toBe('REVOKED');

    await expect(
      resolveQRTokenAccess({
        scanInput: qrActive.qrPayloadUrl,
        actor: ATTENDING_DOCTOR,
      })
    ).rejects.toMatchObject({ code: 'REVOKED' });

    // Regenerate QR with authorized clinician -> revokes prior active tokens and issues working replacement
    const qrValidBeforeRegen = await generatePatientQRToken({
      handoverId: submitted.handoverId,
      actor: ED_DOCTOR,
    });
    const regenerated = await regeneratePatientQRToken({
      handoverId: submitted.handoverId,
      actor: ED_DOCTOR,
    });
    expect(regenerated.rawToken).not.toBe(qrValidBeforeRegen.rawToken);

    await expect(
      resolveQRTokenAccess({
        scanInput: qrValidBeforeRegen.qrPayloadUrl,
        actor: ATTENDING_DOCTOR,
      })
    ).rejects.toMatchObject({ code: 'REVOKED' });

    const resolvedRegen = await resolveQRTokenAccess({
      scanInput: regenerated.qrPayloadUrl,
      actor: ATTENDING_DOCTOR,
    });
    expect(resolvedRegen.handover.handoverId).toBe(submitted.handoverId);

    const logs = await getQRAccessLogs(submitted.handoverId);
    expect(logs.some((l) => l.outcome === 'GRANTED')).toBe(true);
    expect(logs.some((l) => l.outcome === 'QR_REVOKED')).toBe(true);
    expect(logs.some((l) => l.outcome === 'QR_REGENERATED')).toBe(true);
    expect(logs.some((l) => l.outcome === 'DENIED_REVOKED')).toBe(true);
  });

  it('16-17. Executes full offline Paramedic -> ED -> Doctor end-to-end handover & acknowledgment workflow', async () => {
    const patient = await createPatient('Trauma Case');
    const profile = await getPatientClinicalProfile(patient.id);
    profile.identification.fullName = 'Elena Vance';
    profile.identification.age = 36;
    profile.identification.gender = 'Female';
    profile.identification.identificationStatus = 'Identified';
    profile.emergency.emergencyType = 'Trauma / MVC';
    profile.emergency.chiefComplaint = 'Severe right lower extremity hemorrhage';
    profile.emergency.incidentLocation = 'I-95 Milepost 42';
    profile.emergency.mechanismOfInjury = 'Motorcycle collision at 45 mph';
    profile.medicalHistory.knownAllergies = 'Sulfa drugs';
    profile.medicalHistory.existingConditions = 'None reported';
    profile.clinicalAssessment.consciousnessLevel = 'Alert';
    profile.clinicalAssessment.airwayCondition = 'Patent';
    profile.clinicalAssessment.breathingCondition = 'Labored / Dyspnea';
    profile.clinicalAssessment.circulation = 'Bleeding controlled';
    profile.clinicalAssessment.paramedicAssessmentNotes =
      'Tourniquet applied at 10:04 with immediate hemostasis.';
    profile.paramedicDetails.paramedicId = 'PM-0412';
    profile.paramedicDetails.hospitalDestination = 'Trauma Bay 1';
    await savePatientClinicalProfile(profile);

    await addVitalSignObservation(patient.id, {
      bloodPressureSystolic: 94,
      bloodPressureDiastolic: 60,
      heartRate: 122,
      respiratoryRate: 24,
      spo2: 94,
      temperature: 36.6,
      temperatureUnit: 'C',
      gcs: 15,
      bloodGlucose: 118,
      source: 'manual',
    });

    // Offline AI/NLP clinical extraction for medication & procedure
    const medParsed = await extractMedicationNER('Gave 1 g TXA IV for trauma bleeding');
    expect(medParsed.drug).toBe('Tranexamic Acid');

    const procParsed = await extractMedicationNER('Applied tourniquet to right leg for trauma bleeding');
    expect(procParsed.isProcedure).toBe(true);

    const medEntry = await createSignedEntry(patient.id, {
      id: 'rec-e2e-txa',
      drug: medParsed.drug!,
      dose: medParsed.dose!,
      unit: medParsed.unit!,
      route: medParsed.route || 'IV',
      reason: medParsed.reason || 'trauma / bleeding',
      rawText: medParsed.rawText,
      extractionSource: 'fallback-parser',
    });
    const procEntry = await createSignedEntry(patient.id, {
      id: 'rec-e2e-tq',
      drug: procParsed.procedureName!,
      procedureName: procParsed.procedureName!,
      isProcedure: true,
      dose: 1,
      unit: 'N/A',
      route: 'N/A',
      reason: procParsed.reason || 'trauma / bleeding',
      rawText: procParsed.rawText,
      extractionSource: 'fallback-parser',
    });

    await saveRecord(medEntry, false);
    await saveRecord(procEntry, false);

    // Paramedic submits unified clinical handover
    const submitted = await generateUnifiedClinicalHandover(patient.id, {
      submit: true,
      markVerified: true,
      broadcast: true,
    });
    expect(submitted.verifiedRecords).toHaveLength(2);
    expect(submitted.clinicalProfile.vitals).toHaveLength(1);
    expect(submitted.status).toBe('SUBMITTED');

    // ED receives, accepts & reconciles, and generates QR
    const reconciled = await reconcileHandoverRecord(submitted.handoverId, ED_DOCTOR.displayName);
    expect(reconciled?.edReconciled).toBe(true);

    const generatedQR = await generatePatientQRToken({
      handoverId: submitted.handoverId,
      actor: ED_DOCTOR,
    });

    // Doctor authenticates via local demo credentials, scans QR, reviews, and acknowledges
    const authedDoctor = authenticateDemoClinician('DR-402', '2468');
    expect(authedDoctor?.role).toBe('ATTENDING_DOCTOR');

    const doctorView = await resolveQRTokenAccess({
      scanInput: generatedQR.qrPayloadUrl,
      actor: authedDoctor,
    });
    expect(doctorView.handover.clinicalProfile.identification.fullName).toBe('Elena Vance');
    expect(doctorView.handover.verifiedRecords).toHaveLength(2);

    const acknowledged = await doctorAcknowledgeQRHandover({
      handoverId: doctorView.handover.handoverId,
      tokenId: doctorView.tokenRecord.tokenId,
      actor: authedDoctor,
    });
    expect(acknowledged.doctorAcknowledged).toBe(true);
    expect(acknowledged.status).toBe('ACKNOWLEDGED');

    const persisted = await getHandoverById(submitted.handoverId);
    expect(persisted?.status).toBe('ACKNOWLEDGED');

    // Re-running handover generation/reconciliation on same encounter creates NO duplicate patient handover
    const recompiled = await generateUnifiedClinicalHandover(patient.id, {
      submit: false,
      markVerified: true,
      broadcast: false,
    });
    expect(recompiled.handoverId).toBe(submitted.handoverId);
    const allHandovers = await getAllHandoverRecords();
    expect(allHandovers.filter((h) => h.patientId === patient.id)).toHaveLength(1);

    // Invalid token throws QRHandoverError
    await expect(
      resolveQRTokenAccess({
        scanInput: 'not-a-valid-qr',
        actor: authedDoctor,
      })
    ).rejects.toBeInstanceOf(QRHandoverError);
  });

  it('18. Cross-device Phone QR scan (Web Handover QR + Offline Phone Text QR) decodes full patient details without IndexedDB', async () => {
    const profile = await getPatientClinicalProfile('PAT-001');
    profile.identification.fullName = 'Maya Sharma';
    profile.identification.age = 29;
    profile.identification.gender = 'Female';
    profile.identification.identificationStatus = 'Identified';
    profile.emergency.emergencyType = 'Anaphylaxis';
    profile.emergency.chiefComplaint = 'Severe throat tightness and hives';
    profile.medicalHistory.knownAllergies = 'Peanuts';
    profile.medicalHistory.existingConditions = 'Mild asthma';
    profile.clinicalAssessment.consciousnessLevel = 'Alert';
    profile.clinicalAssessment.airwayCondition = 'Stridor / Swelling';
    profile.clinicalAssessment.paramedicAssessmentNotes = 'IM epinephrine given in right vastus lateralis';
    profile.paramedicDetails.paramedicId = 'PM-771';
    await savePatientClinicalProfile(profile);

    await addVitalSignObservation('PAT-001', {
      bloodPressureSystolic: 98,
      bloodPressureDiastolic: 64,
      heartRate: 126,
      respiratoryRate: 26,
      spo2: 93,
      temperature: 37.1,
      temperatureUnit: 'C',
      gcs: 15,
      bloodGlucose: 102,
      source: 'manual',
    });

    const epi = await createSignedEntry('PAT-001', {
      id: 'rec-phone-1',
      drug: 'Epinephrine',
      dose: 0.5,
      unit: 'mg',
      route: 'IM',
      reason: 'anaphylaxis',
      rawText: 'Gave 0.5 mg epinephrine IM for anaphylaxis',
    });
    await saveRecord(epi, false);

    const submitted = await generateUnifiedClinicalHandover('PAT-001', {
      submit: true,
      markVerified: true,
      broadcast: false,
    });
    await reconcileHandoverRecord(submitted.handoverId, ED_DOCTOR.displayName);

    const qrResult = await generatePatientQRToken({
      handoverId: submitted.handoverId,
      actor: ED_DOCTOR,
      origin: 'https://f2r-field-to-record.onrender.com',
    });

    // Helper to encode & scan a QR matrix with jsQR
    const scanViaJsQR = (payload: string) => {
      const qrMatrix = QRCode.create(payload, { errorCorrectionLevel: 'L' });
      const scale = 4;
      const quiet = 4;
      const modules = qrMatrix.modules.size;
      const imgSize = (modules + quiet * 2) * scale;
      const rgba = new Uint8ClampedArray(imgSize * imgSize * 4);
      rgba.fill(255);
      for (let r = 0; r < modules; r++) {
        for (let c = 0; c < modules; c++) {
          if (qrMatrix.modules.get(r, c)) {
            for (let dy = 0; dy < scale; dy++) {
              for (let dx = 0; dx < scale; dx++) {
                const py = (r + quiet) * scale + dy;
                const px = (c + quiet) * scale + dx;
                const idx = (py * imgSize + px) * 4;
                rgba[idx] = 15;
                rgba[idx + 1] = 23;
                rgba[idx + 2] = 42;
                rgba[idx + 3] = 255;
              }
            }
          }
        }
      }
      return jsQR(rgba, imgSize, imgSize)?.data || null;
    };

    // 1. Scan Web Handover Link QR and decode on a simulated separate phone (empty IndexedDB!)
    const decodedWebUrl = scanViaJsQR(qrResult.qrWebHandoverUrl);
    expect(decodedWebUrl).toBe(qrResult.qrWebHandoverUrl);

    await resetDatabaseInstanceForTests();
    await ensureDefaultPatient();
    await clearAllRecords();

    const phoneDecoded = await decodeEncryptedHandoverQRPayload(decodedWebUrl!);
    expect(phoneDecoded).not.toBeNull();
    expect(phoneDecoded!.handover.clinicalProfile.identification.fullName).toBe('Maya Sharma');
    expect(phoneDecoded!.handover.clinicalProfile.identification.age).toBe(29);
    expect(phoneDecoded!.handover.clinicalProfile.identification.gender).toBe('Female');
    expect(phoneDecoded!.handover.clinicalProfile.emergency.chiefComplaint).toBe(
      'Severe throat tightness and hives'
    );
    expect(phoneDecoded!.handover.clinicalProfile.medicalHistory.knownAllergies).toBe('Peanuts');
    expect(phoneDecoded!.handover.clinicalProfile.vitals[0].heartRate).toBe(126);
    expect(phoneDecoded!.handover.verifiedRecords[0].drug).toBe('Epinephrine');
    expect(phoneDecoded!.handover.edReconciled).toBe(true);

    // 2. Scan Offline Phone Text QR and verify emergency details appear
    const decodedText = scanViaJsQR(qrResult.qrTextPayload);
    expect(decodedText).toContain('Maya Sharma');
    expect(decodedText).toContain('29 years');
    expect(decodedText).toContain('Peanuts');
    expect(decodedText).toContain('Epinephrine');
    expect(decodedText).toContain('BP 98/64');
    expect(decodedText).toContain('RECONCILED');

    // Keep sync encodeHandoverQRPayload (z_ deflated or p_ compact) & formatHandoverQRText verified
    const directEncoded = encodeHandoverQRPayload(submitted);
    expect(directEncoded.startsWith('z_') || directEncoded.startsWith('p_')).toBe(true);
    expect(decodeHandoverQRPayload(directEncoded)?.handover.patientId).toBe('PAT-001');
    expect(formatHandoverQRText(submitted)).toContain('Maya Sharma');
  });

  it('19-20. Paramedic generates QR prior to ED reconciliation; ED decodes Offline Phone Text QR & Web Link QR and rejects invalid/malformed QRs', async () => {
    const profile = await getPatientClinicalProfile('PAT-001');
    profile.identification.fullName = 'Arjun Verma';
    profile.identification.age = 47;
    profile.identification.gender = 'Male';
    profile.identification.identificationStatus = 'Identified';
    profile.emergency.emergencyType = 'Cardiac';
    profile.emergency.chiefComplaint = 'Crushing substernal chest pain';
    profile.medicalHistory.knownAllergies = 'Morphine';
    profile.medicalHistory.existingConditions = 'Hypertension';
    profile.medicalHistory.currentMedications = 'Metoprolol';
    profile.clinicalAssessment.consciousnessLevel = 'Alert';
    profile.clinicalAssessment.airwayCondition = 'Patent';
    profile.clinicalAssessment.breathingCondition = 'Labored / Dyspnea';
    profile.clinicalAssessment.circulation = 'Weak / Thready pulse';
    profile.clinicalAssessment.paramedicAssessmentNotes = 'Diaphoretic, ST elevation in V2-V4';
    profile.paramedicDetails.paramedicId = 'PM-512';
    profile.paramedicDetails.ambulanceId = 'MEDIC-09';
    profile.paramedicDetails.hospitalDestination = 'Cardiac Cath / Trauma Bay 1';
    await savePatientClinicalProfile(profile);

    await addVitalSignObservation('PAT-001', {
      bloodPressureSystolic: 152,
      bloodPressureDiastolic: 94,
      heartRate: 108,
      respiratoryRate: 22,
      spo2: 95,
      temperature: 36.7,
      temperatureUnit: 'C',
      gcs: 15,
      bloodGlucose: 110,
      source: 'manual',
    });

    const aspirin = await createSignedEntry('PAT-001', {
      id: 'rec-paramedic-aspirin',
      drug: 'Aspirin',
      dose: 324,
      unit: 'mg',
      route: 'oral',
      reason: 'chest pain',
      rawText: 'Gave 324 mg aspirin oral for chest pain',
    });
    const ecg = await createSignedEntry('PAT-001', {
      id: 'rec-paramedic-ecg',
      drug: '12-Lead ECG',
      procedureName: '12-Lead ECG',
      isProcedure: true,
      dose: 1,
      unit: 'N/A',
      route: 'N/A',
      reason: 'chest pain',
      rawText: 'Acquired 12-lead ECG',
    });
    await saveRecord(aspirin, false);
    await saveRecord(ecg, false);

    // Paramedic compiles and submits handover (NOT yet ED-reconciled)
    const paramedicHandover = await generateUnifiedClinicalHandover('PAT-001', {
      submit: true,
      markVerified: true,
      broadcast: false,
    });
    expect(paramedicHandover.edReconciled).toBe(false);

    // Paramedic CAN generate QR directly without waiting for ED reconciliation
    const paramedicQR = await generateParamedicPatientQRToken({
      handoverId: paramedicHandover.handoverId,
      actor: DEFAULT_PARAMEDIC_ACTOR,
    });
    expect(paramedicQR.qrTextPayload).toContain('Arjun Verma');
    expect(paramedicQR.qrEncryptedPayload.startsWith('e2_')).toBe(true);
    expect(paramedicQR.qrWebHandoverUrl).toContain('#/handover/e2_');

    // Offline Encrypted QR (AES-256-GCM + pako DEFLATE) resolution in ED
    const edEncryptedScan = await resolveEDScannedQR({
      scanInput: paramedicQR.qrEncryptedPayload,
      actor: ED_DOCTOR,
    });
    expect(edEncryptedScan.sourceType).toBe('encrypted-qr');
    expect(edEncryptedScan.handover.patientId).toBe('PAT-001');
    expect(edEncryptedScan.handover.clinicalProfile.identification.fullName).toBe('Arjun Verma');
    expect(edEncryptedScan.handover.verifiedRecords.length).toBeGreaterThanOrEqual(2);

    // Offline Phone Text QR parsing & ED local resolution
    const parsedText = parseHandoverQRText(paramedicQR.qrTextPayload);
    expect(parsedText).not.toBeNull();
    expect(parsedText!.handover.clinicalProfile.identification.fullName).toBe('Arjun Verma');
    expect(parsedText!.handover.clinicalProfile.identification.age).toBe(47);
    expect(parsedText!.handover.clinicalProfile.medicalHistory.knownAllergies).toBe('Morphine');
    expect(parsedText!.handover.clinicalProfile.vitals[0].bloodPressureSystolic).toBe(152);
    expect(parsedText!.handover.clinicalProfile.vitals[0].spo2).toBe(95);

    const edTextScan = await resolveEDScannedQR({
      scanInput: paramedicQR.qrTextPayload,
      actor: ED_DOCTOR,
    });
    expect(edTextScan.sourceType).toBe('phone-text-qr');
    expect(edTextScan.handover.patientId).toBe('PAT-001');
    expect(edTextScan.handover.verifiedRecords.length).toBeGreaterThanOrEqual(2);

    // ED resolves Encrypted Web Record Link QR locally as well
    const edWebScan = await resolveEDScannedQR({
      scanInput: paramedicQR.qrWebHandoverUrl,
      actor: ED_DOCTOR,
    });
    expect(edWebScan.sourceType).toBe('encrypted-qr');
    expect(edWebScan.handover.clinicalProfile.identification.fullName).toBe('Arjun Verma');

    // Invalid / malformed / blank QRs are rejected cleanly with QRHandoverError
    await expect(
      resolveEDScannedQR({ scanInput: '   ', actor: ED_DOCTOR })
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN' });

    await expect(
      resolveEDScannedQR({ scanInput: 'https://example.com/random-qr', actor: ED_DOCTOR })
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN' });

    await expect(
      resolveEDScannedQR({ scanInput: 'F2R EMERGENCY HANDOVER\nCorrupted: yes', actor: ED_DOCTOR })
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN' });

    await expect(
      resolveEDScannedQR({ scanInput: 'https://f2r.app/#/handover/p_invalid_base64_payload', actor: ED_DOCTOR })
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN' });

    // Revoking Paramedic QR blocks subsequent ED Web Link QR scans
    await revokePatientQRToken({
      tokenId: paramedicQR.tokenRecord.tokenId,
      actor: DEFAULT_PARAMEDIC_ACTOR,
      reason: 'Superseded handover details',
    });
    await expect(
      resolveEDScannedQR({ scanInput: paramedicQR.qrWebHandoverUrl, actor: ED_DOCTOR })
    ).rejects.toMatchObject({ code: 'REVOKED' });
  });

  it('21. Enforces strict two-view role separation: Paramedic generates QR (no scanner); ED scans QR via html5-qrcode (no generator)', () => {
    const componentsDir = path.resolve(__dirname, '../../components');
    const captureSrc = readFileSync(path.join(componentsDir, 'CaptureTab.tsx'), 'utf8');
    const clinicalSrc = readFileSync(path.join(componentsDir, 'PatientClinicalInfoTab.tsx'), 'utf8');
    const qrModalSrc = readFileSync(path.join(componentsDir, 'PatientQRModal.tsx'), 'utf8');
    const edDashboardSrc = readFileSync(path.join(componentsDir, 'HospitalDashboard.tsx'), 'utf8');
    const edScannerSrc = readFileSync(path.join(componentsDir, 'EDQRScannerPanel.tsx'), 'utf8');
    const headerSrc = readFileSync(path.join(componentsDir, 'Header.tsx'), 'utf8');

    // Paramedic generates QR and contains NO QR scanner
    expect(captureSrc).toContain('GENERATE PATIENT QR');
    expect(clinicalSrc).toContain('GENERATE PATIENT QR');
    expect(captureSrc).not.toContain('EDQRScannerPanel');
    expect(captureSrc).not.toContain('html5-qrcode');
    expect(clinicalSrc).not.toContain('EDQRScannerPanel');
    expect(clinicalSrc).not.toContain('html5-qrcode');
    expect(qrModalSrc).not.toContain('Preview Scanned Record');

    // Emergency Dept scans QR via html5-qrcode and contains NO QR generator
    expect(edDashboardSrc).toContain('EDQRScannerPanel');
    expect(edDashboardSrc).not.toContain('PatientQRModal');
    expect(edDashboardSrc).not.toContain('GENERATE PATIENT QR');
    expect(edDashboardSrc).not.toContain('generatePatientQRToken');
    expect(edScannerSrc).toContain('html5-qrcode');
    expect(edScannerSrc).toContain('SCAN PATIENT QR');

    // Strictly two views (Paramedic & Emergency Dept)
    expect(headerSrc).not.toContain('Doctor Portal');
    expect(headerSrc).not.toContain('Doctor View');

    // Clean ED Print Record stylesheet & chrome hiding rules
    const cssSrc = readFileSync(path.resolve(__dirname, '../../index.css'), 'utf8');
    expect(cssSrc).toContain('@page');
    expect(cssSrc).toContain('size: A4 portrait');
    expect(cssSrc).toContain('#ed-scanned-patient-record.ed-print-document');
    expect(headerSrc).toContain('print:hidden');
    expect(edDashboardSrc).toContain('print:hidden');
    const handoverDocSrc = readFileSync(
      path.resolve(__dirname, '../../components/HandoverDocumentView.tsx'),
      'utf8'
    );
    expect(edScannerSrc).toContain('HandoverDocumentView');
    expect(handoverDocSrc).toContain('ed-print-document');
    expect(handoverDocSrc).toContain('F2R · Field-to-Record Emergency Patient Handover');
  });

  it('22-24. Optimizes emergency payload with pako DEFLATE + AES-256-GCM, omits uncollected history/unknown negatives, measures byte savings, and rejects tampered/wrong-key payloads', async () => {
    const sharedKey = generateAndProvisionQRKey().rawKeyBase64Url;

    // Critical patient with NO allergy or past medical history collected
    const profile = await getPatientClinicalProfile('PAT-001');
    profile.identification.fullName = 'Crit Patient';
    profile.identification.age = 62;
    profile.identification.gender = 'Male';
    profile.identification.identificationStatus = 'Identified';
    profile.emergency.emergencyType = 'Cardiac Arrest / STEMI';
    profile.emergency.chiefComplaint = 'Unresponsive after witnessed collapse';
    profile.clinicalAssessment.consciousnessLevel = 'Unresponsive';
    profile.clinicalAssessment.airwayCondition = 'Secured (ETT/SGA)';
    profile.clinicalAssessment.paramedicAssessmentNotes = 'ROSC achieved after 1 shock';
    // Lengthy background / home medications that MUST be excluded from emergency QR
    profile.medicalHistory.knownAllergies = '';
    profile.medicalHistory.existingConditions = '';
    profile.medicalHistory.currentMedications = 'Atorvastatin 40mg daily, Lisinopril 20mg, Metformin 1000mg BID';
    profile.medicalHistory.relevantHistory = 'Prior appendectomy 1998, remote ACL repair';
    profile.paramedicDetails.paramedicId = 'PM-909';
    profile.paramedicDetails.ambulanceId = 'ALS-12';
    await savePatientClinicalProfile(profile);

    await addVitalSignObservation('PAT-001', {
      bloodPressureSystolic: 92,
      bloodPressureDiastolic: 58,
      heartRate: 114,
      respiratoryRate: 16,
      spo2: 96,
      temperature: 36.4,
      temperatureUnit: 'C',
      gcs: 6,
      bloodGlucose: 140,
      source: 'manual',
    });

    const amio = await createSignedEntry('PAT-001', {
      id: 'rec-opt-amio',
      drug: 'Amiodarone',
      dose: 300,
      unit: 'mg',
      route: 'IV',
      reason: 'cardiac arrest',
    });
    const defib = await createSignedEntry('PAT-001', {
      id: 'rec-opt-defib',
      drug: 'Defibrillation',
      procedureName: 'Defibrillation 200J',
      isProcedure: true,
      dose: 200,
      unit: 'J',
      route: 'N/A',
      reason: 'cardiac arrest',
    });
    await saveRecord(amio, false);
    await saveRecord(defib, false);

    const handover = await generateUnifiedClinicalHandover('PAT-001', {
      submit: true,
      markVerified: true,
      broadcast: false,
    });

    // Verify compact JSON strips empty values & lengthy background meds/history
    const compact = buildCompactEmergencyPayload(handover);
    const compactStr = JSON.stringify(compact);
    expect(compactStr).not.toContain('Atorvastatin');
    expect(compactStr).not.toContain('appendectomy');
    expect(compactStr).not.toContain('"ks"'); // no empty allergy/history block fabricated

    const { encryptedPayload, metrics } = await encodeEncryptedHandoverQRPayload(handover);
    expect(encryptedPayload.startsWith('e2_')).toBe(true);
    // Encryption key is NEVER embedded inside QR payload
    expect(encryptedPayload).not.toContain(sharedKey);

    // Byte size measurement checks: optimization reduces size substantially
    expect(metrics.unoptimizedJsonBytes).toBeGreaterThan(metrics.compactJsonBytes);
    expect(metrics.compressedBytes).toBeLessThanOrEqual(metrics.compactJsonBytes);
    expect(metrics.encryptedPayloadBytes).toBeLessThan(metrics.unoptimizedJsonBytes);
    expect(metrics.savingsVsUnoptimizedPct).toBeGreaterThan(20);

    // Clear local IndexedDB to simulate a separate offline ED device scanning the encrypted QR
    await resetDatabaseInstanceForTests();
    await ensureDefaultPatient();
    await clearAllRecords();

    // Offline ED decode + decrypt + decompress preserves essential emergency fields
    // and keeps unknown allergy/history blank rather than representing it as negative
    const scanned = await resolveEDScannedQR({
      scanInput: encryptedPayload,
      actor: ED_DOCTOR,
    });
    expect(scanned.sourceType).toBe('encrypted-qr');
    expect(scanned.handover.clinicalProfile.identification.fullName).toBe('Crit Patient');
    expect(scanned.handover.clinicalProfile.identification.age).toBe(62);
    expect(scanned.handover.clinicalProfile.emergency.chiefComplaint).toBe(
      'Unresponsive after witnessed collapse'
    );
    expect(scanned.handover.clinicalProfile.vitals[0].heartRate).toBe(114);
    expect(scanned.handover.clinicalProfile.vitals[0].gcs).toBe(6);
    expect(scanned.handover.clinicalProfile.clinicalAssessment.consciousnessLevel).toBe('Unresponsive');
    expect(scanned.handover.clinicalProfile.medicalHistory.knownAllergies).toBe('');
    expect(scanned.handover.clinicalProfile.medicalHistory.currentMedications).toBe('');
    expect(scanned.handover.verifiedRecords.map((r) => r.drug)).toContain('Amiodarone');
    expect(scanned.handover.verifiedRecords.map((r) => r.procedureName || r.drug)).toContain(
      'Defibrillation 200J'
    );

    // Tampered AES-256-GCM ciphertext must be rejected cleanly
    const midIdx = Math.floor(encryptedPayload.length / 2);
    const flippedChar = encryptedPayload[midIdx] === 'A' ? 'B' : 'A';
    const tamperedPayload =
      encryptedPayload.slice(0, midIdx) + flippedChar + encryptedPayload.slice(midIdx + 1);
    await expect(
      resolveEDScannedQR({ scanInput: tamperedPayload, actor: ED_DOCTOR })
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN' });

    // Mismatched provisioned AES-256-GCM key must be rejected cleanly
    generateAndProvisionQRKey();
    await expect(
      resolveEDScannedQR({ scanInput: encryptedPayload, actor: ED_DOCTOR })
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN' });

    // Missing provisioned key must be rejected cleanly
    clearProvisionedQRKeys({ disableAutoProvision: true });
    await expect(
      resolveEDScannedQR({ scanInput: encryptedPayload, actor: ED_DOCTOR })
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    // Re-provision shared key -> decrypts successfully again (even if clipboard copy wrapped/quoted)
    provisionQRHandoverKey(sharedKey);
    const wrappedCopy = `  "${encryptedPayload.slice(0, 20)}\n${encryptedPayload.slice(20)}"  `;
    const wrappedLink = `http://localhost:5173/#/handover/${encryptedPayload}\n`;
    const reVerified = await resolveEDScannedQR({
      scanInput: wrappedCopy,
      actor: ED_DOCTOR,
    });
    expect(reVerified.handover.patientId).toBe('PAT-001');
    const linkVerified = await resolveEDScannedQR({
      scanInput: wrappedLink,
      actor: ED_DOCTOR,
    });
    expect(linkVerified.handover.patientId).toBe('PAT-001');

    // Passphrase pairing across browsers/devices
    await provisionQRHandoverPassphrase('Metro-EMS-2026');
    const pairedPayload = await encodeEncryptedHandoverQRPayload(handover);
    clearProvisionedQRKeys({ disableAutoProvision: true });
    await provisionQRHandoverPassphrase('Metro-EMS-2026');
    const pairedDecoded = await resolveEDScannedQR({
      scanInput: `http://localhost:5173/#/handover/${pairedPayload.encryptedPayload}`,
      actor: ED_DOCTOR,
    });
    expect(pairedDecoded.handover.clinicalProfile.identification.fullName).toBe('Crit Patient');
  });
});
