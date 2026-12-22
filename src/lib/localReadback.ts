import type { MedReason, MedRoute, MedUnit, UnassignedQuantity } from './types';
import type { DraftPatientDetailsState } from './patientSectionParser';

export type DraftReadbackField =
  | 'transcript'
  | 'patientDetails'
  | 'unassignedQuantities'
  | 'treatment'
  | 'dose'
  | 'route'
  | 'reason'
  | 'time'
  | 'additionalDetails'
  | 'safetyWarnings';

export interface DraftReadbackStep {
  itemId?: string;
  field: DraftReadbackField;
  text: string;
}

export interface DraftReadbackItemSnapshot {
  id: string;
  treatment: string;
  brandSpoken?: string;
  isProcedure: boolean;
  dose: string;
  unit: MedUnit | null;
  doseFromBrand?: boolean;
  route: MedRoute | null;
  reason: MedReason | null;
  administeredTime: string;
  additionalDetails: string;
  negatedAlerts: string[];
  safetyWarnings: string[];
}

export interface DraftReadbackSnapshot {
  transcript: string;
  patientDetails?: DraftPatientDetailsState | null;
  sectionUnclearReason?: string | null;
  items?: DraftReadbackItemSnapshot[];
  unassignedQuantities?: UnassignedQuantity[];
  treatment: string;
  brandSpoken?: string;
  isProcedure: boolean;
  dose: string;
  unit: MedUnit | null;
  doseFromBrand?: boolean;
  route: MedRoute | null;
  reason: MedReason | null;
  administeredTime: string;
  additionalDetails: string;
  negatedAlerts: string[];
  safetyWarnings: string[];
}

const SPEECH_UNIT_LABELS: Record<string, string> = {
  mg: 'milligrams',
  mcg: 'micrograms',
  ml: 'milliliters',
  g: 'grams',
  'L/min': 'liters per minute',
  J: 'joules',
};

function formatRouteForSpeech(route: string): string {
  return route
    .replace(/\bIV\b/g, 'I V')
    .replace(/\bIM\b/g, 'I M')
    .replace(/\bIO\b/g, 'I O')
    .replace(/\bSC\b/g, 'subcutaneous');
}

function formatTimeForSpeech(iso: string): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (isNaN(parsed.getTime())) return null;
  return parsed.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function buildItemReadbackSteps(
  item: DraftReadbackItemSnapshot,
  prefixLabel: string,
  includeDetailsAndEmptyFallback: boolean
): DraftReadbackStep[] {
  const treatmentText = item.treatment.trim();
  const doseText = item.dose.trim();
  const routeText =
    item.route && item.route.trim() && item.route.trim() !== 'N/A'
      ? item.route.trim()
      : '';
  const reasonText = item.reason ? item.reason.trim() : '';
  const timeText = formatTimeForSpeech(item.administeredTime);
  const detailsText =
    item.additionalDetails.trim() ||
    (item.negatedAlerts.length > 0 ? item.negatedAlerts.join('. ') : '');

  const hasBrandSuffix =
    Boolean(item.brandSpoken) &&
    Boolean(treatmentText) &&
    !treatmentText.toLowerCase().includes((item.brandSpoken || '').toLowerCase());

  const steps: DraftReadbackStep[] = [
    {
      itemId: item.id,
      field: 'treatment',
      text: treatmentText
        ? `${prefixLabel}${item.isProcedure ? 'Procedure' : 'Medication'}: ${treatmentText}${
            hasBrandSuffix ? `, spoken as ${item.brandSpoken}` : ''
          }.`
        : `${prefixLabel}Medication or procedure is missing.`,
    },
    {
      itemId: item.id,
      field: 'dose',
      text: doseText
        ? `Amount: ${doseText}${
            item.unit
              ? ` ${SPEECH_UNIT_LABELS[item.unit] || item.unit}`
              : ', unit was not recognized'
          }${item.doseFromBrand ? ', from brand, please verify' : ''}.`
        : item.isProcedure
        ? 'Dose: none entered.'
        : 'Dose was not recognized.',
    },
    {
      itemId: item.id,
      field: 'route',
      text: routeText
        ? `Route: ${formatRouteForSpeech(routeText)}.`
        : 'Route was not recognized.',
    },
    {
      itemId: item.id,
      field: 'reason',
      text: reasonText ? `Reason: ${reasonText}.` : 'Reason was not recognized.',
    },
    {
      itemId: item.id,
      field: 'time',
      text: timeText ? `Time given: ${timeText}.` : 'Time was not recognized.',
    },
  ];

  if (detailsText || includeDetailsAndEmptyFallback) {
    steps.push({
      itemId: item.id,
      field: 'additionalDetails',
      text: detailsText
        ? `Additional details: ${detailsText}.`
        : 'Additional details: none.',
    });
  }

  steps.push({
    itemId: item.id,
    field: 'safetyWarnings',
    text:
      item.safetyWarnings.length > 0
        ? `Safety warning: ${item.safetyWarnings.join(' ')} On-screen acknowledgement is required before saving.`
        : 'No exceeded-dose alerts.',
  });

  return steps;
}

