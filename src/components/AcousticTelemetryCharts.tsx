import React from 'react';
import type { SimLoraTelemetry } from '../lib/loraPacket';

interface AcousticTelemetryChartsProps {
  history: SimLoraTelemetry[];
}

function Sparkline({
  values,
  color,
  unit,
  label,
  latest,
}: {
  values: number[];
  color: string;
  unit: string;
  label: string;
  latest: string;
}) {
  const width = 180;
  const height = 44;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;

  const points = values
    .map((v, i) => {
      const x = values.length === 1 ? width / 2 : (i / (values.length - 1)) * width;
      const y = height - 6 - ((v - min) / span) * (height - 12);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="rounded-xl border border-white/[0.08] bg-slate-900/80 p-2.5 space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-slate-400 font-semibold">{label}</span>
        <span className="font-mono font-bold text-white">
          {latest}
          {unit}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-10 overflow-visible"
        aria-label={`${label} trend`}
      >
        {values.length > 1 ? (
          <polyline
            fill="none"
            stroke={color}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={points}
          />
        ) : (
          <circle cx={width / 2} cy={height / 2} r="3" fill={color} />
        )}
      </svg>
    </div>
  );
}

export const AcousticTelemetryCharts: React.FC<AcousticTelemetryChartsProps> = ({
  history,
}) => {
  if (history.length === 0) return null;

  const latest = history[history.length - 1];
  const recent = history.slice(-20);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-teal-300">
          Simulated LoRa Telemetry (Decoded)
        </span>
        <span className="text-[11px] font-mono text-slate-400">
          GPS {latest.lat.toFixed(4)}, {latest.lon.toFixed(4)} · Seq #{latest.seq}
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Sparkline
          label="Cabin Temp"
          values={recent.map((r) => r.tempC)}
          latest={latest.tempC.toFixed(1)}
          unit="°C"
          color="#2DD4BF"
        />
        <Sparkline
          label="Battery"
          values={recent.map((r) => r.batPct)}
          latest={String(latest.batPct)}
          unit="%"
          color="#34D399"
        />
        <Sparkline
          label="RSSI"
          values={recent.map((r) => r.rssiDbm)}
          latest={String(latest.rssiDbm)}
          unit=" dBm"
          color="#38BDF8"
        />
        <Sparkline
          label="SNR"
          values={recent.map((r) => r.snrDb)}
          latest={latest.snrDb.toFixed(1)}
          unit=" dB"
          color="#A78BFA"
        />
      </div>
    </div>
  );
};
