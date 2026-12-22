import type {
  ConfirmedRecord,
  PatientClinicalProfile,
  PatientEncounter,
  UnifiedClinicalHandoverRecord,
  VitalSignObservation,
} from "./types";
import { sortRecordsByHLC } from "./hlc";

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
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  } catch {
    return "--:--";
  }
}

export function formatTimeHHMMSS(isoString: string): string {
  try {
    const d = new Date(isoString);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    const ss = String(d.getSeconds()).padStart(2, "0");
    return `${hh}:${mm}:${ss}`;
  } catch {
    return "--:--:--";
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
      system: "urn:f2r:hlc:timestamp",
      value: hlcTimestamp,
    },
    {
      system: "urn:f2r:device:id",
      value: "MEDIC-04-RIG-TABLET",
    },
    ...(rec.eventId
      ? [
          {
            system: "urn:f2r:event:id",
            value: rec.eventId,
          },
        ]
      : []),
  ];

  const reconciled = rec.edReconciled ?? rec.isReconciled;
  const hasProvenanceMeta =
    reconciled !== undefined ||
    Boolean(rec.eventId) ||
    Boolean(rec.reconciledAt);

  return {
    resourceType: rec.isProcedure ? "Procedure" : "MedicationAdministration",
    id: rec.id,
    identifier,
    ...(hasProvenanceMeta
      ? {
          meta: {
            tag: [
              {
                system: "urn:f2r:reconciliation:status",
                code: reconciled
                  ? "ed-reconciled"
                  : "pending-ed-reconciliation",
                display: reconciled
                  ? "ED Reconciled"
                  : "Pending ED Reconciliation",
              },
            ],
          },
          extension: [
            {
              url: "urn:f2r:ext:ed-reconciliation",
              extension: [
                {
                  url: "reconciled",
                  valueBoolean: Boolean(reconciled),
                },
                ...(rec.reconciledAt
                  ? [
                      {
                        url: "reconciledAt",
                        valueDateTime: rec.reconciledAt,
                      },
                    ]
                  : []),
                ...(rec.syncStatus
                  ? [
                      {
                        url: "syncStatus",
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
    status: "completed",
    ...(rec.isProcedure
      ? {
          code: {
            coding: [
              {
                system: "http://snomed.info/sct",
                code: "89666000",
                display:
                  rec.procedureName ||
                  rec.drug ||
                  "Cardiopulmonary resuscitation (CPR)",
              },
            ],
            text:
              rec.procedureName ||
              rec.drug ||
              "Cardiopulmonary resuscitation (CPR)",
          },
          performedDateTime: rec.administeredAt,
        }
      : {
          medicationCodeableConcept: {
            coding: [
              {
                system: rec.drugCode
                  ? "http://snomed.info/sct"
                  : "https://nrces.in/ndhm/fhir/r4/CodeSystem/ndhm-drug-code",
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
        text: rec.reason || (rec.isProcedure ? "cardiac arrest" : "pain"),
      },
    ],
    note: [
      {
        text: `Original voice/typed note: "${rec.rawText}"`,
      },
      ...(rec.additionalDetails?.trim()
        ? [
            {
              text: `Other details / Patient reaction: ${rec.additionalDetails.trim()}`,
            },
          ]
        : []),
    ],
  };
}

/**
 * Builds standard HL7 FHIR R4 MedicationAdministration or Procedure Bundle
 */
export function buildFHIRBundle(records: ConfirmedRecord[]): any {
  const ordered = sortRecordsByHLC(records, "asc");
  return {
    resourceType: "Bundle",
    type: "collection",
    id: `f2r-bundle-${Date.now()}`,
    meta: {
      lastUpdated: new Date().toISOString(),
      profile: [
        "http://hl7.org/fhir/StructureDefinition/MedicationAdministration",
      ],
      tag: [
        {
          system: "urn:f2r:source",
          code: "field-to-record-prehospital-pwa",
          display: "F2R Prehospital Voice-to-Record",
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
  receivingUnit: string = "Trauma Bay 1",
): any {
  const ordered = sortRecordsByHLC(records, "asc");
  const patientMap = new Map<string, PatientEncounter>(
    patients.map((p) => [p.id, p]),
  );

  const patientEntries: any[] = [];
  const encounterEntries: any[] = [];
  const seenPatients = new Set<string>();

  for (const rec of ordered) {
    const pid = rec.patientId || "PAT-001";
    if (seenPatients.has(pid)) continue;
    seenPatients.add(pid);

    const patientMeta = patientMap.get(pid);
    const encId = rec.encounterId || patientMeta?.encounterId || `ENC-${pid}`;
    const label = rec.patientLabel || patientMeta?.label || pid;
    const unitInfo =
      rec.unitInfo || patientMeta?.unitInfo || "MEDIC-04 · ALS Rescue";
    const patientRecords = ordered.filter(
      (r) => (r.patientId || "PAT-001") === pid,
    );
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
        resourceType: "Patient",
        id: pid,
        meta: {
          profile: [
            "https://nrces.in/ndhm/fhir/r4/StructureDefinition/Patient",
          ],
        },
        identifier: [
          {
            system: "urn:f2r:patient:id",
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
        resourceType: "Encounter",
        id: encId,
        meta: {
          profile: [
            "https://nrces.in/ndhm/fhir/r4/StructureDefinition/Encounter",
          ],
          tag: [
            {
              system: "urn:f2r:reconciliation:status",
              code: allReconciled
                ? "ed-reconciled"
                : "pending-ed-reconciliation",
              display: allReconciled
                ? "ED Reconciled"
                : "Pending ED Reconciliation",
            },
          ],
        },
        identifier: [
          {
            system: "urn:f2r:encounter:id",
            value: encId,
          },
        ],
        status: allReconciled ? "finished" : "in-progress",
        class: {
          system: "http://terminology.hl7.org/CodeSystem/v3-ActCode",
          code: "EMER",
          display: "emergency",
        },
        subject: {
          reference: `Patient/${pid}`,
          display: label,
        },
        period: {
          start:
            patientMeta?.createdAt ||
            patientRecords[0]?.capturedAt ||
            new Date().toISOString(),
          ...(latestReconciledAt ? { end: latestReconciledAt } : {}),
        },
        location: [
          {
            location: {
              display: patientMeta?.destination || receivingUnit,
            },
            status: "active",
          },
        ],
        serviceProvider: {
          display: unitInfo,
        },
      },
    });
  }

  const clinicalEntries = ordered.map((rec) => {
    const pid = rec.patientId || "PAT-001";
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
    resourceType: "Bundle",
    type: "collection",
    id: `f2r-ehr-abdm-bundle-${Date.now()}`,
    timestamp: new Date().toISOString(),
    meta: {
      lastUpdated: new Date().toISOString(),
      profile: [
        "https://nrces.in/ndhm/fhir/r4/StructureDefinition/DocumentBundle",
      ],
      tag: [
        {
          system: "urn:f2r:source",
          code: "field-to-record-prehospital-pwa",
          display: "F2R Prehospital Handover Record",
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
  receivingUnit: string = "Trauma Bay 1",
): void {
  const bundle = buildEhrAbdmFhirBundle(records, patients, receivingUnit);
  const jsonStr = JSON.stringify(bundle, null, 2);
  const blob = new Blob([jsonStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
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
  const blob = new Blob([jsonStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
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
  const blob = new Blob([jsonStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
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
  if (records.length === 0) return "No medication records logged.";

  // Strict HLC ascending order for clinical run-sheet chronology
  const chronological = sortRecordsByHLC(records, "asc");
  const patientHeader =
    chronological[0]?.patientLabel || chronological[0]?.patientId;

  const lines = chronological.map((rec, i) => {
    const timeStr = formatTimeHHMM(rec.administeredAt);
    const detailsNote = rec.additionalDetails?.trim()
      ? ` | Notes: ${rec.additionalDetails.trim()}`
      : "";
    if (rec.isProcedure) {
      return `${i + 1}. [${timeStr}] Procedure: ${rec.procedureName || rec.drug} — Indication: ${rec.reason}${detailsNote}`;
    }
    const dosePart = rec.unit === "N/A" ? "" : ` ${rec.dose} ${rec.unit}`;
    const routePart =
      rec.route && rec.route !== "N/A" ? ` via ${rec.route}` : "";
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
  ].join("\n");
}

export function displayOrUnknown(
  value: string | number | null | undefined,
  fallback = "Not Recorded",
): string {
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim();
  return text.length > 0 ? text : fallback;
}

function mapFhirGender(
  gender?: string,
): "male" | "female" | "other" | "unknown" {
  const g = (gender || "").toLowerCase();
  if (g === "male") return "male";
  if (g === "female") return "female";
  if (g === "other") return "other";
  return "unknown";
}

function buildVitalObservationResource(
  vital: VitalSignObservation,
  patientId: string,
  encounterId: string,
): any {
  const components: any[] = [];
  if (
    vital.bloodPressureSystolic !== null ||
    vital.bloodPressureDiastolic !== null
  ) {
    components.push({
      code: {
        coding: [
          {
            system: "http://loinc.org",
            code: "85354-9",
            display: "Blood pressure panel",
          },
        ],
        text: "Blood Pressure",
      },
      valueString: `${vital.bloodPressureSystolic ?? "--"}/${vital.bloodPressureDiastolic ?? "--"} mmHg`,
    });
  }
  if (vital.heartRate !== null) {
    components.push({
      code: {
        coding: [
          { system: "http://loinc.org", code: "8867-4", display: "Heart rate" },
        ],
        text: "Heart Rate",
      },
      valueQuantity: {
        value: vital.heartRate,
        unit: "beats/min",
        system: "http://unitsofmeasure.org",
        code: "/min",
      },
    });
  }
  if (vital.respiratoryRate !== null) {
    components.push({
      code: {
        coding: [
          {
            system: "http://loinc.org",
            code: "9279-1",
            display: "Respiratory rate",
          },
        ],
        text: "Respiratory Rate",
      },
      valueQuantity: {
        value: vital.respiratoryRate,
        unit: "breaths/min",
        system: "http://unitsofmeasure.org",
        code: "/min",
      },
    });
  }
  if (vital.spo2 !== null) {
    components.push({
      code: {
        coding: [
          {
            system: "http://loinc.org",
            code: "59408-5",
            display: "Oxygen saturation",
          },
        ],
        text: "SpO2",
      },
      valueQuantity: {
        value: vital.spo2,
        unit: "%",
        system: "http://unitsofmeasure.org",
        code: "%",
      },
    });
  }
  if (vital.temperature !== null) {
    components.push({
      code: {
        coding: [
          {
            system: "http://loinc.org",
            code: "8310-5",
            display: "Body temperature",
          },
        ],
        text: "Temperature",
      },
      valueQuantity: {
        value: vital.temperature,
        unit: vital.temperatureUnit === "F" ? "[degF]" : "Cel",
      },
    });
  }
  if (vital.gcs !== null) {
    components.push({
      code: {
        coding: [
          {
            system: "http://loinc.org",
            code: "9269-2",
            display: "Glasgow coma score total",
          },
        ],
        text: "GCS",
      },
      valueQuantity: { value: vital.gcs, unit: "{score}" },
    });
  }
  if (vital.bloodGlucose !== null) {
    components.push({
      code: {
        coding: [
          {
            system: "http://loinc.org",
            code: "2339-0",
            display: "Glucose [Mass/volume] in Blood",
          },
        ],
        text: "Blood Glucose",
      },
      valueQuantity: { value: vital.bloodGlucose, unit: "mg/dL" },
    });
  }

  return {
    resourceType: "Observation",
    id: vital.id,
    identifier: [
      { system: "urn:f2r:hlc:timestamp", value: vital.hlcTimestamp },
      { system: "urn:f2r:provenance:source", value: vital.source },
    ],
    status: "final",
    category: [
      {
        coding: [
          {
            system:
              "http://terminology.hl7.org/CodeSystem/observation-category",
            code: "vital-signs",
            display: "Vital Signs",
          },
        ],
      },
    ],
    code: {
      coding: [
        {
          system: "http://loinc.org",
          code: "85353-1",
          display: "Vital signs panel",
        },
      ],
      text: "Prehospital Vital Signs Observation",
    },
    subject: { reference: `Patient/${patientId}` },
    encounter: { reference: `Encounter/${encounterId}` },
    effectiveDateTime: vital.recordedAt,
    component: components,
  };
}

/**
 * Builds a unified HL7 FHIR R4 Bundle combining Patient, Encounter, AllergyIntolerance,
 * Condition/Clinical Impression, vital-sign Observations, and existing verified
 * MedicationAdministration / Procedure resources.
 */
export function buildUnifiedClinicalFHIRBundle(
  profile: PatientClinicalProfile,
  records: ConfirmedRecord[],
  handoverMeta?: { handoverId: string; hlcTimestamp: string; status: string },
): any {
  const orderedRecords = sortRecordsByHLC(records, "asc");
  const patientId = profile.patientId;
  const encounterId = profile.encounterId;
  const patientNameText =
    profile.identification.identificationStatus === "Unidentified"
      ? profile.identification.fullName.trim() || "Unidentified Patient"
      : profile.identification.fullName.trim() || "Unknown";

  const patientResource = {
    resourceType: "Patient",
    id: patientId,
    identifier: [
      { system: "urn:f2r:patient:id", value: patientId },
      {
        system: "urn:f2r:patient:identification-status",
        value: profile.identification.identificationStatus,
      },
    ],
    name: [{ text: patientNameText }],
    gender: mapFhirGender(profile.identification.gender),
    ...(profile.identification.dateOfBirth
      ? { birthDate: profile.identification.dateOfBirth }
      : {}),
    extension:
      profile.identification.age !== null
        ? [
            {
              url: "urn:f2r:extension:stated-age",
              valueString: `${profile.identification.age} ${profile.identification.ageUnit}`,
            },
          ]
        : [],
  };

  const encounterResource = {
    resourceType: "Encounter",
    id: encounterId,
    identifier: [
      { system: "urn:f2r:incident:id", value: profile.emergency.incidentId },
      {
        system: "urn:f2r:hlc:timestamp",
        value: handoverMeta?.hlcTimestamp || profile.hlcTimestamp,
      },
      {
        system: "urn:f2r:ambulance:id",
        value: profile.paramedicDetails.ambulanceId || "MEDIC-04",
      },
    ],
    status:
      handoverMeta?.status === "RECONCILED" ||
      handoverMeta?.status === "ACKNOWLEDGED"
        ? "finished"
        : "in-progress",
    class: {
      system: "http://terminology.hl7.org/CodeSystem/v3-ActCode",
      code: "EMER",
      display: "emergency",
    },
    subject: { reference: `Patient/${patientId}`, display: patientNameText },
    period: {
      start: profile.emergency.incidentDateTime || profile.updatedAt,
      ...(profile.paramedicDetails.handoverTime
        ? { end: profile.paramedicDetails.handoverTime }
        : {}),
    },
    reasonCode: profile.emergency.chiefComplaint
      ? [{ text: profile.emergency.chiefComplaint }]
      : [],
    location: profile.emergency.incidentLocation
      ? [{ location: { display: profile.emergency.incidentLocation } }]
      : [],
    serviceProvider: profile.paramedicDetails.hospitalDestination
      ? { display: profile.paramedicDetails.hospitalDestination }
      : undefined,
  };

  const entries: any[] = [
    { fullUrl: `urn:uuid:patient-${patientId}`, resource: patientResource },
    {
      fullUrl: `urn:uuid:encounter-${encounterId}`,
      resource: encounterResource,
    },
  ];

  if (profile.medicalHistory.knownAllergies.trim()) {
    entries.push({
      fullUrl: `urn:uuid:allergy-${patientId}`,
      resource: {
        resourceType: "AllergyIntolerance",
        id: `allergy-${patientId}`,
        clinicalStatus: {
          coding: [
            {
              system:
                "http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical",
              code: "active",
            },
          ],
        },
        code: { text: profile.medicalHistory.knownAllergies.trim() },
        patient: { reference: `Patient/${patientId}` },
      },
    });
  }

  if (profile.medicalHistory.existingConditions.trim()) {
    entries.push({
      fullUrl: `urn:uuid:condition-${patientId}`,
      resource: {
        resourceType: "Condition",
        id: `condition-${patientId}`,
        clinicalStatus: {
          coding: [
            {
              system:
                "http://terminology.hl7.org/CodeSystem/condition-clinical",
              code: "active",
            },
          ],
        },
        code: { text: profile.medicalHistory.existingConditions.trim() },
        subject: { reference: `Patient/${patientId}` },
      },
    });
  }

  for (const vital of profile.vitals) {
    entries.push({
      fullUrl: `urn:uuid:${vital.id}`,
      resource: buildVitalObservationResource(vital, patientId, encounterId),
    });
  }

  const assessmentParts = [
    profile.clinicalAssessment.consciousnessLevel
      ? `Consciousness: ${profile.clinicalAssessment.consciousnessLevel}`
      : null,
    profile.clinicalAssessment.airwayCondition
      ? `Airway: ${profile.clinicalAssessment.airwayCondition}`
      : null,
    profile.clinicalAssessment.breathingCondition
      ? `Breathing: ${profile.clinicalAssessment.breathingCondition}`
      : null,
    profile.clinicalAssessment.circulation
      ? `Circulation: ${profile.clinicalAssessment.circulation}`
      : null,
    profile.clinicalAssessment.injuryObservations
      ? `Injuries: ${profile.clinicalAssessment.injuryObservations}`
      : null,
    profile.clinicalAssessment.symptoms
      ? `Symptoms: ${profile.clinicalAssessment.symptoms}`
      : null,
  ].filter(Boolean);

  if (
    assessmentParts.length > 0 ||
    profile.clinicalAssessment.paramedicAssessmentNotes.trim()
  ) {
    entries.push({
      fullUrl: `urn:uuid:assessment-${patientId}`,
      resource: {
        resourceType: "Observation",
        id: `assessment-${patientId}`,
        identifier: [
          { system: "urn:f2r:hlc:timestamp", value: profile.hlcTimestamp },
        ],
        status: "final",
        code: { text: "Prehospital Clinical Assessment" },
        subject: { reference: `Patient/${patientId}` },
        encounter: { reference: `Encounter/${encounterId}` },
        effectiveDateTime: profile.updatedAt,
        valueString:
          assessmentParts.join(" | ") || "Assessment documented in notes",
        ...(profile.clinicalAssessment.paramedicAssessmentNotes.trim()
          ? {
              note: [
                {
                  text: profile.clinicalAssessment.paramedicAssessmentNotes.trim(),
                },
              ],
            }
          : {}),
      },
    });
  }

  for (const rec of orderedRecords) {
    entries.push({
      fullUrl: `urn:uuid:${rec.eventId || rec.id}`,
      resource: buildFHIRMedicationAdministration(rec),
    });
  }

  return {
    resourceType: "Bundle",
    type: "collection",
    id: handoverMeta?.handoverId || `f2r-handover-${patientId}-${Date.now()}`,
    meta: {
      lastUpdated: new Date().toISOString(),
      tag: [
        {
          system: "urn:f2r:source",
          code: "field-to-record-structured-handover",
          display: "F2R Structured Prehospital Clinical Handover",
        },
      ],
    },
    entry: entries,
  };
}

/**
 * Generates a professional clinical handover text summary without fabricating missing fields.
 */
export function buildClinicalHandoverSummaryText(
  profile: PatientClinicalProfile,
  records: ConfirmedRecord[],
): string {
  const ordered = sortRecordsByHLC(records, "asc");
  const latestVitals = profile.vitals[0];
  const vitalsLine = latestVitals
    ? `BP ${latestVitals.bloodPressureSystolic ?? "--"}/${latestVitals.bloodPressureDiastolic ?? "--"} mmHg | HR ${latestVitals.heartRate ?? "--"} bpm | RR ${latestVitals.respiratoryRate ?? "--"} /min | SpO2 ${latestVitals.spo2 ?? "--"}% | Temp ${latestVitals.temperature ?? "--"}°${latestVitals.temperatureUnit} | GCS ${latestVitals.gcs ?? "--"}${latestVitals.bloodGlucose !== null ? ` | BGL ${latestVitals.bloodGlucose} mg/dL` : ""}`
    : "Not Recorded";

  const meds = ordered.filter((r) => !r.isProcedure);
  const procs = ordered.filter((r) => r.isProcedure);

  return [
    `=== F2R STRUCTURED EMERGENCY HANDOVER SUMMARY ===`,
    `Patient ID: ${profile.patientId} | Status: ${profile.identification.identificationStatus}`,
    `Name: ${displayOrUnknown(profile.identification.fullName, profile.identification.identificationStatus === "Unidentified" ? "Unknown (Unidentified)" : "Unknown")} | Age: ${profile.identification.age !== null ? `${profile.identification.age} ${profile.identification.ageUnit}` : "Unknown"} | Sex: ${displayOrUnknown(profile.identification.gender, "Unknown")}`,
    `Incident ID: ${displayOrUnknown(profile.emergency.incidentId)} | Emergency Type: ${displayOrUnknown(profile.emergency.emergencyType)}`,
    `Chief Complaint: ${displayOrUnknown(profile.emergency.chiefComplaint)}`,
    `Location: ${displayOrUnknown(profile.emergency.incidentLocation)} | MOI: ${displayOrUnknown(profile.emergency.mechanismOfInjury)}`,
    `Latest Vitals: ${vitalsLine}`,
    `Allergies: ${displayOrUnknown(profile.medicalHistory.knownAllergies)} | Conditions: ${displayOrUnknown(profile.medicalHistory.existingConditions)}`,
    `Current Meds: ${displayOrUnknown(profile.medicalHistory.currentMedications)}`,
    `Assessment: AVPU=${displayOrUnknown(profile.clinicalAssessment.consciousnessLevel, "Unknown")} | Airway=${displayOrUnknown(profile.clinicalAssessment.airwayCondition)} | Breathing=${displayOrUnknown(profile.clinicalAssessment.breathingCondition)} | Circulation=${displayOrUnknown(profile.clinicalAssessment.circulation)}`,
    `Medications Administered (${meds.length}): ${meds.length > 0 ? meds.map((m) => `${m.drug}${m.unit !== "N/A" ? ` ${m.dose} ${m.unit}` : ""}${m.route !== "N/A" ? ` ${m.route}` : ""} @ ${formatTimeHHMM(m.administeredAt)}`).join("; ") : "None recorded"}`,
    `Procedures Performed (${procs.length}): ${procs.length > 0 ? procs.map((p) => `${p.procedureName || p.drug} @ ${formatTimeHHMM(p.administeredAt)}`).join("; ") : "None recorded"}`,
    `Unit: ${displayOrUnknown(profile.paramedicDetails.ambulanceId)} | Paramedic: ${displayOrUnknown(profile.paramedicDetails.paramedicId)} | Destination: ${displayOrUnknown(profile.paramedicDetails.hospitalDestination)}`,
    `==================================================`,
  ].join("\n");
}

export function exportUnifiedHandoverJson(
  handover: UnifiedClinicalHandoverRecord,
): void {
  const jsonStr = JSON.stringify(handover.fhirBundle, null, 2);
  const blob = new Blob([jsonStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `f2r-handover-${handover.patientId}-${handover.incidentId}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
