// src/codebook/hydrator.ts
// Decrypts the ~80-byte AES-256-GCM packet and expands it back into HL7 FHIR R4 JSON

import {
  CODEBOOK_VERSION,
  type CriticalAlertEntry,
  ID_TO_ALERT,
  ID_TO_DRUG,
  ID_TO_ROUTE,
  ID_TO_UNIT,
  ID_TO_VITAL,
} from "./dictionary";
import type { CompactCodebookPayload } from "./encoder";

export interface HydratedMedication {
  drugId: number;
  genericName: string;
  nrcesId?: string;
  doseDisplay: string; // e.g., "650 mg" or "UNSPECIFIED — VERIFY"
  routeDisplay: string;
  needsVerify: boolean;
}

export interface HydratedPatientUpdate {
  codebookVersion: number;
  patientId: string;
  alert: CriticalAlertEntry;
  timestampIso: string;
  medications: HydratedMedication[];
  vitals: Array<{
    key: string;
    label: string;
    value: number;
    unit: string;
    loincCode: string;
  }>;
  allergyLockTriggered: boolean;
  fhirBundle: Record<string, unknown>;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function getAesKey(passphrase: string): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(passphrase),
  );
  return crypto.subtle.importKey(
    "raw",
    keyMaterial,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function hydrateFromEncryptedPacket(
  encryptedBase64: string,
  sharedSecret = "F2R-HYD-108-DEMO-KEY",
): Promise<HydratedPatientUpdate> {
  const combined = base64ToUint8Array(encryptedBase64);
  const iv = combined.slice(0, 12);
  const ciphertext = combined.slice(12);

  const key = await getAesKey(sharedSecret);
  const plaintextBuf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    ciphertext,
  );

  const compact = JSON.parse(
    textDecoder.decode(plaintextBuf),
  ) as CompactCodebookPayload;

  const [version, patientId, alertId, tsSec, medTuples, vitalPairs] = compact;
  if (version !== CODEBOOK_VERSION) {
    throw new Error(
      `Codebook version mismatch: packet is v${version}, ER app is v${CODEBOOK_VERSION}`,
    );
  }

  const alert = ID_TO_ALERT.get(alertId) ?? {
    id: alertId,
    code: "ROUTINE_STABLE",
    label: "Routine / Stable Transfer",
    severity: "ROUTINE",
    erActionRequired: "Standard Triage Bed",
    triggers: [],
  };

  const timestampIso = new Date(tsSec * 1000).toISOString();

  const medications: HydratedMedication[] = medTuples.map((tuple) => {
    const [drugId, doseVal, unitId, routeId, needsVerifyFlag, rawName] = tuple;
    const isUnknown = drugId === 0;
    const drug = isUnknown ? undefined : ID_TO_DRUG.get(drugId);
    const unit = ID_TO_UNIT.get(unitId);
    const route = ID_TO_ROUTE.get(routeId);
    const missingDose = doseVal === 0 || unitId === 0;
    const needsVerify = isUnknown || needsVerifyFlag === 1 || missingDose;

    return {
      drugId,
      genericName: isUnknown
        ? `${rawName ?? "Unknown Drug"} (MANUAL ENTRY)`
        : (drug?.genericName ?? `Unknown Drug (ID ${drugId})`),
      nrcesId: drug?.nrcesId,
      doseDisplay: missingDose
        ? "UNSPECIFIED — VERIFY"
        : `${doseVal} ${unit?.symbol ?? ""}`.trim(),
      routeDisplay: route?.display ?? "Route Unspecified — Verify",
      needsVerify,
    };
  });

  const vitals = vitalPairs.map(([vitalId, value]) => {
    const v = ID_TO_VITAL.get(vitalId);
    return {
      key: v?.key ?? `vital_${vitalId}`,
      label: v?.label ?? `Vital ${vitalId}`,
      value,
      unit: v?.unit ?? "",
      loincCode: v?.loincCode ?? "0",
    };
  });

  // Build valid HL7 FHIR R4 Bundle locally with zero internet
  const entries: Array<Record<string, unknown>> = [
    ...medications.map((med, idx) => ({
      resource: {
        resourceType: "MedicationAdministration",
        id: `${patientId}-med-${idx + 1}`,
        status: med.needsVerify ? "unknown" : "completed",
        subject: { reference: `Patient/${patientId}` },
        effectiveDateTime: timestampIso,
        medicationCodeableConcept: {
          text: med.genericName,
          coding: med.nrcesId
            ? [
                {
                  system:
                    "https://nrces.in/ndhm/fhir/r4/CodeSystem/ndhm-drug-code",
                  code: med.nrcesId,
                  display: med.genericName,
                },
              ]
            : [],
        },
        note: med.needsVerify
          ? [
              {
                text: "SAFETY FLAG: Dosage/Unit unspecified in field capture. Verify on arrival.",
              },
            ]
          : [
              {
                text: `Administered: ${med.doseDisplay} via ${med.routeDisplay}`,
              },
            ],
      },
    })),
    ...vitals.map((v) => ({
      resource: {
        resourceType: "Observation",
        id: `${patientId}-${v.key}`,
        status: "final",
        code: {
          text: v.label,
          coding: [
            {
              system: "http://loinc.org",
              code: v.loincCode,
              display: v.label,
            },
          ],
        },
        subject: { reference: `Patient/${patientId}` },
        effectiveDateTime: timestampIso,
        valueQuantity: {
          value: v.value,
          unit: v.unit,
        },
      },
    })),
  ];

  const fhirBundle = {
    resourceType: "Bundle",
    type: "collection",
    timestamp: timestampIso,
    entry: entries,
  };

  return {
    codebookVersion: version,
    patientId,
    alert,
    timestampIso,
    medications,
    vitals,
    allergyLockTriggered: alert.id === 91,
    fhirBundle,
  };
}
