import React, { useState, useEffect } from 'react';
import {
  Mic,
  MicOff,
  CheckCircle2,
  Clock,
  Sparkles,
  ArrowRight,
  AlertCircle,
  Radio,
  ExternalLink,
  Ambulance,
  ClipboardList,
  UserRoundCheck,
  User,
  HeartPulse,
  ChevronDown,
  ChevronUp,
  Plus,
  QrCode,
} from 'lucide-react';
import { extractMedicationNER, initNERPipeline } from '../lib/ner';
import { PROCEDURE_LEXICON } from '../lib/extract';
import type {
  ExtractedNERResult,
  ConfirmedRecord,
  MedRoute,
  MedReason,
  MedUnit,
  PatientClinicalProfile,
  PatientEncounter,
  UnifiedClinicalHandoverRecord,
} from '../lib/types';
import { checkSafety } from '../lib/safety';
import { calculateRecordHash } from '../lib/chain';
import {
  saveRecord,
  getNextPreviousHash,
  getEntriesByPatient,
  getAllRecords,
  getPatientClinicalProfile,
  savePatientClinicalProfile,
  addVitalSignObservation,
  generateUnifiedClinicalHandover,
} from '../lib/db';
import {
  DEFAULT_HOSPITAL_NAME,
  DEFAULT_PARAMEDIC_ACTOR,
  generateParamedicPatientQRToken,
  revokePatientQRToken,
  type GeneratedQRResult,
} from '../lib/qrHandover';
import { markQrGeneratedForEncounter } from '../lib/handoverManager';
import { computeDeterministicEventId, nextHLCTimestamp } from '../lib/hlc';
import { formatTimeHHMM, formatInterventionDisplay, buildFHIRMedicationAdministration } from '../lib/fhir';
import {
  getMedAsrSnapshot,
  inspectMedAsrReadiness,
  prepareMedAsr,
  subscribeMedAsrState,
  startRecording,
  stopAndTranscribe,
  cancelRecording,
  type MedAsrReadinessSnapshot,
} from '../lib/medasrStt';
import { useNetworkStatus } from '../lib/useNetworkStatus';
import { DraftClinicalNoteCard } from './DraftClinicalNoteCard';
import { PatientQRModal } from './PatientQRModal';

const QUICK_TEMPLATES = [
  {
    title: 'CPR',
    tone: 'cyan' as const,
    text: 'Started CPR and chest compressions immediately',
  },
  {
    title: 'Midazolam 2mg IV',
    tone: 'teal' as const,
    text: 'Gave two milligrams midazolam IV push just now for active seizure',
  },
  {
    title: 'Aspirin Oral',
    tone: 'teal' as const,
    text: 'Gave 324 mg aspirin oral just now for chest pain',
  },
  {
    title: 'Epi Anaphylaxis',
    tone: 'amber' as const,
    text: 'Gave 0.5 milligrams epinephrine for anaphylaxis',
  },
  {
    title: 'Tourniquet',
    tone: 'cyan' as const,
    text: 'Applied tourniquet to right leg for trauma bleeding',
  },
  {
    title: 'Oxygen 15 L/min',
    tone: 'teal' as const,
    text: 'Administered 15 L/min oxygen via non-rebreather mask for breathing difficulty',
  },
];

interface CaptureTabProps {
  activePatient?: PatientEncounter | null;
  onRecordSealed: (record: ConfirmedRecord) => void;
  onNavigateToHospital?: () => void;
  onNavigateToRunSheet?: () => void;
  onNavigateToClinicalInfo?: () => void;
  recordCount?: number;
  embeddedUnifiedMode?: boolean;
}

