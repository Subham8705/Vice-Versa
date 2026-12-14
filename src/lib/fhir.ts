import type { ConfirmedRecord, PatientEncounter } from './types';
import { sortRecordsByHLC } from './hlc';

/**
 * Displays canonical generic molecule alongside preserved spoken brand when applicable,
 * e.g. "Paracetamol (Dolo 650)".
 */
export function formatInterventionDisplay(rec: {
  drug: string;
  procedureName?: string | null;
  isProcedure?: boolean;
  brandSpoken?: string;
}): string {
  const base = rec.isProcedure ? rec.procedureName || rec.drug : rec.drug;
  const brand = rec.brandSpoken?.trim();
  if (!brand) return base;
  if (base.toLowerCase().includes(brand.toLowerCase())) return base;
  return `${base} (${brand})`;
}

export function formatTimeHHMM(isoString: string): string {
  try {
    const d = new Date(isoString);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  } catch {
    return '--:--';
  }
}

export function formatTimeHHMMSS(isoString: string): string {
  try {
    const d = new Date(isoString);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  } catch {
    return '--:--:--';
  }
}

/**
 * Builds standard HL7 FHIR R4 MedicationAdministration or Procedure individual resource.
 */
export function buildFHIRMedicationAdministration(rec: ConfirmedRecord): any {
  const hlcTimestamp =
    rec.hlcTimestamp ||
    (rec.administeredAt
      ? `${new Date(rec.administeredAt).getTime()}:0001:MEDIC-04`
      : `${rec.timestamp || Date.now()}:0001:MEDIC-04`);

  const identifier = [
    {
      system: 'urn:f2r:hlc:timestamp',
      value: hlcTimestamp,
    },
    {
      system: 'urn:f2r:device:id',
      value: 'MEDIC-04-RIG-TABLET',
    },
    ...(rec.eventId
      ? [
          {
            system: 'urn:f2r:event:id',
            value: rec.eventId,
          },
        ]
      : []),
  ];

  const reconciled = rec.edReconciled ?? rec.isReconciled;
  const hasProvenanceMeta =
    reconciled !== undefined || Boolean(rec.eventId) || Boolean(rec.reconciledAt);

  return {
    resourceType: rec.isProcedure ? 'Procedure' : 'MedicationAdministration',
    id: rec.id,
    identifier,
    ...(hasProvenanceMeta
      ? {
          meta: {
            tag: [
              {
                system: 'urn:f2r:reconciliation:status',
                code: reconciled ? 'ed-reconciled' : 'pending-ed-reconciliation',
                display: reconciled ? 'ED Reconciled' : 'Pending ED Reconciliation',
              },
            ],
          },
          extension: [
            {
              url: 'urn:f2r:ext:ed-reconciliation',
              extension: [
                {
                  url: 'reconciled',
                  valueBoolean: Boolean(reconciled),
                },
                ...(rec.reconciledAt
                  ? [
                      {
                        url: 'reconciledAt',
                        valueDateTime: rec.reconciledAt,
                      },
                    ]
                  : []),
                ...(rec.syncStatus
                  ? [
                      {
                        url: 'syncStatus',
                        valueCode: rec.syncStatus,
                      },
                    ]
                  : []),
              ],
            },
          ],
        }
      : {}),
    ...(rec.patientId
      ? {
          subject: {
            reference: `Patient/${rec.patientId}`,
            display: rec.patientLabel || rec.patientId,
          },
        }
      : {}),
    ...(rec.encounterId
      ? {
          context: {
            reference: `Encounter/${rec.encounterId}`,
          },
        }
      : {}),
    status: 'completed',
    ...(rec.isProcedure
      ? {
          code: {
            coding: [
              {
                system: 'http://snomed.info/sct',
                code: '89666000',
                display: rec.procedureName || rec.drug || 'Cardiopulmonary resuscitation (CPR)',
              },
            ],
            text: rec.procedureName || rec.drug || 'Cardiopulmonary resuscitation (CPR)',
          },
          performedDateTime: rec.administeredAt,
        }
      : {
          medicationCodeableConcept: {
            coding: [
              {
                system: rec.drugCode ? 'http://snomed.info/sct' : 'http://www.nlm.nih.gov/research/umls/rxnorm',
                ...(rec.drugCode ? { code: rec.drugCode } : {}),
                display: rec.drug,
              },
            ],
            text: formatInterventionDisplay(rec),
          },
          effectiveDateTime: rec.administeredAt,
          dosage: {
            text: `${rec.dose} ${rec.unit} via ${rec.route}`,
            route: {
              text: rec.route,
            },
            dose: {
              value: rec.dose,
              unit: rec.unit,
            },
          },
        }),
    recorded: rec.capturedAt,
    reasonCode: [
      {
        text: rec.reason || (rec.isProcedure ? 'cardiac arrest' : 'pain'),
      },
    ],
    note: [
      {
        text: `Original voice/typed note: "${rec.rawText}"`,
      },
      ...(rec.additionalDetails?.trim()
        ? [{ text: `Other details / Patient reaction: ${rec.additionalDetails.trim()}` }]
        : []),
    ],
  };
}

