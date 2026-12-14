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
    aliases: ['oxygen', 'o2'],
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

// Common non-drug clinical words excluded from fuzzy matching so edit distance never false-matches prose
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
  'pain',
  'chest',
  'severe',
  'acute',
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
  return word
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/ph/g, 'f')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/ow$/g, 'o');
}

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 3) return 99;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);

  for (let i = 1; i <= m; i++) {
    let prevDiag = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prevDiag + cost);
      prevDiag = temp;
    }
  }
  return dp[n];
}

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
    /^(acetaminophen|frusemide|phenobarbital|acetylsalicylic acid|sodium chloride 0\.9%|normal saline|0\.9 nacl|nacl|lactated ringers|glucose gel|oral glucose|ibuprofen paracetamol|etofylline theophylline|ipratropium salbutamol|amoxicillin clavulanic acid|co-amoxiclav|morphine sulfate|atropine sulfate|hyoscine|dextrose 25|dextrose 50|dextrose|albuterol|o2)$/i.test(
      alias
    )
  ) {
    return false;
  }
  return true;
}

/**
 * Matches Indian drug brands, generic molecules, or EMS shorthand from clinical prose
 * with exact matching first and bounded offline fuzzy tolerance for STT typos
 * (e.g. "dollow 650" -> Dolo 650, "eco sprint 75" -> Ecosprin 75, "pan forty" -> Pan 40).
 */
