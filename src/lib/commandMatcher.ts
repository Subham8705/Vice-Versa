import type { KwsCommandLabel } from './kwsTypes';
import { stripVerifiedNonSpeechTags } from './transcriptSanitizer';

/**
 * Documented strict allowlist for offline confirmation, cancellation, and
 * repeat commands after draft readback.
 *
 * Matching is intentionally whole-utterance exact after normalization:
 * partial words (e.g. "confirm", "cancel", "repeat"), uncertain phrases, and
 * longer clinical sentences containing command words MUST NOT trigger actions.
 */
export const VOICE_COMMAND_ALLOWLIST: Readonly<
  Record<KwsCommandLabel, readonly string[]>
> = {
  'Confirm entry': [
    'confirm entry',
    'confirm the entry',
    'confirm this entry',
    'confirm entries',
    'yes confirm entry',
    'please confirm entry',
    'confirm entry please',
  ],
  'Cancel entry': [
    'cancel entry',
    'cancel the entry',
    'cancel this entry',
    'cancel draft',
    'cancel the draft',
    'cancel this draft',
    'please cancel entry',
    'cancel entry please',
  ],
  'Repeat details': [
    'repeat details',
    'repeat detail',
    'repeat the details',
    'repeat the detail',
    'repeat readback',
    'repeat the readback',
    'please repeat details',
    'repeat details please',
  ],
  'Spell name': [
    'spell name',
    'spell the name',
    'spell patient name',
    'spell out the name',
    'spell out name',
    'please spell the name',
  ],
};

const EXACT_COMMAND_MAP = new Map<string, KwsCommandLabel>();
for (const [label, phrases] of Object.entries(VOICE_COMMAND_ALLOWLIST) as Array<
  [KwsCommandLabel, readonly string[]]
>) {
  for (const phrase of phrases) {
    EXACT_COMMAND_MAP.set(phrase, label);
  }
}

/**
 * Normalizes local ASR transcript output for strict command comparison:
 * strips CTC/non-speech/placeholder tags, lowercases, replaces punctuation
 * with spaces, and collapses whitespace.
 */
export function normalizeVoiceCommandTranscript(rawText: string): string {
  const sanitized = stripVerifiedNonSpeechTags(rawText || '');
  if (!sanitized) return '';

  return sanitized
    .toLowerCase()
    .replace(/[.,!?;:'"()[\]{}/\\_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Returns true if local ASR output contains recognized words beyond stripped
 * silence/non-speech markers.
 */
export function hasMeaningfulAsrSpeech(rawText: string): boolean {
  return normalizeVoiceCommandTranscript(rawText).length > 0;
}

/**
 * Strictly matches normalized local ASR output against `VOICE_COMMAND_ALLOWLIST`.
 * Returns `null` for partial matches, multi-clause clinical sentences, or
 * unrecognized speech so confirmation can never occur from ambiguous audio.
 */
export function matchStrictVoiceCommand(rawText: string): KwsCommandLabel | null {
  const normalized = normalizeVoiceCommandTranscript(rawText);
  if (!normalized) return null;
  return EXACT_COMMAND_MAP.get(normalized) ?? null;
}
