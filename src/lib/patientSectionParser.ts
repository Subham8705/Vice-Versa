import type { EntityTag, ExtractedRecord, NERToken, PatientClinicalProfile } from './types';
import { stripVerifiedNonSpeechTags } from './transcriptSanitizer';
import { resolveEnglishDemoPatientName } from './englishDemoNames';
import {
  findAllIndianDrugMatches,
  matchIndianDrugDictionary,
  splitGluedMedicationTokens,
} from '../data/indianDrugDictionary';
import { normalizeDrugName, normalizeProcedureName } from './extract';

export type PatientDraftFieldKey =
  | 'fullName'
  | 'identificationStatus'
  | 'age'
  | 'weightKg'
  | 'gender'
  | 'chiefComplaint'
  | 'consciousnessLevel'
  | 'knownAllergies'
  | 'emergencyType'
  | 'paramedicAssessmentNotes';

export interface PatientHighlightSpan {
  field: PatientDraftFieldKey;
  tag: Extract<
    EntityTag,
    | 'PATIENT_NAME'
    | 'PATIENT_AGE'
    | 'PATIENT_WEIGHT'
    | 'PATIENT_GENDER'
    | 'PATIENT_COMPLAINT'
  >;
  text: string;
  start: number;
  end: number;
}

export interface DraftPatientDetailsState {
  /** Whether a Patient details section or voice update is present in this open draft. */
  active: boolean;
  /** Verbatim recognized or manually corrected patient name (never autocorrected). */
  fullName: string;
  identificationStatus: 'Identified' | 'Unidentified';
  age: number | null;
  ageUnit: 'years' | 'months';
  weightKg: number | null;
  gender: PatientClinicalProfile['identification']['gender'];
  chiefComplaint: string;
  emergencyType: string;
  knownAllergies: string;
  consciousnessLevel: PatientClinicalProfile['clinicalAssessment']['consciousnessLevel'];
  paramedicAssessmentNotes: string;
  /** Only fields actually touched by dictation/edit apply to the chart on confirmation. */
  touchedFields: PatientDraftFieldKey[];
  /** True only after explicit human review/check on screen (never auto-set from voice). */
  /** Verbatim ASR name before any English demo first-name correction. */
  recognizedName?: string;
  /** True when an unambiguous English demo name correction was proposed. */
  nameCorrected?: boolean;
  /** True when the recognized name looks ambiguous/clinical and needs review before saving. */
  nameUncertain?: boolean;
  nameUncertaintyReason?: string | null;
  nameVerified: boolean;
  nameWasSpelled: boolean;
  nameLetters: string[];
  spellingUnclear: boolean;
  spellingRawTranscript?: string;
  unclearReason: string | null;
  sourceText: string;
  highlightSpans?: PatientHighlightSpan[];
  displayHighlightSpans?: PatientHighlightSpan[];
  unmatchedHighlightFields?: PatientDraftFieldKey[];
}

export interface ParsedUtteranceSections {
  rawSanitized: string;
  normalizedNoteText: string;
  normalizedPatientBody: string;
  normalizedPatientHighlightSpans: PatientHighlightSpan[];
  hasSectionMarkers: boolean;
  hasPatientSection: boolean;
  hasMedicationSection: boolean;
  patientSectionText: string;
  medicationSectionText: string;
  patientDraft: DraftPatientDetailsState | null;
  sectionUnclearReason: string | null;
}

export interface SpelledNameParseResult {
  spelledText: string;
  letters: string[];
  isClear: boolean;
  unclearReason: string | null;
  rawTranscript: string;
}

const PATIENT_CUE_WORDS =
  '(?:patient|pa[\\s-]?t[ie]+n+t+|paitent|pateint|patnt)';
const DETAILS_OR_INFO_WORDS =
  '(?:in[-\\s]*f(?:o+(?:r[-\\s]*m(?:[-\\s]*a+[-\\s]*t?(?:[-\\s]*o+|i?[-\\s]*o+n?)?)?)?)?|d\\s*[ea]{1,3}\\s*t\\s*[aei]{0,3}\\s*l+s?|parti\\s*culars?|pro\\s*file)';
const TREATMENT_CUE_WORDS =
  '(?:treat[-\\s]?ment|trea[-\\s]?tment|treatmnt)';
const MEDICATION_CUE_WORDS =
  '(?:med(?:i[-\\s]?ca[-\\s]?tion|ic[-\\s]?ation)s?|medications?|medicines?|meds?)';

const MULTI_WORD_SECTION_GROUP = `(?:${PATIENT_CUE_WORDS}\\s+${DETAILS_OR_INFO_WORDS}|${TREATMENT_CUE_WORDS}\\s+(?:${DETAILS_OR_INFO_WORDS}|given)|${MEDICATION_CUE_WORDS}\\s+(?:${DETAILS_OR_INFO_WORDS}|given))`;
const COLON_HEADER_SECTION_GROUP =
  '(?:(?:patient|treatment|medications?)\\s*(?:\\]\\s*)?[:=-])';
const SECTION_ALIAS_GROUP = `(${MULTI_WORD_SECTION_GROUP}|${COLON_HEADER_SECTION_GROUP})`;

const SECTION_MARKER_RE = new RegExp(
  `(?:\\[\\s*)?\\b${MULTI_WORD_SECTION_GROUP}\\b(?:\\s*\\]\\s*(?:[.:;,-]+\\s*)?|\\s*[.:;,-]+|\\s+|$)|(?:\\[\\s*)?\\b(${COLON_HEADER_SECTION_GROUP})(?:\\s*\\])?\\s*`,
  'gi'
);

const CLOSING_MARKER_RE = new RegExp(
  `\\[\\s*\\/\\s*${SECTION_ALIAS_GROUP}\\s*\\]`,
  'gi'
);

const SPOKEN_PATIENT_INTS: Record<string, number> = {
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
};

function parseSpokenIntegerOrNumber(raw: string): number | null {
  const clean = raw.trim().toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ');
  if (/^\d+(?:\.\d+)?$/.test(clean)) {
    const val = Number(clean);
    return Number.isFinite(val) ? val : null;
  }
  if (SPOKEN_PATIENT_INTS[clean] !== undefined) {
    return SPOKEN_PATIENT_INTS[clean];
  }
  const parts = clean.split(' ');
  if (
    parts.length === 2 &&
    SPOKEN_PATIENT_INTS[parts[0]] !== undefined &&
    SPOKEN_PATIENT_INTS[parts[1]] !== undefined &&
    SPOKEN_PATIENT_INTS[parts[0]] >= 20
  ) {
    return SPOKEN_PATIENT_INTS[parts[0]] + SPOKEN_PATIENT_INTS[parts[1]];
  }
  return null;
}

const PHONETIC_LETTER_MAP: Record<string, string> = {
  a: 'A',
  ay: 'A',
  eh: 'A',
  b: 'B',
  bee: 'B',
  be: 'B',
  c: 'C',
  cee: 'C',
  see: 'C',
  sea: 'C',
  d: 'D',
  dee: 'D',
  e: 'E',
  ee: 'E',
  f: 'F',
  ef: 'F',
  eff: 'F',
  g: 'G',
  gee: 'G',
  h: 'H',
  aitch: 'H',
  haitch: 'H',
  i: 'I',
  eye: 'I',
  j: 'J',
  jay: 'J',
  k: 'K',
  kay: 'K',
  l: 'L',
  el: 'L',
  ell: 'L',
  m: 'M',
  em: 'M',
  n: 'N',
  en: 'N',
  o: 'O',
  oh: 'O',
  p: 'P',
  pee: 'P',
  pea: 'P',
  q: 'Q',
  cue: 'Q',
  queue: 'Q',
  r: 'R',
  ar: 'R',
  are: 'R',
  s: 'S',
  es: 'S',
  ess: 'S',
  t: 'T',
  tee: 'T',
  tea: 'T',
  u: 'U',
  you: 'U',
  v: 'V',
  vee: 'V',
  w: 'W',
  doubleyou: 'W',
  doubleu: 'W',
  x: 'X',
  ex: 'X',
  y: 'Y',
  why: 'Y',
  z: 'Z',
  zee: 'Z',
  zed: 'Z',
};

function decodeSingleSpokenLetter(token: string): string | null {
  const cleaned = token.toLowerCase().replace(/[^a-z]/g, '');
  if (!cleaned) return null;
  if (cleaned.length === 1 && cleaned >= 'a' && cleaned <= 'z') {
    return cleaned.toUpperCase();
  }
  return PHONETIC_LETTER_MAP[cleaned] ?? null;
}

