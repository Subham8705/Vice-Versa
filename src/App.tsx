import { useState, useEffect, useCallback, useRef } from 'react';
import { ChevronDown, ChevronUp, Plus, Clock, LogOut, AlertTriangle, RefreshCw } from 'lucide-react';
import { Header } from './components/Header';
import { Navigation, type TabType } from './components/Navigation';
import { CaptureTab } from './components/CaptureTab';
import { PatientClinicalInfoTab } from './components/PatientClinicalInfoTab';
import { RunSheetTab } from './components/RunSheetTab';
import { HospitalDashboard } from './components/HospitalDashboard';
import { ScannedHandoverPage } from './components/ScannedHandoverPage';
import type {
  ConfirmedRecord,
  ViewMode,
  AmbulanceTelemetryEvent,
  ParamedicShift,
  PatientEncounter,
  UnifiedClinicalHandoverRecord,
} from './lib/types';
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
  startShift,
} from './lib/db';
import { subscribeToHospitalFeed } from './lib/hospitalFeed';
import { buildFHIRMedicationAdministration, exportFHIRJson, formatRunSheetSummary } from './lib/fhir';
import { initNERPipeline } from './lib/ner';

function parseScannedRouteFromLocation(): string {
  if (typeof window === 'undefined') return '';
  const combined = `${window.location.pathname}${window.location.hash}`;
  if (
    combined.includes('/#/handover/') ||
    combined.includes('/#/emergency-record/') ||
    window.location.pathname.startsWith('/handover/') ||
    window.location.pathname.startsWith('/emergency-record/')
  ) {
    return combined;
  }
  return '';
}

