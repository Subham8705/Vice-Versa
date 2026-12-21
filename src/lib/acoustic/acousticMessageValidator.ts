import {
  ACOUSTIC_MESSAGE_TTL_MS,
  ACOUSTIC_PROTOCOL_VERSION,
  type AcousticPayload,
} from './acousticProtocol';

export interface AcousticValidationResult {
  valid: boolean;
  reason?: string;
  payload?: AcousticPayload;
}

/**
 * Validates decoded acoustic messages against:
 * - Supported protocol version
 * - Required identifiers (messageId, encounterId for alerts)
 * - Timestamp / replay TTL window
 * - Duplicate messageId suppression
 * - Monotonic per-sender sequence validation
 */
export class AcousticMessageValidator {
  private readonly seenMessageIds = new Set<string>();
  private readonly lastSeqBySender = new Map<string, number>();

  reset(): void {
    this.seenMessageIds.clear();
    this.lastSeqBySender.clear();
  }

  validate(payload: AcousticPayload, nowMs: number = Date.now()): AcousticValidationResult {
    if (!payload || payload.v !== ACOUSTIC_PROTOCOL_VERSION) {
      return { valid: false, reason: 'Unsupported protocol version.' };
    }

    if (!payload.id || typeof payload.id !== 'string' || payload.id.trim().length < 2) {
      return { valid: false, reason: 'Missing or invalid message ID.' };
    }

    if (typeof payload.ts !== 'number' || !Number.isFinite(payload.ts)) {
      return { valid: false, reason: 'Missing or invalid timestamp.' };
    }

    const ageMs = nowMs - payload.ts * 1000;
    if (ageMs > ACOUSTIC_MESSAGE_TTL_MS) {
      return { valid: false, reason: 'Expired acoustic message (outside replay window).' };
    }
    if (ageMs < -60_000) {
      return { valid: false, reason: 'Acoustic message timestamp is too far in the future.' };
    }

    if (this.seenMessageIds.has(payload.id)) {
      return { valid: false, reason: `Duplicate message ID rejected (${payload.id}).` };
    }

    if (payload.t === 'A') {
      if (!payload.e || typeof payload.e !== 'string' || !payload.e.trim()) {
        return { valid: false, reason: 'Missing or invalid encounter ID.' };
      }
      if (!payload.p || typeof payload.p !== 'string' || !payload.p.trim()) {
        return { valid: false, reason: 'Missing pseudonymous patient reference.' };
      }
      const prevSeq = this.lastSeqBySender.get(payload.dev);
      if (prevSeq !== undefined && payload.seq <= prevSeq) {
        return {
          valid: false,
          reason: `Out-of-order or replayed sequence (${payload.seq} <= ${prevSeq}).`,
        };
      }
      this.lastSeqBySender.set(payload.dev, payload.seq);
    }

    if (payload.t === 'K' || payload.t === 'N') {
      if (!payload.mid || typeof payload.mid !== 'string') {
        return { valid: false, reason: 'Acknowledgement missing target message ID.' };
      }
    }

    this.seenMessageIds.add(payload.id);
    return { valid: true, payload };
  }
}

export const defaultAcousticValidator = new AcousticMessageValidator();
