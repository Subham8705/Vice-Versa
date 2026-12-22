import type { MedUnit } from '../lib/types';

export interface IndianDrugEntry {
  id: string;
  generic: string;
  drugCode: string; // SNOMED CT / NRCeS CDCI aligned concept ID
  aliases: string[]; // Canonical & Indian brand names / EMS shorthand (lowercase)
  fixedStrengths?: Record<string, { value: number; unit: MedUnit }>; // Explicit brand-encoded strengths only
  fuzzyEligible?: boolean; // Enable bounded edit-distance matching for longer brand/generic names
}

/**
 * Curated offline dictionary mapping Indian brand names, OTC analgesics/cardiac meds,
 * resuscitation agents, antibiotics, fluids, and EMS shorthand to NRCeS CDCI / SNOMED CT generic concepts.
 */
export const INDIAN_DRUG_DICTIONARY: IndianDrugEntry[] = [
  // Analgesics / Antipyretics
  {
    id: 'paracetamol',
    generic: 'Paracetamol',
    drugCode: '387517004',
    aliases: ['paracetamol', 'acetaminophen', 'pcm', 'dolo 650', 'dolo 500', 'dolo', 'crocin', 'calpol'],
    fixedStrengths: {
      'dolo 650': { value: 650, unit: 'mg' },
      'dolo 500': { value: 500, unit: 'mg' },
    },
    fuzzyEligible: true,
  },
  {
    id: 'ibuprofen-paracetamol',
    generic: 'Ibuprofen + Paracetamol',
    drugCode: '387207008',
    aliases: ['combiflam', 'ibuprofen paracetamol', 'ibuprofen + paracetamol'],
    fuzzyEligible: true,
  },
  {
    id: 'diclofenac',
    generic: 'Diclofenac',
    drugCode: '7034005',
    aliases: ['diclofenac', 'voveran'],
    fuzzyEligible: true,
  },
  {
    id: 'tramadol',
    generic: 'Tramadol',
    drugCode: '386858008',
    aliases: ['tramadol', 'tramazac'],
    fuzzyEligible: true,
  },
  {
    id: 'morphine',
    generic: 'Morphine',
    drugCode: '373529000',
    aliases: ['morphine sulfate', 'morphine'],
    fuzzyEligible: true,
  },
  {
    id: 'fentanyl',
    generic: 'Fentanyl',
    drugCode: '373492002',
    aliases: ['fentanyl', 'sublimaze'],
    fuzzyEligible: true,
  },
  {
    id: 'ketamine',
    generic: 'Ketamine',
    drugCode: '373464007',
    aliases: ['ketamine', 'ketalar'],
    fuzzyEligible: true,
  },

  // Cardiac / Antiplatelets
  {
    id: 'aspirin',
    generic: 'Aspirin',
    drugCode: '387458008',
    aliases: [
      'aspirin',
      'acetylsalicylic acid',
      'asa',
      'ecosprin 75',
      'ecosprin 150',
      'ecosprin',
      'disprin',
    ],
    fixedStrengths: {
      'ecosprin 75': { value: 75, unit: 'mg' },
      'ecosprin 150': { value: 150, unit: 'mg' },
    },
    fuzzyEligible: true,
  },
  {
    id: 'isosorbide-dinitrate',
    generic: 'Isosorbide Dinitrate',
    drugCode: '387332007',
    aliases: ['isosorbide dinitrate', 'sorbitrate 5', 'sorbitrate', 'isordil'],
    fixedStrengths: {
      'sorbitrate 5': { value: 5, unit: 'mg' },
    },
    fuzzyEligible: true,
  },
  {
    id: 'nitroglycerin',
    generic: 'Nitroglycerin',
    drugCode: '387404004',
    aliases: ['nitroglycerin', 'nitrostat', 'nitro', 'gtn'],
    fuzzyEligible: true,
  },
  {
    id: 'clopidogrel',
    generic: 'Clopidogrel',
    drugCode: '386952008',
    aliases: ['clopidogrel', 'clopilet', 'deplatt'],
    fuzzyEligible: true,
  },
  {
    id: 'furosemide',
    generic: 'Furosemide',
    drugCode: '387475002',
    aliases: ['furosemide', 'frusemide', 'lasix'],
    fuzzyEligible: true,
  },
  {
    id: 'amiodarone',
    generic: 'Amiodarone',
    drugCode: '372821002',
    aliases: ['amiodarone', 'cordarone'],
    fuzzyEligible: true,
  },
  {
    id: 'atropine',
    generic: 'Atropine',
    drugCode: '372832002',
    aliases: ['atropine sulfate', 'atropine'],
    fuzzyEligible: true,
  },

  // Resuscitation / Airway / Allergy / Seizure
  {
    id: 'epinephrine',
    generic: 'Epinephrine',
    drugCode: '387362001',
    aliases: ['epinephrine', 'adrenaline', 'epipen', 'epi'],
    fuzzyEligible: true,
  },
  {
    id: 'pheniramine',
    generic: 'Pheniramine',
    drugCode: '395831005',
    aliases: ['pheniramine', 'avil'],
    fuzzyEligible: true,
  },
  {
    id: 'cetirizine',
    generic: 'Cetirizine',
    drugCode: '372523007',
    aliases: [
      'cetirizine',
      'cetirizine hydrochloride',
      'cetirizine hcl',
      'cetrizine',
      'cetzine',
      'okacet',
      'alerid',
      'zyrtec',
    ],
    fuzzyEligible: true,
  },
  {
    id: 'dexamethasone',
    generic: 'Dexamethasone',
    drugCode: '372584003',
    aliases: ['dexamethasone', 'decdan', 'dexona'],
    fuzzyEligible: true,
  },
  {
    id: 'hydrocortisone',
    generic: 'Hydrocortisone',
    drugCode: '396458002',
    aliases: ['hydrocortisone', 'efcorlin', 'hydrocort'],
    fuzzyEligible: true,
  },
  {
    id: 'etofylline-theophylline',
    generic: 'Etofylline + Theophylline',
    drugCode: '372810006',
    aliases: ['deriphyllin', 'etofylline theophylline', 'etofylline + theophylline'],
    fuzzyEligible: true,
  },
  {
    id: 'salbutamol',
    generic: 'Salbutamol',
    drugCode: '372897005',
    aliases: ['salbutamol', 'albuterol', 'asthalin', 'ventolin'],
    fuzzyEligible: true,
  },
  {
    id: 'ipratropium-salbutamol',
    generic: 'Ipratropium + Salbutamol',
    drugCode: '716013004',
    aliases: ['duolin', 'ipratropium salbutamol', 'ipratropium + salbutamol'],
    fuzzyEligible: true,
  },
  {
    id: 'ipratropium',
    generic: 'Ipratropium',
    drugCode: '372518007',
    aliases: ['ipratropium', 'atrovent'],
    fuzzyEligible: true,
  },
  {
    id: 'midazolam',
    generic: 'Midazolam',
    drugCode: '373476007',
    aliases: ['midazolam', 'mezolam', 'midaz', 'versed'],
    fuzzyEligible: true,
  },
  {
    id: 'diazepam',
    generic: 'Diazepam',
    drugCode: '387264003',
    aliases: ['diazepam', 'valium'],
    fuzzyEligible: true,
  },
  {
    id: 'levetiracetam',
    generic: 'Levetiracetam',
    drugCode: '387000003',
    aliases: ['levetiracetam', 'levipil'],
    fuzzyEligible: true,
  },
  {
    id: 'phenytoin',
    generic: 'Phenytoin',
    drugCode: '387220006',
    aliases: ['phenytoin', 'epsolin', 'eptoin'],
    fuzzyEligible: true,
  },
  {
    id: 'phenobarbitone',
    generic: 'Phenobarbitone',
    drugCode: '373505007',
    aliases: ['phenobarbitone', 'phenobarbital', 'gardenal'],
    fuzzyEligible: true,
  },
  {
    id: 'naloxone',
    generic: 'Naloxone',
    drugCode: '372890007',
    aliases: ['naloxone', 'narcan'],
    fuzzyEligible: true,
  },

  // GI / Fluids / Antibiotics / Antifibrinolytics / Glucose / Oxygen
  {
    id: 'pantoprazole',
    generic: 'Pantoprazole',
    drugCode: '395821003',
    aliases: ['pantoprazole', 'pan 40', 'pantop', 'pantocid'],
    fixedStrengths: {
      'pan 40': { value: 40, unit: 'mg' },
    },
    fuzzyEligible: true,
  },
  {
    id: 'ondansetron',
    generic: 'Ondansetron',
    drugCode: '372487007',
    aliases: ['ondansetron', 'emeset', 'ondem', 'zofran'],
    fuzzyEligible: true,
  },
  {
    id: 'metoclopramide',
    generic: 'Metoclopramide',
    drugCode: '372776000',
    aliases: ['metoclopramide', 'perinorm'],
    fuzzyEligible: true,
  },
  {
    id: 'hyoscine',
    generic: 'Hyoscine Butylbromide',
    drugCode: '395738007',
    aliases: ['hyoscine butylbromide', 'hyoscine', 'buscopan'],
    fuzzyEligible: true,
  },
  {
    id: 'amoxicillin-clavulanate',
    generic: 'Amoxicillin + Clavulanic Acid',
    drugCode: '392254000',
    aliases: [
      'amoxicillin clavulanic acid',
      'amoxicillin + clavulanic acid',
      'co-amoxiclav',
      'augmentin 625',
      'augmentin',
    ],
    fixedStrengths: {
      'augmentin 625': { value: 625, unit: 'mg' },
    },
    fuzzyEligible: true,
  },
  {
    id: 'ceftriaxone',
    generic: 'Ceftriaxone',
    drugCode: '372670001',
    aliases: ['ceftriaxone', 'monocef'],
    fuzzyEligible: true,
  },
  {
    id: 'cefotaxime',
    generic: 'Cefotaxime',
    drugCode: '372704009',
    aliases: ['cefotaxime', 'taxim'],
    fuzzyEligible: true,
  },
  {
    id: 'metronidazole',
    generic: 'Metronidazole',
    drugCode: '372602008',
    aliases: ['metronidazole', 'metrogyl'],
    fuzzyEligible: true,
  },
  {
    id: 'tranexamic-acid',
    generic: 'Tranexamic Acid',
    drugCode: '386960003',
    aliases: ['tranexamic acid', 'txa', 'pause', 'tranexa'],
    fuzzyEligible: true,
  },
  {
    id: 'normal-saline',
    generic: '0.9% Sodium Chloride',
    drugCode: '387390002',
    aliases: ['0.9% sodium chloride', 'sodium chloride 0.9%', 'normal saline', '0.9 nacl', 'nacl', 'ns'],
    fuzzyEligible: false,
  },
  {
    id: 'ringers-lactate',
    generic: "Ringer's Lactate",
    drugCode: '387544009',
    aliases: ["ringer's lactate", 'ringers lactate', 'lactated ringers', 'rl'],
    fuzzyEligible: true,
  },
  {
    id: 'dextrose-normal-saline',
    generic: 'Dextrose Normal Saline',
    drugCode: '413936000',
    aliases: ['dextrose normal saline', 'dns'],
    fuzzyEligible: false,
  },
  {
    id: 'dextrose-25',
    generic: 'Dextrose 25%',
    drugCode: '67079006',
    aliases: ['dextrose 25%', 'dextrose 25', 'd25', 'd 25'],
    fuzzyEligible: false,
  },
  {
    id: 'dextrose-50',
    generic: 'Dextrose 50%',
    drugCode: '67079006',
    aliases: ['dextrose 50%', 'dextrose 50', 'd50', 'd 50', 'dextrose'],
    fuzzyEligible: false,
  },
  {
    id: 'oral-glucose',
    generic: 'Oral Glucose',
    drugCode: '67079006',
    aliases: ['oral glucose', 'glucose gel', 'glutose'],
    fuzzyEligible: true,
  },
  {
    id: 'glucagon',
    generic: 'Glucagon',
    drugCode: '66487007',
    aliases: ['glucagon'],
    fuzzyEligible: true,
  },
  {
    id: 'ors',
    generic: 'Oral Rehydration Salts',
    drugCode: '387109000',
    aliases: ['oral rehydration salts', 'electral', 'ors'],
    fuzzyEligible: true,
  },
  {
    id: 'oxygen',
    generic: 'Oxygen',
    drugCode: '24099007',
    aliases: ['oxygen therapy', 'oxygen', 'o2'],
    fuzzyEligible: true,
  },
];

