import type {
  ExtractedInterventionItem,
  ExtractedRecord,
  MedReason,
  MedRoute,
  MedUnit,
  UnassignedQuantity,
} from './types';
import {
  extractNegatedAndAllergyDrugs,
  findAllIndianDrugMatches,
  matchIndianDrugDictionary,
  splitGluedMedicationTokens,
  type BrandMatchResult,
} from '../data/indianDrugDictionary';
import { stripVerifiedNonSpeechTags } from './transcriptSanitizer';

export interface DrugLexiconEntry {
  canonical: string;
  aliases: string[];
}

export const DRUG_LEXICON: DrugLexiconEntry[] = [
  { canonical: 'Midazolam', aliases: ['midazolam', 'versed'] },
  { canonical: 'Epinephrine', aliases: ['epinephrine', 'adrenaline', 'epi'] },
  { canonical: 'Morphine', aliases: ['morphine', 'morphine sulfate'] },
  { canonical: 'Fentanyl', aliases: ['fentanyl', 'sublimaze'] },
  { canonical: 'Naloxone', aliases: ['naloxone', 'narcan'] },
  { canonical: 'Aspirin', aliases: ['aspirin', 'asa', 'acetylsalicylic acid'] },
  { canonical: 'Nitroglycerin', aliases: ['nitroglycerin', 'nitro', 'gtn', 'nitrostat'] },
  { canonical: 'Amiodarone', aliases: ['amiodarone', 'cordarone'] },
  { canonical: 'TXA (Tranexamic Acid)', aliases: ['txa', 'tranexamic acid'] },
  { canonical: 'Atropine', aliases: ['atropine', 'atropine sulfate'] },
  {
    canonical: 'Cetirizine',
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
  },
  { canonical: 'Pheniramine', aliases: ['pheniramine', 'avil'] },
  { canonical: 'Ondansetron', aliases: ['ondansetron', 'zofran'] },
  { canonical: 'Salbutamol', aliases: ['salbutamol', 'albuterol', 'ventolin'] },
  { canonical: 'Ipratropium', aliases: ['ipratropium', 'atrovent'] },
  { canonical: 'Diazepam', aliases: ['diazepam', 'valium'] },
  { canonical: 'Ketamine', aliases: ['ketamine', 'ketalar'] },
  { canonical: 'Dextrose (D50)', aliases: ['dextrose', 'd50', 'd 50'] },
  { canonical: 'Oral Glucose', aliases: ['oral glucose', 'glucose gel', 'glutose'] },
  { canonical: 'Glucagon', aliases: ['glucagon'] },
  { canonical: 'Oxygen', aliases: ['oxygen', 'o2'] },
  { canonical: 'Normal Saline', aliases: ['normal saline', 'saline', '0.9 nacl', 'nacl'] },
];

export interface ProcedureLexiconEntry {
  canonical: string;
  aliases: string[];
}

export const PROCEDURE_LEXICON: ProcedureLexiconEntry[] = [
  { canonical: 'CPR (Cardiopulmonary Resuscitation)', aliases: ['cpr', 'chest compressions', 'cardiopulmonary resuscitation', 'compressions', 'hands-only cpr', 'cardiac massage'] },
  { canonical: 'Defibrillation / AED Shock', aliases: ['defibrillation', 'defib', 'shock delivered', 'aed shock', 'defibrillated', 'shocked'] },
  { canonical: 'Endotracheal Intubation', aliases: ['intubation', 'intubated', 'ett', 'endotracheal tube', 'advanced airway'] },
  { canonical: 'Bag Valve Mask (BVM) Ventilation', aliases: ['bvm', 'bag valve mask', 'bvm ventilation', 'bagging', 'ventilated'] },
  { canonical: 'Oxygen Therapy (NRB / Nasal Cannula)', aliases: ['oxygen therapy', 'non-rebreather', 'nrb', 'nasal cannula', 'oxygen mask'] },
  { canonical: 'Tourniquet / Bleeding Control', aliases: ['tourniquet', 'applied tourniquet', 'cat tourniquet', 'pressure dressing', 'wound packing', 'hemostatic gauze', 'bleeding control'] },
  { canonical: 'IV / IO Vascular Access', aliases: ['iv access', 'started iv', 'inserted iv', 'iv line', 'cannulated', 'io drill', 'ez-io'] },
  { canonical: '12-Lead ECG Acquisition', aliases: ['12-lead', '12 lead', 'ecg', 'ekg', 'cardiac monitor'] },
  { canonical: 'C-Spine / Trauma Splinting', aliases: ['c-collar', 'cervical collar', 'spinal immobilization', 'splint', 'splinted', 'pelvic binder', 'traction splint'] },
  { canonical: 'Blood Glucose / Vitals Check', aliases: ['blood sugar', 'bgl', 'fingerstick', 'glucose check', 'vitals', 'blood pressure', 'pulse ox'] },
  { canonical: 'Transcutaneous Pacing', aliases: ['transcutaneous pacing', 'cardiac pacing', 'pacing', 'external pacing'] },
  { canonical: 'Synchronized Cardioversion', aliases: ['cardioversion', 'synchronized cardioversion'] },
  { canonical: 'Needle Decompression', aliases: ['needle decompression', 'chest decompression', 'needle thoracostomy'] },
  { canonical: 'Airway Suctioning', aliases: ['suctioning', 'suctioned airway', 'suction'] },
  { canonical: 'Supraglottic Airway (i-Gel / King LTS-D)', aliases: ['i-gel', 'igel', 'king airway', 'laryngeal mask', 'supraglottic airway'] },
];

const ROUTE_RULES: { route: MedRoute; regex: RegExp }[] = [
  { route: 'IV push', regex: /\b(iv\s*push|intravenous\s*push|i\.v\.\s*push)\b/i },
  { route: 'IV', regex: /\b(iv|intravenous|i\.v\.)\b/i },
  { route: 'IM', regex: /\b(im|intramuscular|i\.m\.)\b/i },
  { route: 'IO', regex: /\b(io|intraosseous|i\.o\.)\b/i },
  { route: 'SC', regex: /\b(subcut|subcutaneous|sq|s\.c\.)\b/i },
  { route: 'sublingual', regex: /\b(sublingual|sublingually|sub-lingual|s\.l\.|sl|under\s*tongue)\b/i },
  { route: 'intranasal', regex: /\b(intranasal|intranasally|intra-nasal|nasal|i\.n\.)\b/i },
  { route: 'nebulised', regex: /\b(nebulised|nebulized|nebuliser|nebulizer|neb|nebs)\b/i },
  { route: 'inhaled', regex: /\b(inhaled|inhaler|mdi|puff|mask|cannula)\b/i },
  { route: 'topical', regex: /\b(topical|topically|ointment|patch|transdermal)\b/i },
  { route: 'oral', regex: /\b(oral|orally|chewed|by\s*mouth|po|p\.o\.|tablets?|tabs?|capsules?|caps?)\b/i },
];