export const CaptureTab: React.FC<CaptureTabProps> = ({
  activePatient,
  onRecordSealed,
  onNavigateToHospital,
  onNavigateToRunSheet,
  onNavigateToClinicalInfo,
  recordCount = 0,
  embeddedUnifiedMode = false,
}) => {
  const [inputText, setInputText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isStartingMic, setIsStartingMic] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [medAsrState, setMedAsrState] = useState<MedAsrReadinessSnapshot>(() =>
    getMedAsrSnapshot()
  );
  const { isOnline } = useNetworkStatus();
  const [isProcessingAI, setIsProcessingAI] = useState(false);
  const [clockNow, setClockNow] = useState(() => new Date());

  // Extracted draft record state
  const [extracted, setExtracted] = useState<ExtractedNERResult | null>(null);

  // Unified draft fields
  const [selectedTreatment, setSelectedTreatment] = useState<string>('');
  const [brandSpoken, setBrandSpoken] = useState<string | undefined>(undefined);
  const [drugCode, setDrugCode] = useState<string | undefined>(undefined);
  const [selectedDose, setSelectedDose] = useState<string>('');
  const [selectedUnit, setSelectedUnit] = useState<MedUnit | null>(null);
  const [doseFromBrand, setDoseFromBrand] = useState<boolean>(false);
  const [selectedRoute, setSelectedRoute] = useState<MedRoute | null>(null);
  const [selectedReason, setSelectedReason] = useState<MedReason | null>(null);
  const [administeredTime, setAdministeredTime] = useState<string>('');
  const [additionalDetails, setAdditionalDetails] = useState<string>('');
  const [negatedAlerts, setNegatedAlerts] = useState<string[]>([]);

  // Safety & override
  const [safetyWarnings, setSafetyWarnings] = useState<string[]>([]);
  const [safetyAcknowledged, setSafetyAcknowledged] = useState(false);

  // Sealing state
  const [isSealing, setIsSealing] = useState(false);
  const [sealedSuccess, setSealedSuccess] = useState<ConfirmedRecord | null>(null);

  // Inline Patient Clinical Details state (synced with IndexedDB PatientClinicalProfile)
  const [patientProfile, setPatientProfile] = useState<PatientClinicalProfile | null>(null);
  const [showExtendedProfile, setShowExtendedProfile] = useState(false);
  const [profileSaveMsg, setProfileSaveMsg] = useState<string | null>(null);
  const [quickBpSys, setQuickBpSys] = useState('');
  const [quickBpDia, setQuickBpDia] = useState('');
  const [quickHr, setQuickHr] = useState('');
  const [quickSpo2, setQuickSpo2] = useState('');
  const [quickGcs, setQuickGcs] = useState('');
  const [quickTemp, setQuickTemp] = useState('');
  const [quickRr, setQuickRr] = useState('');
  const [isGeneratingQR, setIsGeneratingQR] = useState(false);
  const [qrModalState, setQrModalState] = useState<{
    handover: UnifiedClinicalHandoverRecord;
    qrResult: GeneratedQRResult;
  } | null>(null);

  useEffect(() => {
    const pid = activePatient?.id;
    if (!pid) {
      setPatientProfile(null);
      return;
    }
    let cancelled = false;
    getPatientClinicalProfile(pid, activePatient?.encounterId)
      .then((p) => {
        if (!cancelled) setPatientProfile(p);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activePatient?.id, activePatient?.encounterId]);

  const persistInlineProfile = async (next: PatientClinicalProfile, showToast = false) => {
    setPatientProfile(next);
    try {
      const saved = await savePatientClinicalProfile(next);
      setPatientProfile(saved);
      if (showToast) {
        setProfileSaveMsg('Patient info saved');
        setTimeout(() => setProfileSaveMsg(null), 1600);
      }
    } catch (err) {
      console.warn('Failed to save inline patient profile:', err);
    }
  };

  const handleLogQuickVitals = async () => {
    const pid = activePatient?.id;
    if (!pid) return;
    const parseNum = (v: string) => {
      const t = v.trim();
      if (!t) return null;
      const n = Number(t);
      return Number.isFinite(n) ? n : null;
    };
    const obs = {
      bloodPressureSystolic: parseNum(quickBpSys),
      bloodPressureDiastolic: parseNum(quickBpDia),
      heartRate: parseNum(quickHr),
      respiratoryRate: parseNum(quickRr),
      spo2: parseNum(quickSpo2),
      temperature: parseNum(quickTemp),
      temperatureUnit: 'C' as const,
      gcs: parseNum(quickGcs),
      bloodGlucose: null,
      source: 'manual' as const,
    };
    const hasAny = Object.entries(obs).some(([k, v]) => k !== 'temperatureUnit' && k !== 'source' && v !== null);
    if (!hasAny) return;
    if (patientProfile) {
      await savePatientClinicalProfile(patientProfile);
    }
    const updated = await addVitalSignObservation(pid, obs);
    setPatientProfile(updated);
    setQuickBpSys('');
    setQuickBpDia('');
    setQuickHr('');
    setQuickRr('');
    setQuickSpo2('');
    setQuickTemp('');
    setQuickGcs('');
    setProfileSaveMsg('Vitals recorded');
    setTimeout(() => setProfileSaveMsg(null), 1600);
  };

  const handleGenerateCaptureQR = async () => {
    const pid = activePatient?.id;
    if (!pid) return;
    setIsGeneratingQR(true);
    try {
      if (patientProfile) {
        await savePatientClinicalProfile(patientProfile);
      }
      await handleLogQuickVitals();
      const handover = await generateUnifiedClinicalHandover(pid, {
        submit: true,
        markVerified: true,
        broadcast: true,
      });
      const qrResult = await generateParamedicPatientQRToken({
        handoverId: handover.handoverId,
        actor: {
          ...DEFAULT_PARAMEDIC_ACTOR,
          userId: patientProfile?.paramedicDetails.paramedicId || DEFAULT_PARAMEDIC_ACTOR.userId,
          displayName:
            patientProfile?.paramedicDetails.ambulanceId || DEFAULT_PARAMEDIC_ACTOR.displayName,
        },
        hospitalName:
          patientProfile?.paramedicDetails.hospitalDestination || DEFAULT_HOSPITAL_NAME,
      });
      await markQrGeneratedForEncounter(handover);
      setQrModalState({ handover, qrResult });
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Unable to generate Patient QR code.');
    } finally {
      setIsGeneratingQR(false);
    }
  };

  const handleRevokeCaptureQR = async (tokenId: string) => {
    const updated = await revokePatientQRToken({
      tokenId,
      actor: DEFAULT_PARAMEDIC_ACTOR,
      reason: 'Revoked by Paramedic before ED handover',
    });
    if (qrModalState) {
      setQrModalState({
        ...qrModalState,
        qrResult: {
          ...qrModalState.qrResult,
          tokenRecord: updated,
        },
      });
    }
  };

  // Live incident clock tick
  useEffect(() => {
    const t = setInterval(() => setClockNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);

  // Warm up NLP extraction silently without surfacing model telemetry in UI
  useEffect(() => {
    initNERPipeline().catch(() => undefined);
  }, []);

  // Subscribe to on-device MedASR readiness and clean up microphone on unmount
  useEffect(() => {
    const unsubscribe = subscribeMedAsrState(setMedAsrState);
    void inspectMedAsrReadiness();
    return () => {
      unsubscribe();
      cancelRecording();
    };
  }, []);

  const isPreparingSpeech =
    medAsrState.status === 'downloading' || medAsrState.status === 'initializing';

  const loadedMbText = (medAsrState.loadedBytes / (1024 * 1024)).toFixed(1);
  const totalMb = Math.max(1, Math.round(medAsrState.totalBytes / (1024 * 1024)));
  const speedText =
    medAsrState.bytesPerSec >= 1024 * 1024
      ? `${(medAsrState.bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`
      : medAsrState.bytesPerSec >= 1024
      ? `${Math.round(medAsrState.bytesPerSec / 1024)} KB/s`
      : '';
  const etaText =
    medAsrState.etaSeconds != null
      ? medAsrState.etaSeconds >= 60
        ? `~${Math.floor(medAsrState.etaSeconds / 60)}m ${medAsrState.etaSeconds % 60}s left`
        : `~${medAsrState.etaSeconds}s left`
      : '';
  const downloadDetail = [`${loadedMbText}/${totalMb} MB`, speedText, etaText]
    .filter(Boolean)
    .join(' · ');

  const speechStatusPillText = isListening
    ? 'Recording'
    : isTranscribing
    ? 'Transcribing...'
    : medAsrState.status === 'downloading'
    ? `Downloading ${medAsrState.progress}%`
    : medAsrState.status === 'initializing'
    ? 'Loading Offline Speech...'
    : medAsrState.status === 'offline_ready'
    ? 'Offline Speech Ready'
    : medAsrState.status === 'needs_download'
    ? 'Model Download Needed'
    : medAsrState.status === 'error'
    ? 'Speech Unavailable'
    : 'Checking Speech...';

  const speechStatusPillClass = isListening
    ? 'bg-rose-50 text-rose-700 border-rose-200'
    : isTranscribing || isPreparingSpeech
    ? 'bg-sky-50 text-sky-700 border-sky-200'
    : medAsrState.status === 'offline_ready'
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : medAsrState.status === 'needs_download' || medAsrState.status === 'error'
    ? 'bg-amber-50 text-amber-800 border-amber-200'
    : 'bg-white text-slate-600 border-slate-200/80';

  const speechStatusDotClass = isListening
    ? 'bg-rose-500 animate-ping'
    : isTranscribing || isPreparingSpeech
    ? 'bg-sky-500 animate-pulse'
    : medAsrState.status === 'offline_ready'
    ? 'bg-emerald-500'
    : medAsrState.status === 'needs_download' || medAsrState.status === 'error'
    ? 'bg-amber-500'
    : 'bg-slate-400';

  const toggleListening = async () => {
    if (isTranscribing || isPreparingSpeech || isStartingMic) return;

    if (!isListening) {
      setSpeechError(null);
      try {
        const current = await inspectMedAsrReadiness();
        if (current.status !== 'offline_ready') {
          await prepareMedAsr();
          return;
        }

        setIsStartingMic(true);
        await startRecording();
        setIsListening(true);

        if (!current.modelLoadedInWorker) {
          void prepareMedAsr().catch((err) => {
            cancelRecording();
            setIsListening(false);
            const msg =
              err instanceof Error && err.message
                ? err.message
                : "Offline speech engine couldn't load — type your note instead";
            setSpeechError(msg);
          });
        }
      } catch (err) {
        console.warn('Start microphone error:', err);
        cancelRecording();
        setIsListening(false);
        const message =
          err instanceof Error && err.message
            ? err.message
            : "Voice isn't available right now, type your note instead";
        setSpeechError(message);
      } finally {
        setIsStartingMic(false);
      }
    } else {
      setIsListening(false);
      setIsTranscribing(true);
      setSpeechError(null);

      try {
        const { text, latencyMs, durationSec, model } = await stopAndTranscribe();
        console.info('[F2R MedASR STT]', {
          model,
          latencyMs,
          durationSec: Number(durationSec.toFixed(2)),
          hasText: Boolean(text),
        });

        if (text) {
          setInputText(text);
        } else {
          setSpeechError('No audio detected — check microphone input');
        }
      } catch (err) {
        console.warn('MedASR transcription error:', err);
        const message =
          err instanceof Error && err.message
            ? err.message
            : "Voice isn't available right now, type your note instead";
        setSpeechError(message);
      } finally {
        setIsTranscribing(false);
      }
    }
  };

  // Process typed or dictated note through In-Browser Edge AI NER
  const handleProcessNote = async (textToProcess?: string) => {
    const text = (textToProcess !== undefined ? textToProcess : inputText).trim();
    if (!text) return;

    if (isListening) {
      cancelRecording();
      setIsListening(false);
    }

    setIsProcessingAI(true);
    try {
      const result = await extractMedicationNER(text, new Date());
      setExtracted(result);
      setSealedSuccess(null);

      // Populate unified draft fields cleanly (preserving generic + spoken brand & zero-assumption safeguards)
      setSelectedTreatment(result.drug || result.procedureName || '');
      setBrandSpoken(result.brandSpoken);
      setDrugCode(result.drugCode);
      setSelectedDose(result.dose !== null ? String(result.dose) : '');
      setSelectedUnit(result.unit);
      setDoseFromBrand(Boolean(result.doseFromBrand));
      setSelectedRoute(result.route);
      setSelectedReason(result.reason);
      setAdministeredTime(result.administeredAt);
      setAdditionalDetails(result.additionalDetails || '');
      setNegatedAlerts(result.negatedAlerts || []);
      setSafetyAcknowledged(false);

      // Run safety checks scoped to current patient if treatment, dose, and unit are present
      if (result.drug && result.dose !== null && result.unit) {
        const records = activePatient?.id
          ? await getEntriesByPatient(activePatient.id)
          : await getAllRecords();
        const check = checkSafety(
          result.drug,
          result.dose,
          result.unit,
          records,
          new Date(result.administeredAt)
        );
        setSafetyWarnings(check.warnings);
      } else {
        setSafetyWarnings([]);
      }
    } catch (err) {
      console.error('Error in edge NER extraction:', err);
    } finally {
      setIsProcessingAI(false);
    }
  };

  // Re-check safety whenever treatment, dose, or unit changes
  useEffect(() => {
    const trimmed = selectedTreatment.trim();
    if (!trimmed || !selectedDose || !selectedUnit) {
      setSafetyWarnings([]);
      return;
    }

    const numDose = parseFloat(selectedDose);
    if (isNaN(numDose) || numDose <= 0) {
      setSafetyWarnings([]);
      return;
    }

    let isMounted = true;
    const loader = activePatient?.id
      ? getEntriesByPatient(activePatient.id)
      : getAllRecords();
    loader.then((records) => {
      if (!isMounted) return;
      const adminDate = administeredTime ? new Date(administeredTime) : new Date();
      const check = checkSafety(trimmed, numDose, selectedUnit, records, adminDate);
      setSafetyWarnings(check.warnings);
    });

    return () => {
      isMounted = false;
    };
  }, [selectedTreatment, selectedDose, selectedUnit, administeredTime, activePatient?.id]);

  // CLOSED-LOOP VALIDATION: CONFIRM UNIFIED CLINICAL ENTRY
  const handleConfirmEntry = async () => {
    const treatment = selectedTreatment.trim();
    if (!treatment) return;

    const numDose = parseFloat(selectedDose);
    const hasNumericDose = !isNaN(numDose) && numDose > 0;
    const isProcLexicon = PROCEDURE_LEXICON.some(
      (p) =>
        p.canonical.toLowerCase() === treatment.toLowerCase() ||
        p.aliases.some((alias) => treatment.toLowerCase().includes(alias))
    );

    const isProc = Boolean(
      !hasNumericDose && (isProcLexicon || (extracted?.isProcedure && !extracted?.drug))
    );

    const finalUnit: MedUnit = hasNumericDose ? (selectedUnit || 'mg') : 'N/A';
    const finalRoute: MedRoute = selectedRoute?.trim() ? selectedRoute.trim() : 'N/A';
    const finalDose: number = hasNumericDose ? numDose : isProc ? 1 : 0;
    const finalReason: MedReason = selectedReason?.trim() || (isProc ? 'cardiac arrest' : 'other medical');
    const trimmedDetails = additionalDetails.trim();

    setIsSealing(true);
    try {
      if (!activePatient?.id) {
        throw new Error('No active patient chart selected.');
      }
      const patientId = activePatient.id;
      const encounterId = activePatient.encounterId || patientId;
      const patientLabel = activePatient.label || patientId;
      const unitInfo = activePatient.unitInfo || 'MEDIC-04 · ALS Rescue';

      const prevHash = await getNextPreviousHash(patientId);
      const now = new Date();
      const timestamp = now.getTime();
      const hlcTimestamp = nextHLCTimestamp(timestamp);
      const recordId = `rec-${timestamp}-${Math.random().toString(36).substring(2, 7)}`;
      const finalAdminAt = administeredTime || now.toISOString();
      const routeText = finalRoute !== 'N/A' ? ` via ${finalRoute}` : '';
      const doseText = finalUnit !== 'N/A' ? ` ${finalDose} ${finalUnit}` : '';
      const noteText =
        (extracted?.rawText || inputText || '').trim() ||
        (isProc ? `Performed ${treatment}` : `Administered${doseText} ${treatment}${routeText}`);

      const eventId = await computeDeterministicEventId({
        hlcTimestamp,
        patientId,
        intervention: treatment,
        dose: finalDose,
        unit: finalUnit,
        route: finalRoute,
        reason: finalReason,
        administeredAt: finalAdminAt,
        rawText: noteText,
      });

      const baseRecord = {
        id: recordId,
        eventId,
        hlcTimestamp,
        patientId,
        encounterId,
        patientLabel,
        unitInfo,
        intervention: treatment,
        drug: treatment,
        brandSpoken,
        drugCode,
        dose: finalDose,
        unit: finalUnit,
        route: finalRoute,
        reason: finalReason,
        isProcedure: isProc,
        procedureName: isProc ? treatment : null,
        additionalDetails: trimmedDetails || undefined,
        administeredAt: finalAdminAt,
        capturedAt: extracted ? extracted.capturedAt : now.toISOString(),
        rawText: noteText,
        previousHash: prevHash,
      };

      const hash = await calculateRecordHash(baseRecord);

      // Generate HL7 FHIR R4 MedicationAdministration or Procedure with HLC + eventId
      const fhirResource = buildFHIRMedicationAdministration({
        ...baseRecord,
        hash,
        timestamp,
        safetyWarnings,
        safetyAcknowledged,
        syncStatus: 'PENDING',
        edReconciled: false,
        isReconciled: false,
      });

      const sealedRecord: ConfirmedRecord = {
        ...baseRecord,
        hash,
        timestamp,
        safetyWarnings,
        safetyAcknowledged,
        fhirResource,
        extractionSource:
          extracted?.engine === 'onnx'
            ? 'ai-ner'
            : extracted
            ? 'fallback-parser'
            : 'manual',
        verifiedByParamedic: true,
        verifiedAt: now.toISOString(),
        syncStatus: 'PENDING',
        edReconciled: false,
        isReconciled: false,
      };

      if (!embeddedUnifiedMode) {
        if (patientProfile) {
          await savePatientClinicalProfile(patientProfile);
        }
        await handleLogQuickVitals();
      }

      // Saves to Dexie IndexedDB and triggers real-time broadcast to Hospital ED View
      const persistedRecord = await saveRecord(sealedRecord, false);
      await generateUnifiedClinicalHandover(patientId, {
        submit: true,
        markVerified: true,
        broadcast: true,
      });
      onRecordSealed(persistedRecord);

      // Show verified success card
      setSealedSuccess(persistedRecord);
      setExtracted(null);
      setInputText('');
    } catch (err) {
      console.error('Failed to confirm treatment entry:', err);
      alert('Unable to save treatment entry. Please try again.');
    } finally {
      setIsSealing(false);
    }
  };

  const handleStartNextRecord = () => {
    setSealedSuccess(null);
    setExtracted(null);
    setInputText('');
    setSelectedTreatment('');
    setBrandSpoken(undefined);
    setDrugCode(undefined);
    setSelectedDose('');
    setSelectedUnit(null);
    setDoseFromBrand(false);
    setSelectedRoute(null);
    setSelectedReason(null);
    setAdditionalDetails('');
    setNegatedAlerts([]);
    setSafetyWarnings([]);
    setSafetyAcknowledged(false);
  };

  return (
    <div className={embeddedUnifiedMode ? 'space-y-4' : 'space-y-4 pb-28 md:pb-8'}>
      {/* ACTIVE EMS DISPATCH CONTEXT BAR (Hidden in unified workspace to avoid clutter) */}
      {!embeddedUnifiedMode && (
      <div className="clinical-card rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-br from-teal-600 to-cyan-700 text-white flex items-center justify-center shadow-sm flex-shrink-0">
            <Ambulance className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex flex-col sm:flex-row sm:items-center sm:gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-display text-sm font-bold text-slate-900 tracking-tight truncate">
                {activePatient?.label || 'Patient 1'} · MEDIC-04
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                En Route
              </span>
            </div>
            <p className="text-[11px] text-slate-500 tabular-nums truncate">
              Shift Clock: {clockNow.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ALS Prehospital Care
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          {onNavigateToClinicalInfo && (
            <button
              id="btn-goto-patient-clinical-info"
              type="button"
              onClick={onNavigateToClinicalInfo}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs font-bold transition-all active:scale-95 min-h-[36px]"
            >
              <UserRoundCheck className="w-3.5 h-3.5 text-teal-700" />
              <span className="hidden sm:inline">Patient Clinical Info</span>
              <span className="sm:hidden">Patient Info</span>
            </button>
          )}
          {onNavigateToRunSheet && (
            <button
              type="button"
              onClick={onNavigateToRunSheet}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-teal-50 text-slate-700 hover:text-teal-800 border border-slate-200/80 text-xs font-bold tabular-nums transition-all active:scale-95 flex-shrink-0 min-h-[36px]"
            >
              <ClipboardList className="w-3.5 h-3.5 text-teal-600" />
              <span>{recordCount} Logged</span>
            </button>
          )}
        </div>
      </div>
      )}

      {/* INLINE PARAMEDIC PATIENT DETAILS & VITALS CARD (Hidden in unified workspace) */}
      {!embeddedUnifiedMode && patientProfile && (
        <section className="clinical-card rounded-3xl overflow-hidden">
          <div className="px-4 sm:px-6 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-teal-50 text-teal-700 border border-teal-200 flex items-center justify-center">
                <User className="w-4 h-4" />
              </div>
              <div>
                <h2 className="font-display text-sm sm:text-base font-bold text-slate-900">
                  Patient Details &amp; Vitals
                </h2>
                <p className="text-[11px] text-slate-500">
                  Name, age, complaint, allergies &amp; vitals sent to ER and embedded in Patient QR
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {profileSaveMsg && (
                <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                  {profileSaveMsg} ✓
                </span>
              )}
              <button
                id="btn-capture-generate-qr"
                type="button"
                onClick={handleGenerateCaptureQR}
                disabled={isGeneratingQR}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-teal-300 border border-slate-800 text-xs font-bold uppercase tracking-wider min-h-[34px] shadow-sm active:scale-95 transition-all"
              >
                <QrCode className="w-3.5 h-3.5 text-teal-400" />
                <span>{isGeneratingQR ? 'Generating QR...' : 'GENERATE PATIENT QR'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowExtendedProfile((p) => !p)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 min-h-[34px]"
              >
                <span>{showExtendedProfile ? 'Fewer Details' : 'History & Assessment'}</span>
                {showExtendedProfile ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-3.5">
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
              <div className="col-span-2">
                <label htmlFor="quick-patient-name" className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                  Patient Name
                </label>
                <input
                  id="quick-patient-name"
                  type="text"
                  value={patientProfile.identification.fullName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPatientProfile({
                      ...patientProfile,
                      identification: {
                        ...patientProfile.identification,
                        fullName: val,
                        identificationStatus: val.trim() ? 'Identified' : 'Unidentified',
                      },
                    });
                  }}
                  onBlur={() => persistInlineProfile(patientProfile, true)}
                  placeholder="Full name (or leave blank)"
                  className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[42px]"
                />
              </div>

              <div>
                <label htmlFor="quick-patient-age" className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                  Age (yrs)
                </label>
                <input
                  id="quick-patient-age"
                  type="number"
                  min={0}
                  max={130}
                  value={patientProfile.identification.age ?? ''}
                  onChange={(e) =>
                    setPatientProfile({
                      ...patientProfile,
                      identification: {
                        ...patientProfile.identification,
                        age: e.target.value === '' ? null : Number(e.target.value),
                      },
                    })
                  }
                  onBlur={() => persistInlineProfile(patientProfile, true)}
                  placeholder="Age"
                  className="w-full text-sm font-semibold tabular-nums text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[42px]"
                />
              </div>

              <div>
                <label htmlFor="quick-patient-gender" className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                  Sex / Gender
                </label>
                <select
                  id="quick-patient-gender"
                  value={patientProfile.identification.gender}
                  onChange={(e) =>
                    persistInlineProfile(
                      {
                        ...patientProfile,
                        identification: {
                          ...patientProfile.identification,
                          gender: e.target.value as PatientClinicalProfile['identification']['gender'],
                        },
                      },
                      true
                    )
                  }
                  className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-2.5 py-2 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[42px]"
                >
                  <option value="">Unknown</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div className="col-span-2 sm:col-span-1">
                <label htmlFor="quick-chief-complaint" className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                  Chief Complaint
                </label>
                <input
                  id="quick-chief-complaint"
                  type="text"
                  value={patientProfile.emergency.chiefComplaint}
                  onChange={(e) =>
                    setPatientProfile({
                      ...patientProfile,
                      emergency: { ...patientProfile.emergency, chiefComplaint: e.target.value },
                    })
                  }
                  onBlur={() => persistInlineProfile(patientProfile, true)}
                  placeholder="e.g. Chest pain"
                  className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-3 py-2 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[42px]"
                />
              </div>

              <div className="col-span-2 sm:col-span-1">
                <label htmlFor="quick-avpu" className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                  Consciousness (AVPU)
                </label>
                <select
                  id="quick-avpu"
                  value={patientProfile.clinicalAssessment.consciousnessLevel}
                  onChange={(e) =>
                    persistInlineProfile(
                      {
                        ...patientProfile,
                        clinicalAssessment: {
                          ...patientProfile.clinicalAssessment,
                          consciousnessLevel: e.target.value as PatientClinicalProfile['clinicalAssessment']['consciousnessLevel'],
                        },
                      },
                      true
                    )
                  }
                  className="w-full text-sm text-slate-900 bg-slate-50/80 border border-slate-200 rounded-xl px-2.5 py-2 focus:bg-white focus:border-teal-500 focus:outline-none min-h-[42px]"
                >
                  <option value="">Unknown</option>
                  <option value="Alert">Alert</option>
                  <option value="Voice">Voice</option>
                  <option value="Pain">Pain</option>
                  <option value="Unresponsive">Unresponsive</option>
                  <option value="Confused">Confused</option>
                </select>
              </div>
            </div>

            {/* Quick Vitals Strip */}
            <div className="bg-slate-50/90 border border-slate-200/80 rounded-2xl p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <HeartPulse className="w-3.5 h-3.5 text-rose-600" />
                  <span>Quick Vital Signs ({patientProfile.vitals.length} recorded)</span>
                </span>
                {patientProfile.vitals[0] && (
                  <span className="text-[11px] font-mono text-slate-600">
                    Latest: BP {patientProfile.vitals[0].bloodPressureSystolic ?? '--'}/{patientProfile.vitals[0].bloodPressureDiastolic ?? '--'} · HR {patientProfile.vitals[0].heartRate ?? '--'} · SpO2 {patientProfile.vitals[0].spo2 ?? '--'}% · GCS {patientProfile.vitals[0].gcs ?? '--'}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-8 gap-2 items-end">
                <div className="col-span-2">
                  <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">BP (Sys/Dia)</label>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      placeholder="Sys"
                      value={quickBpSys}
                      onChange={(e) => setQuickBpSys(e.target.value)}
                      className="w-full text-xs font-bold tabular-nums bg-white border border-slate-200 rounded-lg px-2 py-2 min-h-[38px]"
                    />
                    <span className="text-slate-400">/</span>
                    <input
                      type="number"
                      placeholder="Dia"
                      value={quickBpDia}
                      onChange={(e) => setQuickBpDia(e.target.value)}
                      className="w-full text-xs font-bold tabular-nums bg-white border border-slate-200 rounded-lg px-2 py-2 min-h-[38px]"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">HR</label>
                  <input
                    type="number"
                    placeholder="bpm"
                    value={quickHr}
                    onChange={(e) => setQuickHr(e.target.value)}
                    className="w-full text-xs font-bold tabular-nums bg-white border border-slate-200 rounded-lg px-2 py-2 min-h-[38px]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">RR</label>
                  <input
                    type="number"
                    placeholder="/min"
                    value={quickRr}
                    onChange={(e) => setQuickRr(e.target.value)}
                    className="w-full text-xs font-bold tabular-nums bg-white border border-slate-200 rounded-lg px-2 py-2 min-h-[38px]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">SpO2%</label>
                  <input
                    type="number"
                    placeholder="%"
                    value={quickSpo2}
                    onChange={(e) => setQuickSpo2(e.target.value)}
                    className="w-full text-xs font-bold tabular-nums bg-white border border-slate-200 rounded-lg px-2 py-2 min-h-[38px]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">Temp°C</label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="37.0"
                    value={quickTemp}
                    onChange={(e) => setQuickTemp(e.target.value)}
                    className="w-full text-xs font-bold tabular-nums bg-white border border-slate-200 rounded-lg px-2 py-2 min-h-[38px]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">GCS</label>
                  <input
                    type="number"
                    min={3}
                    max={15}
                    placeholder="15"
                    value={quickGcs}
                    onChange={(e) => setQuickGcs(e.target.value)}
                    className="w-full text-xs font-bold tabular-nums bg-white border border-slate-200 rounded-lg px-2 py-2 min-h-[38px]"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleLogQuickVitals}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold min-h-[38px]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Log</span>
                </button>
              </div>
            </div>

            {showExtendedProfile && (
              <div className="pt-2 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div>
                  <label htmlFor="quick-allergies" className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                    Known Allergy Status (Optional)
                  </label>
                  <input
                    id="quick-allergies"
                    type="text"
                    value={patientProfile.medicalHistory.knownAllergies}
                    onChange={(e) =>
                      setPatientProfile({
                        ...patientProfile,
                        medicalHistory: {
                          ...patientProfile.medicalHistory,
                          knownAllergies: e.target.value,
                        },
                      })
                    }
                    onBlur={() => persistInlineProfile(patientProfile, true)}
                    placeholder="Only if known — leave blank if unknown"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                    Presenting Condition (Emergency Type)
                  </label>
                  <input
                    type="text"
                    value={patientProfile.emergency.emergencyType}
                    onChange={(e) =>
                      setPatientProfile({
                        ...patientProfile,
                        emergency: {
                          ...patientProfile.emergency,
                          emergencyType: e.target.value,
                        },
                      })
                    }
                    onBlur={() => persistInlineProfile(patientProfile, true)}
                    placeholder="e.g. Cardiac, Trauma / MVC"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                    Critical Condition Status (Optional)
                  </label>
                  <input
                    type="text"
                    value={patientProfile.medicalHistory.existingConditions}
                    onChange={(e) =>
                      setPatientProfile({
                        ...patientProfile,
                        medicalHistory: {
                          ...patientProfile.medicalHistory,
                          existingConditions: e.target.value,
                        },
                      })
                    }
                    onBlur={() => persistInlineProfile(patientProfile, true)}
                    placeholder="Only if critical (leave blank if unknown)"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 min-h-[40px]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                    Paramedic Assessment Notes
                  </label>
                  <input
                    type="text"
                    value={patientProfile.clinicalAssessment.paramedicAssessmentNotes}
                    onChange={(e) =>
                      setPatientProfile({
                        ...patientProfile,
                        clinicalAssessment: {
                          ...patientProfile.clinicalAssessment,
                          paramedicAssessmentNotes: e.target.value,
                        },
                      })
                    }
                    onBlur={() => persistInlineProfile(patientProfile, true)}
                    placeholder="Scene findings, injury observations, clinical notes..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                    Paramedic ID
                  </label>
                  <input
                    type="text"
                    value={patientProfile.paramedicDetails.paramedicId}
                    onChange={(e) =>
                      setPatientProfile({
                        ...patientProfile,
                        paramedicDetails: {
                          ...patientProfile.paramedicDetails,
                          paramedicId: e.target.value,
                        },
                      })
                    }
                    onBlur={() => persistInlineProfile(patientProfile, true)}
                    placeholder="e.g. PM-0412"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 min-h-[40px]"
                  />
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* CONFIRMATION BANNER */}
      {sealedSuccess && (
        <div className="clinical-card rounded-3xl overflow-hidden border-emerald-200 bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/70 animate-in fade-in slide-in-from-top-3 duration-300 relative">
          <div className="h-1 w-full bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500" />
          <div className="p-4 sm:p-6 flex items-start gap-3.5 sm:gap-4">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center flex-shrink-0 shadow-md shadow-emerald-600/20">
              <CheckCircle2 className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                <h3 className="font-display text-base sm:text-lg font-bold text-slate-900">
                  {sealedSuccess.isProcedure ? 'Clinical Procedure Signed' : 'Medication Signed & Logged'}
                </h3>
                <span className="bg-emerald-100 text-emerald-900 border border-emerald-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
                  Sent to Receiving ED
                </span>
              </div>
              <p className="text-slate-600 text-xs sm:text-sm mb-3.5 leading-relaxed">
                Added to the patient run-sheet and delivered to Emergency Department Trauma Bay 1.
              </p>

              <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-3.5 mb-4 text-slate-800 text-xs shadow-sm space-y-1">
                <div className="font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 bg-teal-50 text-teal-800 border border-teal-200 px-2 py-0.5 rounded-md font-mono tabular-nums">
                    <Clock className="w-3 h-3 text-teal-600" />
                    {formatTimeHHMM(sealedSuccess.administeredAt)}
                  </span>
                  <span className="font-display text-sm">
                    {sealedSuccess.isProcedure
                      ? `Procedure: ${formatInterventionDisplay(sealedSuccess)}`
                      : `${formatInterventionDisplay(sealedSuccess)}${sealedSuccess.unit !== 'N/A' ? ` ${sealedSuccess.dose} ${sealedSuccess.unit}` : ''}${sealedSuccess.route !== 'N/A' ? ` · ${sealedSuccess.route}` : ''}`}
                  </span>
                </div>
                <div className="text-slate-600 text-xs pt-0.5 space-y-0.5">
                  <div>
                    Indication: <strong className="text-slate-900 capitalize">{sealedSuccess.reason}</strong>
                  </div>
                  {sealedSuccess.additionalDetails && (
                    <div>
                      Other Details:{' '}
                      <span className="text-slate-800 font-medium">{sealedSuccess.additionalDetails}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2">
                <button
                  id="btn-sealed-generate-qr"
                  type="button"
                  onClick={handleGenerateCaptureQR}
                  disabled={isGeneratingQR}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-r from-teal-700 to-emerald-600 hover:from-teal-600 hover:to-emerald-500 text-white font-bold uppercase tracking-wide rounded-xl text-xs sm:text-sm transition-all shadow-sm active:scale-95 min-h-[44px]"
                >
                  <QrCode className="w-4 h-4" />
                  <span>{isGeneratingQR ? 'Generating QR...' : 'GENERATE PATIENT QR'}</span>
                </button>

                <button
                  id="btn-log-another"
                  onClick={handleStartNextRecord}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-600 hover:bg-teal-700 text-white font-semibold rounded-xl text-xs sm:text-sm transition-all shadow-sm shadow-teal-700/20 active:scale-95 min-h-[44px]"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Log Next Entry</span>
                </button>

                {onNavigateToHospital && (
                  <button
                    onClick={onNavigateToHospital}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-teal-300 font-semibold rounded-xl text-xs sm:text-sm transition-all shadow-sm active:scale-95 border border-slate-800 min-h-[44px]"
                  >
                    <Radio className="w-4 h-4 text-teal-400" />
                    <span>Open ED Receiving View</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                )}

                {onNavigateToRunSheet && (
                  <button
                    onClick={onNavigateToRunSheet}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-700 font-semibold rounded-xl text-xs sm:text-sm transition-all border border-slate-200 shadow-sm min-h-[44px]"
                  >
                    <span>View Run-Sheet</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FULL-WIDTH CLINICAL WORKSPACE GRID */}
      <div className={extracted ? 'grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start' : 'w-full'}>
        {/* HERO VOICE & CLINICAL NOTE STUDIO */}
        <section
          className={`clinical-card rounded-3xl overflow-hidden ${
            extracted ? 'lg:col-span-5 lg:sticky lg:top-20' : 'w-full'
          }`}
        >
          <div className="h-1 w-full bg-gradient-to-r from-teal-500 via-cyan-500 to-sky-500" />

          {/* Clean Studio Header */}
          <div className="px-4 sm:px-6 py-3 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between gap-2">
            <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              Record Clinical Entry
            </h2>
            <span
              className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border inline-flex items-center gap-1.5 ${speechStatusPillClass}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${speechStatusDotClass}`} />
              {speechStatusPillText}
            </span>
          </div>

          <div className="p-4 sm:p-5">
            <div
              className={`flex items-stretch gap-4 ${
                extracted ? 'flex-col sm:flex-row lg:flex-col' : 'flex-col md:flex-row sm:gap-5'
              }`}
            >
              {/* Compact Orbital Voice Capture Pad */}
              <div
                className={`${
                  extracted ? 'sm:w-44 lg:w-full lg:flex-row lg:justify-between' : 'md:w-44 md:flex-col md:justify-center'
                } flex flex-row items-center justify-between gap-3 py-3 px-4 rounded-2xl border transition-all duration-300 flex-shrink-0 ${
                  isListening
                    ? 'bg-rose-50/70 border-rose-200 shadow-inner'
                    : 'bg-slate-50/80 border-slate-200/80'
                }`}
              >
                <div className={`flex items-center gap-3 ${extracted ? 'sm:flex-col lg:flex-row' : 'md:flex-col'}`}>
                  <div className="relative flex items-center justify-center">
                    {isListening && (
                      <>
                        <div className="absolute w-24 h-24 rounded-full border border-rose-400/30 animate-ping pointer-events-none" />
                        <div className="absolute w-20 h-20 rounded-full bg-rose-500/20 animate-mic-pulse pointer-events-none" />
                      </>
                    )}
                    <button
                      id="mic-button"
                      onClick={toggleListening}
                      disabled={isTranscribing || isPreparingSpeech || isStartingMic}
                      aria-label={
                        isListening
                          ? 'Stop recording voice note'
                          : isTranscribing
                          ? 'Processing voice note'
                          : isStartingMic
                          ? 'Preparing microphone and noise suppression'
                          : medAsrState.status === 'downloading'
                          ? `Downloading offline MedASR model (${medAsrState.progress}%)`
                          : medAsrState.status === 'initializing'
                          ? 'Loading offline MedASR engine'
                          : medAsrState.status === 'offline_ready'
                          ? 'Start recording voice note (Offline MedASR ready)'
                          : 'Download offline MedASR speech model'
                      }
                      className={`relative ${
                        extracted ? 'w-14 h-14 sm:w-16 sm:h-16' : 'w-16 h-16 sm:w-20 sm:h-20'
                      } rounded-full flex flex-col items-center justify-center transition-all duration-200 shadow-lg active:scale-95 ${
                        isListening
                          ? 'bg-gradient-to-tr from-rose-600 to-red-500 text-white shadow-rose-600/30 ring-4 ring-rose-200/80'
                          : isTranscribing
                          ? 'bg-teal-700 text-white shadow-teal-700/20 opacity-85 cursor-wait'
                          : 'bg-gradient-to-tr from-teal-700 via-teal-600 to-cyan-500 text-white hover:brightness-105 shadow-teal-700/30 ring-4 ring-teal-500/10'
                      }`}
                    >
                      {isListening ? (
                        <MicOff className="w-6 h-6" />
                      ) : (
                        <Mic className={`w-6 h-6 ${isPreparingSpeech || isStartingMic ? 'animate-pulse' : ''}`} />
                      )}
                    </button>
                  </div>

                  <div className={`text-left ${extracted ? 'sm:text-center lg:text-left' : 'md:text-center'} space-y-0.5`}>
                    <span className="text-xs font-semibold text-slate-700 block leading-snug">
                      {isListening ? (
                        <span className="text-rose-700 font-bold">Listening... Tap to stop</span>
                      ) : isStartingMic ? (
                        <span className="text-sky-700 font-semibold">Starting mic...</span>
                      ) : isTranscribing ? (
                        <span className="text-teal-700 font-semibold">Transcribing offline...</span>
                      ) : medAsrState.status === 'downloading' ? (
                        <span className="text-sky-700 font-semibold">
                          Downloading MedASR... {medAsrState.progress}% ({downloadDetail})
                        </span>
                      ) : medAsrState.status === 'initializing' ? (
                        <span className="text-sky-700 font-semibold">
                          {medAsrState.progress === 99
                            ? 'Verifying & loading offline MedASR...'
                            : 'Loading offline MedASR...'}
                        </span>
                      ) : medAsrState.status === 'offline_ready' ? (
                        'Tap to Speak · Offline Ready'
                      ) : medAsrState.status === 'needs_download' ? (
                        isOnline ? (
                          'Tap to Download MedASR (~158 MB, once)'
                        ) : (
                          'Offline · Connect once for MedASR (~158 MB)'
                        )
                      ) : medAsrState.status === 'error' ? (
                        'Retry MedASR Setup'
                      ) : (
                        'Checking Offline Speech...'
                      )}
                    </span>
                  </div>
                </div>

                {isListening && (
                  <div className="flex items-center justify-center gap-1 h-4" aria-hidden="true">
                    <span className="w-1 h-3 rounded-full bg-rose-500 wave-bar" style={{ animationDelay: '0ms' }} />
                    <span className="w-1 h-4 rounded-full bg-rose-500 wave-bar" style={{ animationDelay: '100ms' }} />
                    <span className="w-1 h-4 rounded-full bg-rose-500 wave-bar" style={{ animationDelay: '200ms' }} />
                    <span className="w-1 h-5 rounded-full bg-rose-600 wave-bar" style={{ animationDelay: '80ms' }} />
                    <span className="w-1 h-4 rounded-full bg-rose-500 wave-bar" style={{ animationDelay: '240ms' }} />
                  </div>
                )}
              </div>

              {/* Clinical Dictation & Manual Text Surface */}
              <div className="flex-1 flex flex-col justify-between space-y-2.5">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="scene-note-input"
                      className="text-xs font-bold text-slate-600 uppercase tracking-wider"
                    >
                      Treatment Note (Voice or Text)
                    </label>
                    {inputText.length > 0 && (
                      <button
                        onClick={() => setInputText('')}
                        className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 bg-slate-100 hover:bg-slate-200/80 px-2.5 py-0.5 rounded-full transition-colors"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <textarea
                    id="scene-note-input"
                    rows={extracted ? 3 : 3}
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    placeholder='Speak or type e.g. "Gave 2 mg midazolam IV push just now for seizure"'
                    className="w-full text-slate-900 bg-slate-50/75 border border-slate-200 rounded-2xl p-3 sm:p-3.5 text-base sm:text-sm leading-relaxed focus:bg-white focus:outline-none focus:ring-4 focus:ring-teal-500/15 focus:border-teal-500 transition-all placeholder:text-slate-400 font-medium select-text resize-y"
                  />
                </div>

                {speechError && (
                  <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50/90 border border-amber-200 border-l-4 border-l-amber-500 text-amber-950 text-xs font-medium">
                    <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0" />
                    <span>{speechError}</span>
                  </div>
                )}

                <div className="flex items-center justify-end">
                  <button
                    id="btn-process-note"
                    onClick={() => handleProcessNote()}
                    disabled={!inputText.trim() || isProcessingAI}
                    className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-200 w-full sm:w-auto min-h-[42px] ${
                      inputText.trim() && !isProcessingAI
                        ? 'bg-gradient-to-r from-teal-600 to-teal-700 hover:from-teal-500 hover:to-teal-600 text-white shadow-md shadow-teal-700/20 active:scale-[0.98]'
                        : 'bg-slate-100 text-slate-400 border border-slate-200/80 cursor-not-allowed'
                    }`}
                  >
                    <span>{isProcessingAI ? 'Preparing Review...' : 'Review Entry'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* SLIM SINGLE-ROW QUICK PRESET CHIPS */}
            <div className="mt-3.5 pt-3 border-t border-slate-200/70">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  <Sparkles className="w-3 h-3 text-teal-600" />
                  <span>Quick Examples</span>
                </span>
                <span className="text-[10px] text-slate-400 sm:hidden">Swipe →</span>
              </div>

              <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5 flex-nowrap sm:flex-wrap">
                {QUICK_TEMPLATES.map((ex, index) => {
                  const dotColor =
                    ex.tone === 'cyan'
                      ? 'bg-cyan-500'
                      : ex.tone === 'teal'
                      ? 'bg-emerald-500'
                      : 'bg-amber-500';
                  return (
                    <button
                      key={index}
                      id={`example-chip-${index}`}
                      onClick={() => {
                        setInputText(ex.text);
                        handleProcessNote(ex.text);
                      }}
                      className="flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-50 hover:bg-teal-50 border border-slate-200/90 hover:border-teal-300 text-xs font-semibold text-slate-700 hover:text-teal-900 transition-all active:scale-95 min-h-[34px]"
                    >
                      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dotColor}`} />
                      <span>{ex.title}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* CLOSED-LOOP VALIDATION SHEET */}
        {extracted && (
          <div className="lg:col-span-7 min-w-0">
            <DraftClinicalNoteCard
              extracted={extracted}
              selectedTreatment={selectedTreatment}
              brandSpoken={brandSpoken}
              selectedDose={selectedDose}
              selectedUnit={selectedUnit}
              doseFromBrand={doseFromBrand}
              selectedRoute={selectedRoute}
              selectedReason={selectedReason}
              administeredTime={administeredTime}
              additionalDetails={additionalDetails}
              negatedAlerts={negatedAlerts}
              safetyWarnings={safetyWarnings}
              safetyAcknowledged={safetyAcknowledged}
              isSealing={isSealing}
              onChangeTreatment={(val) => {
                setSelectedTreatment(val);
                if (!val.trim()) {
                  setBrandSpoken(undefined);
                  setDrugCode(undefined);
                }
              }}
              onSelectDose={(val) => {
                setSelectedDose(val);
                setDoseFromBrand(false);
              }}
              onSelectUnit={(u) => {
                setSelectedUnit(u);
                setDoseFromBrand(false);
              }}
              onSelectRoute={setSelectedRoute}
              onSelectReason={setSelectedReason}
              onSetAdministeredTime={setAdministeredTime}
              onChangeAdditionalDetails={setAdditionalDetails}
              onToggleSafetyAcknowledge={setSafetyAcknowledged}
              onConfirmEntry={handleConfirmEntry}
            />
          </div>
        )}
      </div>

      {qrModalState && (
        <PatientQRModal
          isOpen={true}
          handover={qrModalState.handover}
          qrResult={qrModalState.qrResult}
          onClose={() => setQrModalState(null)}
          onRevoke={handleRevokeCaptureQR}
        />
      )}
    </div>
  );
};