export interface BrandMatchResult {
  entry: IndianDrugEntry;
  matchedAlias: string;
  matchedSurfaceText: string; // Preserves user's spoken/typed text (e.g. "Dolo 650" or "dollow 650")
  brandSpoken?: string; // Clean normalized brand display (undefined if generic itself was spoken)
  fixedStrength?: { value: number; unit: MedUnit };
  isFuzzyMatch: boolean;
  start: number;
  end: number;
}

// Common non-drug clinical words excluded from un-numbered fuzzy matching
const FUZZY_STOP_WORDS = new Set([
  'gave',
  'give',
  'given',
  'administer',
  'administered',
  'patient',
  'tablet',
  'tablets',
  'capsule',
  'injection',
  'push',
  'oral',
  'orally',
  'pain',
  'chest',
  'severe',
  'acute',
  'mild',
  'fever',
  'minutes',
  'minute',
  'allergic',
  'allergy',
  'denied',
  'stopped',
  'taking',
  'refused',
  'withheld',
  'seizure',
  'cardiac',
  'arrest',
  'trauma',
  'bleeding',
  'breathing',
  'difficulty',
  'anaphylaxis',
  'overdose',
  'burns',
  'sugar',
  'morning',
  'evening',
  'today',
  'history',
  'afterward',
  'right',
  'left',
  'applied',
  'started',
  'compressions',
  'tourniquet',
  'nebulizer',
  'nebuliser',
  'nebulized',
  'nebulised',
  'liters',
  'litres',
  'liter',
  'litre',
  'milligrams',
  'milligram',
  'milliliters',
  'millilitres',
  'micrograms',
  'grams',
  'therapy',
  'another',
  'second',
  'followed',
  'years',
  'months',
  'weight',
  'patient',
  'patiently',
  'person',
  'child',
  'adult',
  'dose',
  'doses',
  'amount',
  'volume',
  'fluid',
  'fluids',
  'unit',
  'units',
  'tab',
  'tabs',
  'cap',
  'caps',
  'bottle',
  'vial',
  'ampoule',
  'pack',
  'strip',
  'drop',
  'drops',
  'spray',
  'sprays',
  'puff',
  'puffs',
  'syrup',
  'count',
  'score',
  'rate',
  'room',
  'bed',
  'hours',
  'vitals',
  'complaint',
  'chief',
  'male',
  'female',
  'unresponsive',
  'alert',
  'medication',
  'medications',
  'treatment',
  'details',
  'particulars',
  'total',
]);

