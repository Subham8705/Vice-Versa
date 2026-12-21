import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, HeartPulse, Plus, User } from 'lucide-react';
import {
  addVitalSignObservation,
  getLatestHandoverForPatient,
  getPatientClinicalProfile,
  savePatientClinicalProfile,
} from '../lib/db';
import { invalidateStaleQrIfChanged } from '../lib/handoverManager';
import type {
  PatientClinicalProfile,
  PatientEncounter,
} from '../lib/types';

interface ParamedicPatientInfoSectionProps {
  activePatient: PatientEncounter | null;
  onProfileUpdated?: () => void;
}

export const ParamedicPatientInfoSection: React.FC<ParamedicPatientInfoSectionProps> = ({
  activePatient,
  onProfileUpdated,
}) => {
  const [profile, setProfile] = useState<PatientClinicalProfile | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');

  useEffect(() => {
    const pid = activePatient?.id;
    if (!pid) {
      setProfile(null);
      return;
    }
    let cancelled = false;
    getPatientClinicalProfile(pid, activePatient.encounterId)
      .then((loaded) => {
        if (!cancelled) setProfile(loaded);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activePatient?.id, activePatient?.encounterId]);

  const persistProfile = async (next: PatientClinicalProfile) => {
    setProfile(next);
    setSaveStatus('saving');
    try {
      const saved = await savePatientClinicalProfile(next);
      setProfile(saved);
      const existingHandover = await getLatestHandoverForPatient(saved.patientId);
      if (existingHandover) {
        await invalidateStaleQrIfChanged({
          ...existingHandover,
          clinicalProfile: saved,
        });
      }
      setSaveStatus('saved');
      setTimeout(() => setSaveStatus('idle'), 1500);
      onProfileUpdated?.();
    } catch {
      setSaveStatus('idle');
    }
  };

  if (!activePatient || !profile) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-4 text-xs text-slate-500">
        Loading patient chart...
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-xs space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="flex items-center gap-2">
          <User className="w-4 h-4 text-teal-600" />
          <h3 className="text-sm font-bold text-slate-900">A. Patient Information</h3>
          <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
            {activePatient.id}
          </span>
          <span className="font-mono text-[11px] text-slate-500">
            {activePatient.encounterId}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {saveStatus === 'saved' && (
            <span className="text-[11px] font-semibold text-emerald-700">Saved</span>
          )}
          <button
            type="button"
            onClick={() => setShowMore((prev) => !prev)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50"
          >
            <span>{showMore ? 'Hide Details' : 'Incident & Unit Details'}</span>
            {showMore ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Primary Required Fields */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
        <div className="lg:col-span-2">
          <label
            htmlFor="unified-patient-name"
            className="block text-[11px] font-semibold text-slate-600 mb-1"
          >
            Patient Name
          </label>
          <input
            id="unified-patient-name"
            type="text"
            value={profile.identification.fullName}
            onChange={(e) =>
              setProfile({
                ...profile,
                identification: {
                  ...profile.identification,
                  fullName: e.target.value,
                  identificationStatus: e.target.value.trim() ? 'Identified' : 'Unidentified',
                },
              })
            }
            onBlur={() => void persistProfile(profile)}
            placeholder="Full name (blank if unknown)"
            className="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        <div>
          <label
            htmlFor="unified-patient-age"
            className="block text-[11px] font-semibold text-slate-600 mb-1"
          >
            Age
          </label>
          <input
            id="unified-patient-age"
            type="number"
            min={0}
            max={130}
            value={profile.identification.age ?? ''}
            onChange={(e) => {
              const raw = e.target.value.trim();
              setProfile({
                ...profile,
                identification: {
                  ...profile.identification,
                  age: raw === '' ? null : Number(raw),
                },
              });
            }}
            onBlur={() => void persistProfile(profile)}
            placeholder="Years"
            className="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        <div>
          <label
            htmlFor="unified-patient-sex"
            className="block text-[11px] font-semibold text-slate-600 mb-1"
          >
            Sex
          </label>
          <select
            id="unified-patient-sex"
            value={profile.identification.gender}
            onChange={(e) => {
              const next: PatientClinicalProfile = {
                ...profile,
                identification: {
                  ...profile.identification,
                  gender: e.target.value as PatientClinicalProfile['identification']['gender'],
                },
              };
              void persistProfile(next);
            }}
            className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
          >
            <option value="">Not Recorded</option>
            <option value="Male">Male</option>
            <option value="Female">Female</option>
            <option value="Other">Other</option>
            <option value="Unknown">Unknown</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="unified-patient-avpu"
            className="block text-[11px] font-semibold text-slate-600 mb-1"
          >
            Consciousness (AVPU)
          </label>
          <select
            id="unified-patient-avpu"
            value={profile.clinicalAssessment.consciousnessLevel}
            onChange={(e) => {
              const next: PatientClinicalProfile = {
                ...profile,
                clinicalAssessment: {
                  ...profile.clinicalAssessment,
                  consciousnessLevel: e.target.value as PatientClinicalProfile['clinicalAssessment']['consciousnessLevel'],
                },
              };
              void persistProfile(next);
            }}
            className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
          >
            <option value="">Not Recorded</option>
            <option value="Alert">Alert (A)</option>
            <option value="Voice">Voice (V)</option>
            <option value="Pain">Pain (P)</option>
            <option value="Unresponsive">Unresponsive (U)</option>
            <option value="Confused">Confused</option>
            <option value="Unknown">Unknown</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="unified-chief-complaint"
            className="block text-[11px] font-semibold text-slate-600 mb-1"
          >
            Chief Complaint
          </label>
          <input
            id="unified-chief-complaint"
            type="text"
            value={profile.emergency.chiefComplaint}
            onChange={(e) =>
              setProfile({
                ...profile,
                emergency: {
                  ...profile.emergency,
                  chiefComplaint: e.target.value,
                },
              })
            }
            onBlur={() => void persistProfile(profile)}
            placeholder="e.g. Chest pain, Trauma"
            className="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>
      </div>

      {/* Optional Expandable Incident, Allergy & Paramedic Details */}
      {showMore && (
        <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Incident ID
            </label>
            <input
              type="text"
              value={profile.emergency.incidentId}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  emergency: { ...profile.emergency, incidentId: e.target.value },
                })
              }
              onBlur={() => void persistProfile(profile)}
              className="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Emergency Type / Presenting
            </label>
            <input
              type="text"
              value={profile.emergency.emergencyType}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  emergency: { ...profile.emergency, emergencyType: e.target.value },
                })
              }
              onBlur={() => void persistProfile(profile)}
              placeholder="e.g. Cardiac, Trauma, Respiratory"
              className="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Known Allergy Status (If Known)
            </label>
            <input
              type="text"
              value={profile.medicalHistory.knownAllergies}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  medicalHistory: { ...profile.medicalHistory, knownAllergies: e.target.value },
                })
              }
              onBlur={() => void persistProfile(profile)}
              placeholder="Leave blank if unknown"
              className="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Paramedic / Unit ID
            </label>
            <input
              type="text"
              value={profile.paramedicDetails.ambulanceId}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  paramedicDetails: { ...profile.paramedicDetails, ambulanceId: e.target.value },
                })
              }
              onBlur={() => void persistProfile(profile)}
              placeholder="e.g. MEDIC-04"
              className="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Mechanism of Injury / Clinical Observations
            </label>
            <input
              type="text"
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
              onBlur={() => void persistProfile(profile)}
              placeholder="Primary findings, airway/breathing/circulation observations..."
              className="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Hospital Destination
            </label>
            <input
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
              onBlur={() => void persistProfile(profile)}
              placeholder="Trauma Bay 1 · Metro General ED"
              className="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs"
            />
          </div>
        </div>
      )}
    </div>
  );
};

