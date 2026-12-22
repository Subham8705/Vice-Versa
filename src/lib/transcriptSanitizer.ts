/**
 * Verified non-speech sound-event, CTC blank, and ASR placeholder artifacts emitted
 * by ASR models (including `[Echo]`, `[date]`, `[ED name]`, `[edname]`, and
 * malformed trailing-bracket `edname]`). Kept strictly allowlisted so clinical
 * bracketed notes (e.g. `[12-lead ECG]`, `[left arm]`, `[IMPRESSION]`) and
 * unbracketed words like "echo", spoken dates, and hospital names are preserved.
 */
const VERIFIED_NON_SPEECH_BRACKET_TAG_RE =
  /\[(?:blank(?:[_\s-]+audio)?|echo|silence|silent|inaudible|unintelligible|crosstalk|overlapping\s+speech|noise|background(?:\s+noise)?|ambient(?:\s+noise)?|static|buzz|hum|music|singing|applause|cheering|laughter|laughing|chuckle|giggle|cough(?:ing)?|throat\s+clearing|sneeze|sigh|gasp|groan|breath(?:ing)?|panting|beep(?:ing)?|alarm|ring(?:ing)?|siren|click(?:ing)?|thud|snort|snoring)\]/gi;

const VERIFIED_ASR_PLACEHOLDER_RE = /\[(?:date|ed\s*name|edname)\]/gi;
const MALFORMED_EDNAME_PLACEHOLDER_RE =
  /(^|[\s(["'])(?:ed\s*name|edname)\](?=$|[\s.,;:!?)"'-])/gi;

/**
 * Strips CTC control tokens, verified standalone non-speech sound-event tags,
 * and explicit ASR template placeholders before clinical display and entity
 * extraction while leaving ordinary clinical wording and bracketed clinical
 * notes intact.
 */
export function stripVerifiedNonSpeechTags(rawText: string): string {
  if (!rawText) return '';

  let cleaned = rawText
    .replace(/<(?:blk|unk|s|\/s)>/gi, ' ')
    .replace(VERIFIED_NON_SPEECH_BRACKET_TAG_RE, ' ')
    .replace(VERIFIED_ASR_PLACEHOLDER_RE, ' ')
    .replace(MALFORMED_EDNAME_PLACEHOLDER_RE, '$1 ')
    .replace(/\s+([.,:;?!])/g, '$1')
    .replace(/,\s*,+/g, ',')
    .replace(/^[ \t]*[,;:]+[ \t]*/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .trim();

  // If stripping non-speech tags leaves only stray punctuation (e.g. "[Echo]."), clear it.
  if (/^[.,;:!?-]+$/.test(cleaned)) {
    cleaned = '';
  }

  return cleaned;
}