/**
 * Parses letter-by-letter or "A as in Apple" style spelled patient names without
 * running dictionary autocorrect or guessing unclear words.
 */
export function parseSpelledNameTranscript(rawAsrText: string): SpelledNameParseResult {
  const sanitized = stripVerifiedNonSpeechTags(rawAsrText || '');
  if (!sanitized) {
    return {
      spelledText: '',
      letters: [],
      isClear: false,
      unclearReason: 'No spelled letters detected — spell the name again or type it manually.',
      rawTranscript: '',
    };
  }

  let normalized = sanitized
    .replace(/\bdouble[\s-]+(?:you|u)\b/gi, 'W')
    .replace(/\bnext\s+word\b/gi, ' __SPACE__ ')
    .replace(/\bspace\b/gi, ' __SPACE__ ')
    .replace(/\b(?:hyphen|dash)\b/gi, ' __HYPHEN__ ');

  // Match explicit "X as in Apple" / "X for Apple" / "X like Apple" blocks first.
  const anchorRegex =
    /\b([a-z]{1,9})(?:\s*,\s*|\s+)(?:as\s+in|for|like)\s+([a-z][a-z'-]*)\b/gi;

  const sequence: Array<{ type: 'letter' | 'sep'; value: string; start: number; end: number }> = [];
  const consumed = new Array<boolean>(normalized.length).fill(false);

  let m: RegExpExecArray | null;
  while ((m = anchorRegex.exec(normalized)) !== null) {
    const decoded = decodeSingleSpokenLetter(m[1]);
    if (decoded) {
      sequence.push({
        type: 'letter',
        value: decoded,
        start: m.index,
        end: m.index + m[0].length,
      });
      for (let i = m.index; i < m.index + m[0].length; i += 1) {
        consumed[i] = true;
      }
    }
  }

  // Scan remaining unconsumed tokens cleanly.
  const tokenRe = /__SPACE__|__HYPHEN__|[a-zA-Z]+|[0-9]+/g;
  let unrecognizedCount = 0;
  let tm: RegExpExecArray | null;
  while ((tm = tokenRe.exec(normalized)) !== null) {
    const tStart = tm.index;
    const tEnd = tStart + tm[0].length;
    if (consumed.slice(tStart, tEnd).some(Boolean)) continue;

    const tok = tm[0];
    if (tok === '__SPACE__') {
      sequence.push({ type: 'sep', value: ' ', start: tStart, end: tEnd });
      continue;
    }
    if (tok === '__HYPHEN__') {
      sequence.push({ type: 'sep', value: '-', start: tStart, end: tEnd });
      continue;
    }

    const low = tok.toLowerCase();
    // Ignore polite conversational markers only; keep ambiguous short words (e.g. "in", "as") flagged
    if (/^(?:name|is|spell|spelled|spelling|letters?|um|uh)$/.test(low)) {
      continue;
    }

    const decoded = decodeSingleSpokenLetter(tok);
    if (decoded) {
      sequence.push({ type: 'letter', value: decoded, start: tStart, end: tEnd });
    } else {
      unrecognizedCount += 1;
    }
  }

  sequence.sort((a, b) => a.start - b.start);

  const lettersOnly: string[] = [];
  let built = '';
  for (const item of sequence) {
    if (item.type === 'letter') {
      built += item.value;
      lettersOnly.push(item.value);
    } else if (item.type === 'sep' && built.length > 0 && !built.endsWith(item.value)) {
      built += item.value;
    }
  }
  const spelledText = built.trim();

  if (lettersOnly.length === 0) {
    return {
      spelledText: '',
      letters: [],
      isClear: false,
      unclearReason:
        'Spelling was not decoded clearly — edit the name field manually or try "Spell the name" again.',
      rawTranscript: sanitized,
    };
  }

  if (unrecognizedCount > 0) {
    return {
      spelledText,
      letters: lettersOnly,
      isClear: false,
      unclearReason:
        'Part of the spelled name was unclear ("' +
        sanitized +
        '") — edit manually or repeat spelling before confirming.',
      rawTranscript: sanitized,
    };
  }

  return {
    spelledText,
    letters: lettersOnly,
    isClear: true,
    unclearReason: null,
    rawTranscript: sanitized,
  };
}

function addTouchedField(list: PatientDraftFieldKey[], key: PatientDraftFieldKey): void {
  if (!list.includes(key)) {
    list.push(key);
  }
}

const ACRONYM_OR_UNIT_NORMALIZATION = new Map<string, string>([
  ['iv', 'IV'],
  ['im', 'IM'],
  ['io', 'IO'],
  ['sc', 'SC'],
  ['sl', 'SL'],
  ['po', 'PO'],
  ['prn', 'PRN'],
  ['cpr', 'CPR'],
  ['aed', 'AED'],
  ['ecg', 'ECG'],
  ['ekg', 'EKG'],
  ['bvm', 'BVM'],
  ['gcs', 'GCS'],
  ['avpu', 'AVPU'],
  ['spo2', 'SpO2'],
  ['bp', 'BP'],
  ['hr', 'HR'],
  ['rr', 'RR'],
  ['ed', 'ED'],
  ['txa', 'TXA'],
  ['d50', 'D50'],
  ['o2', 'O2'],
  ['nacl', 'NaCl'],
  ['ns', 'NS'],
  ['rl', 'RL'],
  ['sob', 'SOB'],
  ['acs', 'ACS'],
  ['mi', 'MI'],
  ['stemi', 'STEMI'],
  ['cva', 'CVA'],
  ['mvc', 'MVC'],
  ['ent', 'ENT'],
  ['cns', 'CNS'],
  ['am', 'AM'],
  ['pm', 'PM'],
  ['mg', 'mg'],
  ['mcg', 'mcg'],
  ['ml', 'ml'],
  ['kg', 'kg'],
  ['kgs', 'kgs'],
  ['cc', 'cc'],
  ['i-gel', 'i-Gel'],
  ['igel', 'i-Gel'],
  ['l/min', 'L/min'],
  ['lpm', 'L/min'],
]);

function hasErraticWordCasing(word: string): boolean {
  const letters = word.replace(/[^a-zA-Z]/g, '');
  if (letters.length <= 1) return false;
  const upperCount = (letters.match(/[A-Z]/g) || []).length;
  const lowerCount = (letters.match(/[a-z]/g) || []).length;
  // All-caps multi-letter non-acronym (e.g. "TABLET") or weird mid-word mix ("dolO", "fEVEr", "deTAILs")
  if (upperCount === letters.length && letters.length >= 2) return true;
  if (upperCount >= 1 && lowerCount >= 1) {
    // Allow clean TitleCase ("Crystal"), valid "McDonald"/"O'Connor"
    if (/^[A-Z][a-z]+$/.test(letters)) return false;
    if (/^(?:Mc|Mac)[A-Z][a-z]+$/.test(letters)) return false;
    if (/^[A-Z]'[A-Z][a-z]+$/.test(word)) return false;
    return true;
  }
  return false;
}

function normalizeDisplayWordToken(
  token: string,
  options?: { capitalizeSentenceStart?: boolean; properDrugWords?: Set<string> }
): string {
  const match = /^([^a-zA-Z0-9]*)(.+?)([^a-zA-Z0-9]*)$/.exec(token);
  if (!match) return token;
  const [, prefix, core, suffix] = match;
  const lower = core.toLowerCase();

  const fixedAcronym = ACRONYM_OR_UNIT_NORMALIZATION.get(lower);
  if (fixedAcronym) {
    return `${prefix}${fixedAcronym}${suffix}`;
  }

  let out = core;
  if (hasErraticWordCasing(core)) {
    out = lower;
  }

  if (options?.properDrugWords?.has(lower)) {
    out = out.charAt(0).toUpperCase() + out.slice(1).toLowerCase();
  } else if (options?.capitalizeSentenceStart && /[a-zA-Z]/.test(out)) {
    out = out.replace(/[a-zA-Z]/, (c) => c.toUpperCase());
  }

  return `${prefix}${out}${suffix}`;
}

export function formatPatientDisplayName(
  rawName: string,
  options?: { wasSpelled?: boolean }
): string {
  const trimmed = rawName.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  if (options?.wasSpelled) return trimmed;
  return trimmed
    .split(' ')
    .map((part) => {
      const m = /^([^a-zA-Z]*)(.+?)([^a-zA-Z]*)$/.exec(part);
      if (!m) return part;
      const [, pre, core, post] = m;
      if (!/[a-zA-Z]/.test(core)) return part;
      if (!hasErraticWordCasing(core) && /^[A-Z]/.test(core)) {
        return part;
      }
      const normalized = core.charAt(0).toUpperCase() + core.slice(1).toLowerCase();
      return `${pre}${normalized}${post}`;
    })
    .join(' ');
}

export function formatClinicalSentenceCase(text: string): string {
  const cleaned = text
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,:;?!])/g, '$1')
    .trim();
  if (!cleaned) return '';

  const tokens = cleaned.split(' ');
  let startOfSentence = true;
  const formatted = tokens.map((tok) => {
    const out = normalizeDisplayWordToken(tok, {
      capitalizeSentenceStart: startOfSentence,
    });
    startOfSentence = /[.!?]$/.test(tok);
    return out;
  });

  return formatted.join(' ');
}