interface ParamedicVitalsSectionProps {
  activePatient: PatientEncounter | null;
  onVitalsUpdated?: () => void;
}

export const ParamedicVitalsSection: React.FC<ParamedicVitalsSectionProps> = ({
  activePatient,
  onVitalsUpdated,
}) => {
  const [profile, setProfile] = useState<PatientClinicalProfile | null>(null);
  const [bpSys, setBpSys] = useState('');
  const [bpDia, setBpDia] = useState('');
  const [hr, setHr] = useState('');
  const [rr, setRr] = useState('');
  const [spo2, setSpo2] = useState('');
  const [temp, setTemp] = useState('');
  const [gcs, setGcs] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const pid = activePatient?.id;
    if (!pid) {
      setProfile(null);
      return;
    }
    let cancelled = false;
    getPatientClinicalProfile(pid, activePatient.encounterId)
      .then((loaded) => {
        if (!cancelled) setProfile(loaded);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activePatient?.id, activePatient?.encounterId]);

  const handleLogVitals = async () => {
    if (!activePatient) return;
    const parseNum = (v: string) => {
      const t = v.trim();
      if (!t) return null;
      const n = Number(t);
      return Number.isFinite(n) ? n : null;
    };

    const obs = {
      bloodPressureSystolic: parseNum(bpSys),
      bloodPressureDiastolic: parseNum(bpDia),
      heartRate: parseNum(hr),
      respiratoryRate: parseNum(rr),
      spo2: parseNum(spo2),
      temperature: parseNum(temp),
      temperatureUnit: 'C' as const,
      gcs: parseNum(gcs),
      bloodGlucose: null,
      source: 'manual' as const,
    };

    const hasAny = Object.entries(obs).some(
      ([k, v]) => k !== 'temperatureUnit' && k !== 'source' && v !== null
    );
    if (!hasAny) return;

    setIsSaving(true);
    try {
      const updated = await addVitalSignObservation(activePatient.id, obs);
      setProfile(updated);
      setBpSys('');
      setBpDia('');
      setHr('');
      setRr('');
      setSpo2('');
      setTemp('');
      setGcs('');
      const existingHandover = await getLatestHandoverForPatient(activePatient.id);
      if (existingHandover) {
        await invalidateStaleQrIfChanged({
          ...existingHandover,
          clinicalProfile: updated,
        });
      }
      onVitalsUpdated?.();
    } finally {
      setIsSaving(false);
    }
  };

  if (!activePatient) return null;

  const vitals = profile?.vitals ?? [];

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-xs space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="flex items-center gap-2">
          <HeartPulse className="w-4 h-4 text-rose-600" />
          <h3 className="text-sm font-bold text-slate-900">C. Vitals</h3>
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600">
            {vitals.length} recorded
          </span>
        </div>
        {vitals[0] && (
          <span className="text-xs font-mono text-slate-600">
            Latest: BP {vitals[0].bloodPressureSystolic ?? '--'}/
            {vitals[0].bloodPressureDiastolic ?? '--'} · HR {vitals[0].heartRate ?? '--'} · SpO2{' '}
            {vitals[0].spo2 ?? '--'}% · GCS {vitals[0].gcs ?? '--'}
          </span>
        )}
      </div>

      {/* Compact Vitals Entry Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 items-end text-xs">
        <div className="col-span-2">
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
            BP (Sys / Dia)
          </label>
          <div className="flex items-center gap-1">
            <input
              id="vitals-bp-sys"
              type="number"
              placeholder="Sys"
              value={bpSys}
              onChange={(e) => setBpSys(e.target.value)}
              className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
            />
            <span className="text-slate-400">/</span>
            <input
              id="vitals-bp-dia"
              type="number"
              placeholder="Dia"
              value={bpDia}
              onChange={(e) => setBpDia(e.target.value)}
              className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">HR (bpm)</label>
          <input
            id="vitals-hr"
            type="number"
            placeholder="78"
            value={hr}
            onChange={(e) => setHr(e.target.value)}
            className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">RR (/min)</label>
          <input
            id="vitals-rr"
            type="number"
            placeholder="16"
            value={rr}
            onChange={(e) => setRr(e.target.value)}
            className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">SpO2 (%)</label>
          <input
            id="vitals-spo2"
            type="number"
            placeholder="98"
            value={spo2}
            onChange={(e) => setSpo2(e.target.value)}
            className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Temp (°C)</label>
          <input
            id="vitals-temp"
            type="number"
            step="0.1"
            placeholder="37.0"
            value={temp}
            onChange={(e) => setTemp(e.target.value)}
            className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">GCS</label>
          <input
            id="vitals-gcs"
            type="number"
            min={3}
            max={15}
            placeholder="15"
            value={gcs}
            onChange={(e) => setGcs(e.target.value)}
            className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
          />
        </div>

        <button
          id="btn-log-vitals"
          type="button"
          disabled={isSaving}
          onClick={() => void handleLogVitals()}
          className="inline-flex items-center justify-center gap-1 h-9 px-3 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{isSaving ? 'Saving...' : 'Add Vitals'}</span>
        </button>
      </div>

      {/* Recorded Vitals Compact Table */}
      {vitals.length > 0 && (
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-1.5 px-2.5">Time</th>
                <th className="py-1.5 px-2.5">BP</th>
                <th className="py-1.5 px-2.5">HR</th>
                <th className="py-1.5 px-2.5">RR</th>
                <th className="py-1.5 px-2.5">SpO2</th>
                <th className="py-1.5 px-2.5">Temp</th>
                <th className="py-1.5 px-2.5">GCS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono text-slate-800">
              {vitals.map((v) => (
                <tr key={v.id}>
                  <td className="py-1.5 px-2.5">
                    {new Date(v.recordedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </td>
                  <td className="py-1.5 px-2.5">
                    {v.bloodPressureSystolic ?? '--'}/{v.bloodPressureDiastolic ?? '--'}
                  </td>
                  <td className="py-1.5 px-2.5">{v.heartRate ?? '--'}</td>
                  <td className="py-1.5 px-2.5">{v.respiratoryRate ?? '--'}</td>
                  <td className="py-1.5 px-2.5">{v.spo2 !== null ? `${v.spo2}%` : '--'}</td>
                  <td className="py-1.5 px-2.5">
                    {v.temperature !== null ? `${v.temperature}°${v.temperatureUnit}` : '--'}
                  </td>
                  <td className="py-1.5 px-2.5">{v.gcs ?? '--'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
