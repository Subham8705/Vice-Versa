import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  acceptAndSaveHospitalRecord,
  createEncounterForPatient,
  createPatient,
  endShift,
  ensureActiveShift,
  ensureDefaultPatient,
  generateUnifiedClinicalHandover,
  getActiveShift,
  getAllPatients,
  getDB,
  getEntriesByPatient,
  getHospitalEncountersForPatient,
  getHospitalRecords,
  getPatientClinicalProfile,
  savePatientClinicalProfile,
  saveRecord,
  setActivePatientId,
  startShift,
} from '../db';
import {
  DEFAULT_HOSPITAL_NAME,
  DEFAULT_PARAMEDIC_ACTOR,
  generateParamedicPatientQRToken,
  resolveEDScannedQR,
} from '../qrHandover';
import { createHandoverFormPdfDocument } from '../handoverReport';
import type { ConfirmedRecord, MedUnit } from '../types';

function makeMedRecord(
  id: string,
  patientId: string,
  encounterId: string,
  drug: string,
  dose: number,
  unit: MedUnit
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
    unit,
    route: 'IV',
    reason: 'chest pain',
    administeredAt: now,
    capturedAt: now,
    rawText: `${drug} ${dose} ${unit} IV`,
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

describe('Patient Identity, Paramedic Shift Retention & Permanent ED Records (Section 7)', () => {
  beforeEach(async () => {
    try {
      const db = getDB();
      if (db.isOpen()) db.close();
      await db.delete();
      await db.open();
    } catch {
      // ignore cleanup errors on fresh DB
    }
  });

  it('creates distinct Patient 1 and Patient 2 records, survives refresh, and binds separate QRs accurately', async () => {
    const shift = await ensureActiveShift('PM-101', 'UNIT-07');
    expect(shift.status).toBe('active');

    // 1. Create Patient 1 and save profile + med
    const p1 = await createPatient('MEDIC-07');
    const p1Profile = await getPatientClinicalProfile(p1.id, p1.encounterId);
    p1Profile.identification.fullName = 'Alice Rivera';
    p1Profile.identification.age = 42;
    p1Profile.identification.gender = 'Female';
    p1Profile.emergency.chiefComplaint = 'Acute chest pain';
    await savePatientClinicalProfile(p1Profile);
    await saveRecord(makeMedRecord('rec-p1', p1.id, p1.encounterId, 'Aspirin', 300, 'mg'));

    // 2. Create Patient 2 without refreshing
    const p2 = await createPatient('MEDIC-07');
    expect(p2.id).not.toBe(p1.id);
    expect(p2.encounterId).not.toBe(p1.encounterId);

    const p2Profile = await getPatientClinicalProfile(p2.id, p2.encounterId);
    expect(p2Profile.identification.fullName).toBe(''); // Clean reset, never Patient 1 state!
    p2Profile.identification.fullName = 'Marcus Chen';
    p2Profile.identification.age = 67;
    p2Profile.identification.gender = 'Male';
    p2Profile.emergency.chiefComplaint = 'Shortness of breath';
    await savePatientClinicalProfile(p2Profile);
    await saveRecord(makeMedRecord('rec-p2', p2.id, p2.encounterId, 'Salbutamol', 5, 'mg'));

    // 3. Confirm Patient 1 and Patient 2 have separate records
    const allPts = await getAllPatients();
    expect(allPts.map((x) => x.id).sort()).toEqual([p1.id, p2.id].sort());
    expect((await getEntriesByPatient(p1.id)).map((r) => r.drug)).toEqual(['Aspirin']);
    expect((await getEntriesByPatient(p2.id)).map((r) => r.drug)).toEqual(['Salbutamol']);

    // 4. Simulate refresh (close/reopen Dexie handle) and reopen both patients
    const dbInst = getDB();
    dbInst.close();
    await dbInst.open();
    const reopenedDefault = await ensureDefaultPatient();
    expect(reopenedDefault.id).toBe(p2.id); // Active patient persisted across refresh

    await setActivePatientId(p1.id);
    const p1Reloaded = await getPatientClinicalProfile(p1.id, p1.encounterId);
    const p2Reloaded = await getPatientClinicalProfile(p2.id, p2.encounterId);
    expect(p1Reloaded.identification.fullName).toBe('Alice Rivera');
    expect(p2Reloaded.identification.fullName).toBe('Marcus Chen');

    // 5. Generate QR for Patient 1 and Patient 2
    const h1 = await generateUnifiedClinicalHandover(p1.id, { submit: true, markVerified: true });
    const h2 = await generateUnifiedClinicalHandover(p2.id, { submit: true, markVerified: true });

    const qr1 = await generateParamedicPatientQRToken({
      handoverId: h1.handoverId,
      actor: DEFAULT_PARAMEDIC_ACTOR,
      hospitalName: DEFAULT_HOSPITAL_NAME,
    });
    const qr2 = await generateParamedicPatientQRToken({
      handoverId: h2.handoverId,
      actor: DEFAULT_PARAMEDIC_ACTOR,
      hospitalName: DEFAULT_HOSPITAL_NAME,
    });
    expect(qr1.tokenRecord.patientId).toBe(p1.id);
    expect(qr2.tokenRecord.patientId).toBe(p2.id);

    // 6. Scan each QR and verify correct patient & encounter appear
    const scanned1 = await resolveEDScannedQR({ scanInput: qr1.qrEncryptedPayload });
    const scanned2 = await resolveEDScannedQR({ scanInput: qr2.qrEncryptedPayload });

    expect(scanned1.handover.patientId).toBe(p1.id);
    expect(scanned1.handover.encounterId).toBe(p1.encounterId);
    expect(scanned1.handover.clinicalProfile.identification.fullName).toBe('Alice Rivera');
    expect(scanned1.handover.verifiedRecords.map((r) => r.drug)).toContain('Aspirin');

    expect(scanned2.handover.patientId).toBe(p2.id);
    expect(scanned2.handover.encounterId).toBe(p2.encounterId);
    expect(scanned2.handover.clinicalProfile.identification.fullName).toBe('Marcus Chen');
    expect(scanned2.handover.verifiedRecords.map((r) => r.drug)).toContain('Salbutamol');
  });

  it('supports multiple encounters per patient, paramedic shift lifecycle, and preserves permanent ED records', async () => {
    // 7. Create multiple patients during one shift
    const shift1 = await startShift('PM-202', 'UNIT-09');
    const ptA = await createPatient('MEDIC-09');
    const ptAEnc2 = await createEncounterForPatient(ptA.id);
    expect(ptAEnc2.encounterId).not.toBe(ptA.encounterId);

    const ptAProf = await getPatientClinicalProfile(ptA.id, ptAEnc2.encounterId);
    ptAProf.identification.fullName = 'Elena Vance';
    ptAProf.emergency.chiefComplaint = 'Syncope';
    await savePatientClinicalProfile(ptAProf);

    const ptB = await createPatient('MEDIC-09');
    const ptBProf = await getPatientClinicalProfile(ptB.id, ptB.encounterId);
    ptBProf.identification.fullName = 'Devon Brooks';
    ptBProf.emergency.chiefComplaint = 'Trauma fall';
    await savePatientClinicalProfile(ptBProf);

    const hA = await generateUnifiedClinicalHandover(ptA.id, { submit: true, markVerified: true });
    const hB = await generateUnifiedClinicalHandover(ptB.id, { submit: true, markVerified: true });

    // 10. Accept multiple handovers in ED
    await acceptAndSaveHospitalRecord(hA, 'Dr. Alan Reyes · Trauma Bay 1');
    await acceptAndSaveHospitalRecord(hB, 'Dr. Alan Reyes · Trauma Bay 1');

    const beforeEndED = await getHospitalRecords();
    expect(beforeEndED).toHaveLength(2);

    // 8 & 12. End paramedic shift -> clears active shift charts, NEVER deletes ED-accepted records
    const result = await endShift(shift1.shiftId);
    expect(result.closedShift?.status).toBe('closed');
    expect(result.clearedPatientCount).toBe(2);
    expect(result.preservedHospitalCount).toBe(2);
    expect(await getActiveShift()).toBeNull();
    expect(await getDB().patients.toArray()).toHaveLength(0);

    // 9. Start a new shift -> old active-shift data is not mixed in
    const shift2 = await startShift('PM-202', 'UNIT-09');
    expect(shift2.shiftId).not.toBe(shift1.shiftId);
    const ptC = await createPatient('MEDIC-09');
    expect(ptC.id).not.toBe(ptA.id);
    expect(ptC.id).not.toBe(ptB.id);
    const shift2Patients = await getAllPatients();
    expect(shift2Patients.map((p) => p.id)).toEqual([ptC.id]);

    // 11. Refresh/restart ED and confirm all accepted hospital records remain searchable
    const edDb = getDB();
    edDb.close();
    await edDb.open();
    const afterRestartED = await getHospitalRecords();
    expect(afterRestartED).toHaveLength(2);
    const searchElena = await getHospitalRecords('Elena');
    expect(searchElena).toHaveLength(1);
    expect(searchElena[0].patientId).toBe(ptA.id);
    const elenaHistory = await getHospitalEncountersForPatient(ptA.id);
    expect(elenaHistory).toHaveLength(1);
  });

  it('generates full-width A4 PDF documents for both short and multi-page clinical handovers', async () => {
    await ensureActiveShift('PM-303', 'UNIT-12');
    const pt = await createPatient('MEDIC-12');
    const prof = await getPatientClinicalProfile(pt.id, pt.encounterId);
    prof.identification.fullName = 'Short Record Patient';
    prof.identification.age = 35;
    prof.identification.gender = 'Female';
    prof.emergency.chiefComplaint = 'Minor laceration';
    await savePatientClinicalProfile(prof);

    const shortHandover = await generateUnifiedClinicalHandover(pt.id, {
      submit: true,
      markVerified: true,
    });
    const shortPdf = createHandoverFormPdfDocument(shortHandover, 'QR-SHORT1');
    expect(shortPdf.internal.pageSize.getWidth()).toBeCloseTo(210, 0);
    expect(shortPdf.getNumberOfPages()).toBe(1);

    // Long clinical note + 14 treatments -> naturally flows across multiple A4 pages
    const ptLong = await createPatient('MEDIC-12');
    const profLong = await getPatientClinicalProfile(ptLong.id, ptLong.encounterId);
    profLong.identification.fullName = 'Complex Trauma Patient';
    profLong.identification.age = 54;
    profLong.identification.gender = 'Male';
    profLong.emergency.chiefComplaint = 'High-speed MVC with polytrauma';
    profLong.clinicalAssessment.paramedicAssessmentNotes =
      'Extended prehospital resuscitation note: '.repeat(12);
    profLong.paramedicDetails.additionalHandoverNotes =
      'Detailed handover instructions and ongoing monitoring plan. '.repeat(8);
    await savePatientClinicalProfile(profLong);

    for (let i = 1; i <= 14; i++) {
      await saveRecord(
        makeMedRecord(`long-${i}`, ptLong.id, ptLong.encounterId, `Medication-${i}`, i * 10, 'mg')
      );
    }
    const longHandover = await generateUnifiedClinicalHandover(ptLong.id, {
      submit: true,
      markVerified: true,
    });
    const longPdf = createHandoverFormPdfDocument(longHandover, 'QR-LONG01');
    expect(longPdf.internal.pageSize.getWidth()).toBeCloseTo(210, 0);
    expect(longPdf.getNumberOfPages()).toBeGreaterThan(1);
  });
});