export function formatTreatmentTextForDisplay(
  rawTreatmentText: string,
  extracted?: Pick<ExtractedRecord, 'drug' | 'brandSpoken' | 'items'>,
  options?: { ensurePeriod?: boolean }
): string {
  let cleaned = splitGluedMedicationTokens(
    stripVerifiedNonSpeechTags(rawTreatmentText || '')
      .replace(/^\s*\]+\s*/, '')
      .replace(/\s*\[+\s*$/, '')
      .replace(/\s+/g, ' ')
      .replace(/\s+([.,:;?!])/g, '$1')
      .trim()
  );
  if (!cleaned) return '';

  // Apply confident context-aware medication brand/generic repairs in display only
  // (raw ASR text remains untouched separately for audit/diagnostics).
  const initialMatches = findAllIndianDrugMatches(cleaned);
  const fuzzyReplacements = initialMatches
    .filter((dm) => dm.isFuzzyMatch && (dm.brandSpoken || dm.entry.generic))
    .sort((a, b) => b.start - a.start);
  for (const dm of fuzzyReplacements) {
    const replacement = dm.brandSpoken || dm.entry.generic;
    cleaned = `${cleaned.slice(0, dm.start)}${replacement}${cleaned.slice(dm.end)}`;
  }

  const properDrugWords = new Set<string>();
  const collectDrugWords = (val?: string | null) => {
    if (!val) return;
    for (const part of val.toLowerCase().split(/[\s+/()-]+/)) {
      if (part.length >= 2 && !/^\d+$/.test(part)) {
        properDrugWords.add(part);
      }
    }
  };
  collectDrugWords(extracted?.drug);
  collectDrugWords(extracted?.brandSpoken);
  for (const item of extracted?.items || []) {
    collectDrugWords(item.drug);
    collectDrugWords(item.brandSpoken);
  }
  for (const dm of findAllIndianDrugMatches(cleaned)) {
    collectDrugWords(dm.matchedSurfaceText);
    collectDrugWords(dm.entry.generic);
  }

  const parts = cleaned.split(/(\s+)/);
  let startOfSentence = true;
  const rebuilt = parts
    .map((part) => {
      if (/^\s+$/.test(part)) return ' ';
      const next = normalizeDisplayWordToken(part, {
        capitalizeSentenceStart: startOfSentence,
        properDrugWords,
      });
      const endsWithAbbrev = /^(?:a\.m|p\.m|i\.v|i\.m|e\.g|i\.e)\.?$/i.test(part);
      startOfSentence = !endsWithAbbrev && /[.!?]$/.test(part);
      return next;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,:;?!])/g, '$1')
    .replace(/^a\s+(\d{1,2}:\d{2}\s*(?:a\.?m\.?|p\.?m\.?))/i, 'At $1')
    .trim();

  if (options?.ensurePeriod && rebuilt) {
    const strippedTrailComma = rebuilt.replace(/[,;:\s]+$/, '').trim();
    if (strippedTrailComma && !/[.!?]$/.test(strippedTrailComma)) {
      return `${strippedTrailComma}.`;
    }
    return strippedTrailComma;
  }
  return rebuilt;
}

export function buildFormattedPatientDisplay(
  draft: DraftPatientDetailsState,
  fallbackSectionText: string
): { bodyText: string; highlightSpans: PatientHighlightSpan[] } {
  const touched = new Set<PatientDraftFieldKey>(draft.touchedFields);
  const parts: string[] = [];
  const spans: PatientHighlightSpan[] = [];
  let offset = 0;

  const appendSegment = (
    prefix: string,
    highlightVal: string,
    suffix: string,
    highlight?: { field: PatientHighlightSpan['field']; tag: PatientHighlightSpan['tag'] }
  ) => {
    const piece = `${prefix}${highlightVal}${suffix}`;
    if (parts.length > 0) offset += 1; // joining space
    if (highlight && highlightVal) {
      const valStart = offset + prefix.length;
      spans.push({
        field: highlight.field,
        tag: highlight.tag,
        text: highlightVal,
        start: valStart,
        end: valStart + highlightVal.length,
      });
    }
    parts.push(piece);
    offset += piece.length;
  };

  if (
    draft.identificationStatus === 'Unidentified' &&
    touched.has('identificationStatus') &&
    !touched.has('fullName')
  ) {
    appendSegment('Identification: ', 'Unidentified', '.');
  } else if (touched.has('fullName') && draft.fullName.trim()) {
    const dispName = formatPatientDisplayName(draft.fullName, {
      wasSpelled: draft.nameWasSpelled,
    });
    appendSegment('Name: ', dispName, '.', { field: 'fullName', tag: 'PATIENT_NAME' });
  }

  if (touched.has('age') && draft.age !== null) {
    const ageVal = draft.ageUnit === 'months' ? `${draft.age} months` : `${draft.age}`;
    appendSegment('Age: ', ageVal, '.', { field: 'age', tag: 'PATIENT_AGE' });
  }

  if (touched.has('weightKg') && draft.weightKg !== null) {
    appendSegment('Weight: ', `${draft.weightKg} kg`, '.', {
      field: 'weightKg',
      tag: 'PATIENT_WEIGHT',
    });
  }

  if (touched.has('gender') && draft.gender) {
    appendSegment('Sex: ', draft.gender, '.', { field: 'gender', tag: 'PATIENT_GENDER' });
  }

  if (touched.has('consciousnessLevel') && draft.consciousnessLevel) {
    appendSegment('Consciousness: ', draft.consciousnessLevel, '.');
  }

  if (touched.has('chiefComplaint') && draft.chiefComplaint.trim()) {
    const formattedComplaint =
      /^unknown$/i.test(draft.chiefComplaint.trim())
        ? 'Unknown'
        : formatClinicalSentenceCase(draft.chiefComplaint.trim());
    appendSegment('Chief complaint: ', formattedComplaint, '.', {
      field: 'chiefComplaint',
      tag: 'PATIENT_COMPLAINT',
    });
  }

  if (touched.has('knownAllergies') && draft.knownAllergies.trim()) {
    const formattedAllergy =
      /^unknown$/i.test(draft.knownAllergies.trim())
        ? 'Unknown'
        : formatClinicalSentenceCase(draft.knownAllergies.trim());
    appendSegment('Known allergies: ', formattedAllergy, '.');
  }

  if (parts.length === 0) {
    return {
      bodyText: formatClinicalSentenceCase(fallbackSectionText),
      highlightSpans: [],
    };
  }

  return {
    bodyText: parts.join(' '),
    highlightSpans: spans,
  };
}

const NAME_STOP_LOOKAHEAD =
  '(?=\\s*(?:,|;|\\.|\\n|\\b(?:age|aged|ge|weight|wt|weighing|male|female|sex|gender|chief\\s+(?:complaint|colaint|complint|complent|compaint)|complaint|colaint|complint|complent|compaint|complaining|complains|presenting|avpu|conscious(?:ness)?|unresponsive|alert|confused|allerg(?:y|ies|ic)|emergency|notes?|unidentified)\\b|$))';

/**
 * Extracts explicitly spoken patient fields without calling medical dictionaries,
 * transliteration, or spelling correction. Unmapped phrases remain flagged in `unclearReason`.
 */
