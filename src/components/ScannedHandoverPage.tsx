import React, { useState, useEffect } from 'react';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileText,
  HeartPulse,
  KeyRound,
  Pill,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import type { UnifiedClinicalHandoverRecord } from '../lib/types';
import { getDB, getHandoverById } from '../lib/db';
import { sha256 } from '../lib/chain';
import { displayOrUnknown, formatTimeHHMM } from '../lib/fhir';
import { sortRecordsByHLC } from '../lib/hlc';
import {
  computeEffectiveTokenStatus,
  decodeEncryptedHandoverQRPayload,
  decodeHandoverQRPayload,
  DEFAULT_HOSPITAL_NAME,
  extractOpaqueTokenFromScanInput,
  provisionQRHandoverKey,
  provisionQRHandoverPassphrase,
} from '../lib/qrHandover';

interface ScannedHandoverPageProps {
  scanInput: string;
  onReturnToApp: () => void;
}

export const ScannedHandoverPage: React.FC<ScannedHandoverPageProps> = ({
  scanInput,
  onReturnToApp,
}) => {
  const [handover, setHandover] = useState<UnifiedClinicalHandoverRecord | null>(null);
  const [tokenId, setTokenId] = useState<string>('');
  const [hospitalName, setHospitalName] = useState<string>(DEFAULT_HOSPITAL_NAME);
  const [errorState, setErrorState] = useState<{ title: string; message: string } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [keyInput, setKeyInput] = useState('');
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let active = true;

    async function resolveScan() {
      setIsLoading(true);
      setErrorState(null);
      setHandover(null);

      // 1. Try self-contained encrypted (e2_...) or compact portable QR payload
      let portable = null;
      try {
        portable =
          (await decodeEncryptedHandoverQRPayload(scanInput)) ||
          decodeHandoverQRPayload(scanInput);
      } catch (err) {
        if (!active) return;
        setErrorState({
          title: 'Invalid or Tampered Encrypted QR',
          message:
            err instanceof Error
              ? err.message
              : 'Unable to decrypt QR handover payload with this device key.',
        });
        setIsLoading(false);
        return;
      }
      if (portable) {
        try {
          if (portable.tokenId && portable.tokenId !== 'PORTABLE-QR') {
            const db = getDB();
            const localTok = await db.qrTokens.where('tokenId').equals(portable.tokenId).first();
            if (localTok) {
              const eff = computeEffectiveTokenStatus(localTok);
              if (eff === 'REVOKED') {
                if (!active) return;
                setErrorState({
                  title: 'Revoked QR',
                  message: `This patient handover QR (${localTok.tokenId}) was revoked${localTok.revokedBy ? ` by ${localTok.revokedBy}` : ''}.`,
                });
                setIsLoading(false);
                return;
              }
              if (eff === 'EXPIRED') {
                if (!active) return;
                setErrorState({
                  title: 'Expired QR',
                  message: `This patient handover QR (${localTok.tokenId}) expired at ${new Date(localTok.expiresAt).toLocaleString()}.`,
                });
                setIsLoading(false);
                return;
              }
            }
          }
        } catch {
          // On a separate phone, IndexedDB may not have local tokens; proceed with portable payload
        }

        if (portable.expiresAt && new Date(portable.expiresAt).getTime() <= Date.now()) {
          if (!active) return;
          setErrorState({
            title: 'Expired QR',
            message: `This patient handover QR expired at ${new Date(portable.expiresAt).toLocaleString()}.`,
          });
          setIsLoading(false);
          return;
        }

        if (!active) return;
        setHandover(portable.handover);
        setTokenId(portable.tokenId);
        setHospitalName(portable.hospitalName);
        setIsLoading(false);
        return;
      }

      // 2. Fallback to same-device opaque IndexedDB token lookup (f2r_...)
      const opaque = extractOpaqueTokenFromScanInput(scanInput);
      if (!opaque) {
        if (!active) return;
        setErrorState({
          title: 'Invalid QR Reference',
          message: 'Scanned QR data does not contain a valid F2R patient handover reference.',
        });
        setIsLoading(false);
        return;
      }

      try {
        const db = getDB();
        const tokenHash = await sha256(opaque);
        const tokenRecord = await db.qrTokens.get(tokenHash);
        if (!tokenRecord) {
          if (!active) return;
          setErrorState({
            title: 'Patient Record Unavailable on This Device',
            message:
              'This QR contains a device-local token not found in this phone/browser storage. Generate a Web Record Link QR or Phone Text QR from the ER View.',
          });
          setIsLoading(false);
          return;
        }

        const eff = computeEffectiveTokenStatus(tokenRecord);
        if (eff === 'REVOKED') {
          if (!active) return;
          setErrorState({
            title: 'Revoked QR',
            message: `This patient handover QR (${tokenRecord.tokenId}) was revoked.`,
          });
          setIsLoading(false);
          return;
        }
        if (eff === 'EXPIRED') {
          if (!active) return;
          setErrorState({
            title: 'Expired QR',
            message: `This patient handover QR expired at ${new Date(tokenRecord.expiresAt).toLocaleString()}.`,
          });
          setIsLoading(false);
          return;
        }

        const localHandover = await getHandoverById(tokenRecord.handoverId);
        if (!localHandover) {
          if (!active) return;
          setErrorState({
            title: 'Patient Record Unavailable',
            message: `Linked clinical handover ${tokenRecord.handoverId} could not be found.`,
          });
          setIsLoading(false);
          return;
        }

        if (!active) return;
        setHandover(localHandover);
        setTokenId(tokenRecord.tokenId);
        setHospitalName(tokenRecord.hospitalName);
      } catch {
        if (!active) return;
        setErrorState({
          title: 'Unable to Load Record',
          message: 'Could not read clinical handover data from QR.',
        });
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void resolveScan();
    return () => {
      active = false;
    };
  }, [scanInput, retryTick]);

  const handleUnlockWithKey = async () => {
    const val = keyInput.trim();
    if (!val) return;
    try {
      if (/^[A-Za-z0-9_-]{43,44}=*$/.test(val) || /^[0-9a-fA-F]{64}$/.test(val)) {
        provisionQRHandoverKey(val);
      } else {
        await provisionQRHandoverPassphrase(val);
      }
      setKeyInput('');
      setRetryTick((n) => n + 1);
    } catch (err) {
      setErrorState({
        title: 'Key Provisioning Failed',
        message: err instanceof Error ? err.message : 'Unable to apply decryption key.',
      });
    }
  };

  const profile = handover?.clinicalProfile;
  const meds = handover
    ? sortRecordsByHLC(handover.verifiedRecords, 'asc').filter((r) => !r.isProcedure)
    : [];
  const procs = handover
    ? sortRecordsByHLC(handover.verifiedRecords, 'asc').filter((r) => r.isProcedure)
    : [];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-16">
      <div className="max-w-[1160px] mx-auto px-3.5 sm:px-6 py-5 space-y-5">
        {/* Top Clinical Banner */}
        <header className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="h-1.5 w-full bg-gradient-to-r from-teal-600 via-cyan-600 to-emerald-500" />
          <div className="p-4 sm:p-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-slate-900 text-teal-300 flex items-center justify-center flex-shrink-0">
                <Stethoscope className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-display text-base sm:text-xl font-extrabold text-slate-900 uppercase tracking-tight">
                  EMERGENCY PATIENT CLINICAL RECORD
                </h1>
                <p className="text-xs text-slate-500">
                  {hospitalName} {tokenId ? `· QR Ref: ${tokenId}` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 print:hidden">
              {handover && (
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold text-slate-800 min-h-[40px]"
                >
                  <Printer className="w-4 h-4 text-teal-700" />
                  <span>Print Record</span>
                </button>
              )}
              <button
                type="button"
                onClick={onReturnToApp}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-600 text-white text-xs font-bold min-h-[40px]"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Open F2R App</span>
              </button>
            </div>
          </div>
        </header>

        {isLoading && (
          <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center text-sm text-slate-600">
            Loading patient handover details...
          </div>
        )}

        {!isLoading && errorState && (
          <div className="bg-rose-50 border border-rose-300 border-l-4 border-l-rose-600 rounded-3xl p-6 space-y-3 text-rose-950">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-6 h-6 text-rose-600 flex-shrink-0 mt-0.5" />
              <div>
                <h2 className="font-bold text-base">{errorState.title}</h2>
                <p className="text-sm mt-1">{errorState.message}</p>
              </div>
            </div>
            {(errorState.title.includes('Encrypted') ||
              errorState.message.includes('AES-256-GCM') ||
              errorState.message.includes('provisioned')) && (
              <div className="bg-white border border-rose-200 rounded-2xl p-3.5 space-y-2">
                <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-teal-700" />
                  <span>Provision Matching EMS/ED AES-256-GCM Key (if opened in another browser)</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={keyInput}
                    onChange={(e) => setKeyInput(e.target.value)}
                    placeholder="Paste AES key from Paramedic QR Modal..."
                    className="flex-1 min-w-[220px] rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => void handleUnlockWithKey()}
                    className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-600 text-white text-xs font-bold min-h-[38px]"
                  >
                    Unlock Record
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {!isLoading && handover && profile && (
          <div id="scanned-patient-clinical-record" className="space-y-4">
            {/* Status Strip */}
            <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span className="font-bold text-emerald-800">
                  {handover.edReconciled ? 'ED Reconciled Handover' : `Handover Status: ${handover.status}`}
                </span>
              </div>
              <span className="font-mono text-slate-600">
                Patient: {profile.patientId} · Incident: {displayOrUnknown(profile.emergency.incidentId)}
              </span>
            </div>

            {/* Chief Complaint & Allergies */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <section className="md:col-span-7 bg-white rounded-3xl border border-slate-200 border-l-4 border-l-amber-500 p-5 shadow-sm">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 block mb-1">
                  Chief Complaint
                </span>
                <div className="font-display text-lg sm:text-xl font-extrabold text-slate-900">
                  {displayOrUnknown(profile.emergency.chiefComplaint)}
                </div>
                <div className="text-xs text-slate-600 mt-1">
                  Emergency Type: <strong>{displayOrUnknown(profile.emergency.emergencyType)}</strong>
                </div>
              </section>

              <section className="md:col-span-5 bg-rose-50/70 rounded-3xl border border-rose-300 border-l-4 border-l-rose-600 p-5 shadow-sm">
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700 block mb-1">
                  Known Allergies
                </span>
                <div className="font-display text-base sm:text-lg font-extrabold text-slate-900">
                  {displayOrUnknown(profile.medicalHistory.knownAllergies)}
                </div>
              </section>
            </div>

            {/* Patient Identification & Emergency Info */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-2.5 text-xs">
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
                  Patient Identification
                </h2>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-slate-500 block">Name</span>
                    <span className="font-bold text-sm text-slate-900">
                      {displayOrUnknown(
                        profile.identification.fullName,
                        profile.identification.identificationStatus === 'Unidentified'
                          ? 'Unknown (Unidentified)'
                          : 'Unknown'
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Age / Sex</span>
                    <span className="font-bold text-sm text-slate-900">
                      {profile.identification.age !== null
                        ? `${profile.identification.age} ${profile.identification.ageUnit}`
                        : 'Unknown'}{' '}
                      · {displayOrUnknown(profile.identification.gender, 'Unknown')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Patient ID</span>
                    <span className="font-mono font-bold text-slate-900">{profile.patientId}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Date of Birth</span>
                    <span className="font-semibold text-slate-800">
                      {displayOrUnknown(profile.identification.dateOfBirth)}
                    </span>
                  </div>
                </div>
              </section>

              <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-2.5 text-xs">
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
                  Emergency &amp; Crew Details
                </h2>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-slate-500 block">Incident ID</span>
                    <span className="font-mono font-bold text-slate-900">
                      {displayOrUnknown(profile.emergency.incidentId)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Location</span>
                    <span className="font-semibold text-slate-900">
                      {displayOrUnknown(profile.emergency.incidentLocation)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Mechanism of Injury</span>
                    <span className="font-semibold text-slate-900">
                      {displayOrUnknown(profile.emergency.mechanismOfInjury)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Ambulance / Paramedic</span>
                    <span className="font-semibold text-slate-900">
                      {displayOrUnknown(profile.paramedicDetails.ambulanceId)} ·{' '}
                      {displayOrUnknown(profile.paramedicDetails.paramedicId)}
                    </span>
                  </div>
                </div>
              </section>
            </div>

            {/* Vital Signs */}
            <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2 flex items-center gap-2">
                <HeartPulse className="w-4 h-4 text-rose-600" />
                <span>Vital Signs ({profile.vitals.length})</span>
              </h2>
              {profile.vitals.length === 0 ? (
                <p className="text-xs text-slate-500">Not Recorded</p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
                      <tr>
                        <th className="px-3 py-2">Time</th>
                        <th className="px-3 py-2">BP</th>
                        <th className="px-3 py-2">HR</th>
                        <th className="px-3 py-2">RR</th>
                        <th className="px-3 py-2">SpO2</th>
                        <th className="px-3 py-2">Temp</th>
                        <th className="px-3 py-2">GCS</th>
                        <th className="px-3 py-2">Glucose</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {profile.vitals.map((v) => (
                        <tr key={v.id}>
                          <td className="px-3 py-2 font-mono">{formatTimeHHMM(v.recordedAt)}</td>
                          <td className="px-3 py-2 font-bold">
                            {v.bloodPressureSystolic !== null || v.bloodPressureDiastolic !== null
                              ? `${v.bloodPressureSystolic ?? '--'}/${v.bloodPressureDiastolic ?? '--'} mmHg`
                              : 'Not Recorded'}
                          </td>
                          <td className="px-3 py-2">{v.heartRate !== null ? `${v.heartRate} bpm` : 'Not Recorded'}</td>
                          <td className="px-3 py-2">{v.respiratoryRate !== null ? `${v.respiratoryRate}/min` : 'Not Recorded'}</td>
                          <td className="px-3 py-2">{v.spo2 !== null ? `${v.spo2}%` : 'Not Recorded'}</td>
                          <td className="px-3 py-2">{v.temperature !== null ? `${v.temperature}°${v.temperatureUnit}` : 'Not Recorded'}</td>
                          <td className="px-3 py-2">{v.gcs !== null ? `${v.gcs}/15` : 'Not Recorded'}</td>
                          <td className="px-3 py-2">{v.bloodGlucose !== null ? `${v.bloodGlucose} mg/dL` : 'Not Recorded'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Medical History & Clinical Assessment */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-2 text-xs">
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
                  Medical History
                </h2>
                <div>
                  <span className="text-slate-500 block">Existing Conditions</span>
                  <span className="font-semibold text-slate-900">{displayOrUnknown(profile.medicalHistory.existingConditions)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Current Medications</span>
                  <span className="font-semibold text-slate-900">{displayOrUnknown(profile.medicalHistory.currentMedications)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Relevant History</span>
                  <span className="font-semibold text-slate-900">{displayOrUnknown(profile.medicalHistory.relevantHistory)}</span>
                </div>
              </section>

              <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-2 text-xs">
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2">
                  Clinical Assessment
                </h2>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-slate-500 block">Consciousness</span>
                    <span className="font-bold text-slate-900">{displayOrUnknown(profile.clinicalAssessment.consciousnessLevel, 'Unknown')}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Airway</span>
                    <span className="font-semibold text-slate-900">{displayOrUnknown(profile.clinicalAssessment.airwayCondition)}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Breathing</span>
                    <span className="font-semibold text-slate-900">{displayOrUnknown(profile.clinicalAssessment.breathingCondition)}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Circulation</span>
                    <span className="font-semibold text-slate-900">{displayOrUnknown(profile.clinicalAssessment.circulation)}</span>
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 block">Injuries / Symptoms</span>
                  <span className="font-semibold text-slate-900">
                    {displayOrUnknown(profile.clinicalAssessment.injuryObservations)} · {displayOrUnknown(profile.clinicalAssessment.symptoms)}
                  </span>
                </div>
              </section>
            </div>

            {/* Medications & Procedures */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-2.5 text-xs">
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2 flex items-center gap-2">
                  <Pill className="w-4 h-4 text-teal-700" />
                  <span>Medications Administered ({meds.length})</span>
                </h2>
                {meds.length === 0 ? (
                  <p className="text-slate-500">None recorded</p>
                ) : (
                  <div className="space-y-2">
                    {meds.map((m) => (
                      <div key={m.eventId || m.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">
                            {m.drug} {m.unit !== 'N/A' ? `${m.dose} ${m.unit}` : ''} ({m.route})
                          </div>
                          <div className="text-slate-600 capitalize">Indication: {m.reason}</div>
                        </div>
                        <span className="font-mono text-slate-600">{formatTimeHHMM(m.administeredAt)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-2.5 text-xs">
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2 flex items-center gap-2">
                  <Activity className="w-4 h-4 text-cyan-700" />
                  <span>Procedures Performed ({procs.length})</span>
                </h2>
                {procs.length === 0 ? (
                  <p className="text-slate-500">None recorded</p>
                ) : (
                  <div className="space-y-2">
                    {procs.map((pr) => (
                      <div key={pr.eventId || pr.id} className="p-2.5 rounded-xl bg-cyan-50/50 border border-cyan-200 flex justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">{pr.procedureName || pr.drug}</div>
                          <div className="text-slate-600 capitalize">Indication: {pr.reason}</div>
                        </div>
                        <span className="font-mono text-slate-600">{formatTimeHHMM(pr.administeredAt)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Paramedic Notes & Timeline */}
            <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-2.5 text-xs">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-2 flex items-center gap-2">
                <FileText className="w-4 h-4 text-teal-700" />
                <span>Original Paramedic Notes &amp; Handover Summary</span>
              </h2>
              <pre className="whitespace-pre-wrap font-sans text-slate-800 bg-slate-50 border border-slate-200 rounded-2xl p-3.5 leading-relaxed">
                {profile.clinicalAssessment.paramedicAssessmentNotes || handover.paramedicNarrative || 'Not Recorded'}
              </pre>
              {profile.paramedicDetails.additionalHandoverNotes && (
                <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-teal-950">
                  <strong>Additional Handover Notes:</strong> {profile.paramedicDetails.additionalHandoverNotes}
                </div>
              )}
              <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1">
                <Clock className="w-3.5 h-3.5" />
                <span>
                  {handover.edReconciled
                    ? `Reconciled by ${handover.reconciledBy || 'Receiving ED'}`
                    : 'Prehospital Handover'}
                </span>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 ml-2" />
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
