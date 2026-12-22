import React, { useState, useEffect, useRef } from "react";
import {
  Activity,
  Archive,
  Bell,
  BellOff,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Download,
  Eye,
  FileCheck2,
  FileText,
  MoreHorizontal,
  RefreshCw,
  Search,
  ShieldAlert,
  Radio,
  UserRound,
  HeartPulse,
<<<<<<< HEAD
} from "lucide-react";
=======
  X,
} from 'lucide-react';
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
import type {
  AuthenticatedClinician,
  ConfirmedRecord,
  AmbulanceTelemetryEvent,
  HospitalAcceptedRecord,
  HospitalIncomingEncounter,
  PatientClinicalProfile,
  PatientEncounter,
  UnifiedClinicalHandoverRecord,
} from "../lib/types";
import {
  formatInterventionDisplay,
  formatTimeHHMM,
  formatTimeHHMMSS,
  displayOrUnknown,
  exportEhrAbdmFhirRecord,
} from "../lib/fhir";
import {
  exportImistAmboPdf,
  formatImistAmboHandoverText,
} from "../lib/handoverReport";
import {
  subscribeToHospitalFeed,
  subscribeToHandoverUpdates,
  acknowledgeEvent,
  createMockAmbulanceTransmission,
} from "../lib/hospitalFeed";
import {
  acceptAndSaveHospitalRecord,
  acknowledgeIncomingEncounterInED,
  getAllHandoverRecords,
  getAllPatients,
  getAllRecords,
  getHospitalIncomingEncounters,
  getHospitalRecords,
  getPatientClinicalProfile,
  reconcileEntry,
  reconcileHandoverRecord,
<<<<<<< HEAD
  savePatientClinicalProfile,
  saveRecord,
} from "../lib/db";
import { sortRecordsByHLC } from "../lib/hlc";
import { EDQRScannerPanel } from "./EDQRScannerPanel";
import { receiveAndSyncPacket } from "../codebook/bridge";
=======
  reconcileRecordGroup,
  upsertHospitalIncomingEncounter,
} from '../lib/db';
import {
  acknowledgeInternetHandover,
  notifyServerEDReconcile,
  syncPendingInternetHandoversForED,
} from '../lib/internetTransfer';
import {
  acknowledgeRadioAlertInED,
  BroadcastChannelRadioTransport,
  receiveSimulatedRadioAlertInED,
  syncPendingRadioAlertsForED,
} from '../lib/radioSimulator';
import { HandoverDocumentView } from './HandoverDocumentView';
import { sortRecordsByHLC } from '../lib/hlc';
import { EDQRScannerPanel } from './EDQRScannerPanel';
import { DeviceAuthorizationNotice } from './DeviceAuthorizationNotice';
import { AcousticHandoverPanel } from './AcousticHandoverPanel';
import { LoraTelemetrySimulatorPanel } from './LoraTelemetrySimulatorPanel';
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462

interface HandoverExportMenuProps {
  id: string;
  records: ConfirmedRecord[];
  patients: PatientEncounter[];
  compact?: boolean;
  label?: string;
}