export function extractPatientDetailsDraft(patientSectionText: string): DraftPatientDetailsState {
  const cleanedSection = stripVerifiedNonSpeechTags(patientSectionText || '').trim();
  const draft: DraftPatientDetailsState = {
    active: true,
    fullName: '',
    identificationStatus: 'Unidentified',
    age: null,
    ageUnit: 'years',
    weightKg: null,
    gender: '',
    chiefComplaint: '',
    emergencyType: '',
    knownAllergies: '',
    consciousnessLevel: '',
    paramedicAssessmentNotes: '',
    touchedFields: [],
    nameVerified: false,
    nameWasSpelled: false,
    nameLetters: [],
    spellingUnclear: false,
    unclearReason: null,
    sourceText: cleanedSection,
    highlightSpans: [],
    unmatchedHighlightFields: [],
  };

  if (!cleanedSection) {
    draft.unclearReason =
      'Patient details section was empty — repeat Patient details or edit fields on screen.';
    return draft;
  }

  const highlightSpans: PatientHighlightSpan[] = [];
  const pushHighlightSpan = (
    field: PatientHighlightSpan['field'],
    tag: PatientHighlightSpan['tag'],
    start: number,
    length: number
  ) => {
    if (length <= 0 || start < 0 || start + length > cleanedSection.length) return;
    let rawSlice = cleanedSection.slice(start, start + length);
    const trimmedRight = rawSlice.replace(/\s+$/, '');
    if (!trimmedRight) return;
    highlightSpans.push({
      field,
      tag,
      text: trimmedRight,
      start,
      end: start + trimmedRight.length,
    });
  };

  // Track character spans consumed by recognized field patterns so stray/ambiguous tokens
  // cannot be silently dropped or guessed into the wrong field.
  const consumed = new Array<boolean>(cleanedSection.length).fill(false);
  const markSpan = (start: number, length: number) => {
    for (let i = Math.max(0, start); i < Math.min(cleanedSection.length, start + length); i += 1) {
      consumed[i] = true;
    }
  };

  // 1. Identity / Name (strictly verbatim input span; English demo ranker applied only to name value)
  const explicitUnknownIdRe =
    /\b(?:unidentified(?:\s+(?:patient|male|female))?|(?:patient\s+)?(?:name|nam)\s*(?:is|:|=|-)?\s*(?:unknown|unidentified|not\s+known|unavailable))\b/gi;
  let uMatch: RegExpExecArray | null;
  while ((uMatch = explicitUnknownIdRe.exec(cleanedSection)) !== null) {
    markSpan(uMatch.index, uMatch[0].length);
    draft.fullName = '';
    draft.identificationStatus = 'Unidentified';
    addTouchedField(draft.touchedFields, 'identificationStatus');
    if (/\bmale\b/i.test(uMatch[0])) {
      draft.gender = 'Male';
      addTouchedField(draft.touchedFields, 'gender');
    } else if (/\bfemale\b/i.test(uMatch[0])) {
      draft.gender = 'Female';
      addTouchedField(draft.touchedFields, 'gender');
    }
  }

  if (!draft.touchedFields.includes('identificationStatus')) {
    const nameRe = new RegExp(
      `\\b(?:patient\\s+)?(?:named?|nam)(?:'s)?[\\s,;:=\\-]*(?:is[\\s,:]+)?(.+?)${NAME_STOP_LOOKAHEAD}`,
      'gi'
    );
    const nMatch = nameRe.exec(cleanedSection);
    if (nMatch) {
      const verbatimName = nMatch[1].replace(
        /^[\s,;:.!?\-="']+|[\s,;:.!?\-="']+$/g,
        ''
      );
      markSpan(nMatch.index, nMatch[0].length);
      if (
        !verbatimName ||
        /^(?:unknown|unidentified|not\s+known|unavailable|unclear)$/i.test(verbatimName)
      ) {
        draft.identificationStatus = 'Unidentified';
        addTouchedField(draft.touchedFields, 'identificationStatus');
      } else {
        const nameRes = resolveEnglishDemoPatientName(verbatimName);
        draft.recognizedName = nameRes.recognizedName;
        draft.fullName = nameRes.proposedName;
        draft.nameCorrected = nameRes.corrected;
        draft.nameUncertain = nameRes.uncertain;
        draft.nameUncertaintyReason = nameRes.reason;
        draft.identificationStatus = 'Identified';
        draft.nameVerified = !nameRes.uncertain;
        addTouchedField(draft.touchedFields, 'fullName');
        addTouchedField(draft.touchedFields, 'identificationStatus');
        const nameLocalIdx = nMatch[0].indexOf(verbatimName);
        if (nameLocalIdx >= 0) {
          pushHighlightSpan(
            'fullName',
            'PATIENT_NAME',
            nMatch.index + nameLocalIdx,
            verbatimName.length
          );
        }
      }
    } else if (/\b(?:patient\s+)?(?:name|nam)\b/i.test(cleanedSection)) {
      const bareNameMatch = /\b(?:patient\s+)?(?:name|nam)\b/i.exec(cleanedSection);
      if (bareNameMatch) markSpan(bareNameMatch.index, bareNameMatch[0].length);
      draft.unclearReason =
        'Patient name was unclear — recognized fields are kept; edit name on screen if needed.';
    }
  }

  // 2. Age ("age 34", "34 years old", "age 8 months", "age unknown")
  const ageUnknownRe = /\bage(?:d)?\s*(?:is|:|=)?\s*(?:unknown|not\s+known|unavailable)\b/gi;
  let auMatch: RegExpExecArray | null;
  while ((auMatch = ageUnknownRe.exec(cleanedSection)) !== null) {
    markSpan(auMatch.index, auMatch[0].length);
    draft.age = null;
    addTouchedField(draft.touchedFields, 'age');
  }

  const ageRe =
    /\b(?:(?:patient\s+)?(?:age(?:d)?|ag|ge)\s*(?:is|:|=)?\s*(\d+(?:\.\d+)?|[a-z]+(?:\s+[a-z]+)?)\s*(years?|yrs?|y\/o|yo|months?|mos?)?|(\d+(?:\.\d+)?|[a-z]+(?:\s+[a-z]+)?)\s*(years?\s*old|yrs?\s*old|y\/o|months?\s*old))\b/gi;
  let aMatch: RegExpExecArray | null;
  while ((aMatch = ageRe.exec(cleanedSection)) !== null) {
    if (consumed.slice(aMatch.index, aMatch.index + aMatch[0].length).some(Boolean)) continue;
    const trailingAfterMatch = cleanedSection.slice(aMatch.index + aMatch[0].length).trimStart();
    if (/^(?:kg|kgs|kilos?|kilograms?|lbs?|pounds?|mg|mcg|ml|g|l\/min)\b/i.test(trailingAfterMatch)) {
      continue;
    }
    const rawNum = aMatch[1] || aMatch[3] || '';
    const rawUnit = (aMatch[2] || aMatch[4] || '').toLowerCase();
    const parsedNum = parseSpokenIntegerOrNumber(rawNum);
    const isMonths = /^m/i.test(rawUnit);
    if (
      parsedNum !== null &&
      parsedNum >= 0 &&
      ((isMonths && parsedNum <= 1560) || (!isMonths && parsedNum <= 130))
    ) {
      markSpan(aMatch.index, aMatch[0].length);
      draft.age = Math.round(parsedNum);
      draft.ageUnit = isMonths ? 'months' : 'years';
      addTouchedField(draft.touchedFields, 'age');
      pushHighlightSpan('age', 'PATIENT_AGE', aMatch.index, aMatch[0].length);
    } else if (/^age/i.test(aMatch[0]) && !draft.unclearReason) {
      draft.unclearReason =
        'Age value in Patient details was unclear — repeat Patient details or enter age manually.';
    }
  }

  // 3. Weight ("weight 72 kilograms", "72 kg", "weight unknown")
  const weightUnknownRe = /\b(?:weight|wt)\s*(?:is|:|=)?\s*(?:unknown|not\s+known|unavailable)\b/gi;
  let wuMatch: RegExpExecArray | null;
  while ((wuMatch = weightUnknownRe.exec(cleanedSection)) !== null) {
    markSpan(wuMatch.index, wuMatch[0].length);
    draft.weightKg = null;
    addTouchedField(draft.touchedFields, 'weightKg');
  }

  const weightRe =
    /\b(?:(?:weight|weighing|weighs|wt)\s*(?:is|of|:|=)?\s*(\d+(?:\.\d+)?|[a-z]+(?:\s+[a-z]+)?)\s*(kg|kgs|kilos?|kilograms?|kilogrammes?|lbs?|pounds?)?|(\d+(?:\.\d+)?)\s*(kg|kgs|kilos?|kilograms?|kilogrammes?)|wait\s*(?:is|of|:|=)?\s*(\d+(?:\.\d+)?)\s*(kg|kgs|kilos?|kilograms?|kilogrammes?|lbs?|pounds?))\b/gi;
  let wMatch: RegExpExecArray | null;
  while ((wMatch = weightRe.exec(cleanedSection)) !== null) {
    if (consumed.slice(wMatch.index, wMatch.index + wMatch[0].length).some(Boolean)) continue;
    const rawNum = wMatch[1] || wMatch[3] || wMatch[5] || '';
    const rawUnit = (wMatch[2] || wMatch[4] || wMatch[6] || 'kg').toLowerCase();
    const parsedNum = parseSpokenIntegerOrNumber(rawNum);
    if (parsedNum !== null && parsedNum > 0) {
      const kg = /^(?:lb|lbs|pound)/i.test(rawUnit)
        ? Math.round(parsedNum * 0.45359237 * 10) / 10
        : Math.round(parsedNum * 10) / 10;
      if (kg > 0 && kg <= 400) {
        markSpan(wMatch.index, wMatch[0].length);
        draft.weightKg = kg;
        addTouchedField(draft.touchedFields, 'weightKg');
        pushHighlightSpan('weightKg', 'PATIENT_WEIGHT', wMatch.index, wMatch[0].length);
      } else if (!draft.unclearReason) {
        draft.unclearReason =
          'Weight value in Patient details was unclear — repeat Patient details or enter weight in kg manually.';
      }
    } else if (/^w/i.test(wMatch[0]) && !draft.unclearReason) {
      draft.unclearReason =
        'Weight value in Patient details was unclear — repeat Patient details or enter weight manually.';
    }
  }

  // 4. Sex / Gender (exact existing enum values only; never infer from name or voice)
  const genderRe =
    /\b(?:(?:sex|gender)\s*(?:is|:|=)?\s*)?(male|female|other|non[\s-]*binary|man|woman)\b|\b(?:sex|gender)\s*(?:is|:|=)?\s*(unknown)\b/gi;
  let gMatch: RegExpExecArray | null;
  while ((gMatch = genderRe.exec(cleanedSection)) !== null) {
    if (consumed.slice(gMatch.index, gMatch.index + gMatch[0].length).some(Boolean)) continue;
    const token = (gMatch[1] || gMatch[2] || '').toLowerCase();
    markSpan(gMatch.index, gMatch[0].length);
    if (token === 'male' || token === 'man') draft.gender = 'Male';
    else if (token === 'female' || token === 'woman') draft.gender = 'Female';
    else if (token === 'unknown') draft.gender = 'Unknown';
    else draft.gender = 'Other';
    addTouchedField(draft.touchedFields, 'gender');
    pushHighlightSpan('gender', 'PATIENT_GENDER', gMatch.index, gMatch[0].length);
  }

  // 5. Chief Complaint (explicit complaint labels + unambiguous "complaining of" / ASR "colaint" in patient context)
  const ccStop =
    '(?=\\s*(?:,|;|\\.|\\n|\\b(?:age|aged|ge|weight|wt|wait\\s+\\d|male|female|sex|gender|avpu|conscious(?:ness)?|unresponsive|alert|confused|allerg(?:y|ies|ic)|emergency|notes?|patient\\s+(?:name|named?)|name)\\b|$))';
  const ccRe = new RegExp(
    `\\b(?:chief\\s+(?:complaint|colaint|complint|complent|compaint)|(?:complaint|colaint|complint|complent|compaint)|complains?\\s+(?:of|about)|complaining\\s+(?:of|about)|presenting\\s+with)\\s*(?:is|of|as|:|=|-)?\\s*(.+?)${ccStop}`,
    'gi'
  );
  let ccMatch: RegExpExecArray | null;
  while ((ccMatch = ccRe.exec(cleanedSection)) !== null) {
    if (consumed.slice(ccMatch.index, ccMatch.index + ccMatch[0].length).some(Boolean)) continue;
    const rawVal = ccMatch[1].replace(/^[\s:=-]+|[\s,;:.!?]+$/g, '');
    if (rawVal) {
      markSpan(ccMatch.index, ccMatch[0].length);
      draft.chiefComplaint = /^unknown$/i.test(rawVal)
        ? 'Unknown'
        : formatClinicalSentenceCase(rawVal);
      addTouchedField(draft.touchedFields, 'chiefComplaint');
      const valLocalIdx = ccMatch[0].indexOf(rawVal);
      if (valLocalIdx >= 0) {
        pushHighlightSpan(
          'chiefComplaint',
          'PATIENT_COMPLAINT',
          ccMatch.index + valLocalIdx,
          rawVal.length
        );
      } else {
        pushHighlightSpan(
          'chiefComplaint',
          'PATIENT_COMPLAINT',
          ccMatch.index,
          ccMatch[0].length
        );
      }
    }
  }

  // 6. Known Allergies (never convert "unknown" into "none")
  const allStop =
    '(?=\\s*(?:,|;|\\.|\\n|\\b(?:age|aged|ge|weight|wt|male|female|sex|gender|avpu|conscious(?:ness)?|unresponsive|alert|confused|chief\\s+(?:complaint|colaint|complint|complent|compaint)|complaint|colaint|complint|complent|compaint|complaining|complains|emergency|notes?)\\b|$))';
  const allRe = new RegExp(
    `\\b(?:known\\s+allerg(?:y|ies)|allerg(?:y|ies)|allergic\\s+to)\\s*(?:is|are|:|=|-)?\\s*(.+?)${allStop}`,
    'gi'
  );
  let alMatch: RegExpExecArray | null;
  while ((alMatch = allRe.exec(cleanedSection)) !== null) {
    if (consumed.slice(alMatch.index, alMatch.index + alMatch[0].length).some(Boolean)) continue;
    const val = alMatch[1].replace(/^[\s:=-]+|[\s,;:.!?]+$/g, '');
    if (val) {
      markSpan(alMatch.index, alMatch[0].length);
      draft.knownAllergies = /^unknown$/i.test(val) ? 'Unknown' : val;
      addTouchedField(draft.touchedFields, 'knownAllergies');
    }
  }

  // 7. Consciousness / AVPU (runs after complaint/allergies so "chest pain" isn't hijacked)
  const avpuRe =
    /\b(?:avpu|consciousness(?:\s+level)?|conscious)\s*(?:is|:|=)?\s*(alert|voice|pain|unresponsive|confused|unknown)\b|\b(unresponsive|alert|confused)\b/gi;
  let avMatch: RegExpExecArray | null;
  while ((avMatch = avpuRe.exec(cleanedSection)) !== null) {
    if (consumed.slice(avMatch.index, avMatch.index + avMatch[0].length).some(Boolean)) continue;
    const tok = (avMatch[1] || avMatch[2] || '').toLowerCase();
    markSpan(avMatch.index, avMatch[0].length);
    const map: Record<string, DraftPatientDetailsState['consciousnessLevel']> = {
      alert: 'Alert',
      voice: 'Voice',
      pain: 'Pain',
      unresponsive: 'Unresponsive',
      confused: 'Confused',
      unknown: 'Unknown',
    };
    draft.consciousnessLevel = map[tok] || '';
    addTouchedField(draft.touchedFields, 'consciousnessLevel');
  }

  // 8. Unlabelled clinical symptom recovery inside Patient details (e.g. "Male, alert, chest pain.")
  if (!draft.touchedFields.includes('chiefComplaint')) {
    const symptomCueRe =
      /\b(?:pain|ache|fever|cough|breath(?:ing)?|dyspnea|shortness\s+of\s+breath|wheez(?:ing|e)|dizz(?:y|iness)|syncope|faint(?:ed|ing)?|nausea|vomit(?:ing|ed)?|diarrhea|bleed(?:ing)?|hemorrhage|trauma|fracture|burn(?:s|t)?|weakness|numbness|seizure(?:s)?|palpitations?|swelling|rash|chills|injur(?:y|ies)|fall|choking|hypoglycemia|overdose|poisoning|stroke|anaphylaxis)\b/i;

    let idx = 0;
    while (idx < cleanedSection.length) {
      if (consumed[idx]) {
        idx += 1;
        continue;
      }
      let endIdx = idx;
      while (endIdx < cleanedSection.length && !consumed[endIdx]) {
        const ch = cleanedSection[endIdx];
        if (ch === ',' || ch === ';' || ch === '.' || ch === '\n') break;
        endIdx += 1;
      }
      const rawChunk = cleanedSection.slice(idx, endIdx);
      const trimmedChunk = rawChunk
        .replace(/^[\s,:;.!?-]+|[\s,:;.!?-]+$/g, '')
        .replace(/^(?:has|having|with|and|patient\s+has|complains\s+of)\s+/i, '')
        .trim();

      if (trimmedChunk && symptomCueRe.test(trimmedChunk)) {
        const localStart = rawChunk.toLowerCase().indexOf(trimmedChunk.toLowerCase());
        const absStart = idx + Math.max(0, localStart);
        markSpan(absStart, trimmedChunk.length);
        draft.chiefComplaint = formatClinicalSentenceCase(trimmedChunk);
        addTouchedField(draft.touchedFields, 'chiefComplaint');
        pushHighlightSpan(
          'chiefComplaint',
          'PATIENT_COMPLAINT',
          absStart,
          trimmedChunk.length
        );
        break;
      }
      idx = Math.max(idx + 1, endIdx + 1);
    }
  }

  // Keep recognized patient fields usable even if stray noise/garbled words sit beside them;
  // flag only genuinely unparsed sections or numeric leftovers without triggering repeat-section nags.
  if (!draft.unclearReason) {
    if (draft.touchedFields.length === 0) {
      draft.unclearReason =
        'No patient fields were recognized in Patient details — edit fields on screen or repeat cleanly.';
    } else {
      let residue = '';
      for (let i = 0; i < cleanedSection.length; i += 1) {
        residue += consumed[i] ? ' ' : cleanedSection[i];
      }
      const leftovers = residue
        .replace(/[[\](),;:.!?-]+/g, ' ')
        .replace(
          /\b(?:patient|pa\s*tient|paitent|details?|de+\s*ta+\s*i*\s*l+s?|info(?:rmation)?|particulars?|profile|is|was|were|are|has|have|had|he|she|they|her|his|their|the|an?|of|in|on|with|and|or|for|years?|yrs?|old)\b/gi,
          ' '
        )
        .replace(/\s+/g, ' ')
        .trim();
      if (leftovers.length > 0 && /\d/.test(leftovers)) {
        draft.unclearReason = `Unassigned numeric value ("${leftovers}") in Patient details — check or enter it manually.`;
      }
    }
  }

  draft.highlightSpans = highlightSpans;
  return draft;
}

const BARE_TRAILING_MARKER_RE = new RegExp(
  `(?:\\[\\s*)?\\b${MULTI_WORD_SECTION_GROUP}\\b(?:\\s*\\])?\\s*[.:;,-]*\\s*$|\\b${COLON_HEADER_SECTION_GROUP}\\s*(?:\\]\\s*)?$`,
  'gi'
);

const RECOVERABLE_PATIENT_LEAD_RE =
  /^(?:(?:patient\s+)?(?:named?|nam)\b|age(?:d)?\b|weight\b|wt\b|male\b|female\b|sex\b|gender\b|avpu\b|unresponsive\b|chief\s+(?:complaint|colaint|complint|complent|compaint)\b|complaint\b|colaint\b|complaining\b|complains\b|known\s+allerg(?:y|ies)\b)/i;

const GARBLED_BRACKET_PREFIX_RE = /^(?:\[\s*)?[^[\]\n]{2,44}?\]\s*(?=[a-zA-Z])/i;

function stripGarbledBracketPrefixForPatientLead(text: string): string {
  const trimmed = text.trim();
  const match = GARBLED_BRACKET_PREFIX_RE.exec(trimmed);
  if (!match) return trimmed;
  const candidateTail = trimmed.slice(match[0].length).trim();
  if (RECOVERABLE_PATIENT_LEAD_RE.test(candidateTail)) {
    return candidateTail;
  }
  return trimmed;
}

function classifyLeadingPatientSegment(rawLeadingText: string): {
  patientText: string;
  draft: DraftPatientDetailsState;
} | null {
  const stripped = stripGarbledBracketPrefixForPatientLead(rawLeadingText)
    .replace(/[,;:.!?\s]+$/g, '')
    .trim();
  if (!stripped) return null;

  const candidate = extractPatientDetailsDraft(stripped);
  const explicitFieldCount = candidate.touchedFields.filter(
    (f) => f !== 'identificationStatus'
  ).length;
  const hasStrongLead = RECOVERABLE_PATIENT_LEAD_RE.test(stripped);
  if (
    explicitFieldCount === 0 ||
    (!hasStrongLead && explicitFieldCount < 2)
  ) {
    return null;
  }
  return {
    patientText: stripped,
    draft: candidate,
  };
}

const SECTION_HEADER_TARGETS: Array<{ key: string; kind: 'patient' | 'medication' }> = [
  { key: 'patientinfo', kind: 'patient' },
  { key: 'patientinformation', kind: 'patient' },
  { key: 'patientdetails', kind: 'patient' },
  { key: 'patientparticulars', kind: 'patient' },
  { key: 'patientprofile', kind: 'patient' },
  { key: 'treatmentinfo', kind: 'medication' },
  { key: 'treatmentinformation', kind: 'medication' },
  { key: 'treatmentdetails', kind: 'medication' },
  { key: 'treatmentgiven', kind: 'medication' },
  { key: 'medicationinfo', kind: 'medication' },
  { key: 'medicationinformation', kind: 'medication' },
  { key: 'medicationdetails', kind: 'medication' },
  { key: 'medicationsdetails', kind: 'medication' },
  { key: 'medicationgiven', kind: 'medication' },
  { key: 'medicationsgiven', kind: 'medication' },
];

function boundedMarkerEditDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 6) return 99;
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