/**
 * Builds standard HL7 FHIR R4 MedicationAdministration or Procedure Bundle
 */
export function buildFHIRBundle(records: ConfirmedRecord[]): any {
  const ordered = sortRecordsByHLC(records, 'asc');
  return {
    resourceType: 'Bundle',
    type: 'collection',
    id: `f2r-bundle-${Date.now()}`,
    meta: {
      lastUpdated: new Date().toISOString(),
      profile: ['http://hl7.org/fhir/StructureDefinition/MedicationAdministration'],
      tag: [
        {
          system: 'urn:f2r:source',
          code: 'field-to-record-prehospital-pwa',
          display: 'F2R Prehospital Voice-to-Record',
        },
      ],
    },
    entry: ordered.map((rec) => ({
      fullUrl: `urn:uuid:${rec.eventId || rec.id}`,
      resource: buildFHIRMedicationAdministration(rec),
    })),
  };
}

/**
 * Builds an EHR / ABDM-ready HL7 FHIR R4 Bundle containing Patient(s),
 * Encounter(s), MedicationAdministration/Procedure entries, HLC timestamps, and reconciliation status.
 */
export function buildEhrAbdmFhirBundle(
  records: ConfirmedRecord[],
  patients: PatientEncounter[] = [],
  receivingUnit: string = 'Trauma Bay 1'
): any {
  const ordered = sortRecordsByHLC(records, 'asc');
  const patientMap = new Map<string, PatientEncounter>(patients.map((p) => [p.id, p]));

  const patientEntries: any[] = [];
  const encounterEntries: any[] = [];
  const seenPatients = new Set<string>();

  for (const rec of ordered) {
    const pid = rec.patientId || 'PAT-001';
    if (seenPatients.has(pid)) continue;
    seenPatients.add(pid);

    const patientMeta = patientMap.get(pid);
    const encId = rec.encounterId || patientMeta?.encounterId || `ENC-${pid}`;
    const label = rec.patientLabel || patientMeta?.label || pid;
    const unitInfo = rec.unitInfo || patientMeta?.unitInfo || 'MEDIC-04 · ALS Rescue';
    const patientRecords = ordered.filter((r) => (r.patientId || 'PAT-001') === pid);
    const allReconciled =
      patientRecords.length > 0 &&
      patientRecords.every((r) => Boolean(r.edReconciled ?? r.isReconciled));
    const latestReconciledAt = patientRecords
      .map((r) => r.reconciledAt)
      .filter((v): v is string => Boolean(v))
      .sort()
      .pop();

    patientEntries.push({
      fullUrl: `urn:uuid:patient-${pid}`,
      resource: {
        resourceType: 'Patient',
        id: pid,
        meta: {
          profile: ['https://nrces.in/ndhm/fhir/r4/StructureDefinition/Patient'],
        },
        identifier: [
          {
            system: 'urn:f2r:patient:id',
            value: pid,
          },
        ],
        name: [
          {
            text: label,
          },
        ],
      },
    });

    encounterEntries.push({
      fullUrl: `urn:uuid:encounter-${encId}`,
      resource: {
        resourceType: 'Encounter',
        id: encId,
        meta: {
          profile: ['https://nrces.in/ndhm/fhir/r4/StructureDefinition/Encounter'],
          tag: [
            {
              system: 'urn:f2r:reconciliation:status',
              code: allReconciled ? 'ed-reconciled' : 'pending-ed-reconciliation',
              display: allReconciled ? 'ED Reconciled' : 'Pending ED Reconciliation',
            },
          ],
        },
        identifier: [
          {
            system: 'urn:f2r:encounter:id',
            value: encId,
          },
        ],
        status: allReconciled ? 'finished' : 'in-progress',
        class: {
          system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode',
          code: 'EMER',
          display: 'emergency',
        },
        subject: {
          reference: `Patient/${pid}`,
          display: label,
        },
        period: {
          start: patientMeta?.createdAt || patientRecords[0]?.capturedAt || new Date().toISOString(),
          ...(latestReconciledAt ? { end: latestReconciledAt } : {}),
        },
        location: [
          {
            location: {
              display: patientMeta?.destination || receivingUnit,
            },
            status: 'active',
          },
        ],
        serviceProvider: {
          display: unitInfo,
        },
      },
    });
  }

  const clinicalEntries = ordered.map((rec) => {
    const pid = rec.patientId || 'PAT-001';
    const patientMeta = patientMap.get(pid);
    const encId = rec.encounterId || patientMeta?.encounterId || `ENC-${pid}`;
    return {
      fullUrl: `urn:uuid:${rec.eventId || rec.id}`,
      resource: buildFHIRMedicationAdministration({
        ...rec,
        patientId: pid,
        encounterId: encId,
      }),
    };
  });

  return {
    resourceType: 'Bundle',
    type: 'collection',
    id: `f2r-ehr-abdm-bundle-${Date.now()}`,
    timestamp: new Date().toISOString(),
    meta: {
      lastUpdated: new Date().toISOString(),
      profile: ['https://nrces.in/ndhm/fhir/r4/StructureDefinition/DocumentBundle'],
      tag: [
        {
          system: 'urn:f2r:source',
          code: 'field-to-record-prehospital-pwa',
          display: 'F2R Prehospital Handover Record',
        },
      ],
    },
    entry: [...patientEntries, ...encounterEntries, ...clinicalEntries],
  };
}

