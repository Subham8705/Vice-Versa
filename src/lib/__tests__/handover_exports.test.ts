import { describe, it, expect } from 'vitest';
import {
  buildImistAmboData,
  createImistAmboPdfDocument,
  formatImistAmboHandoverText,
} from '../handoverReport';
import { buildEhrAbdmFhirBundle } from '../fhir';
import type { ConfirmedRecord, PatientEncounter } from '../types';

describe('Hospital ED IMIST-AMBO Handover PDF & EHR/ABDM FHIR R4 Exports', () => {
  const samplePatient: PatientEncounter = {
    id: 'PAT-001',
    encounterId: 'ENC-20261214-001',
    label: 'Patient 1',
    unitInfo: 'MEDIC-04 · ALS Rescue',
    destination: 'Trauma Bay 1',
    createdAt: '2026-12-14T10:00:00.000Z',
    updatedAt: '2026-12-14T10:05:00.000Z',
    status: 'reconciled',
  };

  const sampleRecords: ConfirmedRecord[] = [
    {
      id: 'rec-2',
      eventId: 'evt-hlc-2',
      hlcTimestamp: '1797242700000:0002:MEDIC-04',
      patientId: 'PAT-001',
      encounterId: 'ENC-20261214-001',
      patientLabel: 'Patient 1',
      unitInfo: 'MEDIC-04 · ALS Rescue',
      intervention: 'CPR (Cardiopulmonary Resuscitation)',
      drug: 'CPR (Cardiopulmonary Resuscitation)',
      dose: 1,
      unit: 'N/A',
      route: 'N/A',
      reason: 'cardiac arrest',
      isProcedure: true,
      procedureName: 'CPR (Cardiopulmonary Resuscitation)',
      administeredAt: '2026-12-14T10:05:00.000Z',
      capturedAt: '2026-12-14T10:05:05.000Z',
      rawText: 'Started CPR compressions immediately',
      additionalDetails: '2-rescuer compressions ongoing',
      previousHash: 'h1',
      hash: 'h2',
      timestamp: 1797242700000,
      safetyWarnings: [],
      safetyAcknowledged: false,
      syncStatus: 'SYNCED',
      edReconciled: true,
      isReconciled: true,
      reconciledAt: '2026-12-14T10:06:00.000Z',
    },
    {
      id: 'rec-1',
      eventId: 'evt-hlc-1',
      hlcTimestamp: '1797242400000:0001:MEDIC-04',
      patientId: 'PAT-001',
      encounterId: 'ENC-20261214-001',
      patientLabel: 'Patient 1',
      unitInfo: 'MEDIC-04 · ALS Rescue',
      intervention: 'Midazolam',
      drug: 'Midazolam',
      dose: 2,
      unit: 'mg',
      route: 'IV push',
      reason: 'seizure',
      isProcedure: false,
      administeredAt: '2026-12-14T10:00:00.000Z',
      capturedAt: '2026-12-14T10:00:10.000Z',
      rawText: 'Gave 2 mg midazolam IV push for active seizure',
      previousHash: '0'.repeat(64),
      hash: 'h1',
      timestamp: 1797242400000,
      safetyWarnings: [],
      safetyAcknowledged: false,
      syncStatus: 'PENDING',
      edReconciled: false,
      isReconciled: false,
    },
  ];

  it('Builds IMIST-AMBO clinical data in strict chronological HLC order with honest Not Recorded fields', () => {
    const data = buildImistAmboData(sampleRecords, [samplePatient], 'Trauma Bay 1');

    expect(data.receivingUnit).toBe('Trauma Bay 1');
    expect(data.patientId).toBe('PAT-001');
    expect(data.encounterId).toBe('ENC-20261214-001');
    expect(data.vitalObservations).toContain('Not Recorded');
    expect(data.allergiesAndHistory).toContain('Not Recorded');

    // Ordered oldest HLC first (Midazolam before CPR)
    expect(data.interventions).toHaveLength(2);
    expect(data.interventions[0].intervention).toBe('Midazolam');
    expect(data.interventions[0].dose).toBe('2 mg');
    expect(data.interventions[0].route).toBe('IV push');
    expect(data.interventions[0].status).toBe('Pending ED');

    expect(data.interventions[1].intervention).toContain('CPR');
    expect(data.interventions[1].dose).toBe('—');
    expect(data.interventions[1].route).toBe('—');
    expect(data.interventions[1].status).toBe('ED Reconciled');

    expect(data.reconciledCount).toBe(1);
    expect(data.totalCount).toBe(2);
    expect(data.edStatusLabel).toContain('Partially ED Reconciled');
  });

  it('Generates a 1-page white-background offline IMIST-AMBO PDF document and clinical Copy text', () => {
    const doc = createImistAmboPdfDocument(sampleRecords, [samplePatient], 'Trauma Bay 1');
    expect(doc.getNumberOfPages()).toBe(1);

    const bytes = new Uint8Array(doc.output('arraybuffer'));
    const header = String.fromCharCode(...bytes.slice(0, 5));
    expect(header).toBe('%PDF-');
    expect(bytes.byteLength).toBeGreaterThan(1500);

    const copyText = formatImistAmboHandoverText(sampleRecords, [samplePatient], 'Trauma Bay 1');
    expect(copyText).toContain('IMIST-AMBO');
    expect(copyText).toContain('Trauma Bay 1');
    expect(copyText).toContain('Not Recorded');
    expect(copyText).toContain('Midazolam');
    expect(copyText).toContain('ED Reconciled');
  });

  it('Builds structured EHR / ABDM HL7 FHIR R4 Bundle with Patient, Encounter, HLC & reconciliation status', () => {
    const bundle = buildEhrAbdmFhirBundle(sampleRecords, [samplePatient], 'Trauma Bay 1');
    expect(bundle.resourceType).toBe('Bundle');
    expect(bundle.type).toBe('collection');

    const resources = bundle.entry.map((e: any) => e.resource);
    const patientRes = resources.find((r: any) => r.resourceType === 'Patient');
    const encounterRes = resources.find((r: any) => r.resourceType === 'Encounter');
    const medRes = resources.find((r: any) => r.resourceType === 'MedicationAdministration');
    const procRes = resources.find((r: any) => r.resourceType === 'Procedure');

    expect(patientRes.id).toBe('PAT-001');
    expect(encounterRes.id).toBe('ENC-20261214-001');
    expect(encounterRes.location[0].location.display).toBe('Trauma Bay 1');

    expect(medRes.identifier).toContainEqual({
      system: 'urn:f2r:hlc:timestamp',
      value: '1797242400000:0001:MEDIC-04',
    });
    expect(medRes.identifier).toContainEqual({
      system: 'urn:f2r:event:id',
      value: 'evt-hlc-1',
    });
    expect(medRes.meta.tag[0].code).toBe('pending-ed-reconciliation');

    expect(procRes.meta.tag[0].code).toBe('ed-reconciled');
    expect(procRes.extension[0].extension).toContainEqual({
      url: 'reconciled',
      valueBoolean: true,
    });
    expect(procRes.extension[0].extension).toContainEqual({
      url: 'reconciledAt',
      valueDateTime: '2026-12-14T10:06:00.000Z',
    });
  });
});