function classifyCorruptedSectionHeaderCandidate(rawPhrase: string): 'patient' | 'medication' | null {
  const compact = rawPhrase.toLowerCase().replace(/[^a-z]/g, '');
  if (compact.length < 8 || compact.length > 32) return null;
  if (/^(?:patient|treatment|medication)(?:info|details)$/.test(compact)) {
    return compact.startsWith('p') ? 'patient' : 'medication';
  }
  // Require a recognizable marker lead or tail syllable so unrelated clinical brackets stay untouched
  const hasMarkerCue =
    /(?:pat|pait|med|treat|trtmnt|info|detail|dtl|given|profile|partic)/i.test(compact);
  if (!hasMarkerCue) return null;

  let bestPatient = 0;
  let bestMed = 0;
  for (const target of SECTION_HEADER_TARGETS) {
    const dist = boundedMarkerEditDistance(compact, target.key);
    const sim = 1 - dist / Math.max(compact.length, target.key.length);
    if (target.kind === 'patient' && sim > bestPatient) bestPatient = sim;
    if (target.kind === 'medication' && sim > bestMed) bestMed = sim;
  }
  const topSim = Math.max(bestPatient, bestMed);
  const topKind: 'patient' | 'medication' = bestPatient >= bestMed ? 'patient' : 'medication';
  const oppSim = topKind === 'patient' ? bestMed : bestPatient;
  if (topSim >= 0.72 && topSim - oppSim >= 0.14) {
    return topKind;
  }
  return null;
}

