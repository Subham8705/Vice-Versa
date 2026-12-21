export type MedAsrAvailabilityStatus =
  | 'checking'
  | 'needs_download'
  | 'downloading'
  | 'initializing'
  | 'offline_ready'
  | 'error';

export interface MedAsrProgressInfo {
  phase: 'downloading' | 'verifying' | 'caching' | 'initializing' | 'ready';
  percent: number;
  loadedBytes: number;
  totalBytes: number;
  bytesPerSec?: number;
  etaSeconds?: number | null;
  currentFile?: string;
}

export interface MedAsrReadinessSnapshot {
  status: MedAsrAvailabilityStatus;
  progress: number;
  loadedBytes: number;
  totalBytes: number;
  bytesPerSec: number;
  etaSeconds: number | null;
  modelLoadedInWorker: boolean;
  lastError: string | null;
}

export interface MedAsrTranscriptionResult {
  text: string;
  latencyMs: number;
  durationSec: number;
  model: string;
}
