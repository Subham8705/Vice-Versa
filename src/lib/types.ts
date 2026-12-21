export type MedUnit = 'mg' | 'mcg' | 'ml' | 'g' | 'L/min' | 'J' | 'N/A';

export type MedRoute =
  | 'IV'
  | 'IV push'
  | 'IM'
  | 'IO'
  | 'SC'
  | 'oral'
  | 'sublingual'
  | 'intranasal'
  | 'nebulised'
  | 'inhaled'
  | 'topical'
  | 'N/A'
  | (string & {});

export type MedReason =
  | 'seizure'
  | 'cardiac arrest'
  | 'anaphylaxis'
  | 'pain'
  | 'overdose'
  | 'low sugar'
  | 'chest pain'
  | 'breathing difficulty'
  | 'trauma / bleeding'
  | 'stroke / neuro'
  | 'nausea / vomiting'
  | 'burns'
  | 'other medical'
  | (string & {});

export interface ExtractedRecord {
  drug: string | null;
  brandSpoken?: string;
  drugCode?: string;
  dose: number | null;
  unit: MedUnit | null;
  doseFromBrand?: boolean;
  route: MedRoute | null;
  reason: MedReason | null;
  administeredAt: string; // ISO 8601
  capturedAt: string;     // ISO 8601
  rawText: string;
  timeType: 'just_now' | 'relative' | 'explicit' | 'default_now';
  isProcedure?: boolean;
  procedureName?: string | null;
  additionalDetails?: string;
  negatedAlerts?: string[];
  extractedFields: {
    drug: boolean;
    dose: boolean;
    unit: boolean;
    route: boolean;
    reason: boolean;
    time: boolean;
  };
}

export type EntityTag = 'DRUG' | 'DOSE' | 'ROUTE' | 'REASON' | 'TIME' | 'PROCEDURE' | 'O';

export interface NERToken {
  text: string;
  tag: EntityTag;
  confidence: number;
}

export interface ExtractedNERResult extends ExtractedRecord {
  engine: 'onnx' | 'fallback' | 'transformers-quantized' | 'clinical-rule-hybrid';
  modelName: string;
  latencyMs: number;
  confidence: {
    drug: number;
    dose: number;
    route: number;
    reason: number;
    overall: number;
  };
  tokens: NERToken[];
  isProcedure: boolean;
  procedureName: string | null;
}

export type SyncStatus = 'PENDING' | 'SYNCED';

export type DataProvenanceSource = 'ai-extracted' | 'manual' | 'human-verified';

export interface ParamedicShift {
  shiftId: string;
  paramedicId: string;
  unitId: string;
  status: 'active' | 'closed';
  startedAt: string;
  endedAt?: string;
}

export interface PatientEncounter {
  id: string;
  encounterId: string;
  shiftId?: string;
  label: string;
  unitInfo: string;
  destination: string;
  createdAt: string;
  updatedAt: string;
  status: 'active' | 'reconciled';
}

export interface PatientIdentification {
  patientId: string;
  fullName: string;
  age: number | null;
  ageUnit: 'years' | 'months';
  gender: 'Male' | 'Female' | 'Other' | 'Unknown' | '';
  dateOfBirth: string;
  identificationStatus: 'Identified' | 'Unidentified';
}

export interface EmergencyDetails {
  incidentId: string;
  emergencyType: string;
  chiefComplaint: string;
  incidentLocation: string;
  incidentDateTime: string;
  mechanismOfInjury: string;
}

export interface VitalSignObservation {
  id: string;
  recordedAt: string;
  hlcTimestamp: string;
  bloodPressureSystolic: number | null;
  bloodPressureDiastolic: number | null;
  heartRate: number | null;
  respiratoryRate: number | null;
  spo2: number | null;
  temperature: number | null;
  temperatureUnit: 'C' | 'F';
  gcs: number | null;
  bloodGlucose: number | null;
  recordedBy?: string;
  source: DataProvenanceSource;
}

export interface MedicalHistoryInfo {
  knownAllergies: string;
  existingConditions: string;
  currentMedications: string;
  relevantHistory: string;
}

export interface ClinicalAssessmentInfo {
  consciousnessLevel: 'Alert' | 'Voice' | 'Pain' | 'Unresponsive' | 'Confused' | 'Unknown' | '';
  airwayCondition: string;
  breathingCondition: string;
  circulation: string;
  injuryObservations: string;
  symptoms: string;
  paramedicAssessmentNotes: string;
}

export interface ParamedicHandoverDetails {
  paramedicId: string;
  ambulanceId: string;
  hospitalDestination: string;
  handoverTime: string;
  additionalHandoverNotes: string;
}

export interface PatientClinicalProfile {
  patientId: string;
  encounterId: string;
  shiftId?: string;
  identification: PatientIdentification;
  emergency: EmergencyDetails;
  vitals: VitalSignObservation[];
  medicalHistory: MedicalHistoryInfo;
  clinicalAssessment: ClinicalAssessmentInfo;
  paramedicDetails: ParamedicHandoverDetails;
  verifiedByParamedic: boolean;
  verifiedAt?: string;
  updatedAt: string;
  hlcTimestamp: string;
}

