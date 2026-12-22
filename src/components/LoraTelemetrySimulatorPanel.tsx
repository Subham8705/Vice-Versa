import React, { useEffect, useRef, useState } from 'react';
import { Activity, Battery, Play, Radio, RotateCcw, Square } from 'lucide-react';
import {
  LORA_SIMULATOR_DISCLAIMER,
  LoraTelemetrySimulationEngine,
  type LoraSimulationConfig,
  type LoraSimulationStats,
} from '../lib/loraTelemetrySimulator';

interface LoraTelemetrySimulatorPanelProps {
  theme?: 'light' | 'dark';
}

export const LoraTelemetrySimulatorPanel: React.FC<LoraTelemetrySimulatorPanelProps> = ({
  theme = 'light',
}) => {
  const engineRef = useRef<LoraTelemetrySimulationEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new LoraTelemetrySimulationEngine();
  }

  const [config, setConfig] = useState<LoraSimulationConfig>(() => engineRef.current!.getConfig());
  const [stats, setStats] = useState<LoraSimulationStats>(() => engineRef.current!.getStats());
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      engineRef.current?.step();
      if (engineRef.current) {
        setStats(engineRef.current.getStats());
        setConfig(engineRef.current.getConfig());
      }
    }, Math.max(800, config.transmissionIntervalMs));
    return () => clearInterval(id);
  }, [running, config.transmissionIntervalMs]);

  const updateCfg = (patch: Partial<LoraSimulationConfig>) => {
    if (!engineRef.current) return;
    const next = engineRef.current.updateConfig(patch);
    setConfig(next);
  };

  const dark = theme === 'dark';

  return (
    <div
      id="lora-telemetry-simulator-panel"
      className={`rounded-xl border p-4 space-y-3.5 ${
        dark
          ? 'bg-slate-900/70 border-indigo-500/30 text-slate-200'
          : 'bg-indigo-50/40 border-indigo-200 text-slate-800'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5 border-indigo-500/20">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-500">
            {LORA_SIMULATOR_DISCLAIMER}
          </div>
          <h4 className="text-sm font-bold flex items-center gap-1.5 mt-0.5">
            <Radio className="w-4 h-4 text-indigo-500" />
            <span>Live LoRa RF Telemetry Simulator</span>
          </h4>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            id="btn-lora-sim-toggle"
            onClick={() => setRunning((prev) => !prev)}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
              running
                ? 'bg-amber-600 hover:bg-amber-700 text-white'
                : 'bg-indigo-600 hover:bg-indigo-700 text-white'
            }`}
          >
            {running ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{running ? 'Pause Sim' : 'Start Live Sim'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              engineRef.current?.step('Manual simulated packet');
              if (engineRef.current) setStats(engineRef.current.getStats());
            }}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
              dark
                ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                : 'border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50'
            }`}
          >
            Step
          </button>
          <button
            type="button"
            onClick={() => {
              engineRef.current?.reset();
              if (engineRef.current) setStats(engineRef.current.getStats());
            }}
            className={`p-1.5 rounded-lg border text-xs cursor-pointer ${
              dark
                ? 'border-slate-700 bg-slate-800 text-slate-300'
                : 'border-slate-200 bg-white text-slate-600'
            }`}
            title="Reset simulation"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Simulated Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-xs">
        <div className={`rounded-lg border p-2 ${dark ? 'bg-slate-950/60 border-slate-800' : 'bg-white border-indigo-100'}`}>
          <div className="text-[10px] opacity-70">Sim Tx → Rx</div>
          <div className="font-mono font-bold">SIM-AMB-01 → ED</div>
        </div>
        <div className={`rounded-lg border p-2 ${dark ? 'bg-slate-950/60 border-slate-800' : 'bg-white border-indigo-100'}`}>
          <div className="text-[10px] opacity-70">Sim RSSI / SNR</div>
          <div className="font-mono font-bold">
            {stats.lastRssiDbm} dBm / {stats.lastSnrDb} dB
          </div>
        </div>
        <div className={`rounded-lg border p-2 ${dark ? 'bg-slate-950/60 border-slate-800' : 'bg-white border-indigo-100'}`}>
          <div className="text-[10px] opacity-70">Sim Signal Quality</div>
          <div className="font-bold flex items-center gap-1">
            <Activity className="w-3 h-3 text-indigo-500" />
            <span>{stats.signalQualityLabel}</span>
          </div>
        </div>
        <div className={`rounded-lg border p-2 ${dark ? 'bg-slate-950/60 border-slate-800' : 'bg-white border-indigo-100'}`}>
          <div className="text-[10px] opacity-70">PDR / Loss</div>
          <div className="font-mono font-bold">
            {stats.packetDeliveryRatioPct}% / {stats.packetLossPct}%
          </div>
        </div>
        <div className={`rounded-lg border p-2 ${dark ? 'bg-slate-950/60 border-slate-800' : 'bg-white border-indigo-100'}`}>
          <div className="text-[10px] opacity-70">Tx / ACKs</div>
          <div className="font-mono font-bold">
            {stats.totalAttempts} / {stats.ackCount}
          </div>
        </div>
        <div className={`rounded-lg border p-2 ${dark ? 'bg-slate-950/60 border-slate-800' : 'bg-white border-indigo-100'}`}>
          <div className="text-[10px] opacity-70">Sim Battery (Tx/Rx)</div>
          <div className="font-mono font-bold flex items-center gap-1">
            <Battery className="w-3 h-3 text-emerald-500" />
            <span>
              {stats.txBatteryPct}% / {stats.rxBatteryPct}%
            </span>
          </div>
        </div>
      </div>

      {/* Configurable Simulation Parameters */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-[11px]">
        <label className="space-y-1">
          <span className="font-semibold opacity-80">Distance ({config.distanceKm} km)</span>
          <input
            type="range"
            min={0.5}
            max={15}
            step={0.5}
            value={config.distanceKm}
            onChange={(e) => updateCfg({ distanceKm: Number(e.target.value) })}
            className="w-full"
          />
        </label>
        <label className="space-y-1">
          <span className="font-semibold opacity-80">Interference ({config.interferenceDbm} dB)</span>
          <input
            type="range"
            min={0}
            max={30}
            step={1}
            value={config.interferenceDbm}
            onChange={(e) => updateCfg({ interferenceDbm: Number(e.target.value) })}
            className="w-full"
          />
        </label>
        <label className="space-y-1">
          <span className="font-semibold opacity-80">Loss Prob ({config.packetLossProbabilityPct}%)</span>
          <input
            type="range"
            min={0}
            max={80}
            step={2}
            value={config.packetLossProbabilityPct}
            onChange={(e) => updateCfg({ packetLossProbabilityPct: Number(e.target.value) })}
            className="w-full"
          />
        </label>
        <label className="space-y-1">
          <span className="font-semibold opacity-80">Attenuation ({config.signalAttenuationDb} dB)</span>
          <input
            type="range"
            min={0}
            max={30}
            step={1}
            value={config.signalAttenuationDb}
            onChange={(e) => updateCfg({ signalAttenuationDb: Number(e.target.value) })}
            className="w-full"
          />
        </label>
        <label className="space-y-1">
          <span className="font-semibold opacity-80">Interval ({config.transmissionIntervalMs} ms)</span>
          <input
            type="range"
            min={1000}
            max={10000}
            step={500}
            value={config.transmissionIntervalMs}
            onChange={(e) => updateCfg({ transmissionIntervalMs: Number(e.target.value) })}
            className="w-full"
          />
        </label>
      </div>

      {/* Packet History */}
      {stats.history.length > 0 && (
        <div className={`max-h-32 overflow-y-auto rounded-lg border text-[11px] font-mono ${dark ? 'bg-slate-950/70 border-slate-800' : 'bg-white border-indigo-100'}`}>
          {stats.history.slice(0, 8).map((pkt) => (
            <div
              key={`${pkt.seq}-${pkt.timestamp}`}
              className="flex items-center justify-between gap-2 px-2.5 py-1 border-b last:border-b-0 border-indigo-500/10"
            >
              <span>
                #{pkt.seq} · {pkt.distanceKm}km · {pkt.rssiDbm}dBm · SNR {pkt.snrDb}dB
              </span>
              <span className={pkt.acked ? 'text-emerald-500 font-bold' : pkt.delivered ? 'text-amber-500' : 'text-rose-500 font-bold'}>
                {pkt.acked ? 'SIM ACK' : pkt.delivered ? 'SIM RX (NO ACK)' : 'SIM LOST'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