// Words allowed ONLY when explicitly paired with an exact fixed brand strength
// (e.g. "total 650 tablet", "do 650", "ban 40") and NOT followed by mass/volume units.
const CONTEXTUAL_STRENGTH_PAIRED_TOKENS = new Set([
  'total',
  'do',
  'to',
  'too',
  'two',
  'ban',
  'fan',
]);

const DOSE_UNIT_OR_MEASURE_FOLLOW_WORDS = new Set([
  'mg',
  'mcg',
  'ug',
  'ml',
  'g',
  'kg',
  'kgs',
  'kilo',
  'kilos',
  'kilogram',
  'kilograms',
  'l',
  'lpm',
  'yrs',
  'yr',
  'years',
  'year',
  'months',
  'month',
  'bpm',
  'mmhg',
  'min',
  'mins',
  'minute',
  'minutes',
  'hour',
  'hours',
  'hr',
  'hrs',
  'dose',
  'amount',
  'volume',
  'fluid',
  'score',
  'count',
  'total',
]);

const MED_ACTION_CONTEXT_WORDS = new Set([
  'gave',
  'give',
  'given',
  'administer',
  'administered',
  'administering',
  'inject',
  'injected',
  'infuse',
  'infused',
  'start',
  'started',
  'took',
  'take',
  'medication',
  'medications',
  'medicine',
  'treatment',
  'drug',
  'rx',
  'prescribed',
  'for',
]);

const MED_FORMULATION_CONTEXT_WORDS = new Set([
  'tablet',
  'tablets',
  'tab',
  'tabs',
  'capsule',
  'capsules',
  'cap',
  'caps',
  'syrup',
  'drops',
  'spray',
  'inhaler',
  'puff',
  'puffs',
  'neb',
  'nebs',
  'nebulizer',
  'nebuliser',
  'vial',
  'ampoule',
  'oral',
  'orally',
  'po',
  'iv',
  'im',
  'sl',
  'sublingual',
]);