const REASON_RULES: { reason: MedReason; regex: RegExp }[] = [
  { reason: 'seizure', regex: /\b(active\s*seizure|seizure|seizures|seizing|convulsion|convulsions|convulsing|status\s*epilepticus)\b/i },
  { reason: 'cardiac arrest', regex: /\b(cardiac\s*arrest|arrest|asystole|pulseless|code\s*blue|ventricular\s*fibrillation|v-fib)\b/i },
  { reason: 'anaphylaxis', regex: /\b(anaphylaxis|anaphylactic|severe\s*allergy|allergic\s*reaction)\b/i },
  { reason: 'chest pain', regex: /\b(chest\s*pain|angina|myocardial\s*infarction|acs|heart\s*attack|stemi)\b/i },
  { reason: 'pain', regex: /\b(pain|severe\s*pain|acute\s*pain|analgesia)\b/i },
  { reason: 'overdose', regex: /\b(overdose|od|narcotic\s*overdose|opioid\s*overdose|opioid\s*toxicity|poisoning)\b/i },
  { reason: 'low sugar', regex: /\b(low\s*sugar|hypoglycemia|hypoglycemic|hypo|low\s*blood\s*sugar)\b/i },
  { reason: 'breathing difficulty', regex: /\b(breathing\s*difficulty|shortness\s*of\s*breath|dyspnea|sob|respiratory\s*distress|asthma\s*attack|wheezing|hypoxia)\b/i },
  { reason: 'trauma / bleeding', regex: /\b(trauma|bleeding|hemorrhage|laceration|fracture|mvc|accident|fall|gunshot|stabbing)\b/i },
  { reason: 'stroke / neuro', regex: /\b(stroke|cva|fast\s*positive|facial\s*droop|slurred\s*speech|altered\s*mental|unresponsive|unconscious|syncope)\b/i },
  { reason: 'nausea / vomiting', regex: /\b(nausea|vomiting|emesis|throwing\s*up)\b/i },
  { reason: 'fever', regex: /\b((?:high|mild|low[\s-]grade)\s+)?(?:fever|pyrexia|febrile)\b/i },
  { reason: 'burns', regex: /\b(burn|burns|thermal\s*burn|smoke\s*inhalation)\b/i },
];

const SPOKEN_NUMBERS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  half: 0.5,
  quarter: 0.25,
  'point five': 0.5,
  'zero point five': 0.5,
  'one point five': 1.5,
  'two point five': 2.5,
};

export const UNIT_PATTERNS: Array<{ canonical: MedUnit; regex: RegExp }> = [
  { canonical: 'mcg', regex: /\b(micrograms?|microgrammes?|mcgs?|ug|µg)\b/i },
  { canonical: 'mg', regex: /\b(milligrams?|milligrammes?|mgs?|mg)\b/i },
  { canonical: 'ml', regex: /\b(milliliters?|millilitres?|mls?|ml|ccs?|cc)\b/i },
  {
    canonical: 'L/min',
    regex: /\b(?:l\s*(?:\/|per|a)\s*min(?:ute)?|lpm|lit(?:er|re)s?\s*(?:\/|per|a)\s*min(?:ute)?)\b/i,
  },
  { canonical: 'J', regex: /\b(joules?|j)\b/i },
  { canonical: 'g', regex: /\b(grams?|grammes?|g)\b/i },
];

