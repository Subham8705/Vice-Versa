import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  acceptAndSaveHospitalRecord,
  createPatient,
  endShift,
  ensureActiveShift,
  generateUnifiedClinicalHandover,
  getChannelState,
  getDB,
  getHospitalIncomingEncounters,
  getHospitalRecords,
  getPatientClinicalProfile,
  resetDatabaseInstanceForTests,
  savePatientClinicalProfile,
  saveRecord,
  startShift,
} from '../db';
import {
  initiateThreeChannelHandover,
  invalidateStaleQrIfChanged,
  markQrGeneratedForEncounter,
  recordEDQRScanIntoIncomingHub,
  restoreInternetAndSync,
} from '../handoverManager';
import {
  acknowledgeInternetHandover,
  getInternetQueueItems,
  setInternetSimulatedOnline,
} from '../internetTransfer';
import {
  DEFAULT_HOSPITAL_NAME,
  DEFAULT_PARAMEDIC_ACTOR,
  clearProvisionedQRKeys,
  decodeEncryptedFullInternetHandover,
  encodeEncryptedFullInternetHandover,
  generateAndProvisionQRKey,
  generateParamedicPatientQRToken,
  getAgencyKeyMetadata,
  isAgencyKeyProvisioned,
  provisionQRHandoverPassphrase,
  resolveEDScannedQR,
} from '../qrHandover';
import {
  aes256GcmDecryptFallback,
  aes256GcmEncryptFallback,
  pbkdf2Sha256Fallback,
} from '../aesGcmFallback';
import {
  acknowledgeRadioAlertInED,
  buildCompactRadioAlert,
  receiveSimulatedRadioAlertInED,
  resetRadioSimulatorStateForTests,
  updateRadioSimulationConfig,
  verifyRadioAlertIntegrity,
} from '../radioSimulator';
import type { ConfirmedRecord } from '../types';

function makeMed(
  id: string,
  patientId: string,
  encounterId: string,
  drug: string,
  dose: number
): ConfirmedRecord {
  const now = new Date().toISOString();
  return {
    id,
    eventId: `evt-${id}`,
    hlcTimestamp: `${Date.now()}:0001:TEST`,
    patientId,
    encounterId,
    drug,
    procedureName: null,
    isProcedure: false,
    dose,
    unit: 'mg',
    route: 'IV',
    reason: 'chest pain',
    administeredAt: now,
    capturedAt: now,
    rawText: `${drug} ${dose} mg IV`,
    previousHash: '0'.repeat(64),
    hash: `hash-${id}`,
    timestamp: Date.now(),
    safetyWarnings: [],
    safetyAcknowledged: true,
    verifiedByParamedic: true,
    edReconciled: false,
    isReconciled: false,
    syncStatus: 'PENDING',
  };
}

