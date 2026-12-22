import { INDIAN_DRUG_DICTIONARY, matchIndianDrugDictionary } from '../data/indianDrugDictionary';
import { NFI_DOSE_RULES, type NfiDoseRule } from '../data/nfiSafetyRules';
import type { ConfirmedRecord, MedReason, MedRoute, MedUnit, SafetyCheckResult } from './types';

export interface SiblingDraftRecordRef {
  drug: string;
  dose: number;
  unit: MedUnit;
  administeredAt: string;
}

export interface SafetyPatientContext {
  patientAge?: number | null;
  patientAgeUnit?: 'years' | 'months';
  patientWeightKg?: number | null;
  route?: MedRoute | null;
  reason?: MedReason | null;
  siblingDraftItems?: SiblingDraftRecordRef[];
}

const MASS_TO_MCG: Record<string, number> = {
  mcg: 1,
  mg: 1000,
  g: 1_000_000,
};

function normalizeLookupKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeRouteToken(route?: MedRoute | string | null): string | null {
  if (!route) return null;
  const norm = route.trim().toLowerCase();
  if (!norm || norm === 'n/a' || norm === 'na') return null;
  if (norm === 'iv push' || norm === 'ivp' || norm === 'i.v.' || norm === 'intravenous') {
    return 'IV';
  }
  if (norm === 'im' || norm === 'i.m.' || norm === 'intramuscular') return 'IM';
  if (norm === 'io' || norm === 'i.o.' || norm === 'intraosseous') return 'IO';
  if (norm === 'sc' || norm === 'sq' || norm === 'subcut' || norm === 'subcutaneous') return 'SC';
  if (norm === 'po' || norm === 'p.o.' || norm === 'by mouth' || norm === 'orally' || norm === 'oral') {
    return 'oral';
  }
  if (norm === 'sl' || norm === 's.l.' || norm === 'sub-lingual' || norm === 'sublingual') {
    return 'sublingual';
  }
  if (norm === 'in' || norm === 'i.n.' || norm === 'nasal' || norm === 'intranasal') {
    return 'intranasal';
  }
  if (norm === 'neb' || norm === 'nebulized' || norm === 'nebulised') {
    return 'nebulised';
  }
  if (norm === 'mdi' || norm === 'inhaler' || norm === 'inhalation' || norm === 'inhaled') {
    return 'inhaled';
  }
  return route.trim();
}

function ruleMatchesRoute(rule: NfiDoseRule, canonicalRoute: string | null): boolean {
  if (!rule.routes || rule.routes.length === 0) return true;
  if (!canonicalRoute) return false;
  return rule.routes.some((r) => normalizeRouteToken(r) === canonicalRoute);
}

function resolveAgeYears(context?: SafetyPatientContext): number | null {
  const rawAge = context?.patientAge;
  if (rawAge === null || rawAge === undefined || !Number.isFinite(rawAge) || rawAge < 0) {
    return null;
  }
  return context?.patientAgeUnit === 'months' ? rawAge / 12 : rawAge;
}

function ruleMatchesAge(rule: NfiDoseRule, ageYears: number): boolean {
  if (rule.minAgeYears !== undefined && ageYears < rule.minAgeYears) return false;
  if (rule.maxAgeYears !== undefined && ageYears > rule.maxAgeYears) return false;
  return true;
}

function ruleMatchesWeight(rule: NfiDoseRule, weightKg: number): boolean {
  if (rule.minWeightKg !== undefined && weightKg < rule.minWeightKg) return false;
  if (rule.maxWeightKg !== undefined && weightKg > rule.maxWeightKg) return false;
  return true;
}

function extractShortPageRef(sourcePageOrSection: string): string {
  const match = sourcePageOrSection.match(/\b(pp?\.\s*\d+(?:\s*-\s*\d+)?)/i);
  return match ? `NFI 2026 ${match[1]}` : 'NFI 2026';
}