const PATIENT_OR_NEGATION_PREV_WORDS = new Set([
  'name',
  'named',
  'complaint',
  'age',
  'aged',
  'weight',
  'weighing',
  'how',
  'you',
  'to',
  'not',
]);

function normalizeSpokenBrandNumbers(input: string): string {
  return input
    .replace(/\bsix\s+hundred\s+(?:and\s+)?twenty[\s-]+five\b/gi, '625')
    .replace(/\bsix\s+twenty[\s-]+five\b/gi, '625')
    .replace(/\bsix\s+hundred\s+(?:and\s+)?fifty\b/gi, '650')
    .replace(/\bsix\s+fifty\b/gi, '650')
    .replace(/\bfive\s+hundred\b/gi, '500')
    .replace(/\bone\s+hundred\s+(?:and\s+)?fifty\b/gi, '150')
    .replace(/\bone\s+fifty\b/gi, '150')
    .replace(/\bseventy[\s-]+five\b/gi, '75')
    .replace(/\bforty\b/gi, '40')
    .replace(/\bfive\b/gi, '5');
}

function phoneticNormalizeWord(word: string): string {
  let clean = word
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/ph/g, 'f')
    .replace(/qu/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/[cq]/g, 'k')
    .replace(/[dt]/g, 'd')
    .replace(/[pb]/g, 'p')
    .replace(/[fv]/g, 'f')
    .replace(/^[w]/g, 'f')
    .replace(/[kg]/g, 'k')
    .replace(/[sz]/g, 's')
    .replace(/([a-z0-9])\1+/g, '$1')
    .replace(/ow$/g, 'o');
  if (!clean) return '';
  return clean.charAt(0) + clean.slice(1).replace(/[aeiouhwy]/g, '');
}

const NON_DRUG_SHORT_WORDS = new Set([
  'due',
  'day',
  'two',
  'one',
  'six',
  'ten',
  'now',
  'old',
  'yrs',
  'age',
  'bad',
  'big',
  'low',
  'red',
  'dry',
  'hot',
  'ill',
  'man',
  'her',
  'his',
  'she',
  'him',
  'you',
  'our',
  'all',
  'any',
  'can',
  'had',
  'has',
  'was',
  'are',
  'use',
  'try',
  'see',
  'run',
  'off',
  'out',
  'per',
  'pre',
  'pro',
  'via',
  'way',
  'who',
  'why',
  'end',
  'eye',
  'ear',
  'arm',
  'leg',
  'hip',
  'jaw',
  'rib',
  'toe',
  'lip',
  'cut',
]);

function damerauEditDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 3) return 99;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function longestCommonSubstringLen(a: string, b: string): number {
  if (!a || !b) return 0;
  const dp = new Array<number>(b.length + 1).fill(0);
  let best = 0;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = b.length; j >= 1; j -= 1) {
      if (a[i - 1] === b[j - 1]) {
        dp[j] = dp[j - 1] + 1;
        if (dp[j] > best) best = dp[j];
      } else {
        dp[j] = 0;
      }
    }
  }
  return best;
}

// Recognized non-EMS medicine names that must not be blindly overwritten into another brand
// just because a number like "650" follows in atypical/outpatient speech, UNLESS the candidate
// looks like a strong ASR syllable near-miss on an exact impossible strength + tablet context.
const KNOWN_DISTINCT_GENERIC_ROOTS = new Set([
  'ibuprofen',
  'naproxen',
  'metformin',
  'amoxicillin',
  'azithromycin',
  'ciprofloxacin',
  'levofloxacin',
  'ceftriaxone',
  'cephalexin',
  'keflex',
  'doxycycline',
  'omeprazole',
  'rabeprazole',
  'esomeprazole',
  'atorvastatin',
  'rosuvastatin',
  'amlodipine',
  'losartan',
  'telmisartan',
  'lisinopril',
  'metoprolol',
  'atenolol',
  'insulin',
  'warfarin',
  'levothyroxine',
  'lorazepam',
  'alprazolam',
  'clonazepam',
]);

