import type { ConfirmedRecord, MedUnit, SafetyCheckResult } from './types';
import { matchIndianDrugDictionary } from '../data/indianDrugDictionary';

interface MaxDoseRule {
  maxAmount: number;
  unit: MedUnit;
  explanation: string;
}

const MAX_DOSE_LIMITS: Record<string, MaxDoseRule> = {
  Midazolam: {
    maxAmount: 10,
    unit: 'mg',
    explanation: 'Standard adult max single dose is 10 mg (status epilepticus).',
  },
  Epinephrine: {
    maxAmount: 1,
    unit: 'mg',
    explanation: 'Standard adult max single dose is 1 mg (cardiac arrest) or 0.5 mg (anaphylaxis).',
  },
  Morphine: {
    maxAmount: 15,
    unit: 'mg',
    explanation: 'Standard adult single dose analgesia rarely exceeds 10–15 mg without physician order.',
  },
  Fentanyl: {
    maxAmount: 200,
    unit: 'mcg',
    explanation: 'Standard single adult dose is 25–100 mcg. >200 mcg requires medical control.',
  },
  Naloxone: {
    maxAmount: 4,
    unit: 'mg',
    explanation: 'Typical initial dose is 0.4–2 mg. Dosages >4 mg should be titrated with caution.',
  },
  Aspirin: {
    maxAmount: 325,
    unit: 'mg',
    explanation: 'Standard cardiac protocol is 162–324 mg chewed.',
  },
  Nitroglycerin: {
    maxAmount: 0.8,
    unit: 'mg',
    explanation: 'Standard sublingual dose is 0.4 mg repeated as indicated with systolic BP >90.',
  },
  Amiodarone: {
    maxAmount: 300,
    unit: 'mg',
    explanation: 'Initial cardiac arrest bolus is 300 mg IV/IO.',
  },
  'Tranexamic Acid': {
    maxAmount: 1,
    unit: 'g',
    explanation: 'Standard trauma hemorrhage bolus is 1 g IV/IO over 10 minutes.',
  },
  'TXA (Tranexamic Acid)': {
    maxAmount: 1,
    unit: 'g',
    explanation: 'Standard trauma hemorrhage bolus is 1 g IV/IO over 10 minutes.',
  },
  Atropine: {
    maxAmount: 3,
    unit: 'mg',
    explanation: 'Cumulative vagolytic limit is 3 mg. Single dose >3 mg is toxic.',
  },
  Ondansetron: {
    maxAmount: 8,
    unit: 'mg',
    explanation: 'Standard single adult IV or ODT dose is 4–8 mg.',
  },
  Salbutamol: {
    maxAmount: 5,
    unit: 'mg',
    explanation: 'Standard single nebulised dose is 2.5–5 mg.',
  },
  Ipratropium: {
    maxAmount: 500,
    unit: 'mcg',
    explanation: 'Standard single nebulised adult dose is 500 mcg.',
  },
  Diazepam: {
    maxAmount: 10,
    unit: 'mg',
    explanation: 'Standard single IV bolus is 5–10 mg.',
  },
  Ketamine: {
    maxAmount: 200,
    unit: 'mg',
    explanation: 'Standard procedural/sedation single bolus is 1–2 mg/kg (capped at 200 mg).',
  },
  'Dextrose (D50)': {
    maxAmount: 50,
    unit: 'ml',
    explanation: 'Standard single ampule is 50 ml of 50% dextrose (25 g).',
  },
  'Dextrose 50%': {
    maxAmount: 50,
    unit: 'ml',
    explanation: 'Standard single adult bolus is 50 ml of 50% dextrose.',
  },
  'Oral Glucose': {
    maxAmount: 30,
    unit: 'g',
    explanation: 'Standard oral gel dose is 15–30 g if airway intact.',
  },
  Glucagon: {
    maxAmount: 1,
    unit: 'mg',
    explanation: 'Standard adult IM/IN dose is 1 mg.',
  },
  Paracetamol: {
    maxAmount: 1000,
    unit: 'mg',
    explanation: 'Standard adult single dose is 500–1000 mg (max 4 g/24h).',
  },
  Diclofenac: {
    maxAmount: 75,
    unit: 'mg',
    explanation: 'Standard adult single IM/IV dose is 75 mg.',
  },
  Tramadol: {
    maxAmount: 100,
    unit: 'mg',
    explanation: 'Standard adult single dose is 50–100 mg.',
  },
  Pantoprazole: {
    maxAmount: 80,
    unit: 'mg',
    explanation: 'Standard adult IV/oral single dose is 40 mg.',
  },
  Oxygen: {
    maxAmount: 15,
    unit: 'L/min',
    explanation: 'High-flow non-rebreather delivery is typically capped at 15 L/min.',
  },
  'Normal Saline': {
    maxAmount: 2000,
    unit: 'ml',
    explanation: 'Rapid bolus should be reassessed after each 500–1000 ml infusion.',
  },
  '0.9% Sodium Chloride': {
    maxAmount: 2000,
    unit: 'ml',
    explanation: 'Rapid bolus should be reassessed after each 500–1000 ml infusion.',
  },
};

