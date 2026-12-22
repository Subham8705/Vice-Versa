import { aes256GcmDecryptFallback, aes256GcmEncryptFallback } from '../aesGcmFallback';
import { getActiveProvisionedKeyBytes, hasProvisionedQRKey } from '../qrHandover';
import type { RadioPriority } from '../types';

export const ACOUSTIC_MAGIC = 0xf2;
export const ACOUSTIC_PROTOCOL_VERSION = 1;
export const ACOUSTIC_MESSAGE_TTL_MS = 5 * 60 * 1000; // 5 minutes replay window

export type AcousticFrameType = 'T' | 'A' | 'K' | 'N';

export interface AcousticTestMessage {
  v: 1;
  t: 'T';
  id: string;
  txt: string;
  ts: number; // epoch seconds
  dev: string;
}

export interface AcousticEmergencyAlert {
  v: 1;
  t: 'A';
  id: string;
  p: string; // pseudonymous patientRef (never full name)
  e: string; // encounterId
  pr: 'C' | 'U' | 'P';
  vt?: {
    bp?: string;
    hr?: number;
    o2?: number;
    gcs?: number;
  };
  eta?: string;
  ts: number; // epoch seconds
  seq: number;
  dev: string;
}

export interface AcousticAckMessage {
  v: 1;
  t: 'K' | 'N';
  id: string; // ACK/NACK message ID
  mid: string; // Original message ID being acknowledged
  e?: string; // encounterId
  seq: number;
  ts: number; // epoch seconds
  dev: string;
  rsn?: string;
}

export type AcousticPayload = AcousticTestMessage | AcousticEmergencyAlert | AcousticAckMessage;

function toCompactPriority(p: RadioPriority): 'C' | 'U' | 'P' {
  if (p === 'CRITICAL') return 'C';
  if (p === 'URGENT') return 'U';
  return 'P';
}

export function fromCompactPriority(p: 'C' | 'U' | 'P'): RadioPriority {
  if (p === 'C') return 'CRITICAL';
  if (p === 'U') return 'URGENT';
  return 'PRIORITY';
}

export function getOrCreateAcousticDeviceId(): string {
  const key = 'f2r_acoustic_device_id';
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const existing = window.localStorage.getItem(key);
      if (existing) return existing;
      const created = `DEV-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      window.localStorage.setItem(key, created);
      return created;
    } catch {
      // ignore storage errors
    }
  }
  return 'DEV-LOCAL';
}

export function buildCompactAcousticAlert(params: {
  messageId: string;
  patientRef: string;
  encounterId: string;
  priority: RadioPriority;
  vitals?: { bp?: string; hr?: number; o2?: number; gcs?: number };
  eta?: string;
  seq: number;
  deviceId?: string;
  timestampSec?: number;
}): AcousticEmergencyAlert {
  const alert: AcousticEmergencyAlert = {
    v: 1,
    t: 'A',
    id: params.messageId,
    p: params.patientRef,
    e: params.encounterId,
    pr: toCompactPriority(params.priority),
    ts: params.timestampSec ?? Math.floor(Date.now() / 1000),
    seq: params.seq,
    dev: params.deviceId ?? getOrCreateAcousticDeviceId(),
  };
  if (params.vitals && Object.values(params.vitals).some((v) => v !== undefined)) {
    alert.vt = params.vitals;
  }
  if (params.eta) {
    alert.eta = params.eta.slice(0, 8);
  }
  return alert;
}

export function buildAcousticAck(params: {
  originalMessageId: string;
  encounterId?: string;
  seq: number;
  kind?: 'K' | 'N';
  reason?: string;
  deviceId?: string;
}): AcousticAckMessage {
  return {
    v: 1,
    t: params.kind ?? 'K',
    id: `ACK-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
    mid: params.originalMessageId,
    ...(params.encounterId ? { e: params.encounterId } : {}),
    seq: params.seq,
    ts: Math.floor(Date.now() / 1000),
    dev: params.deviceId ?? getOrCreateAcousticDeviceId(),
    ...(params.reason ? { rsn: params.reason.slice(0, 24) } : {}),
  };
}

function packCompactPayload(payload: AcousticPayload): unknown {
  if (payload.t === 'A') {
    return [
      payload.id,
      payload.p,
      payload.e,
      payload.pr,
      payload.ts,
      payload.seq,
      payload.dev,
      payload.vt?.bp ?? '',
      payload.vt?.hr ?? null,
      payload.vt?.o2 ?? null,
      payload.vt?.gcs ?? null,
      payload.eta ?? '',
    ];
  }
  if (payload.t === 'K' || payload.t === 'N') {
    return [
      payload.id,
      payload.mid,
      payload.e ?? '',
      payload.seq,
      payload.ts,
      payload.dev,
      payload.rsn ?? '',
    ];
  }
  return payload;
}

