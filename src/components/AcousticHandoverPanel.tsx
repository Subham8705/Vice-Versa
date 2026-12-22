import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  Volume2,
  Waves,
} from 'lucide-react';
import {
  AdaptiveAcousticController,
  type AdaptiveAcousticPlan,
  type MeasuredAcousticQuality,
} from '../lib/acoustic/acousticAdaptive';
import {
  AcousticAckCoordinator,
  sendAcousticAckResponse,
  transmitWithAcousticRetry,
  type AcousticDeliveryRecord,
} from '../lib/acoustic/acousticAcknowledgement';
import { AcousticMessageValidator } from '../lib/acoustic/acousticMessageValidator';
import type { AcousticProtocolOption } from '../lib/acoustic/acousticModem';
import {
  buildCompactAcousticAlert,
  fromCompactPriority,
  type AcousticEmergencyAlert,
  type AcousticPayload,
  type AcousticTestMessage,
} from '../lib/acoustic/acousticProtocol';
import {
  AcousticReceiverService,
  checkMicrophoneSupport,
  listAcousticMicrophones,
  type AcousticAudioDevice,
  type AcousticRxDiagnostics,
  type AcousticRxState,
} from '../lib/acoustic/acousticReceiver';
import { type AcousticTxState } from '../lib/acoustic/acousticTransmitter';
import { upsertHospitalIncomingEncounter } from '../lib/db';
import type { PatientEncounter, RadioPriority, UnifiedClinicalHandoverRecord } from '../lib/types';

interface AcousticHandoverPanelProps {
  role: 'paramedic' | 'ed';
  theme?: 'light' | 'dark';
  activePatient?: PatientEncounter | null;
  latestHandover?: UnifiedClinicalHandoverRecord | null;
  priority?: RadioPriority;
  eta?: string;
  onAlertReceivedInED?: () => Promise<void> | void;
  onAckReceivedInParamedic?: (record: AcousticDeliveryRecord) => void;
}

