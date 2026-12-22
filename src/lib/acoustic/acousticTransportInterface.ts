/**
 * Codebook-agnostic acoustic byte transport boundary.
 *
 * A separate medical codebook module can plug into this interface without
 * modifying ggwave modulation, Web Audio capture/playback, AES-256-GCM
 * authentication, or half-duplex ACK/retry handling.
 *
 * IMPORTANT:
 * - This layer treats `payloadBytes` as an opaque `Uint8Array`.
 * - It does NOT define, parse, or assume any medical codebook mappings or versions.
 * - Encryption and authentication are handled at the acoustic transport/protocol
 *   layer (AES-256-GCM), never delegated to codebook encoding.
 */

export interface AcousticByteRxMeta {
  messageId: string;
  receivedAt: string;
  bytesLength: number;
  deviceId: string;
}

export interface AcousticByteTxResult {
  messageId: string;
  bytesLength: number;
  durationMs: number;
  acknowledged: boolean;
  attempts: number;
  ackRttMs?: number;
  failureReason?: string;
}

export interface IAcousticByteTransport {
  /**
   * Encrypts (AES-256-GCM), frames, modulates via ggwave, plays through speaker,
   * and waits for an acoustic ACK from the receiving device.
   */
  sendOpaqueBytes(
    payloadBytes: Uint8Array,
    options?: {
      maxAttempts?: number;
      ackTimeoutMs?: number;
    }
  ): Promise<AcousticByteTxResult>;

  /**
   * Registers a handler invoked only after ggwave demodulation, AES-256-GCM
   * tag verification, and replay/sequence validation succeed.
   */
  onOpaqueBytesReceived(
    handler: (payloadBytes: Uint8Array, meta: AcousticByteRxMeta) => Promise<void> | void
  ): () => void;
}