function findUnmarkedPatientTreatmentSplit(
  text: string,
  options?: { requireStartLead?: boolean }
): {
  patientText: string;
  treatmentText: string;
  draft: DraftPatientDetailsState;
} | null {
  const requireStartLead = options?.requireStartLead ?? true;
  const cleanCandidate = stripGarbledBracketPrefixForPatientLead(text);
  if (requireStartLead && !RECOVERABLE_PATIENT_LEAD_RE.test(cleanCandidate)) {
    return null;
  }

  // Scan sentence/clause boundaries for a clear shift into administered treatment/medication.
  const boundaryRe = /(?:^|[.;!\n]\s+|,\s+)/g;
  let bm: RegExpExecArray | null;
  const medVerbRe =
    /^(?:gave|given|administer(?:ed|ing)?|inject(?:ed)?|infus(?:ed|ing)?|push(?:ed)?|deliver(?:ed)?|started|nebuli[sz](?:ed|ing)?|applied|placed|performed)\b/i;
  const leadingTimeRe =
    /^(?:(?:at|a)\s+\d{1,2}:\d{2}(?:\s*(?:a\.?m\.?|p\.?m\.?))?|\d{1,2}:\d{2}\s*(?:a\.?m\.?|p\.?m\.?)|just\s+now|right\s+now|\d+\s+min(?:ute)?s?\s+ago)\b/i;

  while ((bm = boundaryRe.exec(cleanCandidate)) !== null) {
    const tailStart = bm.index + bm[0].length;
    if (tailStart === 0) continue;
    const prefix = cleanCandidate.slice(0, tailStart).replace(/[,;:\s]+$/, '').trim();
    const rawTail = cleanCandidate.slice(tailStart).trim();
    if (!prefix || !rawTail) continue;

    // Strip a short unparsed garbled bracket header sitting right at the split boundary
    // (e.g. "[MEDlicCATIONDETAILs] A 12:37 p.m., gave a tablet of Dolo 650...")
    let effectiveTail = rawTail;
    const bracketLeadMatch = /^\[([^[\]\n]{3,42})\]\s*(.+)$/.exec(rawTail);
    if (bracketLeadMatch && !/\d/.test(bracketLeadMatch[1])) {
      effectiveTail = bracketLeadMatch[2].trim();
    }

    // Never split mid-allergy or mid-complaint clause inside the same sentence
    const endsSentence = /[.;!\n]\s*$/.test(bm[0]);
    if (!endsSentence && /\b(?:allerg(?:y|ies|ic)|complaint|complaining)\b/i.test(prefix.slice(-36))) {
      continue;
    }

    const tailHasVerb = medVerbRe.test(effectiveTail);
    const tailStartsTimeWithAction =
      leadingTimeRe.test(effectiveTail) &&
      (/\b(?:gave|given|administer(?:ed|ing)?|inject(?:ed)?|infus(?:ed|ing)?|push(?:ed)?|started|tablet|capsules?|iv|im|mg|mcg|ml|l\/min)\b/i.test(
        effectiveTail
      ) ||
        Boolean(normalizeDrugName(effectiveTail)) ||
        Boolean(matchIndianDrugDictionary(effectiveTail)) ||
        Boolean(normalizeProcedureName(effectiveTail)));

    const tailHasDrugOrProc =
      Boolean(normalizeDrugName(effectiveTail)) ||
      Boolean(matchIndianDrugDictionary(effectiveTail)) ||
      Boolean(normalizeProcedureName(effectiveTail));

    if (!tailStartsTimeWithAction && !tailHasVerb && !(endsSentence && tailHasDrugOrProc)) {
      continue;
    }
    if (
      tailHasVerb &&
      !tailHasDrugOrProc &&
      !/\b\d+(?:\.\d+)?\s*(?:mg|mcg|ml|g|l\/min)\b/i.test(effectiveTail)
    ) {
      continue;
    }

    const classified = requireStartLead
      ? classifyLeadingPatientSegment(prefix)
      : { patientText: prefix, draft: extractPatientDetailsDraft(prefix) };
    if (!classified) continue;
    if (!requireStartLead && classified.draft.touchedFields.length === 0) continue;

    return {
      patientText: classified.patientText,
      treatmentText: effectiveTail,
      draft: classified.draft,
    };
  }

  // No treatment split found: check if the entire unmarked utterance is a patient-only update.
  if (requireStartLead) {
    const patientOnly = classifyLeadingPatientSegment(cleanCandidate);
    if (patientOnly && !matchIndianDrugDictionary(cleanCandidate) && !normalizeDrugName(cleanCandidate)) {
      return {
        patientText: patientOnly.patientText,
        treatmentText: '',
        draft: patientOnly.draft,
      };
    }
  }

  return null;
}

