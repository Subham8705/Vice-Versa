import QRCode from 'qrcode';
import {
  acknowledgeHandoverByDoctor,
  getDB,
  getHandoverById,
} from './db';
import { sha256 } from './chain';
import { nextHLCTimestamp } from './hlc';
import { displayOrUnknown, formatTimeHHMM } from './fhir';
import type {
  AuthenticatedClinician,
  ConfirmedRecord,
  PatientClinicalProfile,
  QRAccessLogEntry,
  QRAccessOutcome,
  QRTokenRecord,
  QRTokenStatus,
  UnifiedClinicalHandoverRecord,
  UserRole,
  VitalSignObservation,
} from './types';

export const DEFAULT_QR_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
export const DEFAULT_HOSPITAL_NAME = 'Trauma Bay 1 · Metro General ED';

export const DOCTOR_RECORD_ALLOWED_ROLES: ReadonlyArray<UserRole> = [
  'ATTENDING_DOCTOR',
  'ED_PHYSICIAN',
  'RESIDENT_DOCTOR',
];

export const QR_ADMIN_ALLOWED_ROLES: ReadonlyArray<UserRole> = [
  'ED_PHYSICIAN',
  'ATTENDING_DOCTOR',
];

export const HANDOVER_ACK_ALLOWED_ROLES: ReadonlyArray<UserRole> = [
  'ATTENDING_DOCTOR',
  'ED_PHYSICIAN',
];

export interface DemoClinicianAccount {
  userId: string;
  displayName: string;
  role: UserRole;
  pin: string;
  department: string;
}

export const DEMO_CLINICIAN_ACCOUNTS: DemoClinicianAccount[] = [
  {
    userId: 'DR-402',
    displayName: 'Dr. Maya Lin',
    role: 'ATTENDING_DOCTOR',
    pin: '2468',
    department: 'Emergency Medicine',
  },
  {
    userId: 'ED-101',
    displayName: 'Dr. Alan Reyes',
    role: 'ED_PHYSICIAN',
    pin: '1357',
    department: 'Trauma Bay 1',
  },
  {
    userId: 'RES-209',
    displayName: 'Dr. Priya Nair',
    role: 'RESIDENT_DOCTOR',
    pin: '3690',
    department: 'Emergency Residency',
  },
  {
    userId: 'NUR-114',
    displayName: 'RN Samira Patel',
    role: 'TRIAGE_NURSE',
    pin: '1122',
    department: 'ED Triage (Limited Access)',
  },
  {
    userId: 'CLK-008',
    displayName: 'Jordan Vance',
    role: 'ADMIN_CLERK',
    pin: '0000',
    department: 'Admissions (No Clinical Access)',
  },
];

export class QRHandoverError extends Error {
  readonly code:
    | 'UNRECONCILED'
    | 'NOT_FOUND'
    | 'UNAUTHENTICATED'
    | 'UNAUTHORIZED'
    | 'EXPIRED'
    | 'REVOKED'
    | 'INVALID_TOKEN';