// Hard upper emergency bounds triggering prominent HIGH-RISK DOSE alerts
const CRITICAL_HIGH_RISK_BOUNDS: Record<string, MaxDoseRule> = {
  Epinephrine: {
    maxAmount: 5,
    unit: 'mg',
    explanation: 'Exceeds safe emergency cumulative/bolus bound (>5 mg Epinephrine). Verify units (mg vs mcg).',
  },
  Atropine: {
    maxAmount: 5,
    unit: 'mg',
    explanation: 'Exceeds safe emergency bound (>5 mg Atropine).',
  },
  Midazolam: {
    maxAmount: 20,
    unit: 'mg',
    explanation: 'Exceeds safe emergency bound (>20 mg Midazolam — high respiratory depression risk).',
  },
  Paracetamol: {
    maxAmount: 4000,
    unit: 'mg',
    explanation: 'Exceeds safe 4000 mg (4 g) limit — acute hepatotoxicity risk.',
  },
  Morphine: {
    maxAmount: 20,
    unit: 'mg',
    explanation: 'Exceeds safe emergency single-bolus bound (>20 mg Morphine).',
  },
  Fentanyl: {
    maxAmount: 400,
    unit: 'mcg',
    explanation: 'Exceeds safe emergency bound (>400 mcg Fentanyl — verify mcg vs mg).',
  },
  Aspirin: {
    maxAmount: 600,
    unit: 'mg',
    explanation: 'Exceeds acute emergency antiplatelet upper bound (>600 mg).',
  },
  Diclofenac: {
    maxAmount: 150,
    unit: 'mg',
    explanation: 'Exceeds safe adult daily dose limit (>150 mg Diclofenac).',
  },
  Amiodarone: {
    maxAmount: 450,
    unit: 'mg',
    explanation: 'Exceeds emergency single bolus bound (>450 mg Amiodarone).',
  },
  Naloxone: {
    maxAmount: 10,
    unit: 'mg',
    explanation: 'Exceeds standard resuscitation reversal bound (>10 mg Naloxone).',
  },
};

function convertDose(amount: number, fromUnit: MedUnit, toUnit: MedUnit): number | null {
  if (fromUnit === toUnit) return amount;

  if (fromUnit === 'mg' && toUnit === 'mcg') return amount * 1000;
  if (fromUnit === 'mcg' && toUnit === 'mg') return amount / 1000;

  if (fromUnit === 'g' && toUnit === 'mg') return amount * 1000;
  if (fromUnit === 'mg' && toUnit === 'g') return amount / 1000;

  return null;
}

function resolveCanonicalGeneric(drugInput: string): string {
  // Strip trailing " (Brand)" if present before matching dictionary
  const baseName = drugInput.replace(/\s*\([^)]+\)\s*$/, '').trim();
  const matched = matchIndianDrugDictionary(baseName);
  return matched ? matched.entry.generic : baseName;
}

/**
 * Runs zero-assumption clinical safety checks:
 * 1. Critical high-risk emergency upper-bound alerts (e.g. Epinephrine > 5 mg, Atropine > 5 mg, Midazolam > 20 mg)
 * 2. Standard single-dose protocol thresholds
 * 3. Duplicate administration within 2 minutes
 */
export function checkSafety(
  drug: string,
  dose: number,
  unit: MedUnit,
  existingRecords: ConfirmedRecord[],
  currentTime: Date = new Date()
): SafetyCheckResult {
  const warnings: string[] = [];
  const trimmedDrug = drug.trim();
  if (!trimmedDrug) {
    return { warnings, isWarning: false };
  }

  const canonicalDrug = resolveCanonicalGeneric(trimmedDrug);

  // 1. Critical High-Risk Emergency Bound Check
  const criticalRule = CRITICAL_HIGH_RISK_BOUNDS[canonicalDrug];
  if (criticalRule && unit !== 'N/A') {
    const converted = convertDose(dose, unit, criticalRule.unit);
    if (converted !== null && converted > criticalRule.maxAmount) {
      warnings.push(
        `CRITICAL HIGH-RISK DOSE: ${dose} ${unit} of ${canonicalDrug} exceeds emergency limit (${criticalRule.maxAmount} ${criticalRule.unit}). ${criticalRule.explanation}`
      );
    }
  }

  // 2. Standard Protocol Single-Dose Warning (skip duplicating identical rule message if already flagged critical for same threshold)
  const rule = MAX_DOSE_LIMITS[canonicalDrug];
  if (rule && unit !== 'N/A') {
    const converted = convertDose(dose, unit, rule.unit);
    if (converted !== null && converted > rule.maxAmount) {
      warnings.push(
        `High Dose Warning: ${dose} ${unit} exceeds standard prehospital single dose limit of ${rule.maxAmount} ${rule.unit}. ${rule.explanation}`
      );
    }
  }

  // 3. Duplicate Check within 2 minutes (120,000 ms)
  const TWO_MINUTES_MS = 2 * 60 * 1000;
  const currentMs = currentTime.getTime();

  for (const record of existingRecords) {
    const existingGeneric = resolveCanonicalGeneric(record.drug);
    if (existingGeneric.toLowerCase() === canonicalDrug.toLowerCase()) {
      const recordTime = new Date(record.administeredAt).getTime();
      const diffMs = Math.abs(currentMs - recordTime);

      if (diffMs <= TWO_MINUTES_MS) {
        const secondsAgo = Math.max(1, Math.round(diffMs / 1000));
        const routeNote = record.route && record.route !== 'N/A' ? ` via ${record.route}` : '';
        warnings.push(
          `Possible Duplicate Warning: ${record.drug} ${record.dose} ${record.unit}${routeNote} was already logged ~${secondsAgo}s ago.`
        );
        break;
      }
    }
  }

  return {
    warnings,
    isWarning: warnings.length > 0,
  };
}
