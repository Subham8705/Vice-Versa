import { useState, useEffect, useCallback, useRef } from 'react';
import { Mic, UserRoundCheck, ClipboardList } from 'lucide-react';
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
  PatientEncounter,
  UnifiedClinicalHandoverRecord,
} from './lib/types';
import {
  createPatient,
  ensureDefaultPatient,
  getAllPatients,
  getEntriesByPatient,
  getLatestHandoverForPatient,
  getPatientEntryCounts,
  setActivePatientId as persistActivePatientId,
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
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [sidebarToast, setSidebarToast] = useState<string | null>(null);
  const [patients, setPatients] = useState<PatientEncounter[]>([]);
  const [activePatientId, setActivePatientId] = useState<string>('PAT-001');
  const [patientEntryCounts, setPatientEntryCounts] = useState<Record<string, number>>({});
  const [records, setRecords] = useState<ConfirmedRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const activePatientIdRef = useRef(activePatientId);
  useEffect(() => {
    activePatientIdRef.current = activePatientId;
  }, [activePatientId]);

  // Hospital ED View incoming alert state: strictly empty on initial mount
  const [incomingAlert, setIncomingAlert] = useState<AmbulanceTelemetryEvent | null>(null);
  const [hasUnreadAlert, setHasUnreadAlert] = useState(false);

  // Load persisted patients and active patient's HLC-ordered entries from Dexie IndexedDB
  const loadRecords = useCallback(async (overridePatientId?: string) => {
    try {
      const defaultOrSaved = await ensureDefaultPatient();
      const targetId = overridePatientId || defaultOrSaved.id;
      const [allPatients, counts, patientEntries] = await Promise.all([
        getAllPatients(),
        getPatientEntryCounts(),
        getEntriesByPatient(targetId),
      ]);

      setPatients(allPatients);
      setActivePatientId(targetId);
      setPatientEntryCounts(counts);
      setRecords(patientEntries);
    } catch (err) {
      console.error('Failed to load records from IndexedDB:', err);
    } finally {
      setIsLoading(false);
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
    setActiveTab('capture');
    await loadRecords(newPatient.id);
    setSidebarToast(`Switched to ${newPatient.label}`);
    setTimeout(() => setSidebarToast(null), 2600);
  };

  const handleSelectViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    setIsSidebarOpen(false);
    setScannedQrRoute('');
    if (typeof window !== 'undefined' && (window.location.hash.startsWith('#/handover') || window.location.hash.startsWith('#/emergency-record'))) {
      window.history.replaceState(null, '', window.location.pathname || '/');
    }
  };

  const handleOpenScannedHandover = (webHandoverUrl: string) => {
    const hashIdx = webHandoverUrl.indexOf('#/');
    if (hashIdx >= 0 && typeof window !== 'undefined') {
      const targetHash = webHandoverUrl.slice(hashIdx);
      window.location.hash = targetHash;
      setScannedQrRoute(webHandoverUrl);
    } else {
      setScannedQrRoute(webHandoverUrl);
    }
    setIsSidebarOpen(false);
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
            onOpenScannedHandover={handleOpenScannedHandover}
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
            onSelectTab={setActiveTab}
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

          {/* Compact Desktop & Tablet Quick Workflow Tabs */}
          <div className="px-3 sm:px-6 lg:px-8 pt-3 w-full max-w-[1440px] mx-auto">
            <div className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-2xl bg-white/80 border border-slate-200/90 shadow-sm">
              <button
                id="quick-tab-capture"
                type="button"
                onClick={() => setActiveTab('capture')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all min-h-[38px] ${
                  activeTab === 'capture'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Voice &amp; Med Capture</span>
              </button>

              <button
                id="quick-tab-clinical"
                type="button"
                onClick={() => setActiveTab('clinical')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all min-h-[38px] ${
                  activeTab === 'clinical'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <UserRoundCheck className="w-3.5 h-3.5" />
                <span>Patient Clinical Info &amp; Handover</span>
              </button>

              <button
                id="quick-tab-runsheet"
                type="button"
                onClick={() => setActiveTab('runsheet')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all min-h-[38px] ${
                  activeTab === 'runsheet'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>Verified Run-Sheet ({records.length})</span>
              </button>
            </div>
          </div>

          {/* Full-Width Tab Content View */}
          <main className="flex-1 px-3 sm:px-6 lg:px-8 py-3.5 sm:py-5 w-full max-w-[1440px] mx-auto">
            {isLoading ? (
              <div className="flex flex-col items-center justify-center py-24 text-slate-500">
                <div className="w-8 h-8 border-2 border-teal-600 border-t-transparent rounded-full animate-spin mb-3" />
                <p className="text-xs font-semibold tracking-wide text-slate-600">Opening patient chart...</p>
              </div>
            ) : activeTab === 'capture' ? (
              <CaptureTab
                key={activePatientId}
                activePatient={activePatient}
                onRecordSealed={handleRecordSealed}
                onNavigateToHospital={() => handleSelectViewMode('hospital')}
                onNavigateToRunSheet={() => setActiveTab('runsheet')}
                onNavigateToClinicalInfo={() => setActiveTab('clinical')}
                recordCount={records.length}
              />
            ) : activeTab === 'clinical' ? (
              <PatientClinicalInfoTab
                key={`clinical-${activePatientId}`}
                activePatient={activePatient}
                records={records}
                onGoToCapture={() => setActiveTab('capture')}
                onNavigateToHospital={() => handleSelectViewMode('hospital')}
                onHandoverSubmitted={handleHandoverSubmitted}
                onProfileUpdated={() => loadRecords(activePatientId)}
              />
            ) : (
              <RunSheetTab
                activePatient={activePatient}
                records={records}
                onRefreshRecords={() => loadRecords(activePatientId)}
                onGoToCapture={() => setActiveTab('capture')}
                onGoToClinicalInfo={() => setActiveTab('clinical')}
              />
            )}
          </main>
        </div>
      )}
    </div>
  );
}

export default App;
