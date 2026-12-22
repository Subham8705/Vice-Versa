/**
 * Offline clinical voice-transcript normalizer.
 * Uses negative lookahead `(?!\w)` instead of `\b` after dotted abbreviations
 * (`i.v.`, `i.m.`, `s.c.`, `i.o.`) so trailing dots normalize cleanly into TX.
 */
const TRANSCRIPT_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bi\.\s*v\.(?!\w)/gi, 'IV'],
  [/\bi\.\s*m\.(?!\w)/gi, 'IM'],
  [/\bi\.\s*o\.(?!\w)/gi, 'IO'],
  [/\bs\.\s*c\.(?!\w)/gi, 'SC'],
  [/\bp\.\s*o\.(?!\w)/gi, 'oral'],
  [/\bs\.\s*l\.(?!\w)/gi, 'sublingual'],
  [/\bintravenous(ly)?(?!\w)/gi, 'IV'],
  [/\bintramuscular(ly)?(?!\w)/gi, 'IM'],
  [/\bintraosseous(ly)?(?!\w)/gi, 'IO'],
  [/\bsubcutaneous(ly)?(?!\w)/gi, 'SC'],
  [/\bs\s*p\s*o\s*2(?!\w)/gi, 'SpO2'],
  [/\bspo2(?!\w)/gi, 'SpO2'],
  [/\bmilligrams?(?!\w)/gi, 'mg'],
  [/\bmicrograms?(?!\w)/gi, 'mcg'],
  [/\bmilliliters?(?!\w)/gi, 'ml'],
  [/\bliters?\s*per\s*minute(?!\w)/gi, 'L/min'],
  [/\bc\.\s*p\.\s*r\.(?!\w)/gi, 'CPR'],
  [/\bcpr(?!\w)/gi, 'CPR'],
];

export function normalizeMedicalTranscript(raw: string): string {
  let out = raw.trim().replace(/\s+/g, ' ');
  for (const [pattern, replacement] of TRANSCRIPT_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\s+/g, ' ').trim();
}