function formatBrandLabel(alias: string, rawSurface: string): string {
  // Title-case crisp brand names cleanly while keeping short caps like NS/RL/ORS uppercase
  if (/^(ns|rl|dns|ors|d25|d50|txa|gtn)$/i.test(alias)) {
    return alias.toUpperCase();
  }
  const source = alias.length >= 4 && !/\d/.test(alias) && rawSurface.toLowerCase() === alias.toLowerCase()
    ? rawSurface.trim()
    : alias;
  return source
    .split(/\s+/)
    .map((part) => (part.length > 0 ? part[0].toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

function isBrandAlias(entry: IndianDrugEntry, alias: string): boolean {
  const genericNorm = entry.generic.toLowerCase().replace(/[^a-z0-9]/g, '');
  const aliasNorm = alias.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (genericNorm === aliasNorm) return false;
  // Treat standard English generic spellings (e.g. acetaminophen, frusemide, phenobarbital, normal saline, 0.9 nacl, nacl) cleanly
  if (
    /^(acetaminophen|frusemide|phenobarbital|acetylsalicylic acid|sodium chloride 0\.9%|normal saline|0\.9 nacl|nacl|lactated ringers|glucose gel|oral glucose|ibuprofen paracetamol|etofylline theophylline|ipratropium salbutamol|amoxicillin clavulanic acid|co-amoxiclav|morphine sulfate|atropine sulfate|hyoscine|dextrose 25|dextrose 50|dextrose|oxygen therapy|o2)$/i.test(
      alias
    )
  ) {
    return false;
  }
  return true;
}

function spansOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

const EXACT_SINGLE_WORD_KNOWN_TERMS = new Set<string>([
  ...FUZZY_STOP_WORDS,
  ...KNOWN_DISTINCT_GENERIC_ROOTS,
  ...MED_ACTION_CONTEXT_WORDS,
  ...MED_FORMULATION_CONTEXT_WORDS,
  ...DOSE_UNIT_OR_MEASURE_FOLLOW_WORDS,
  ...NON_DRUG_SHORT_WORDS,
]);
for (const entry of INDIAN_DRUG_DICTIONARY) {
  for (const alias of entry.aliases) {
    if (!alias.includes(' ')) {
      EXACT_SINGLE_WORD_KNOWN_TERMS.add(alias.toLowerCase());
    }
  }
}

const GLUED_MEDICATION_PREFIXES = [
  'with',
  'from',
  'gave',
  'give',
  'take',
  'took',
  'via',
  'for',
  'and',
  'the',
  'has',
  'had',
  'to',
  'of',
  'in',
  'on',
  'at',
  'by',
  'or',
  'a',
];

function findMedicationMatchesInternal(rawText: string, skipGlueSplit: boolean): BrandMatchResult[] {
  const input = skipGlueSplit ? rawText : splitGluedMedicationTokens(rawText);
  return runIndianDrugScan(input);
}

/**
 * Separates short function/verb words accidentally glued by ASR onto a known medication
 * token (e.g. "ofDlo 650" -> "of Dlo 650", "withAspirin" -> "with Aspirin") without
 * touching ordinary English words, clinical terms, numbers, units, or negations.
 */
export function splitGluedMedicationTokens(rawText: string): string {
  if (!rawText || !rawText.trim()) return rawText;

  const tokenRegex = /[a-zA-Z0-9]+/g;
  const tokens: Array<{ word: string; start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(rawText)) !== null) {
    tokens.push({ word: m[0], start: m.index, end: m.index + m[0].length });
  }
  if (tokens.length === 0) return rawText;

  const sentenceHasMedContext = tokens.some((t) => {
    const low = t.word.toLowerCase();
    return MED_ACTION_CONTEXT_WORDS.has(low) || MED_FORMULATION_CONTEXT_WORDS.has(low);
  });

  const edits: Array<{ start: number; end: number; replacement: string }> = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const { word, start, end } = tokens[i];
    if (word.length < 4 || !/^[a-zA-Z]+$/.test(word)) continue;
    const lower = word.toLowerCase();
    if (EXACT_SINGLE_WORD_KNOWN_TERMS.has(lower)) continue;

    const nextWord = i + 1 < tokens.length ? tokens[i + 1].word : '';
    const numSuffix = /^\d+$/.test(nextWord) ? nextWord : null;

    for (const prefix of GLUED_MEDICATION_PREFIXES) {
      if (word.length <= prefix.length + 2) continue;
      if (!lower.startsWith(prefix)) continue;

      const rawPrefix = word.slice(0, prefix.length);
      const rest = word.slice(prefix.length);
      const restLower = rest.toLowerCase();
      const isCamelBoundary = /^[a-z]+$/.test(rawPrefix) && /^[A-Z]/.test(rest);

      // Single-letter prefixes like "a" split only on an explicit camelCase boundary ("aDolo")
      if (prefix.length === 1 && !isCamelBoundary) continue;
      if (
        restLower.length < 3 ||
        FUZZY_STOP_WORDS.has(restLower) ||
        NON_DRUG_SHORT_WORDS.has(restLower) ||
        MED_ACTION_CONTEXT_WORDS.has(restLower) ||
        MED_FORMULATION_CONTEXT_WORDS.has(restLower)
      ) {
        continue;
      }
      if (!isCamelBoundary && !sentenceHasMedContext && !numSuffix) continue;

      const probeText = numSuffix ? `gave ${rest} ${numSuffix} tablet` : `gave ${rest} tablet`;
      const probeMatches = findMedicationMatchesInternal(probeText, true);
      const matched = probeMatches.find(
        (hit) =>
          hit.matchedSurfaceText.toLowerCase().startsWith(restLower) ||
          hit.start <= 5
      );
      if (matched) {
        edits.push({
          start,
          end,
          replacement: `${rawPrefix} ${rest}`,
        });
        break;
      }
    }
  }

  if (edits.length === 0) return rawText;

  let out = rawText;
  for (let i = edits.length - 1; i >= 0; i -= 1) {
    const e = edits[i];
    out = `${out.slice(0, e.start)}${e.replacement}${out.slice(e.end)}`;
  }
  return out;
}

/**
 * Returns ALL non-overlapping drug/brand matches across `rawText` sorted by `start` offset.
 * Longer surface spans take priority on overlaps (e.g. "ipratropium + salbutamol" beats "salbutamol",
 * "dolo 650" beats "dolo"). Shares logic cleanly with `matchIndianDrugDictionary`.
 */
export function findAllIndianDrugMatches(rawText: string): BrandMatchResult[] {
  return findMedicationMatchesInternal(rawText, false);
}

function runIndianDrugScan(rawText: string): BrandMatchResult[] {
  if (!rawText || !rawText.trim()) return [];

  const exactHits: BrandMatchResult[] = [];

  const candidates: Array<{ entry: IndianDrugEntry; alias: string }> = [];
  for (const entry of INDIAN_DRUG_DICTIONARY) {
    for (const alias of entry.aliases) {
      candidates.push({ entry, alias });
    }
  }
  candidates.sort((a, b) => b.alias.length - a.alias.length);

  for (const { entry, alias } of candidates) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const regex = new RegExp(`(?:^|[^a-z0-9])(${escaped})(?=$|[^a-z0-9])`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = regex.exec(rawText)) !== null) {
      const surface = m[1];
      const start = m.index + m[0].indexOf(surface);
      const end = start + surface.length;
      if (exactHits.some((existing) => spansOverlap(start, end, existing.start, existing.end))) {
        continue;
      }
      const fixedStrength = entry.fixedStrengths?.[alias.toLowerCase()];
      const spokenIsBrand = isBrandAlias(entry, alias);
      exactHits.push({
        entry,
        matchedAlias: alias,
        matchedSurfaceText: surface,
        brandSpoken: spokenIsBrand ? formatBrandLabel(alias, surface) : undefined,
        fixedStrength,
        isFuzzyMatch: false,
        start,
        end,
      });
    }
  }

  // Fallback for spoken multi-word brand numbers like "dolo six fifty" when raw digits weren't typed
  const normalizedNumsText = normalizeSpokenBrandNumbers(rawText);
  if (normalizedNumsText !== rawText && exactHits.length === 0) {
    for (const { entry, alias } of candidates) {
      const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      const regex = new RegExp(`(?:^|[^a-z0-9])(${escaped})(?=$|[^a-z0-9])`, 'i');
      const matchNorm = normalizedNumsText.match(regex);
      if (matchNorm && matchNorm.index !== undefined) {
        const surface = matchNorm[1];
        const fixedStrength = entry.fixedStrengths?.[alias.toLowerCase()];
        const spokenIsBrand = isBrandAlias(entry, alias);
        exactHits.push({
          entry,
          matchedAlias: alias,
          matchedSurfaceText: surface,
          brandSpoken: spokenIsBrand ? formatBrandLabel(alias, surface) : undefined,
          fixedStrength,
          isFuzzyMatch: false,
          start: 0,
          end: rawText.length,
        });
        break;
      }
    }
  }

  // Scan bounded fuzzy matches outside exact-matched character spans
  const tokenRegex = /[a-zA-Z0-9]+/g;
  const words: Array<{ word: string; start: number; end: number }> = [];
  let tm: RegExpExecArray | null;
  while ((tm = tokenRegex.exec(normalizedNumsText)) !== null) {
    words.push({ word: tm[0], start: tm.index, end: tm.index + tm[0].length });
  }

  const fuzzyCandidates: Array<{ result: BrandMatchResult; score: number }> = [];

  for (let i = 0; i < words.length; i++) {
    const w1 = words[i].word.toLowerCase();
    if (/^\d+$/.test(w1)) continue;
    const isContextualShortOrStop =
      w1.length < 4 || CONTEXTUAL_STRENGTH_PAIRED_TOKENS.has(w1);
    if (FUZZY_STOP_WORDS.has(w1) && !isContextualShortOrStop) continue;

    const prev1 = i > 0 ? words[i - 1].word.toLowerCase() : '';
    if (PATIENT_OR_NEGATION_PREV_WORDS.has(prev1)) continue;

    const hasMedCueBefore = words
      .slice(Math.max(0, i - 5), i)
      .some(
        (w) =>
          MED_ACTION_CONTEXT_WORDS.has(w.word.toLowerCase()) ||
          MED_FORMULATION_CONTEXT_WORDS.has(w.word.toLowerCase())
      );

    const windows: Array<{
      joinedAlpha: string;
      numSuffix: string | null;
      afterNumIdx: number;
      surface: string;
      start: number;
      end: number;
      isSingleToken: boolean;
    }> = [];

    const w1NextIsNum = i + 1 < words.length && /^\d+$/.test(words[i + 1].word);
    windows.push({
      joinedAlpha: w1,
      numSuffix: w1NextIsNum ? words[i + 1].word : null,
      afterNumIdx: w1NextIsNum ? i + 2 : i + 1,
      surface: w1NextIsNum ? `${words[i].word} ${words[i + 1].word}` : words[i].word,
      start: words[i].start,
      end: w1NextIsNum ? words[i + 1].end : words[i].end,
      isSingleToken: true,
    });

    if (
      w1.length >= 2 &&
      !FUZZY_STOP_WORDS.has(w1) &&
      i + 1 < words.length &&
      !/^\d+$/.test(words[i + 1].word) &&
      !FUZZY_STOP_WORDS.has(words[i + 1].word.toLowerCase())
    ) {
      const joined2 = `${w1}${words[i + 1].word.toLowerCase()}`;
      const thirdIsNum = i + 2 < words.length && /^\d+$/.test(words[i + 2].word);
      windows.push({
        joinedAlpha: joined2,
        numSuffix: thirdIsNum ? words[i + 2].word : null,
        afterNumIdx: thirdIsNum ? i + 3 : i + 2,
        surface: thirdIsNum
          ? `${words[i].word} ${words[i + 1].word} ${words[i + 2].word}`
          : `${words[i].word} ${words[i + 1].word}`,
        start: words[i].start,
        end: thirdIsNum ? words[i + 2].end : words[i + 1].end,
        isSingleToken: false,
      });
    }

    for (const win of windows) {
      if (win.joinedAlpha.length < 2) continue;
      if (
        normalizedNumsText === rawText &&
        exactHits.some((e) => spansOverlap(win.start, win.end, e.start, e.end))
      ) {
        continue;
      }

      const trailingWords = words.slice(win.afterNumIdx, win.afterNumIdx + 3);
      const immediateNext = trailingWords[0]?.word.toLowerCase() || '';
      const hasUnitOrMeasureRightAfter = DOSE_UNIT_OR_MEASURE_FOLLOW_WORDS.has(immediateNext);
      const hasFormulationCueAfter = trailingWords.some((w) =>
        MED_FORMULATION_CONTEXT_WORDS.has(w.word.toLowerCase())
      );
      const hasStrengthToken = Boolean(win.numSuffix);

      // Never overwrite clearly distinct generic outpatient drugs (e.g. Metformin 650, Ibuprofen 650).
      if (win.isSingleToken && KNOWN_DISTINCT_GENERIC_ROOTS.has(win.joinedAlpha)) {
        continue;
      }

      // Guard: 2-char prefixes ("do") and ambiguous words ("total") require an explicit brand
      // strength number; 3-char words without a number ("dlo") require clear medication context.
      if (
        win.isSingleToken &&
        (win.joinedAlpha.length < 3 ||
          CONTEXTUAL_STRENGTH_PAIRED_TOKENS.has(win.joinedAlpha) ||
          NON_DRUG_SHORT_WORDS.has(win.joinedAlpha))
      ) {
        if (!hasStrengthToken || hasUnitOrMeasureRightAfter) {
          continue;
        }
        if (win.joinedAlpha === 'do' && /^(?:not|you|we|they|i|it|no|this|that)$/i.test(immediateNext)) {
          continue;
        }
        if (!hasMedCueBefore && !hasFormulationCueAfter && words.length > 4) {
          continue;
        }
      } else if (win.isSingleToken && win.joinedAlpha.length === 3 && !hasStrengthToken) {
        if (!hasMedCueBefore && !hasFormulationCueAfter) {
          continue;
        }
      }

      const winPhonetic = phoneticNormalizeWord(win.joinedAlpha);
      const entryBest = new Map<string, { result: BrandMatchResult; score: number }>();

      for (const entry of INDIAN_DRUG_DICTIONARY) {
        if (entry.fuzzyEligible === false) continue;

        for (const alias of entry.aliases) {
          const aliasParts = alias.toLowerCase().split(/\s+/);
          const aliasNum =
            aliasParts.length > 1 && /^\d+$/.test(aliasParts[aliasParts.length - 1])
              ? aliasParts[aliasParts.length - 1]
              : null;
          const aliasAlpha = aliasNum ? aliasParts.slice(0, -1).join('') : aliasParts.join('');

          if (aliasAlpha.length < 3) continue;
          if (aliasNum && win.numSuffix !== aliasNum) continue;

          const aliasPhonetic = phoneticNormalizeWord(aliasAlpha);
          const distRaw = damerauEditDistance(win.joinedAlpha, aliasAlpha);
          const distPhonetic = damerauEditDistance(winPhonetic, aliasPhonetic);
          const sameStrictInitial = win.joinedAlpha[0] === aliasAlpha[0];

          const isUnnumberedShortPhoneticExact =
            !aliasNum &&
            win.joinedAlpha.length === 3 &&
            win.isSingleToken &&
            !NON_DRUG_SHORT_WORDS.has(win.joinedAlpha) &&
            distRaw === 1 &&
            distPhonetic === 0 &&
            sameStrictInitial &&
            (hasMedCueBefore || hasFormulationCueAfter);

          // If contextual/short word (<4 chars or stop-overlap), demand an explicit matching
          // brand strength number OR unambiguous 3-char phonetic exact hit in medication context.
          if (
            win.isSingleToken &&
            (win.joinedAlpha.length < 4 || CONTEXTUAL_STRENGTH_PAIRED_TOKENS.has(win.joinedAlpha)) &&
            (!aliasNum || win.numSuffix !== aliasNum) &&
            !isUnnumberedShortPhoneticExact
          ) {
            continue;
          }

          const samePhoneticInitial =
            Boolean(winPhonetic) && Boolean(aliasPhonetic) && winPhonetic[0] === aliasPhonetic[0];
          const isPrefixOfAlias =
            aliasAlpha.startsWith(win.joinedAlpha) && win.joinedAlpha.length >= 2;
          const lcsLen = longestCommonSubstringLen(win.joinedAlpha, aliasAlpha);
          const lcsRatio = lcsLen / Math.max(1, aliasAlpha.length);
          const hasSharedCoreWithExactStrength =
            aliasAlpha.length >= 4 &&
            lcsLen >= 3 &&
            lcsRatio >= 0.7 &&
            Boolean(aliasNum && win.numSuffix === aliasNum) &&
            !hasUnitOrMeasureRightAfter &&
            (hasMedCueBefore || hasFormulationCueAfter);

          if (
            !sameStrictInitial &&
            !(
              samePhoneticInitial &&
              distPhonetic <= 1 &&
              ((aliasNum && win.numSuffix === aliasNum) || hasMedCueBefore || hasFormulationCueAfter)
            ) &&
            !hasSharedCoreWithExactStrength
          ) {
            continue;
          }

          const maxLen = Math.max(win.joinedAlpha.length, aliasAlpha.length);
          const phMaxLen = Math.max(1, winPhonetic.length, aliasPhonetic.length);
          const charSim = Math.max(0, 1 - distRaw / maxLen);
          const phSim = Math.max(0, 1 - distPhonetic / phMaxLen);

          const maxRawDist =
            win.joinedAlpha.length < 4 || CONTEXTUAL_STRENGTH_PAIRED_TOKENS.has(win.joinedAlpha)
              ? 3
              : aliasAlpha.length >= 8
              ? 3
              : aliasAlpha.length >= 6
              ? 2
              : 1;

          if (
            !hasSharedCoreWithExactStrength &&
            distRaw > maxRawDist &&
            !(distPhonetic <= 1 && ((aliasNum && win.numSuffix === aliasNum) || isPrefixOfAlias))
          ) {
            continue;
          }
          if (!hasSharedCoreWithExactStrength && Math.min(distRaw, distPhonetic) > 2 && !isPrefixOfAlias) {
            continue;
          }

          const prefixBoost = isPrefixOfAlias ? 0.18 : sameStrictInitial ? 0.08 : 0.03;
          const coreOverlapBoost = hasSharedCoreWithExactStrength ? lcsRatio * 0.28 : 0;
          const strengthBoost = aliasNum && win.numSuffix === aliasNum ? 0.34 : 0;
          const contextBoost =
            (hasMedCueBefore ? 0.08 : 0) + (hasFormulationCueAfter ? 0.12 : 0);

          const score =
            charSim * 0.42 +
            phSim * 0.58 +
            prefixBoost +
            coreOverlapBoost +
            strengthBoost +
            contextBoost;

          const fixedStrength = entry.fixedStrengths?.[alias.toLowerCase()];
          const spokenIsBrand = isBrandAlias(entry, alias);
          const prev = entryBest.get(entry.id);
          if (!prev || score > prev.score) {
            entryBest.set(entry.id, {
              score,
              result: {
                entry,
                matchedAlias: alias,
                matchedSurfaceText: win.surface,
                brandSpoken: spokenIsBrand ? formatBrandLabel(alias, alias) : undefined,
                fixedStrength,
                isFuzzyMatch: true,
                start: win.start,
                end: win.end,
              },
            });
          }
        }
      }

      const ranked = Array.from(entryBest.values()).sort((a, b) => b.score - a.score);
      const best = ranked[0];
      const second = ranked[1];
      if (!best) continue;

      const margin = second ? best.score - second.score : 1;
      if (best.score >= 0.72 && margin >= 0.08) {
        fuzzyCandidates.push(best);
      }
    }
  }

  fuzzyCandidates.sort((a, b) => b.score - a.score);
  const selected: BrandMatchResult[] = [...exactHits];
  for (const fc of fuzzyCandidates) {
    if (!selected.some((s) => spansOverlap(fc.result.start, fc.result.end, s.start, s.end))) {
      selected.push(fc.result);
    }
  }

  return selected.sort((a, b) => a.start - b.start);
}