function unpackCompactPayload(typeChar: AcousticFrameType, raw: unknown): AcousticPayload {
  if (typeChar === 'A' && Array.isArray(raw)) {
    const [id, p, e, pr, ts, seq, dev, bp, hr, o2, gcs, eta] = raw as [
      string,
      string,
      string,
      'C' | 'U' | 'P',
      number,
      number,
      string,
      string,
      number | null,
      number | null,
      number | null,
      string,
    ];
    const vt: AcousticEmergencyAlert['vt'] = {};
    if (bp) vt.bp = bp;
    if (hr !== null && hr !== undefined) vt.hr = hr;
    if (o2 !== null && o2 !== undefined) vt.o2 = o2;
    if (gcs !== null && gcs !== undefined) vt.gcs = gcs;

    const alert: AcousticEmergencyAlert = {
      v: 1,
      t: 'A',
      id,
      p,
      e,
      pr,
      ts,
      seq,
      dev,
    };
    if (Object.keys(vt).length > 0) alert.vt = vt;
    if (eta) alert.eta = eta;
    return alert;
  }

  if ((typeChar === 'K' || typeChar === 'N') && Array.isArray(raw)) {
    const [id, mid, e, seq, ts, dev, rsn] = raw as [
      string,
      string,
      string,
      number,
      number,
      string,
      string,
    ];
    return {
      v: 1,
      t: typeChar,
      id,
      mid,
      ...(e ? { e } : {}),
      seq,
      ts,
      dev,
      ...(rsn ? { rsn } : {}),
    };
  }

  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid acoustic payload structure.');
  }
  return raw as AcousticPayload;
}

/**
 * Serializes and (for clinical telemetry/ACKs) AES-256-GCM encrypts an acoustic frame.
 * Wire layout:
 *   - Plaintext Test ('T'): [0xF2, 0x01, 'T', ...utf8Json]
 *   - Authenticated Encrypted ('A'|'K'|'N'): [0xF2, 0x01, typeByte, 12B IV, ...ciphertext+16B tag]
 */
export async function serializeAcousticFrame(
  payload: AcousticPayload,
  options: { encryptTestMessage?: boolean } = {}
): Promise<Uint8Array> {
  const compact = packCompactPayload(payload);
  const jsonBytes = new TextEncoder().encode(JSON.stringify(compact));
  const shouldEncrypt = payload.t !== 'T' || Boolean(options.encryptTestMessage);

  if (!shouldEncrypt) {
    const out = new Uint8Array(3 + jsonBytes.byteLength);
    out[0] = ACOUSTIC_MAGIC;
    out[1] = ACOUSTIC_PROTOCOL_VERSION;
    out[2] = payload.t.charCodeAt(0);
    out.set(jsonBytes, 3);
    return out;
  }

  if (!hasProvisionedQRKey()) {
    throw new Error('Secure connection setup required. Please contact your administrator.');
  }
  const keyBytes = getActiveProvisionedKeyBytes();
  const iv = new Uint8Array(12);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(iv);
  } else {
    for (let i = 0; i < 12; i++) iv[i] = Math.floor(Math.random() * 256);
  }

  const header = new Uint8Array([ACOUSTIC_MAGIC, ACOUSTIC_PROTOCOL_VERSION, payload.t.charCodeAt(0)]);
  const ctWithTag = aes256GcmEncryptFallback(keyBytes, iv, header, jsonBytes);

  const out = new Uint8Array(3 + 12 + ctWithTag.byteLength);
  out.set(header, 0);
  out.set(iv, 3);
  out.set(ctWithTag, 15);
  return out;
}

/**
 * Parses and authenticates a decoded ggwave byte frame.
 * Rejects unsupported protocol versions, invalid magic bytes, or failed AES-GCM tags.
 */
export async function deserializeAcousticFrame(
  frame: Uint8Array,
  options: { decryptTestMessage?: boolean } = {}
): Promise<AcousticPayload> {
  if (frame.byteLength < 6) {
    throw new Error('Acoustic frame too short.');
  }
  if (frame[0] !== ACOUSTIC_MAGIC) {
    throw new Error('Unrecognized acoustic frame header.');
  }
  const version = frame[1];
  if (version !== ACOUSTIC_PROTOCOL_VERSION) {
    throw new Error(`Unsupported acoustic protocol version: ${version}.`);
  }

  const typeChar = String.fromCharCode(frame[2]);
  if (typeChar !== 'T' && typeChar !== 'A' && typeChar !== 'K' && typeChar !== 'N') {
    throw new Error(`Unsupported acoustic frame type: ${typeChar}.`);
  }

  const isEncrypted = typeChar !== 'T' || Boolean(options.decryptTestMessage);
  let jsonBytes: Uint8Array;

  if (!isEncrypted) {
    jsonBytes = frame.subarray(3);
  } else {
    if (!hasProvisionedQRKey()) {
      throw new Error('Secure connection setup required. Please contact your administrator.');
    }
    if (frame.byteLength < 3 + 12 + 16 + 2) {
      throw new Error('Encrypted acoustic frame truncated.');
    }
    const header = frame.subarray(0, 3);
    const iv = frame.subarray(3, 15);
    const ctWithTag = frame.subarray(15);
    const keyBytes = getActiveProvisionedKeyBytes();
    try {
      jsonBytes = aes256GcmDecryptFallback(keyBytes, iv, header, ctWithTag);
    } catch {
      throw new Error('Acoustic authentication tag verification failed.');
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(jsonBytes));
  } catch {
    throw new Error('Malformed JSON in acoustic payload.');
  }

  return unpackCompactPayload(typeChar, parsed);
}