/**
 * Splits a dictated or typed note by explicit `Patient info` / `Patient details` /
 * `Patient particulars` / `Patient profile` and `Treatment info` / `Medication details` /
 * `Medication given` / `Treatment given` markers, falling back safely to restricted header
 * matching and structural field-context splitting when markers are garbled or omitted.
 * Leaves marker-free medication-only utterances on the existing path untouched.
 */
export function parseSpokenPatientAndMedicationSections(
  rawText: string
): ParsedUtteranceSections {
  const rawSanitized = stripVerifiedNonSpeechTags(rawText || '');
  if (!rawSanitized) {
    return {
      rawSanitized: '',
      normalizedNoteText: '',
      normalizedPatientBody: '',
      normalizedPatientHighlightSpans: [],
      hasSectionMarkers: false,
      hasPatientSection: false,
      hasMedicationSection: false,
      patientSectionText: '',
      medicationSectionText: '',
      patientDraft: null,
      sectionUnclearReason: null,
    };
  }

  // Strip any pre-existing closing section tags cleanly before re-splitting
  const cleanForSplit = rawSanitized
    .replace(CLOSING_MARKER_RE, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  const matches: Array<{
    kind: 'patient' | 'medication';
    start: number;
    contentStart: number;
  }> = [];

  const markerRegex = new RegExp(SECTION_MARKER_RE.source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = markerRegex.exec(cleanForSplit)) !== null) {
    const labelLower = (m[1] || m[2] || m[0]).replace(/^[\s[]+/, '').toLowerCase();
    const kind: 'patient' | 'medication' = labelLower.startsWith('p')
      ? 'patient'
      : 'medication';
    matches.push({
      kind,
      start: m.index,
      contentStart: m.index + m[0].length,
    });
  }

  // Restricted fuzzy matching ONLY for explicit bracketed headers (e.g. "[MEDlicCATIONDETAILs]")
  // or sentence-start joined header cues not already matched verbatim above.
  const bracketHeaderRe = /\[\s*([^[\]\n]{5,44}?)\s*\]\s*(?:[.:;,-]+\s*)?/g;
  let bhm: RegExpExecArray | null;
  while ((bhm = bracketHeaderRe.exec(cleanForSplit)) !== null) {
    const hStart = bhm.index;
    const hEnd = hStart + bhm[0].length;
    if (matches.some((x) => hStart < x.contentStart && hEnd > x.start)) {
      continue;
    }
    const fuzzyKind = classifyCorruptedSectionHeaderCandidate(bhm[1]);
    if (fuzzyKind) {
      matches.push({
        kind: fuzzyKind,
        start: hStart,
        contentStart: hEnd,
      });
    }
  }

  // Catch bare trailing marker with no content after it (e.g. "Patient info: John. Treatment info:")
  const bareTrailingRe = new RegExp(BARE_TRAILING_MARKER_RE.source, 'gi');
  let bm: RegExpExecArray | null;
  while ((bm = bareTrailingRe.exec(cleanForSplit)) !== null) {
    if (matches.some((x) => bm!.index >= x.start && bm!.index < x.contentStart)) {
      continue;
    }
    const labelLower = (bm[1] || bm[2] || bm[0]).replace(/^[\s[]+/, '').toLowerCase();
    matches.push({
      kind: labelLower.startsWith('p') ? 'patient' : 'medication',
      start: bm.index,
      contentStart: cleanForSplit.length,
    });
  }

  if (matches.length === 0) {
    const unmarkedSplit = findUnmarkedPatientTreatmentSplit(cleanForSplit);
    if (unmarkedSplit) {
      const formattedPatient = buildFormattedPatientDisplay(
        unmarkedSplit.draft,
        unmarkedSplit.patientText
      );
      const hasMed = unmarkedSplit.treatmentText.length > 0;
      const formattedMed = hasMed
        ? formatTreatmentTextForDisplay(unmarkedSplit.treatmentText, undefined, {
            ensurePeriod: true,
          })
        : '';
      const blocks = [
        `[PATIENT INFO] ${formattedPatient.bodyText} [/PATIENT INFO]`,
        ...(hasMed ? [`[TREATMENT INFO] ${formattedMed} [/TREATMENT INFO]`] : []),
      ];
      unmarkedSplit.draft.displayHighlightSpans = formattedPatient.highlightSpans;

      return {
        rawSanitized,
        normalizedNoteText: blocks.join(' '),
        normalizedPatientBody: formattedPatient.bodyText,
        normalizedPatientHighlightSpans: formattedPatient.highlightSpans,
        hasSectionMarkers: true,
        hasPatientSection: true,
        hasMedicationSection: hasMed,
        patientSectionText: unmarkedSplit.patientText,
        medicationSectionText: unmarkedSplit.treatmentText,
        patientDraft: unmarkedSplit.draft,
        sectionUnclearReason: unmarkedSplit.draft.unclearReason || null,
      };
    }

    return {
      rawSanitized,
      normalizedNoteText: rawSanitized,
      normalizedPatientBody: '',
      normalizedPatientHighlightSpans: [],
      hasSectionMarkers: false,
      hasPatientSection: false,
      hasMedicationSection: true,
      patientSectionText: '',
      medicationSectionText: rawSanitized,
      patientDraft: null,
      sectionUnclearReason: null,
    };
  }

  matches.sort((a, b) => a.start - b.start);

  let leadingText = cleanForSplit
    .slice(0, matches[0].start)
    .replace(/[,;:.!?\s]+$/g, '')
    .replace(/^(?:(?:um|uh|ah|oh|so|okay|ok|well|please)\b[,;:.!?\s]*)+/i, '')
    .trim();
  let patientSectionText = '';
  let medicationSectionText = '';
  let patientCount = 0;
  let medicationCount = 0;
  const sectionOrder: Array<'patient' | 'medication'> = [];

  for (let i = 0; i < matches.length; i += 1) {
    const curr = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : cleanForSplit.length;
    const body = cleanForSplit.slice(curr.contentStart, nextStart).trim();
    if (curr.kind === 'patient') {
      patientCount += 1;
      if (!sectionOrder.includes('patient')) sectionOrder.push('patient');
      patientSectionText = patientSectionText ? `${patientSectionText} ${body}`.trim() : body;
    } else {
      medicationCount += 1;
      if (!sectionOrder.includes('medication')) sectionOrder.push('medication');
      medicationSectionText = medicationSectionText
        ? `${medicationSectionText} ${body}`.trim()
        : body;
    }
  }

  // Recover labelled patient fields appearing before a Treatment/Medication marker even when
  // the patient marker was absent or garbled (e.g. "PA tient deETAils] Name Crystal...").
  let recoveredLeadDraft: DraftPatientDetailsState | null = null;
  if (
    patientCount === 0 &&
    medicationCount > 0 &&
    leadingText.length > 0 &&
    matches[0].kind === 'medication'
  ) {
    const recovered = classifyLeadingPatientSegment(leadingText);
    if (recovered) {
      patientCount = 1;
      patientSectionText = recovered.patientText;
      sectionOrder.unshift('patient');
      recoveredLeadDraft = recovered.draft;
      leadingText = '';
    }
  }

  // Structural boundary fallback: if a Patient section was found but the treatment marker was
  // missing or badly corrupted, split off any clear treatment clause before running patient extraction
  // so treatment times/doses/drugs never leak into patient fields.
  let splitRecoveredDraft: DraftPatientDetailsState | null = null;
  if (patientCount > 0 && medicationCount === 0 && patientSectionText) {
    const innerSplit = findUnmarkedPatientTreatmentSplit(patientSectionText, {
      requireStartLead: false,
    });
    if (innerSplit && innerSplit.treatmentText) {
      patientSectionText = innerSplit.patientText;
      medicationSectionText = innerSplit.treatmentText;
      medicationCount = 1;
      if (!sectionOrder.includes('medication')) sectionOrder.push('medication');
      splitRecoveredDraft = innerSplit.draft;
    }
  }

  let sectionUnclearReason: string | null = null;
  if (leadingText.length > 0) {
    sectionUnclearReason = `Unassigned note text ("${leadingText}") — check or edit fields on screen.`;
  } else if (patientCount > 1) {
    sectionUnclearReason =
      'Multiple Patient info markers were heard — check patient fields on screen before confirming.';
  } else if (medicationCount > 1) {
    sectionUnclearReason =
      'Multiple Treatment/Medication markers were heard — review the treatment list below.';
  } else if (medicationCount > 0 && !medicationSectionText) {
    sectionUnclearReason =
      'Treatment/Medication section was empty — edit or clear it on screen if no medication was given.';
  }

  const patientDraft =
    recoveredLeadDraft ??
    splitRecoveredDraft ??
    (patientCount > 0 ? extractPatientDetailsDraft(patientSectionText) : null);

  let normalizedPatientBody = '';
  let normalizedPatientHighlightSpans: PatientHighlightSpan[] = [];
  if (patientDraft) {
    const formattedPatient = buildFormattedPatientDisplay(patientDraft, patientSectionText);
    normalizedPatientBody = formattedPatient.bodyText;
    normalizedPatientHighlightSpans = formattedPatient.highlightSpans;
    patientDraft.displayHighlightSpans = normalizedPatientHighlightSpans;
  }

  const balancedBlocks: string[] = [];
  if (leadingText.length > 0) {
    balancedBlocks.push(formatClinicalSentenceCase(leadingText));
  }
  for (const kind of sectionOrder) {
    if (kind === 'patient' && patientCount > 0) {
      balancedBlocks.push(
        normalizedPatientBody
          ? `[PATIENT INFO] ${normalizedPatientBody} [/PATIENT INFO]`
          : `[PATIENT INFO] [/PATIENT INFO]`
      );
    } else if (kind === 'medication' && medicationCount > 0) {
      const formattedMed = medicationSectionText
        ? formatTreatmentTextForDisplay(medicationSectionText, undefined, { ensurePeriod: true })
        : '';
      balancedBlocks.push(
        formattedMed
          ? `[TREATMENT INFO] ${formattedMed} [/TREATMENT INFO]`
          : `[TREATMENT INFO] [/TREATMENT INFO]`
      );
    }
  }
  const normalizedNoteText =
    balancedBlocks.length > 0 ? balancedBlocks.join(' ') : rawSanitized;

  return {
    rawSanitized,
    normalizedNoteText,
    normalizedPatientBody,
    normalizedPatientHighlightSpans,
    hasSectionMarkers: true,
    hasPatientSection: patientCount > 0,
    hasMedicationSection: medicationCount > 0,
    patientSectionText,
    medicationSectionText,
    patientDraft,
    sectionUnclearReason: sectionUnclearReason || patientDraft?.unclearReason || null,
  };
}

/**
 * Builds non-overlapping `NERToken[]` for a transcript prefix/segment using exact
 * patient highlight spans without ever rewriting or fabricating transcript text.
 */
export function tokenizePatientTranscriptSegment(
  segmentText: string,
  patientSectionText: string,
  patientDraft: DraftPatientDetailsState | null,
  overrideHighlightSpans?: PatientHighlightSpan[]
): { tokens: NERToken[]; unmatchedFields: PatientDraftFieldKey[] } {
  if (!segmentText) {
    return { tokens: [], unmatchedFields: [] };
  }

  const expectedHighlightFields: PatientDraftFieldKey[] = patientDraft?.active
    ? patientDraft.touchedFields.filter(
        (f) =>
          f === 'fullName' ||
          f === 'age' ||
          f === 'weightKg' ||
          f === 'gender' ||
          f === 'chiefComplaint'
      )
    : [];

  const spansSource =
    overrideHighlightSpans ??
    patientDraft?.displayHighlightSpans ??
    patientDraft?.highlightSpans;

  if (!patientDraft?.active || !spansSource?.length || !patientSectionText) {
    return {
      tokens: [{ text: segmentText, tag: 'O', confidence: 1 }],
      unmatchedFields: expectedHighlightFields,
    };
  }

  const baseIdx = segmentText.toLowerCase().indexOf(patientSectionText.toLowerCase());
  if (baseIdx === -1) {
    return {
      tokens: [{ text: segmentText, tag: 'O', confidence: 1 }],
      unmatchedFields: expectedHighlightFields,
    };
  }

  const sortedSpans = [...spansSource].sort((a, b) => a.start - b.start);
  const validSpans: Array<PatientHighlightSpan & { absStart: number; absEnd: number }> = [];
  let cursor = 0;

  for (const sp of sortedSpans) {
    const absStart = baseIdx + sp.start;
    const absEnd = baseIdx + sp.end;
    if (
      absStart >= cursor &&
      absEnd <= segmentText.length &&
      segmentText.slice(absStart, absEnd).toLowerCase() === sp.text.toLowerCase()
    ) {
      validSpans.push({ ...sp, absStart, absEnd });
      cursor = absEnd;
    }
  }

  const matchedFieldSet = new Set(validSpans.map((s) => s.field));
  const unmatchedFields = expectedHighlightFields.filter((f) => !matchedFieldSet.has(f));

  if (validSpans.length === 0) {
    return {
      tokens: [{ text: segmentText, tag: 'O', confidence: 1 }],
      unmatchedFields,
    };
  }

  const tokens: NERToken[] = [];
  let pos = 0;
  for (const sp of validSpans) {
    if (sp.absStart > pos) {
      tokens.push({
        text: segmentText.slice(pos, sp.absStart),
        tag: 'O',
        confidence: 1,
      });
    }
    tokens.push({
      text: segmentText.slice(sp.absStart, sp.absEnd),
      tag: sp.tag,
      confidence: 1,
    });
    pos = sp.absEnd;
  }
  if (pos < segmentText.length) {
    tokens.push({
      text: segmentText.slice(pos),
      tag: 'O',
      confidence: 1,
    });
  }

  return { tokens, unmatchedFields };
}