/**
 * Matches Indian drug brands, generic molecules, or EMS shorthand from clinical prose
 * with exact matching first and bounded offline fuzzy tolerance for STT typos
 * (e.g. "dollow 650" -> Dolo 650, "eco sprint 75" -> Ecosprin 75, "pan forty" -> Pan 40).
 */
export function matchIndianDrugDictionary(rawText: string): BrandMatchResult | null {
  const matches = findAllIndianDrugMatches(rawText);
  if (matches.length === 0) return null;
  // Preserve prior exact-first precedence when a single primary match is requested
  const exact = matches.find((m) => !m.isFuzzyMatch);
  return exact || matches[0];
}

export interface NegatedDrugExtraction {
  cleanedText: string;
  negatedAlerts: string[];
}

const NEGATION_PREFIX_REGEX =
  /\b(allergic\s+to|allergy\s+to|history\s+of\s+allergy\s+to|denied(?:\s+taking)?|(?:do|did)\s+not\s+give|don'?t\s+give|didn'?t\s+give|never\s+gave|not\s+give(?:n)?|stopped(?:\s+taking)?|refused|withheld|contraindicated(?:\s+for)?|no(?:\s+history\s+of)?)\s+([a-z0-9][a-z0-9\s+.%-]{1,42}?)(?=(?:\s*(?:,|;|\.|(?:\b(?:but|and\s+(?:gave|administered|started|given)|gave|administered|started)\b)))|$)/gi;

