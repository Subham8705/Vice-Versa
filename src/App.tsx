<<<<<<< HEAD
import { useState, useEffect, useCallback, useRef } from "react";
import { Mic, UserRoundCheck, ClipboardList } from "lucide-react";
import { Header } from "./components/Header";
import { Navigation, type TabType } from "./components/Navigation";
import { CaptureTab } from "./components/CaptureTab";
import { PatientClinicalInfoTab } from "./components/PatientClinicalInfoTab";
import { RunSheetTab } from "./components/RunSheetTab";
import { HospitalDashboard } from "./components/HospitalDashboard";
import { ScannedHandoverPage } from "./components/ScannedHandoverPage";
import { ensureBrandDbSeeded } from "./codebook/brandDb";

ensureBrandDbSeeded().catch((err) => {
  console.error("Failed to seed offline brand index:", err);
});

=======
import { useState, useEffect, useCallback, useRef } from 'react';
import { Plus, Clock, LogOut, AlertTriangle, RefreshCw } from 'lucide-react';
import { Header } from './components/Header';
import { Navigation, type TabType } from './components/Navigation';
import { CaptureTab, type SealedDictationBatch } from './components/CaptureTab';
import {
  ParamedicPatientInfoSection,
  ParamedicVitalsSection,
} from './components/ParamedicPatientSections';
import type {
  DraftPatientDetailsState,
  PatientDraftFieldKey,
} from './lib/patientSectionParser';
import { RunSheetTab } from './components/RunSheetTab';
import { HospitalDashboard } from './components/HospitalDashboard';
import { ScannedHandoverPage } from './components/ScannedHandoverPage';
import { SignInPage } from './components/SignInPage';
import { ThreeChannelTransferPanel } from './components/ThreeChannelTransferPanel';
import {
  fetchCurrentSession,
  refreshActiveSession,
  resolveAuthorizedRoute,
  signOutSession,
  type AuthenticatedUser,
} from './lib/authClient';
import { restoreInternetAndSync } from './lib/handoverManager';
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
import type {
  ConfirmedRecord,
  ViewMode,
  AmbulanceTelemetryEvent,
  ParamedicShift,
  PatientEncounter,
<<<<<<< HEAD
  UnifiedClinicalHandoverRecord,
} from "./lib/types";
=======
} from './lib/types';
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
import {
  createEncounterForPatient,
  createPatient,
  endShift,
  ensureActiveShift,
  ensureDefaultPatient,
  getAllPatients,
  getEntriesByPatient,
  getLatestHandoverForPatient,
  getPatientEntryCounts,
  setActivePatientId as persistActivePatientId,
<<<<<<< HEAD
} from "./lib/db";
import { subscribeToHospitalFeed } from "./lib/hospitalFeed";
import {
  buildFHIRMedicationAdministration,
  exportFHIRJson,
  formatRunSheetSummary,
} from "./lib/fhir";
import { initNERPipeline } from "./lib/ner";
=======
  startShift,
} from './lib/db';
import { subscribeToHospitalFeed } from './lib/hospitalFeed';
import {
  buildFHIRBundle,
  buildFHIRMedicationAdministration,
  exportFHIRJson,
  formatRunSheetSummary,
} from './lib/fhir';
import { sortRecordsByHLC } from './lib/hlc';
import { initNERPipeline } from './lib/ner';
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462

function parseScannedRouteFromLocation(): string {
  if (typeof window === "undefined") return "";
  const combined = `${window.location.pathname}${window.location.hash}`;
  if (
    combined.includes("/#/handover/") ||
    combined.includes("/#/emergency-record/") ||
    window.location.pathname.startsWith("/handover/") ||
    window.location.pathname.startsWith("/emergency-record/")
  ) {
    return combined;
  }
  return "";
}

export function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [authUser, setAuthUser] = useState<AuthenticatedUser | null>(null);
  const [needsReverification, setNeedsReverification] = useState(false);
  const [permissionBanner, setPermissionBanner] = useState<string | null>(null);

  const [scannedQrRoute, setScannedQrRoute] = useState<string>(() =>
    parseScannedRouteFromLocation(),
  );
  const [viewMode, setViewMode] = useState<ViewMode>("paramedic");
  const [activeTab, setActiveTab] = useState<TabType>("capture");
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [sidebarToast, setSidebarToast] = useState<string | null>(null);
  const [patients, setPatients] = useState<PatientEncounter[]>([]);
