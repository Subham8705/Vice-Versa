import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Printer,
  QrCode,
  Radio,
  RefreshCw,
  Send,
  Settings2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  generateUnifiedClinicalHandover,
  getChannelState,
  getDB,
  getLatestHandoverForPatient,
  getPatientClinicalProfile,
  savePatientClinicalProfile,
} from '../lib/db';
import {
  initiateThreeChannelHandover,
  invalidateStaleQrIfChanged,
  markQrGeneratedForEncounter,
  restoreInternetAndSync,
} from '../lib/handoverManager';
import {
  getInternetQueueItems,
  isInternetAvailable,
  setInternetSimulatedOnline,
  subscribeInternetQueueUpdates,
  syncParamedicEncounterStatuses,
} from '../lib/internetTransfer';
import {
  DEFAULT_HOSPITAL_NAME,
  DEFAULT_PARAMEDIC_ACTOR,
  generateParamedicPatientQRToken,
  revokePatientQRToken,
  type GeneratedQRResult,
} from '../lib/qrHandover';
import {
  getRadioQueueItems,
  getRadioSimulationConfig,
  RADIO_SIMULATOR_LABEL,
  updateRadioSimulationConfig,
} from '../lib/radioSimulator';
import type {
  HandoverChannelState,
  HospitalIncomingEncounter,
  InternetQueueItem,
  PatientEncounter,
  RadioPriority,
  RadioQueueItem,
  RadioSimulationConfig,
  UnifiedClinicalHandoverRecord,
} from '../lib/types';
import { PatientQRModal } from './PatientQRModal';
import { DeviceAuthorizationNotice } from './DeviceAuthorizationNotice';
import { AcousticHandoverPanel } from './AcousticHandoverPanel';
import { LoraTelemetrySimulatorPanel } from './LoraTelemetrySimulatorPanel';

interface ThreeChannelTransferPanelProps {
  activePatient: PatientEncounter | null;
  onHandoverDispatched?: () => void;
}

type TrackerStageStatus =
  | 'Pending'
  | 'Sending'
  | 'Sent'
  | 'Received'
  | 'Acknowledged'
  | 'Awaiting full record'
  | 'Awaiting QR'
  | 'Under review'
  | 'Accepted'
  | 'Reconciled'
  | 'Failed';

