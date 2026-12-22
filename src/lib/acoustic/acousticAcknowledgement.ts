import type { AcousticAckMessage, AcousticPayload } from './acousticProtocol';
import { buildAcousticAck } from './acousticProtocol';
import { transmitAcousticPayload, type TransmitAcousticOptions } from './acousticTransmitter';

export type AcousticDeliveryStatus =
  | 'PENDING'
  | 'TRANSMITTING'
  | 'AWAITING_ACK'
  | 'ACKNOWLEDGED'
  | 'NACKED'
  | 'TIMED_OUT'
  | 'FAILED';

export interface AcousticDeliveryRecord {
  messageId: string;
  encounterId?: string;
  attempts: number;
  maxAttempts: number;
  status: AcousticDeliveryStatus;
  ackMessageId?: string;
  ackRttMs?: number;
  reason?: string;
  updatedAt: string;
}

export interface PendingAckEntry {
  record: AcousticDeliveryRecord;
  startedAtMs: number;
  resolve: (record: AcousticDeliveryRecord) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Manages two-way acoustic ACK/NACK correlation, timeouts, controlled retries,
 * duplicate suppression, and delivery history.
 */
export class AcousticAckCoordinator {
  private readonly pending = new Map<string, PendingAckEntry>();
  private readonly history = new Map<string, AcousticDeliveryRecord>();
  private readonly handledAckIds = new Set<string>();

  getHistory(): AcousticDeliveryRecord[] {
    return Array.from(this.history.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
  }

  getRecord(messageId: string): AcousticDeliveryRecord | undefined {
    return this.history.get(messageId);
  }

  clear(): void {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
    }
    this.pending.clear();
    this.history.clear();
    this.handledAckIds.clear();
  }

  /**
   * Registers an outbound message ID and waits up to `timeoutMs` for a matching
   * acoustic ACK/NACK received via microphone.
   */
  waitForAck(params: {
    messageId: string;
    encounterId?: string;
    attempt: number;
    maxAttempts: number;
    timeoutMs?: number;
  }): Promise<AcousticDeliveryRecord> {
    const existingPending = this.pending.get(params.messageId);
    if (existingPending) {
      clearTimeout(existingPending.timer);
      this.pending.delete(params.messageId);
    }

    const timeoutMs = params.timeoutMs ?? 12000;
    const record: AcousticDeliveryRecord = {
      messageId: params.messageId,
      encounterId: params.encounterId,
      attempts: params.attempt,
      maxAttempts: params.maxAttempts,
      status: 'AWAITING_ACK',
      updatedAt: new Date().toISOString(),
    };
    this.history.set(params.messageId, record);

    return new Promise<AcousticDeliveryRecord>((resolve) => {
      const timer = setTimeout(() => {
        const current = this.pending.get(params.messageId);
        if (!current) return;
        this.pending.delete(params.messageId);
        const timedOut: AcousticDeliveryRecord = {
          ...current.record,
          status: 'TIMED_OUT',
          reason: `No acoustic ACK received within ${Math.round(timeoutMs / 1000)}s.`,
          updatedAt: new Date().toISOString(),
        };
        this.history.set(params.messageId, timedOut);
        resolve(timedOut);
      }, timeoutMs);

      this.pending.set(params.messageId, {
        record,
        startedAtMs: Date.now(),
        resolve,
        timer,
      });
    });
  }

  /**
   * Correlates an incoming decoded ACK/NACK frame with any waiting outbound message.
   */
  handleIncomingAck(ack: AcousticAckMessage): boolean {
    if (this.handledAckIds.has(ack.id)) {
      return false; // Duplicate ACK suppressed
    }
    this.handledAckIds.add(ack.id);

    const entry = this.pending.get(ack.mid);
    if (!entry) {
      return false;
    }

    clearTimeout(entry.timer);
    this.pending.delete(ack.mid);

    const updated: AcousticDeliveryRecord = {
      ...entry.record,
      status: ack.t === 'K' ? 'ACKNOWLEDGED' : 'NACKED',
      ackMessageId: ack.id,
      ackRttMs: Math.max(0, Date.now() - entry.startedAtMs),
      reason: ack.rsn,
      updatedAt: new Date().toISOString(),
    };
    this.history.set(ack.mid, updated);
    entry.resolve(updated);
    return true;
  }
}

/**
 * Transmits a payload via speaker and waits for an acoustic ACK, retrying up to
 * `maxAttempts` times in half-duplex sequence.
 */
export async function transmitWithAcousticRetry(params: {
  payload: AcousticPayload;
  coordinator: AcousticAckCoordinator;
  maxAttempts?: number;
  ackTimeoutMs?: number;
  retryIntervalMs?: number;
  txOptions?: TransmitAcousticOptions;
}): Promise<AcousticDeliveryRecord> {
  const maxAttempts = Math.max(1, params.maxAttempts ?? 2);
  const retryIntervalMs = Math.max(0, params.retryIntervalMs ?? 400);
  const encounterId = params.payload.t === 'A' ? params.payload.e : undefined;

  let lastRecord: AcousticDeliveryRecord = {
    messageId: params.payload.id,
    encounterId,
    attempts: 0,
    maxAttempts,
    status: 'PENDING',
    updatedAt: new Date().toISOString(),
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (attempt > 1 && retryIntervalMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryIntervalMs));
    }
    const ackPromise = params.coordinator.waitForAck({
      messageId: params.payload.id,
      encounterId,
      attempt,
      maxAttempts,
      timeoutMs: params.ackTimeoutMs ?? 12000,
    });

    await transmitAcousticPayload(params.payload, params.txOptions);
    lastRecord = await ackPromise;
    if (lastRecord.status === 'ACKNOWLEDGED' || lastRecord.status === 'NACKED') {
      return lastRecord;
    }
  }

  return lastRecord;
}

/**
 * Sends a reverse acoustic ACK (or NACK) from the receiving device back to the sender.
 */
export async function sendAcousticAckResponse(params: {
  originalMessageId: string;
  encounterId?: string;
  seq: number;
  kind?: 'K' | 'N';
  reason?: string;
  txOptions?: TransmitAcousticOptions;
}): Promise<AcousticAckMessage> {
  const ack = buildAcousticAck({
    originalMessageId: params.originalMessageId,
    encounterId: params.encounterId,
    seq: params.seq,
    kind: params.kind ?? 'K',
    reason: params.reason,
  });
  await transmitAcousticPayload(ack, params.txOptions);
  return ack;
}
