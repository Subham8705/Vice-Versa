import { beforeEach, describe, expect, it } from 'vitest';
import { AdaptiveAcousticController } from '../acoustic/acousticAdaptive';
import { AcousticAckCoordinator } from '../acoustic/acousticAcknowledgement';
import { AcousticMessageValidator } from '../acoustic/acousticMessageValidator';
import {
  decodeWaveformToFrames,
  encodeBytesToWaveform,
  resampleMonoFloat32,
} from '../acoustic/acousticModem';
import {
  buildAcousticAck,
  buildCompactAcousticAlert,
  deserializeAcousticFrame,
  serializeAcousticFrame,
  type AcousticTestMessage,
} from '../acoustic/acousticProtocol';
import {
  LoraTelemetrySimulationEngine,
  computeSimulatedLoraMetrics,
  createDefaultLoraConfig,
} from '../lib/../loraTelemetrySimulator';
import { clearProvisionedQRKeys, provisionQRHandoverPassphrase } from '../qrHandover';

describe('ggwave Acoustic Modem, Protocol & Live LoRa Telemetry Simulator', () => {
  beforeEach(async () => {
    await provisionQRHandoverPassphrase('shared-acoustic-agency-secret');
  });

  it('1. Round-trips a standalone speaker-to-mic test message through ggwave-js DSP', async () => {
    const testMsg: AcousticTestMessage = {
      v: 1,
      t: 'T',
      id: 'TST-001',
      txt: 'PING-ANDROID',
      ts: Math.floor(Date.now() / 1000),
      dev: 'LAPTOP',
    };

    const frame = await serializeAcousticFrame(testMsg);
    const waveform = encodeBytesToWaveform(frame, {
      sampleRate: 48000,
      protocol: 'AUDIBLE_FASTEST',
      volume: 50,
    });
    expect(waveform.length).toBeGreaterThan(1000);

    const decodedFrames = decodeWaveformToFrames(waveform, { sampleRate: 48000 });
    expect(decodedFrames).toHaveLength(1);

    const parsed = await deserializeAcousticFrame(decodedFrames[0]);
    expect(parsed).toEqual(testMsg);
  });

  it('2. Round-trips an encrypted compact emergency alert and ACK through ggwave-js', async () => {
    const alert = buildCompactAcousticAlert({
      messageId: 'AC-101',
      patientRef: 'PAT-101',
      encounterId: 'ENC-101',
      priority: 'CRITICAL',
      vitals: { bp: '90/58', hr: 130, o2: 88, gcs: 11 },
      eta: '5m',
      seq: 1,
      deviceId: 'AMB-01',
    });

    const frame = await serializeAcousticFrame(alert);
    // Must stay within ggwave single-frame limit
    expect(frame.byteLength).toBeLessThanOrEqual(136);

    const waveform = encodeBytesToWaveform(frame, {
      sampleRate: 48000,
      protocol: 'AUDIBLE_FASTEST',
    });
    const decodedFrames = decodeWaveformToFrames(waveform, { sampleRate: 48000 });
    expect(decodedFrames).toHaveLength(1);

    const decodedAlert = await deserializeAcousticFrame(decodedFrames[0]);
    expect(decodedAlert).toEqual(alert);

    // Reverse ACK round trip
    const ack = buildAcousticAck({
      originalMessageId: alert.id,
      encounterId: alert.e,
      seq: alert.seq,
      kind: 'K',
      deviceId: 'ED-PHONE',
    });
    const ackFrame = await serializeAcousticFrame(ack);
    const ackWave = encodeBytesToWaveform(ackFrame, {
      sampleRate: 48000,
      protocol: 'AUDIBLE_FASTEST',
    });
    const decodedAckFrames = decodeWaveformToFrames(ackWave, { sampleRate: 48000 });
    expect(decodedAckFrames).toHaveLength(1);
    const decodedAck = await deserializeAcousticFrame(decodedAckFrames[0]);
    expect(decodedAck).toEqual(ack);
  });

  it('3. Rejects tampered frames, wrong authentication keys, and missing keys', async () => {
    const alert = buildCompactAcousticAlert({
      messageId: 'AC-SEC-1',
      patientRef: 'PAT-SEC',
      encounterId: 'ENC-SEC',
      priority: 'URGENT',
      seq: 1,
    });
    const frame = await serializeAcousticFrame(alert);

    // Tamper with ciphertext byte
    const tampered = new Uint8Array(frame);
    tampered[tampered.length - 5] ^= 0xff;
    await expect(deserializeAcousticFrame(tampered)).rejects.toThrow(
      /authentication tag verification failed/i
    );

    // Wrong key
    await provisionQRHandoverPassphrase('wrong-hospital-passphrase');
    await expect(deserializeAcousticFrame(frame)).rejects.toThrow(
      /authentication tag verification failed/i
    );

    // Missing key
    clearProvisionedQRKeys({ disableAutoProvision: true });
    await expect(deserializeAcousticFrame(frame)).rejects.toThrow(
      /Secure connection setup required/i
    );
  });

  it('4. Validator rejects duplicates, expired timestamps, unsupported versions, and out-of-order sequences', () => {
    const validator = new AcousticMessageValidator();
    const nowSec = Math.floor(Date.now() / 1000);

    const validAlert = buildCompactAcousticAlert({
      messageId: 'AC-VAL-1',
      patientRef: 'PAT-VAL',
      encounterId: 'ENC-VAL',
      priority: 'PRIORITY',
      seq: 2,
      deviceId: 'AMB-V1',
      timestampSec: nowSec,
    });

    expect(validator.validate(validAlert, nowSec * 1000).valid).toBe(true);
    // Duplicate ID
    expect(validator.validate(validAlert, nowSec * 1000).valid).toBe(false);

    // Out-of-order sequence
    const oldSeq = { ...validAlert, id: 'AC-VAL-2', seq: 1 };
    expect(validator.validate(oldSeq, nowSec * 1000).valid).toBe(false);

    // Expired message (10 min old)
    const expired = { ...validAlert, id: 'AC-VAL-3', seq: 3, ts: nowSec - 600 };
    expect(validator.validate(expired, nowSec * 1000).valid).toBe(false);

    // Unsupported version
    const badVer = { ...validAlert, v: 99 } as unknown as AcousticTestMessage;
    expect(validator.validate(badVer, nowSec * 1000).valid).toBe(false);
  });

  it('5. AcousticAckCoordinator handles ACK, NACK, duplicate suppression, and timeout', async () => {
    const coord = new AcousticAckCoordinator();

    const pAck = coord.waitForAck({
      messageId: 'MSG-A',
      encounterId: 'ENC-A',
      attempt: 1,
      maxAttempts: 2,
      timeoutMs: 1000,
    });
    const ack = buildAcousticAck({ originalMessageId: 'MSG-A', seq: 1, kind: 'K' });
    expect(coord.handleIncomingAck(ack)).toBe(true);
    // Duplicate ACK suppressed
    expect(coord.handleIncomingAck(ack)).toBe(false);
    const resAck = await pAck;
    expect(resAck.status).toBe('ACKNOWLEDGED');

    const pTimeout = coord.waitForAck({
      messageId: 'MSG-B',
      encounterId: 'ENC-B',
      attempt: 1,
      maxAttempts: 1,
      timeoutMs: 30,
    });
    const resTimeout = await pTimeout;
    expect(resTimeout.status).toBe('TIMED_OUT');
  });

  it('6. LoRa telemetry simulator produces reproducible RF metrics and PDR statistics', () => {
    const cfg = createDefaultLoraConfig();
    const near = computeSimulatedLoraMetrics({ ...cfg, distanceKm: 1.0, packetLossProbabilityPct: 0 }, 0.9);
    const far = computeSimulatedLoraMetrics({ ...cfg, distanceKm: 12.0, packetLossProbabilityPct: 0 }, 0.9);
    expect(near.rssiDbm).toBeGreaterThan(far.rssiDbm);

    const engine = new LoraTelemetrySimulationEngine({ packetLossProbabilityPct: 0 });
    engine.step('Beacon 1');
    engine.step('Beacon 2');
    const stats = engine.getStats();
    expect(stats.totalAttempts).toBe(2);
    expect(stats.deliveredCount).toBe(2);
    expect(stats.packetDeliveryRatioPct).toBe(100);
    expect(stats.history).toHaveLength(2);
  });

  it('7. Resamples 44.1 kHz hardware microphone input to 48 kHz and decodes ggwave cleanly', async () => {
    const testMsg: AcousticTestMessage = {
      v: 1,
      t: 'T',
      id: 'TST-44K',
      txt: '44100HZ-OK',
      ts: Math.floor(Date.now() / 1000),
      dev: 'PHONE',
    };
    const frame = await serializeAcousticFrame(testMsg);
    const wave48k = encodeBytesToWaveform(frame, {
      sampleRate: 48000,
      protocol: 'AUDIBLE_FAST',
    });
    // Simulate a 44.1 kHz hardware microphone stream
    const wave44k = resampleMonoFloat32(wave48k, 48000, 44100);
    const decodedFrames = decodeWaveformToFrames(wave44k, { sampleRate: 44100 });
    expect(decodedFrames).toHaveLength(1);
    const parsed = await deserializeAcousticFrame(decodedFrames[0]);
    expect(parsed).toEqual(testMsg);
  });

  it('8. AdaptiveAcousticController adapts protocol & recommends QR fallback after consecutive failures', () => {
    const adaptive = new AdaptiveAcousticController();
    expect(adaptive.getAdaptedPlan('AUDIBLE_FAST').protocol).toBe('AUDIBLE_FAST');
    expect(adaptive.getAdaptedPlan('AUDIBLE_FAST').recommendFallback).toBe(false);

    adaptive.recordDecodeFailure();
    const stepped = adaptive.getAdaptedPlan('AUDIBLE_FAST');
    expect(stepped.protocol).toBe('AUDIBLE_NORMAL');
    expect(stepped.maxAttempts).toBe(3);

    adaptive.recordAckTimeout();
    adaptive.recordAckTimeout();
    const fallbackPlan = adaptive.getAdaptedPlan('AUDIBLE_FAST');
    expect(fallbackPlan.linkHealthy).toBe(false);
    expect(fallbackPlan.recommendFallback).toBe(true);
    expect(adaptive.getQuality().packetLossPct).toBe(100);
  });
});
