import { CODEBOOK_VERSION, DRUG_CODEBOOK } from "./nrcesData";

export { CODEBOOK_VERSION, DRUG_CODEBOOK };

export interface DrugEntry {
  id: number; // 2-byte wire index (1..10429)
  nrcesId: string; // Official Indian NRCeS / CDCI Identifier
  genericName: string;
}

export interface DrugLookupResult {
  drug: DrugEntry;
  impliedDose?: { value: number; unitId: number };
}

// 1. Units of Measurement (IDs 0–9)
export const UNIT_MAP: Record<string, number> = {
  unknown: 0,
  mg: 1,
  g: 2,
  gm: 2,
  ml: 3,
  mcg: 4,
  ug: 4,
  iu: 5,
  "%": 6,
  drops: 7,
  units: 8,
};

export function lookupUnitId(spokenUnit?: string | null): number {
  if (!spokenUnit) return 0;
  return UNIT_MAP[spokenUnit.trim().toLowerCase()] ?? 0;
}

// 2. Routes of Administration (IDs 0, 10–19)
export const ROUTE_MAP: Record<string, number> = {
  unknown: 0,
  iv: 10,
  intravenous: 10,
  im: 11,
  intramuscular: 11,
  po: 12,
  oral: 12,
  sc: 13,
  subcutaneous: 13,
  sl: 14,
  sublingual: 14,
  inhaled: 15,
  neb: 15,
  nebulized: 15,
  topical: 16,
  io: 17,
  intraosseous: 17,
};

export function lookupRouteId(spokenRoute?: string | null): number {
  if (!spokenRoute) return 0;
  return ROUTE_MAP[spokenRoute.trim().toLowerCase()] ?? 0;
}

// 3. Common Indian EMS Brand Synonyms
const BRAND_SYNONYMS: Record<
  string,
  { keyword: string; dose?: number; unitId?: number }
> = {
  "dolo 650": { keyword: "acetaminophen", dose: 650, unitId: 1 }, // Explicit in brand name
  dolo: { keyword: "paracetamol" }, // No dose assumed -> flags VERIFY
  crocin: { keyword: "paracetamol" }, // No dose assumed -> flags VERIFY
  monocef: { keyword: "ceftriaxone" }, // No dose assumed -> flags VERIFY
  adrenaline: { keyword: "epinephrine" }, // No dose assumed -> flags VERIFY
};

// Build search list once at startup
const DRUG_LIST: DrugEntry[] = Object.entries(DRUG_CODEBOOK).map(
  ([idx, val]) => ({
    id: Number(idx),
    nrcesId: val.id,
    genericName: val.name,
  }),
);

export function lookupDrugBySpokenName(
  spokenName: string,
): DrugLookupResult | null {
  const q = spokenName.trim().toLowerCase();
  if (!q) return null;

  const syn = BRAND_SYNONYMS[q];
  const searchTerm = syn ? syn.keyword : q;

  const found =
    DRUG_LIST.find((d) => d.genericName.toLowerCase() === searchTerm) ??
    DRUG_LIST.find((d) => d.genericName.toLowerCase().includes(searchTerm));

  if (!found) return null;

  return {
    drug: found,
    impliedDose:
      syn?.dose !== undefined && syn?.unitId !== undefined
        ? { value: syn.dose, unitId: syn.unitId }
        : undefined,
  };
}

// 4. Reverse-lookup maps required by hydrator.ts
// 4. Reverse-lookup Maps required by hydrator.ts (supports .get(id))
// 4. Reverse-lookup Maps required by hydrator.ts (supports .get(id))
export interface CriticalAlertEntry {
  id: number;
  code: string;
  label: string;
  severity: "ROUTINE" | "INFO" | "WARNING" | "CRITICAL";
  erActionRequired: string;
  triggers: string[];
}

export const ID_TO_DRUG = new Map<number, DrugEntry>(
  DRUG_LIST.map((d) => [d.id, d]),
);

export const ID_TO_UNIT = new Map<number, { id: number; symbol: string }>([
  [0, { id: 0, symbol: "UNSPECIFIED" }],
  [1, { id: 1, symbol: "mg" }],
  [2, { id: 2, symbol: "g" }],
  [3, { id: 3, symbol: "ml" }],
  [4, { id: 4, symbol: "mcg" }],
  [5, { id: 5, symbol: "IU" }],
  [6, { id: 6, symbol: "%" }],
  [7, { id: 7, symbol: "drops" }],
  [8, { id: 8, symbol: "units" }],
]);

export const ID_TO_ROUTE = new Map<
  number,
  { id: number; label: string; display: string }
>([
  [0, { id: 0, label: "UNSPECIFIED", display: "Unspecified" }],
  [10, { id: 10, label: "IV", display: "IV (Intravenous)" }],
  [11, { id: 11, label: "IM", display: "IM (Intramuscular)" }],
  [12, { id: 12, label: "PO", display: "PO / Oral" }],
  [13, { id: 13, label: "SC", display: "SC (Subcutaneous)" }],
  [14, { id: 14, label: "SL", display: "SL (Sublingual)" }],
  [15, { id: 15, label: "Inhaled / Neb", display: "Inhaled / Nebulized" }],
  [16, { id: 16, label: "Topical", display: "Topical" }],
  [17, { id: 17, label: "IO", display: "IO (Intraosseous)" }],
]);

export const ID_TO_VITAL = new Map<
  number,
  { id: number; key: string; label: string; unit: string; loincCode: string }
>([
  [
    50,
    { id: 50, key: "gcs", label: "GCS", unit: "score", loincCode: "9269-2" },
  ],
  [51, { id: 51, key: "spo2", label: "SpO2", unit: "%", loincCode: "59408-5" }],
  [52, { id: 52, key: "sbp", label: "SBP", unit: "mmHg", loincCode: "8480-6" }],
  [53, { id: 53, key: "dbp", label: "DBP", unit: "mmHg", loincCode: "8462-4" }],
  [54, { id: 54, key: "hr", label: "HR", unit: "bpm", loincCode: "8867-4" }],
]);

export const ID_TO_ALERT = new Map<number, CriticalAlertEntry>([
  [
    90,
    {
      id: 90,
      code: "ROUTINE_STABLE",
      label: "Routine / Stable Transfer",
      severity: "ROUTINE",
      erActionRequired: "Standard Triage Bed",
      triggers: [],
    },
  ],
  [
    91,
    {
      id: 91,
      code: "RED_ALLERGY",
      label: "Red Allergy Alert",
      severity: "CRITICAL",
      erActionRequired: "Immediate Allergy Lock & Review",
      triggers: ["allergy_lock"],
    },
  ],
  [
    92,
    {
      id: 92,
      code: "ACTIVE_BLEEDING",
      label: "Active Bleeding",
      severity: "CRITICAL",
      erActionRequired: "Trauma Bay / Hemorrhage Protocol",
      triggers: ["trauma_alert"],
    },
  ],
]);