  constructor(
    code:
      | 'UNRECONCILED'
      | 'NOT_FOUND'
      | 'UNAUTHENTICATED'
      | 'UNAUTHORIZED'
      | 'EXPIRED'
      | 'REVOKED'
      | 'INVALID_TOKEN',
    message: string
  ) {
    super(message);
    this.name = 'QRHandoverError';
    this.code = code;
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encodes a complete patient handover snapshot into a compact, self-contained URL-safe token (`p_...`)
 * so scanning the QR on a separate phone (with empty IndexedDB) immediately renders all patient details.
 */
export function encodeHandoverQRPayload(
  handover: UnifiedClinicalHandoverRecord,
  meta?: { tokenId?: string; hospitalName?: string; expiresAt?: string }
): string {
  const p = handover.clinicalProfile;
  const compact = {
    v: 1,
    hid: handover.handoverId,
    pid: handover.patientId,
    iid: handover.incidentId,
    eid: handover.encounterId,
    tid: meta?.tokenId || '',
    hosp: meta?.hospitalName || p.paramedicDetails.hospitalDestination || DEFAULT_HOSPITAL_NAME,
    exp: meta?.expiresAt || '',
    st: handover.status,
    rec: handover.edReconciled ? 1 : 0,
    rat: handover.reconciledAt || '',
    rby: handover.reconciledBy || '',
    id: {
      n: p.identification.fullName,
      a: p.identification.age,
      au: p.identification.ageUnit,
      g: p.identification.gender,
      dob: p.identification.dateOfBirth,
      st: p.identification.identificationStatus,
    },
    em: {
      t: p.emergency.emergencyType,
      cc: p.emergency.chiefComplaint,
      loc: p.emergency.incidentLocation,
      dt: p.emergency.incidentDateTime,
      moi: p.emergency.mechanismOfInjury,
    },
    vit: p.vitals.slice(0, 5).map((v) => ({
      t: v.recordedAt,
      s: v.bloodPressureSystolic,
      d: v.bloodPressureDiastolic,
      hr: v.heartRate,
      rr: v.respiratoryRate,
      sp: v.spo2,
      tp: v.temperature,
      tu: v.temperatureUnit,
      g: v.gcs,
      bg: v.bloodGlucose,
    })),
    mh: {
      al: p.medicalHistory.knownAllergies,
      ec: p.medicalHistory.existingConditions,
      cm: p.medicalHistory.currentMedications,
      rh: p.medicalHistory.relevantHistory,
    },
    ca: {
      cl: p.clinicalAssessment.consciousnessLevel,
      aw: p.clinicalAssessment.airwayCondition,
      br: p.clinicalAssessment.breathingCondition,
      ci: p.clinicalAssessment.circulation,
      inj: p.clinicalAssessment.injuryObservations,
      sym: p.clinicalAssessment.symptoms,
      nt: p.clinicalAssessment.paramedicAssessmentNotes,
    },
    pm: {
      pid: p.paramedicDetails.paramedicId,
      aid: p.paramedicDetails.ambulanceId,
      dst: p.paramedicDetails.hospitalDestination,
      ht: p.paramedicDetails.handoverTime,
      nt: p.paramedicDetails.additionalHandoverNotes,
    },
    tx: handover.verifiedRecords.slice(0, 12).map((r) => ({
      p: r.isProcedure ? 1 : 0,
      d: r.isProcedure ? r.procedureName || r.drug : r.drug,
      ds: r.dose,
      u: r.unit,
      r: r.route,
      re: r.reason,
      t: r.administeredAt,
      det: r.additionalDetails || '',
      raw: r.rawText,
    })),
    nar: handover.paramedicNarrative,
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(compact));
  return `p_${bytesToBase64Url(jsonBytes)}`;
}

export interface DecodedHandoverQR {
  handover: UnifiedClinicalHandoverRecord;
  tokenId: string;
  hospitalName: string;
  expiresAt?: string;
}

/**
 * Decodes a self-contained `p_...` handover QR payload (or full URL containing `#/handover/p_...`)
 * into a structured UnifiedClinicalHandoverRecord without requiring local IndexedDB.
 */
export function decodeHandoverQRPayload(input: string): DecodedHandoverQR | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let normalized = trimmed;
  try {
    normalized = decodeURIComponent(trimmed);
  } catch {
    normalized = trimmed;
  }

  let encoded = '';
  if (/^p_[A-Za-z0-9_-]{16,}$/.test(normalized)) {
    encoded = normalized;
  } else {
    const match = /#\/(?:handover|emergency-record)\/(p_[A-Za-z0-9_-]{16,})/.exec(normalized) ||
      /\/(?:handover|emergency-record)\/(p_[A-Za-z0-9_-]{16,})/.exec(normalized);
    if (match) {
      encoded = match[1];
    }
  }

  if (!encoded) return null;

  try {
    const bytes = base64UrlToBytes(encoded.slice(2));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as any;
    if (!parsed || parsed.v !== 1 || !parsed.pid) return null;

    const nowIso = new Date().toISOString();
    const vitals: VitalSignObservation[] = Array.isArray(parsed.vit)
      ? parsed.vit.map((v: any, idx: number) => ({
          id: `qr-vit-${idx}`,
          recordedAt: v.t || nowIso,
          hlcTimestamp: `${Date.now()}:0001:QR`,
          bloodPressureSystolic: v.s ?? null,
          bloodPressureDiastolic: v.d ?? null,
          heartRate: v.hr ?? null,
          respiratoryRate: v.rr ?? null,
          spo2: v.sp ?? null,
          temperature: v.tp ?? null,
          temperatureUnit: v.tu === 'F' ? 'F' : 'C',
          gcs: v.g ?? null,
          bloodGlucose: v.bg ?? null,
          source: 'manual' as const,
        }))
      : [];

    const verifiedRecords: ConfirmedRecord[] = Array.isArray(parsed.tx)
      ? parsed.tx.map((t: any, idx: number) => ({
          id: `qr-tx-${idx}`,
          eventId: `qr-evt-${idx}`,
          hlcTimestamp: `${new Date(t.t || nowIso).getTime()}:0001:MEDIC-04`,
          patientId: parsed.pid,
          encounterId: parsed.eid || parsed.pid,
          drug: t.d || 'Treatment',
          procedureName: t.p ? t.d : null,
          isProcedure: Boolean(t.p),
          dose: typeof t.ds === 'number' ? t.ds : 0,
          unit: t.u || 'N/A',
          route: t.r || 'N/A',
          reason: t.re || 'other medical',
          administeredAt: t.t || nowIso,
          capturedAt: t.t || nowIso,
          rawText: t.raw || '',
          additionalDetails: t.det || undefined,
          previousHash: '0'.repeat(64),
          hash: `qr-hash-${idx}`,
          timestamp: new Date(t.t || nowIso).getTime(),
          safetyWarnings: [],
          safetyAcknowledged: true,
          verifiedByParamedic: true,
          edReconciled: Boolean(parsed.rec),
          isReconciled: Boolean(parsed.rec),
          syncStatus: parsed.rec ? 'SYNCED' : 'PENDING',
        }))
      : [];

    const clinicalProfile: PatientClinicalProfile = {
      patientId: parsed.pid,
      encounterId: parsed.eid || parsed.pid,
      identification: {
        patientId: parsed.pid,
        fullName: parsed.id?.n || '',
        age: parsed.id?.a ?? null,
        ageUnit: parsed.id?.au === 'months' ? 'months' : 'years',
        gender: parsed.id?.g || '',
        dateOfBirth: parsed.id?.dob || '',
        identificationStatus: parsed.id?.st === 'Identified' ? 'Identified' : 'Unidentified',
      },
      emergency: {
        incidentId: parsed.iid || '',
        emergencyType: parsed.em?.t || '',
        chiefComplaint: parsed.em?.cc || '',
        incidentLocation: parsed.em?.loc || '',
        incidentDateTime: parsed.em?.dt || '',
        mechanismOfInjury: parsed.em?.moi || '',
      },
      vitals,
      medicalHistory: {
        knownAllergies: parsed.mh?.al || '',
        existingConditions: parsed.mh?.ec || '',
        currentMedications: parsed.mh?.cm || '',
        relevantHistory: parsed.mh?.rh || '',
      },
      clinicalAssessment: {
        consciousnessLevel: parsed.ca?.cl || '',
        airwayCondition: parsed.ca?.aw || '',
        breathingCondition: parsed.ca?.br || '',
        circulation: parsed.ca?.ci || '',
        injuryObservations: parsed.ca?.inj || '',
        symptoms: parsed.ca?.sym || '',
        paramedicAssessmentNotes: parsed.ca?.nt || '',
      },
      paramedicDetails: {
        paramedicId: parsed.pm?.pid || '',
        ambulanceId: parsed.pm?.aid || '',
        hospitalDestination: parsed.pm?.dst || parsed.hosp || DEFAULT_HOSPITAL_NAME,
        handoverTime: parsed.pm?.ht || '',
        additionalHandoverNotes: parsed.pm?.nt || '',
      },
      verifiedByParamedic: true,
      updatedAt: nowIso,
      hlcTimestamp: `${Date.now()}:0001:QR`,
    };

    const handover: UnifiedClinicalHandoverRecord = {
      handoverId: parsed.hid || `HND-${parsed.pid}`,
      patientId: parsed.pid,
      encounterId: parsed.eid || parsed.pid,
      incidentId: parsed.iid || '',
      hlcTimestamp: `${Date.now()}:0001:QR`,
      createdAt: nowIso,
      updatedAt: nowIso,
      status: parsed.st || (parsed.rec ? 'RECONCILED' : 'SUBMITTED'),
      edReconciled: Boolean(parsed.rec),
      reconciledAt: parsed.rat || undefined,
      reconciledBy: parsed.rby || undefined,
      doctorAcknowledged: parsed.st === 'ACKNOWLEDGED',
      clinicalProfile,
      verifiedRecords,
      provenanceSummary: {
        aiExtractedCount: verifiedRecords.length,
        manualCount: vitals.length,
        humanVerifiedCount: verifiedRecords.length + 1,
        notes: [],
      },
      paramedicNarrative: parsed.nar || '',
      clinicalSummaryText: '',
      fhirBundle: null,
    };

    return {
      handover,
      tokenId: parsed.tid || 'PORTABLE-QR',
      hospitalName: parsed.hosp || DEFAULT_HOSPITAL_NAME,
      expiresAt: parsed.exp || undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Formats a clean, phone-camera-readable clinical text card for offline/localhost scanning
 * so any phone camera immediately displays all paramedic-entered patient details without a backend.
 */
export function formatHandoverQRText(
  handover: UnifiedClinicalHandoverRecord,
  hospitalName: string = DEFAULT_HOSPITAL_NAME
): string {
  const p = handover.clinicalProfile;
  const v = p.vitals[0];
  const meds = handover.verifiedRecords.filter((r) => !r.isProcedure);
  const procs = handover.verifiedRecords.filter((r) => r.isProcedure);

  const name = displayOrUnknown(
    p.identification.fullName,
    p.identification.identificationStatus === 'Unidentified' ? 'Unknown (Unidentified)' : 'Unknown'
  );
  const age =
    p.identification.age !== null
      ? `${p.identification.age} ${p.identification.ageUnit}`
      : 'Unknown';
  const sex = displayOrUnknown(p.identification.gender, 'Unknown');

  const vitalsStr = v
    ? `BP ${v.bloodPressureSystolic ?? '--'}/${v.bloodPressureDiastolic ?? '--'} | HR ${v.heartRate ?? '--'} | RR ${v.respiratoryRate ?? '--'} | SpO2 ${v.spo2 ?? '--'}% | Temp ${v.temperature ?? '--'}°${v.temperatureUnit} | GCS ${v.gcs ?? '--'}${v.bloodGlucose !== null ? ` | BGL ${v.bloodGlucose}` : ''}`
    : 'Not Recorded';

  const medsStr =
    meds.length > 0
      ? meds
          .map(
            (m) =>
              `${m.drug}${m.unit !== 'N/A' ? ` ${m.dose}${m.unit}` : ''}${m.route !== 'N/A' ? ` ${m.route}` : ''} (${formatTimeHHMM(m.administeredAt)})`
          )
          .join('; ')
      : 'None';

  const procsStr =
    procs.length > 0
      ? procs
          .map((pr) => `${pr.procedureName || pr.drug} (${formatTimeHHMM(pr.administeredAt)})`)
          .join('; ')
      : 'None';

  return [
    `F2R EMERGENCY HANDOVER`,
    `Patient: ${name} | Age: ${age} | Sex: ${sex}`,
    `Patient ID: ${p.patientId} | Incident: ${displayOrUnknown(p.emergency.incidentId)}`,
    `Chief Complaint: ${displayOrUnknown(p.emergency.chiefComplaint)}`,
    `Emergency: ${displayOrUnknown(p.emergency.emergencyType)} | MOI: ${displayOrUnknown(p.emergency.mechanismOfInjury)}`,
    `Allergies: ${displayOrUnknown(p.medicalHistory.knownAllergies)}`,
    `Vitals: ${vitalsStr}`,
    `History: ${displayOrUnknown(p.medicalHistory.existingConditions)} | Home Meds: ${displayOrUnknown(p.medicalHistory.currentMedications)}`,
    `Assessment: AVPU=${displayOrUnknown(p.clinicalAssessment.consciousnessLevel, 'Unknown')} | Airway=${displayOrUnknown(p.clinicalAssessment.airwayCondition)} | Breathing=${displayOrUnknown(p.clinicalAssessment.breathingCondition)} | Circ=${displayOrUnknown(p.clinicalAssessment.circulation)}`,
    `Medications: ${medsStr}`,
    `Procedures: ${procsStr}`,
    `Notes: ${displayOrUnknown(p.clinicalAssessment.paramedicAssessmentNotes || handover.paramedicNarrative)}`,
    `Unit: ${displayOrUnknown(p.paramedicDetails.ambulanceId)} | Hospital: ${hospitalName} | ED: ${handover.edReconciled ? 'RECONCILED' : handover.status}`,
  ].join('\n');
}

export function buildWebHandoverQRUrl(
  handover: UnifiedClinicalHandoverRecord,
  meta?: { tokenId?: string; hospitalName?: string; expiresAt?: string; origin?: string }
): string {
  const resolvedOrigin =
    meta?.origin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://localhost');
  const cleanOrigin = resolvedOrigin.replace(/\/+$/, '');
  const encoded = encodeHandoverQRPayload(handover, meta);
  return `${cleanOrigin}/#/handover/${encoded}`;
}

/**
 * Generates a 256-bit unpredictable opaque token using Web Crypto CSPRNG.
 */
export function generateOpaqueAccessToken(): string {
  const bytes = new Uint8Array(32);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    throw new Error('Cryptographic random generator is unavailable in this environment.');
  }
  return `f2r_${bytesToBase64Url(bytes)}`;
}

/**
 * Builds an opaque URL reference for the QR code without any patient information
 * or URL query parameters.
 */
export function buildQRReferenceUrl(rawToken: string, origin?: string): string {
  const resolvedOrigin =
    origin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://localhost');

  return `${resolvedOrigin}/#/emergency-record/${rawToken}`;
}

/**
 * Extracts the opaque token from a scanned QR URL, hash route, or raw token string.
 * Handles URL-encoded strings and trailing slashes cleanly.
 */
export function extractOpaqueTokenFromScanInput(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let normalized = trimmed;
  try {
    normalized = decodeURIComponent(trimmed);
  } catch {
    normalized = trimmed;
  }

  if (/^f2r_[A-Za-z0-9_-]{16,}$/.test(normalized)) {
    return normalized;
  }

  const hashMatch = /#\/emergency-record\/(f2r_[A-Za-z0-9_-]{16,})/.exec(normalized);
  if (hashMatch) {
    return hashMatch[1];
  }

  const pathMatch = /\/emergency-record\/(f2r_[A-Za-z0-9_-]{16,})/.exec(normalized);
  if (pathMatch) {
    return pathMatch[1];
  }

  return null;
}

const DOCTOR_SESSION_KEY = 'f2r_doctor_session';

export function saveClinicianSession(actor: AuthenticatedClinician | null): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    if (actor) {
      window.sessionStorage.setItem(DOCTOR_SESSION_KEY, JSON.stringify(actor));
    } else {
      window.sessionStorage.removeItem(DOCTOR_SESSION_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadClinicianSession(): AuthenticatedClinician | null {
  if (typeof window === 'undefined' || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(DOCTOR_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthenticatedClinician;
    if (parsed && parsed.userId && parsed.role && parsed.displayName) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Checks whether the current browser transport meets HTTPS production guidelines.
 */
export function checkTransportSecurity(locationLike?: {
  protocol?: string;
  hostname?: string;
}): { isSecure: boolean; warning: string | null } {
  const protocol =
    locationLike?.protocol ??
    (typeof window !== 'undefined' ? window.location.protocol : 'https:');
  const hostname =
    locationLike?.hostname ??
    (typeof window !== 'undefined' ? window.location.hostname : 'localhost');

  const isLocal =
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';

  if (protocol === 'https:' || isLocal) {
    return { isSecure: true, warning: null };
  }

  return {
    isSecure: false,
    warning:
      'Non-HTTPS origin detected. Production deployments must serve QR handover links exclusively over HTTPS.',
  };
}

/**
 * Authenticates a clinician against the local demo directory.
 */
export function authenticateDemoClinician(
  userId: string,
  pin: string
): AuthenticatedClinician | null {
  const account = DEMO_CLINICIAN_ACCOUNTS.find(
    (a) => a.userId.toLowerCase() === userId.trim().toLowerCase() && a.pin === pin.trim()
  );
  if (!account) return null;

  return {
    userId: account.userId,
    displayName: account.displayName,
    role: account.role,
    authenticatedAt: new Date().toISOString(),
    sessionType: 'local-demo-auth',
  };
}

export function isRoleAuthorizedForDoctorRecord(role?: UserRole | null): boolean {
  return Boolean(role && DOCTOR_RECORD_ALLOWED_ROLES.includes(role));
}

export function isRoleAuthorizedForQRAdmin(role?: UserRole | null): boolean {
  return Boolean(role && QR_ADMIN_ALLOWED_ROLES.includes(role));
}

export async function recordQRAccessLog(
  entry: Omit<QRAccessLogEntry, 'id' | 'accessedAt'> & { accessedAt?: string }
): Promise<void> {
  const db = getDB();
  await db.qrAccessLogs.add({
    ...entry,
    accessedAt: entry.accessedAt || new Date().toISOString(),
  });
}

export async function getQRAccessLogs(handoverId?: string): Promise<QRAccessLogEntry[]> {
  const db = getDB();
  const rows = handoverId
    ? await db.qrAccessLogs.where('handoverId').equals(handoverId).toArray()
    : await db.qrAccessLogs.toArray();
  return rows.sort((a, b) => b.accessedAt.localeCompare(a.accessedAt));
}

export function computeEffectiveTokenStatus(
  tokenRecord: QRTokenRecord,
  nowMs: number = Date.now()
): QRTokenStatus {
  if (tokenRecord.status === 'REVOKED') return 'REVOKED';
  if (tokenRecord.status === 'EXPIRED') return 'EXPIRED';
  if (new Date(tokenRecord.expiresAt).getTime() <= nowMs) return 'EXPIRED';
  return 'ACTIVE';
}

export interface GeneratedQRResult {
  rawToken: string;
  qrPayloadUrl: string;
  qrWebHandoverUrl: string;
  qrTextPayload: string;
  qrSvg: string;
  qrDataUrl: string;
  tokenRecord: QRTokenRecord;
}

/**
 * Renders crisp SVG and PNG Data URL QR graphics for a given payload.
 */
export async function renderQRGraphics(
  payload: string,
  errorCorrectionLevel: 'L' | 'M' = 'L'
): Promise<{ qrSvg: string; qrDataUrl: string }> {
  const qrSvg = await QRCode.toString(payload, {
    type: 'svg',
    errorCorrectionLevel,
    margin: 2,
    width: 280,
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });

  let qrDataUrl = '';
  try {
    qrDataUrl = await QRCode.toDataURL(payload, {
      errorCorrectionLevel,
      margin: 2,
      width: 380,
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    });
  } catch {
    // Fallback in non-canvas environments such as Node/Vitest
    qrDataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(qrSvg)}`;
  }

  return { qrSvg, qrDataUrl };
}

/**
 * Generates (or returns the single existing ACTIVE) opaque QR token mapped to a reconciled patient handover.
 * Enforces ONE QR code per patient handover, verifies reconciliation, and confirms IndexedDB persistence
 * before returning the QR graphics.
 */
export async function generatePatientQRToken(params: {
  handoverId: string;
  actor: AuthenticatedClinician | null;
  hospitalName?: string;
  ttlMs?: number;
  origin?: string;
  forceNew?: boolean;
}): Promise<GeneratedQRResult> {
  const {
    handoverId,
    actor,
    hospitalName = DEFAULT_HOSPITAL_NAME,
    ttlMs = DEFAULT_QR_TTL_MS,
    origin,
    forceNew = false,
  } = params;

  if (!actor) {
    throw new QRHandoverError(
      'UNAUTHENTICATED',
      'Authentication required: clinician sign-in is required to generate a patient QR.'
    );
  }

  if (!isRoleAuthorizedForQRAdmin(actor.role)) {
    throw new QRHandoverError(
      'UNAUTHORIZED',
      `Unauthorized access: role ${actor.role} is not authorized to generate patient handover QR codes.`
    );
  }

  const handover = await getHandoverById(handoverId);
  if (!handover) {
    throw new QRHandoverError(
      'NOT_FOUND',
      `Patient record unavailable: handover record ${handoverId} was not found.`
    );
  }

  const allEntriesReconciled =
    handover.verifiedRecords.length === 0 ||
    handover.verifiedRecords.every((rec) => Boolean(rec.edReconciled ?? rec.isReconciled));

  if (!handover.edReconciled || !allEntriesReconciled) {
    await recordQRAccessLog({
      tokenId: 'NONE',
      handoverId: handover.handoverId,
      patientId: handover.patientId,
      outcome: 'DENIED_UNRECONCILED',
      actorId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      detail: 'Blocked QR generation for unverified/unreconciled handover record.',
    });
    throw new QRHandoverError(
      'UNRECONCILED',
      'QR generation is disabled until the ED physician completes Accept & Reconcile.'
    );
  }

  const db = getDB();

  // Enforce ONE active QR code per patient handover unless explicitly forced/revoked
  if (!forceNew) {
    const existingTokens = await getTokensForHandover(handover.handoverId);
    const activeExisting = existingTokens.find(
      (t) => computeEffectiveTokenStatus(t) === 'ACTIVE' && Boolean(t.qrPayloadUrl)
    );
    if (activeExisting) {
      const existingRawToken = extractOpaqueTokenFromScanInput(activeExisting.qrPayloadUrl);
      if (existingRawToken) {
        const qrWebHandoverUrl = buildWebHandoverQRUrl(handover, {
          tokenId: activeExisting.tokenId,
          hospitalName: activeExisting.hospitalName,
          expiresAt: activeExisting.expiresAt,
          origin,
        });
        const qrTextPayload = formatHandoverQRText(handover, activeExisting.hospitalName);
        const { qrSvg, qrDataUrl } = await renderQRGraphics(qrWebHandoverUrl, 'L');
        return {
          rawToken: existingRawToken,
          qrPayloadUrl: activeExisting.qrPayloadUrl,
          qrWebHandoverUrl,
          qrTextPayload,
          qrSvg,
          qrDataUrl,
          tokenRecord: activeExisting,
        };
      }
    }
  }

  const rawToken = generateOpaqueAccessToken();
  const tokenHash = await sha256(rawToken);
  const now = Date.now();
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + ttlMs).toISOString();
  const tokenId = `QR-${tokenHash.slice(0, 8).toUpperCase()}`;
  const qrPayloadUrl = buildQRReferenceUrl(rawToken, origin);

  const tokenRecord: QRTokenRecord = {
    tokenHash,
    tokenId,
    handoverId: handover.handoverId,
    patientId: handover.patientId,
    incidentId: handover.incidentId,
    hospitalName,
    qrPayloadUrl,
    status: 'ACTIVE',
    createdAt,
    expiresAt,
    createdBy: actor.displayName,
    createdByRole: actor.role,
    hlcTimestamp: nextHLCTimestamp(now),
    accessCount: 0,
  };

  await db.qrTokens.put(tokenRecord);

  // Confirm persistence before displaying the QR
  const confirmed = await db.qrTokens.get(tokenHash);
  if (!confirmed || confirmed.tokenId !== tokenId) {
    throw new QRHandoverError(
      'INVALID_TOKEN',
      'Unable to confirm QR token persistence in local storage.'
    );
  }

  await recordQRAccessLog({
    tokenId,
    handoverId: handover.handoverId,
    patientId: handover.patientId,
    outcome: 'QR_GENERATED',
    actorId: actor.userId,
    actorName: actor.displayName,
    actorRole: actor.role,
    detail: `Issued opaque QR token ${tokenId} expiring at ${expiresAt}.`,
  });

  const qrWebHandoverUrl = buildWebHandoverQRUrl(handover, {
    tokenId,
    hospitalName,
    expiresAt,
    origin,
  });
  const qrTextPayload = formatHandoverQRText(handover, hospitalName);
  const { qrSvg, qrDataUrl } = await renderQRGraphics(qrWebHandoverUrl, 'L');

  return {
    rawToken,
    qrPayloadUrl,
    qrWebHandoverUrl,
    qrTextPayload,
    qrSvg,
    qrDataUrl,
    tokenRecord: confirmed,
  };
}

/**
 * Revokes a QR token immediately so subsequent scans are denied.
 */
export async function revokePatientQRToken(params: {
  tokenId: string;
  actor: AuthenticatedClinician | null;
  reason?: string;
}): Promise<QRTokenRecord> {
  const { tokenId, actor, reason = 'Revoked by authorized ED staff' } = params;
  if (!actor) {
    throw new QRHandoverError('UNAUTHENTICATED', 'Authentication is required to revoke a QR code.');
  }
  if (!isRoleAuthorizedForQRAdmin(actor.role)) {
    throw new QRHandoverError(
      'UNAUTHORIZED',
      `Role ${actor.role} is not authorized to revoke QR tokens.`
    );
  }

  const db = getDB();
  const existing = await db.qrTokens.where('tokenId').equals(tokenId).first();
  if (!existing) {
    throw new QRHandoverError('NOT_FOUND', `QR token ${tokenId} not found.`);
  }

  const updated: QRTokenRecord = {
    ...existing,
    status: 'REVOKED',
    revokedAt: new Date().toISOString(),
    revokedBy: actor.displayName,
    revocationReason: reason,
  };

  await db.qrTokens.put(updated);
  await recordQRAccessLog({
    tokenId: updated.tokenId,
    handoverId: updated.handoverId,
    patientId: updated.patientId,
    outcome: 'QR_REVOKED',
    actorId: actor.userId,
    actorName: actor.displayName,
    actorRole: actor.role,
    detail: reason,
  });

  return updated;
}

/**
 * Revokes prior active tokens for a handover and issues a fresh unpredictable QR token.
 */
export async function regeneratePatientQRToken(params: {
  handoverId: string;
  actor: AuthenticatedClinician | null;
  hospitalName?: string;
  ttlMs?: number;
  origin?: string;
}): Promise<GeneratedQRResult> {
  const { handoverId, actor, hospitalName, ttlMs, origin } = params;

  if (!actor) {
    throw new QRHandoverError('UNAUTHENTICATED', 'Authentication is required to regenerate a QR.');
  }
  if (!isRoleAuthorizedForQRAdmin(actor.role)) {
    throw new QRHandoverError(
      'UNAUTHORIZED',
      `Role ${actor.role} is not authorized to regenerate QR tokens.`
    );
  }

  const db = getDB();
  const priorTokens = await db.qrTokens.where('handoverId').equals(handoverId).toArray();
  const nowIso = new Date().toISOString();

  for (const tok of priorTokens) {
    if (tok.status === 'ACTIVE') {
      await db.qrTokens.put({
        ...tok,
        status: 'REVOKED',
        revokedAt: nowIso,
        revokedBy: actor.displayName,
        revocationReason: 'Superseded by regenerated QR token',
      });
    }
  }

  const generated = await generatePatientQRToken({
    handoverId,
    actor,
    hospitalName,
    ttlMs,
    origin,
    forceNew: true,
  });

  await recordQRAccessLog({
    tokenId: generated.tokenRecord.tokenId,
    handoverId,
    patientId: generated.tokenRecord.patientId,
    outcome: 'QR_REGENERATED',
    actorId: actor.userId,
    actorName: actor.displayName,
    actorRole: actor.role,
    detail: `Regenerated QR token ${generated.tokenRecord.tokenId}; prior active tokens revoked.`,
  });

  return generated;
}

export async function getTokensForHandover(handoverId: string): Promise<QRTokenRecord[]> {
  const db = getDB();
  const rows = await db.qrTokens.where('handoverId').equals(handoverId).toArray();
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getAllQRTokens(): Promise<QRTokenRecord[]> {
  const db = getDB();
  const rows = await db.qrTokens.toArray();
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export interface ResolvedQRHandoverResult {
  handover: UnifiedClinicalHandoverRecord;
  tokenRecord: QRTokenRecord;
  effectiveStatus: QRTokenStatus;
}

/**
 * Resolves an opaque QR token/URL to a patient's UnifiedClinicalHandoverRecord.
 * Enforces authentication, doctor role authorization, token validity, expiration, and revocation,
 * and logs every access attempt.
 */
export async function resolveQRTokenAccess(params: {
  scanInput: string;
  actor: AuthenticatedClinician | null;
  nowMs?: number;
}): Promise<ResolvedQRHandoverResult> {
  const { scanInput, actor, nowMs = Date.now() } = params;
  const rawToken = extractOpaqueTokenFromScanInput(scanInput);

  if (!actor) {
    await recordQRAccessLog({
      tokenId: 'UNAUTHENTICATED',
      handoverId: 'UNKNOWN',
      patientId: 'UNKNOWN',
      outcome: 'DENIED_UNAUTHENTICATED',
      actorId: 'ANONYMOUS',
      actorName: 'Unauthenticated User',
      actorRole: 'ANONYMOUS',
      detail: 'Attempted QR record resolution without clinician authentication.',
    });
    throw new QRHandoverError(
      'UNAUTHENTICATED',
      'Authentication required: please sign in as an authorized physician to view this patient record.'
    );
  }

  if (!isRoleAuthorizedForDoctorRecord(actor.role)) {
    await recordQRAccessLog({
      tokenId: 'ROLE_DENIED',
      handoverId: 'UNKNOWN',
      patientId: 'UNKNOWN',
      outcome: 'DENIED_UNAUTHORIZED_ROLE',
      actorId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      detail: `Denied access for unauthorized role ${actor.role}.`,
    });
    throw new QRHandoverError(
      'UNAUTHORIZED',
      `Unauthorized access: role "${actor.role}" is not permitted to open Emergency Patient Clinical Records.`
    );
  }

  if (!rawToken) {
    await recordQRAccessLog({
      tokenId: 'INVALID',
      handoverId: 'UNKNOWN',
      patientId: 'UNKNOWN',
      outcome: 'DENIED_INVALID_TOKEN',
      actorId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      detail: 'Scanned QR payload did not contain a valid opaque F2R access token.',
    });
    throw new QRHandoverError(
      'INVALID_TOKEN',
      'Invalid QR reference: scanned data does not contain a valid F2R patient handover token.'
    );
  }

  const db = getDB();
  const tokenHash = await sha256(rawToken);
  const tokenRecord = await db.qrTokens.get(tokenHash);

  if (!tokenRecord) {
    await recordQRAccessLog({
      tokenId: 'UNKNOWN',
      handoverId: 'UNKNOWN',
      patientId: 'UNKNOWN',
      outcome: 'DENIED_INVALID_TOKEN',
      actorId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      detail: 'QR token not found in local IndexedDB handover registry.',
    });
    throw new QRHandoverError(
      'INVALID_TOKEN',
      'Invalid QR reference or offline access unavailable: this token was not found in this browser\'s IndexedDB. Cross-device access requires a shared backend.'
    );
  }

  const effectiveStatus = computeEffectiveTokenStatus(tokenRecord, nowMs);

  if (effectiveStatus === 'REVOKED') {
    await recordQRAccessLog({
      tokenId: tokenRecord.tokenId,
      handoverId: tokenRecord.handoverId,
      patientId: tokenRecord.patientId,
      outcome: 'DENIED_REVOKED',
      actorId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      detail: `Blocked scan of revoked QR token ${tokenRecord.tokenId}.`,
    });
    throw new QRHandoverError(
      'REVOKED',
      `Revoked QR: this patient handover QR (${tokenRecord.tokenId}) was revoked${tokenRecord.revokedBy ? ` by ${tokenRecord.revokedBy}` : ''}.`
    );
  }

  if (effectiveStatus === 'EXPIRED') {
    if (tokenRecord.status !== 'EXPIRED') {
      await db.qrTokens.put({ ...tokenRecord, status: 'EXPIRED' });
    }
    await recordQRAccessLog({
      tokenId: tokenRecord.tokenId,
      handoverId: tokenRecord.handoverId,
      patientId: tokenRecord.patientId,
      outcome: 'DENIED_EXPIRED',
      actorId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      detail: `Blocked scan of expired QR token ${tokenRecord.tokenId} (expired ${tokenRecord.expiresAt}).`,
    });
    throw new QRHandoverError(
      'EXPIRED',
      `Expired QR: this patient handover QR (${tokenRecord.tokenId}) expired at ${new Date(tokenRecord.expiresAt).toLocaleString()}.`
    );
  }

  const handover = await getHandoverById(tokenRecord.handoverId);
  if (!handover) {
    throw new QRHandoverError(
      'NOT_FOUND',
      `Patient record unavailable: linked clinical handover ${tokenRecord.handoverId} could not be found.`
    );
  }

  if (!handover.edReconciled) {
    await recordQRAccessLog({
      tokenId: tokenRecord.tokenId,
      handoverId: tokenRecord.handoverId,
      patientId: tokenRecord.patientId,
      outcome: 'DENIED_UNRECONCILED',
      actorId: actor.userId,
      actorName: actor.displayName,
      actorRole: actor.role,
      detail: 'Linked handover record is not ED-reconciled.',
    });
    throw new QRHandoverError(
      'UNRECONCILED',
      'Handover record has not been reconciled by the Emergency Department.'
    );
  }

  const accessedAt = new Date(nowMs).toISOString();
  const updatedToken: QRTokenRecord = {
    ...tokenRecord,
    accessCount: tokenRecord.accessCount + 1,
    lastAccessedAt: accessedAt,
  };
  await db.qrTokens.put(updatedToken);

  await recordQRAccessLog({
    tokenId: tokenRecord.tokenId,
    handoverId: handover.handoverId,
    patientId: handover.patientId,
    outcome: 'GRANTED',
    actorId: actor.userId,
    actorName: actor.displayName,
    actorRole: actor.role,
    detail: `Granted ${actor.role} access to ${handover.patientId} (${handover.incidentId}).`,
    accessedAt,
  });

  return {
    handover,
    tokenRecord: updatedToken,
    effectiveStatus,
  };
}

/**
 * Allows an authorized doctor to formally acknowledge patient handover receipt.
 */
export async function doctorAcknowledgeQRHandover(params: {
  handoverId: string;
  tokenId: string;
  actor: AuthenticatedClinician | null;
}): Promise<UnifiedClinicalHandoverRecord> {
  const { handoverId, tokenId, actor } = params;
  if (!actor) {
    throw new QRHandoverError('UNAUTHENTICATED', 'Clinician sign-in is required.');
  }
  if (!HANDOVER_ACK_ALLOWED_ROLES.includes(actor.role)) {
    throw new QRHandoverError(
      'UNAUTHORIZED',
      `Role ${actor.role} is not authorized to formally acknowledge clinical handover.`
    );
  }

  const updated = await acknowledgeHandoverByDoctor(
    handoverId,
    `${actor.displayName} (${actor.role})`
  );
  if (!updated) {
    throw new QRHandoverError('NOT_FOUND', `Handover ${handoverId} not found.`);
  }

  await recordQRAccessLog({
    tokenId,
    handoverId,
    patientId: updated.patientId,
    outcome: 'HANDOVER_ACKNOWLEDGED',
    actorId: actor.userId,
    actorName: actor.displayName,
    actorRole: actor.role,
    detail: `Handover acknowledged by ${actor.displayName} (${actor.role}).`,
  });

  return updated;
}

export const QR_ACCESS_OUTCOME_LABELS: Record<QRAccessOutcome, string> = {
  GRANTED: 'Access Granted',
  DENIED_UNAUTHENTICATED: 'Denied (Unauthenticated)',
  DENIED_UNAUTHORIZED_ROLE: 'Denied (Unauthorized Role)',
  DENIED_EXPIRED: 'Denied (Token Expired)',
  DENIED_REVOKED: 'Denied (Token Revoked)',
  DENIED_INVALID_TOKEN: 'Denied (Invalid Token)',
  DENIED_UNRECONCILED: 'Denied (Unreconciled)',
  QR_GENERATED: 'QR Generated',
  QR_REVOKED: 'QR Revoked',
  QR_REGENERATED: 'QR Regenerated',
  HANDOVER_ACKNOWLEDGED: 'Handover Acknowledged',
};
