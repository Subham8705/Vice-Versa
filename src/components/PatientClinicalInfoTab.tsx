import React, { useState, useEffect, useCallback } from 'react';
import {
  User,
  AlertTriangle,
  HeartPulse,
  FileHeart,
  Stethoscope,
  Pill,
  Ambulance,
  CheckCircle2,
  Plus,
  Trash2,
  ClipboardCheck,
  Send,
  FileCode2,
  Download,
  ExternalLink,
  Sparkles,
  Clock,
  ShieldCheck,
  Mic,
  QrCode,
} from 'lucide-react';
import type {
  ConfirmedRecord,
  PatientClinicalProfile,
  PatientEncounter,
  UnifiedClinicalHandoverRecord,
  VitalSignObservation,
} from '../lib/types';
import {
  addVitalSignObservation,
  generateUnifiedClinicalHandover,
  getLatestHandoverForPatient,
  getPatientClinicalProfile,
  savePatientClinicalProfile,
} from '../lib/db';
import {
  displayOrUnknown,
  exportUnifiedHandoverJson,
  formatTimeHHMM,
} from '../lib/fhir';
import { sortRecordsByHLC } from '../lib/hlc';
import {
  DEFAULT_HOSPITAL_NAME,
  DEFAULT_PARAMEDIC_ACTOR,
  generateParamedicPatientQRToken,
  revokePatientQRToken,
  type GeneratedQRResult,
} from '../lib/qrHandover';
import { markQrGeneratedForEncounter } from '../lib/handoverManager';
import { PatientQRModal } from './PatientQRModal';

interface PatientClinicalInfoTabProps {
  activePatient: PatientEncounter | null;
  records: ConfirmedRecord[];
  onGoToCapture: () => void;
  onNavigateToHospital: () => void;
  onHandoverSubmitted: (handover: UnifiedClinicalHandoverRecord) => void;
  onProfileUpdated?: () => void;
}

const EMERGENCY_TYPES = [
  'Cardiac',
  'Trauma / MVC',
  'Respiratory',
  'Neurological / Seizure',
  'Anaphylaxis',
  'Overdose',
  'Medical Emergency',
];

const AVPU_LEVELS: Array<PatientClinicalProfile['clinicalAssessment']['consciousnessLevel']> = [
  'Alert',
  'Voice',
  'Pain',
  'Unresponsive',
  'Confused',
];

const AIRWAY_OPTIONS = ['Patent', 'Obstructed', 'Stridor / Swelling', 'Secured (ETT/SGA)'];
const BREATHING_OPTIONS = ['Normal', 'Labored / Dyspnea', 'Wheezing', 'BVM Assisted', 'Absent'];
const CIRCULATION_OPTIONS = [
  'Normal perfusion',
  'Weak / Thready pulse',
  'Active bleeding',
  'Bleeding controlled',
  'Pulseless',
];

function toDateTimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const PatientClinicalInfoTab: React.FC<PatientClinicalInfoTabProps> = ({
  activePatient,
  records,
  onGoToCapture,
  onNavigateToHospital,
  onHandoverSubmitted,
  onProfileUpdated,
}) => {
  const patientId = activePatient?.id ?? '';
  const encounterId = activePatient?.encounterId;

  const [profile, setProfile] = useState<PatientClinicalProfile | null>(null);
  const [saveIndicator, setSaveIndicator] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [unifiedReview, setUnifiedReview] = useState<UnifiedClinicalHandoverRecord | null>(null);
  const [showFhirPreview, setShowFhirPreview] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGeneratingQR, setIsGeneratingQR] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [activeQRModal, setActiveQRModal] = useState<{
    handover: UnifiedClinicalHandoverRecord;
    qrResult: GeneratedQRResult;
  } | null>(null);
  const [submittedBanner, setSubmittedBanner] = useState<UnifiedClinicalHandoverRecord | null>(null);

  // Vital sign entry state
  const [bpSys, setBpSys] = useState('');
  const [bpDia, setBpDia] = useState('');
  const [hr, setHr] = useState('');
  const [rr, setRr] = useState('');
  const [spo2, setSpo2] = useState('');
  const [temp, setTemp] = useState('');
  const [tempUnit, setTempUnit] = useState<'C' | 'F'>('C');
  const [gcs, setGcs] = useState('');
  const [bgl, setBgl] = useState('');
  const [vitalTime, setVitalTime] = useState(() => toDateTimeLocalValue(new Date().toISOString()));

  const loadProfile = useCallback(async () => {
    if (!patientId) {
      setProfile(null);
      setSubmittedBanner(null);
      return;
    }
    const loaded = await getPatientClinicalProfile(patientId, encounterId);
    setProfile(loaded);
    const existingHandover = await getLatestHandoverForPatient(patientId);
    if (existingHandover && existingHandover.status === 'SUBMITTED') {
      setSubmittedBanner(existingHandover);
    } else {
      setSubmittedBanner(null);
    }
  }, [patientId, encounterId]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const persistProfile = async (nextProfile: PatientClinicalProfile) => {
    setProfile(nextProfile);
    setSaveIndicator('saving');
    try {
      const saved = await savePatientClinicalProfile(nextProfile);
      setProfile(saved);
      setSaveIndicator('saved');
      onProfileUpdated?.();
      setTimeout(() => setSaveIndicator('idle'), 1600);
    } catch (err) {
      console.error('Failed saving clinical profile:', err);
      setSaveIndicator('idle');
    }
  };

  const handleRecordVitals = async () => {
    if (!profile) return;
    const parseNum = (val: string): number | null => {
      const trimmed = val.trim();
      if (!trimmed) return null;
      const n = Number(trimmed);
      return Number.isFinite(n) ? n : null;
    };

    const obsValues = {
      bloodPressureSystolic: parseNum(bpSys),
      bloodPressureDiastolic: parseNum(bpDia),
      heartRate: parseNum(hr),
      respiratoryRate: parseNum(rr),
      spo2: parseNum(spo2),
      temperature: parseNum(temp),
      temperatureUnit: tempUnit,
      gcs: parseNum(gcs),
      bloodGlucose: parseNum(bgl),
    };

    const hasAnyVital = Object.entries(obsValues).some(
      ([k, v]) => k !== 'temperatureUnit' && v !== null
    );
    if (!hasAnyVital) return;

    const recordedAt = vitalTime ? new Date(vitalTime).toISOString() : new Date().toISOString();
    setSaveIndicator('saving');
    const updated = await addVitalSignObservation(patientId, {
      ...obsValues,
      recordedAt,
      recordedBy: profile.paramedicDetails.paramedicId || profile.paramedicDetails.ambulanceId,
      source: 'manual',
    });

    setProfile(updated);
    setSaveIndicator('saved');
    setBpSys('');
    setBpDia('');
    setHr('');
    setRr('');
    setSpo2('');
    setTemp('');
    setGcs('');
    setBgl('');
    setVitalTime(toDateTimeLocalValue(new Date().toISOString()));
    setTimeout(() => setSaveIndicator('idle'), 1600);
  };

  const handleDeleteVital = async (vitalId: string) => {
    if (!profile) return;
    const next: PatientClinicalProfile = {
      ...profile,
      vitals: profile.vitals.filter((v) => v.id !== vitalId),
    };
    await persistProfile(next);
  };

  const handleGenerateReview = async () => {
    if (!profile) return;
    setIsGenerating(true);
    try {
      await savePatientClinicalProfile(profile);
      const unified = await generateUnifiedClinicalHandover(patientId, {
        submit: false,
        markVerified: true,
        broadcast: false,
      });
      setUnifiedReview(unified);
      setProfile(unified.clinicalProfile);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSubmitHandover = async () => {
    if (!profile) return;
    setIsSubmitting(true);
    try {
      await savePatientClinicalProfile(profile);
      const submitted = await generateUnifiedClinicalHandover(patientId, {
        submit: true,
        markVerified: true,
        broadcast: true,
      });
      setUnifiedReview(submitted);
      setSubmittedBanner(submitted);
      setProfile(submitted.clinicalProfile);
      onHandoverSubmitted(submitted);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGenerateParamedicQR = async () => {
    if (!profile) return;
    setQrError(null);
    setIsGeneratingQR(true);
    try {
      await savePatientClinicalProfile(profile);
      const handover = await generateUnifiedClinicalHandover(patientId, {
        submit: true,
        markVerified: true,
        broadcast: true,
      });
      setUnifiedReview(handover);
      setSubmittedBanner(handover);
      setProfile(handover.clinicalProfile);
      onHandoverSubmitted(handover);

      const qrResult = await generateParamedicPatientQRToken({
        handoverId: handover.handoverId,
        actor: {
          ...DEFAULT_PARAMEDIC_ACTOR,
          userId: profile.paramedicDetails.paramedicId || DEFAULT_PARAMEDIC_ACTOR.userId,
          displayName:
            profile.paramedicDetails.ambulanceId || DEFAULT_PARAMEDIC_ACTOR.displayName,
        },
        hospitalName: profile.paramedicDetails.hospitalDestination || DEFAULT_HOSPITAL_NAME,
      });
      await markQrGeneratedForEncounter(handover);
      setActiveQRModal({ handover, qrResult });
    } catch (err) {
      setQrError(err instanceof Error ? err.message : 'Unable to generate Patient QR code.');
    } finally {
      setIsGeneratingQR(false);
    }
  };

  const handleRevokeParamedicQR = async (tokenId: string) => {
    const updated = await revokePatientQRToken({
      tokenId,
      actor: {
        ...DEFAULT_PARAMEDIC_ACTOR,
        userId: profile?.paramedicDetails.paramedicId || DEFAULT_PARAMEDIC_ACTOR.userId,
        displayName:
          profile?.paramedicDetails.ambulanceId || DEFAULT_PARAMEDIC_ACTOR.displayName,
      },
      reason: 'Revoked by Paramedic before ED handover',
    });
    if (activeQRModal) {
      setActiveQRModal({
        ...activeQRModal,
        qrResult: {
          ...activeQRModal.qrResult,
          tokenRecord: updated,
        },
      });
    }
  };

  if (!profile) {
    return (
      <div className="clinical-card rounded-3xl p-8 text-center text-sm text-slate-500">
        Loading patient clinical record...
      </div>
    );
  }

  const chronologicalRecords = sortRecordsByHLC(records, 'asc');
  const medicationRecords = chronologicalRecords.filter((r) => !r.isProcedure);
  const procedureRecords = chronologicalRecords.filter((r) => r.isProcedure);

  return (
    <div className="space-y-4 sm:space-y-5 pb-28 md:pb-10">
      {/* HEADER BAR */}
      <section className="clinical-card rounded-3xl overflow-hidden">
        <div className="h-1 w-full bg-gradient-to-r from-teal-500 via-cyan-500 to-emerald-500" />
        <div className="p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 tracking-tight uppercase">
                PATIENT CLINICAL INFORMATION
              </h2>
              <span className="text-xs font-mono font-bold bg-teal-50 text-teal-800 border border-teal-200 px-2.5 py-0.5 rounded-full">
                {profile.patientId}
              </span>
              <span className="text-xs font-mono font-semibold bg-slate-100 text-slate-700 border border-slate-200 px-2.5 py-0.5 rounded-full">
                {profile.emergency.incidentId}
              </span>
              {saveIndicator === 'saving' && (
                <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                  Saving...
                </span>
              )}
              {saveIndicator === 'saved' && (
                <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                  Saved to Device ✓
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Structured emergency patient intake, timestamped vitals, and verified treatment integration. Optional fields display Not Recorded / Unknown.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onGoToCapture}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold min-h-[44px] active:scale-95 transition-all"
            >
              <Mic className="w-4 h-4 text-teal-600" />
              <span>Voice Treatment Capture</span>
            </button>

            <button
              id="btn-generate-unified-record"
              type="button"
              onClick={handleGenerateReview}
              disabled={isGenerating}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-teal-600 to-teal-700 hover:from-teal-500 hover:to-teal-600 text-white text-xs font-bold shadow-md shadow-teal-700/20 min-h-[44px] active:scale-95 transition-all"
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>{isGenerating ? 'Compiling...' : 'Review Unified Handover'}</span>
            </button>

            <button
              id="btn-paramedic-generate-qr"
              type="button"
              onClick={handleGenerateParamedicQR}
              disabled={isGeneratingQR}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-teal-300 border border-slate-800 text-xs font-bold uppercase tracking-wider shadow-md min-h-[44px] active:scale-95 transition-all"
            >
              <QrCode className="w-4 h-4 text-teal-400" />
              <span>{isGeneratingQR ? 'Generating QR...' : 'GENERATE PATIENT QR'}</span>
            </button>
          </div>
        </div>
        {qrError && (
          <div className="mx-4 sm:mx-6 mb-4 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700 font-medium">
            {qrError}
          </div>
        )}
      </section>

      {/* SUBMITTED BANNER */}
      {submittedBanner && (
        <div className="clinical-card rounded-2xl border-emerald-300 bg-gradient-to-r from-emerald-50 to-teal-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-bold text-slate-900">
                Clinical Handover Submitted to Receiving ED ({submittedBanner.handoverId})
              </div>
              <p className="text-xs text-slate-600">
                Sent at {new Date(submittedBanner.submittedAt || submittedBanner.updatedAt).toLocaleTimeString()} · Status:{' '}
                <strong className="text-emerald-800">{submittedBanner.status}</strong>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              id="btn-banner-generate-qr"
              type="button"
              onClick={handleGenerateParamedicQR}
              disabled={isGeneratingQR}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-teal-700 to-emerald-600 text-white text-xs font-bold min-h-[42px] hover:from-teal-600 hover:to-emerald-500 transition-all shadow-sm"
            >
              <QrCode className="w-4 h-4" />
              <span>GENERATE PATIENT QR</span>
            </button>
            <button
              type="button"
              onClick={onNavigateToHospital}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-teal-300 text-xs font-bold min-h-[42px] hover:bg-slate-800 transition-all"
          >
            <span>Open Hospital ED View</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          </div>
        </div>
      )}

      {/* A. PATIENT IDENTIFICATION & B. EMERGENCY DETAILS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        {/* A. PATIENT IDENTIFICATION */}
        <section className="clinical-card rounded-3xl p-4 sm:p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-teal-50 text-teal-700 border border-teal-200 flex items-center justify-center">
                <User className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                  A. Patient Identification
                </h3>
                <p className="text-[11px] text-slate-500">Auto-generated ID & patient identity</p>
              </div>
            </div>

            <div className="flex rounded-xl bg-slate-100 p-1 border border-slate-200/80">
              {(['Identified', 'Unidentified'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() =>
                    persistProfile({
                      ...profile,
                      identification: { ...profile.identification, identificationStatus: status },
                    })
                  }
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all min-h-[32px] ${
                    profile.identification.identificationStatus === status
                      ? 'bg-white text-teal-800 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Patient ID (Auto)
              </label>
              <input
                type="text"
                readOnly
                value={profile.identification.patientId}
                className="w-full font-mono text-sm font-bold text-slate-700 bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="patient-full-name" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Patient Name
              </label>
              <input
                id="patient-full-name"
                type="text"
                value={profile.identification.fullName}
                onChange={(e) => {
                  const val = e.target.value;
                  setProfile({
                    ...profile,
                    identification: {
                      ...profile.identification,
                      fullName: val,
                      identificationStatus: val.trim() ? 'Identified' : profile.identification.identificationStatus,
                    },
                  });
                }}
                onBlur={() => persistProfile(profile)}
                placeholder="Unknown if unidentified"
                className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="patient-age" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Age
              </label>
              <div className="flex gap-2">
                <input
                  id="patient-age"
                  type="number"
                  min={0}
                  max={130}
                  value={profile.identification.age ?? ''}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      identification: {
                        ...profile.identification,
                        age: e.target.value === '' ? null : Number(e.target.value),
                      },
                    })
                  }
                  onBlur={() => persistProfile(profile)}
                  placeholder="Est. age"
                  className="w-full text-sm font-semibold tabular-nums text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[44px]"
                />
                <select
                  aria-label="Age unit"
                  value={profile.identification.ageUnit}
                  onChange={(e) =>
                    persistProfile({
                      ...profile,
                      identification: {
                        ...profile.identification,
                        ageUnit: e.target.value as 'years' | 'months',
                      },
                    })
                  }
                  className="text-xs font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-2.5 min-h-[44px]"
                >
                  <option value="years">yrs</option>
                  <option value="months">mos</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="patient-gender" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Gender / Sex
              </label>
              <select
                id="patient-gender"
                value={profile.identification.gender}
                onChange={(e) =>
                  persistProfile({
                    ...profile,
                    identification: {
                      ...profile.identification,
                      gender: e.target.value as PatientClinicalProfile['identification']['gender'],
                    },
                  })
                }
                className="w-full text-sm font-medium text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[44px]"
              >
                <option value="">Unknown / Not Recorded</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
                <option value="Unknown">Unknown</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="patient-dob" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Date of Birth (Optional)
              </label>
              <input
                id="patient-dob"
                type="date"
                value={profile.identification.dateOfBirth}
                onChange={(e) =>
                  persistProfile({
                    ...profile,
                    identification: { ...profile.identification, dateOfBirth: e.target.value },
                  })
                }
                className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[44px]"
              />
            </div>
          </div>
        </section>

        {/* B. EMERGENCY DETAILS */}
        <section className="clinical-card rounded-3xl p-4 sm:p-6 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                B. Emergency Details
              </h3>
              <p className="text-[11px] text-slate-500">Incident dispatch & mechanism of injury</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="incident-id" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Incident ID
              </label>
              <input
                id="incident-id"
                type="text"
                value={profile.emergency.incidentId}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    emergency: { ...profile.emergency, incidentId: e.target.value },
                  })
                }
                onBlur={() => persistProfile(profile)}
                className="w-full font-mono text-sm font-bold text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="incident-datetime" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Incident Date & Time
              </label>
              <input
                id="incident-datetime"
                type="datetime-local"
                value={toDateTimeLocalValue(profile.emergency.incidentDateTime)}
                onChange={(e) =>
                  persistProfile({
                    ...profile,
                    emergency: {
                      ...profile.emergency,
                      incidentDateTime: e.target.value
                        ? new Date(e.target.value).toISOString()
                        : '',
                    },
                  })
                }
                className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[44px]"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="emergency-type" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Emergency Type
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {EMERGENCY_TYPES.map((type) => {
                  const active = profile.emergency.emergencyType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() =>
                        persistProfile({
                          ...profile,
                          emergency: { ...profile.emergency, emergencyType: active ? '' : type },
                        })
                      }
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all min-h-[34px] ${
                        active
                          ? 'bg-teal-600 text-white border-teal-600 shadow-sm'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-teal-50'
                      }`}
                    >
                      {type}
                    </button>
                  );
                })}
              </div>
              <input
                id="emergency-type"
                type="text"
                value={profile.emergency.emergencyType}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    emergency: { ...profile.emergency, emergencyType: e.target.value },
                  })
                }
                onBlur={() => persistProfile(profile)}
                placeholder="Select above or specify emergency type"
                className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[42px]"
              />
            </div>

            <div>
              <label htmlFor="chief-complaint" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Chief Complaint
              </label>
              <input
                id="chief-complaint"
                type="text"
                value={profile.emergency.chiefComplaint}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    emergency: { ...profile.emergency, chiefComplaint: e.target.value },
                  })
                }
                onBlur={() => persistProfile(profile)}
                placeholder="e.g. Chest pain, Acute dyspnea"
                className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="incident-location" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Incident Location
              </label>
              <input
                id="incident-location"
                type="text"
                value={profile.emergency.incidentLocation}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    emergency: { ...profile.emergency, incidentLocation: e.target.value },
                  })
                }
                onBlur={() => persistProfile(profile)}
                placeholder="Address, intersection, or landmark"
                className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[44px]"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="mechanism-of-injury" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Mechanism of Injury (If Applicable)
              </label>
              <input
                id="mechanism-of-injury"
                type="text"
                value={profile.emergency.mechanismOfInjury}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    emergency: { ...profile.emergency, mechanismOfInjury: e.target.value },
                  })
                }
                onBlur={() => persistProfile(profile)}
                placeholder="e.g. High-speed MVC, Fall from 10 ft, or leave blank"
                className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[44px]"
              />
            </div>
          </div>
        </section>
      </div>

      {/* C. VITAL SIGNS (MULTIPLE TIMESTAMPED OBSERVATIONS) */}
      <section className="clinical-card rounded-3xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center">
              <HeartPulse className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                C. Vital Signs
              </h3>
              <p className="text-[11px] text-slate-500">
                Log multiple timestamped prehospital vital-sign sets
              </p>
            </div>
          </div>
          <span className="text-xs font-bold tabular-nums bg-slate-100 text-slate-700 border border-slate-200 px-2.5 py-1 rounded-full">
            {profile.vitals.length} Observation{profile.vitals.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          <div className="col-span-2 sm:col-span-2">
            <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
              BP (Sys / Dia mmHg)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="vital-bp-sys"
                type="number"
                placeholder="Sys"
                value={bpSys}
                onChange={(e) => setBpSys(e.target.value)}
                className="w-full text-sm font-bold tabular-nums bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 min-h-[44px]"
              />
              <span className="text-slate-400 font-bold">/</span>
              <input
                id="vital-bp-dia"
                type="number"
                placeholder="Dia"
                value={bpDia}
                onChange={(e) => setBpDia(e.target.value)}
                className="w-full text-sm font-bold tabular-nums bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 min-h-[44px]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="vital-hr" className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
              HR (bpm)
            </label>
            <input
              id="vital-hr"
              type="number"
              placeholder="e.g. 92"
              value={hr}
              onChange={(e) => setHr(e.target.value)}
              className="w-full text-sm font-bold tabular-nums bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="vital-rr" className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
              RR (/min)
            </label>
            <input
              id="vital-rr"
              type="number"
              placeholder="e.g. 18"
              value={rr}
              onChange={(e) => setRr(e.target.value)}
              className="w-full text-sm font-bold tabular-nums bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="vital-spo2" className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
              SpO2 (%)
            </label>
            <input
              id="vital-spo2"
              type="number"
              min={0}
              max={100}
              placeholder="e.g. 96"
              value={spo2}
              onChange={(e) => setSpo2(e.target.value)}
              className="w-full text-sm font-bold tabular-nums bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="vital-temp" className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
              Temp (°{tempUnit})
            </label>
            <div className="flex gap-1">
              <input
                id="vital-temp"
                type="number"
                step="0.1"
                placeholder="37.0"
                value={temp}
                onChange={(e) => setTemp(e.target.value)}
                className="w-full text-sm font-bold tabular-nums bg-slate-50 border border-slate-200 rounded-xl px-2 py-2 min-h-[44px]"
              />
              <button
                type="button"
                onClick={() => setTempUnit((u) => (u === 'C' ? 'F' : 'C'))}
                className="px-2 rounded-xl bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 min-h-[44px]"
              >
                °{tempUnit}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="vital-gcs" className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
              GCS (3-15)
            </label>
            <input
              id="vital-gcs"
              type="number"
              min={3}
              max={15}
              placeholder="15"
              value={gcs}
              onChange={(e) => setGcs(e.target.value)}
              className="w-full text-sm font-bold tabular-nums bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="vital-bgl" className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
              Glucose (Opt)
            </label>
            <input
              id="vital-bgl"
              type="number"
              placeholder="mg/dL"
              value={bgl}
              onChange={(e) => setBgl(e.target.value)}
              className="w-full text-sm font-bold tabular-nums bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 min-h-[44px]"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2">
            <label htmlFor="vital-recorded-at" className="text-xs font-semibold text-slate-600">
              Observation Time:
            </label>
            <input
              id="vital-recorded-at"
              type="datetime-local"
              value={vitalTime}
              onChange={(e) => setVitalTime(e.target.value)}
              className="text-xs font-mono text-slate-800 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 min-h-[38px]"
            />
          </div>
          <button
            id="btn-add-vital-signs"
            type="button"
            onClick={handleRecordVitals}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-sm min-h-[44px] active:scale-95 transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>Add Vital Signs Observation</span>
          </button>
        </div>

        {profile.vitals.length > 0 && (
          <div className="overflow-x-auto border border-slate-200 rounded-2xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="px-3 py-2.5">Time</th>
                  <th className="px-3 py-2.5">BP</th>
                  <th className="px-3 py-2.5">HR</th>
                  <th className="px-3 py-2.5">RR</th>
                  <th className="px-3 py-2.5">SpO2</th>
                  <th className="px-3 py-2.5">Temp</th>
                  <th className="px-3 py-2.5">GCS</th>
                  <th className="px-3 py-2.5">Glucose</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {profile.vitals.map((v: VitalSignObservation) => (
                  <tr key={v.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatTimeHHMM(v.recordedAt)}
                    </td>
                    <td className="px-3 py-2 font-bold tabular-nums text-slate-900">
                      {v.bloodPressureSystolic !== null || v.bloodPressureDiastolic !== null
                        ? `${v.bloodPressureSystolic ?? '--'}/${v.bloodPressureDiastolic ?? '--'}`
                        : '—'}
                    </td>
                    <td className="px-3 py-2 font-semibold tabular-nums">
                      {v.heartRate !== null ? `${v.heartRate} bpm` : '—'}
                    </td>
                    <td className="px-3 py-2 font-semibold tabular-nums">
                      {v.respiratoryRate !== null ? `${v.respiratoryRate}/m` : '—'}
                    </td>
                    <td className="px-3 py-2 font-semibold tabular-nums">
                      {v.spo2 !== null ? `${v.spo2}%` : '—'}
                    </td>
                    <td className="px-3 py-2 font-semibold tabular-nums">
                      {v.temperature !== null ? `${v.temperature}°${v.temperatureUnit}` : '—'}
                    </td>
                    <td className="px-3 py-2 font-semibold tabular-nums">
                      {v.gcs !== null ? `${v.gcs}/15` : '—'}
                    </td>
                    <td className="px-3 py-2 font-semibold tabular-nums">
                      {v.bloodGlucose !== null ? `${v.bloodGlucose} mg/dL` : '—'}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteVital(v.id)}
                        aria-label="Remove vital sign observation"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* D. MEDICAL HISTORY & E. CLINICAL ASSESSMENT */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        {/* D. MEDICAL HISTORY */}
        <section className="clinical-card rounded-3xl p-4 sm:p-6 space-y-3.5">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <div className="w-8 h-8 rounded-xl bg-sky-50 text-sky-700 border border-sky-200 flex items-center justify-center">
              <FileHeart className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                D. Medical History &amp; Allergy Status (Optional)
              </h3>
              <p className="text-[11px] text-slate-500">
                Not required in critical care — leave blank if unknown; only pre-known alerts are preserved in QR
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="known-allergies" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  Known Allergies
                </label>
                <button
                  type="button"
                  onClick={() =>
                    persistProfile({
                      ...profile,
                      medicalHistory: {
                        ...profile.medicalHistory,
                        knownAllergies: 'No Known Drug Allergies (NKDA)',
                      },
                    })
                  }
                  className="text-[11px] font-bold text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-full hover:bg-teal-100"
                >
                  Mark NKDA
                </button>
              </div>
              <input
                id="known-allergies"
                type="text"
                value={profile.medicalHistory.knownAllergies}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    medicalHistory: { ...profile.medicalHistory, knownAllergies: e.target.value },
                  })
                }
                onBlur={() => persistProfile(profile)}
                placeholder="e.g. Penicillin, Latex, or Unknown"
                className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="existing-conditions" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Existing Medical Conditions
              </label>
              <input
                id="existing-conditions"
                type="text"
                value={profile.medicalHistory.existingConditions}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    medicalHistory: {
                      ...profile.medicalHistory,
                      existingConditions: e.target.value,
                    },
                  })
                }
                onBlur={() => persistProfile(profile)}
                placeholder="e.g. Hypertension, Type 2 Diabetes, Asthma"
                className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="current-medications" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Current Medications
              </label>
              <input
                id="current-medications"
                type="text"
                value={profile.medicalHistory.currentMedications}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    medicalHistory: {
                      ...profile.medicalHistory,
                      currentMedications: e.target.value,
                    },
                  })
                }
                onBlur={() => persistProfile(profile)}
                placeholder="e.g. Metformin, Warfarin, or Unknown"
                className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="relevant-history" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Relevant Medical History
              </label>
              <textarea
                id="relevant-history"
                rows={2}
                value={profile.medicalHistory.relevantHistory}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    medicalHistory: { ...profile.medicalHistory, relevantHistory: e.target.value },
                  })
                }
                onBlur={() => persistProfile(profile)}
                placeholder="Recent surgeries, hospitalizations, events leading up to emergency..."
                className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl p-3 focus:bg-white focus:border-teal-500 focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* E. CLINICAL ASSESSMENT */}
        <section className="clinical-card rounded-3xl p-4 sm:p-6 space-y-3.5">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center justify-center">
              <Stethoscope className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                E. Clinical Assessment
              </h3>
              <p className="text-[11px] text-slate-500">ABCDE & paramedic clinical observations</p>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1.5">
                Consciousness Level (AVPU)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {AVPU_LEVELS.map((lvl) => {
                  const active = profile.clinicalAssessment.consciousnessLevel === lvl;
                  return (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() =>
                        persistProfile({
                          ...profile,
                          clinicalAssessment: {
                            ...profile.clinicalAssessment,
                            consciousnessLevel: active ? '' : lvl,
                          },
                        })
                      }
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border min-h-[38px] transition-all ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-indigo-50'
                      }`}
                    >
                      {lvl}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="airway-cond" className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                  Airway
                </label>
                <select
                  id="airway-cond"
                  value={profile.clinicalAssessment.airwayCondition}
                  onChange={(e) =>
                    persistProfile({
                      ...profile,
                      clinicalAssessment: {
                        ...profile.clinicalAssessment,
                        airwayCondition: e.target.value,
                      },
                    })
                  }
                  className="w-full text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2.5 min-h-[42px]"
                >
                  <option value="">Not Recorded</option>
                  {AIRWAY_OPTIONS.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="breathing-cond" className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                  Breathing
                </label>
                <select
                  id="breathing-cond"
                  value={profile.clinicalAssessment.breathingCondition}
                  onChange={(e) =>
                    persistProfile({
                      ...profile,
                      clinicalAssessment: {
                        ...profile.clinicalAssessment,
                        breathingCondition: e.target.value,
                      },
                    })
                  }
                  className="w-full text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2.5 min-h-[42px]"
                >
                  <option value="">Not Recorded</option>
                  {BREATHING_OPTIONS.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="circulation-cond" className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                  Circulation
                </label>
                <select
                  id="circulation-cond"
                  value={profile.clinicalAssessment.circulation}
                  onChange={(e) =>
                    persistProfile({
                      ...profile,
                      clinicalAssessment: {
                        ...profile.clinicalAssessment,
                        circulation: e.target.value,
                      },
                    })
                  }
                  className="w-full text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2.5 min-h-[42px]"
                >
                  <option value="">Not Recorded</option>
                  {CIRCULATION_OPTIONS.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="injury-obs" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                  Injury Observations
                </label>
                <input
                  id="injury-obs"
                  type="text"
                  value={profile.clinicalAssessment.injuryObservations}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      clinicalAssessment: {
                        ...profile.clinicalAssessment,
                        injuryObservations: e.target.value,
                      },
                    })
                  }
                  onBlur={() => persistProfile(profile)}
                  placeholder="Visible trauma, lacerations, deformity..."
                  className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 min-h-[44px]"
                />
              </div>

              <div>
                <label htmlFor="symptoms-obs" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                  Symptoms
                </label>
                <input
                  id="symptoms-obs"
                  type="text"
                  value={profile.clinicalAssessment.symptoms}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      clinicalAssessment: { ...profile.clinicalAssessment, symptoms: e.target.value },
                    })
                  }
                  onBlur={() => persistProfile(profile)}
                  placeholder="Diaphoresis, nausea, dizziness..."
                  className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 min-h-[44px]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="assessment-notes" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                Paramedic Assessment Notes
              </label>
              <textarea
                id="assessment-notes"
                rows={2}
                value={profile.clinicalAssessment.paramedicAssessmentNotes}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    clinicalAssessment: {
                      ...profile.clinicalAssessment,
                      paramedicAssessmentNotes: e.target.value,
                    },
                  })
                }
                onBlur={() => persistProfile(profile)}
                placeholder="Clinical narrative & scene findings..."
                className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl p-3 focus:bg-white focus:border-teal-500 focus:outline-none"
              />
            </div>
          </div>
        </section>
      </div>

      {/* F. TREATMENT ADMINISTERED (INTEGRATED WITH EXISTING VERIFIED RUN-SHEET) */}
      <section className="clinical-card rounded-3xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center">
              <Pill className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                F. Treatment Administered (Verified Run-Sheet)
              </h3>
              <p className="text-[11px] text-slate-500">
                Linked directly to AI-extracted & paramedic-verified run-sheet records (zero duplication)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onGoToCapture}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs font-bold min-h-[40px]"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Add via AI Capture</span>
          </button>
        </div>

        {chronologicalRecords.length === 0 ? (
          <div className="bg-slate-50 border border-dashed border-slate-300 rounded-2xl p-6 text-center space-y-2">
            <p className="text-xs sm:text-sm text-slate-600 font-medium">
              No medications or procedures logged yet for {profile.patientId}.
            </p>
            <button
              type="button"
              onClick={onGoToCapture}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold min-h-[40px]"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Record Treatment in Capture</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Medications */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Medications Administered ({medicationRecords.length})
              </h4>
              {medicationRecords.length === 0 ? (
                <div className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3 border border-slate-200">
                  No medications recorded.
                </div>
              ) : (
                <div className="space-y-2">
                  {medicationRecords.map((m) => (
                    <div
                      key={m.eventId || m.id}
                      className="p-3 rounded-2xl bg-slate-50/90 border border-slate-200 flex items-start justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <div className="font-bold text-sm text-slate-900">
                          {m.drug}
                          {m.unit !== 'N/A' ? ` · ${m.dose} ${m.unit}` : ''}
                        </div>
                        <div className="text-xs text-slate-600">
                          Route: <strong>{m.route}</strong> · Indication: <span className="capitalize">{m.reason}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>{formatTimeHHMM(m.administeredAt)}</span>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className="text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full">
                          Human-Verified
                        </span>
                        <span className="text-[10px] font-semibold bg-teal-50 text-teal-800 border border-teal-200 px-2 py-0.5 rounded-full">
                          {m.extractionSource === 'ai-ner' ? 'AI-NER' : 'NLP/Verified'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Procedures */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Procedures Performed ({procedureRecords.length})
              </h4>
              {procedureRecords.length === 0 ? (
                <div className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3 border border-slate-200">
                  No procedures recorded.
                </div>
              ) : (
                <div className="space-y-2">
                  {procedureRecords.map((p) => (
                    <div
                      key={p.eventId || p.id}
                      className="p-3 rounded-2xl bg-cyan-50/50 border border-cyan-200/80 flex items-start justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <div className="font-bold text-sm text-slate-900">
                          {p.procedureName || p.drug}
                        </div>
                        <div className="text-xs text-slate-600 capitalize">
                          Indication: {p.reason}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>{formatTimeHHMM(p.administeredAt)}</span>
                        </div>
                      </div>
                      <span className="text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full">
                        Human-Verified
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* G. PARAMEDIC DETAILS */}
      <section className="clinical-card rounded-3xl p-4 sm:p-6 space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <div className="w-8 h-8 rounded-xl bg-teal-50 text-teal-700 border border-teal-200 flex items-center justify-center">
            <Ambulance className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
              G. Paramedic Details
            </h3>
            <p className="text-[11px] text-slate-500">Crew identification, destination & handover time</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="paramedic-id" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
              Paramedic ID
            </label>
            <input
              id="paramedic-id"
              type="text"
              value={profile.paramedicDetails.paramedicId}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  paramedicDetails: { ...profile.paramedicDetails, paramedicId: e.target.value },
                })
              }
              onBlur={() => persistProfile(profile)}
              placeholder="e.g. PM-0412"
              className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="ambulance-id" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
              Ambulance ID
            </label>
            <input
              id="ambulance-id"
              type="text"
              value={profile.paramedicDetails.ambulanceId}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  paramedicDetails: { ...profile.paramedicDetails, ambulanceId: e.target.value },
                })
              }
              onBlur={() => persistProfile(profile)}
              placeholder="MEDIC-04 · ALS Rescue"
              className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="hospital-destination" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
              Hospital Destination
            </label>
            <input
              id="hospital-destination"
              type="text"
              value={profile.paramedicDetails.hospitalDestination}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  paramedicDetails: {
                    ...profile.paramedicDetails,
                    hospitalDestination: e.target.value,
                  },
                })
              }
              onBlur={() => persistProfile(profile)}
              placeholder="Trauma Bay 1"
              className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="handover-time" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
              Incident Handover Time
            </label>
            <input
              id="handover-time"
              type="datetime-local"
              value={toDateTimeLocalValue(profile.paramedicDetails.handoverTime)}
              onChange={(e) =>
                persistProfile({
                  ...profile,
                  paramedicDetails: {
                    ...profile.paramedicDetails,
                    handoverTime: e.target.value ? new Date(e.target.value).toISOString() : '',
                  },
                })
              }
              className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2.5 min-h-[44px]"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-4">
            <label htmlFor="additional-handover-notes" className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
              Additional Handover Notes
            </label>
            <textarea
              id="additional-handover-notes"
              rows={2}
              value={profile.paramedicDetails.additionalHandoverNotes}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  paramedicDetails: {
                    ...profile.paramedicDetails,
                    additionalHandoverNotes: e.target.value,
                  },
                })
              }
              onBlur={() => persistProfile(profile)}
              placeholder="Family contact, scene hazards, advance directives, or special ED prep notes..."
              className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl p-3 focus:bg-white focus:border-teal-500 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* UNIFIED CLINICAL RECORD GENERATION & PRE-SUBMISSION REVIEW */}
      <section className="clinical-card rounded-3xl overflow-hidden border-teal-200">
        <div className="bg-slate-50 px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-teal-600" />
              <span>Unified Clinical Handover Record & Submission</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Combines patient demographics, vitals, history, assessment, verified medications/procedures, and HL7 FHIR R4 Bundle.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              id="btn-compile-handover-preview"
              type="button"
              onClick={handleGenerateReview}
              disabled={isGenerating}
              className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-bold min-h-[44px] active:scale-95 transition-all"
            >
              {unifiedReview ? 'Refresh Review Summary' : 'Generate Clinical Record'}
            </button>

            <button
              id="btn-submit-handover-ed"
              type="button"
              onClick={handleSubmitHandover}
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-teal-700 to-emerald-600 hover:from-teal-600 hover:to-emerald-500 text-white text-xs font-bold uppercase tracking-wider shadow-md min-h-[44px] active:scale-95 transition-all"
            >
              <Send className="w-4 h-4" />
              <span>{isSubmitting ? 'Submitting...' : 'Submit Handover to ED'}</span>
            </button>

            <button
              id="btn-paramedic-generate-qr-submission"
              type="button"
              onClick={handleGenerateParamedicQR}
              disabled={isGeneratingQR}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-teal-300 border border-slate-800 text-xs font-bold uppercase tracking-wider shadow-md min-h-[44px] active:scale-95 transition-all"
            >
              <QrCode className="w-4 h-4 text-teal-400" />
              <span>{isGeneratingQR ? 'Generating QR...' : 'GENERATE PATIENT QR'}</span>
            </button>
          </div>
        </div>

        {unifiedReview && (
          <div id="unified-handover-review" className="p-4 sm:p-6 space-y-4 bg-white">
            {/* Provenance Badges */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                AI-Extracted Treatments: {unifiedReview.provenanceSummary.aiExtractedCount}
              </span>
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-sky-50 text-sky-800 border border-sky-200">
                Manual Clinical Fields: {unifiedReview.provenanceSummary.manualCount}
              </span>
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                Human-Verified Sign-offs: {unifiedReview.provenanceSummary.humanVerifiedCount}
              </span>
              <span className="text-[11px] font-mono font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                HLC: {unifiedReview.hlcTimestamp}
              </span>
            </div>

            {/* Structured Summary Preview */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-bold text-slate-800 uppercase text-[10px] tracking-wider">
                  Patient & Incident
                </div>
                <div>
                  Name:{' '}
                  <strong>
                    {displayOrUnknown(
                      unifiedReview.clinicalProfile.identification.fullName,
                      unifiedReview.clinicalProfile.identification.identificationStatus === 'Unidentified'
                        ? 'Unknown (Unidentified)'
                        : 'Unknown'
                    )}
                  </strong>
                </div>
                <div>
                  Age / Sex:{' '}
                  <strong>
                    {unifiedReview.clinicalProfile.identification.age !== null
                      ? `${unifiedReview.clinicalProfile.identification.age} ${unifiedReview.clinicalProfile.identification.ageUnit}`
                      : 'Unknown'}{' '}
                    · {displayOrUnknown(unifiedReview.clinicalProfile.identification.gender, 'Unknown')}
                  </strong>
                </div>
                <div>
                  Chief Complaint:{' '}
                  <strong>{displayOrUnknown(unifiedReview.clinicalProfile.emergency.chiefComplaint)}</strong>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-bold text-slate-800 uppercase text-[10px] tracking-wider">
                  History & Assessment
                </div>
                <div>
                  Allergies:{' '}
                  <strong>{displayOrUnknown(unifiedReview.clinicalProfile.medicalHistory.knownAllergies)}</strong>
                </div>
                <div>
                  Consciousness:{' '}
                  <strong>
                    {displayOrUnknown(unifiedReview.clinicalProfile.clinicalAssessment.consciousnessLevel, 'Unknown')}
                  </strong>
                </div>
                <div>
                  Vitals Recorded: <strong>{unifiedReview.clinicalProfile.vitals.length}</strong>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-bold text-slate-800 uppercase text-[10px] tracking-wider">
                  Verified Interventions
                </div>
                <div>
                  Medications: <strong>{medicationRecords.length}</strong>
                </div>
                <div>
                  Procedures: <strong>{procedureRecords.length}</strong>
                </div>
                <div>
                  FHIR R4 Resources: <strong>{unifiedReview.fhirBundle?.entry?.length ?? 0}</strong>
                </div>
              </div>
            </div>

            {/* Clinical Summary Text */}
            <pre className="text-xs font-mono bg-slate-900 text-slate-100 p-4 rounded-2xl overflow-x-auto leading-relaxed">
              {unifiedReview.clinicalSummaryText}
            </pre>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowFhirPreview((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold min-h-[38px]"
              >
                <FileCode2 className="w-3.5 h-3.5 text-teal-700" />
                <span>{showFhirPreview ? 'Hide FHIR R4 Bundle' : 'Inspect FHIR R4 Bundle'}</span>
              </button>

              <button
                type="button"
                onClick={() => exportUnifiedHandoverJson(unifiedReview)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs font-bold min-h-[38px]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Unified FHIR Bundle</span>
              </button>
            </div>

            {showFhirPreview && (
              <pre className="text-[11px] font-mono bg-slate-950 text-teal-200 p-4 rounded-2xl overflow-x-auto max-h-80">
                {JSON.stringify(unifiedReview.fhirBundle, null, 2)}
              </pre>
            )}
          </div>
        )}
      </section>

      {activeQRModal && (
        <PatientQRModal
          isOpen={true}
          handover={activeQRModal.handover}
          qrResult={activeQRModal.qrResult}
          onClose={() => setActiveQRModal(null)}
          onRevoke={handleRevokeParamedicQR}
        />
      )}
    </div>
  );
};