function buildPatientDetailsReadbackText(
  patient: DraftPatientDetailsState | null | undefined,
  sectionUnclearReason: string | null | undefined
): string | null {
  if (!patient?.active && !sectionUnclearReason) {
    return null;
  }

  const parts: string[] = [];
  if (patient?.active) {
    if (patient.spellingUnclear) {
      parts.push(
        `Patient name spelling was unclear${
          patient.spellingRawTranscript ? ` (${patient.spellingRawTranscript})` : ''
        }. Review manually or say Spell the name.`
      );
    } else if (patient.nameWasSpelled && patient.nameLetters.length > 0) {
      parts.push(
        `Patient name spelled as letters: ${patient.nameLetters.join(', ')}.`
      );
    } else if (patient.touchedFields.includes('fullName') && patient.fullName.trim()) {
      if (patient.nameUncertain) {
        parts.push(
          `Patient name recognized as ${patient.fullName.trim()} is uncertain. Edit on screen, say Spell the name, or mark Unidentified.`
        );
      } else if (patient.nameCorrected && patient.recognizedName) {
        parts.push(
          `Patient name: recognized ${patient.recognizedName}, corrected to ${patient.fullName.trim()}.`
        );
      } else {
        parts.push(`Patient name: ${patient.fullName.trim()}.`);
      }
    } else if (patient.touchedFields.includes('identificationStatus')) {
      parts.push(
        patient.identificationStatus === 'Unidentified'
          ? 'Patient identification: Unidentified.'
          : 'Patient identification updated.'
      );
    }

    if (patient.touchedFields.includes('age')) {
      parts.push(
        patient.age !== null
          ? `Age: ${patient.age} ${patient.ageUnit}.`
          : 'Age: unknown.'
      );
    }
    if (patient.touchedFields.includes('weightKg')) {
      parts.push(
        patient.weightKg !== null && patient.weightKg !== undefined
          ? `Weight: ${patient.weightKg} kilograms.`
          : 'Weight: unknown.'
      );
    }
    if (patient.touchedFields.includes('gender') && patient.gender) {
      parts.push(`Sex: ${patient.gender}.`);
    }
    if (patient.touchedFields.includes('consciousnessLevel') && patient.consciousnessLevel) {
      parts.push(`Consciousness: ${patient.consciousnessLevel}.`);
    }
    if (patient.touchedFields.includes('chiefComplaint') && patient.chiefComplaint.trim()) {
      parts.push(`Chief complaint: ${patient.chiefComplaint.trim()}.`);
    }
    if (patient.touchedFields.includes('knownAllergies') && patient.knownAllergies.trim()) {
      parts.push(`Allergies: ${patient.knownAllergies.trim()}.`);
    }
  }

  const unclear = sectionUnclearReason || patient?.unclearReason;
  if (unclear) {
    parts.push(`Unclear section requiring attention: ${unclear}`);
  }

  if (parts.length === 0) {
    return null;
  }
  return `Patient details: ${parts.join(' ')}`;
}

/**
 * Builds ordered speech segments matching proposed patient details, every
 * intervention item, and unassigned quantities in the draft card.
 */