export const AcousticHandoverPanel: React.FC<AcousticHandoverPanelProps> = ({
  role,
  theme = 'light',
  activePatient,
  latestHandover,
  priority = 'URGENT',
  eta,
  onAlertReceivedInED,
  onAckReceivedInParamedic,
}) => {
  const rxRef = useRef<AcousticReceiverService | null>(null);
  const validatorRef = useRef<AcousticMessageValidator | null>(null);
  const ackCoordRef = useRef<AcousticAckCoordinator | null>(null);
  const adaptiveRef = useRef<AdaptiveAcousticController | null>(null);
  const seqRef = useRef(0);

  const getRx = () => {
    if (!rxRef.current) rxRef.current = new AcousticReceiverService();
    return rxRef.current;
  };
  const getValidator = () => {
    if (!validatorRef.current) validatorRef.current = new AcousticMessageValidator();
    return validatorRef.current;
  };
  const getAckCoord = () => {
    if (!ackCoordRef.current) ackCoordRef.current = new AcousticAckCoordinator();
    return ackCoordRef.current;
  };
  const getAdaptive = () => {
    if (!adaptiveRef.current) adaptiveRef.current = new AdaptiveAcousticController();
    return adaptiveRef.current;
  };

  const [isListening, setIsListening] = useState(false);
  const [txState, setTxState] = useState<AcousticTxState>('Idle');
  const [txDetail, setTxDetail] = useState<string>('');
  const [rxState, setRxState] = useState<AcousticRxState>('Idle');
  const [rxDetail, setRxDetail] = useState<string>('');
  const [signalLevel, setSignalLevel] = useState(0);
  const [rxDiag, setRxDiag] = useState<AcousticRxDiagnostics | null>(null);
  const [lastAckId, setLastAckId] = useState<string | null>(null);
  const [testText, setTestText] = useState('F2R-PING');
  const [protocol, setProtocol] = useState<AcousticProtocolOption>('AUDIBLE_FAST');
  const [volume, setVolume] = useState(60);
  const [autoSendAck, setAutoSendAck] = useState(true);
  const [microphones, setMicrophones] = useState<AcousticAudioDevice[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [receivedAlerts, setReceivedAlerts] = useState<AcousticPayload[]>([]);
  const [rejectedLogs, setRejectedLogs] = useState<string[]>([]);
  const [deliveryHistory, setDeliveryHistory] = useState<AcousticDeliveryRecord[]>([]);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [honestStage, setHonestStage] = useState<string>('Ready');
  const [qualitySnapshot, setQualitySnapshot] = useState<MeasuredAcousticQuality | null>(null);
  const [adaptivePlan, setAdaptivePlan] = useState<AdaptiveAcousticPlan | null>(null);

  const micSupport = checkMicrophoneSupport();
  const dark = theme === 'dark';

  useEffect(() => {
    void listAcousticMicrophones().then(setMicrophones);
    return () => {
      void rxRef.current?.stop();
      ackCoordRef.current?.clear();
    };
  }, []);

  const startListening = async () => {
    const rx = getRx();
    if (rx.isListening()) return;
    try {
      await rx.start({
        deviceId: selectedMicId || undefined,
        validator: getValidator(),
        onStateChange: (s, d) => {
          setRxState(s);
          if (d) setRxDetail(d);
          if (s === 'Signal detected') setHonestStage('ED signal detected');
          else if (s === 'Message decoded') setHonestStage('Packet decoded');
          else if (s === 'Message validated') setHonestStage('Packet validated');
        },
        onSignalLevel: (lvl) => {
          setSignalLevel(Math.min(100, Math.round(lvl * 400)));
          getAdaptive().recordMicLevel(lvl);
        },
        onDiagnostics: (d) => {
          setRxDiag(d);
          setQualitySnapshot(getAdaptive().getQuality());
          setAdaptivePlan(getAdaptive().getAdaptedPlan(protocol));
        },
        onRejected: (reason) => {
          getAdaptive().recordDecodeFailure();
          setQualitySnapshot(getAdaptive().getQuality());
          setAdaptivePlan(getAdaptive().getAdaptedPlan(protocol));
          setRejectedLogs((prev) =>
            [`${new Date().toLocaleTimeString()} · ${reason}`, ...prev].slice(0, 10)
          );
        },
        onMessage: async (payload) => {
          getAdaptive().recordDecodeSuccess();
          setQualitySnapshot(getAdaptive().getQuality());
          setAdaptivePlan(getAdaptive().getAdaptedPlan(protocol));
          setReceivedAlerts((prev) => [payload, ...prev].slice(0, 15));

          if (payload.t === 'K' || payload.t === 'N') {
            setLastAckId(payload.id);
            const matched = getAckCoord().handleIncomingAck(payload);
            if (matched) {
              setTxState('Acknowledgement received');
              setHonestStage('ACK received by paramedic');
              setDeliveryHistory(getAckCoord().getHistory());
              const rec = getAckCoord().getRecord(payload.mid);
              if (rec?.ackRttMs !== undefined) {
                getAdaptive().recordAckSuccess(rec.ackRttMs);
                setQualitySnapshot(getAdaptive().getQuality());
                setAdaptivePlan(getAdaptive().getAdaptedPlan(protocol));
              }
              if (rec) onAckReceivedInParamedic?.(rec);
            }
            return;
          }

          if (payload.t === 'A' && role === 'ed') {
            const alert = payload as AcousticEmergencyAlert;
            await upsertHospitalIncomingEncounter({
              encounterId: alert.e,
              patientId: alert.p,
              patientRef: alert.p,
              receivedThrough: 'radio',
              priority: fromCompactPriority(alert.pr),
              eta: alert.eta,
              essentialVitals: alert.vt,
              status: 'ALERT_RECEIVED',
              alertStatus: 'Received',
              fullRecordStatus: 'Pending',
              auditEvent: 'ACOUSTIC_GGWAVE_ALERT_RECEIVED',
              auditDetail: `Decoded & authenticated ggwave alert ${alert.id} (seq ${alert.seq}). Full clinical record pending.`,
            });
            setHonestStage('Alert persisted');
            await onAlertReceivedInED?.();
          }

          if ((payload.t === 'T' || payload.t === 'A') && autoSendAck) {
            try {
              await sendAcousticAckResponse({
                originalMessageId: payload.id,
                encounterId: payload.t === 'A' ? payload.e : undefined,
                seq: payload.t === 'A' ? payload.seq : 1,
                kind: 'K',
                txOptions: {
                  protocol,
                  volume,
                  onStateChange: (s, d) => {
                    setTxState(s);
                    if (d) setTxDetail(d);
                  },
                  onBeforePlay: () => rxRef.current?.setHalfDuplexMuted(true),
                  onAfterPlay: () => rxRef.current?.setHalfDuplexMuted(false),
                },
              });
              setHonestStage('ACK transmitted');
            } catch (err) {
              setRejectedLogs((prev) => [
                `ACK send failed: ${err instanceof Error ? err.message : 'Unknown error'}`,
                ...prev,
              ]);
            }
          }
        },
      });
      setIsListening(true);
      setRxDiag(rx.getDiagnostics());
      void listAcousticMicrophones().then(setMicrophones);
    } catch {
      setIsListening(false);
    }
  };

  const stopListening = async () => {
    await rxRef.current?.stop();
    setIsListening(false);
    setRxState('Idle');
    setSignalLevel(0);
    if (rxRef.current) setRxDiag(rxRef.current.getDiagnostics());
  };

  const handleSendTestPing = async () => {
    const clean = testText.trim();
    if (!clean) return;
    seqRef.current += 1;
    const msg: AcousticTestMessage = {
      v: 1,
      t: 'T',
      id: `TST-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      txt: clean.slice(0, 64),
      ts: Math.floor(Date.now() / 1000),
      dev: role.toUpperCase(),
    };

    try {
      if (!getRx().isListening() && micSupport.supported) {
        await startListening();
      }
      const plan = getAdaptive().getAdaptedPlan(protocol);
      setAdaptivePlan(plan);
      const record = await transmitWithAcousticRetry({
        payload: msg,
        coordinator: getAckCoord(),
        maxAttempts: 1,
        ackTimeoutMs: 12000,
        retryIntervalMs: plan.retryIntervalMs,
        txOptions: {
          protocol: plan.protocol,
          volume,
          onStateChange: (s, d) => {
            setTxState(s);
            if (d) setTxDetail(d);
            if (s === 'Transmitting') setHonestStage('Audio transmission started');
            else if (s === 'Transmitted (awaiting ACK)')
              setHonestStage('Audio transmission completed');
          },
          onBeforePlay: () => rxRef.current?.setHalfDuplexMuted(true),
          onAfterPlay: () => rxRef.current?.setHalfDuplexMuted(false),
        },
      });
      setDeliveryHistory(getAckCoord().getHistory());
      if (record.status === 'ACKNOWLEDGED') {
        setTxState('Acknowledgement received');
        setHonestStage('ACK received by paramedic');
      } else if (record.status === 'TIMED_OUT') {
        getAdaptive().recordAckTimeout();
        setQualitySnapshot(getAdaptive().getQuality());
        setAdaptivePlan(getAdaptive().getAdaptedPlan(protocol));
        setTxState('Transmission failed');
        setTxDetail(record.reason || 'No ACK received.');
      }
    } catch (err) {
      setTxState('Transmission failed');
      setTxDetail(err instanceof Error ? err.message : 'Acoustic transmission failed.');
    }
  };

  const handleSendEmergencyAlert = async () => {
    if (!activePatient) return;
    seqRef.current += 1;
    const v0 = latestHandover?.clinicalProfile.vitals[0];
    const alert = buildCompactAcousticAlert({
      messageId: `AC-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      patientRef: activePatient.id,
      encounterId: activePatient.encounterId,
      priority,
      eta,
      seq: seqRef.current,
      vitals: v0
        ? {
            ...(v0.bloodPressureSystolic !== null || v0.bloodPressureDiastolic !== null
              ? { bp: `${v0.bloodPressureSystolic ?? '--'}/${v0.bloodPressureDiastolic ?? '--'}` }
              : {}),
            ...(v0.heartRate !== null ? { hr: v0.heartRate } : {}),
            ...(v0.spo2 !== null ? { o2: v0.spo2 } : {}),
            ...(v0.gcs !== null ? { gcs: v0.gcs } : {}),
          }
        : undefined,
    });

    try {
      if (!getRx().isListening() && micSupport.supported) {
        await startListening();
      }
      const plan = getAdaptive().getAdaptedPlan(protocol);
      setAdaptivePlan(plan);
      const record = await transmitWithAcousticRetry({
        payload: alert,
        coordinator: getAckCoord(),
        maxAttempts: plan.maxAttempts,
        ackTimeoutMs: 12000,
        retryIntervalMs: plan.retryIntervalMs,
        txOptions: {
          protocol: plan.protocol,
          volume,
          onStateChange: (s, d) => {
            setTxState(s);
            if (d) setTxDetail(d);
            if (s === 'Transmitting') setHonestStage('Audio transmission started');
            else if (s === 'Transmitted (awaiting ACK)')
              setHonestStage('Audio transmission completed');
          },
          onBeforePlay: () => rxRef.current?.setHalfDuplexMuted(true),
          onAfterPlay: () => rxRef.current?.setHalfDuplexMuted(false),
        },
      });
      setDeliveryHistory(getAckCoord().getHistory());
      if (record.status === 'ACKNOWLEDGED') {
        setTxState('Acknowledgement received');
        setHonestStage('ACK received by paramedic');
      } else {
        getAdaptive().recordAckTimeout();
        setQualitySnapshot(getAdaptive().getQuality());
        setAdaptivePlan(getAdaptive().getAdaptedPlan(protocol));
        setTxState('Transmission failed');
        setTxDetail(record.reason || 'No acoustic ACK received from ED.');
      }
    } catch (err) {
      setTxState('Transmission failed');
      setTxDetail(err instanceof Error ? err.message : 'Acoustic transmission failed.');
    }
  };

  return (
    <div
      id={`acoustic-modem-panel-${role}`}
      className={`rounded-xl border p-4 space-y-3.5 ${
        dark
          ? 'bg-slate-900/70 border-teal-500/30 text-slate-200'
          : 'bg-teal-50/40 border-teal-200 text-slate-800'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5 border-teal-500/20">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-teal-500">
            REAL ACOUSTIC MODEM (GGWAVE · SPEAKER ↔ MICROPHONE)
          </div>
          <h4 className="text-sm font-bold flex items-center gap-1.5 mt-0.5">
            <Waves className="w-4 h-4 text-teal-500" />
            <span>
              {role === 'paramedic'
                ? 'Acoustic Emergency Alert Transmitter'
                : 'Acoustic Emergency Alert Receiver'}
            </span>
          </h4>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`px-2 py-0.5 rounded-full font-semibold border ${
              rxState === 'Listening' ||
              rxState === 'Signal detected' ||
              rxState === 'Message validated'
                ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                : rxState === 'Microphone error'
                  ? 'bg-rose-500/15 text-rose-500 border-rose-500/30'
                  : 'bg-slate-500/10 text-slate-400 border-slate-500/20'
            }`}
          >
            Rx: {rxState}
          </span>
          <span
            className={`px-2 py-0.5 rounded-full font-semibold border ${
              txState === 'Acknowledgement received'
                ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                : txState === 'Transmission failed'
                  ? 'bg-rose-500/15 text-rose-500 border-rose-500/30'
                  : 'bg-cyan-500/10 text-cyan-500 border-cyan-500/20'
            }`}
          >
            Tx: {txState}
          </span>
        </div>
      </div>

      {/* Honest Acoustic Stage + Adaptive Fallback Notice */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold">
          Stage: <span className="text-teal-500">{honestStage}</span>
        </span>
        {qualitySnapshot && (
          <span className="font-mono opacity-80">
            Decode: {qualitySnapshot.decodeSuccessRatePct}% · ACK: {qualitySnapshot.ackSuccessRatePct}%
            {qualitySnapshot.avgAckRttMs !== null ? ` · RTT ${qualitySnapshot.avgAckRttMs}ms` : ''}
          </span>
        )}
      </div>

      {adaptivePlan?.recommendFallback && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-400">
          {adaptivePlan.statusNote}
        </div>
      )}

      {!micSupport.supported && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-400 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{micSupport.reason}</span>
        </div>
      )}

      {/* Primary Acoustic Controls */}
      <div className="flex flex-wrap items-center gap-2">
        {!isListening ? (
          <button
            type="button"
            id={`btn-acoustic-listen-${role}`}
            disabled={!micSupport.supported}
            onClick={() => void startListening()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <Mic className="w-3.5 h-3.5" />
            <span>Start Listening</span>
          </button>
        ) : (
          <button
            type="button"
            id={`btn-acoustic-stop-${role}`}
            onClick={() => void stopListening()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
          >
            <MicOff className="w-3.5 h-3.5" />
            <span>Stop Listening</span>
          </button>
        )}

        {role === 'paramedic' && (
          <button
            type="button"
            id="btn-acoustic-send-alert"
            disabled={!activePatient}
            onClick={() => void handleSendEmergencyAlert()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send Acoustic Emergency Alert</span>
          </button>
        )}

        <label className="inline-flex items-center gap-1.5 text-xs ml-auto cursor-pointer">
          <input
            type="checkbox"
            checked={autoSendAck}
            onChange={(e) => setAutoSendAck(e.target.checked)}
          />
          <span>Auto-send Acoustic ACK</span>
        </label>
      </div>

      {/* Standalone Speaker-to-Microphone Ping Test */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          id={`input-acoustic-test-${role}`}
          value={testText}
          onChange={(e) => setTestText(e.target.value)}
          placeholder="Speaker-to-Mic test message"
          className={`flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border text-xs ${
            dark
              ? 'bg-slate-950 border-slate-700 text-white'
              : 'bg-white border-slate-300 text-slate-900'
          }`}
        />
        <button
          type="button"
          id={`btn-acoustic-test-send-${role}`}
          onClick={() => void handleSendTestPing()}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
            dark
              ? 'bg-slate-800 border-slate-600 text-teal-300 hover:bg-slate-700'
              : 'bg-white border-teal-300 text-teal-800 hover:bg-teal-50'
          }`}
        >
          <Volume2 className="w-3.5 h-3.5" />
          <span>Transmit Test Audio</span>
        </button>
      </div>

      {/* Live Mic Input Meter */}
      {isListening && (
        <div className="space-y-1">
          <div className="flex justify-between text-[10px] opacity-75">
            <span>Live Microphone Signal Level</span>
            <span>{signalLevel}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-700/30 overflow-hidden">
            <div
              className="h-full bg-teal-500 transition-all duration-75"
              style={{ width: `${signalLevel}%` }}
            />
          </div>
        </div>
      )}

      {/* Received & Validated Messages */}
      {receivedAlerts.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold">Decoded &amp; Validated Messages</div>
          <div className="space-y-1 max-h-36 overflow-y-auto">
            {receivedAlerts.map((msg) => (
              <div
                key={msg.id}
                className={`rounded-lg border px-2.5 py-1.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
                  dark ? 'bg-slate-950/70 border-slate-700' : 'bg-white border-teal-200'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  {msg.t === 'T' ? (
                    <span>
                      <strong>Test:</strong> {msg.txt}
                    </span>
                  ) : msg.t === 'A' ? (
                    <span>
                      <strong>Alert {msg.p}</strong> ({msg.e}) · Priority {fromCompactPriority(msg.pr)}
                    </span>
                  ) : (
                    <span>
                      <strong>{msg.t === 'K' ? 'ACK' : 'NACK'}</strong> for {msg.mid}
                    </span>
                  )}
                </div>
                {role === 'ed' && (msg.t === 'A' || msg.t === 'T') && (
                  <button
                    type="button"
                    onClick={() =>
                      void sendAcousticAckResponse({
                        originalMessageId: msg.id,
                        encounterId: msg.t === 'A' ? msg.e : undefined,
                        seq: msg.t === 'A' ? msg.seq : 1,
                        kind: 'K',
                        txOptions: { protocol, volume },
                      })
                    }
                    className="px-2 py-0.5 rounded bg-teal-600 text-white text-[10px] font-bold cursor-pointer"
                  >
                    Send Acoustic ACK
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Expandable Developer Diagnostics */}
      <div>
        <button
          type="button"
          onClick={() => setShowDiagnostics((prev) => !prev)}
          className="text-[11px] font-semibold underline opacity-75 hover:opacity-100 cursor-pointer"
        >
          {showDiagnostics ? 'Hide Acoustic Diagnostics' : 'Show Acoustic Diagnostics'}
        </button>

        {showDiagnostics && (
          <div className="mt-2 pt-2 border-t border-teal-500/20 space-y-2 text-[11px]">
            <div className="flex flex-wrap gap-3">
              <label className="space-y-0.5">
                <span className="block font-semibold">ggwave Protocol</span>
                <select
                  value={protocol}
                  onChange={(e) => setProtocol(e.target.value as AcousticProtocolOption)}
                  className={`rounded border px-2 py-1 ${
                    dark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300'
                  }`}
                >
                  <option value="AUDIBLE_FAST">Audible Fast (Recommended)</option>
                  <option value="AUDIBLE_NORMAL">Audible Normal (Slow / High Reliability)</option>
                  <option value="AUDIBLE_FASTEST">Audible Fastest</option>
                  <option value="MT_NORMAL">Multi-Tone Normal</option>
                  <option value="DT_NORMAL">Dual-Tone Normal</option>
                </select>
              </label>

              <label className="space-y-0.5">
                <span className="block font-semibold">Tx Volume ({volume}%)</span>
                <input
                  type="range"
                  min={15}
                  max={95}
                  value={volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                />
              </label>

              {microphones.length > 0 && (
                <label className="space-y-0.5">
                  <span className="block font-semibold">Microphone</span>
                  <select
                    value={selectedMicId}
                    onChange={(e) => setSelectedMicId(e.target.value)}
                    className={`rounded border px-2 py-1 ${
                      dark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300'
                    }`}
                  >
                    <option value="">Default Microphone</option>
                    {microphones.map((m) => (
                      <option key={m.deviceId} value={m.deviceId}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <div
              className={`rounded-lg border p-2 font-mono grid grid-cols-1 sm:grid-cols-2 gap-1 ${
                dark ? 'bg-slate-950/80 border-slate-800' : 'bg-white border-slate-200'
              }`}
            >
              <div>Mic permission: {rxDiag?.micPermission ?? 'unknown'}</div>
              <div>Stream state: {rxDiag?.streamState ?? 'inactive'}</div>
              <div>Input device: {rxDiag?.selectedDeviceLabel ?? 'Default Microphone'}</div>
              <div>AudioContext state: {rxDiag?.audioContextState ?? 'closed'}</div>
              <div>Audio buffer activity: {rxDiag?.audioBufferActivity ?? 'idle'}</div>
              <div>Actual sample rate: {rxDiag?.actualSampleRate ?? '—'} Hz</div>
              <div>Decoder running: {isListening ? 'Yes (48000 Hz)' : 'No'}</div>
              <div>Input RMS: {rxDiag?.inputRms ?? 0}</div>
              <div>Peak amplitude: {rxDiag?.peakAmplitude ?? 0}</div>
              <div>Frames processed: {rxDiag?.framesProcessed ?? 0}</div>
              <div>Decoded frames: {rxDiag?.decodedFramesCount ?? 0}</div>
              <div>Last decoded ID: {rxDiag?.lastDecodedMessageId ?? '—'}</div>
              <div>Last ACK ID: {lastAckId ?? '—'}</div>
              <div className="sm:col-span-2">
                Last error: {rxDiag?.lastDecodingError ?? 'None'}
              </div>
              <div className="sm:col-span-2">
                Tx: {txDetail || '—'} | Rx: {rxDetail || '—'}
              </div>
            </div>

            {deliveryHistory.length > 0 && (
              <div className="font-mono space-y-0.5">
                {deliveryHistory.slice(0, 5).map((h) => (
                  <div key={h.messageId} className="flex items-center gap-1.5">
                    <RefreshCw className="w-3 h-3" />
                    <span>
                      {h.messageId} · {h.status} (attempts: {h.attempts}/{h.maxAttempts})
                    </span>
                  </div>
                ))}
              </div>
            )}

            {rejectedLogs.length > 0 && (
              <div className="text-rose-400 font-mono space-y-0.5">
                {rejectedLogs.map((l, idx) => (
                  <div key={idx}>{l}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