export interface ProvenanceSummary {
  aiExtractedCount: number;
  manualCount: number;
  humanVerifiedCount: number;
  notes: string[];
}

export type HandoverLifecycleStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'RECONCILED'
  | 'ACKNOWLEDGED';

export interface UnifiedClinicalHandoverRecord {
  handoverId: string;
  patientId: string;
  encounterId: string;
  incidentId: string;
  shiftId?: string;
  hlcTimestamp: string;
  createdAt: string;
  updatedAt: string;
  submittedAt?: string;
  status: HandoverLifecycleStatus;
  edReconciled: boolean;
  reconciledAt?: string;
  reconciledBy?: string;
  doctorAcknowledged: boolean;
  acknowledgedAt?: string;
  acknowledgedBy?: string;
  clinicalProfile: PatientClinicalProfile;
  verifiedRecords: ConfirmedRecord[];
  provenanceSummary: ProvenanceSummary;
  paramedicNarrative: string;
  clinicalSummaryText: string;
  fhirBundle: any;
}

export type UserRole =
  | 'ATTENDING_DOCTOR'
  | 'ED_PHYSICIAN'
  | 'RESIDENT_DOCTOR'
  | 'TRIAGE_NURSE'
  | 'PARAMEDIC'
  | 'ADMIN_CLERK';

export interface AuthenticatedClinician {
  userId: string;
  displayName: string;
  role: UserRole;
  authenticatedAt: string;
  sessionType: 'local-demo-auth';
}

export type QRTokenStatus = 'ACTIVE' | 'REVOKED' | 'EXPIRED';

export interface HospitalAcceptedRecord {
  handoverId: string;
  patientId: string;
  encounterId: string;
  incidentId: string;
  patientName: string;
  chiefComplaint: string;
  unitId: string;
  acceptedAt: string;
  acceptedBy: string;
  hlcTimestamp: string;
  handover: UnifiedClinicalHandoverRecord;
}

export interface QRTokenRecord {
  tokenHash: string;
  tokenId: string;
  handoverId: string;
  patientId: string;
  encounterId?: string;
  shiftId?: string;
  incidentId: string;
  hospitalName: string;
  qrPayloadUrl: string;
  status: QRTokenStatus;
  createdAt: string;
  expiresAt: string;
  createdBy: string;
  createdByRole: UserRole;
  hlcTimestamp: string;
  revokedAt?: string;
  revokedBy?: string;
  revocationReason?: string;
  accessCount: number;
  lastAccessedAt?: string;
}

export type QRAccessOutcome =
  | 'GRANTED'
  | 'DENIED_UNAUTHENTICATED'
  | 'DENIED_UNAUTHORIZED_ROLE'
  | 'DENIED_EXPIRED'
  | 'DENIED_REVOKED'
  | 'DENIED_INVALID_TOKEN'
  | 'DENIED_UNRECONCILED'
  | 'QR_GENERATED'
  | 'QR_REVOKED'
  | 'QR_REGENERATED'
  | 'HANDOVER_ACKNOWLEDGED';

export interface QRAccessLogEntry {
  id?: number;
  tokenId: string;
  handoverId: string;
  patientId: string;
  accessedAt: string;
  outcome: QRAccessOutcome;
  actorId: string;
  actorName: string;
  actorRole: UserRole | 'ANONYMOUS';
  detail: string;
}

export interface ConfirmedRecord {
  id: string;
  eventId?: string;
  hlcTimestamp?: string;
  patientId?: string;
  encounterId?: string;
  shiftId?: string;
  patientLabel?: string;
  unitInfo?: string;
  intervention?: string;
  drug: string;
  brandSpoken?: string;
  drugCode?: string;
  dose: number;
  unit: MedUnit;
  route: MedRoute;
  reason: MedReason;
  administeredAt: string; // ISO string
  capturedAt: string;     // ISO string
  rawText: string;
  previousHash: string;
  hash: string;
  timestamp: number;
  safetyWarnings: string[];
  safetyAcknowledged: boolean;
  fhirResource?: any;
  isProcedure?: boolean;
  procedureName?: string | null;
  additionalDetails?: string;
  extractionSource?: 'ai-ner' | 'fallback-parser' | 'manual';
  verifiedByParamedic?: boolean;
  verifiedAt?: string;
  syncStatus?: SyncStatus;
  edReconciled?: boolean;
  isReconciled?: boolean;
  reconciledAt?: string;
}

export interface ChainVerificationResult {
  isValid: boolean;
  count: number;
  brokenIndex?: number;
  message: string;
}

export interface SafetyCheckResult {
  warnings: string[];
  isWarning: boolean;
}

export type ViewMode = 'paramedic' | 'hospital';

export interface AmbulanceTelemetryEvent {
  id: string;
  timestamp: number;
  record: ConfirmedRecord;
  fhirJson: any;
  receivedAt: string;
  handoverRecord?: UnifiedClinicalHandoverRecord;
}