export function buildDraftReadbackSteps(
  snapshot: DraftReadbackSnapshot
): DraftReadbackStep[] {
  const transcriptText = snapshot.transcript
    .replace(/\[\/?\s*(?:PATIENT|TREATMENT)\s+INFO\s*\]/gi, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  const hasExplicitItemsList = snapshot.items !== undefined;
  const items: DraftReadbackItemSnapshot[] = hasExplicitItemsList
    ? snapshot.items || []
    : snapshot.treatment.trim() || snapshot.dose.trim()
    ? [
        {
          id: 'item-1',
          treatment: snapshot.treatment,
          brandSpoken: snapshot.brandSpoken,
          isProcedure: snapshot.isProcedure,
          dose: snapshot.dose,
          unit: snapshot.unit,
          doseFromBrand: snapshot.doseFromBrand,
          route: snapshot.route,
          reason: snapshot.reason,
          administeredTime: snapshot.administeredTime,
          additionalDetails: snapshot.additionalDetails,
          negatedAlerts: snapshot.negatedAlerts,
          safetyWarnings: snapshot.safetyWarnings,
        },
      ]
    : [];

  const steps: DraftReadbackStep[] = [
    {
      field: 'transcript',
      text: transcriptText
        ? `Recognized transcript: ${transcriptText}.`
        : 'Recognized transcript is empty.',
    },
  ];

  const patientStepText = buildPatientDetailsReadbackText(
    snapshot.patientDetails,
    snapshot.sectionUnclearReason
  );
  if (patientStepText) {
    steps.push({
      field: 'patientDetails',
      text: patientStepText,
    });
  }

  const unresolvedQuantities = (snapshot.unassignedQuantities || []).filter((q) => !q.resolved);
  if (unresolvedQuantities.length > 0) {
    const qtyText = unresolvedQuantities
      .map((q) => `${q.value} ${SPEECH_UNIT_LABELS[q.unit] || q.unit}`)
      .join(', ');
    steps.push({
      field: 'unassignedQuantities',
      text: `Unassigned quantities requiring manual review on screen: ${qtyText}.`,
    });
  }

  if (items.length === 0) {
    steps.push({
      field: 'patientDetails',
      text: 'No medication interventions included in this draft.',
    });
  } else if (items.length === 1) {
    steps.push(...buildItemReadbackSteps(items[0], '', true));
  } else {
    items.forEach((item, index) => {
      steps.push(
        ...buildItemReadbackSteps(
          item,
          `Item ${index + 1} of ${items.length}: `,
          false
        )
      );
    });
  }

  return steps;
}

let activeUtterance: SpeechSynthesisUtterance | null = null;

function pickBestLocalVoice(
  voices: readonly SpeechSynthesisVoice[]
): SpeechSynthesisVoice | null {
  const localVoices = voices.filter((voice) => voice.localService === true);
  if (localVoices.length === 0) {
    return null;
  }

  const browserLang =
    typeof navigator !== 'undefined' && navigator.language
      ? navigator.language.toLowerCase()
      : 'en-us';
  const exactLang = localVoices.find(
    (voice) => voice.lang.toLowerCase() === browserLang && voice.default
  );
  if (exactLang) return exactLang;

  const englishDefault = localVoices.find(
    (voice) => /^en(?:[-_]|$)/i.test(voice.lang) && voice.default
  );
  if (englishDefault) return englishDefault;

  const anyEnglishLocal = localVoices.find((voice) =>
    /^en(?:[-_]|$)/i.test(voice.lang)
  );
  if (anyEnglishLocal) return anyEnglishLocal;

  return localVoices.find((voice) => voice.default) || localVoices[0];
}

/**
 * Resolves a browser SpeechSynthesisVoice whose `localService` is strictly `true`,
 * waiting briefly for browsers that populate voices asynchronously via `voiceschanged`.
 * Returns `null` if no strictly local voice exists or synthesis is unavailable.
 */
export async function resolveLocalSpeechVoice(
  timeoutMs = 1500,
  isCancelled?: () => boolean
): Promise<SpeechSynthesisVoice | null> {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    return null;
  }

  const synth = window.speechSynthesis;
  const initialVoices = synth.getVoices();
  const immediateLocal = pickBestLocalVoice(initialVoices);
  if (immediateLocal) {
    return immediateLocal;
  }

  return new Promise<SpeechSynthesisVoice | null>((resolve) => {
    let settled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (timeoutTimer !== null) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      synth.removeEventListener?.('voiceschanged', tryResolve);
    };

    const finish = (voice: SpeechSynthesisVoice | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(voice);
    };

    const tryResolve = () => {
      if (isCancelled?.()) {
        finish(null);
        return;
      }
      const voices = synth.getVoices();
      const chosen = pickBestLocalVoice(voices);
      if (chosen) {
        finish(chosen);
      }
    };

    synth.addEventListener?.('voiceschanged', tryResolve);
    pollTimer = setInterval(tryResolve, 150);
    timeoutTimer = setTimeout(() => {
      finish(pickBestLocalVoice(synth.getVoices()));
    }, timeoutMs);
  });
}

export function cancelLocalSpeech(): void {
  activeUtterance = null;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors
    }
  }
}

export const LOCAL_READBACK_RATE = 1.25;

/**
 * Splits long readback text cleanly along sentence/clause boundaries so no single
 * SpeechSynthesisUtterance triggers Chromium's ~15s long-utterance stall or drops onend.
 */