const HandoverExportMenu: React.FC<HandoverExportMenuProps> = ({
  id,
  records,
  patients,
  compact = false,
  label = "Export",
}) => {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const handleExportPdf = () => {
    setOpen(false);
    exportImistAmboPdf(records, patients, "Trauma Bay 1");
  };

  const handleExportFhir = () => {
    setOpen(false);
    exportEhrAbdmFhirRecord(records, patients, "Trauma Bay 1");
  };

  return (
    <div ref={menuRef} className="relative inline-block">
      <button
        id={id}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={
          compact
            ? "text-teal-300 hover:text-teal-200 hover:underline flex items-center gap-1 min-h-[28px] text-xs font-semibold cursor-pointer"
            : "px-3 py-1.5 text-xs font-semibold text-slate-200 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] rounded-lg border border-white/[0.1] transition-all flex items-center gap-1.5 min-h-[34px] cursor-pointer"
        }
      >
        <Download
          className={compact ? "w-3 h-3" : "w-3.5 h-3.5 text-teal-400"}
        />
        <span>{label}</span>
        <ChevronDown
          className={`w-3 h-3 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Export Clinical Handover Format"
          className="absolute right-0 mt-2 w-72 bg-[#0D1422]/95 border border-white/[0.12] rounded-2xl shadow-2xl p-1.5 z-50 backdrop-blur-xl animate-in fade-in zoom-in-95 space-y-1 text-left"
        >
          <button
            id={`${id}-pdf`}
            type="button"
            role="menuitem"
            onClick={handleExportPdf}
            className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-teal-500/15 transition-all flex items-start gap-2.5 group cursor-pointer"
          >
            <div className="p-1.5 rounded-lg bg-teal-500/15 text-teal-300 border border-teal-500/30 flex-shrink-0 mt-0.5">
              <FileText className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-100 group-hover:text-teal-200">
                Handover Report (PDF)
              </div>
              <div className="text-[11px] text-slate-400 leading-snug">
                Printable IMIST-AMBO clinical form
              </div>
            </div>
          </button>

          <button
            id={`${id}-fhir`}
            type="button"
            role="menuitem"
            onClick={handleExportFhir}
            className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-cyan-500/15 transition-all flex items-start gap-2.5 group cursor-pointer"
          >
            <div className="p-1.5 rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 flex-shrink-0 mt-0.5">
              <FileCheck2 className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-100 group-hover:text-cyan-200">
                EHR / ABDM Record (FHIR R4)
              </div>
              <div className="text-[11px] text-slate-400 leading-snug">
                Standard format for hospital systems
              </div>
            </div>
          </button>
        </div>
      )}
    </div>
  );
};

import type { AuthenticatedUser } from '../lib/authClient';

interface HospitalDashboardProps {
  onSwitchToParamedic?: () => void;
  incomingAlert?: AmbulanceTelemetryEvent | null;
  onAcknowledgeAlert?: () => void;
  authenticatedUser?: AuthenticatedUser | null;
}

export interface GroupedLogEntry {
  groupKey: string;
  captureGroupId?: string;
  items: ConfirmedRecord[];
}

/**
 * Groups inbound treatment log entries strictly by explicit `captureGroupId`.
 * Legacy entries without `captureGroupId` remain standalone 1-item entries.
 */
export function groupRecordsByBatch(records: ConfirmedRecord[]): GroupedLogEntry[] {
  const groups: GroupedLogEntry[] = [];
  const byGroupId = new Map<string, GroupedLogEntry>();

  for (const rec of records) {
    const gid = rec.captureGroupId?.trim();
    if (gid) {
      let existing = byGroupId.get(gid);
      if (!existing) {
        existing = { groupKey: gid, captureGroupId: gid, items: [] };
        byGroupId.set(gid, existing);
        groups.push(existing);
      }
      existing.items.push(rec);
    } else {
      groups.push({
        groupKey: rec.eventId || rec.id,
        captureGroupId: undefined,
        items: [rec],
      });
    }
  }

  for (const group of groups) {
    group.items = sortRecordsByHLC(group.items, 'asc');
  }
  return groups;
}

const DEFAULT_ED_ACTOR: AuthenticatedClinician = {
  userId: "ED-101",
  displayName: "Dr. Alan Reyes",
  role: "ED_PHYSICIAN",
  authenticatedAt: new Date().toISOString(),
  sessionType: "local-demo-auth",
};

export const HospitalDashboard: React.FC<HospitalDashboardProps> = ({
  incomingAlert: initialAlert,
  onAcknowledgeAlert,
  authenticatedUser,
}) => {
<<<<<<< HEAD
  const [currentAlert, setCurrentAlert] =
    useState<AmbulanceTelemetryEvent | null>(initialAlert || null);
=======
  const edActor: AuthenticatedClinician = authenticatedUser
    ? {
        userId: authenticatedUser.userId,
        displayName: authenticatedUser.fullName,
        role: 'ED_PHYSICIAN',
        authenticatedAt: new Date().toISOString(),
        sessionType: 'local-demo-auth',
      }
    : DEFAULT_ED_ACTOR;
  const [currentAlert, setCurrentAlert] = useState<AmbulanceTelemetryEvent | null>(initialAlert || null);
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
  const [isFlashing, setIsFlashing] = useState<boolean>(Boolean(initialAlert));
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [showSampleMenu, setShowSampleMenu] = useState(false);
  const [records, setRecords] = useState<ConfirmedRecord[]>([]);
  const [patients, setPatients] = useState<PatientEncounter[]>([]);
  const [showDetails, setShowDetails] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(() => new Date());
<<<<<<< HEAD
  const [selectedRecordForDetail, setSelectedRecordForDetail] =
    useState<ConfirmedRecord | null>(null);
  const [handovers, setHandovers] = useState<UnifiedClinicalHandoverRecord[]>(
    [],
  );
  const [alertClinicalProfile, setAlertClinicalProfile] =
    useState<PatientClinicalProfile | null>(null);
=======
  const [selectedGroupKey, setSelectedGroupKey] = useState<string | null>(null);
  const [handovers, setHandovers] = useState<UnifiedClinicalHandoverRecord[]>([]);
  const [incomingEncounters, setIncomingEncounters] = useState<HospitalIncomingEncounter[]>([]);
  const [hospitalRecords, setHospitalRecords] = useState<HospitalAcceptedRecord[]>([]);
  const [hospitalSearch, setHospitalSearch] = useState('');
  const [selectedHospitalDoc, setSelectedHospitalDoc] = useState<HospitalAcceptedRecord | null>(null);
  const [selectedIncomingDoc, setSelectedIncomingDoc] = useState<HospitalIncomingEncounter | null>(null);
  const [alertClinicalProfile, setAlertClinicalProfile] = useState<PatientClinicalProfile | null>(null);
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462

  const audioContextRef = useRef<AudioContext | null>(null);
  const soundEnabledRef = useRef(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  const playAlertSound = () => {
    if (!soundEnabledRef.current) return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioContextRef.current) {
        audioContextRef.current = new AudioCtx();
      }
      const ctx = audioContextRef.current;
      if (ctx.state === "suspended") {
        ctx.resume();
      }

      const now = ctx.currentTime;
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(880, now);
      osc1.frequency.setValueAtTime(1174, now + 0.12);
      gain1.gain.setValueAtTime(0.2, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.35);
    } catch {
      // ignore autoplay restriction
    }
  };

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const refreshRecords = async () => {
    try {
      await Promise.all([
        syncPendingInternetHandoversForED(),
        syncPendingRadioAlertsForED(),
      ]);
      const [data, allPatients, handoverRows, incomingRows, acceptedRows] = await Promise.all([
        getAllRecords(),
        getAllPatients(),
        getAllHandoverRecords(),
        getHospitalIncomingEncounters(),
        getHospitalRecords(),
      ]);
      setRecords(data);
      setPatients(allPatients);
      setHandovers(handoverRows);
      setIncomingEncounters(incomingRows);
      setHospitalRecords(acceptedRows);
    } catch (e) {
      console.warn("Failed to fetch records in ED board:", e);
    }
  };

  useEffect(() => {
    void refreshRecords();
    const pollId = setInterval(() => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      void Promise.all([
        syncPendingInternetHandoversForED(),
        syncPendingRadioAlertsForED(),
      ]).then(([netCount, radCount]) => {
        if (netCount > 0 || radCount > 0) {
          playAlertSound();
          void getHospitalIncomingEncounters().then(setIncomingEncounters);
        }
      });
    }, 3000);
    return () => clearInterval(pollId);
  }, []);

  useEffect(() => {
    if (initialAlert) {
      setCurrentAlert(initialAlert);
      setIsFlashing(true);
    } else {
      setCurrentAlert(null);
      setIsFlashing(false);
    }
  }, [initialAlert]);

  useEffect(() => {
    const pid =
      currentAlert?.handoverRecord?.patientId ||
      currentAlert?.record?.patientId;
    if (currentAlert?.handoverRecord) {
      setAlertClinicalProfile(currentAlert.handoverRecord.clinicalProfile);
      return;
    }
    if (pid) {
      getPatientClinicalProfile(pid)
        .then((p) => setAlertClinicalProfile(p))
        .catch(() => setAlertClinicalProfile(null));
    } else {
      setAlertClinicalProfile(null);
    }
  }, [currentAlert]);

  useEffect(() => {
    const unsubscribe = subscribeToHospitalFeed((event) => {
      setCurrentAlert(event);
      setIsFlashing(true);
      playAlertSound();
      refreshRecords();
    });

    const unsubHandover = subscribeToHandoverUpdates(() => {
      refreshRecords();
    });

    const radioTransport = new BroadcastChannelRadioTransport();
    const unsubRadio = radioTransport.receiveMessage((alert) => {
      void receiveSimulatedRadioAlertInED(alert).then(() => {
        playAlertSound();
        void refreshRecords();
      });
    });

    return () => {
      unsubscribe();
      unsubHandover();
      unsubRadio();
    };
  }, []);

  const activeAlertRecord = currentAlert?.record;
  const activeAlertRecords: ConfirmedRecord[] = currentAlert?.records?.length
    ? sortRecordsByHLC(currentAlert.records, 'asc')
    : activeAlertRecord
    ? [activeAlertRecord]
    : [];

<<<<<<< HEAD
  const exportableRecords: ConfirmedRecord[] = activeAlertRecord
    ? records.some(
        (r) =>
          r.id === activeAlertRecord.id ||
          (activeAlertRecord.eventId &&
            r.eventId === activeAlertRecord.eventId),
=======
  const groupedLogs = groupRecordsByBatch(records);

  const missingAlertRecords = activeAlertRecords.filter(
    (ar) =>
      !records.some(
        (r) => r.id === ar.id || (ar.eventId && r.eventId === ar.eventId)
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
      )
  );
  const exportableRecords: ConfirmedRecord[] =
    missingAlertRecords.length > 0 ? [...missingAlertRecords, ...records] : records;

  const handleAcceptAndReconcile = async () => {
<<<<<<< HEAD
    if (!currentAlert || !activeAlertRecord) return;
    const nowIso = new Date().toISOString();
    const isHandoverOnlyAlert =
      activeAlertRecord.id.startsWith("handover-alert-");
    const candidateRecord: ConfirmedRecord = {
      ...activeAlertRecord,
      edReconciled: true,
      isReconciled: true,
      reconciledAt: activeAlertRecord.reconciledAt || nowIso,
      syncStatus: "SYNCED",
    };
=======
    if (!currentAlert || activeAlertRecords.length === 0) return;
    const actorLabel = `${DEFAULT_ED_ACTOR.displayName} · Trauma Bay 1`;
    const isHandoverOnlyAlert =
      activeAlertRecords.length === 1 &&
      activeAlertRecords[0].id.startsWith('handover-alert-');
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462

    acknowledgeEvent(currentAlert.id);
    setCurrentAlert(null);
    setIsFlashing(false);
    onAcknowledgeAlert?.();

    let updatedGroup: ConfirmedRecord[] = [];
    try {
<<<<<<< HEAD
      if (!isHandoverOnlyAlert) {
        const reconciled = await reconcileEntry(candidateRecord);
        savedRecord = reconciled || (await saveRecord(candidateRecord, false));
      }
      if (currentAlert.handoverRecord) {
        await reconcileHandoverRecord(
          currentAlert.handoverRecord.handoverId,
          `${DEFAULT_ED_ACTOR.displayName} · Trauma Bay 1`,
        );
      } else if (activeAlertRecord.patientId) {
        await ensureReconciledHandoverForPatient(
          activeAlertRecord.patientId,
          `${DEFAULT_ED_ACTOR.displayName} · Trauma Bay 1`,
        );
      }
    } catch (e) {
      console.warn("Failed saving reconciled record:", e);
=======
      if (isHandoverOnlyAlert) {
        if (currentAlert.handoverRecord) {
          await acceptAndSaveHospitalRecord(currentAlert.handoverRecord, actorLabel);
        }
      } else {
        updatedGroup = await reconcileRecordGroup(activeAlertRecords, actorLabel);
      }
    } catch (e) {
      console.warn('Failed saving reconciled batch group:', e);
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
    }

    if (!isHandoverOnlyAlert && updatedGroup.length > 0) {
      setRecords((prev) => {
<<<<<<< HEAD
        const exists = prev.some(
          (r) =>
            r.id === savedRecord.id ||
            (savedRecord.eventId && r.eventId === savedRecord.eventId),
        );
        const next = exists
          ? prev.map((r) =>
              r.id === savedRecord.id ||
              (savedRecord.eventId && r.eventId === savedRecord.eventId)
                ? savedRecord
                : r,
            )
          : [savedRecord, ...prev];
        return sortRecordsByHLC(next, "desc");
=======
        const nextMap = new Map<string, ConfirmedRecord>();
        for (const r of prev) {
          nextMap.set(r.eventId || r.id, r);
        }
        for (const saved of updatedGroup) {
          nextMap.set(saved.eventId || saved.id, saved);
        }
        return sortRecordsByHLC(Array.from(nextMap.values()), 'desc');
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
      });
    }

    await refreshRecords();
  };

  const handleReconcileLogGroup = async (group: GroupedLogEntry) => {
    try {
<<<<<<< HEAD
      await reconcileEntry(rec);
      if (rec.patientId) {
        await ensureReconciledHandoverForPatient(
          rec.patientId,
          `${DEFAULT_ED_ACTOR.displayName} · Trauma Bay 1`,
        );
      }
      if (
        currentAlert?.record &&
        (currentAlert.record.id === rec.id ||
          (rec.eventId && currentAlert.record.eventId === rec.eventId))
      ) {
=======
      await reconcileRecordGroup(
        group.items,
        `${DEFAULT_ED_ACTOR.displayName} · Trauma Bay 1`
      );
      const alertMatchesGroup = Boolean(
        currentAlert &&
          ((group.captureGroupId && currentAlert.captureGroupId === group.captureGroupId) ||
            activeAlertRecords.some((ar) =>
              group.items.some(
                (gi) => gi.id === ar.id || (gi.eventId && gi.eventId === ar.eventId)
              )
            ))
      );
      if (alertMatchesGroup && currentAlert) {
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
        acknowledgeEvent(currentAlert.id);
        setCurrentAlert(null);
        setIsFlashing(false);
        onAcknowledgeAlert?.();
      }
      await refreshRecords();
    } catch (e) {
<<<<<<< HEAD
      console.warn("Failed reconciling entry:", e);
=======
      console.warn('Failed reconciling treatment batch:', e);
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
    }
  };

  const handleReconcileScannedHandover = async (
    scannedHandover: UnifiedClinicalHandoverRecord,
  ): Promise<UnifiedClinicalHandoverRecord | null> => {
    const actorLabel = `${DEFAULT_ED_ACTOR.displayName} · Trauma Bay 1`;
<<<<<<< HEAD
    const existingReconciled = await reconcileHandoverRecord(
      scannedHandover.handoverId,
      actorLabel,
    );
    if (existingReconciled) {
      await refreshRecords();
      return existingReconciled;
    }
=======
    const accepted = await acceptAndSaveHospitalRecord(scannedHandover, actorLabel);
    await reconcileHandoverRecord(scannedHandover.handoverId, actorLabel).catch(() => undefined);
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462

    for (const rec of scannedHandover.verifiedRecords) {
      await reconcileEntry({
        ...rec,
        edReconciled: true,
        isReconciled: true,
        reconciledAt: new Date().toISOString(),
<<<<<<< HEAD
        syncStatus: "SYNCED",
      });
    }
    const createdOrReconciled = await ensureReconciledHandoverForPatient(
      scannedHandover.patientId,
      actorLabel,
    );
=======
        syncStatus: 'SYNCED',
      }).catch(() => undefined);
    }
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
    await refreshRecords();
    return accepted;
  };

  const handleCopySummary = async (
    targetRecords: ConfirmedRecord[],
    feedbackKey: string,
  ) => {
    const summaryText = formatImistAmboHandoverText(
      targetRecords,
      patients,
      "Trauma Bay 1",
    );
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopiedId(feedbackKey);
      setTimeout(
        () => setCopiedId((prev) => (prev === feedbackKey ? null : prev)),
        2500,
      );
    } catch {
      // ignore
    }
  };

  const handleSimulate = (
    type: "seizure" | "anaphylaxis" | "cardiac_arrest" | "cpr",
  ) => {
    const event = createMockAmbulanceTransmission(type);
    setCurrentAlert(event);
    setIsFlashing(true);
    playAlertSound();
    refreshRecords();
  };

  const handleDecryptTier1 = async () => {
    try {
      const rec = await receiveAndSyncPacket();
      console.log("Decrypted ED Tier 1 Record:", rec);
    } catch (err) {
      console.error("Tier 1 decrypt failed:", err);
    }
  };

  return (
    <div className="bg-[#06090F] text-slate-100 min-h-[calc(100vh-3.5rem)] sm:min-h-[calc(100vh-4rem)] pb-28 font-sans telemetry-grid select-text print:bg-white print:text-slate-900 print:min-h-0 print:pb-0">
      {/* ED RECEIVING SUB-HEADER */}
      <div className="border-b border-white/[0.08] bg-[#080D16]/90 backdrop-blur-xl sticky top-14 sm:top-16 z-20 px-3.5 sm:px-6 lg:px-8 py-3 select-text print:hidden">
        <div className="max-w-[1380px] mx-auto flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <span className="relative flex h-2.5 w-2.5 sm:h-3 sm:w-3 flex-shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 sm:h-3 sm:w-3 bg-emerald-500 shadow-[0_0_12px_#10B981]" />
            </span>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-display text-xs sm:text-sm font-bold tracking-wide text-emerald-300 uppercase">
                  Trauma Bay 1 · ED Receiving
                </span>
                <span className="hidden xs:inline-flex bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold px-2 py-0.5 rounded-full">
                  Active
                </span>
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                {currentTime.toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}{" "}
                ·{" "}
                {currentTime.toLocaleDateString([], {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Chime Toggle */}
            <button
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                soundEnabledRef.current = next;
                if (next) playAlertSound();
              }}
              title={soundEnabled ? "Alert Chime On" : "Alert Chime Muted"}
              className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all border min-h-[36px] active:scale-95 ${
                soundEnabled
                  ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                  : "bg-white/[0.04] text-slate-400 border-white/[0.08] hover:text-slate-200"
              }`}
            >
              {soundEnabled ? (
                <Bell className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <BellOff className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {soundEnabled ? "Chime On" : "Muted"}
              </span>
            </button>

            {/* Refresh */}
            <button
              onClick={refreshRecords}
              className="p-2 rounded-xl bg-white/[0.04] text-slate-400 hover:text-white border border-white/[0.08] hover:bg-white/[0.08] transition-all min-h-[36px] min-w-[36px] flex items-center justify-center active:scale-95"
              title="Refresh Handover Board"
            >
              <RefreshCw className="w-4 h-4" />
            </button>

            {/* Decrypt Latest Tier 1 Packet */}
            <button
              id="btn-decrypt-tier1"
              onClick={handleDecryptTier1}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/40 transition-all min-h-[36px] active:scale-95"
              title="Decrypt latest encrypted Tier 1 packet"
            >
              Decrypt Tier 1
            </button>

            {/* Discreet Sample Handover Overflow Menu (Hidden clutter) */}
            <div className="relative">
              <button
                id="btn-demo-tools-dropdown"
                onClick={() => setShowSampleMenu(!showSampleMenu)}
                aria-label="Sample Handover Cases"
                className="p-2 rounded-xl bg-white/[0.04] text-slate-400 hover:text-teal-300 border border-white/[0.08] hover:bg-white/[0.08] transition-all min-h-[36px] min-w-[36px] flex items-center justify-center active:scale-95"
                title="Preview Sample Handover"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {showSampleMenu && (
                <div className="absolute right-0 mt-2 w-60 bg-[#0D1422]/95 border border-white/[0.12] rounded-2xl shadow-2xl p-2 z-50 space-y-1 backdrop-blur-xl animate-in fade-in zoom-in-95">
                  <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-2.5 py-1.5 border-b border-white/[0.08]">
                    Preview Inbound Case
                  </div>
                  <button
                    id="simulate-cpr-btn"
                    onClick={() => {
                      handleSimulate("cpr");
                      setShowSampleMenu(false);
                    }}
                    className="w-full text-left px-2.5 py-2 text-xs font-semibold rounded-xl hover:bg-cyan-500/15 text-cyan-300 transition-all flex items-center gap-2"
                  >
                    <Activity className="w-3.5 h-3.5 text-cyan-400" />
                    CPR Resuscitation
                  </button>
                  <button
                    id="simulate-midazolam-btn"
                    onClick={() => {
                      handleSimulate("seizure");
                      setShowSampleMenu(false);
                    }}
                    className="w-full text-left px-2.5 py-2 text-xs font-semibold rounded-xl hover:bg-teal-500/15 text-teal-300 transition-all flex items-center gap-2"
                  >
                    <span className="w-2 h-2 rounded-full bg-teal-400" />
                    Midazolam · Seizure
                  </button>
                  <button
                    id="simulate-anaphylaxis-btn"
                    onClick={() => {
                      handleSimulate("anaphylaxis");
                      setShowSampleMenu(false);
                    }}
                    className="w-full text-left px-2.5 py-2 text-xs font-semibold rounded-xl hover:bg-amber-500/15 text-amber-300 transition-all flex items-center gap-2"
                  >
                    <span className="w-2 h-2 rounded-full bg-amber-400" />
                    Epinephrine · Anaphylaxis
                  </button>
                  <button
                    id="simulate-cardiac-btn"
                    onClick={() => {
                      handleSimulate("cardiac_arrest");
                      setShowSampleMenu(false);
                    }}
                    className="w-full text-left px-2.5 py-2 text-xs font-semibold rounded-xl hover:bg-rose-500/15 text-rose-300 transition-all flex items-center gap-2"
                  >
                    <span className="w-2 h-2 rounded-full bg-rose-400" />
                    Epinephrine · Cardiac Arrest
                  </button>
                </div>
              )}
            </div>

          </div>
        </div>
      </div>

      <div className="max-w-[1380px] mx-auto px-3.5 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-5 sm:space-y-6 select-text print:max-w-none print:p-0 print:space-y-0">
        {/* INCOMING AMBULANCE HANDOVER CARD */}
        {currentAlert && activeAlertRecord ? (
          <section
            id="incoming-ambulance-card"
            className={`rounded-3xl transition-all duration-300 overflow-hidden relative select-text print:hidden ${
              isFlashing
                ? "ed-panel border-2 animate-hospital-beacon"
                : "ed-panel border border-white/[0.1]"
            }`}
          >
            {/* Priority Handover Banner */}
            <div
              className={`px-4 sm:px-7 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b select-text ${
                isFlashing
                  ? "bg-gradient-to-r from-amber-500/15 via-rose-500/10 to-transparent border-amber-500/30 text-amber-200"
                  : "bg-white/[0.03] border-white/[0.08] text-slate-200"
              }`}
            >
              <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap select-text">
                <span className="relative flex h-3 w-3">
                  {isFlashing && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-3 w-3 ${
                      isFlashing ? "bg-amber-400" : "bg-emerald-400"
                    }`}
                  />
                </span>
                <div className="flex items-center gap-2 select-text">
                  <ShieldAlert
                    className={`w-5 h-5 ${isFlashing ? "text-amber-400" : "text-teal-400"}`}
                  />
                  <h2 className="font-display text-sm sm:text-base font-bold tracking-wide uppercase select-text">
                    {isFlashing
                      ? "Incoming EMS Handover"
                      : "EMS Handover Received"}
                  </h2>
                </div>
                {activeAlertRecords.length > 1 && (
                  <span className="bg-teal-500/20 text-teal-200 border border-teal-400/35 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full">
                    {activeAlertRecords.length} Interventions
                  </span>
                )}
                {isFlashing && (
                  <span className="bg-amber-400 text-slate-950 font-black text-[10px] uppercase tracking-wider px-2.5 py-0.5 rounded-full animate-flash-text">
                    Critical Priority
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3">
                <span className="font-mono text-xs text-slate-300 tabular-nums select-text">
                  Received:{" "}
                  <span className="text-amber-300 font-bold select-text">
                    {formatTimeHHMMSS(currentAlert.receivedAt)}
                  </span>
                </span>
                <button
                  id="btn-accept-reconcile"
                  onClick={handleAcceptAndReconcile}
                  className="w-full sm:w-auto px-5 py-2.5 bg-gradient-to-r from-teal-400 to-emerald-400 hover:from-teal-300 hover:to-emerald-300 text-slate-950 text-xs font-black uppercase tracking-wider rounded-xl transition-all shadow-lg shadow-emerald-500/25 active:scale-95 flex items-center justify-center gap-1.5 min-h-[42px] cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4 text-slate-950 stroke-[2.75]" />
                  <span>ACCEPT & RECONCILE</span>
                </button>
              </div>
            </div>

            {/* Clinical Handover Body */}
            <div className="p-4 sm:p-7 space-y-4 sm:space-y-5 select-text">
              {/* Arrival Meta Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-black/40 border border-white/[0.08] rounded-2xl p-3.5 sm:p-4 text-xs select-text">
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase tracking-wider mb-0.5">
                    Responding Unit
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-teal-300 font-bold text-sm select-text">
                      MEDIC-04 · ALS
                    </span>
                    {activeAlertRecord.patientLabel && (
                      <span className="text-[10px] font-bold bg-white/[0.08] text-slate-200 px-2 py-0.5 rounded-full border border-white/[0.12]">
                        {activeAlertRecord.patientLabel}
                      </span>
                    )}
                  </div>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase tracking-wider mb-0.5">
                    Given At
                  </span>
                  <span className="text-slate-100 font-bold font-mono text-sm tabular-nums select-text">
                    {formatTimeHHMMSS(activeAlertRecord.administeredAt)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase tracking-wider mb-0.5">
                    Est. Arrival
                  </span>
                  <span className="text-amber-300 font-bold text-sm tabular-nums select-text">
                    ~4 mins
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase tracking-wider mb-0.5">
                    Crew Status
                  </span>
                  <span className="text-emerald-300 font-bold text-sm flex items-center gap-1.5 select-text">
                    <Clock className="w-3.5 h-3.5 text-emerald-400" />
                    Verified Crew Entry
                  </span>
                </div>
              </div>

<<<<<<< HEAD
              {/* 3 Clinical Readout Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-4 select-text">
                {activeAlertRecord.isProcedure ? (
                  <>
                    <div className="bg-cyan-500/[0.08] border border-cyan-400/40 rounded-2xl p-4 sm:p-5 select-text">
                      <span className="text-[11px] font-bold text-cyan-300 uppercase tracking-wider block mb-1.5">
                        Intervention Performed
                      </span>
                      <div className="font-display text-xl sm:text-2xl font-extrabold text-cyan-100 tracking-tight select-text">
                        {formatInterventionDisplay(activeAlertRecord)}
                      </div>
                      <div className="text-xs text-cyan-300/80 mt-1">
                        Prehospital emergency intervention
                      </div>
                    </div>

                    <div className="bg-emerald-500/[0.08] border border-emerald-400/40 rounded-2xl p-4 sm:p-5 select-text">
                      <span className="text-[11px] font-bold text-emerald-300 uppercase tracking-wider block mb-1.5">
                        Status
                      </span>
                      <div className="font-display text-xl sm:text-2xl font-extrabold text-emerald-200 tracking-tight select-text">
                        Active Resuscitation
                      </div>
                      <div className="text-xs text-emerald-300/80 mt-1">
                        In progress prior to ED arrival
                      </div>
                    </div>

                    <div className="bg-violet-500/[0.08] border border-violet-400/40 rounded-2xl p-4 sm:p-5 select-text">
                      <span className="text-[11px] font-bold text-violet-300 uppercase tracking-wider block mb-1.5">
                        Clinical Indication
                      </span>
                      <div className="font-display text-xl sm:text-2xl font-extrabold text-violet-100 capitalize select-text">
                        {activeAlertRecord.reason || "Cardiac Arrest"}
                      </div>
                      <div className="text-xs text-violet-300/80 mt-1">
                        Priority resuscitation bay prep
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="bg-teal-500/[0.08] border border-teal-400/40 rounded-2xl p-4 sm:p-5 select-text">
                      <span className="text-[11px] font-bold text-teal-300 uppercase tracking-wider block mb-1.5">
                        Medication Administered
                      </span>
                      <div className="font-display text-2xl sm:text-3xl font-extrabold text-teal-100 tracking-tight select-text">
                        {formatInterventionDisplay(activeAlertRecord)}
                      </div>
                      <div className="text-xs text-teal-300/80 mt-1">
                        Verified by responding crew
                      </div>
                    </div>

                    <div className="bg-sky-500/[0.08] border border-sky-400/40 rounded-2xl p-4 sm:p-5 select-text">
                      <span className="text-[11px] font-bold text-sky-300 uppercase tracking-wider block mb-1.5">
                        Dose Given
                      </span>
                      <div className="font-display text-2xl sm:text-3xl font-extrabold text-sky-100 font-mono tabular-nums tracking-tight select-text">
                        {activeAlertRecord.unit === "N/A" ? (
                          <span className="font-sans text-xl text-sky-200">
                            Standard
                          </span>
                        ) : (
                          <>
                            {activeAlertRecord.dose}{" "}
                            <span className="text-lg text-sky-300 font-sans font-bold select-text">
                              {activeAlertRecord.unit}
=======
              {/* Clinical Readout: Preserve 3-Card Layout for Single Item or Render Batch Interventions */}
              {activeAlertRecords.length > 1 ? (
                <div className="space-y-2.5 select-text">
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-teal-300 px-1">
                    <span>Interventions Reported ({activeAlertRecords.length})</span>
                    <span className="text-slate-400 font-normal normal-case">
                      Single paramedic dictation batch
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {activeAlertRecords.map((itemRec, idx) => (
                      <div
                        key={itemRec.id}
                        className="bg-black/45 border border-teal-400/30 rounded-2xl p-4 space-y-2 select-text"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-teal-300 bg-teal-500/15 border border-teal-400/30 px-2 py-0.5 rounded-full">
                            Intervention {idx + 1}
                          </span>
                          <span className="font-mono text-xs text-slate-300 tabular-nums">
                            Given {formatTimeHHMM(itemRec.administeredAt)}
                          </span>
                        </div>
                        <div className="font-display text-lg sm:text-xl font-extrabold text-teal-100">
                          {formatInterventionDisplay(itemRec)}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap text-xs">
                          {itemRec.isProcedure ? (
                            <span className="font-bold bg-cyan-500/15 text-cyan-200 border border-cyan-500/30 px-2.5 py-0.5 rounded-full">
                              Procedure
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
                            </span>
                          ) : (
                            itemRec.unit !== 'N/A' && (
                              <span className="font-bold tabular-nums bg-sky-500/15 text-sky-200 border border-sky-500/30 px-2.5 py-0.5 rounded-full">
                                {itemRec.dose} {itemRec.unit}
                              </span>
                            )
                          )}
                          {itemRec.route && itemRec.route !== 'N/A' && (
                            <span className="font-semibold uppercase bg-violet-500/15 text-violet-200 border border-violet-500/30 px-2.5 py-0.5 rounded-full">
                              {itemRec.route}
                            </span>
                          )}
                          {itemRec.reason && (
                            <span className="text-slate-300 capitalize">
                              For <strong className="text-white">{itemRec.reason}</strong>
                            </span>
                          )}
                        </div>
                        {itemRec.additionalDetails && (
                          <p className="text-xs text-teal-200/90 pt-1 border-t border-white/[0.06]">
                            Note: {itemRec.additionalDetails}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-4 select-text">
                  {activeAlertRecord.isProcedure ? (
                    <>
                      <div className="bg-cyan-500/[0.08] border border-cyan-400/40 rounded-2xl p-4 sm:p-5 select-text">
                        <span className="text-[11px] font-bold text-cyan-300 uppercase tracking-wider block mb-1.5">
                          Intervention Performed
                        </span>
                        <div className="font-display text-xl sm:text-2xl font-extrabold text-cyan-100 tracking-tight select-text">
                          {formatInterventionDisplay(activeAlertRecord)}
                        </div>
                        <div className="text-xs text-cyan-300/80 mt-1">
                          Prehospital emergency intervention
                        </div>
                      </div>

<<<<<<< HEAD
                    <div className="bg-violet-500/[0.08] border border-violet-400/40 rounded-2xl p-4 sm:p-5 select-text">
                      <span className="text-[11px] font-bold text-violet-300 uppercase tracking-wider block mb-1.5">
                        Route & Indication
                      </span>
                      <div className="font-display text-2xl sm:text-3xl font-extrabold text-violet-100 capitalize select-text">
                        {activeAlertRecord.route === "N/A"
                          ? "Not Injected"
                          : activeAlertRecord.route}
                      </div>
                      <div className="text-xs text-violet-200/90 mt-1 capitalize select-text">
                        For:{" "}
                        <strong className="text-white select-text">
                          {activeAlertRecord.reason}
                        </strong>
=======
                      <div className="bg-emerald-500/[0.08] border border-emerald-400/40 rounded-2xl p-4 sm:p-5 select-text">
                        <span className="text-[11px] font-bold text-emerald-300 uppercase tracking-wider block mb-1.5">
                          Status
                        </span>
                        <div className="font-display text-xl sm:text-2xl font-extrabold text-emerald-200 tracking-tight select-text">
                          Active Resuscitation
                        </div>
                        <div className="text-xs text-emerald-300/80 mt-1">
                          In progress prior to ED arrival
                        </div>
                      </div>

                      <div className="bg-violet-500/[0.08] border border-violet-400/40 rounded-2xl p-4 sm:p-5 select-text">
                        <span className="text-[11px] font-bold text-violet-300 uppercase tracking-wider block mb-1.5">
                          Clinical Indication
                        </span>
                        <div className="font-display text-xl sm:text-2xl font-extrabold text-violet-100 capitalize select-text">
                          {activeAlertRecord.reason || 'Cardiac Arrest'}
                        </div>
                        <div className="text-xs text-violet-300/80 mt-1">
                          Priority resuscitation bay prep
                        </div>
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="bg-teal-500/[0.08] border border-teal-400/40 rounded-2xl p-4 sm:p-5 select-text">
                        <span className="text-[11px] font-bold text-teal-300 uppercase tracking-wider block mb-1.5">
                          Medication Administered
                        </span>
                        <div className="font-display text-2xl sm:text-3xl font-extrabold text-teal-100 tracking-tight select-text">
                          {formatInterventionDisplay(activeAlertRecord)}
                        </div>
                        <div className="text-xs text-teal-300/80 mt-1">
                          Verified by responding crew
                        </div>
                      </div>

                      <div className="bg-sky-500/[0.08] border border-sky-400/40 rounded-2xl p-4 sm:p-5 select-text">
                        <span className="text-[11px] font-bold text-sky-300 uppercase tracking-wider block mb-1.5">
                          Dose Given
                        </span>
                        <div className="font-display text-2xl sm:text-3xl font-extrabold text-sky-100 font-mono tabular-nums tracking-tight select-text">
                          {activeAlertRecord.unit === 'N/A' ? (
                            <span className="font-sans text-xl text-sky-200">Standard</span>
                          ) : (
                            <>
                              {activeAlertRecord.dose}{' '}
                              <span className="text-lg text-sky-300 font-sans font-bold select-text">
                                {activeAlertRecord.unit}
                              </span>
                            </>
                          )}
                        </div>
                        <div className="text-xs text-sky-300/80 mt-1">
                          Single field administration
                        </div>
                      </div>

                      <div className="bg-violet-500/[0.08] border border-violet-400/40 rounded-2xl p-4 sm:p-5 select-text">
                        <span className="text-[11px] font-bold text-violet-300 uppercase tracking-wider block mb-1.5">
                          Route & Indication
                        </span>
                        <div className="font-display text-2xl sm:text-3xl font-extrabold text-violet-100 capitalize select-text">
                          {activeAlertRecord.route === 'N/A' ? 'Not Injected' : activeAlertRecord.route}
                        </div>
                        <div className="text-xs text-violet-200/90 mt-1 capitalize select-text">
                          For: <strong className="text-white select-text">{activeAlertRecord.reason}</strong>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Selectable Original Paramedic Note & Other Details */}
              <div className="bg-black/40 border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-3 select-text">
                <div>
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5 select-text">
                    Original Paramedic Note:
                  </span>
                  <p className="text-sm sm:text-base font-sans italic text-slate-100 select-text leading-relaxed cursor-text selection:bg-teal-700 selection:text-white">
                    "
                    {activeAlertRecord.rawText ||
                      (activeAlertRecord.isProcedure
                        ? `Procedure: ${activeAlertRecord.procedureName || activeAlertRecord.drug}`
                        : `Administered${activeAlertRecord.unit !== "N/A" ? ` ${activeAlertRecord.dose} ${activeAlertRecord.unit}` : ""} ${activeAlertRecord.drug}${activeAlertRecord.route !== "N/A" ? ` via ${activeAlertRecord.route}` : ""} for ${activeAlertRecord.reason}`)}
                    "
                  </p>
                </div>

                {activeAlertRecord.additionalDetails && (
                  <div className="pt-3 border-t border-white/[0.08] select-text">
                    <span className="text-[11px] font-bold text-teal-300 uppercase tracking-wider block mb-1 select-text">
                      Patient Response / Follow-Up Care:
                    </span>
                    <p className="text-sm text-teal-100 select-text leading-relaxed">
                      {activeAlertRecord.additionalDetails}
                    </p>
                  </div>
                )}
              </div>

              {/* Structured Patient Clinical Review inside Incoming Card */}
              {alertClinicalProfile && (
                <div
                  id="incoming-structured-clinical-review"
                  className="bg-black/45 border border-teal-500/25 rounded-2xl p-4 sm:p-5 space-y-3 select-text"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <UserRound className="w-4 h-4 text-teal-400" />
                      <span className="text-xs font-bold uppercase tracking-wider text-teal-300">
                        Structured Patient Clinical Information
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-300">
                      {alertClinicalProfile.patientId} ·{" "}
                      {alertClinicalProfile.emergency.incidentId}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase">
                        Patient
                      </span>
                      <span className="font-bold text-slate-100">
                        {displayOrUnknown(
                          alertClinicalProfile.identification.fullName,
                          alertClinicalProfile.identification
                            .identificationStatus === "Unidentified"
                            ? "Unknown (Unidentified)"
                            : "Unknown",
                        )}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase">
                        Age / Sex
                      </span>
                      <span className="font-semibold text-slate-200">
                        {alertClinicalProfile.identification.age !== null
                          ? `${alertClinicalProfile.identification.age} ${alertClinicalProfile.identification.ageUnit}`
                          : "Unknown"}{" "}
                        ·{" "}
                        {displayOrUnknown(
                          alertClinicalProfile.identification.gender,
                          "Unknown",
                        )}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase">
                        Chief Complaint
                      </span>
                      <span className="font-semibold text-amber-200">
                        {displayOrUnknown(
                          alertClinicalProfile.emergency.chiefComplaint,
                        )}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase">
                        Known Allergies
                      </span>
                      <span className="font-semibold text-rose-300">
                        {displayOrUnknown(
                          alertClinicalProfile.medicalHistory.knownAllergies,
                        )}
                      </span>
                    </div>
                  </div>

                  {alertClinicalProfile.vitals.length > 0 ? (
                    <div className="pt-2 border-t border-white/[0.07] flex flex-wrap items-center gap-2 text-xs text-slate-200">
                      <HeartPulse className="w-3.5 h-3.5 text-rose-400" />
                      <span className="font-bold text-slate-300">
                        Latest Vitals:
                      </span>
                      <span className="font-mono">
                        BP{" "}
                        {alertClinicalProfile.vitals[0].bloodPressureSystolic ??
                          "--"}
                        /
                        {alertClinicalProfile.vitals[0]
                          .bloodPressureDiastolic ?? "--"}{" "}
                        · HR {alertClinicalProfile.vitals[0].heartRate ?? "--"}{" "}
                        · SpO2 {alertClinicalProfile.vitals[0].spo2 ?? "--"}% ·
                        GCS {alertClinicalProfile.vitals[0].gcs ?? "--"}
                      </span>
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-white/[0.07] text-[11px] text-slate-400">
                      Vital Signs: Not Recorded
                    </div>
                  )}
                </div>
              )}

              {/* Clean Clinical Handover Record Actions */}
              <div className="border border-white/[0.08] rounded-2xl bg-black/40 select-text">
                <div
                  className={`bg-white/[0.03] px-4 py-3 ${
                    showDetails ? "rounded-t-2xl" : "rounded-2xl"
                  } flex items-center justify-between flex-wrap gap-2 select-text`}
                >
                  <div className="flex items-center gap-2 select-text">
                    <FileText className="w-4 h-4 text-teal-400" />
                    <span className="text-xs font-bold text-slate-200 select-text">
                      Patient Handover Record
                    </span>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      onClick={() => setShowDetails(!showDetails)}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-200 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] rounded-lg border border-white/[0.1] transition-all flex items-center gap-1.5 min-h-[34px]"
                    >
                      <Eye className="w-3.5 h-3.5 text-teal-400" />
                      {showDetails ? "Hide Summary" : "View Summary"}
                    </button>
                  </div>
                </div>

                {showDetails && (
                  <div className="p-4 border-t border-white/[0.07] bg-[#04070D] rounded-b-2xl grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-300 select-text">
                    <div>
                      <span className="text-slate-500 block text-[11px]">
                        Unit & Crew
                      </span>
                      <span className="font-semibold text-slate-100">
                        MEDIC-04 · ALS Rescue
                      </span>
                    </div>
<<<<<<< HEAD
                    <div>
                      <span className="text-slate-500 block text-[11px]">
                        Administration Time
                      </span>
                      <span className="font-semibold text-slate-100 tabular-nums">
                        {new Date(
                          activeAlertRecord.administeredAt,
                        ).toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">
                        Treatment
                      </span>
                      <span className="font-semibold text-teal-300">
                        {activeAlertRecord.isProcedure
                          ? formatInterventionDisplay(activeAlertRecord)
                          : `${formatInterventionDisplay(activeAlertRecord)}${activeAlertRecord.unit !== "N/A" ? ` · ${activeAlertRecord.dose} ${activeAlertRecord.unit}` : ""}${activeAlertRecord.route !== "N/A" ? ` (${activeAlertRecord.route})` : ""}`}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">
                        Indication
                      </span>
                      <span className="font-semibold capitalize text-slate-100">
                        {activeAlertRecord.reason}
                      </span>
                    </div>
=======
                    {activeAlertRecords.length > 1 ? (
                      <div className="sm:col-span-2 space-y-1.5 pt-1 border-t border-white/[0.06]">
                        <span className="text-slate-500 block text-[11px]">
                          Interventions ({activeAlertRecords.length})
                        </span>
                        <div className="space-y-1">
                          {activeAlertRecords.map((itemRec) => (
                            <div
                              key={itemRec.id}
                              className="flex flex-wrap items-center gap-2 text-slate-200"
                            >
                              <span className="font-mono text-slate-400">
                                [{formatTimeHHMM(itemRec.administeredAt)}]
                              </span>
                              <span className="font-semibold text-teal-300">
                                {itemRec.isProcedure
                                  ? formatInterventionDisplay(itemRec)
                                  : `${formatInterventionDisplay(itemRec)}${itemRec.unit !== 'N/A' ? ` · ${itemRec.dose} ${itemRec.unit}` : ''}${itemRec.route !== 'N/A' ? ` (${itemRec.route})` : ''}`}
                              </span>
                              <span className="text-slate-400 capitalize">· {itemRec.reason}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <>
                        <div>
                          <span className="text-slate-500 block text-[11px]">Treatment</span>
                          <span className="font-semibold text-teal-300">
                            {activeAlertRecord.isProcedure
                              ? formatInterventionDisplay(activeAlertRecord)
                              : `${formatInterventionDisplay(activeAlertRecord)}${activeAlertRecord.unit !== 'N/A' ? ` · ${activeAlertRecord.dose} ${activeAlertRecord.unit}` : ''}${activeAlertRecord.route !== 'N/A' ? ` (${activeAlertRecord.route})` : ''}`}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[11px]">Indication</span>
                          <span className="font-semibold capitalize text-slate-100">{activeAlertRecord.reason}</span>
                        </div>
                      </>
                    )}
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
                  </div>
                )}
              </div>
            </div>
          </section>
        ) : (
          /* Clean Clinical Standby State */
          <div className="ed-panel rounded-3xl p-8 sm:p-14 text-center space-y-5 select-text relative overflow-hidden print:hidden">
            <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
              <span className="absolute inset-0 rounded-full border border-teal-500/25 animate-ping" />
              <span className="absolute inset-2 rounded-full border border-teal-400/20" />
              <div className="relative w-14 h-14 rounded-2xl bg-teal-500/10 border border-teal-400/30 flex items-center justify-center text-teal-300 shadow-[0_0_24px_rgba(20,184,166,0.2)]">
                <Radio className="w-7 h-7" />
              </div>
            </div>
            <div>
              <h3 className="font-display text-base sm:text-lg font-bold text-slate-100 tracking-tight select-text">
                Trauma Bay 1 Ready
              </h3>
              <p className="text-xs sm:text-sm text-slate-400 max-w-md mx-auto mt-1.5 leading-relaxed select-text">
                Treatments logged by inbound paramedic crews will appear here
                automatically prior to ambulance arrival.
              </p>
            </div>
            <div className="pt-1 flex items-center justify-center">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-3.5 py-1.5 rounded-full">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                Monitoring Active · Standing By
              </span>
            </div>
          </div>
        )}

        {/* INCOMING PATIENT ALERTS & PRE-ARRIVAL ENCOUNTERS (INTERNET / SIMULATED RADIO / QR) */}
        <section
          id="ed-incoming-encounters-section"
          className="ed-panel rounded-3xl p-4 sm:p-7 space-y-4 select-text border border-cyan-500/25 print:hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3.5">
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold text-white tracking-wide uppercase flex items-center gap-2">
                <Radio className="w-4 h-4 text-cyan-400" />
                <span>A &amp; B. Incoming Patient Alerts &amp; Full Records Received</span>
              </h3>
              <p className="text-xs text-slate-400">
                Real-time pre-arrival tracking across Internet, Simulated Radio, and Encrypted QR channels.
              </p>
            </div>
            <span className="text-xs bg-cyan-500/15 text-cyan-300 font-bold tabular-nums px-2.5 py-0.5 rounded-full border border-cyan-500/30">
              {incomingEncounters.length} Encounter{incomingEncounters.length === 1 ? '' : 's'}
            </span>
          </div>

          {incomingEncounters.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400">
              No pre-arrival alerts or three-channel handovers received yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-200">
                <thead className="bg-white/[0.03] text-[10px] uppercase tracking-wider text-slate-400 border-b border-white/[0.08]">
                  <tr>
                    <th className="py-2.5 px-3">Patient Ref</th>
                    <th className="py-2.5 px-3">Encounter ID</th>
                    <th className="py-2.5 px-3">Priority / ETA</th>
                    <th className="py-2.5 px-3">Vitals</th>
                    <th className="py-2.5 px-3">Channel</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {incomingEncounters.map((enc) => (
                    <tr key={enc.encounterId} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 px-3 font-mono font-bold text-white">
                        {enc.patientRef}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-teal-300">
                        {enc.encounterId}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            enc.priority === 'CRITICAL'
                              ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                              : enc.priority === 'URGENT'
                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                              : 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                          }`}
                        >
                          {enc.priority}
                        </span>
                        {enc.eta && (
                          <span className="ml-1.5 text-[11px] text-slate-400">
                            ETA {enc.eta}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-300">
                        {enc.essentialVitals
                          ? [
                              enc.essentialVitals.bp ? `BP ${enc.essentialVitals.bp}` : '',
                              enc.essentialVitals.hr !== undefined
                                ? `HR ${enc.essentialVitals.hr}`
                                : '',
                              enc.essentialVitals.o2 !== undefined
                                ? `O2 ${enc.essentialVitals.o2}%`
                                : '',
                              enc.essentialVitals.gcs !== undefined
                                ? `GCS ${enc.essentialVitals.gcs}`
                                : '',
                            ]
                              .filter(Boolean)
                              .join(' · ') || '—'
                          : '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="uppercase text-[10px] font-bold px-2 py-0.5 rounded bg-white/[0.06] text-slate-200 border border-white/[0.1]">
                          {enc.receivedThrough === 'radio'
                            ? 'Simulated Radio'
                            : enc.receivedThrough === 'internet'
                            ? 'Internet'
                            : 'Encrypted QR'}
                        </span>
                        <div className="text-[10px] text-slate-500 mt-0.5 font-mono">
                          {new Date(enc.receivedAt).toLocaleTimeString()}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 space-y-1">
                        {(() => {
                          const alertStatusLabel =
                            enc.alertStatus ??
                            (enc.alertAcknowledged || enc.acknowledgedAt
                              ? 'Acknowledged'
                              : enc.alertReceived
                                ? 'Received'
                                : 'Pending');
                          const fullRecordStatusLabel =
                            enc.fullRecordStatus ??
                            (enc.fullRecordReceived || enc.fullRecordHandover
                              ? 'Received'
                              : enc.status === 'TRANSFER_FAILED'
                                ? 'Failed'
                                : 'Pending');
                          const acceptanceStatusLabel =
                            enc.hospitalAcceptanceStatus ??
                            (enc.reconciled
                              ? 'Reconciled'
                              : enc.hospitalAccepted
                                ? 'Accepted'
                                : enc.fullRecordHandover
                                  ? 'Under review'
                                  : 'Awaiting review');
                          return (
                            <>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                    enc.status === 'TRANSFER_FAILED' || fullRecordStatusLabel === 'Failed'
                                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                                      : enc.reconciled
                                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                      : 'bg-teal-500/15 text-teal-200 border-teal-500/30'
                                  }`}
                                >
                                  {enc.reconciled
                                    ? 'Reconciled'
                                    : enc.hospitalAccepted
                                    ? 'Accepted'
                                    : enc.fullRecordReceived || enc.fullRecordHandover
                                    ? 'Record: Received and verified'
                                    : fullRecordStatusLabel === 'Failed'
                                    ? 'Record: Could not be verified'
                                    : enc.alertAcknowledged || enc.acknowledgedAt
                                    ? 'Alert Acknowledged'
                                    : 'Record: Pending'}
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-300 space-y-0.5">
                                <div>
                                  Alert: <span className="font-semibold text-slate-100">{alertStatusLabel}</span> · Full Record:{' '}
                                  <span
                                    className={`font-semibold ${
                                      fullRecordStatusLabel === 'Failed'
                                        ? 'text-rose-300'
                                        : fullRecordStatusLabel === 'Received' ||
                                            fullRecordStatusLabel === 'Verified'
                                          ? 'text-emerald-300'
                                          : 'text-amber-300'
                                    }`}
                                  >
                                    {fullRecordStatusLabel}
                                  </span>
                                </div>
                                <div>
                                  Decryption:{' '}
                                  <span
                                    className={`font-semibold ${
                                      enc.decryptionVerified
                                        ? 'text-emerald-300'
                                        : fullRecordStatusLabel === 'Failed'
                                          ? 'text-rose-300'
                                          : 'text-slate-400'
                                    }`}
                                  >
                                    {enc.decryptionVerified
                                      ? 'Verified'
                                      : fullRecordStatusLabel === 'Failed'
                                        ? 'Failed'
                                        : 'Pending'}
                                  </span>{' '}
                                  · Acceptance:{' '}
                                  <span className="font-semibold text-slate-100">
                                    {acceptanceStatusLabel}
                                  </span>
                                </div>
                                {enc.decryptionError && (
                                  <div className="text-rose-300 font-semibold">
                                    {enc.decryptionError}
                                  </div>
                                )}
                                {!enc.fullRecordHandover && enc.receivedThrough === 'radio' && (
                                  <div className="text-amber-300 font-semibold">
                                    Incoming patient alert received — complete clinical record pending.
                                  </div>
                                )}
                              </div>
                            </>
                          );
                        })()}
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-1.5">
                        {!enc.acknowledgedAt && (
                          <button
                            id={`btn-ack-incoming-${enc.encounterId}`}
                            type="button"
                            onClick={async () => {
                              const actorLabel = `${DEFAULT_ED_ACTOR.displayName} · Trauma Bay 1`;
                              if (enc.channelsUsed.includes('internet')) {
                                await acknowledgeInternetHandover(enc.encounterId, actorLabel);
                              }
                              if (enc.channelsUsed.includes('radio')) {
                                await acknowledgeRadioAlertInED(enc.encounterId, actorLabel);
                              }
                              await acknowledgeIncomingEncounterInED(enc.encounterId, actorLabel);
                              await refreshRecords();
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/40 text-[11px] font-bold"
                          >
                            Acknowledge Alert
                          </button>
                        )}
                        {enc.fullRecordHandover && (
                          <button
                            id={`btn-review-incoming-${enc.encounterId}`}
                            type="button"
                            onClick={() => setSelectedIncomingDoc(enc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-500/20 hover:bg-teal-500/30 text-teal-200 border border-teal-400/40 text-[11px] font-bold"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Review Handover</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <DeviceAuthorizationNotice
            theme="dark"
            hasCredentialMismatch={incomingEncounters.some(
              (e) => e.fullRecordStatus === 'Failed' || Boolean(e.decryptionError)
            )}
          />
        </section>

        {/* REAL ACOUSTIC MODEM (GGWAVE) + SIMULATED LoRa TELEMETRY */}
        <section className="grid grid-cols-1 xl:grid-cols-2 gap-4 print:hidden">
          <AcousticHandoverPanel
            role="ed"
            theme="dark"
            onAlertReceivedInED={async () => {
              const updated = await getHospitalIncomingEncounters();
              setIncomingEncounters(updated);
              await refreshRecords();
            }}
          />
          <LoraTelemetrySimulatorPanel theme="dark" />
        </section>

        {/* Modal to Review & Accept Incoming Full Record Handover */}
        {selectedIncomingDoc && selectedIncomingDoc.fullRecordHandover && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-start justify-center p-3 sm:p-6 overflow-y-auto print:static print:bg-white print:p-0">
            <div className="w-full max-w-4xl bg-[#0B1120] border border-white/[0.14] rounded-2xl p-4 sm:p-5 space-y-3 my-4 print:border-0 print:p-0 print:bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.1] pb-2.5 print:hidden">
                <div className="text-xs font-semibold text-slate-300">
                  Pre-Arrival Handover ·{' '}
                  <span className="font-mono text-white">{selectedIncomingDoc.patientId}</span> (
                  {selectedIncomingDoc.encounterId})
                </div>
                <div className="flex items-center gap-2">
                  {selectedIncomingDoc.status !== 'RECONCILED' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const actorLabel = `${DEFAULT_ED_ACTOR.displayName} · Trauma Bay 1`;
                        const accepted = await acceptAndSaveHospitalRecord(
                          selectedIncomingDoc.fullRecordHandover!,
                          actorLabel
                        );
                        await acknowledgeInternetHandover(
                          selectedIncomingDoc.encounterId,
                          actorLabel
                        );
                        await notifyServerEDReconcile(selectedIncomingDoc.encounterId);
                        await upsertHospitalIncomingEncounter({
                          encounterId: selectedIncomingDoc.encounterId,
                          patientId: accepted.patientId,
                          receivedThrough: selectedIncomingDoc.receivedThrough,
                          status: 'RECONCILED',
                          fullRecordHandover: accepted,
                          auditEvent: 'ED_RECONCILED',
                          auditDetail: `Accepted & reconciled by ${actorLabel}`,
                        });
                        setSelectedIncomingDoc(null);
                        await refreshRecords();
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-emerald-400 to-teal-400 text-slate-950 text-xs font-black uppercase"
                    >
                      Accept &amp; Reconcile
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedIncomingDoc(null)}
                    className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-300"
                    aria-label="Close incoming record viewer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <HandoverDocumentView
                printableId="ed-scanned-patient-record"
                handover={selectedIncomingDoc.fullRecordHandover}
                hospitalName={
                  selectedIncomingDoc.fullRecordHandover.clinicalProfile.paramedicDetails
                    .hospitalDestination
                }
              />
            </div>
          </div>
        )}

        {/* DEDICATED SECTION: SCAN PATIENT QR (ED VIEW — SCAN ONLY) */}
        <EDQRScannerPanel
          actor={edActor}
          onScannedIntoHub={() => void refreshRecords()}
          onReconcileScannedHandover={handleReconcileScannedHandover}
        />

        {/* RECEIVED STRUCTURED HANDOVERS (ACCEPT & RECONCILE — NO QR GENERATION IN ED) */}
        {handovers.length > 0 && (
          <section
            id="ed-received-handovers-section"
            className="ed-panel rounded-3xl p-4 sm:p-7 space-y-4 select-text border border-white/[0.08] print:hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3.5">
              <div>
                <h3 className="font-display text-sm sm:text-base font-bold text-white tracking-wide uppercase">
                  RECEIVED STRUCTURED HANDOVERS
                </h3>
                <p className="text-xs text-slate-400">
                  Review incoming paramedic handovers and complete Accept &amp;
                  Reconcile.
                </p>
              </div>
              <span className="text-xs bg-teal-500/15 text-teal-300 font-bold tabular-nums px-2.5 py-0.5 rounded-full border border-teal-500/30">
                {handovers.length} Handover{handovers.length === 1 ? "" : "s"}
              </span>
            </div>

            <div className="space-y-3">
              {handovers.map((h) => {
                const isReconciled = h.edReconciled;
                return (
                  <div
                    key={h.handoverId}
                    className="bg-black/40 border border-white/[0.08] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold bg-white/[0.08] text-white px-2.5 py-0.5 rounded-full">
                          {h.patientId}
                        </span>
                        <span className="font-mono text-xs font-semibold text-teal-300">
                          {h.incidentId}
                        </span>
                        <span className="text-sm font-bold text-slate-100">
                          {displayOrUnknown(
                            h.clinicalProfile.identification.fullName,
                            h.clinicalProfile.identification
                              .identificationStatus === "Unidentified"
                              ? "Unknown (Unidentified)"
                              : "Unknown",
                          )}
                        </span>
                        {isReconciled ? (
                          <span className="text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 px-2.5 py-0.5 rounded-full">
                            ✓ {h.status}
                          </span>
                        ) : (
                          <span className="text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/35 px-2.5 py-0.5 rounded-full">
                            Pending ED Reconciliation
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                        <span>
                          Chief Complaint:{" "}
                          <strong className="text-slate-200">
                            {displayOrUnknown(
                              h.clinicalProfile.emergency.chiefComplaint,
                            )}
                          </strong>
                        </span>
                        <span>
                          Vitals:{" "}
                          <strong className="text-slate-200">
                            {h.clinicalProfile.vitals.length}
                          </strong>
                        </span>
                        <span>
                          Treatments:{" "}
                          <strong className="text-slate-200">
                            {h.verifiedRecords.length}
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!isReconciled && (
                        <button
                          id={`btn-reconcile-handover-${h.handoverId}`}
                          type="button"
                          onClick={async () => {
<<<<<<< HEAD
                            await reconcileHandoverRecord(
                              h.handoverId,
                              `${DEFAULT_ED_ACTOR.displayName} · Trauma Bay 1`,
=======
                            await acceptAndSaveHospitalRecord(
                              h,
                              `${DEFAULT_ED_ACTOR.displayName} · Trauma Bay 1`
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
                            );
                            await refreshRecords();
                          }}
                          className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-teal-400 to-emerald-400 text-slate-950 text-xs font-black uppercase tracking-wide min-h-[40px]"
                        >
                          Accept &amp; Reconcile
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* PERMANENT HOSPITAL ACCEPTED RECORDS ARCHIVE */}
        <section
          id="ed-permanent-records-section"
          className="ed-panel rounded-3xl p-4 sm:p-7 space-y-4 select-text border border-emerald-500/20 print:hidden"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.08] pb-3.5">
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold text-white tracking-wide uppercase flex items-center gap-2">
                <Archive className="w-4 h-4 text-emerald-400" />
                <span>F. Previously Accepted Patients (Permanent ED Archive)</span>
              </h3>
              <p className="text-xs text-slate-400">
                Retained indefinitely in local browser storage across refreshes and paramedic shift closures.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="ed-hospital-archive-search"
                  type="text"
                  value={hospitalSearch}
                  onChange={(e) => setHospitalSearch(e.target.value)}
                  placeholder="Search Patient ID, Name, Encounter..."
                  className="bg-[#06090F] border border-white/[0.12] rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-teal-400 min-w-[220px]"
                />
              </div>
              <span className="text-xs bg-emerald-500/15 text-emerald-300 font-bold tabular-nums px-2.5 py-1 rounded-full border border-emerald-500/30">
                {hospitalRecords.length} Stored
              </span>
            </div>
          </div>

          {(() => {
            const q = hospitalSearch.trim().toLowerCase();
            const filtered = q
              ? hospitalRecords.filter((rec) =>
                  [
                    rec.patientId,
                    rec.encounterId,
                    rec.patientName,
                    rec.chiefComplaint,
                    rec.handoverId,
                  ].some((v) => v && v.toLowerCase().includes(q))
                )
              : hospitalRecords;

            if (filtered.length === 0) {
              return (
                <div className="py-8 text-center text-xs text-slate-400">
                  {hospitalRecords.length === 0
                    ? 'No accepted hospital records yet. Scan or accept an incoming handover to store it permanently.'
                    : `No accepted records match "${hospitalSearch}".`}
                </div>
              );
            }

            return (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-200">
                  <thead className="bg-white/[0.03] text-[10px] uppercase tracking-wider text-slate-400 border-b border-white/[0.08]">
                    <tr>
                      <th className="py-2.5 px-3">Patient</th>
                      <th className="py-2.5 px-3">Encounter</th>
                      <th className="py-2.5 px-3">Chief Complaint</th>
                      <th className="py-2.5 px-3">Accepted By</th>
                      <th className="py-2.5 px-3">Accepted At</th>
                      <th className="py-2.5 px-3 text-right">Official Form</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {filtered.map((rec) => (
                      <tr key={rec.handoverId} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 px-3">
                          <div className="font-mono font-bold text-white">{rec.patientId}</div>
                          <div className="text-[11px] text-slate-400">
                            {rec.patientName || 'Unknown'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-teal-300">{rec.encounterId}</td>
                        <td className="py-2.5 px-3 text-slate-200">
                          {rec.chiefComplaint || 'Not recorded'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-300">{rec.acceptedBy}</td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400">
                          {new Date(rec.acceptedAt).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedHospitalDoc(rec)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-500/15 hover:bg-teal-500/25 text-teal-200 border border-teal-500/30 text-[11px] font-semibold"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View Form</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </section>

        {/* Modal to View/Print/Download Permanent Accepted Hospital Form */}
        {selectedHospitalDoc && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-start justify-center p-3 sm:p-6 overflow-y-auto print:static print:bg-white print:p-0">
            <div className="w-full max-w-4xl bg-[#0B1120] border border-white/[0.14] rounded-2xl p-4 sm:p-5 space-y-3 my-4 print:border-0 print:p-0 print:bg-white">
              <div className="flex items-center justify-between border-b border-white/[0.1] pb-2.5 print:hidden">
                <div className="text-xs font-semibold text-slate-300">
                  Permanent Hospital Record · <span className="font-mono text-white">{selectedHospitalDoc.patientId}</span> ({selectedHospitalDoc.encounterId})
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedHospitalDoc(null)}
                  className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-300"
                  aria-label="Close hospital record viewer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <HandoverDocumentView
                printableId="ed-scanned-patient-record"
                handover={selectedHospitalDoc.handover}
                hospitalName={selectedHospitalDoc.handover.clinicalProfile.paramedicDetails.hospitalDestination}
              />
            </div>
          </div>
        )}

        {/* INBOUND TREATMENT LOG */}
        <section className="ed-panel rounded-3xl p-4 sm:p-7 space-y-4 select-text print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3.5 select-text">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h3 className="font-display text-sm sm:text-base font-bold text-slate-100 tracking-tight select-text">
                  Inbound Treatment Log
                </h3>
                <span className="text-xs bg-teal-500/15 text-teal-300 font-bold tabular-nums px-2.5 py-0.5 rounded-full border border-teal-500/30">
                  {groupedLogs.length} Logged
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-400 mt-0.5 select-text">
                Prehospital medications and interventions reported by responding
                EMS crews.
              </p>
            </div>

            {exportableRecords.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  id="btn-copy-log"
                  type="button"
                  onClick={() => handleCopySummary(exportableRecords, "log")}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-200 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] rounded-lg border border-white/[0.1] transition-all flex items-center gap-1.5 min-h-[34px]"
                >
                  <Copy className="w-3.5 h-3.5 text-teal-400" />
                  <span>
                    {copiedId === "log" ? "Copied!" : "Copy Handover"}
                  </span>
                </button>
                <HandoverExportMenu
                  id="btn-export-log"
                  records={exportableRecords}
                  patients={patients}
                />
              </div>
            )}
          </div>

          {groupedLogs.length === 0 ? (
            <div className="text-center py-8 text-slate-500 text-xs select-text">
              No prehospital treatments recorded yet for this shift.
            </div>
          ) : (
            <div className="space-y-3 select-text">
              {groupedLogs.map((group) => {
                const primary = group.items[0];
                const isGroupReconciled = group.items.every((r) =>
                  Boolean(r.edReconciled ?? r.isReconciled)
                );
                const isSelected = selectedGroupKey === group.groupKey;
                const combinedDetails = Array.from(
                  new Set(
                    group.items
                      .map((r) => r.additionalDetails?.trim())
                      .filter((v): v is string => Boolean(v))
                  )
                ).join('; ');

                return (
                  <div
                    key={group.groupKey}
                    data-group-id={group.captureGroupId || group.groupKey}
                    className={`bg-black/40 border rounded-2xl p-4 sm:p-5 transition-all select-text ${
                      isSelected
                        ? "border-teal-400/60 ring-1 ring-teal-500/30 bg-teal-950/20"
                        : "border-white/[0.08] hover:border-white/[0.16]"
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 select-text">
                      <div className="flex items-start gap-3 select-text min-w-0 flex-1">
                        <div className="w-11 h-11 rounded-xl bg-teal-500/10 border border-teal-400/25 text-teal-300 flex items-center justify-center font-mono font-bold tabular-nums text-xs flex-shrink-0 select-text">
                          {formatTimeHHMM(primary.administeredAt)}
                        </div>
                        <div className="select-text min-w-0 flex-1">
                          {group.items.length === 1 ? (
                            <div className="flex items-center gap-2 flex-wrap select-text">
                              {(primary.patientLabel || primary.patientId) && (
                                <span className="text-[11px] font-bold bg-white/[0.06] text-slate-200 border border-white/[0.12] px-2 py-0.5 rounded-full select-text">
                                  {primary.patientLabel || primary.patientId}
                                </span>
                              )}
                              <span className="font-display text-base font-bold text-slate-100 select-text">
                                {formatInterventionDisplay(primary)}
                              </span>
                              {primary.isProcedure ? (
                                <span className="text-[11px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 px-2 py-0.5 rounded-full select-text">
                                  Procedure
                                </span>
                              ) : (
                                <>
                                  {primary.unit !== 'N/A' && (
                                    <span className="text-xs font-bold tabular-nums bg-sky-500/15 text-sky-300 border border-sky-500/30 px-2 py-0.5 rounded-full select-text">
                                      {primary.dose} {primary.unit}
                                    </span>
                                  )}
                                  {primary.route && primary.route !== 'N/A' && (
                                    <span className="text-xs font-semibold bg-violet-500/15 text-violet-300 border border-violet-500/30 px-2 py-0.5 rounded-full uppercase select-text">
                                      {primary.route}
                                    </span>
                                  )}
                                </>
                              )}
                              <span className="text-xs text-slate-400 capitalize select-text">
                                For <strong className="text-slate-200 select-text">{primary.reason}</strong>
                              </span>
<<<<<<< HEAD
                            ) : (
                              <>
                                {rec.unit !== "N/A" && (
                                  <span className="text-xs font-bold tabular-nums bg-sky-500/15 text-sky-300 border border-sky-500/30 px-2 py-0.5 rounded-full select-text">
                                    {rec.dose} {rec.unit}
                                  </span>
                                )}
                                {rec.route && rec.route !== "N/A" && (
                                  <span className="text-xs font-semibold bg-violet-500/15 text-violet-300 border border-violet-500/30 px-2 py-0.5 rounded-full uppercase select-text">
                                    {rec.route}
                                  </span>
                                )}
                              </>
                            )}
                            <span className="text-xs text-slate-400 capitalize select-text">
                              For{" "}
                              <strong className="text-slate-200 select-text">
                                {rec.reason}
                              </strong>
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 italic mt-1 font-sans line-clamp-1 select-text">
                            "{rec.rawText}"
=======
                            </div>
                          ) : (
                            <div className="space-y-1.5 select-text">
                              <div className="flex items-center gap-2 flex-wrap">
                                {(primary.patientLabel || primary.patientId) && (
                                  <span className="text-[11px] font-bold bg-white/[0.06] text-slate-200 border border-white/[0.12] px-2 py-0.5 rounded-full select-text">
                                    {primary.patientLabel || primary.patientId}
                                  </span>
                                )}
                                <span className="text-[11px] font-bold bg-teal-500/15 text-teal-300 border border-teal-500/30 px-2 py-0.5 rounded-full select-text">
                                  {group.items.length} Interventions
                                </span>
                              </div>
                              <div className="space-y-1.5 pl-2 border-l border-teal-500/30">
                                {group.items.map((itemRec) => (
                                  <div
                                    key={itemRec.id}
                                    className="flex items-center gap-2 flex-wrap select-text"
                                  >
                                    <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                                      {formatTimeHHMM(itemRec.administeredAt)}
                                    </span>
                                    <span className="font-display text-sm sm:text-base font-bold text-slate-100 select-text">
                                      {formatInterventionDisplay(itemRec)}
                                    </span>
                                    {itemRec.isProcedure ? (
                                      <span className="text-[11px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 px-2 py-0.5 rounded-full select-text">
                                        Procedure
                                      </span>
                                    ) : (
                                      <>
                                        {itemRec.unit !== 'N/A' && (
                                          <span className="text-xs font-bold tabular-nums bg-sky-500/15 text-sky-300 border border-sky-500/30 px-2 py-0.5 rounded-full select-text">
                                            {itemRec.dose} {itemRec.unit}
                                          </span>
                                        )}
                                        {itemRec.route && itemRec.route !== 'N/A' && (
                                          <span className="text-xs font-semibold bg-violet-500/15 text-violet-300 border border-violet-500/30 px-2 py-0.5 rounded-full uppercase select-text">
                                            {itemRec.route}
                                          </span>
                                        )}
                                      </>
                                    )}
                                    {itemRec.reason && itemRec.reason !== 'other medical' && (
                                      <span className="text-xs text-slate-400 capitalize select-text">
                                        For <strong className="text-slate-200 select-text">{itemRec.reason}</strong>
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          <p className="text-xs text-slate-400 italic mt-1.5 font-sans line-clamp-1 select-text">
                            "{primary.rawText}"
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
                          </p>
                          {combinedDetails && (
                            <p className="text-xs text-teal-300/90 mt-1 line-clamp-1 select-text">
                              Note: {combinedDetails}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center flex-wrap">
                        {isGroupReconciled ? (
                          <span className="text-[11px] text-slate-950 bg-gradient-to-r from-teal-400 to-emerald-400 px-2.5 py-0.5 rounded-full flex items-center gap-1 select-text font-bold animate-in fade-in shadow-sm">
                            ✓ ED Reconciled
                          </span>
                        ) : (
                          <>
                            <span className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-0.5 rounded-full flex items-center gap-1 select-text font-semibold">
                              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                              Logged
                            </span>
                            <button
                              id={`btn-reconcile-row-${group.groupKey}`}
                              onClick={() => handleReconcileLogGroup(group)}
                              className="px-2.5 py-1 text-[11px] font-bold text-slate-950 bg-gradient-to-r from-teal-400 to-emerald-400 hover:from-teal-300 hover:to-emerald-300 rounded-xl transition-all shadow-sm min-h-[30px]"
                            >
                              Accept & Reconcile
                            </button>
                          </>
                        )}
                        <button
                          onClick={() =>
<<<<<<< HEAD
                            setSelectedRecordForDetail(isSelected ? null : rec)
=======
                            setSelectedGroupKey(isSelected ? null : group.groupKey)
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
                          }
                          className="px-3 py-1 text-xs font-semibold text-slate-200 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] rounded-xl transition-all min-h-[34px]"
                        >
                          {isSelected ? "Close" : "Details"}
                        </button>
                      </div>
                    </div>

                    {/* Clean Clinical Details Drawer */}
                    {isSelected && (
                      <div className="mt-3.5 pt-3.5 border-t border-white/[0.08] text-xs space-y-2.5 select-text">
                        <div className="flex items-center justify-between text-slate-400 select-text">
                          <span className="font-semibold text-slate-300">
<<<<<<< HEAD
                            Handover Note Details
=======
                            {group.items.length > 1
                              ? `Handover Note Details (${group.items.length} Interventions)`
                              : 'Handover Note Details'}
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
                          </span>
                          <div className="flex items-center gap-3">
                            <button
                              onClick={() => handleCopySummary(group.items, group.groupKey)}
                              className="text-teal-300 hover:text-teal-200 hover:underline flex items-center gap-1 min-h-[28px]"
                            >
<<<<<<< HEAD
                              <Copy className="w-3 h-3" />{" "}
                              {copiedId === rec.id ? "Copied!" : "Copy"}
=======
                              <Copy className="w-3 h-3" />{' '}
                              {copiedId === group.groupKey ? 'Copied!' : 'Copy'}
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
                            </button>
                            <HandoverExportMenu
                              compact
                              id={`btn-export-row-${group.groupKey}`}
                              records={group.items}
                              patients={patients}
                            />
                          </div>
                        </div>
<<<<<<< HEAD
                        <div className="bg-[#04070D] p-3.5 rounded-xl border border-white/[0.07] grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-slate-300 select-text">
                          <div>
                            <span className="text-slate-500 block text-[11px]">
                              Crew Note
                            </span>
                            <span className="italic text-slate-100 select-text">
                              "{rec.rawText}"
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block text-[11px]">
                              Time Administered
                            </span>
                            <span className="text-slate-100 font-mono tabular-nums select-text">
                              {new Date(rec.administeredAt).toLocaleString()}
                            </span>
                          </div>
                          {rec.additionalDetails && (
                            <div className="sm:col-span-2 pt-1.5 border-t border-white/[0.06]">
                              <span className="text-teal-400 block text-[11px]">
                                Other Details / Patient Response
                              </span>
                              <span className="text-slate-100 select-text">
                                {rec.additionalDetails}
                              </span>
=======
                        <div className="bg-[#04070D] p-3.5 rounded-xl border border-white/[0.07] space-y-2.5 text-slate-300 select-text">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <span className="text-slate-500 block text-[11px]">Crew Note</span>
                              <span className="italic text-slate-100 select-text">
                                "{primary.rawText}"
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block text-[11px]">
                                Captured / Batch Timestamp
                              </span>
                              <span className="text-slate-100 font-mono tabular-nums select-text">
                                {new Date(primary.capturedAt || primary.administeredAt).toLocaleString()}
                              </span>
                            </div>
                          </div>

                          {group.items.length > 1 && (
                            <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                              <span className="text-slate-500 block text-[11px]">
                                Grouped Interventions
                              </span>
                              {group.items.map((itemRec) => (
                                <div
                                  key={itemRec.id}
                                  className="flex flex-wrap items-center justify-between gap-2 text-xs bg-white/[0.02] px-2.5 py-1.5 rounded-lg border border-white/[0.05]"
                                >
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono text-slate-400">
                                      [{formatTimeHHMM(itemRec.administeredAt)}]
                                    </span>
                                    <span className="font-semibold text-teal-300">
                                      {formatInterventionDisplay(itemRec)}
                                    </span>
                                    {itemRec.unit !== 'N/A' && (
                                      <span className="text-sky-300 font-mono">
                                        {itemRec.dose} {itemRec.unit}
                                      </span>
                                    )}
                                    {itemRec.route && itemRec.route !== 'N/A' && (
                                      <span className="text-violet-300 uppercase">
                                        {itemRec.route}
                                      </span>
                                    )}
                                    <span className="text-slate-400 capitalize">
                                      ({itemRec.reason})
                                    </span>
                                  </div>
                                  <span
                                    className={
                                      itemRec.edReconciled ?? itemRec.isReconciled
                                        ? 'text-emerald-300 font-semibold'
                                        : 'text-amber-300'
                                    }
                                  >
                                    {itemRec.edReconciled ?? itemRec.isReconciled
                                      ? 'ED Reconciled'
                                      : 'Pending'}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          {combinedDetails && (
                            <div className="pt-1.5 border-t border-white/[0.06]">
                              <span className="text-teal-400 block text-[11px]">
                                Other Details / Patient Response
                              </span>
                              <span className="text-slate-100 select-text">{combinedDetails}</span>
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