export const QUANTITY_WITH_UNIT_REGEX =
  /\b(\d+(?:\.\d+)?|zero\s*point\s*five|point\s*five|one\s*point\s*five|two\s*point\s*five|half|quarter|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\s*(milligrams?|milligrammes?|mgs?|mg|micrograms?|microgrammes?|mcgs?|ug|µg|milliliters?|millilitres?|mls?|ml|ccs?|cc|grams?|grammes?|g|l\s*(?:\/|per|a)\s*min(?:ute)?|lpm|lit(?:er|re)s?\s*(?:\/|per|a)\s*min(?:ute)?|joules?|j)\b/gi;

export interface QuantitySpanMatch {
  dose: number;
  unit: MedUnit;
  rawText: string;
  start: number;
  end: number;
}

export function normalizeDrugName(text: string): string | null {
  const brandMatch = matchIndianDrugDictionary(text);
  if (brandMatch) {
    return brandMatch.entry.generic;
  }
  const lower = text.toLowerCase();
  for (const entry of DRUG_LEXICON) {
    for (const alias of entry.aliases) {
      const regex = new RegExp(`\\b${alias.replace(/\s+/g, '\\s+')}\\b`, 'i');
      if (regex.test(lower)) {
        return entry.canonical;
      }
    }
  }
  return null;
}

export function normalizeProcedureName(text: string): string | null {
  const lower = text.toLowerCase();
  for (const entry of PROCEDURE_LEXICON) {
    for (const alias of entry.aliases) {
      const regex = new RegExp(`\\b${alias.replace(/\s+/g, '\\s+')}\\b`, 'i');
      if (regex.test(lower)) {
        return entry.canonical;
      }
    }
  }
  return null;
}

export function normalizeRouteSpan(text: string): MedRoute | null {
  const lower = text.toLowerCase();
  for (const rule of ROUTE_RULES) {
    if (rule.regex.test(lower)) {
      return rule.route;
    }
  }
  return null;
}

export function normalizeReasonSpan(text: string): MedReason | null {
  const lower = text.toLowerCase();
  for (const rule of REASON_RULES) {
    if (rule.regex.test(lower)) {
      return rule.reason;
    }
  }
  return null;
}

function parseSpokenOrNumericValue(rawNum: string): number | null {
  const norm = rawNum.trim().toLowerCase().replace(/\s+/g, ' ');
  if (SPOKEN_NUMBERS[norm] !== undefined) {
    return SPOKEN_NUMBERS[norm];
  }
  const parsed = parseFloat(norm);
  return Number.isFinite(parsed) ? parsed : null;
}

export function normalizeDoseUnitSpan(rawSpan: string): { dose: number | null; unit: MedUnit | null } {
  const normalizedSearch = rawSpan
    .toLowerCase()
    .replace(/\bzero\s*point\s*five\b/gi, '0.5')
    .replace(/\bpoint\s*five\b/gi, '0.5')
    .replace(/\bone\s*point\s*five\b/gi, '1.5')
    .replace(/\btwo\s*point\s*five\b/gi, '2.5')
    .replace(/\bhalf\b/gi, '0.5');

  const doseWithUnitRegex =
    /\b(\d+(?:\.\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\s*(milligrams?|milligrammes?|mgs?|mg|micrograms?|microgrammes?|mcgs?|ug|µg|milliliters?|millilitres?|mls?|ml|ccs?|cc|grams?|grammes?|g|l\s*(?:\/|per|a)\s*min(?:ute)?|lpm|lit(?:er|re)s?\s*(?:\/|per|a)\s*min(?:ute)?|joules?|j)\b/i;
  const matchA = normalizedSearch.match(doseWithUnitRegex);

  let dose: number | null = null;
  let unit: MedUnit | null = null;

  if (matchA) {
    dose = parseSpokenOrNumericValue(matchA[1]);
    const rawUnit = matchA[2].toLowerCase();
    for (const u of UNIT_PATTERNS) {
      if (u.regex.test(rawUnit)) {
        unit = u.canonical;
        break;
      }
    }
    return { dose, unit };
  }

  for (const u of UNIT_PATTERNS) {
    if (u.canonical === 'J' && !/\bjoules?\b/i.test(normalizedSearch)) continue;
    if (u.regex.test(normalizedSearch)) {
      unit = u.canonical;
      break;
    }
  }

  const standaloneNum = normalizedSearch.match(
    /\b(\d+(?:\.\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/i
  );
  if (standaloneNum) {
    dose = parseSpokenOrNumericValue(standaloneNum[1]);
  }

  return { dose, unit };
}

export function inferProcedureReason(procedureName: string | null): MedReason | null {
  if (!procedureName) return null;
  const procLower = procedureName.toLowerCase();
  if (procLower.includes('cpr') || procLower.includes('defib') || procLower.includes('pacing')) {
    return 'cardiac arrest';
  }
  if (procLower.includes('tourniquet') || procLower.includes('bleeding') || procLower.includes('splint')) {
    return 'trauma / bleeding';
  }
  if (procLower.includes('oxygen') || procLower.includes('bvm') || procLower.includes('intubation') || procLower.includes('airway')) {
    return 'breathing difficulty';
  }
  if (procLower.includes('12-lead')) {
    return 'chest pain';
  }
  return null;
}

/**
 * Masks time expressions, patient age, patient weight, vital signs, clinical scores,
 * 12-lead phrases, and drug dilution ratios using equal-length whitespace so offsets
 * remain preserved while non-dose numbers can never be mistaken for drug doses or
 * unassigned quantities.
 */
export function maskNonDoseContext(text: string): string {
  const nonDosePatterns: RegExp[] = [
    // Times
    /\b(?:just\s*now|right\s*now|(?:an|1)\s*hour\s*ago|half\s*(?:an\s*)?hour\s*ago)\b/gi,
    /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|\d+(?:\.\d+)?)\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)\s*(?:ago|later)\b/gi,
    /\b(?:for|over)\s+(?:\d+(?:\.\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)\b/gi,
    /\bevery\s+\d+(?:\.\d+)?(?:\s*-\s*\d+(?:\.\d+)?)?\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)\b/gi,
    /\b(?:at\s+)?[0-2]?\d:[0-5]\d(?:\s*(?:a\.?m\.?|p\.?m\.?|hrs?))?\b/gi,
    /\b(?:at)\s+[0-2]?\d[.\s][0-5]\d(?:\s*(?:a\.?m\.?|p\.?m\.?|hrs?))?\b/gi,
    /\b(?:at)\s+(?:0\d{3}|1\d{3}|2[0-3]\d{2})(?:\s*(?:hours?|hrs?|a\.?m\.?|p\.?m\.?))?\b/gi,
    /\b(?:at)\s+(?:1[0-2]|0?[1-9]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(?:a\.?m\.?|p\.?m\.?|o['’]?clock)\b/gi,
    /\b(?:at\s+)(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:(?:oh|o|zero)\s+(?:one|two|three|four|five|six|seven|eight|nine)|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty)(?:[\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?)(?:\s*(?:a\.?m\.?|p\.?m\.?))?\b/gi,
    // Age & weight
    /\b(?:aged?|patient\s+age)\s*(?:is|of|:)?\s*\d+(?:\.\d+)?(?:\s*(?:years?|yrs?|yo|y\/o|months?|mos?))?\b/gi,
    /\b\d+(?:\.\d+)?[\s-]*(?:years?[\s-]*old|yrs?[\s-]*old|y\/o|yo|months?[\s-]*old)\b/gi,
    /\b(?:weight|weighing|weighs|wt)\s*(?:is|of|:)?\s*\d+(?:\.\d+)?(?:\s*(?:kg|kilograms?|kgs?|lbs?|pounds?))?\b/gi,
    /\b\d+(?:\.\d+)?\s*(?:kg|kilograms?|kgs?|lbs?|pounds?)\b/gi,
    // Vitals & clinical measurements
    /\b(?:bp|blood\s*pressure)\s*(?:is|of|was|:)?\s*\d{2,3}\s*(?:\/|over)\s*\d{2,3}(?:\s*mmhg)?\b/gi,
    /\b(?:hr|heart\s*rate|pulse)\s*(?:is|of|was|:)?\s*\d{2,3}(?:\s*bpm|\/min)?\b/gi,
    /\b(?:rr|resp(?:iratory)?\s*rate)\s*(?:is|of|was|:)?\s*\d{1,2}(?:\s*(?:\/min|breaths?\/min))?\b/gi,
    /\b(?:spo2|o2\s*sat|sat(?:uration)?)\s*(?:is|of|at|was|:)?\s*\d{2,3}\s*%?\b/gi,
    /\b(?:temp(?:erature)?)\s*(?:is|of|was|:)?\s*\d{2,3}(?:\.\d+)?\s*(?:°?\s*[cf])?\b/gi,
    /\b(?:gcs|glasgow(?:\s*coma\s*scale)?)\s*(?:is|of|was|:)?\s*\d{1,2}(?:\/15)?\b/gi,
    /\b(?:bgl|blood\s*(?:glucose|sugar)|sugar)\s*(?:is|of|was|:)?\s*\d{2,3}(?:\s*mg\/dl)?\b/gi,
    /\b\d+(?:\.\d+)?\s*(?:bpm|mmhg|mg\/dl|%)\b/gi,
    /\bpain\s*(?:score)?\s*(?:is|of|was|:)?\s*\d{1,2}\s*(?:\/|out\s*of)\s*10\b/gi,
    /\b12[\s-]*lead\b/gi,
    // Dilution ratios (e.g. "1:1000", "1 in 10,000")
    /\b1\s*(?::|in)\s*1[\s,]?0000?\b/gi,
  ];

  let masked = text;
  for (const regex of nonDosePatterns) {
    masked = masked.replace(regex, (m) => ' '.repeat(m.length));
  }
  return masked;
}

/**
 * Finds all explicit `<amount> <unit>` matches within already-masked text while keeping
 * original surface text and offsets.
 */
export function findAllQuantityMatches(maskedText: string): QuantitySpanMatch[] {
  const results: QuantitySpanMatch[] = [];
  const regex = new RegExp(QUANTITY_WITH_UNIT_REGEX.source, 'gi');
  let m: RegExpExecArray | null;

  while ((m = regex.exec(maskedText)) !== null) {
    const dose = parseSpokenOrNumericValue(m[1]);
    if (dose === null) continue;
    const rawUnit = m[2].toLowerCase();
    let unit: MedUnit | null = null;
    for (const u of UNIT_PATTERNS) {
      if (u.regex.test(rawUnit)) {
        unit = u.canonical;
        break;
      }
    }
    if (!unit) continue;
    results.push({
      dose,
      unit,
      rawText: m[0].trim(),
      start: m.index,
      end: m.index + m[0].length,
    });
  }

  return results;
}

interface TimeParseResult {
  administeredAt: string;
  timeType: 'just_now' | 'relative' | 'explicit' | 'default_now';
  timeExtracted: boolean;
}

function parseClauseTime(
  clauseText: string,
  referenceTime: Date,
  priorItemTime?: Date
): TimeParseResult {
  const lower = clauseText.toLowerCase();
  if (/\b(just\s*now|right\s*now)\b/i.test(lower)) {
    return {
      administeredAt: referenceTime.toISOString(),
      timeType: 'just_now',
      timeExtracted: true,
    };
  }

  if (/\b(?:half\s*(?:an\s*)?hour\s*ago)\b/i.test(lower)) {
    return {
      administeredAt: new Date(referenceTime.getTime() - 30 * 60 * 1000).toISOString(),
      timeType: 'relative',
      timeExtracted: true,
    };
  }

  if (/\b(?:(?:an|one|1)\s*hour\s*ago)\b/i.test(lower)) {
    return {
      administeredAt: new Date(referenceTime.getTime() - 60 * 60 * 1000).toISOString(),
      timeType: 'relative',
      timeExtracted: true,
    };
  }

  const relativeWordMins: Record<string, number> = {
    eleven: 11,
    twelve: 12,
    fifteen: 15,
    twenty: 20,
    thirty: 30,
    forty: 40,
    'forty five': 45,
    fifty: 50,
  };

  const relativeAgoMatch = lower.match(
    /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty(?:\s+five)?|fifty|\d+)\s*(?:minute|minutes|min|mins)\s*ago\b/i
  );
  if (relativeAgoMatch) {
    const rawRel = relativeAgoMatch[1].toLowerCase().replace(/\s+/g, ' ');
    const mins = relativeWordMins[rawRel] ?? parseSpokenOrNumericValue(rawRel) ?? 0;
    return {
      administeredAt: new Date(referenceTime.getTime() - mins * 60 * 1000).toISOString(),
      timeType: 'relative',
      timeExtracted: true,
    };
  }

  const relativeLaterMatch = lower.match(
    /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s*(?:minute|minutes|min|mins)\s*later\b/i
  );
  if (relativeLaterMatch && priorItemTime) {
    const mins = parseSpokenOrNumericValue(relativeLaterMatch[1]) ?? 0;
    return {
      administeredAt: new Date(priorItemTime.getTime() + mins * 60 * 1000).toISOString(),
      timeType: 'relative',
      timeExtracted: true,
    };
  }

  const explicitMatch = lower.match(
    /(?:(?:at\s+)?\b([0-2]?\d):([0-5]\d)|\bat\s+([0-2]?\d)[.\s]([0-5]\d))(?:\s*(a\.?m\.?|p\.?m\.?|hrs?))?(?=\b|[\s.,;!?]|$)/i
  );
  if (explicitMatch) {
    let hours = parseInt(explicitMatch[1] || explicitMatch[3], 10);
    const minutes = parseInt(explicitMatch[2] || explicitMatch[4], 10);
    const meridiem = explicitMatch[5]?.replace(/\./g, '').toLowerCase();
    if (meridiem === 'pm' && hours < 12) hours += 12;
    if (meridiem === 'am' && hours === 12) hours = 0;
    const adminDate = new Date(referenceTime);
    adminDate.setHours(hours, minutes, 0, 0);
    return {
      administeredAt: adminDate.toISOString(),
      timeType: 'explicit',
      timeExtracted: true,
    };
  }

  // 4-digit "at 1107" / "at 0930 hours"
  const compactMilitaryMatch = lower.match(
    /\bat\s+(0\d{3}|1\d{3}|2[0-3]\d{2})(?:\s*(hours?|hrs?|a\.?m\.?|p\.?m\.?))?\b/i
  );
  if (compactMilitaryMatch) {
    const hhmm = compactMilitaryMatch[1];
    let hours = parseInt(hhmm.slice(0, 2), 10);
    const minutes = parseInt(hhmm.slice(2, 4), 10);
    if (hours <= 23 && minutes <= 59) {
      const meridiem = compactMilitaryMatch[2]?.replace(/\./g, '').toLowerCase();
      if (meridiem === 'pm' && hours < 12) hours += 12;
      if (meridiem === 'am' && hours === 12) hours = 0;
      const adminDate = new Date(referenceTime);
      adminDate.setHours(hours, minutes, 0, 0);
      return {
        administeredAt: adminDate.toISOString(),
        timeType: 'explicit',
        timeExtracted: true,
      };
    }
  }

  const spokenHours: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12,
  };
  const spokenMinutesWord: Record<string, number> = {
    ...spokenHours,
    thirteen: 13,
    fourteen: 14,
    fifteen: 15,
    sixteen: 16,
    seventeen: 17,
    eighteen: 18,
    nineteen: 19,
    twenty: 20,
    thirty: 30,
    forty: 40,
    fifty: 50,
  };

  // Spoken word time e.g. "at eleven oh seven", "at eleven thirty", "at ten fifteen PM"
  const spokenTimeMatch = lower.match(
    /\b(?:at)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:(oh|o|zero)\s+(one|two|three|four|five|six|seven|eight|nine)|(ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)|(twenty|thirty|forty|fifty)(?:[\s-]+(one|two|three|four|five|six|seven|eight|nine))?)(?:\s*(a\.?m\.?|p\.?m\.?))?\b/i
  );
  if (spokenTimeMatch) {
    let hours = spokenHours[spokenTimeMatch[1]];
    let minutes = 0;
    if (spokenTimeMatch[2] && spokenTimeMatch[3]) {
      minutes = spokenHours[spokenTimeMatch[3]];
    } else if (spokenTimeMatch[4]) {
      minutes = spokenMinutesWord[spokenTimeMatch[4]];
    } else if (spokenTimeMatch[5]) {
      minutes =
        spokenMinutesWord[spokenTimeMatch[5]] +
        (spokenTimeMatch[6] ? spokenHours[spokenTimeMatch[6]] : 0);
    }
    const meridiem = spokenTimeMatch[7]?.replace(/\./g, '').toLowerCase();
    if (meridiem === 'pm' && hours < 12) hours += 12;
    if (meridiem === 'am' && hours === 12) hours = 0;
    const adminDate = new Date(referenceTime);
    adminDate.setHours(hours, minutes, 0, 0);
    return {
      administeredAt: adminDate.toISOString(),
      timeType: 'explicit',
      timeExtracted: true,
    };
  }

  // Spoken hour with AM/PM or o'clock e.g. "at 11 AM", "at eleven pm", "at 11 o'clock"
  const hourMeridiemMatch = lower.match(
    /\b(?:at)\s+(1[0-2]|0?[1-9]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(a\.?m\.?|p\.?m\.?|o['’]?clock)\b/i
  );
  if (hourMeridiemMatch) {
    const rawHour = hourMeridiemMatch[1].toLowerCase();
    let hours = spokenHours[rawHour] ?? parseInt(rawHour, 10);
    const suffix = hourMeridiemMatch[2].replace(/\./g, '').toLowerCase();
    if (suffix === 'pm' && hours < 12) hours += 12;
    if (suffix === 'am' && hours === 12) hours = 0;
    const adminDate = new Date(referenceTime);
    adminDate.setHours(hours, 0, 0, 0);
    return {
      administeredAt: adminDate.toISOString(),
      timeType: 'explicit',
      timeExtracted: true,
    };
  }

  return {
    administeredAt: referenceTime.toISOString(),
    timeType: 'default_now',
    timeExtracted: false,
  };
}

interface InterventionAnchor {
  kind: 'drug' | 'procedure';
  canonical: string;
  start: number;
  end: number;
  surfaceText: string;
  drugMatch?: BrandMatchResult;
}

function findAllProcedureAnchors(text: string): InterventionAnchor[] {
  const anchors: InterventionAnchor[] = [];
  for (const entry of PROCEDURE_LEXICON) {
    for (const alias of entry.aliases) {
      const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      const regex = new RegExp(`\\b(${escaped})\\b`, 'gi');
      let m: RegExpExecArray | null;
      while ((m = regex.exec(text)) !== null) {
        const start = m.index;
        const end = m.index + m[0].length;
        if (anchors.some((a) => start < a.end && a.start < end)) continue;
        anchors.push({
          kind: 'procedure',
          canonical: entry.canonical,
          start,
          end,
          surfaceText: m[0],
        });
      }
    }
  }
  return anchors.sort((a, b) => a.start - b.start);
}

function findSplitBoundaryInGap(
  gap: string,
  anchorHadPreDose: boolean
): number {
  if (!gap) return 0;

  const sepRegex =
    /(?:\s*;\s*|\s*\.\s+|\s*,\s*(?:and\s+then|followed\s+by|then|plus|also|with|and)?\s*|\s+\b(?:and\s+then|followed\s+by|and\s+also|then|plus|also|with|and)\b\s*)/gi;

  const maskedGap = maskNonDoseContext(gap);
  const gapQuantities = findAllQuantityMatches(maskedGap);

  const separators: Array<{ start: number; end: number }> = [];
  let sm: RegExpExecArray | null;
  while ((sm = sepRegex.exec(gap)) !== null) {
    separators.push({ start: sm.index, end: sm.index + sm[0].length });
  }

  if (separators.length === 0) {
    // No explicit separator: if a trailing quantity immediately precedes the next anchor
    // and isn't the anchor[i]'s post-dose, split before that trailing quantity.
    if (!anchorHadPreDose && gapQuantities.length >= 2) {
      return gapQuantities[gapQuantities.length - 1].start;
    }
    if (anchorHadPreDose && gapQuantities.length >= 1) {
      return gapQuantities[0].start;
    }
    return gap.length;
  }

  // If the first anchor didn't already get its dose before it, preserve its post-anchor quantity
  // on the left by picking the first separator after its closest quantity (when another follows).
  if (!anchorHadPreDose && gapQuantities.length > 0) {
    const firstSep = separators[0];
    const firstQty = gapQuantities[0];
    if (firstQty.start < firstSep.start) {
      return firstSep.start;
    }
    // Check if there is a separator AFTER the left-bound dose (when e.g. "via ... with")
    if (gapQuantities.length === 1) {
      // Single quantity inside gap: if a route/time follows first anchor before separator, check closeness
      const afterSep = separators.find((s) => s.start >= firstQty.end);
      if (afterSep && firstQty.start <= 28) {
        return afterSep.start;
      }
    }
  }

  return separators[0].start;
}

interface ClauseSlice {
  text: string;
  start: number;
  end: number;
  anchor?: InterventionAnchor;
}

function buildClauseSlices(activeClause: string): ClauseSlice[] {
  const maskedAll = maskNonDoseContext(activeClause);
  const drugMatches = findAllIndianDrugMatches(activeClause);
  const procAnchors = findAllProcedureAnchors(activeClause);

  const rawAnchors: InterventionAnchor[] = [
    ...drugMatches.map((dm) => ({
      kind: 'drug' as const,
      canonical: dm.entry.generic,
      start: dm.start,
      end: dm.end,
      surfaceText: dm.matchedSurfaceText,
      drugMatch: dm,
    })),
  ];

  for (const pa of procAnchors) {
    // When "oxygen therapy at 6 L/min" matches both Oxygen drug and Oxygen Therapy procedure,
    // keep the unified drug anchor when flow unit / oxygen mention is present unless pure procedure.
    const overlapsDrug = rawAnchors.some((d) => pa.start < d.end && d.start < pa.end);
    if (!overlapsDrug) {
      rawAnchors.push(pa);
    }
  }

  rawAnchors.sort((a, b) => a.start - b.start);

  // Merge synonyms of the exact same procedure or unified Oxygen + NRB/nasal-cannula delivery
  // when separated only by route/connecting phrasing with no separate quantity or time.
  const mergedAnchors: InterventionAnchor[] = [];
  for (const anchor of rawAnchors) {
    const prev = mergedAnchors[mergedAnchors.length - 1];
    if (prev) {
      const bothSameProcedure =
        prev.kind === 'procedure' &&
        anchor.kind === 'procedure' &&
        prev.canonical === anchor.canonical;
      const isOxygenPair =
        (prev.canonical === 'Oxygen' && anchor.canonical.startsWith('Oxygen Therapy')) ||
        (prev.canonical.startsWith('Oxygen Therapy') && anchor.canonical === 'Oxygen');

      if (bothSameProcedure || isOxygenPair) {
        const between = activeClause.slice(prev.end, anchor.start);
        const betweenMasked = maskNonDoseContext(between);
        const hasQty = findAllQuantityMatches(betweenMasked).length > 0;
        const hasTime = parseClauseTime(between, new Date()).timeExtracted;
        if (
          isOxygenPair &&
          !hasQty &&
          !hasTime &&
          /^[\s,]*(?:via|by|with|using|on)?[\s,]*$/i.test(between)
        ) {
          prev.end = anchor.end;
          prev.kind = 'drug';
          prev.canonical = 'Oxygen';
          prev.drugMatch = prev.drugMatch ?? anchor.drugMatch;
          continue;
        }
        const hasRoute = Boolean(normalizeRouteSpan(between));
        if (bothSameProcedure && !hasQty && !hasRoute && !hasTime && /^[\s,]*(?:and|or)?[\s,]*$/i.test(between)) {
          prev.end = anchor.end;
          continue;
        }
      }
    }
    mergedAnchors.push(anchor);
  }

  if (mergedAnchors.length === 0) {
    return [{ text: activeClause, start: 0, end: activeClause.length }];
  }

  // Handle single-drug utterances containing clearly separate repeated administrations
  // (e.g. "Gave 2 mg midazolam IV then 2 mg IV later" or "Gave 0.5 mg epinephrine IM 5 min ago and another 0.5 mg IM just now")
  if (mergedAnchors.length === 1 && !/\btotal\b/i.test(activeClause)) {
    const sepRegex =
      /(?:\s*;\s*|\s*,\s*(?:and\s+then|then|and)?\s*|\s+\b(?:and\s+then|followed\s+by|then|and)\b\s+)/gi;
    const rawParts: Array<{ text: string; start: number; end: number }> = [];
    let lastIdx = 0;
    let sm: RegExpExecArray | null;
    while ((sm = sepRegex.exec(activeClause)) !== null) {
      rawParts.push({ text: activeClause.slice(lastIdx, sm.index), start: lastIdx, end: sm.index });
      lastIdx = sm.index + sm[0].length;
    }
    rawParts.push({ text: activeClause.slice(lastIdx), start: lastIdx, end: activeClause.length });

    // Re-attach any leading prefix before a comma (e.g. "At 11:07,") that has no drug/dose of its own
    const parts: Array<{ text: string; start: number; end: number }> = [];
    for (const part of rawParts) {
      const prev = parts[parts.length - 1];
      if (prev) {
        const prevMasked = maskNonDoseContext(prev.text);
        const prevHasAnchor =
          mergedAnchors[0].start >= prev.start && mergedAnchors[0].start < prev.end;
        const prevHasQty = findAllQuantityMatches(prevMasked).length > 0;
        if (!prevHasAnchor && !prevHasQty) {
          prev.end = part.end;
          prev.text = activeClause.slice(prev.start, prev.end);
          continue;
        }
      }
      parts.push({ ...part });
    }

    if (parts.length >= 2) {
      const nowRef = new Date();
      const onlyAnchor = mergedAnchors[0];
      const anchorPartIdx = parts.findIndex(
        (p) => onlyAnchor.start >= p.start && onlyAnchor.start < p.end
      );
      const extraPartsValid =
        anchorPartIdx !== -1 &&
        parts.every((p, idx) => {
          if (idx === anchorPartIdx) return true;
          const pMasked = maskNonDoseContext(p.text);
          const hasQty = findAllQuantityMatches(pMasked).length === 1;
          const hasRepeatCue = /\b(another|again|repeat|repeated|second|third|more|additional|later|after)\b/i.test(
            p.text
          );
          const hasExplicitTime = parseClauseTime(p.text, nowRef).timeExtracted;
          const hasRouteCue = Boolean(normalizeRouteSpan(p.text));
          return hasQty && (hasRepeatCue || hasExplicitTime || hasRouteCue);
        });

      if (extraPartsValid) {
        return parts.map((p) => ({
          text: p.text.trim(),
          start: p.start,
          end: p.end,
          anchor: onlyAnchor,
        }));
      }
    }
  }

  if (mergedAnchors.length === 1) {
    return [
      {
        text: activeClause,
        start: 0,
        end: activeClause.length,
        anchor: mergedAnchors[0],
      },
    ];
  }

  // Multi-anchor boundary segmentation
  const slices: ClauseSlice[] = [];
  let cursorStart = 0;
  for (let i = 0; i < mergedAnchors.length; i++) {
    const curr = mergedAnchors[i];
    if (i === mergedAnchors.length - 1) {
      slices.push({
        text: activeClause.slice(cursorStart).trim(),
        start: cursorStart,
        end: activeClause.length,
        anchor: curr,
      });
      break;
    }

    const next = mergedAnchors[i + 1];
    const leftLeadMasked = maskedAll.slice(cursorStart, curr.start);
    const hadPreDose = findAllQuantityMatches(leftLeadMasked).length > 0;
    const gap = activeClause.slice(curr.end, next.start);
    const relSplit = findSplitBoundaryInGap(gap, hadPreDose);
    const splitPos = curr.end + relSplit;

    slices.push({
      text: activeClause.slice(cursorStart, splitPos).trim(),
      start: cursorStart,
      end: splitPos,
      anchor: curr,
    });
    cursorStart = splitPos;
  }

  return slices.filter((s) => s.text.length > 0);
}

function extractClauseItem(
  slice: ClauseSlice,
  itemIndex: number,
  referenceTime: Date,
  priorItemTime?: Date
): {
  item: ExtractedInterventionItem;
  consumedQuantitySpans: Array<{ start: number; end: number }>;
  unassignedInSlice: UnassignedQuantity[];
} {
  const clause = slice.text;
  const lower = clause.toLowerCase();
  const timeInfo = parseClauseTime(clause, referenceTime, priorItemTime);

  const dictMatch = slice.anchor?.drugMatch ?? matchIndianDrugDictionary(clause);
  let drug = dictMatch ? dictMatch.entry.generic : null;
  let brandSpoken = dictMatch?.brandSpoken;
  let drugCode = dictMatch?.entry.drugCode;

  // Prepare clause masked of non-dose context AND matched brand surface strength tokens (e.g. "Dolo 650", "D50", "0.9% Sodium Chloride")
  let maskedClause = maskNonDoseContext(clause);
  const brandOffsetsToBlank: Array<{ surface: string }> = [];
  if (dictMatch?.matchedSurfaceText) {
    brandOffsetsToBlank.push({ surface: dictMatch.matchedSurfaceText });
  }
  if (brandSpoken) {
    brandOffsetsToBlank.push({ surface: brandSpoken });
  }
  for (const b of brandOffsetsToBlank) {
    const esc = b.surface.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    maskedClause = maskedClause.replace(new RegExp(esc, 'gi'), (m) => ' '.repeat(m.length));
  }
  // Mask solution percentage tokens inside IV fluid names (0.9%, 25%, 50%)
  maskedClause = maskedClause.replace(/\b(?:0\.9|25|50)\s*%/gi, (m) => ' '.repeat(m.length));

  const quantities = findAllQuantityMatches(maskedClause);
  const consumedQuantitySpans: Array<{ start: number; end: number }> = [];
  const unassignedInSlice: UnassignedQuantity[] = [];

  let dose: number | null = null;
  let unit: MedUnit | null = null;
  let doseFromBrand = false;

  if (quantities.length === 1) {
    dose = quantities[0].dose;
    unit = quantities[0].unit;
    consumedQuantitySpans.push({
      start: slice.start + quantities[0].start,
      end: slice.start + quantities[0].end,
    });
  } else if (quantities.length > 1) {
    // Pick the quantity closest to the drug/procedure anchor; keep extras visibly unassigned!
    const anchorCenter = slice.anchor
      ? (slice.anchor.start - slice.start + (slice.anchor.end - slice.start)) / 2
      : 0;
    const sortedByProximity = [...quantities].sort((a, b) => {
      const aCenter = (a.start + a.end) / 2;
      const bCenter = (b.start + b.end) / 2;
      return Math.abs(aCenter - anchorCenter) - Math.abs(bCenter - anchorCenter);
    });
    const chosen = sortedByProximity[0];
    dose = chosen.dose;
    unit = chosen.unit;
    consumedQuantitySpans.push({
      start: slice.start + chosen.start,
      end: slice.start + chosen.end,
    });

    for (let k = 1; k < sortedByProximity.length; k++) {
      const extra = sortedByProximity[k];
      consumedQuantitySpans.push({
        start: slice.start + extra.start,
        end: slice.start + extra.end,
      });
      unassignedInSlice.push({
        id: `unassigned-${itemIndex}-${k}`,
        rawText: extra.rawText,
        value: extra.dose,
        unit: extra.unit,
        reason: `Multiple amounts found near "${drug || slice.anchor?.canonical || 'entry'}" — review assignment manually.`,
      });
    }
  } else {
    // Check verbal form without explicit unit ("gave 2 of midazolam") ONLY when a target intervention exists
    if (drug || slice.anchor) {
      const gaveNumRegex =
        /\b(?:gave|administer(?:ed)?|push(?:ed)?|deliver(?:ed)?)\s+(\d+(?:\.\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/i;
      const matchGave = maskedClause.match(gaveNumRegex);
      if (matchGave) {
        dose = parseSpokenOrNumericValue(matchGave[1]);
      }
    }
  }

  // Brand-encoded strength (e.g. Dolo 650, Pan 40) only if no explicit quantity was spoken
  if (dose === null && unit === null && dictMatch?.fixedStrength) {
    dose = dictMatch.fixedStrength.value;
    unit = dictMatch.fixedStrength.unit;
    doseFromBrand = true;
  }

  // Route — strictly from this item's own slice; never borrow or invent
  const route = normalizeRouteSpan(lower);

  // Reason — strictly from this item's own slice
  let reason = normalizeReasonSpan(lower);

  // Procedure check
  const detectedProcedure =
    slice.anchor?.kind === 'procedure'
      ? slice.anchor.canonical
      : !drug
      ? normalizeProcedureName(lower)
      : null;

  // Normalize Oxygen interventions cleanly to "Oxygen therapy" for draft clarity while keeping SNOMED concept ID
  if (drug === 'Oxygen' || (detectedProcedure?.toLowerCase().startsWith('oxygen therapy') && unit === 'L/min')) {
    drug = 'Oxygen therapy';
    brandSpoken = undefined;
    drugCode = '24099007';
  }

  const isProcedure = Boolean(!drug && (detectedProcedure || clause.trim().length > 0));
  const procedureName = isProcedure ? detectedProcedure || clause.trim() : null;

  if (isProcedure && !unit) {
    dose = null;
  }
  if (isProcedure && !reason) {
    reason = inferProcedureReason(procedureName);
  }

  return {
    item: {
      id: `item-${itemIndex + 1}`,
      drug,
      brandSpoken,
      drugCode,
      dose,
      unit,
      doseFromBrand,
      route,
      reason,
      administeredAt: timeInfo.administeredAt,
      timeType: timeInfo.timeType,
      isProcedure,
      procedureName,
      sourceClause: clause.trim(),
      extractedFields: {
        drug: drug !== null,
        dose: dose !== null,
        unit: unit !== null,
        route: route !== null,
        reason: reason !== null,
        time: timeInfo.timeExtracted,
      },
    },
    consumedQuantitySpans,
    unassignedInSlice,
  };
}

/**
 * Extracts one or more structured medication/procedure interventions from plain clinical text.
 * Preserves backward-compatible top-level fields from item 0 while populating `items` and
 * `unassignedQuantities` for multi-intervention and ambiguous-quantity safety review.
 */
export function extractNote(text: string, referenceTime: Date = new Date()): ExtractedRecord {
  const sanitized = stripVerifiedNonSpeechTags(text);
  const normalized = splitGluedMedicationTokens(sanitized);
  const { cleanedText, negatedAlerts } = extractNegatedAndAllergyDrugs(normalized);
  const activeClause = cleanedText.trim();
  const capturedAt = referenceTime.toISOString();

  if (!activeClause) {
    const emptyItem: ExtractedInterventionItem = {
      id: 'item-1',
      drug: null,
      dose: null,
      unit: null,
      doseFromBrand: false,
      route: null,
      reason: null,
      administeredAt: capturedAt,
      timeType: 'default_now',
      isProcedure: false,
      procedureName: null,
      sourceClause: '',
      extractedFields: {
        drug: false,
        dose: false,
        unit: false,
        route: false,
        reason: false,
        time: false,
      },
    };
    return {
      drug: null,
      dose: null,
      unit: null,
      doseFromBrand: false,
      route: null,
      reason: null,
      administeredAt: capturedAt,
      capturedAt,
      rawText: normalized,
      timeType: 'default_now',
      isProcedure: false,
      procedureName: null,
      additionalDetails: negatedAlerts.length > 0 ? negatedAlerts.join(' | ') : undefined,
      negatedAlerts,
      items: [emptyItem],
      unassignedQuantities: [],
      extractedFields: emptyItem.extractedFields,
    };
  }

  const slices = buildClauseSlices(activeClause);
  const items: ExtractedInterventionItem[] = [];
  const allConsumedSpans: Array<{ start: number; end: number }> = [];
  const unassignedQuantities: UnassignedQuantity[] = [];

  for (let i = 0; i < slices.length; i++) {
    const slice = slices[i];
    const hasInterventionAnchor = Boolean(
      slice.anchor ||
        matchIndianDrugDictionary(slice.text) ||
        normalizeProcedureName(slice.text)
    );

    if (slices.length === 1 && !hasInterventionAnchor) {
      // Check whether text contains an orphaned quantified medication amount with no drug/procedure
      let maskedOnly = maskNonDoseContext(slice.text);
      maskedOnly = maskedOnly.replace(/\b(?:0\.9|25|50)\s*%/gi, (m) => ' '.repeat(m.length));
      const orphanQtys = findAllQuantityMatches(maskedOnly);
      if (orphanQtys.length > 0) {
        const orphanItem: ExtractedInterventionItem = {
          id: 'item-1',
          drug: null,
          dose: null,
          unit: null,
          doseFromBrand: false,
          route: normalizeRouteSpan(slice.text),
          reason: normalizeReasonSpan(slice.text),
          administeredAt: parseClauseTime(slice.text, referenceTime).administeredAt,
          timeType: parseClauseTime(slice.text, referenceTime).timeType,
          isProcedure: false,
          procedureName: null,
          sourceClause: slice.text,
          extractedFields: {
            drug: false,
            dose: false,
            unit: false,
            route: normalizeRouteSpan(slice.text) !== null,
            reason: normalizeReasonSpan(slice.text) !== null,
            time: parseClauseTime(slice.text, referenceTime).timeExtracted,
          },
        };
        items.push(orphanItem);
        orphanQtys.forEach((oq, qIdx) => {
          allConsumedSpans.push({
            start: slice.start + oq.start,
            end: slice.start + oq.end,
          });
          unassignedQuantities.push({
            id: `unassigned-orphan-${qIdx + 1}`,
            rawText: oq.rawText,
            value: oq.dose,
            unit: oq.unit,
            reason: 'No medication or procedure name clearly associated with this quantity.',
          });
        });
        break;
      }
    }

    const priorItem = items[items.length - 1];
    const priorDate = priorItem ? new Date(priorItem.administeredAt) : undefined;
    const extracted = extractClauseItem(slice, i, referenceTime, priorDate);
    items.push(extracted.item);
    allConsumedSpans.push(...extracted.consumedQuantitySpans);
    unassignedQuantities.push(...extracted.unassignedInSlice);
  }

  // Apply utterance-level shared time (e.g. leading "At 11:07, administered..." or trailing shared time)
  // to any extracted items that did not state an item-specific time of their own.
  if (items.length > 1) {
    const firstAnchorStart = slices[0]?.anchor ? Math.max(0, slices[0].anchor.start) : 0;
    const prefixBeforeFirstAnchor = activeClause.slice(0, firstAnchorStart);
    const leadingUtteranceTime = parseClauseTime(prefixBeforeFirstAnchor, referenceTime);

    let sharedTime: TimeParseResult | null = leadingUtteranceTime.timeExtracted
      ? leadingUtteranceTime
      : null;

    if (!sharedTime) {
      const itemsWithTime = items.filter((it) => it.extractedFields.time);
      const lastItem = items[items.length - 1];
      if (
        itemsWithTime.length === 1 &&
        itemsWithTime[0] === lastItem &&
        !/\b(then|later|after|followed\s+by)\b/i.test(activeClause)
      ) {
        sharedTime = {
          administeredAt: lastItem.administeredAt,
          timeType: lastItem.timeType,
          timeExtracted: true,
        };
      }
    }

    if (sharedTime) {
      for (const item of items) {
        if (item.timeType === 'default_now') {
          item.administeredAt = sharedTime.administeredAt;
          item.timeType = sharedTime.timeType;
          item.extractedFields = { ...item.extractedFields, time: true };
        }
      }
    }
  }

  // Global residual quantity check across entire activeClause so NO recognized dose/unit is silently dropped
  let globalMasked = maskNonDoseContext(activeClause);
  globalMasked = globalMasked.replace(/\b(?:0\.9|25|50)\s*%/gi, (m) => ' '.repeat(m.length));
  for (const dm of findAllIndianDrugMatches(activeClause)) {
    const esc = dm.matchedSurfaceText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    globalMasked = globalMasked.replace(new RegExp(esc, 'gi'), (m) => ' '.repeat(m.length));
  }
  const allGlobalQuantities = findAllQuantityMatches(globalMasked);
  for (const q of allGlobalQuantities) {
    const isAlreadyAssigned = allConsumedSpans.some(
      (s) => q.start < s.end && s.start < q.end
    );
    if (!isAlreadyAssigned) {
      unassignedQuantities.push({
        id: `unassigned-global-${unassignedQuantities.length + 1}`,
        rawText: q.rawText,
        value: q.dose,
        unit: q.unit,
        reason: 'Could not confidently assign this amount to an intervention — review manually.',
      });
    }
  }

  const primary = items[0];
  return {
    drug: primary.drug,
    brandSpoken: primary.brandSpoken,
    drugCode: primary.drugCode,
    dose: primary.dose,
    unit: primary.unit,
    doseFromBrand: primary.doseFromBrand,
    route: primary.route,
    reason: primary.reason,
    administeredAt: primary.administeredAt,
    capturedAt,
    rawText: normalized,
    timeType: primary.timeType,
    isProcedure: primary.isProcedure,
    procedureName: primary.procedureName,
    additionalDetails: negatedAlerts.length > 0 ? negatedAlerts.join(' | ') : undefined,
    negatedAlerts,
    items,
    unassignedQuantities,
    extractedFields: primary.extractedFields,
  };
}