function badgeStyleForStatus(status: string): string {
  switch (status) {
    case 'Reconciled':
    case 'Accepted':
    case 'Acknowledged':
    case 'Received':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'Sent':
    case 'Sending':
    case 'Under review':
      return 'bg-cyan-50 text-cyan-800 border-cyan-200';
    case 'Awaiting full record':
    case 'Awaiting QR':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Failed':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

export const ThreeChannelTransferPanel: React.FC<ThreeChannelTransferPanelProps> = ({
  activePatient,
  onHandoverDispatched,
}) => {
  const [channelState, setChannelState] = useState<HandoverChannelState | null>(null);
  const [internetItem, setInternetItem] = useState<InternetQueueItem | null>(null);
  const [radioItem, setRadioItem] = useState<RadioQueueItem | null>(null);
  const [incomingEncounter, setIncomingEncounter] =
    useState<HospitalIncomingEncounter | null>(null);
  const [internetOnline, setInternetOnline] = useState<boolean>(() => isInternetAvailable());
  const [radioCfg, setRadioCfg] = useState<RadioSimulationConfig>(() =>
    getRadioSimulationConfig()
  );
  const [priority, setPriority] = useState<RadioPriority>('URGENT');
  const [eta, setEta] = useState<string>('8 min');
  const [showSimControls, setShowSimControls] = useState(false);
  const [isInitiating, setIsInitiating] = useState(false);
  const [qrState, setQrState] = useState<{
    handover: UnifiedClinicalHandoverRecord;
    qrResult: GeneratedQRResult;
  } | null>(null);
  const [showQrModal, setShowQrModal] = useState(false);
  const [dispatchBanner, setDispatchBanner] = useState<string | null>(null);

  const refreshChannelStatus = useCallback(async () => {
    if (!activePatient) {
      setChannelState(null);
      setInternetItem(null);
      setRadioItem(null);
      setIncomingEncounter(null);
      setQrState(null);
      return;
    }

    const db = getDB();
    const [st, netRows, radRows, latestHandover, encRow] = await Promise.all([
      getChannelState(activePatient.encounterId),
      getInternetQueueItems(),
      getRadioQueueItems(),
      getLatestHandoverForPatient(activePatient.id),
      db.hospitalIncomingEncounters.get(activePatient.encounterId),
    ]);

    let resolvedState = st ?? null;
    if (latestHandover && st?.qrGeneratedProfileHash) {
      const checked = await invalidateStaleQrIfChanged(latestHandover);
      if (checked) resolvedState = checked;
    }

    setChannelState(resolvedState);
    setInternetItem(
      netRows.find((r) => r.encounterId === activePatient.encounterId) ?? null
    );
    setRadioItem(
      radRows.find((r) => r.encounterId === activePatient.encounterId) ?? null
    );
    setIncomingEncounter(encRow ?? null);

    // Clear stale QR preview if active patient changed
    setQrState((prev) =>
      prev && prev.handover.encounterId === activePatient.encounterId ? prev : null
    );
  }, [activePatient]);

  useEffect(() => {
    void refreshChannelStatus();
    const unsub = subscribeInternetQueueUpdates(() => {
      void refreshChannelStatus();
    });
    const pollId = setInterval(() => {
      if (!activePatient?.encounterId) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      void syncParamedicEncounterStatuses(activePatient.encounterId).then((changed) => {
        if (changed) {
          void refreshChannelStatus();
        }
      });
    }, 3000);
    return () => {
      unsub();
      clearInterval(pollId);
    };
  }, [refreshChannelStatus, activePatient?.encounterId]);

  const handleToggleInternet = async () => {
    const next = !internetOnline;
    setInternetSimulatedOnline(next);
    setInternetOnline(next);
    if (next) {
      const flushed = await restoreInternetAndSync({ force: true, setSimulatedOnline: true });
      if (flushed > 0) {
        setDispatchBanner(`Internet restored — synced ${flushed} queued handover(s) to ED.`);
      }
      await refreshChannelStatus();
      onHandoverDispatched?.();
    }
  };

  const handleRadioConfigPatch = (patch: Partial<RadioSimulationConfig>) => {
    const updated = updateRadioSimulationConfig(patch);
    setRadioCfg(updated);
  };

  /**
   * Single primary Paramedic action:
   * 1. Ensure patient info is saved & encounterId is valid
   * 2. Verify clinical record & generate encrypted handover locally
   * 3. Automatically select channel (Internet -> Simulated Radio -> QR Fallback)
   * 4. Pre-generate encounter-bound Encrypted QR so fallback is always ready
   */
  const handleInitiateHandover = async () => {
    if (!activePatient) return;
    if (!activePatient.encounterId || !activePatient.encounterId.trim()) {
      setDispatchBanner('Cannot initiate handover: active Encounter ID is missing.');
      return;
    }

    setIsInitiating(true);
    setDispatchBanner(null);
    try {
      const profile = await getPatientClinicalProfile(
        activePatient.id,
        activePatient.encounterId
      );
      await savePatientClinicalProfile(profile);

      const handover = await generateUnifiedClinicalHandover(activePatient.id, {
        submit: true,
        markVerified: true,
        broadcast: true,
      });

      const result = await initiateThreeChannelHandover(handover, {
        priority,
        eta: eta.trim() || undefined,
      });

      const forceNew = result.channelState.qrStatus === 'STALE';
      const qrResult = await generateParamedicPatientQRToken({
        handoverId: handover.handoverId,
        actor: {
          ...DEFAULT_PARAMEDIC_ACTOR,
          userId:
            handover.clinicalProfile.paramedicDetails.paramedicId ||
            DEFAULT_PARAMEDIC_ACTOR.userId,
          displayName:
            handover.clinicalProfile.paramedicDetails.ambulanceId ||
            DEFAULT_PARAMEDIC_ACTOR.displayName,
        },
        hospitalName:
          handover.clinicalProfile.paramedicDetails.hospitalDestination ||
          DEFAULT_HOSPITAL_NAME,
        forceNew,
      });
      await markQrGeneratedForEncounter(handover);
      setQrState({ handover, qrResult });

      setDispatchBanner(result.summaryMessage);
      await refreshChannelStatus();
      onHandoverDispatched?.();
    } catch (err) {
      setDispatchBanner(
        err instanceof Error ? err.message : 'Unable to initiate patient handover.'
      );
    } finally {
      setIsInitiating(false);
    }
  };

  const handleRevokeQR = async (tokenId: string) => {
    const updated = await revokePatientQRToken({
      tokenId,
      actor: DEFAULT_PARAMEDIC_ACTOR,
      reason: 'Revoked by Paramedic before ED scan',
    });
    setQrState((prev) =>
      prev
        ? {
            ...prev,
            qrResult: {
              ...prev.qrResult,
              tokenRecord: updated,
            },
          }
        : null
    );
    await refreshChannelStatus();
  };

  const handleDownloadQR = () => {
    if (!qrState) return;
    const link = document.createElement('a');
    link.href = qrState.qrResult.qrDataUrl;
    link.download = `F2R-QR-${qrState.handover.patientId}-${qrState.handover.encounterId}.png`;
    link.click();
  };

  const handleRetryQueue = async () => {
    const count = await restoreInternetAndSync({ force: true });
    setDispatchBanner(
      count > 0
        ? `Retried ${count} queued Internet handover(s).`
        : 'No queued Internet handovers are currently due or Internet is offline.'
    );
    await refreshChannelStatus();
    onHandoverDispatched?.();
  };

  const hasInitiated = Boolean(channelState || internetItem || radioItem || incomingEncounter);
  const fullRecordAtHospital = Boolean(
    incomingEncounter?.fullRecordReceived || incomingEncounter?.fullRecordHandover
  );
  const alertAcked = Boolean(
    incomingEncounter?.alertAcknowledged ||
      radioItem?.status === 'ACKNOWLEDGED' ||
      internetItem?.status === 'DELIVERED'
  );
  const hospitalAccepted = Boolean(incomingEncounter?.hospitalAccepted);
  const reconciled = Boolean(incomingEncounter?.reconciled);

  const stage1: TrackerStageStatus = hasInitiated ? 'Sent' : 'Pending';
  const stage2Label = !hasInitiated
    ? 'Pending'
    : channelState?.selectedChannel === 'internet'
    ? 'Internet'
    : channelState?.selectedChannel === 'radio'
    ? 'Simulated Radio'
    : 'Awaiting QR';
  const stage3: TrackerStageStatus = !hasInitiated
    ? 'Pending'
    : internetItem?.status === 'FAILED' || radioItem?.status === 'FAILED'
    ? channelState?.selectedChannel === 'qr'
      ? 'Awaiting QR'
      : 'Failed'
    : internetItem?.status === 'TRANSMITTING' || radioItem?.status === 'TRANSMITTING'
    ? 'Sending'
    : 'Sent';
  const stage4: TrackerStageStatus = !hasInitiated
    ? 'Pending'
    : alertAcked
    ? 'Acknowledged'
    : incomingEncounter?.alertReceived || fullRecordAtHospital
    ? 'Received'
    : channelState?.selectedChannel === 'qr'
    ? 'Awaiting QR'
    : 'Pending';
  const stage5: TrackerStageStatus = !hasInitiated
    ? 'Pending'
    : fullRecordAtHospital
    ? 'Received'
    : channelState?.selectedChannel === 'radio'
    ? 'Awaiting full record'
    : 'Awaiting QR';
  const stage6: TrackerStageStatus = !hasInitiated
    ? 'Pending'
    : hospitalAccepted
    ? 'Accepted'
    : fullRecordAtHospital
    ? 'Under review'
    : 'Pending';
  const stage7: TrackerStageStatus = !hasInitiated
    ? 'Pending'
    : reconciled
    ? 'Reconciled'
    : 'Pending';

  const needsQrFallback = hasInitiated && !fullRecordAtHospital;
  const clinicalHandoverSummary = !hasInitiated
    ? 'Ready to hand over'
    : reconciled || hospitalAccepted
    ? 'Handover accepted'
    : fullRecordAtHospital
    ? 'Patient record delivered · Awaiting hospital review'
    : internetItem?.status === 'FAILED'
    ? 'Delivery failed — retry available'
    : internetItem?.status === 'TRANSMITTING'
    ? 'Sending patient record'
    : 'Awaiting hospital review';

  return (
    <div
      id="three-channel-handover-panel"
      className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-xs space-y-4"
    >
      {/* Primary Single Handover Action */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-slate-900">
            E. Patient Handover
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Automatically selects: 1. Internet (Full Record) → 2. Simulated Radio (Alert) → 3. Encrypted QR Fallback
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Emergency Priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value as RadioPriority)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800"
          >
            <option value="CRITICAL">Priority: CRITICAL</option>
            <option value="URGENT">Priority: URGENT</option>
            <option value="PRIORITY">Priority: PRIORITY</option>
          </select>

          <input
            type="text"
            value={eta}
            onChange={(e) => setEta(e.target.value)}
            placeholder="ETA (e.g. 8 min)"
            aria-label="Estimated Arrival Time"
            className="h-9 w-24 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800"
          />

          <button
            id="btn-initiate-patient-handover"
            type="button"
            disabled={!activePatient || isInitiating}
            onClick={() => void handleInitiateHandover()}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold uppercase tracking-wider shadow-xs disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isInitiating ? 'Initiating...' : 'INITIATE PATIENT HANDOVER'}</span>
          </button>
        </div>
      </div>

      {dispatchBanner && (
        <div
          id="three-channel-dispatch-banner"
          className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs font-medium text-slate-800 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
          <span>{dispatchBanner}</span>
        </div>
      )}

      {/* 7-Stage Paramedic Handover Progress Tracker */}
      <div
        id="paramedic-handover-tracker"
        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-800">
              Handover Progress ({activePatient?.id ?? '—'} · {activePatient?.encounterId ?? '—'})
            </span>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
              {clinicalHandoverSummary}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {internetItem?.status === 'QUEUED' && (
              <button
                type="button"
                onClick={() => void handleRetryQueue()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
              >
                <RefreshCw className="w-3 h-3" />
                Retry Queued Upload
              </button>
            )}
            <button
              id="btn-toggle-sim-controls"
              type="button"
              onClick={() => setShowSimControls((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
            >
              <Settings2 className="w-3 h-3" />
              <span>Channel Simulator</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2 text-[11px]">
          {[
            { step: '1. Record Saved', status: stage1 },
            { step: '2. Channel', status: stage2Label },
            { step: '3. Transfer', status: stage3 },
            { step: '4. Alert/Data Rx', status: stage4 },
            { step: '5. Full Record Rx', status: stage5 },
            { step: '6. ED Accepted', status: stage6 },
            { step: '7. Reconciled', status: stage7 },
          ].map((item) => (
            <div
              key={item.step}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 flex flex-col justify-between gap-1"
            >
              <span className="font-semibold text-slate-600">{item.step}</span>
              <span
                className={`inline-block self-start text-[10px] font-bold px-2 py-0.5 rounded-full border ${badgeStyleForStatus(
                  item.status
                )}`}
              >
                {item.status}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Compact Three-Channel Status Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
        <div className="rounded-lg border border-slate-200 px-3 py-2 flex items-center justify-between">
          <span className="font-semibold text-slate-700 flex items-center gap-1.5">
            {internetOnline ? (
              <Wifi className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-amber-600" />
            )}
            Internet
          </span>
          <span className="font-mono text-[11px] font-bold text-slate-800">
            {internetItem?.status || (internetOnline ? 'Connected' : 'Pending / Offline')}
          </span>
        </div>

        <div className="rounded-lg border border-slate-200 px-3 py-2 flex items-center justify-between">
          <span className="font-semibold text-slate-700 flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-indigo-600" />
            Simulated Radio
          </span>
          <span className="font-mono text-[11px] font-bold text-slate-800">
            {radioItem?.status || (radioCfg.radioEnabled ? 'Connected (Sim)' : 'Unavailable')}
          </span>
        </div>

        <div className="rounded-lg border border-slate-200 px-3 py-2 flex items-center justify-between">
          <span className="font-semibold text-slate-700 flex items-center gap-1.5">
            <QrCode className="w-3.5 h-3.5 text-teal-600" />
            Encrypted QR
          </span>
          <span className="font-mono text-[11px] font-bold text-slate-800">
            {channelState?.qrStatus || (qrState ? 'Generated' : 'Ready')}
          </span>
        </div>
      </div>

      {/* Silent unless device is unauthorized / un-enrolled */}
      <DeviceAuthorizationNotice theme="light" />

      {/* Real Acoustic Modem (ggwave) + Independent Simulated LoRa Telemetry */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <AcousticHandoverPanel
          role="paramedic"
          theme="light"
          activePatient={activePatient}
          priority={priority}
          eta={eta}
          onAckReceivedInParamedic={() => {
            void refreshChannelStatus();
          }}
        />
        <LoraTelemetrySimulatorPanel theme="light" />
      </div>

      {/* QR Fallback Box (Shown whenever full record has NOT been delivered to ED) */}
      {(needsQrFallback || qrState) && (
        <div
          id="paramedic-qr-fallback-box"
          className={`rounded-xl border p-4 space-y-3 ${
            needsQrFallback
              ? 'border-amber-300 bg-amber-50/50'
              : 'border-slate-200 bg-slate-50/60'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              {needsQrFallback ? (
                <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Full handover pending — QR required at hospital</span>
                </div>
              ) : (
                <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-teal-600 shrink-0" />
                  <span>Encounter Encrypted QR Ready</span>
                </div>
              )}
              {activePatient && (
                <p className="text-[11px] font-mono text-slate-600 mt-0.5">
                  Patient: {activePatient.id} · Encounter: {activePatient.encounterId}
                </p>
              )}
            </div>

            {qrState && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadQR}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download QR</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowQrModal(true)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-teal-300 text-xs font-bold hover:bg-slate-800"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Open / Print QR</span>
                </button>
              </div>
            )}
          </div>

          {qrState && (
            <div className="flex flex-col sm:flex-row items-center gap-4 bg-white border border-slate-200 rounded-lg p-3">
              <img
                src={qrState.qrResult.qrDataUrl}
                alt={`Encrypted QR for ${qrState.handover.patientId}`}
                className="w-36 h-36 object-contain border border-slate-200 rounded-lg p-1 bg-white"
              />
              <div className="text-xs space-y-1 text-slate-700">
                <div>
                  <strong>Patient ID:</strong>{' '}
                  <span className="font-mono">{qrState.handover.patientId}</span>
                </div>
                <div>
                  <strong>Encounter ID:</strong>{' '}
                  <span className="font-mono">{qrState.handover.encounterId}</span>
                </div>
                <div>
                  <strong>QR Ref:</strong>{' '}
                  <span className="font-mono">{qrState.qrResult.tokenRecord.tokenId}</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  Bound strictly to this patient and encounter. Scan in Emergency Dept View upon arrival.
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Prototype Channel Simulation Controls */}
      {showSimControls && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-indigo-900">
              {RADIO_SIMULATOR_LABEL} &amp; Connectivity Simulation
            </span>
            <span className="text-[11px] text-indigo-700 flex items-center gap-1">
              <Clock className="w-3 h-3" />
              Testing controls only
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              id="btn-toggle-internet-sim"
              type="button"
              onClick={() => void handleToggleInternet()}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold border ${
                internetOnline
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {internetOnline ? 'Internet: ON' : 'Internet: OFF'}
            </button>
            <button
              id="btn-toggle-radio-sim"
              type="button"
              onClick={() => handleRadioConfigPatch({ radioEnabled: !radioCfg.radioEnabled })}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold border ${
                radioCfg.radioEnabled
                  ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                  : 'bg-slate-100 text-slate-600 border-slate-300'
              }`}
            >
              {radioCfg.radioEnabled ? 'Simulated Radio: ON' : 'Simulated Radio: OFF'}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-700 block">Distance</span>
              <select
                value={radioCfg.distanceKm}
                onChange={(e) =>
                  handleRadioConfigPatch({ distanceKm: Number(e.target.value) as 1 | 3 | 5 })
                }
                className="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs"
              >
                <option value={1}>1 km</option>
                <option value={3}>3 km</option>
                <option value={5}>5 km</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-700 block">
                Signal ({radioCfg.signalStrengthPct}%)
              </span>
              <input
                type="range"
                min={10}
                max={100}
                value={radioCfg.signalStrengthPct}
                onChange={(e) =>
                  handleRadioConfigPatch({ signalStrengthPct: Number(e.target.value) })
                }
                className="w-full"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-700 block">
                Packet Loss ({radioCfg.packetLossPct}%)
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={10}
                value={radioCfg.packetLossPct}
                onChange={(e) =>
                  handleRadioConfigPatch({ packetLossPct: Number(e.target.value) })
                }
                className="w-full"
              />
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer pt-5">
              <input
                type="checkbox"
                checked={radioCfg.receiverUnavailable}
                onChange={(e) =>
                  handleRadioConfigPatch({ receiverUnavailable: e.target.checked })
                }
              />
              <span>Receiver Unavailable</span>
            </label>
          </div>
        </div>
      )}

      {showQrModal && qrState && (
        <PatientQRModal
          isOpen={true}
          handover={qrState.handover}
          qrResult={qrState.qrResult}
          onClose={() => setShowQrModal(false)}
          onRevoke={handleRevokeQR}
        />
      )}
    </div>
  );
};