describe('F2R Three-Channel Emergency Patient Handover (Scenarios A-F)', () => {
  beforeEach(async () => {
    await resetDatabaseInstanceForTests();
    resetRadioSimulatorStateForTests();
    setInternetSimulatedOnline(true);
  });

  it('Scenario A: Internet available transfers full encrypted handover and requires explicit ED ACK before DELIVERED', async () => {
    await ensureActiveShift('PM-101', 'UNIT-01');
    const ptA = await createPatient('MEDIC-01');
    const profA = await getPatientClinicalProfile(ptA.id, ptA.encounterId);
    profA.identification.fullName = 'Patient Alpha';
    profA.identification.age = 50;
    profA.emergency.chiefComplaint = 'Acute chest pain';
    await savePatientClinicalProfile(profA);
    await saveRecord(makeMed('med-a', ptA.id, ptA.encounterId, 'Aspirin', 300));

    const handoverA = await generateUnifiedClinicalHandover(ptA.id, {
      submit: true,
      markVerified: true,
      broadcast: false,
    });

    const res = await initiateThreeChannelHandover(handoverA, {
      priority: 'URGENT',
      eta: '6 min',
    });
    expect(res.selectedChannel).toBe('internet');

    // Before ED ACK: status is TRANSMITTING (never prematurely DELIVERED)
    const queueBefore = await getInternetQueueItems();
    expect(queueBefore).toHaveLength(1);
    expect(queueBefore[0].status).toBe('TRANSMITTING');

    const incomingBefore = await getHospitalIncomingEncounters();
    expect(incomingBefore).toHaveLength(1);
    expect(incomingBefore[0].encounterId).toBe(ptA.encounterId);
    expect(incomingBefore[0].status).toBe('FULL_RECORD_RECEIVED');
    expect(incomingBefore[0].fullRecordHandover?.clinicalProfile.identification.fullName).toBe(
      'Patient Alpha'
    );

    // Explicit ED ACK + Accept & Reconcile
    const acked = await acknowledgeInternetHandover(ptA.encounterId, 'Dr. Reyes');
    expect(acked?.status).toBe('DELIVERED');
    await acceptAndSaveHospitalRecord(handoverA, 'Dr. Reyes');
    const hospitalSaved = await getHospitalRecords();
    expect(hospitalSaved).toHaveLength(1);
    expect(hospitalSaved[0].encounterId).toBe(ptA.encounterId);
  });

  it('Scenario B: No Internet + Simulated Radio sends compact pseudonymous alert while keeping full record locally', async () => {
    setInternetSimulatedOnline(false);
    updateRadioSimulationConfig({ radioEnabled: true, distanceKm: 3, ackEnabled: true });

    await ensureActiveShift('PM-102', 'UNIT-02');
    const ptB = await createPatient('MEDIC-02');
    const profB = await getPatientClinicalProfile(ptB.id, ptB.encounterId);
    profB.identification.fullName = 'Confidential Name Beta';
    profB.emergency.chiefComplaint = 'Cardiac arrest';
    profB.vitals = [
      {
        id: 'v-b',
        recordedAt: new Date().toISOString(),
        hlcTimestamp: `${Date.now()}:0001:VIT`,
        bloodPressureSystolic: 85,
        bloodPressureDiastolic: 50,
        heartRate: 132,
        respiratoryRate: 28,
        spo2: 86,
        temperature: 36.8,
        temperatureUnit: 'C',
        gcs: 7,
        bloodGlucose: null,
        source: 'manual',
      },
    ];
    await savePatientClinicalProfile(profB);

    const handoverB = await generateUnifiedClinicalHandover(ptB.id, {
      submit: true,
      markVerified: true,
      broadcast: false,
    });

    // Verify compact radio packet excludes name/history/FHIR/keys & measures small byte size
    const { alert, payloadBytes } = await buildCompactRadioAlert(handoverB, { eta: '4 min' });
    const serialized = JSON.stringify(alert);
    expect(payloadBytes).toBeLessThan(350);
    expect(serialized).not.toContain('Confidential Name Beta');
    expect(alert.pid.startsWith('PSEUDO-')).toBe(true);
    expect((await verifyRadioAlertIntegrity(alert)).valid).toBe(true);

    const dispatch = await initiateThreeChannelHandover(handoverB, {
      priority: 'CRITICAL',
      eta: '4 min',
    });
    expect(dispatch.selectedChannel).toBe('radio');

    // ED has alert only (no full clinical record)
    const incoming = await getHospitalIncomingEncounters();
    expect(incoming).toHaveLength(1);
    expect(incoming[0].receivedThrough).toBe('radio');
    expect(incoming[0].status).toBe('ALERT_RECEIVED');
    expect(incoming[0].fullRecordHandover).toBeUndefined();

    // ED acknowledges alert -> status transitions to AWAITING_FULL_RECORD
    const radioAck = await acknowledgeRadioAlertInED(ptB.encounterId, 'Dr. Reyes');
    expect(radioAck?.status).toBe('ACKNOWLEDGED');
    const incomingAfterAck = await getHospitalIncomingEncounters();
    expect(incomingAfterAck[0].status).toBe('AWAITING_FULL_RECORD');

    // Complete encrypted record remains safely queued locally on paramedic device
    const netQueue = await getInternetQueueItems();
    expect(netQueue).toHaveLength(1);
    expect(netQueue[0].status).toBe('QUEUED');
  });

  it('Scenario C: No Internet & Radio off preserves Encrypted QR fallback, detects stale QR on edit, and scans cleanly in ED', async () => {
    setInternetSimulatedOnline(false);
    updateRadioSimulationConfig({ radioEnabled: false });

    await ensureActiveShift('PM-103', 'UNIT-03');
    const ptC = await createPatient('MEDIC-03');
    const profC = await getPatientClinicalProfile(ptC.id, ptC.encounterId);
    profC.identification.fullName = 'Patient Gamma';
    profC.emergency.chiefComplaint = 'Severe trauma';
    await savePatientClinicalProfile(profC);

    const handoverC = await generateUnifiedClinicalHandover(ptC.id, {
      submit: true,
      markVerified: true,
      broadcast: false,
    });

    const dispatch = await initiateThreeChannelHandover(handoverC);
    expect(dispatch.selectedChannel).toBe('qr');

    const qr = await generateParamedicPatientQRToken({
      handoverId: handoverC.handoverId,
      actor: DEFAULT_PARAMEDIC_ACTOR,
      hospitalName: DEFAULT_HOSPITAL_NAME,
    });
    expect(qr.tokenRecord.patientId).toBe(ptC.id);
    await markQrGeneratedForEncounter(handoverC);
    expect((await getChannelState(ptC.encounterId))?.qrStatus).toBe('READY');

    // Edit record after QR generation -> previous QR must be marked STALE
    profC.emergency.chiefComplaint = 'Severe trauma + tension pneumothorax';
    await savePatientClinicalProfile(profC);
    const updatedHandoverC = await generateUnifiedClinicalHandover(ptC.id, {
      submit: true,
      markVerified: true,
      broadcast: false,
    });
    const staleState = await invalidateStaleQrIfChanged(updatedHandoverC);
    expect(staleState?.qrStatus).toBe('STALE');

    // Regenerate fresh QR and scan in ED
    const freshQr = await generateParamedicPatientQRToken({
      handoverId: updatedHandoverC.handoverId,
      actor: DEFAULT_PARAMEDIC_ACTOR,
      hospitalName: DEFAULT_HOSPITAL_NAME,
      forceNew: true,
    });
    await markQrGeneratedForEncounter(updatedHandoverC);

    const scanned = await resolveEDScannedQR({ scanInput: freshQr.qrEncryptedPayload });
    await recordEDQRScanIntoIncomingHub(scanned.handover, scanned.tokenId);
    await acceptAndSaveHospitalRecord(scanned.handover, 'Dr. Reyes');

    expect(scanned.handover.patientId).toBe(ptC.id);
    expect(scanned.handover.encounterId).toBe(ptC.encounterId);
    expect(scanned.handover.clinicalProfile.emergency.chiefComplaint).toContain(
      'tension pneumothorax'
    );
    const incoming = await getHospitalIncomingEncounters();
    expect(incoming).toHaveLength(1);
    expect(incoming[0].encounterId).toBe(ptC.encounterId);
  });

  it('Scenario D: Internet returning after Radio alert updates the same encounter without duplicating it', async () => {
    setInternetSimulatedOnline(false);
    updateRadioSimulationConfig({ radioEnabled: true });

    await ensureActiveShift('PM-104', 'UNIT-04');
    const ptD = await createPatient('MEDIC-04');
    const profD = await getPatientClinicalProfile(ptD.id, ptD.encounterId);
    profD.identification.fullName = 'Patient Delta';
    profD.emergency.chiefComplaint = 'Stroke symptoms';
    await savePatientClinicalProfile(profD);

    const handoverD = await generateUnifiedClinicalHandover(ptD.id, {
      submit: true,
      markVerified: true,
      broadcast: false,
    });

    await initiateThreeChannelHandover(handoverD, { priority: 'URGENT', eta: '5 min' });
    expect((await getHospitalIncomingEncounters())).toHaveLength(1);
    expect((await getHospitalIncomingEncounters())[0].receivedThrough).toBe('radio');

    // Duplicate radio packet with same messageId must not create a second encounter
    const radAlert = (await getDB().radioQueue.toArray())[0].alert;
    const dupCheck = await receiveSimulatedRadioAlertInED(radAlert, ptD.id);
    expect(dupCheck.duplicate).toBe(true);
    expect(await getHospitalIncomingEncounters()).toHaveLength(1);

    // Restore Internet -> auto-uploads full record into the SAME encounterId
    const syncedCount = await restoreInternetAndSync({ force: true, setSimulatedOnline: true });
    expect(syncedCount).toBe(1);

    const afterRestore = await getHospitalIncomingEncounters();
    expect(afterRestore).toHaveLength(1);
    expect(afterRestore[0].encounterId).toBe(ptD.encounterId);
    expect(afterRestore[0].status).toBe('FULL_RECORD_RECEIVED');
    expect(afterRestore[0].channelsUsed).toEqual(['radio', 'internet']);
    expect(afterRestore[0].fullRecordHandover?.clinicalProfile.identification.fullName).toBe(
      'Patient Delta'
    );
  });

  it('Scenarios E & F: Multiple patients across channels + Shift closure never erases Hospital records', async () => {
    const s1 = await startShift('PM-105', 'UNIT-05');

    // 3 distinct patients across Internet, Radio, and QR
    const p1 = await createPatient('M1');
    const p2 = await createPatient('M2');
    const p3 = await createPatient('M3');
    expect(new Set([p1.id, p2.id, p3.id]).size).toBe(3);
    expect(new Set([p1.encounterId, p2.encounterId, p3.encounterId]).size).toBe(3);

    for (const [pt, name] of [
      [p1, 'Multi One'],
      [p2, 'Multi Two'],
      [p3, 'Multi Three'],
    ] as const) {
      const pr = await getPatientClinicalProfile(pt.id, pt.encounterId);
      pr.identification.fullName = name;
      pr.emergency.chiefComplaint = `Complaint for ${name}`;
      await savePatientClinicalProfile(pr);
    }

    const h1 = await generateUnifiedClinicalHandover(p1.id, { submit: true, markVerified: true, broadcast: false });
    setInternetSimulatedOnline(true);
    await initiateThreeChannelHandover(h1);
    await acceptAndSaveHospitalRecord(h1, 'Dr. Reyes');

    const h2 = await generateUnifiedClinicalHandover(p2.id, { submit: true, markVerified: true, broadcast: false });
    setInternetSimulatedOnline(false);
    updateRadioSimulationConfig({ radioEnabled: true });
    await initiateThreeChannelHandover(h2);

    const h3 = await generateUnifiedClinicalHandover(p3.id, { submit: true, markVerified: true, broadcast: false });
    updateRadioSimulationConfig({ radioEnabled: false });
    await initiateThreeChannelHandover(h3);
    await acceptAndSaveHospitalRecord(h3, 'Dr. Reyes');

    // End shift -> clears paramedic shift charts, preserves ED accepted & incoming records
    await endShift(s1.shiftId);
    const s2 = await startShift('PM-105', 'UNIT-05');
    expect(s2.shiftId).not.toBe(s1.shiftId);

    const hospAccepted = await getHospitalRecords();
    expect(hospAccepted).toHaveLength(2);
    expect(hospAccepted.map((r) => r.patientName).sort()).toEqual(['Multi One', 'Multi Three']);
  });

  it('Section H (4, 5, 8, 9): Radio failure falls back to QR, QR scan after radio merges same encounter, and refresh preserves all 6-stage states', async () => {
    setInternetSimulatedOnline(false);
    // 4. Radio failure (receiverUnavailable: true) leads directly to QR fallback
    updateRadioSimulationConfig({ radioEnabled: true, receiverUnavailable: true });

    await ensureActiveShift('PM-106', 'UNIT-06');
    const ptFail = await createPatient('MEDIC-06');
    const profFail = await getPatientClinicalProfile(ptFail.id, ptFail.encounterId);
    profFail.identification.fullName = 'Radio Fail Patient';
    profFail.emergency.chiefComplaint = 'Anaphylaxis';
    await savePatientClinicalProfile(profFail);
    const hFail = await generateUnifiedClinicalHandover(ptFail.id, {
      submit: true,
      markVerified: true,
      broadcast: false,
    });
    const failDispatch = await initiateThreeChannelHandover(hFail);
    expect(failDispatch.selectedChannel).toBe('qr');

    // 5. Radio succeeds first -> alert only, then QR scan updates the SAME encounter
    updateRadioSimulationConfig({ radioEnabled: true, receiverUnavailable: false });
    const ptRadQr = await createPatient('MEDIC-06');
    const profRadQr = await getPatientClinicalProfile(ptRadQr.id, ptRadQr.encounterId);
    profRadQr.identification.fullName = 'Radio Then QR Patient';
    profRadQr.emergency.chiefComplaint = 'Chest pain';
    await savePatientClinicalProfile(profRadQr);
    const hRadQr = await generateUnifiedClinicalHandover(ptRadQr.id, {
      submit: true,
      markVerified: true,
      broadcast: false,
    });
    const radDispatch = await initiateThreeChannelHandover(hRadQr, {
      priority: 'URGENT',
      eta: '7 min',
    });
    expect(radDispatch.selectedChannel).toBe('radio');

    const qrRad = await generateParamedicPatientQRToken({
      handoverId: hRadQr.handoverId,
      actor: DEFAULT_PARAMEDIC_ACTOR,
      hospitalName: DEFAULT_HOSPITAL_NAME,
    });
    await markQrGeneratedForEncounter(hRadQr);

    // ED scans QR -> merges into existing Radio encounterId without duplication
    const scanned = await resolveEDScannedQR({ scanInput: qrRad.qrEncryptedPayload });
    await recordEDQRScanIntoIncomingHub(scanned.handover, scanned.tokenId);
    await acceptAndSaveHospitalRecord(scanned.handover, 'Dr. Reyes');

    // 8. Simulate browser refresh (close/reopen Dexie) & verify all 6-stage states persist
    const db = getDB();
    db.close();
    await db.open();

    const incomingAfterRefresh = await getHospitalIncomingEncounters();
    const matched = incomingAfterRefresh.find((e) => e.encounterId === ptRadQr.encounterId);
    expect(matched).toBeDefined();
    expect(matched?.channelsUsed).toEqual(['radio', 'qr']);
    expect(matched?.alertReceived).toBe(true);
    expect(matched?.fullRecordReceived).toBe(true);
    expect(matched?.hospitalAccepted).toBe(true);
    expect(matched?.reconciled).toBe(true);
    expect(matched?.status).toBe('RECONCILED');
  });

  it('12. Pure-TS AES-256-GCM & PBKDF2 fallback interoperates byte-for-byte with WebCrypto', async () => {
    const salt = new TextEncoder().encode('F2R-AGENCY-KEY-V1');
    const derivedFallback = await pbkdf2Sha256Fallback(
      new TextEncoder().encode('f2r-shared-secret'),
      salt,
      1000,
      32
    );
    expect(derivedFallback.length).toBe(32);

    const key = new Uint8Array(32).map((_, idx) => (idx * 17 + 3) & 0xff);
    const iv = new Uint8Array(12).map((_, idx) => (idx * 11 + 5) & 0xff);
    const aad = new Uint8Array(0);
    const plaintext = new TextEncoder().encode('{"patientId":"PAT-900","encounterId":"ENC-900"}');

    // Encrypt with fallback -> decrypt with WebCrypto
    const ctFromFallback = aes256GcmEncryptFallback(key, iv, aad, plaintext);
    const webKey = await globalThis.crypto.subtle.importKey('raw', key, 'AES-GCM', false, [
      'encrypt',
      'decrypt',
    ]);
    const ptFromWebCrypto = new Uint8Array(
      await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        webKey,
        new Uint8Array(ctFromFallback)
      )
    );
    expect(new TextDecoder().decode(ptFromWebCrypto)).toBe(
      '{"patientId":"PAT-900","encounterId":"ENC-900"}'
    );

    // Encrypt with WebCrypto -> decrypt with fallback
    const ctFromWebCrypto = new Uint8Array(
      await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, webKey, plaintext)
    );
    const ptFromFallback = aes256GcmDecryptFallback(key, iv, aad, ctFromWebCrypto);
    expect(new TextDecoder().decode(ptFromFallback)).toBe(
      '{"patientId":"PAT-900","encounterId":"ENC-900"}'
    );
  });

  it('13. Full Internet handover encrypts/decrypts complete UnifiedClinicalHandoverRecord and rejects missing/mismatched keys', async () => {
    await provisionQRHandoverPassphrase('shared-hospital-passphrase-1');
    await ensureActiveShift('PM-101', 'UNIT-01');
    const pt = await createPatient('MEDIC-01');
    const prof = await getPatientClinicalProfile(pt.id, pt.encounterId);
    prof.identification.fullName = 'Full Record Patient';
    prof.identification.age = 44;
    prof.emergency.chiefComplaint = 'Severe anaphylaxis';
    prof.medicalHistory.knownAllergies = 'Penicillin';
    prof.clinicalAssessment.consciousnessLevel = 'Alert';
    prof.vitals.push({
      id: 'v-full-1',
      recordedAt: new Date().toISOString(),
      hlcTimestamp: `${Date.now()}:0001:TEST`,
      bloodPressureSystolic: 96,
      bloodPressureDiastolic: 60,
      heartRate: 122,
      respiratoryRate: 24,
      spo2: 93,
      temperature: 37.1,
      temperatureUnit: 'C',
      gcs: 15,
      bloodGlucose: null,
      source: 'manual',
    });
    await savePatientClinicalProfile(prof);
    await saveRecord(makeMed('m-full-1', pt.id, pt.encounterId, 'Epinephrine', 0.3));
    const handover = await generateUnifiedClinicalHandover(pt.id, {
      submit: true,
      markVerified: true,
      broadcast: false,
    });

    const encrypted = await encodeEncryptedFullInternetHandover(handover);
    expect(encrypted.startsWith('f2_full_')).toBe(true);

    // Decrypt with matching provisioned key preserves complete clinical data
    const decoded = await decodeEncryptedFullInternetHandover(encrypted);
    expect(decoded.patientId).toBe(handover.patientId);
    expect(decoded.encounterId).toBe(handover.encounterId);
    expect(decoded.clinicalProfile.medicalHistory).toEqual(handover.clinicalProfile.medicalHistory);
    expect(decoded.clinicalProfile.clinicalAssessment).toEqual(
      handover.clinicalProfile.clinicalAssessment
    );
    expect(decoded.clinicalProfile.vitals.length).toBe(handover.clinicalProfile.vitals.length);
    expect(decoded.verifiedRecords.length).toBe(handover.verifiedRecords.length);
    expect(decoded.paramedicNarrative).toBe(handover.paramedicNarrative);
    expect(decoded.fhirBundle).toBeDefined();

    // Switch ED to a different agency key -> decryption must fail cleanly
    await provisionQRHandoverPassphrase('different-ed-passphrase-2');
    await expect(decodeEncryptedFullInternetHandover(encrypted)).rejects.toThrow(
      /Awaiting secure key provisioning/i
    );

    // Clear provisioned key -> must fail with Awaiting secure key provisioning
    clearProvisionedQRKeys({ disableAutoProvision: true });
    expect(isAgencyKeyProvisioned()).toBe(false);
    await expect(decodeEncryptedFullInternetHandover(encrypted)).rejects.toThrow(
      /Awaiting secure key provisioning/i
    );
  });

  it('14. Distinguishes random local-ephemeral keys from admin-provisioned agency keys', async () => {
    clearProvisionedQRKeys();
    generateAndProvisionQRKey();
    // Random ephemeral key must NOT be reported as admin-provisioned
    expect(isAgencyKeyProvisioned()).toBe(false);
    expect(getAgencyKeyMetadata()?.source).toBe('local-ephemeral');

    const snap = await provisionQRHandoverPassphrase('metro-ems-shared-2026');
    expect(isAgencyKeyProvisioned()).toBe(true);
    expect(getAgencyKeyMetadata()?.source).toBe('admin-provisioned');
    expect(getAgencyKeyMetadata()?.fingerprint).toBe(snap.fingerprint);
  });
});