function formatWindowLabel(minutes: number): string {
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? '24-hour' : `${days * 24}-hour`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours}-hour`;
  }
  return `${minutes}-minute`;
}

function formatUsualRange(rule: NfiDoseRule): string {
  if (rule.usualDoseMin !== undefined && rule.usualDoseMax !== undefined) {
    return rule.usualDoseMin === rule.usualDoseMax
      ? `${rule.usualDoseMax} ${rule.unit}`
      : `${rule.usualDoseMin}-${rule.usualDoseMax} ${rule.unit}`;
  }
  if (rule.usualDoseMax !== undefined) {
    return `up to ${rule.usualDoseMax} ${rule.unit}`;
  }
  if (rule.weightDoseRange) {
    const w = rule.weightDoseRange;
    const base =
      w.minPerKg === w.maxPerKg
        ? `${w.maxPerKg} ${w.unitPerKg}/kg`
        : `${w.minPerKg}-${w.maxPerKg} ${w.unitPerKg}/kg`;
    return w.maxSingleDose !== undefined ? `${base} (max single ${w.maxSingleDose} ${w.unitPerKg})` : base;
  }
  return 'see clinical reference';
}

/**
 * Converts between metric mass units (g, mg, mcg). Incompatible dimensions
 * return null so volumetric/flow units (ml, L/min, J) never silently pass
 * mass-based threshold checks.
 */
export function convertDose(dose: number, fromUnit: MedUnit, toUnit: MedUnit): number | null {
  if (fromUnit === toUnit) return dose;
  if (fromUnit in MASS_TO_MCG && toUnit in MASS_TO_MCG) {
    const inMcg = dose * MASS_TO_MCG[fromUnit];
    return inMcg / MASS_TO_MCG[toUnit];
  }
  return null;
}

/**
 * Normalizes generic names, Indian brand names, EMS shorthand, and common
 * spelling variants to a canonical generic drug identifier before rule checks.
 */
export function resolveCanonicalGeneric(rawDrug: string): string {
  const trimmed = rawDrug.trim();
  if (!trimmed) return '';
  const norm = normalizeLookupKey(trimmed);

  for (const rule of NFI_DOSE_RULES) {
    if (normalizeLookupKey(rule.genericDrug) === norm) {
      return rule.genericDrug;
    }
    if (rule.aliasesAndBrands.some((alias) => normalizeLookupKey(alias) === norm)) {
      return rule.genericDrug;
    }
  }

  for (const entry of INDIAN_DRUG_DICTIONARY) {
    if (normalizeLookupKey(entry.generic) === norm) {
      return entry.generic;
    }
    if (entry.aliases.some((alias) => normalizeLookupKey(alias) === norm)) {
      return entry.generic;
    }
  }

  const dictMatch = matchIndianDrugDictionary(trimmed);
  if (dictMatch) {
    return dictMatch.entry.generic;
  }

  return trimmed;
}

/**
 * Retrieves curated rule metadata for a normalized or raw drug name (read-only).
 */
export function getSafetyRulesForDrug(drugName: string): readonly NfiDoseRule[] {
  const canonical = resolveCanonicalGeneric(drugName);
  const normCanonical = normalizeLookupKey(canonical);
  return NFI_DOSE_RULES.filter(
    (rule) => normalizeLookupKey(rule.genericDrug) === normCanonical
  );
}

/**
 * Evaluates administered dose against verified NFI 2026 quantitative ceilings only.
 * Emits a concise alert (and requires acknowledgement) ONLY when:
 * 1. A numeric dose > 0 and valid unit are present,
 * 2. A verified rule applies to the drug, age, weight, route, and indication context, and
 * 3. The converted dose exceeds that verified single or cumulative ceiling.
 */
export function checkSafety(
  drug: string,
  dose: number,
  unit: MedUnit,
  existingRecords: ConfirmedRecord[],
  currentTime: Date = new Date(),
  context?: SafetyPatientContext
): SafetyCheckResult {
  const warnings: string[] = [];
  const pushUnique = (msg: string) => {
    if (!warnings.includes(msg)) {
      warnings.push(msg);
    }
  };

  if (!Number.isFinite(dose) || dose <= 0 || !unit || unit === 'N/A') {
    return { warnings, isWarning: false };
  }

  const canonicalDrug = resolveCanonicalGeneric(drug);
  if (!canonicalDrug) {
    return { warnings, isWarning: false };
  }

  const allRules = getSafetyRulesForDrug(canonicalDrug);
  const verifiedRules = allRules.filter(
    (r) =>
      r.verificationStatus === 'verified_nfi_indian_reference' &&
      r.ruleType !== 'manual_review_only'
  );
  if (verifiedRules.length === 0) {
    return { warnings, isWarning: false };
  }

  const ageYears = resolveAgeYears(context);
  const canonicalRoute = normalizeRouteToken(context?.route);
  const canonicalReason = context?.reason?.trim().toLowerCase() || null;
  const weightKg =
    context?.patientWeightKg !== null &&
    context?.patientWeightKg !== undefined &&
    Number.isFinite(context.patientWeightKg) &&
    context.patientWeightKg > 0
      ? context.patientWeightKg
      : null;

  // 1. Patient age scoping: never apply adult limits to children or unverified pediatric brackets.
  let candidateRules =
    ageYears !== null
      ? verifiedRules.filter((rule) => ruleMatchesAge(rule, ageYears))
      : verifiedRules.filter(
          (rule) => rule.patientScope === 'adult' || rule.patientScope === 'all_ages'
        );

  if (candidateRules.length === 0) {
    return { warnings, isWarning: false };
  }

  // 2. Weight scoping: skip weight-based rules when patient weight is absent.
  candidateRules = candidateRules.filter((rule) => {
    if (rule.requiresWeightKg && weightKg === null) return false;
    if (weightKg !== null) return ruleMatchesWeight(rule, weightKg);
    return true;
  });

  if (candidateRules.length === 0) {
    return { warnings, isWarning: false };
  }

  // 3. Route scoping: when route is spoken, match only verified rules for that route.
  // When route is omitted, apply only if all rules for this drug share one single route family.
  const allDrugRoutes = new Set(
    allRules.flatMap((r) => (r.routes || []).map((rt) => normalizeRouteToken(rt) || rt))
  );
  candidateRules = candidateRules.filter((rule) => {
    if (!rule.routes || rule.routes.length === 0) return true;
    if (canonicalRoute !== null) return ruleMatchesRoute(rule, canonicalRoute);
    return allDrugRoutes.size <= 1;
  });

  if (candidateRules.length === 0) {
    return { warnings, isWarning: false };
  }

  // 4. Indication scoping: match recorded indication or non-locked rules only.
  if (canonicalReason !== null) {
    const exactInd = candidateRules.filter(
      (r) => r.indications && r.indications.some((ind) => ind.toLowerCase() === canonicalReason)
    );
    const generalInd = candidateRules.filter((r) => !r.indications || r.indications.length === 0);
    candidateRules = exactInd.length > 0 ? exactInd : generalInd;
  } else {
    candidateRules = candidateRules.filter(
      (r) =>
        !r.indications ||
        r.indications.length === 0 ||
        r.indications.some((ind) => ind.toLowerCase() === 'other medical')
    );
  }

  if (candidateRules.length === 0) {
    return { warnings, isWarning: false };
  }

  // If multiple verified brackets remain (e.g. generic adult ceiling without age or indication split),
  // check against the highest applicable upper ceiling so mid-range valid doses never false-alert.
  const rulesToEvaluate: NfiDoseRule[] =
    candidateRules.length > 1
      ? [...candidateRules]
          .sort(
            (a, b) =>
              (b.usualDoseMax ?? b.maxCumulativeDose ?? 0) -
              (a.usualDoseMax ?? a.maxCumulativeDose ?? 0)
          )
          .slice(0, 1)
      : candidateRules;

  for (const rule of rulesToEvaluate) {
    const refLabel = extractShortPageRef(rule.sourcePageOrSection);
    let singleDoseExceeded = false;

    if (rule.requiresWeightKg && rule.weightDoseRange && weightKg !== null) {
      const convertedForWeight = convertDose(dose, unit, rule.weightDoseRange.unitPerKg);
      if (convertedForWeight !== null) {
        const perKg = convertedForWeight / weightKg;
        const maxPerKg = rule.weightDoseRange.maxPerKg;
        const maxSingle = rule.weightDoseRange.maxSingleDose;
        if (
          perKg > maxPerKg + 1e-6 ||
          (maxSingle !== undefined && convertedForWeight > maxSingle + 1e-6)
        ) {
          singleDoseExceeded = true;
          pushUnique(
            `${canonicalDrug} ${dose} ${unit} (${perKg.toFixed(2)} ${rule.weightDoseRange.unitPerKg}/kg) exceeds ${refLabel} limit (${formatUsualRange(rule)}). Clinical review required.`
          );
        }
      }
    }

    const convertedDose = convertDose(dose, unit, rule.unit);
    if (convertedDose === null) {
      continue;
    }

    if (rule.usualDoseMax !== undefined && convertedDose > rule.usualDoseMax) {
      singleDoseExceeded = true;
      pushUnique(
        `${canonicalDrug} ${dose} ${unit} exceeds the ${refLabel} usual dose (${formatUsualRange(rule)}). Clinical review required.`
      );
    }

    if (
      rule.ruleType === 'cumulative' &&
      rule.cumulativeWindowMinutes !== undefined &&
      rule.maxCumulativeDose !== undefined
    ) {
      const windowMs = rule.cumulativeWindowMinutes * 60_000;
      const currentMs = currentTime.getTime();
      let priorTotal = 0;

      for (const rec of existingRecords) {
        const recCanonical = resolveCanonicalGeneric(rec.drug || rec.intervention || '');
        if (recCanonical.toLowerCase() !== canonicalDrug.toLowerCase()) continue;
        if (!Number.isFinite(rec.dose) || rec.dose <= 0 || rec.unit === 'N/A') continue;

        const recTime = new Date(rec.administeredAt).getTime();
        if (isNaN(recTime)) continue;
        const deltaMs = currentMs - recTime;
        if (deltaMs >= 0 && deltaMs <= windowMs) {
          const convertedPrior = convertDose(rec.dose, rec.unit, rule.unit);
          if (convertedPrior !== null) {
            priorTotal += convertedPrior;
          }
        }
      }

      for (const sib of context?.siblingDraftItems || []) {
        const sibCanonical = resolveCanonicalGeneric(sib.drug || '');
        if (sibCanonical.toLowerCase() !== canonicalDrug.toLowerCase()) continue;
        if (!Number.isFinite(sib.dose) || sib.dose <= 0 || sib.unit === 'N/A') continue;

        const sibTime = new Date(sib.administeredAt).getTime();
        if (isNaN(sibTime) || Math.abs(currentMs - sibTime) <= windowMs) {
          const convertedSib = convertDose(sib.dose, sib.unit, rule.unit);
          if (convertedSib !== null) {
            priorTotal += convertedSib;
          }
        }
      }

      const totalWithAll = priorTotal + convertedDose;
      const showCumulativeWarning =
        totalWithAll > rule.maxCumulativeDose &&
        (!singleDoseExceeded || priorTotal > 0);

      if (showCumulativeWarning) {
        pushUnique(
          `${canonicalDrug} ${formatWindowLabel(rule.cumulativeWindowMinutes)} total (${totalWithAll} ${rule.unit}) exceeds ${refLabel} limit (${rule.maxCumulativeDose} ${rule.unit}). Clinical review required.`
        );
      }
    }
  }

  return {
    warnings,
    isWarning: warnings.length > 0,
  };
}