/**
 * Downloads structured EHR / ABDM HL7 FHIR R4 Bundle (.json) to user device.
 */
export function exportEhrAbdmFhirRecord(
  records: ConfirmedRecord[],
  patients: PatientEncounter[] = [],
  receivingUnit: string = 'Trauma Bay 1'
): void {
  const bundle = buildEhrAbdmFhirBundle(records, patients, receivingUnit);
  const jsonStr = JSON.stringify(bundle, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `f2r-ehr-abdm-fhir-r4-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Downloads FHIR Record bundle to user device.
 */
export function exportFHIRJson(records: ConfirmedRecord[]): void {
  const bundle = buildFHIRBundle(records);
  const jsonStr = JSON.stringify(bundle, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `f2r-clinical-records-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Downloads single record FHIR MedicationAdministration JSON to user device.
 */
export function exportSingleFHIRJson(record: ConfirmedRecord): void {
  const fhir = buildFHIRMedicationAdministration(record);
  const jsonStr = JSON.stringify(fhir, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `fhir-med-admin-${record.id}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Formats all records into a readable run-sheet text summary for clipboard copying.
 */
export function formatRunSheetSummary(records: ConfirmedRecord[]): string {
  if (records.length === 0) return 'No medication records logged.';

  // Strict HLC ascending order for clinical run-sheet chronology
  const chronological = sortRecordsByHLC(records, 'asc');
  const patientHeader = chronological[0]?.patientLabel || chronological[0]?.patientId;

  const lines = chronological.map((rec, i) => {
    const timeStr = formatTimeHHMM(rec.administeredAt);
    const detailsNote = rec.additionalDetails?.trim() ? ` | Notes: ${rec.additionalDetails.trim()}` : '';
    if (rec.isProcedure) {
      return `${i + 1}. [${timeStr}] Procedure: ${rec.procedureName || rec.drug} — Indication: ${rec.reason}${detailsNote}`;
    }
    const dosePart = rec.unit === 'N/A' ? '' : ` ${rec.dose} ${rec.unit}`;
    const routePart = rec.route && rec.route !== 'N/A' ? ` via ${rec.route}` : '';
    return `${i + 1}. [${timeStr}] ${formatInterventionDisplay(rec)}${dosePart}${routePart} — Indication: ${rec.reason}${detailsNote}`;
  });

  return [
    `=== F2R PARAMEDIC MEDICATION RUN-SHEET ===`,
    `Generated: ${new Date().toLocaleString()}`,
    ...(patientHeader ? [`Patient: ${patientHeader}`] : []),
    `Unit: MEDIC-04`,
    `Total Interventions: ${records.length}`,
    `------------------------------------------`,
    ...lines,
    `==========================================`,
  ].join('\n');
}