export function App() {
  const [scannedQrRoute, setScannedQrRoute] = useState<string>(() =>
    parseScannedRouteFromLocation()
  );
  const [viewMode, setViewMode] = useState<ViewMode>('paramedic');
  const [activeTab, setActiveTab] = useState<TabType>('capture');
  const [showClinicalSection, setShowClinicalSection] = useState(true);
  const [showRunSheetSection, setShowRunSheetSection] = useState(true);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [sidebarToast, setSidebarToast] = useState<string | null>(null);
  const [patients, setPatients] = useState<PatientEncounter[]>([]);
  const [activePatientId, setActivePatientId] = useState<string>('');
  const [activeShift, setActiveShift] = useState<ParamedicShift | null>(null);
  const [showEndShiftModal, setShowEndShiftModal] = useState(false);
  const [isEndingShift, setIsEndingShift] = useState(false);
  const [patientEntryCounts, setPatientEntryCounts] = useState<Record<string, number>>({});
  const [records, setRecords] = useState<ConfirmedRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const activePatientIdRef = useRef(activePatientId);
  const loadSeqRef = useRef(0);
  useEffect(() => {
    activePatientIdRef.current = activePatientId;
  }, [activePatientId]);

  // Hospital ED View incoming alert state: strictly empty on initial mount
  const [incomingAlert, setIncomingAlert] = useState<AmbulanceTelemetryEvent | null>(null);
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
      console.error('Failed to load records from IndexedDB:', err);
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

  // Listen to hash / popstate changes so scanned QR URLs open the Handover Record directly
  useEffect(() => {
    const syncRoute = () => {
      setScannedQrRoute(parseScannedRouteFromLocation());
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  // Manage dark mode class on document.body for Hospital ED View
  useEffect(() => {
    if (viewMode === 'hospital') {
      document.body.classList.add('ed-dark-mode');
      setHasUnreadAlert(false);
    } else {
      document.body.classList.remove('ed-dark-mode');
    }

    return () => {
      document.body.classList.remove('ed-dark-mode');
    };
  }, [viewMode]);

  // When a record is confirmed in Paramedic View:
  const handleRecordSealed = async (sealedRecord: ConfirmedRecord) => {
    const pid = sealedRecord.patientId || activePatientIdRef.current;
    loadRecords(pid);
    const handoverRecord = await getLatestHandoverForPatient(pid);
    const fhirJson = sealedRecord.fhirResource || buildFHIRMedicationAdministration(sealedRecord);
    const telemetryEvent: AmbulanceTelemetryEvent = {
      id: sealedRecord.eventId || `telemetry-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      timestamp: Date.now(),
      record: sealedRecord,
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
    await persistActivePatientId(patientId);
    await loadRecords(patientId);
  };

  const handleCreatePatient = async () => {
    const newPatient = await createPatient();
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
    if (tab === 'clinical') setShowClinicalSection(true);
    if (tab === 'runsheet') setShowRunSheetSection(true);
    const idMap: Record<TabType, string> = {
      capture: 'section-voice-capture',
      clinical: 'section-patient-clinical-info',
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
    setScannedQrRoute('');
    if (typeof window !== 'undefined' && (window.location.hash.startsWith('#/handover') || window.location.hash.startsWith('#/emergency-record'))) {
      window.history.replaceState(null, '', window.location.pathname || '/');
    }
  };

  const handleHandoverSubmitted = (handover: UnifiedClinicalHandoverRecord) => {
    void loadRecords(handover.patientId);
    setHasUnreadAlert(true);
    setSidebarToast(`Clinical handover ${handover.handoverId} submitted to ED`);
    setTimeout(() => setSidebarToast(null), 3000);
  };

  const handleExportRunSheet = () => {
    if (records.length === 0) return;
    exportFHIRJson(records);
  };

  const handleCopyRunSheet = async () => {
    if (records.length === 0) return;
    try {
      await navigator.clipboard.writeText(formatRunSheetSummary(records));
      setSidebarToast('Handover summary copied to clipboard');
      setTimeout(() => setSidebarToast(null), 2600);
    } catch (err) {
      console.error('Clipboard copy failed:', err);
    }
  };

  const activePatient = patients.find((p) => p.id === activePatientId) || patients[0] || null;
  const isHospital = viewMode === 'hospital';

  if (scannedQrRoute) {
    return (
      <ScannedHandoverPage
        scanInput={scannedQrRoute}
        onReturnToApp={() => handleSelectViewMode('hospital')}
      />
    );
  }

  return (
    <div
      className={`min-h-screen flex flex-col font-sans transition-colors duration-300 ${
        isHospital
          ? 'bg-[#06090F] text-slate-100 telemetry-grid selection:bg-teal-900/80 selection:text-teal-100'
          : 'clinical-canvas text-slate-900 selection:bg-teal-100 selection:text-teal-950'
      }`}
    >
      {/* Top Header with Sidebar Toggle, Brand and View Switcher */}
      <Header
        viewMode={viewMode}
        onSelectViewMode={handleSelectViewMode}
        hasIncomingAlert={hasUnreadAlert}
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
      />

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
            onSwitchToParamedic={() => handleSelectViewMode('paramedic')}
            incomingAlert={incomingAlert}
            onAcknowledgeAlert={handleAcknowledgeAlert}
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
            </div>
          </div>

          {/* Unified Top-to-Bottom Paramedic Workspace */}
          <main className="flex-1 px-3 sm:px-6 lg:px-8 py-4 sm:py-6 w-full max-w-[1440px] mx-auto space-y-6 pb-24 md:pb-10">
            {isLoading ? (
              <div className="flex flex-col items-center justify-center py-24 text-slate-500">
                <div className="w-8 h-8 border-2 border-teal-600 border-t-transparent rounded-full animate-spin mb-3" />
                <p className="text-xs font-semibold tracking-wide text-slate-600">Opening patient chart...</p>
              </div>
            ) : (
              <>
                {/* 1. Voice Capture, Clinical Extraction & Treatment Verification */}
                <section id="section-voice-capture" className="scroll-mt-20 space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-700">
                      1. Voice &amp; Treatment Capture
                    </h2>
                  </div>
                  <CaptureTab
                    key={`capture-${activePatient?.id ?? 'none'}-${activePatient?.encounterId ?? 'none'}`}
                    activePatient={activePatient}
                    onRecordSealed={handleRecordSealed}
                    onNavigateToHospital={() => handleSelectViewMode('hospital')}
                    onNavigateToRunSheet={() => scrollToWorkspaceSection('runsheet')}
                    onNavigateToClinicalInfo={() => scrollToWorkspaceSection('clinical')}
                    recordCount={records.length}
                  />
                </section>

                {/* 2. Structured Patient Clinical Information & Handover QR */}
                <section id="section-patient-clinical-info" className="scroll-mt-20 space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowClinicalSection((prev) => !prev)}
                    className="w-full flex items-center justify-between bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-left shadow-xs hover:bg-slate-50 transition-colors"
                  >
                    <div>
                      <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-800">
                        2. Patient Clinical Information &amp; Handover QR
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        Demographics, incident details, vital signs, assessment, unified record review &amp; QR generation
                      </p>
                    </div>
                    {showClinicalSection ? (
                      <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                    )}
                  </button>
                  {showClinicalSection && (
                    <PatientClinicalInfoTab
                      key={`clinical-${activePatient?.id ?? 'none'}-${activePatient?.encounterId ?? 'none'}`}
                      activePatient={activePatient}
                      records={records}
                      onGoToCapture={() => scrollToWorkspaceSection('capture')}
                      onNavigateToHospital={() => handleSelectViewMode('hospital')}
                      onHandoverSubmitted={handleHandoverSubmitted}
                      onProfileUpdated={() => loadRecords(activePatientId)}
                    />
                  )}
                </section>

                {/* 3. Verified Run-Sheet Timeline */}
                <section id="section-verified-runsheet" className="scroll-mt-20 space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowRunSheetSection((prev) => !prev)}
                    className="w-full flex items-center justify-between bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-left shadow-xs hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-800">
                        3. Verified Run-Sheet &amp; Timeline
                      </h2>
                      <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                        {records.length}
                      </span>
                    </div>
                    {showRunSheetSection ? (
                      <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                    )}
                  </button>
                  {showRunSheetSection && (
                    <RunSheetTab
                      key={`runsheet-${activePatient?.id ?? 'none'}-${activePatient?.encounterId ?? 'none'}`}
                      activePatient={activePatient}
                      records={records}
                      onRefreshRecords={() => loadRecords(activePatientId)}
                      onGoToCapture={() => scrollToWorkspaceSection('capture')}
                      onGoToClinicalInfo={() => scrollToWorkspaceSection('clinical')}
                    />
                  )}
                </section>
              </>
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