<<<<<<< HEAD
  const [activePatientId, setActivePatientId] = useState<string>("PAT-001");
  const [patientEntryCounts, setPatientEntryCounts] = useState<
    Record<string, number>
  >({});
=======
  const [activePatientId, setActivePatientId] = useState<string>('');
  const [activeShift, setActiveShift] = useState<ParamedicShift | null>(null);
  const [showEndShiftModal, setShowEndShiftModal] = useState(false);
  const [isEndingShift, setIsEndingShift] = useState(false);
  const [patientEntryCounts, setPatientEntryCounts] = useState<Record<string, number>>({});
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
  const [records, setRecords] = useState<ConfirmedRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [pendingPatientDraft, setPendingPatientDraft] =
    useState<DraftPatientDetailsState | null>(null);

  const handleUpdatePendingPatientDraft = useCallback(
    (patch: Partial<DraftPatientDetailsState>, touchField?: PatientDraftFieldKey) => {
      setPendingPatientDraft((prev) => {
        if (!prev) return prev;
        const nextTouched = touchField
          ? Array.from(new Set([...prev.touchedFields, touchField]))
          : prev.touchedFields;
        return {
          ...prev,
          ...patch,
          touchedFields: nextTouched,
          unclearReason: touchField ? null : prev.unclearReason,
        };
      });
    },
    []
  );

  const activePatientIdRef = useRef(activePatientId);
  const loadSeqRef = useRef(0);
  useEffect(() => {
    activePatientIdRef.current = activePatientId;
  }, [activePatientId]);

  // Hospital ED View incoming alert state: strictly empty on initial mount
  const [incomingAlert, setIncomingAlert] =
    useState<AmbulanceTelemetryEvent | null>(null);
  const [hasUnreadAlert, setHasUnreadAlert] = useState(false);

  // Load persisted patients and active patient's HLC-ordered entries from Dexie IndexedDB
  const loadRecords = useCallback(async (overridePatientId?: string) => {
    const seq = ++loadSeqRef.current;
    try {
      const [shift, defaultOrSaved] = await Promise.all([
        ensureActiveShift(),
        ensureDefaultPatient(),
      ]);
      const targetId = overridePatientId || defaultOrSaved.id;
      const [allPatients, counts, patientEntries] = await Promise.all([
        getAllPatients(),
        getPatientEntryCounts(),
        getEntriesByPatient(targetId),
      ]);

      // Ignore stale async responses if a newer patient switch happened in flight
      if (seq !== loadSeqRef.current) return;

      setActiveShift(shift);
      setPatients(allPatients);
      setActivePatientId(targetId);
      setPatientEntryCounts(counts);
      setRecords(patientEntries);
    } catch (err) {
      console.error("Failed to load records from IndexedDB:", err);
    } finally {
      if (seq === loadSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  // Quietly preload GLiNER ONNX Web Worker on app startup without blocking user interaction
  useEffect(() => {
    void initNERPipeline();
  }, []);

  // Subscribe to real-time hospital feed for live telemetry (cross-tab broadcasts)
  useEffect(() => {
    const unsub = subscribeToHospitalFeed((event) => {
      setIncomingAlert(event);
      setHasUnreadAlert(true);
      loadRecords(activePatientIdRef.current);
    });

    return () => unsub();
  }, [loadRecords]);

  // Check authenticated session on mount & enforce role-based route protection
  useEffect(() => {
    let active = true;
    fetchCurrentSession()
      .then((snap) => {
        if (!active) return;
        setAuthUser(snap.user);
        setNeedsReverification(snap.needsReverification);
        if (snap.user) {
          const check = resolveAuthorizedRoute(
            snap.user.role,
            typeof window !== 'undefined' ? window.location.hash : ''
          );
          setViewMode(check.authorizedView);
          if (check.permissionDeniedMessage) {
            setPermissionBanner(check.permissionDeniedMessage);
          }
          if (typeof window !== 'undefined' && !window.location.hash.startsWith('#/handover')) {
            window.location.hash = check.redirectHash;
          }
        }
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Enforce role-based route protection on hashchange
  useEffect(() => {
    if (!authUser) return;
    const onHashGuard = () => {
      if (window.location.hash.startsWith('#/handover/') || window.location.hash.startsWith('#/emergency-record/')) {
        if (authUser.role !== 'ED') {
          setPermissionBanner('Access denied: QR clinical record review requires an ED account.');
          window.location.hash = '#/paramedic';
          setViewMode('paramedic');
        }
        return;
      }
      const check = resolveAuthorizedRoute(authUser.role, window.location.hash);
      setViewMode(check.authorizedView);
      if (check.permissionDeniedMessage) {
        setPermissionBanner(check.permissionDeniedMessage);
        window.location.hash = check.redirectHash;
      }
    };
    window.addEventListener('hashchange', onHashGuard);
    return () => window.removeEventListener('hashchange', onHashGuard);
  }, [authUser]);

  // Sliding session renewal & re-verification when coming back online
  useEffect(() => {
    if (!authUser) return;
    const interval = setInterval(() => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      void refreshActiveSession().then((snap) => {
        if (!snap.user) {
          setAuthUser(null);
          setNeedsReverification(false);
        } else {
          setAuthUser(snap.user);
          setNeedsReverification(snap.needsReverification);
        }
      });
    }, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [authUser]);

  // Listen to browser online event to automatically upload queued Internet handovers and re-verify session
  useEffect(() => {
    const handleOnline = () => {
      void refreshActiveSession().then((snap) => {
        if (!snap.user) {
          setAuthUser(null);
          setNeedsReverification(false);
        } else {
          setAuthUser(snap.user);
          setNeedsReverification(snap.needsReverification);
        }
      });
      void restoreInternetAndSync({ force: true }).then((count) => {
        if (count > 0) {
          setSidebarToast(`Internet restored — synced ${count} queued handover(s)`);
          setTimeout(() => setSidebarToast(null), 3000);
          void loadRecords(activePatientIdRef.current);
        }
      });
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [loadRecords]);

  // Listen to hash / popstate changes so scanned QR URLs open the Handover Record directly
  useEffect(() => {
    const syncRoute = () => {
      setScannedQrRoute(parseScannedRouteFromLocation());
    };
    window.addEventListener("hashchange", syncRoute);
    window.addEventListener("popstate", syncRoute);
    return () => {
      window.removeEventListener("hashchange", syncRoute);
      window.removeEventListener("popstate", syncRoute);
    };
  }, []);

  // Manage dark mode class on document.body for Hospital ED View (authenticated ED only)
  useEffect(() => {
<<<<<<< HEAD
    if (viewMode === "hospital") {
      document.body.classList.add("ed-dark-mode");
=======
    if (authUser?.role === 'ED') {
      document.body.classList.add('ed-dark-mode');
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
      setHasUnreadAlert(false);
    } else {
      document.body.classList.remove("ed-dark-mode");
    }

    return () => {
      document.body.classList.remove("ed-dark-mode");
    };
  }, [authUser?.role]);

  // When a dictation batch (1 or more interventions) is confirmed in Paramedic View:
  const handleBatchSealed = async (batch: SealedDictationBatch) => {
    const pid =
      batch.records[0]?.patientId || batch.handover?.patientId || activePatientIdRef.current;
    loadRecords(pid);
<<<<<<< HEAD
    const handoverRecord = await getLatestHandoverForPatient(pid);
    const fhirJson =
      sealedRecord.fhirResource ||
      buildFHIRMedicationAdministration(sealedRecord);
    const telemetryEvent: AmbulanceTelemetryEvent = {
      id:
        sealedRecord.eventId ||
        `telemetry-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
=======
    const orderedBatch = sortRecordsByHLC(batch.records, 'asc');
    const primaryRecord = orderedBatch[0];
    if (!primaryRecord) return;
    const handoverRecord = batch.handover || (await getLatestHandoverForPatient(pid));
    const fhirJson =
      orderedBatch.length > 1
        ? buildFHIRBundle(orderedBatch)
        : primaryRecord.fhirResource || buildFHIRMedicationAdministration(primaryRecord);
    const telemetryEvent: AmbulanceTelemetryEvent = {
      id: batch.captureGroupId,
      captureGroupId: batch.captureGroupId,
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
      timestamp: Date.now(),
      record: primaryRecord,
      records: orderedBatch,
      fhirJson,
      receivedAt: new Date().toISOString(),
      handoverRecord,
    };
    setIncomingAlert(telemetryEvent);
    setHasUnreadAlert(true);
  };

  // When user clicks "Accept & Reconcile" in Hospital ED View:
  const handleAcknowledgeAlert = () => {
    setIncomingAlert(null);
    setHasUnreadAlert(false);
    loadRecords(activePatientIdRef.current);
  };

  const handleSelectPatient = async (patientId: string) => {
    setPendingPatientDraft(null);
    await persistActivePatientId(patientId);
    await loadRecords(patientId);
  };

  const handleCreatePatient = async () => {
    setPendingPatientDraft(null);
    const newPatient = await createPatient();
<<<<<<< HEAD
    setActiveTab("capture");
=======
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
    await loadRecords(newPatient.id);
    setSidebarToast(`Created ${newPatient.id} (${newPatient.encounterId})`);
    setTimeout(() => setSidebarToast(null), 2600);
  };

  const handleCreateEncounter = async () => {
    if (!activePatient) return;
    const updated = await createEncounterForPatient(activePatient.id);
    await loadRecords(updated.id);
    setSidebarToast(`Started new encounter ${updated.encounterId} for ${updated.id}`);
    setTimeout(() => setSidebarToast(null), 2600);
  };

  const handleStartNewShift = async () => {
    const freshShift = await startShift();
    const freshPatient = await createPatient();
    setActiveShift(freshShift);
    await loadRecords(freshPatient.id);
    setSidebarToast(`Started ${freshShift.shiftId}`);
    setTimeout(() => setSidebarToast(null), 3000);
  };

  const handleConfirmEndShift = async () => {
    if (!activeShift) return;
    setIsEndingShift(true);
    try {
      const summary = await endShift(activeShift.shiftId);
      setShowEndShiftModal(false);
      const freshShift = await startShift();
      const freshPatient = await createPatient();
      setActiveShift(freshShift);
      await loadRecords(freshPatient.id);
      setSidebarToast(
        `Closed ${summary.closedShift?.shiftId ?? 'shift'} (${summary.clearedPatientCount} shift charts cleared; ${summary.preservedHospitalCount} ED records preserved).`
      );
      setTimeout(() => setSidebarToast(null), 4500);
    } finally {
      setIsEndingShift(false);
    }
  };

  const scrollToWorkspaceSection = (tab: TabType) => {
    setActiveTab(tab);
    const idMap: Record<TabType, string> = {
      capture: 'section-voice-capture',
      clinical: 'section-patient-info',
      runsheet: 'section-verified-runsheet',
    };
    const el = typeof document !== 'undefined' ? document.getElementById(idMap[tab]) : null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleSelectViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    setIsSidebarOpen(false);
    setScannedQrRoute("");
    if (
      typeof window !== "undefined" &&
      (window.location.hash.startsWith("#/handover") ||
        window.location.hash.startsWith("#/emergency-record"))
    ) {
      window.history.replaceState(null, "", window.location.pathname || "/");
    }
  };

  const handleExportRunSheet = () => {
    if (records.length === 0) return;
    exportFHIRJson(records);
  };

  const handleCopyRunSheet = async () => {
    if (records.length === 0) return;
    try {
      await navigator.clipboard.writeText(formatRunSheetSummary(records));
      setSidebarToast("Handover summary copied to clipboard");
      setTimeout(() => setSidebarToast(null), 2600);
    } catch (err) {
      console.error("Clipboard copy failed:", err);
    }
  };

<<<<<<< HEAD
  const activePatient =
    patients.find((p) => p.id === activePatientId) || patients[0] || null;
  const isHospital = viewMode === "hospital";
=======
  const handleLogout = async () => {
    await signOutSession();
    setAuthUser(null);
    setNeedsReverification(false);
    setPermissionBanner(null);
    if (typeof window !== 'undefined') {
      window.location.hash = '';
    }
  };

  const activePatient = patients.find((p) => p.id === activePatientId) || patients[0] || null;
  const isHospital = authUser?.role === 'ED';

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center text-slate-600">
        <div className="w-8 h-8 border-2 border-teal-600 border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-xs font-semibold">Verifying session...</p>
      </div>
    );
  }

  if (!authUser) {
    return (
      <SignInPage
        onSignedIn={(user, _session, notice) => {
          setAuthUser(user);
          setNeedsReverification(false);
          const targetView: ViewMode = user.role === 'ED' ? 'hospital' : 'paramedic';
          setViewMode(targetView);
          if (typeof window !== 'undefined') {
            window.location.hash = user.role === 'ED' ? '#/ed' : '#/paramedic';
          }
          if (notice) {
            setPermissionBanner(notice);
          }
        }}
      />
    );
  }
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462

  if (scannedQrRoute) {
    if (authUser.role !== 'ED') {
      return (
        <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white border border-rose-200 rounded-2xl p-6 space-y-3 text-center">
            <AlertTriangle className="w-8 h-8 text-rose-600 mx-auto" />
            <h2 className="text-base font-bold text-slate-900">Access Denied</h2>
            <p className="text-xs text-slate-600">
              Scanning and opening ED handover links requires an Emergency Department account.
            </p>
            <button
              type="button"
              onClick={() => handleSelectViewMode('paramedic')}
              className="px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-bold"
            >
              Return to Paramedic Workspace
            </button>
          </div>
        </div>
      );
    }
    return (
      <ScannedHandoverPage
        scanInput={scannedQrRoute}
        onReturnToApp={() => handleSelectViewMode("hospital")}
      />
    );
  }

  return (
    <div
      className={`min-h-screen flex flex-col font-sans transition-colors duration-300 ${
        isHospital
          ? "bg-[#06090F] text-slate-100 telemetry-grid selection:bg-teal-900/80 selection:text-teal-100"
          : "clinical-canvas text-slate-900 selection:bg-teal-100 selection:text-teal-950"
      }`}
    >
      {/* Top Header with Authenticated User, Role Badge & Logout */}
      <Header
        viewMode={isHospital ? 'hospital' : 'paramedic'}
        authenticatedUser={authUser}
        needsReverification={needsReverification}
        onLogout={() => void handleLogout()}
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={isHospital ? undefined : () => setIsSidebarOpen((prev) => !prev)}
      />

      {permissionBanner && (
        <div
          id="route-permission-banner"
          role="alert"
          className="bg-rose-600 text-white text-xs font-semibold px-4 py-2 flex items-center justify-between gap-2 print:hidden"
        >
          <span>{permissionBanner}</span>
          <button
            type="button"
            onClick={() => setPermissionBanner(null)}
            className="underline text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}

      {sidebarToast && (
        <div className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-xl border border-slate-700 animate-fade-in">
          {sidebarToast}
        </div>
      )}

      {/* Main Container */}
      {isHospital ? (
        /* HOSPITAL ED CLINICAL MONITOR VIEW */
        <main className="flex-1 w-full">
          <HospitalDashboard
<<<<<<< HEAD
            onSwitchToParamedic={() => handleSelectViewMode("paramedic")}
=======
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
            incomingAlert={incomingAlert}
            onAcknowledgeAlert={handleAcknowledgeAlert}
            authenticatedUser={authUser}
          />
        </main>
      ) : (
        /* PARAMEDIC PREHOSPITAL FIELD VIEW (Full-Width Workspace) */
        <div className="flex-1 flex flex-col w-full">
          {/* Collapsible Slide-Over Drawer + Mobile Bottom Dock */}
          <Navigation
            activeTab={activeTab}
            onSelectTab={scrollToWorkspaceSection}
            recordCount={records.length}
            viewMode={viewMode}
            onSelectViewMode={handleSelectViewMode}
            hasIncomingAlert={hasUnreadAlert}
            isOpen={isSidebarOpen}
            onClose={() => setIsSidebarOpen(false)}
            onExportRunSheet={handleExportRunSheet}
            onCopyRunSheet={handleCopyRunSheet}
            patients={patients}
            activePatientId={activePatientId}
            patientEntryCounts={patientEntryCounts}
            onSelectPatient={handleSelectPatient}
            onCreatePatient={handleCreatePatient}
          />

<<<<<<< HEAD
          {/* Compact Desktop & Tablet Quick Workflow Tabs */}
          <div className="px-3 sm:px-6 lg:px-8 pt-3 w-full max-w-[1440px] mx-auto">
            <div className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-2xl bg-white/80 border border-slate-200/90 shadow-sm">
              <button
                id="quick-tab-capture"
                type="button"
                onClick={() => setActiveTab("capture")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all min-h-[38px] ${
                  activeTab === "capture"
                    ? "bg-teal-600 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                }`}
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Voice &amp; Med Capture</span>
              </button>

              <button
                id="quick-tab-clinical"
                type="button"
                onClick={() => setActiveTab("clinical")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all min-h-[38px] ${
                  activeTab === "clinical"
                    ? "bg-teal-600 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                }`}
              >
                <UserRoundCheck className="w-3.5 h-3.5" />
                <span>Patient Clinical Info &amp; Handover</span>
              </button>

              <button
                id="quick-tab-runsheet"
                type="button"
                onClick={() => setActiveTab("runsheet")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all min-h-[38px] ${
                  activeTab === "runsheet"
                    ? "bg-teal-600 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>Verified Run-Sheet ({records.length})</span>
              </button>
=======
          {/* Compact Paramedic Shift & Patient Control Bar */}
          <div className="px-3 sm:px-6 lg:px-8 pt-3 w-full max-w-[1440px] mx-auto space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white border border-slate-200 rounded-xl px-3.5 py-2 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                {activeShift && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold border border-slate-200">
                    <Clock className="w-3.5 h-3.5 text-teal-600" />
                    <span className="font-mono">{activeShift.shiftId}</span>
                    <span className="text-slate-400">·</span>
                    <span>
                      Started{' '}
                      {new Date(activeShift.startedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </span>
                )}

                <div className="flex items-center gap-1.5">
                  <label htmlFor="paramedic-patient-select" className="sr-only">
                    Active Patient
                  </label>
                  <select
                    id="paramedic-patient-select"
                    value={activePatientId}
                    onChange={(e) => void handleSelectPatient(e.target.value)}
                    className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  >
                    {patients.map((pt) => (
                      <option key={pt.id} value={pt.id}>
                        {pt.id} · {pt.label} ({pt.encounterId})
                      </option>
                    ))}
                  </select>

                  <button
                    id="btn-bar-new-patient"
                    type="button"
                    onClick={() => void handleCreatePatient()}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Patient</span>
                  </button>

                  {activePatient && (
                    <button
                      id="btn-bar-new-encounter"
                      type="button"
                      onClick={() => void handleCreateEncounter()}
                      title="Start another encounter for the selected patient"
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 text-xs font-semibold transition-colors"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>New Encounter</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {activeShift ? (
                  <button
                    id="btn-end-shift"
                    type="button"
                    onClick={() => setShowEndShiftModal(true)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>End Shift</span>
                  </button>
                ) : (
                  <button
                    id="btn-start-shift"
                    type="button"
                    onClick={() => void handleStartNewShift()}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold transition-colors"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Start Shift</span>
                  </button>
                )}
              </div>
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
            </div>
          </div>

          {/* Unified Top-to-Bottom A–E Paramedic Workspace */}
          <main className="flex-1 px-3 sm:px-6 lg:px-8 py-4 sm:py-5 w-full max-w-[1320px] mx-auto space-y-5 pb-24 md:pb-10">
            {isLoading ? (
              <div className="flex flex-col items-center justify-center py-24 text-slate-500">
                <div className="w-8 h-8 border-2 border-teal-600 border-t-transparent rounded-full animate-spin mb-3" />
                <p className="text-xs font-semibold tracking-wide text-slate-600">
                  Opening patient chart...
                </p>
              </div>
<<<<<<< HEAD
            ) : activeTab === "capture" ? (
              <CaptureTab
                key={activePatientId}
                activePatient={activePatient}
                onRecordSealed={handleRecordSealed}
                onNavigateToHospital={() => handleSelectViewMode("hospital")}
                onNavigateToRunSheet={() => setActiveTab("runsheet")}
                onNavigateToClinicalInfo={() => setActiveTab("clinical")}
                recordCount={records.length}
              />
            ) : activeTab === "clinical" ? (
              <PatientClinicalInfoTab
                key={`clinical-${activePatientId}`}
                activePatient={activePatient}
                records={records}
                onGoToCapture={() => setActiveTab("capture")}
                onNavigateToHospital={() => handleSelectViewMode("hospital")}
                onHandoverSubmitted={handleHandoverSubmitted}
                onProfileUpdated={() => loadRecords(activePatientId)}
              />
            ) : (
              <RunSheetTab
                activePatient={activePatient}
                records={records}
                onRefreshRecords={() => loadRecords(activePatientId)}
                onGoToCapture={() => setActiveTab("capture")}
                onGoToClinicalInfo={() => setActiveTab("clinical")}
              />
=======
            ) : (
              <>
                {/* A. Patient Information */}
                <section id="section-patient-info" className="scroll-mt-20">
                  <ParamedicPatientInfoSection
                    key={`pat-info-${activePatient?.id ?? 'none'}-${activePatient?.encounterId ?? 'none'}`}
                    activePatient={activePatient}
                    pendingPatientDraft={pendingPatientDraft}
                    onUpdatePendingPatientDraft={handleUpdatePendingPatientDraft}
                    onProfileUpdated={() => loadRecords(activePatientId)}
                  />
                </section>

                {/* B. Clinical Documentation (Voice, MedASR, Treatment Notes, AI Extraction) */}
                <section id="section-voice-capture" className="scroll-mt-20 space-y-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 px-1">
                    B. Clinical Documentation (Voice &amp; AI Extraction)
                  </h2>
                  <CaptureTab
                    key={`capture-${activePatient?.id ?? 'none'}-${activePatient?.encounterId ?? 'none'}`}
                    activePatient={activePatient}
                    pendingPatientDraft={pendingPatientDraft}
                    onPendingPatientDraftChange={setPendingPatientDraft}
                    onBatchSealed={handleBatchSealed}
                    onNavigateToHospital={() => handleSelectViewMode('hospital')}
                    onNavigateToRunSheet={() => scrollToWorkspaceSection('runsheet')}
                    onNavigateToClinicalInfo={() => scrollToWorkspaceSection('clinical')}
                    recordCount={records.length}
                    embeddedUnifiedMode={true}
                  />
                </section>

                {/* C. Vitals */}
                <section id="section-vitals" className="scroll-mt-20">
                  <ParamedicVitalsSection
                    key={`vitals-${activePatient?.id ?? 'none'}-${activePatient?.encounterId ?? 'none'}`}
                    activePatient={activePatient}
                    onVitalsUpdated={() => loadRecords(activePatientId)}
                  />
                </section>

                {/* D. Verified Treatment */}
                <section id="section-verified-runsheet" className="scroll-mt-20 space-y-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 px-1">
                    D. Verified Treatment ({records.length})
                  </h2>
                  <RunSheetTab
                    key={`runsheet-${activePatient?.id ?? 'none'}-${activePatient?.encounterId ?? 'none'}`}
                    activePatient={activePatient}
                    records={records}
                    onRefreshRecords={() => loadRecords(activePatientId)}
                    onGoToCapture={() => scrollToWorkspaceSection('capture')}
                    onGoToClinicalInfo={() => scrollToWorkspaceSection('clinical')}
                  />
                </section>

                {/* E. Handover (Internet, Simulated Radio, Encrypted QR) */}
                <section id="section-three-channel-transfer" className="scroll-mt-20 space-y-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 px-1">
                    E. Handover &amp; Transfer Status
                  </h2>
                  <ThreeChannelTransferPanel
                    activePatient={activePatient}
                    onHandoverDispatched={() => {
                      setHasUnreadAlert(true);
                      void loadRecords(activePatientId);
                    }}
                  />
                </section>
              </>
>>>>>>> 8867beeadd7ed09ee5e9091c5a59a4a0ecc4c462
            )}
          </main>

          {/* End Shift Confirmation Modal */}
          {showEndShiftModal && (
            <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      End Paramedic Shift?
                    </h3>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Ending shift <strong className="font-mono">{activeShift?.shiftId}</strong> closes all active shift patient charts on this paramedic device and starts a clean shift. Records already accepted by the Emergency Department remain permanently preserved in Hospital Accepted Records.
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={isEndingShift}
                    onClick={() => setShowEndShiftModal(false)}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    id="btn-confirm-end-shift"
                    type="button"
                    disabled={isEndingShift}
                    onClick={() => void handleConfirmEndShift()}
                    className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                  >
                    {isEndingShift ? 'Closing Shift...' : 'Confirm End Shift'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default App;
