// src/codebook/encoder.ts
// Shrinks a paramedic patient record into an ~80-byte AES-256-GCM encrypted payload

import {
  CODEBOOK_VERSION,
  ID_TO_DRUG,
  lookupDrugBySpokenName,
  lookupRouteId,
  lookupUnitId,
} from "./dictionary";
import { lookupBrandWireId } from "./brandDb";

export interface ParamedicMedicationInput {
  spokenDrugName: string; // e.g., "Dolo 650", "Epinephrine", "Monocef"
  doseValue?: number | null; // Explicit spoken dose (null if not stated)
  spokenUnit?: string | null; // e.g., "mg", "ml", "g"
  spokenRoute?: string | null; // e.g., "IV", "IM", "Oral"
}

export interface ParamedicUpdateInput {
  patientId: string; // e.g., "P01"
  alertId: number; // 90 = Routine, 91 = Red Allergy, 92 = Bleeding, etc.
  medications: ParamedicMedicationInput[];
  vitals?: {
    spo2?: number;
    gcs?: number;
    sbp?: number;
    dbp?: number;
    hr?: number;
  };
  timestampMs?: number;
}

// Compact tuple format (zero repeated JSON keys!)
// [version, patientId, alertId, timestampSec, medTuples[], vitalPairs[]]
// medTuple: [drugId, doseValueOr0, unitId, routeId, needsVerifyFlag(0|1)]
// vitalPair: [vitalId, value]
export type MedTuple =
  | [number, number, number, number, 0 | 1]
  | [0, number, number, number, 1, string];

export type CompactCodebookPayload = [
  number,
  string,
  number,
  number,
  MedTuple[],
  Array<[number, number]>,
];

export interface EncodedPacketResult {
  compactArray: CompactCodebookPayload;
  encryptedBase64: string; // Send this over 4G blip, 1-SMS, Wi-Fi, or QR!
  byteLength: number;
  safetyWarnings: string[];
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++)
    binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Convert UTF-8 string <-> ArrayBuffer helpers
const encoder = new TextEncoder();

function bufferToBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function sanitizeManualDrugName(raw: string): string {
  return raw
    .replace(/[^\x20-\x7E]/g, "") // strip non-ASCII to save LoRa bytes
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 20); // strict LoRa packet cap
}

// Shared demo key derivation (replace with rotating fleet key in production)
async function getAesKey(passphrase: string): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(passphrase),
  );
  return crypto.subtle.importKey(
    "raw",
    keyMaterial,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function buildCompactArray(input: ParamedicUpdateInput): Promise<{
  compactArray: CompactCodebookPayload;
  safetyWarnings: string[];
}> {
  const safetyWarnings: string[] = [];
  const medTuples: MedTuple[] = [];

  for (const med of input.medications) {
    // 1. Check BRAND_SYNONYMS + GenericMaster (nrcesData.ts)
    let match = lookupDrugBySpokenName(med.spokenDrugName);

    // 2. Fallback to IndexedDB BrandMaster.txt lookup (browser / APK only)
    if (!match && typeof indexedDB !== "undefined") {
      try {
        const brandWireId = await lookupBrandWireId(med.spokenDrugName);
        if (brandWireId !== null) {
          const brandDrug = ID_TO_DRUG.get(brandWireId);
          if (brandDrug) {
            match = { drug: brandDrug };
          }
        }
      } catch {
        // DB not seeded yet — fall through safely to Escape ID 0
      }
    }

    const routeId = lookupRouteId(med.spokenRoute);

    // 3. Escape ID 0: Unknown / manually entered drug (transmits encrypted over LoRa)
    if (!match) {
      const safeName = sanitizeManualDrugName(med.spokenDrugName) || "Unknown";
      const finalDose =
        med.doseValue !== undefined && med.doseValue !== null
          ? med.doseValue
          : 0;
      const unitId = med.spokenUnit != null ? lookupUnitId(med.spokenUnit) : 0;

      safetyWarnings.push(
        `UNKNOWN DRUG (MANUAL): "${safeName}" encoded with escape ID 0 — hospital must verify.`,
      );
      medTuples.push([0, finalDose, unitId, routeId, 1, safeName]);
      continue;
    }

    // Zero-Assumption Rule: use explicit dose, or implied strength ONLY if spoken in brand name (e.g., "Dolo 650")
    const finalDose =
      med.doseValue !== undefined && med.doseValue !== null
        ? med.doseValue
        : (match.impliedDose?.value ?? 0);

    const unitId =
      med.spokenUnit != null
        ? lookupUnitId(med.spokenUnit)
        : (match.impliedDose?.unitId ?? 0);

    // Flag for hospital verification if dose OR unit is missing
    const needsVerify: 0 | 1 = finalDose === 0 || unitId === 0 ? 1 : 0;

    if (needsVerify === 1) {
      safetyWarnings.push(
        `VERIFY DOSAGE: "${match.drug.genericName}" logged without complete dose/unit.`,
      );
    }

    medTuples.push([match.drug.id, finalDose, unitId, routeId, needsVerify]);
  }

  const vitalPairs: Array<[number, number]> = [];
  if (input.vitals) {
    if (input.vitals.gcs !== undefined) vitalPairs.push([50, input.vitals.gcs]);
    if (input.vitals.spo2 !== undefined)
      vitalPairs.push([51, input.vitals.spo2]);
    if (input.vitals.sbp !== undefined) vitalPairs.push([52, input.vitals.sbp]);
    if (input.vitals.dbp !== undefined) vitalPairs.push([53, input.vitals.dbp]);
    if (input.vitals.hr !== undefined) vitalPairs.push([54, input.vitals.hr]);
  }

  const tsSec = Math.floor((input.timestampMs ?? Date.now()) / 1000);

  return {
    compactArray: [
      CODEBOOK_VERSION,
      input.patientId,
      input.alertId,
      tsSec,
      medTuples,
      vitalPairs,
    ],
    safetyWarnings,
  };
}

export async function encodeToEncryptedPacket(
  input: ParamedicUpdateInput,
  sharedSecret = "F2R-HYD-108-DEMO-KEY",
): Promise<EncodedPacketResult> {
  const { compactArray, safetyWarnings } = await buildCompactArray(input);
  const rawJson = JSON.stringify(compactArray);

  const key = await getAesKey(sharedSecret);
  const iv = crypto.getRandomValues(new Uint8Array(12)); // 96-bit GCM nonce

  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoder.encode(rawJson),
  );

  const combined = new Uint8Array(iv.byteLength + ciphertext.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(ciphertext), iv.byteLength);

  return {
    compactArray,
    encryptedBase64: bufferToBase64(combined),
    byteLength: combined.byteLength,
    safetyWarnings,
  };
}
