import type { AcousticProtocolOption } from './acousticModem';

export interface MeasuredAcousticQuality {
  micInputRms: number;
  decodeSuccessCount: number;
  decodeFailureCount: number;
  ackSuccessCount: number;
  ackTimeoutCount: number;
  consecutiveFailures: number;
  lastAckRttMs: number | null;
  avgAckRttMs: number | null;
  decodeSuccessRatePct: number;
  ackSuccessRatePct: number;
  packetLossPct: number;
}

export interface AdaptiveAcousticPlan {
  protocol: AcousticProtocolOption;
  maxAttempts: number;
  retryIntervalMs: number;
  linkHealthy: boolean;
  recommendFallback: boolean;
  statusNote: string;
}

/**
 * Adapts ggwave protocol, retry count, and retry interval using ONLY real
 * measured acoustic metrics (mic RMS, decode failures, ACK timeouts, RTT).
 * Never fabricates RSSI, SNR, or distance.
 */
export class AdaptiveAcousticController {
  private micInputRms = 0;
  private decodeSuccessCount = 0;
  private decodeFailureCount = 0;
  private ackSuccessCount = 0;
  private ackTimeoutCount = 0;
  private consecutiveFailures = 0;
  private lastAckRttMs: number | null = null;
  private ackRttTotalMs = 0;

  recordMicLevel(rms: number): void {
    this.micInputRms = Number(rms.toFixed(4));
  }

  recordDecodeSuccess(): void {
    this.decodeSuccessCount += 1;
    this.consecutiveFailures = 0;
  }

  recordDecodeFailure(): void {
    this.decodeFailureCount += 1;
    this.consecutiveFailures += 1;
  }

  recordAckSuccess(rttMs: number): void {
    this.ackSuccessCount += 1;
    this.consecutiveFailures = 0;
    this.lastAckRttMs = Math.max(0, Math.round(rttMs));
    this.ackRttTotalMs += this.lastAckRttMs;
  }

  recordAckTimeout(): void {
    this.ackTimeoutCount += 1;
    this.consecutiveFailures += 1;
  }

  getQuality(): MeasuredAcousticQuality {
    const totalDecodes = this.decodeSuccessCount + this.decodeFailureCount;
    const totalAcks = this.ackSuccessCount + this.ackTimeoutCount;

    const decodeSuccessRatePct =
      totalDecodes > 0 ? Math.round((this.decodeSuccessCount / totalDecodes) * 100) : 100;
    const ackSuccessRatePct =
      totalAcks > 0 ? Math.round((this.ackSuccessCount / totalAcks) * 100) : 100;
    const packetLossPct = totalAcks > 0 ? Math.round((this.ackTimeoutCount / totalAcks) * 100) : 0;
    const avgAckRttMs =
      this.ackSuccessCount > 0 ? Math.round(this.ackRttTotalMs / this.ackSuccessCount) : null;

    return {
      micInputRms: this.micInputRms,
      decodeSuccessCount: this.decodeSuccessCount,
      decodeFailureCount: this.decodeFailureCount,
      ackSuccessCount: this.ackSuccessCount,
      ackTimeoutCount: this.ackTimeoutCount,
      consecutiveFailures: this.consecutiveFailures,
      lastAckRttMs: this.lastAckRttMs,
      avgAckRttMs,
      decodeSuccessRatePct,
      ackSuccessRatePct,
      packetLossPct,
    };
  }

  getAdaptedPlan(preferredProtocol: AcousticProtocolOption = 'AUDIBLE_FAST'): AdaptiveAcousticPlan {
    const q = this.getQuality();

    if (this.consecutiveFailures >= 3 || (q.ackTimeoutCount >= 2 && q.ackSuccessRatePct < 40)) {
      return {
        protocol: 'AUDIBLE_NORMAL',
        maxAttempts: 3,
        retryIntervalMs: 1200,
        linkHealthy: false,
        recommendFallback: true,
        statusNote:
          'Acoustic link unreliable after consecutive failures — switched to slower high-reliability mode; Encrypted QR fallback recommended.',
      };
    }

    if (this.consecutiveFailures >= 1 || this.decodeFailureCount > 0) {
      return {
        protocol: 'AUDIBLE_NORMAL',
        maxAttempts: 3,
        retryIntervalMs: 800,
        linkHealthy: true,
        recommendFallback: false,
        statusNote:
          'Detected decode/ACK retry — stepping down to Audible Normal (DSS) with 3 attempts.',
      };
    }

    return {
      protocol: preferredProtocol,
      maxAttempts: 2,
      retryIntervalMs: 400,
      linkHealthy: true,
      recommendFallback: false,
      statusNote: 'Acoustic link nominal.',
    };
  }

  reset(): void {
    this.micInputRms = 0;
    this.decodeSuccessCount = 0;
    this.decodeFailureCount = 0;
    this.ackSuccessCount = 0;
    this.ackTimeoutCount = 0;
    this.consecutiveFailures = 0;
    this.lastAckRttMs = null;
    this.ackRttTotalMs = 0;
  }
}
