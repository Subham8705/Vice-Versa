export interface MedAsrTranscriptResponse {
  text: string;
  rawText?: string;
  model: string;
  latencyMs: number;
  durationSec?: number;
}

export interface MedAsrTransport {
  checkHealth(): Promise<boolean>;
  transcribeWav(wavBlob: Blob): Promise<MedAsrTranscriptResponse>;
}

const DEFAULT_MEDASR_URL = 'http://127.0.0.1:8765';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/**
 * Validates that the MedASR endpoint resolves strictly to loopback so audio
 * never leaves the local device.
 */
export function resolveLoopbackMedAsrUrl(configuredUrl?: string): string {
  const candidate = (configuredUrl || DEFAULT_MEDASR_URL).trim().replace(/\/+$/, '');
  const parsed = new URL(candidate);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Local MedASR URL must use HTTP or HTTPS on loopback.');
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(
      `Refusing non-loopback MedASR host "${parsed.hostname}". Audio must remain on this device.`
    );
  }
  return parsed.origin;
}

export class LoopbackMedAsrTransport implements MedAsrTransport {
  private readonly baseUrl: string;

  constructor(baseUrl?: string) {
    this.baseUrl = resolveLoopbackMedAsrUrl(
      baseUrl ?? (import.meta.env?.VITE_MEDASR_URL as string | undefined)
    );
  }

  async checkHealth(): Promise<boolean> {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 2500) : null;

    try {
      const response = await fetch(`${this.baseUrl}/health`, {
        method: 'GET',
        signal: controller?.signal,
      });
      if (!response.ok) return false;
      const payload = (await response.json()) as { status?: string };
      return payload.status === 'ready';
    } catch {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async transcribeWav(wavBlob: Blob): Promise<MedAsrTranscriptResponse> {
    const formData = new FormData();
    formData.append('file', wavBlob, 'recording.wav');

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/transcribe`, {
        method: 'POST',
        body: formData,
      });
    } catch {
      throw new Error(
        `Local MedASR service unreachable at ${this.baseUrl} — start the Windows MedASR server or type your note instead.`
      );
    }

    if (!response.ok) {
      let detail = `MedASR service error (HTTP ${response.status})`;
      try {
        const errBody = (await response.json()) as { detail?: string };
        if (errBody?.detail) {
          detail = errBody.detail;
        }
      } catch {
        // ignore JSON parse failure
      }
      throw new Error(detail);
    }

    const payload = (await response.json()) as Partial<MedAsrTranscriptResponse>;
    return {
      text: typeof payload.text === 'string' ? payload.text : '',
      rawText: typeof payload.rawText === 'string' ? payload.rawText : undefined,
      model: typeof payload.model === 'string' ? payload.model : 'google/medasr',
      latencyMs: typeof payload.latencyMs === 'number' ? payload.latencyMs : 0,
      durationSec: typeof payload.durationSec === 'number' ? payload.durationSec : undefined,
    };
  }
}

let activeTransport: MedAsrTransport = new LoopbackMedAsrTransport();

export function getMedAsrTransport(): MedAsrTransport {
  return activeTransport;
}

export function setMedAsrTransport(transport: MedAsrTransport): void {
  activeTransport = transport;
}