const NEGATION_SUFFIX_REGEX =
  /\b([a-z0-9][a-z0-9.-]+(?:\s+\d{2,3})?)\s+(?:was\s+)?(not\s+given|stopped|withheld|denied|refused)\b/gi;

/**
 * Detects allergy, negation, refusal, or stopped-medication phrases attached to any drug/brand
 * so they are NEVER auto-filled as an administered intervention and instead routed to Other Details.
 */
export function extractNegatedAndAllergyDrugs(text: string): NegatedDrugExtraction {
  if (!text || !text.trim()) {
    return { cleanedText: text, negatedAlerts: [] };
  }

  let cleaned = text;
  const alerts: string[] = [];
  const seenKeys = new Set<string>();

  const registerNegatedMatch = (fullPhrase: string, triggerWord: string, targetPhrase: string) => {
    const matchedDrug = matchIndianDrugDictionary(targetPhrase);
    const isAllergy = /allerg/i.test(triggerWord);

    if (!matchedDrug) {
      const cleanedTarget = targetPhrase.trim();
      if (isAllergy && cleanedTarget.length >= 2) {
        const label = `Allergy Alert: ${cleanedTarget} ("${fullPhrase.trim()}") — NOT administered`;
        alerts.push(label);
        return true;
      }
      return false;
    }

    const genericDisplay = matchedDrug.brandSpoken
      ? `${matchedDrug.entry.generic} (${matchedDrug.brandSpoken})`
      : matchedDrug.entry.generic;

    const label = isAllergy
      ? `Allergy Alert: ${genericDisplay} ("${fullPhrase.trim()}") — NOT administered`
      : `Not Given / Denied: ${genericDisplay} ("${fullPhrase.trim()}") — NOT administered`;

    const key = `${matchedDrug.entry.id}:${isAllergy ? 'allergy' : 'denied'}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      alerts.push(label);
    }
    return true;
  };

  cleaned = cleaned.replace(NEGATION_PREFIX_REGEX, (fullMatch, trigger: string, target: string) => {
    // Allow trailing non-drug context after "no" if no drug was found
    const handled = registerNegatedMatch(fullMatch, trigger, target);
    return handled ? ' ' : fullMatch;
  });

  cleaned = cleaned.replace(NEGATION_SUFFIX_REGEX, (fullMatch, target: string, trigger: string) => {
    const handled = registerNegatedMatch(fullMatch, trigger, target);
    return handled ? ' ' : fullMatch;
  });

  return {
    cleanedText: cleaned.replace(/\s+/g, ' ').trim(),
    negatedAlerts: alerts,
  };
}