export function matchIndianDrugDictionary(rawText: string): BrandMatchResult | null {
  if (!rawText || !rawText.trim()) return null;

  const normalizedNumsText = normalizeSpokenBrandNumbers(rawText);

  // 1. Exact phrase matching (longest aliases first so "dolo 650" beats "dolo", "ipratropium + salbutamol" beats "salbutamol")
  const candidates: Array<{ entry: IndianDrugEntry; alias: string }> = [];
  for (const entry of INDIAN_DRUG_DICTIONARY) {
    for (const alias of entry.aliases) {
      candidates.push({ entry, alias });
    }
  }
  candidates.sort((a, b) => b.alias.length - a.alias.length);

  for (const { entry, alias } of candidates) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const regex = new RegExp(`(?:^|[^a-z0-9])(${escaped})(?=$|[^a-z0-9])`, 'i');

    const matchRaw = rawText.match(regex);
    if (matchRaw && matchRaw.index !== undefined) {
      const surface = matchRaw[1];
      const start = matchRaw.index + matchRaw[0].indexOf(surface);
      const end = start + surface.length;
      const fixedStrength = entry.fixedStrengths?.[alias.toLowerCase()];
      const spokenIsBrand = isBrandAlias(entry, alias);
      return {
        entry,
        matchedAlias: alias,
        matchedSurfaceText: surface,
        brandSpoken: spokenIsBrand ? formatBrandLabel(alias, surface) : undefined,
        fixedStrength,
        isFuzzyMatch: false,
        start,
        end,
      };
    }

    const matchNorm = normalizedNumsText.match(regex);
    if (matchNorm && matchNorm.index !== undefined) {
      const surface = matchNorm[1];
      const fixedStrength = entry.fixedStrengths?.[alias.toLowerCase()];
      const spokenIsBrand = isBrandAlias(entry, alias);
      return {
        entry,
        matchedAlias: alias,
        matchedSurfaceText: surface,
        brandSpoken: spokenIsBrand ? formatBrandLabel(alias, surface) : undefined,
        fixedStrength,
        isFuzzyMatch: false,
        start: 0,
        end: rawText.length,
      };
    }
  }

  // 2. Bounded offline fuzzy matching on tokenized windows (handles "dollow 650", "eco sprint 75", etc.)
  const tokenRegex = /[a-zA-Z0-9]+/g;
  const words: Array<{ word: string; start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(normalizedNumsText)) !== null) {
    words.push({ word: m[0], start: m.index, end: m.index + m[0].length });
  }

  let bestFuzzy: { result: BrandMatchResult; score: number } | null = null;

  for (let i = 0; i < words.length; i++) {
    const w1 = words[i].word.toLowerCase();
    if (FUZZY_STOP_WORDS.has(w1) || /^\d+$/.test(w1)) continue;

    // Build 1-word, 2-word joined, and 3-word windows
    const windows: Array<{ joinedAlpha: string; numSuffix: string | null; surface: string; start: number; end: number }> = [];

    if (!/^\d+$/.test(w1)) {
      const nextIsNum = i + 1 < words.length && /^\d+$/.test(words[i + 1].word);
      windows.push({
        joinedAlpha: w1,
        numSuffix: nextIsNum ? words[i + 1].word : null,
        surface: nextIsNum
          ? `${words[i].word} ${words[i + 1].word}`
          : words[i].word,
        start: words[i].start,
        end: nextIsNum ? words[i + 1].end : words[i].end,
      });
    }

    if (i + 1 < words.length && !/^\d+$/.test(words[i + 1].word) && !FUZZY_STOP_WORDS.has(words[i + 1].word.toLowerCase())) {
      const joined2 = `${w1}${words[i + 1].word.toLowerCase()}`;
      const thirdIsNum = i + 2 < words.length && /^\d+$/.test(words[i + 2].word);
      windows.push({
        joinedAlpha: joined2,
        numSuffix: thirdIsNum ? words[i + 2].word : null,
        surface: thirdIsNum
          ? `${words[i].word} ${words[i + 1].word} ${words[i + 2].word}`
          : `${words[i].word} ${words[i + 1].word}`,
        start: words[i].start,
        end: thirdIsNum ? words[i + 2].end : words[i + 1].end,
      });
    }

    for (const win of windows) {
      if (win.joinedAlpha.length < 4) continue;
      const winPhonetic = phoneticNormalizeWord(win.joinedAlpha);

      for (const entry of INDIAN_DRUG_DICTIONARY) {
        if (entry.fuzzyEligible === false) continue;

        for (const alias of entry.aliases) {
          const aliasParts = alias.toLowerCase().split(/\s+/);
          const aliasNum = aliasParts.length > 1 && /^\d+$/.test(aliasParts[aliasParts.length - 1])
            ? aliasParts[aliasParts.length - 1]
            : null;
          const aliasAlpha = aliasNum ? aliasParts.slice(0, -1).join('') : aliasParts.join('');

          if (aliasAlpha.length < 4) continue;
          if (aliasNum && win.numSuffix !== aliasNum) continue;
          if (win.joinedAlpha[0] !== aliasAlpha[0]) continue;

          const maxAllowedDist = aliasAlpha.length >= 7 ? 2 : 1;
          const distRaw = editDistance(win.joinedAlpha, aliasAlpha);
          const distPhonetic = editDistance(winPhonetic, phoneticNormalizeWord(aliasAlpha));
          const effectiveDist = Math.min(distRaw, distPhonetic);

          if (effectiveDist <= maxAllowedDist) {
            const rankScore = (aliasNum ? 10 : 0) + (10 - effectiveDist * 3) + aliasAlpha.length * 0.1;
            if (!bestFuzzy || rankScore > bestFuzzy.score) {
              const fixedStrength = entry.fixedStrengths?.[alias.toLowerCase()];
              const spokenIsBrand = isBrandAlias(entry, alias);
              bestFuzzy = {
                score: rankScore,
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
              };
            }
          }
        }
      }
    }
  }

  return bestFuzzy ? bestFuzzy.result : null;
}

export interface NegatedDrugExtraction {
  cleanedText: string;
  negatedAlerts: string[];
}

const NEGATION_PREFIX_REGEX =
  /\b(allergic\s+to|allergy\s+to|history\s+of\s+allergy\s+to|denied(?:\s+taking)?|not\s+given|did\s+not\s+give|didn'?t\s+give|never\s+gave|stopped(?:\s+taking)?|refused|withheld|contraindicated(?:\s+for)?|no(?:\s+history\s+of)?)\s+([a-z0-9][a-z0-9\s+.%-]{1,42}?)(?=(?:\s*(?:,|;|\.|(?:\b(?:but|and\s+(?:gave|administered|started|given)|gave|administered|started)\b)))|$)/gi;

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