export function splitSpeechChunksForSynthesis(
  text: string,
  maxChunkChars = 115
): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxChunkChars) return [clean];

  const clauses = clean
    .split(/(?<=[.;!?]|,(?=\s+))\s+/)
    .map((c) => c.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  const pushWordWrapped = (longClause: string) => {
    const words = longClause.split(/\s+/);
    let buf = '';
    for (const w of words) {
      const next = buf ? `${buf} ${w}` : w;
      if (next.length > maxChunkChars && buf) {
        chunks.push(buf);
        buf = w;
      } else {
        buf = next;
      }
    }
    if (buf) chunks.push(buf);
  };

  for (const clause of clauses) {
    if (clause.length > maxChunkChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      pushWordWrapped(clause);
      continue;
    }
    const candidate = current ? `${current} ${clause}` : clause;
    if (candidate.length > maxChunkChars && current) {
      chunks.push(current);
      current = clause;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [clean];
}

function speakSingleChunkWithLocalVoice(options: {
  text: string;
  voice: SpeechSynthesisVoice;
  isCancelled?: () => boolean;
}): Promise<void> {
  if (options.isCancelled?.()) {
    return Promise.reject(new Error('Readback cancelled.'));
  }

  return new Promise<void>((resolve, reject) => {
    const synth = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(options.text);
    utterance.voice = options.voice;
    utterance.lang = options.voice.lang || 'en-US';
    utterance.rate = LOCAL_READBACK_RATE;
    utterance.pitch = 1.0;

    // Retain reference on module scope to prevent premature GC in Chromium before `onend`.
    activeUtterance = utterance;

    let settled = false;
    const stallMs = Math.max(
      12000,
      Math.round((options.text.length * 240) / LOCAL_READBACK_RATE)
    );
    const maxChunkMs = Math.max(
      25000,
      Math.round((options.text.length * 360) / LOCAL_READBACK_RATE)
    );
    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    let hardCeilingTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelPoll: ReturnType<typeof setInterval> | null = null;

    const cleanup = () => {
      if (stallTimer !== null) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
      if (hardCeilingTimer !== null) {
        clearTimeout(hardCeilingTimer);
        hardCeilingTimer = null;
      }
      if (cancelPoll !== null) {
        clearInterval(cancelPoll);
        cancelPoll = null;
      }
      if (activeUtterance === utterance) {
        activeUtterance = null;
      }
    };

    const done = (err?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) {
        reject(err);
      } else {
        resolve();
      }
    };

    const armStallWatchdog = () => {
      if (settled) return;
      if (stallTimer !== null) {
        clearTimeout(stallTimer);
      }
      stallTimer = setTimeout(() => {
        try {
          synth.cancel();
        } catch {
          // Ignore timeout cancel error
        }
        done(new Error('Local speech timed out.'));
      }, stallMs);
    };

    utterance.onstart = () => armStallWatchdog();
    utterance.onboundary = () => armStallWatchdog();
    utterance.onend = () => done();
    utterance.onerror = (event) => {
      if (options.isCancelled?.() || event.error === 'interrupted' || event.error === 'canceled') {
        done(new Error('Readback cancelled.'));
        return;
      }
      done(new Error(`Local speech failed (${event.error || 'unknown'}).`));
    };

    cancelPoll = setInterval(() => {
      if (options.isCancelled?.()) {
        try {
          synth.cancel();
        } catch {
          // Ignore cancel error
        }
        done(new Error('Readback cancelled.'));
        return;
      }
      if (synth.paused) {
        try {
          synth.resume();
        } catch {
          // Ignore resume error
        }
      }
    }, 100);

    armStallWatchdog();
    hardCeilingTimer = setTimeout(() => {
      try {
        synth.cancel();
      } catch {
        // Ignore timeout cancel error
      }
      done(new Error('Local speech timed out.'));
    }, maxChunkMs);

    try {
      if (synth.paused) {
        synth.resume();
      }
      synth.speak(utterance);
    } catch (err) {
      done(err instanceof Error ? err : new Error('Unable to start local speech.'));
    }
  });
}

/**
 * Speaks a string locally using the provided `localService === true` voice,
 * chunked into short clauses with an activity-aware stall watchdog so >20s readbacks
 * finish reliably without cutting off active speech.
 */
export async function speakWithLocalVoice(options: {
  text: string;
  voice: SpeechSynthesisVoice;
  isCancelled?: () => boolean;
}): Promise<void> {
  if (options.voice.localService !== true) {
    throw new Error('Refusing non-local speechSynthesis voice.');
  }
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    throw new Error('Web speechSynthesis is unavailable.');
  }
  if (options.isCancelled?.()) {
    throw new Error('Readback cancelled.');
  }

  const chunks = splitSpeechChunksForSynthesis(options.text);
  for (const chunk of chunks) {
    if (options.isCancelled?.()) {
      throw new Error('Readback cancelled.');
    }
    await speakSingleChunkWithLocalVoice({
      text: chunk,
      voice: options.voice,
      isCancelled: options.isCancelled,
    });
  }
}
