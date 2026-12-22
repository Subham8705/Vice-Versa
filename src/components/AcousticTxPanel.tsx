import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Radio,
  Volume2,
  RotateCcw,
  Repeat,
  ChevronDown,
  ChevronUp,
  Send,
  AlertTriangle,
  FastForward,
} from 'lucide-react';
import {
  ACOUSTIC_PROTOCOLS,
  DEFAULT_TX_COOLDOWN_MS,
  transmitText,
  type AcousticProtocolKey,
} from '../lib/acousticModem';
import {
  corruptWireFrameCrc,
  encodeParamedicNotePackets,
  encodeTelemetryPacket,
  generateSimLoraTelemetry,
  utf8ByteLength,
} from '../lib/loraPacket';
import { normalizeMedicalTranscript } from '../lib/medicalTranscript';

export interface AcousticTxPanelProps {
  liveNoteText: string;
  onLiveNoteTextChange: (text: string) => void;
  onToggleVoiceMic?: () => void;
  isVoiceListening?: boolean;
  isVoiceTranscribing?: boolean;
  latestConfirmedSummary?: string;
}

type SourceMode = 'note' | 'sim_lora';
const AUTO_GAP_OPTIONS_MS = [2000, 4000, 7000] as const;

export const AcousticTxPanel: React.FC<AcousticTxPanelProps> = ({
  liveNoteText,
  onLiveNoteTextChange,
  onToggleVoiceMic,
  isVoiceListening = false,
  isVoiceTranscribing = false,
  latestConfirmedSummary,
}) => {
  const [sourceMode, setSourceMode] = useState<SourceMode>('note');
  const [seq, setSeq] = useState<number>(1);
  const [protocol, setProtocol] = useState<AcousticProtocolKey>('AUDIBLE_NORMAL');
  const [volume, setVolume] = useState<number>(55);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [autoRunning, setAutoRunning] = useState<boolean>(false);
  const [autoGapMs, setAutoGapMs] = useState<number>(2000);
  const [showOptions, setShowOptions] = useState<boolean>(false);
  const [lastWireSent, setLastWireSent] = useState<string[]>([]);
  const [lastSimPreview, setLastSimPreview] = useState(() => generateSimLoraTelemetry(1));
  const [statusMsg, setStatusMsg] = useState<string>('Ready to transmit over speaker audio');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const autoAbortRef = useRef<boolean>(false);
  const lastSamplesRef = useRef<Float32Array | null>(null);

  useEffect(() => {
    if (sourceMode === 'sim_lora') {
      setLastSimPreview(generateSimLoraTelemetry(seq));
    }
  }, [seq, sourceMode]);

  const drawWaveform = (samples: Float32Array) => {
    lastSamplesRef.current = samples;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#14B8A6';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const step = Math.max(1, Math.floor(samples.length / width));
    const mid = height / 2;
    for (let x = 0; x < width; x++) {
      const idx = Math.min(samples.length - 1, x * step);
      const y = mid - samples[idx] * (height * 0.44);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  };

  useEffect(() => {
    if (showOptions && lastSamplesRef.current) {
      drawWaveform(lastSamplesRef.current);
    }
  }, [showOptions]);

  const encodedPreview = useMemo(() => {
    try {
      if (sourceMode === 'sim_lora') {
        const sim = generateSimLoraTelemetry(seq);
        const wire = encodeTelemetryPacket(sim);
        return { packets: [wire], nextSeq: seq + 1, mode: 'telemetry' as const };
      }
      const normalized = normalizeMedicalTranscript(liveNoteText);
      if (!normalized) return { packets: [], nextSeq: seq, mode: 'empty' as const };
      return encodeParamedicNotePackets(normalized, seq);
    } catch {
      return { packets: [], nextSeq: seq, mode: 'error' as const };
    }
  }, [sourceMode, seq, liveNoteText]);

  const stopVoiceMicIfActive = () => {
    if (isVoiceListening && onToggleVoiceMic) {
      onToggleVoiceMic();
    }
  };

  const transmitPackets = async (packets: string[], advanceSeqTo: number) => {
    if (packets.length === 0) {
      setErrorMsg('Enter or dictate a clinical note before transmitting.');
      return;
    }
    stopVoiceMicIfActive();
    setErrorMsg(null);
    setIsSending(true);
    try {
      setLastWireSent(packets);
      for (let i = 0; i < packets.length; i++) {
        const wire = packets[i];
        setStatusMsg(
          packets.length > 1
            ? `Sending burst ${i + 1}/${packets.length} (#${seq})...`
            : `Sending acoustic burst #${seq} (${utf8ByteLength(wire)} B)...`
        );
        await transmitText(wire, {
          protocol,
          volume,
          cooldownMs: DEFAULT_TX_COOLDOWN_MS,
          onWaveform: (samples) => drawWaveform(samples),
        });
      }
      setSeq(advanceSeqTo);
      setStatusMsg(
        `Sent ${packets.length} frame(s) via ${protocol} at ${volume}% volume`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Acoustic transmission failed');
    } finally {
      setIsSending(false);
    }
  };

  const handleSend = async () => {
    if (isSending) return;
    await transmitPackets(encodedPreview.packets, encodedPreview.nextSeq);
  };

  const handleReplay = async () => {
    if (isSending || lastWireSent.length === 0) return;
    await transmitPackets(lastWireSent, seq);
  };

  const handleTestBadCrc = async () => {
    if (isSending) return;
    const base =
      encodedPreview.packets[0] ?? encodeTelemetryPacket(generateSimLoraTelemetry(seq));
    const corrupted = corruptWireFrameCrc(base);
    await transmitPackets([corrupted], seq + 1);
  };

  const handleSkipSeq = () => {
    setSeq((prev) => prev + 2);
    setStatusMsg(`Skipped sequence number (next: #${seq + 2})`);
  };

  useEffect(() => {
    if (!autoRunning) {
      autoAbortRef.current = true;
      return;
    }
    autoAbortRef.current = false;
    let currentSeq = seq;

    const loop = async () => {
      while (!autoAbortRef.current) {
        try {
          stopVoiceMicIfActive();
          let packets: string[] = [];
          let next = currentSeq + 1;
          if (sourceMode === 'sim_lora') {
            packets = [encodeTelemetryPacket(generateSimLoraTelemetry(currentSeq))];
          } else {
            const norm = normalizeMedicalTranscript(liveNoteText);
            if (!norm) {
              setErrorMsg('Auto stopped: Radio Message is empty.');
              setAutoRunning(false);
              return;
            }
            const enc = encodeParamedicNotePackets(norm, currentSeq);
            packets = enc.packets;
            next = enc.nextSeq;
          }

          setIsSending(true);
          setLastWireSent(packets);
          for (const wire of packets) {
            if (autoAbortRef.current) break;
            await transmitText(wire, {
              protocol,
              volume,
              cooldownMs: DEFAULT_TX_COOLDOWN_MS,
              onWaveform: (samples) => drawWaveform(samples),
            });
          }
          currentSeq = next;
          setSeq(next);
          setStatusMsg(`Auto sent #${next - 1} (${packets.length} frame)`);
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Auto TX error');
          setAutoRunning(false);
          return;
        } finally {
          setIsSending(false);
        }

        if (autoAbortRef.current) break;
        await new Promise((r) => window.setTimeout(r, autoGapMs));
      }
    };

    void loop();
    return () => {
      autoAbortRef.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRunning]);

  return (
    <section
      aria-label="Acoustic Speaker Transmitter"
      className="rounded-2xl border border-slate-200/90 bg-white shadow-sm p-3.5 sm:p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-teal-600/10 text-teal-700 flex items-center justify-center">
            <Radio className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Acoustic Radio Link (TX Only)
            </h3>
            <p className="text-[11px] text-slate-500">
              Speaker-to-mic offline transfer · Seq #{seq}
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200/80">
          <button
            type="button"
            onClick={() => setSourceMode('note')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
              sourceMode === 'note'
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Paramedic Note
          </button>
          <button
            type="button"
            onClick={() => setSourceMode('sim_lora')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
              sourceMode === 'sim_lora'
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Sim LoRa
          </button>
        </div>
      </div>

      {sourceMode === 'note' ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="acoustic-tx-message"
              className="text-[11px] font-bold text-slate-600 uppercase tracking-wider"
            >
              Radio Message (Synced with Treatment Note)
            </label>
            <div className="flex items-center gap-1.5">
              {latestConfirmedSummary && (
                <button
                  type="button"
                  onClick={() => onLiveNoteTextChange(latestConfirmedSummary)}
                  className="text-[11px] font-semibold text-teal-700 hover:text-teal-900 bg-teal-50 hover:bg-teal-100 px-2 py-0.5 rounded-full transition-colors"
                >
                  Use Last Confirmed
                </button>
              )}
              {onToggleVoiceMic && (
                <button
                  type="button"
                  onClick={onToggleVoiceMic}
                  disabled={isVoiceTranscribing}
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border transition-colors ${
                    isVoiceListening
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {isVoiceListening ? (
                    <>
                      <MicOff className="w-3 h-3" />
                      <span>Stop Mic</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-3 h-3" />
                      <span>{isVoiceTranscribing ? 'Transcribing...' : 'Dictate'}</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
          <textarea
            id="acoustic-tx-message"
            rows={2}
            value={liveNoteText}
            onChange={(e) => onLiveNoteTextChange(e.target.value)}
            placeholder="Synced with Treatment Note above — type or dictate to send via sound..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs sm:text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
          />
        </div>
      ) : (
        <div className="rounded-xl border border-teal-200/80 bg-teal-50/60 p-2.5 text-xs text-slate-700 space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-bold text-teal-900">Simulated LoRa Telemetry</span>
            <span className="text-[10px] font-semibold uppercase tracking-wider bg-teal-100 text-teal-800 px-2 py-0.5 rounded-full">
              Simulated LoRa
            </span>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 font-mono text-[11px]">
            <span>T: {lastSimPreview.tempC}°C</span>
            <span>H: {lastSimPreview.humPct}%</span>
            <span>Bat: {lastSimPreview.batPct}%</span>
            <span>RSSI: {lastSimPreview.rssiDbm}</span>
            <span>SNR: {lastSimPreview.snrDb}</span>
            <span>
              {lastSimPreview.lat.toFixed(2)},{lastSimPreview.lon.toFixed(2)}
            </span>
          </div>
        </div>
      )}

      {/* Primary Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleSend}
          disabled={isSending || encodedPreview.packets.length === 0}
          className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all min-h-[38px] ${
            isSending || encodedPreview.packets.length === 0
              ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
              : 'bg-teal-600 hover:bg-teal-700 text-white shadow-sm active:scale-[0.98]'
          }`}
        >
          <Send className="w-3.5 h-3.5" />
          <span>{isSending ? 'Transmitting...' : `Send via Sound (#${seq})`}</span>
        </button>

        <button
          type="button"
          onClick={handleReplay}
          disabled={isSending || lastWireSent.length === 0}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-45 min-h-[38px]"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Replay Same</span>
        </button>

        <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1 min-h-[38px]">
          <button
            type="button"
            onClick={() => setAutoRunning((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold transition-colors ${
              autoRunning
                ? 'bg-amber-500 text-white'
                : 'text-slate-700 hover:bg-slate-200/70'
            }`}
          >
            <Repeat className="w-3 h-3" />
            <span>{autoRunning ? 'Stop Auto' : 'Auto'}</span>
          </button>
          <select
            aria-label="Auto transmit interval"
            value={autoGapMs}
            onChange={(e) => setAutoGapMs(Number(e.target.value))}
            disabled={autoRunning}
            className="bg-transparent text-[11px] font-semibold text-slate-700 focus:outline-none"
          >
            {AUTO_GAP_OPTIONS_MS.map((ms) => (
              <option key={ms} value={ms}>
                {ms / 1000}s gap
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => setShowOptions((v) => !v)}
          className="ml-auto inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-50"
        >
          <span>Options</span>
          {showOptions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Protocol & Volume */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
        <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs">
          <span className="font-semibold text-slate-600">Protocol</span>
          <select
            aria-label="Acoustic Protocol"
            value={protocol}
            onChange={(e) => setProtocol(e.target.value as AcousticProtocolKey)}
            disabled={isSending}
            className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none"
          >
            {ACOUSTIC_PROTOCOLS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs">
          <Volume2 className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
          <span className="font-semibold text-slate-600">Volume</span>
          <input
            aria-label="TX Volume"
            type="range"
            min={5}
            max={100}
            value={volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            disabled={isSending}
            className="flex-1 accent-teal-600"
          />
          <span className="font-mono font-bold text-slate-800 w-9 text-right">{volume}%</span>
        </label>
      </div>

      {/* Collapsible Options Drawer */}
      {showOptions && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
              TX Waveform & Wire Preview ({encodedPreview.packets.length} pkt)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleTestBadCrc}
                disabled={isSending}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[11px] font-semibold text-amber-900"
              >
                <AlertTriangle className="w-3 h-3" />
                <span>Test Bad CRC</span>
              </button>
              <button
                type="button"
                onClick={handleSkipSeq}
                disabled={isSending}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
              >
                <FastForward className="w-3 h-3" />
                <span>Skip Seq</span>
              </button>
            </div>
          </div>

          <canvas
            ref={canvasRef}
            width={480}
            height={68}
            className="w-full h-[68px] rounded-lg border border-slate-200 bg-slate-900"
          />

          <div className="space-y-1">
            {encodedPreview.packets.length > 0 ? (
              encodedPreview.packets.map((wire, idx) => (
                <div
                  key={idx}
                  className="font-mono text-[11px] bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 break-all"
                >
                  [{utf8ByteLength(wire)}B] {wire}
                </div>
              ))
            ) : (
              <p className="text-[11px] text-slate-500">No wire frame queued.</p>
            )}
          </div>
        </div>
      )}

      {errorMsg && (
        <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
          {errorMsg}
        </p>
      )}
      <p className="text-[11px] text-slate-500">{statusMsg}</p>
    </section>
  );
};
