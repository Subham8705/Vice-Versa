export type KwsAvailabilityStatus =
  | 'off'
  | 'checking'
  | 'needs_download'
  | 'downloading'
  | 'initializing'
  | 'listening'
  | 'paused'
  | 'offline_ready'
  | 'error';

export type KwsKeywordMode = 'wake' | 'command';

export type KwsCommandLabel =
  | 'Confirm entry'
  | 'Cancel entry'
  | 'Repeat details'
  | 'Spell name';

export interface KwsProgressInfo {
  phase: 'downloading' | 'verifying' | 'caching' | 'initializing' | 'ready';
  percent: number;
  loadedBytes: number;
  totalBytes: number;
  currentFile?: string;
}

export interface KwsWakeDetection {
  label: string;
  tokens: string[];
  timestamps: number[];
  startTime: number;
}

export interface KwsKeywordMatchSpec {
  tokens: string[];
  score?: number;
  threshold?: number;
}

export interface KwsKeywordSpec {
  label: string;
  score?: number;
  threshold?: number;
  matches: KwsKeywordMatchSpec[];
}

/**
 * Verified SentencePiece Unigram tokenizations for "HEY MEDDY" against
 * sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01 tokens.txt & bpe.model,
 * plus closely matching acoustic double-consonant/ending alignments.
 * Boosted cautiously (score 1.75, threshold 0.18 with maxActivePaths 4) for
 * ordinary speaking volume without broad PCM gain amplification.
 */
export const HEY_MEDDY_KEYWORD_ENTRY: KwsKeywordSpec = {
  label: 'Hey Meddy',
  score: 2.0,
  threshold: 0.14,
  matches: [
    { tokens: ['\u2581HE', 'Y', '\u2581ME', 'D', 'D', 'Y'] },
    { tokens: ['\u2581HE', 'Y', '\u2581ME', 'D', 'Y'] },
    { tokens: ['\u2581HE', 'Y', '\u2581ME', 'DI'] },
    { tokens: ['\u2581HE', 'Y', '\u2581ME', 'D', 'DI', 'E'] },
  ],
};

/**
 * Verified SentencePiece Unigram tokenizations for voice confirmation commands
 * against sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01 bpe.model & tokens.txt.
 */
export const COMMAND_KEYWORD_ENTRIES: readonly KwsKeywordSpec[] = [
  {
    label: 'Confirm entry',
    score: 2.0,
    threshold: 0.15,
    matches: [{ tokens: ['\u2581CON', 'F', 'IR', 'M', '\u2581', 'ENT', 'RY'] }],
  },
  {
    label: 'Cancel entry',
    score: 2.0,
    threshold: 0.15,
    matches: [{ tokens: ['\u2581CAN', 'CE', 'L', '\u2581', 'ENT', 'RY'] }],
  },
  {
    label: 'Repeat details',
    score: 2.0,
    threshold: 0.15,
    matches: [
      { tokens: ['\u2581RE', 'PE', 'AT', '\u2581DE', 'TA', 'IL', 'S'] },
      { tokens: ['\u2581RE', 'PE', 'AT', '\u2581DE', 'TA', 'IL'] },
    ],
  },
];

export interface KwsReadinessSnapshot {
  enabled: boolean;
  status: KwsAvailabilityStatus;
  keywordMode: KwsKeywordMode;
  progress: number;
  loadedBytes: number;
  totalBytes: number;
  modelLoadedInWorker: boolean;
  activeDeviceId?: string;
  activeDeviceLabel?: string | null;
  lastError: string | null;
  lastWakeAt: number | null;
}
