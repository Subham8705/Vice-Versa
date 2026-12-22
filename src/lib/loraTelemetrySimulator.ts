export const LORA_SIMULATOR_DISCLAIMER =
  'SIMULATED LoRa TELEMETRY — NO PHYSICAL RADIO HARDWARE';

export interface LoraSimulationConfig {
  distanceKm: number; // 0.5 - 15 km
  interferenceDbm: number; // 0 - 30 dB
  packetLossProbabilityPct: number; // 0 - 100 %
  signalAttenuationDb: number; // 0 - 30 dB
  transmissionIntervalMs: number; // 1000 - 15000 ms
  txBatteryPct: number; // 0 - 100 %
  rxBatteryPct: number; // 0 - 100 %
  seed: number;
}

export interface LoraPacketLogEntry {
  seq: number;
  timestamp: string;
  txNode: string;
  rxNode: string;
  distanceKm: number;
  rssiDbm: number;
  snrDb: number;
  delivered: boolean;
  acked: boolean;
  airtimeMs: number;
  note: string;
}

export interface LoraSimulationStats {
  totalAttempts: number;
  deliveredCount: number;
  lostCount: number;
  ackCount: number;
  packetDeliveryRatioPct: number;
  packetLossPct: number;
  lastRssiDbm: number;
  lastSnrDb: number;
  signalQualityLabel: 'Excellent' | 'Good' | 'Fair' | 'Weak' | 'Lost';
  txBatteryPct: number;
  rxBatteryPct: number;
  history: LoraPacketLogEntry[];
}

export function createDefaultLoraConfig(): LoraSimulationConfig {
  return {
    distanceKm: 3.2,
    interferenceDbm: 6,
    packetLossProbabilityPct: 8,
    signalAttenuationDb: 4,
    transmissionIntervalMs: 3000,
    txBatteryPct: 88,
    rxBatteryPct: 96,
    seed: 20261221,
  };
}

/**
 * Deterministic PRNG (Mulberry32) so simulation runs are reproducible under test.
 */
function nextPrng(state: { value: number }): number {
  state.value = (state.value + 0x6d2b79f5) | 0;
  let t = Math.imul(state.value ^ (state.value >>> 15), 1 | state.value);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Computes simulated LoRa link metrics (log-distance path loss + interference + attenuation).
 * Explicitly marked as simulated telemetry — never real RF measurements.
 */
export function computeSimulatedLoraMetrics(
  config: LoraSimulationConfig,
  randSample: number = 0.5
): {
  rssiDbm: number;
  snrDb: number;
  signalQualityLabel: LoraSimulationStats['signalQualityLabel'];
  delivered: boolean;
  acked: boolean;
} {
  const safeDist = Math.max(0.1, config.distanceKm);
  // Free-space / suburban path-loss approximation around 868/915 MHz
  const pathLossDb = 20 * Math.log10(safeDist * 1000) + 32;
  const txPowerDbm = 14;
  const jitter = (randSample - 0.5) * 4;

  const rssiDbm = Math.round(
    txPowerDbm - pathLossDb * 0.45 - config.signalAttenuationDb - config.interferenceDbm * 0.5 + jitter
  );
  const snrDb = Number(
    Math.max(-20, Math.min(12, (rssiDbm + 115) * 0.35 - config.interferenceDbm * 0.25 + jitter * 0.4)).toFixed(1)
  );

  const effectiveLossProb = Math.min(
    1,
    Math.max(0, config.packetLossProbabilityPct / 100 + (rssiDbm < -118 ? 0.45 : 0))
  );
  const delivered = randSample >= effectiveLossProb && config.txBatteryPct > 1 && config.rxBatteryPct > 1;
  const acked = delivered && randSample >= effectiveLossProb * 0.5;

  let signalQualityLabel: LoraSimulationStats['signalQualityLabel'] = 'Good';
  if (!delivered) signalQualityLabel = 'Lost';
  else if (snrDb >= 7 && rssiDbm >= -92) signalQualityLabel = 'Excellent';
  else if (snrDb >= 2 && rssiDbm >= -105) signalQualityLabel = 'Good';
  else if (snrDb >= -6) signalQualityLabel = 'Fair';
  else signalQualityLabel = 'Weak';

  return { rssiDbm, snrDb, signalQualityLabel, delivered, acked };
}

export class LoraTelemetrySimulationEngine {
  private config: LoraSimulationConfig;
  private prngState: { value: number };
  private seq = 0;
  private totalAttempts = 0;
  private deliveredCount = 0;
  private lostCount = 0;
  private ackCount = 0;
  private history: LoraPacketLogEntry[] = [];
  private lastRssiDbm = -88;
  private lastSnrDb = 6.5;
  private signalQualityLabel: LoraSimulationStats['signalQualityLabel'] = 'Good';

  constructor(initialConfig: Partial<LoraSimulationConfig> = {}) {
    this.config = { ...createDefaultLoraConfig(), ...initialConfig };
    this.prngState = { value: this.config.seed };
  }

  getConfig(): LoraSimulationConfig {
    return { ...this.config };
  }

  updateConfig(patch: Partial<LoraSimulationConfig>): LoraSimulationConfig {
    this.config = { ...this.config, ...patch };
    return { ...this.config };
  }

  reset(): void {
    this.seq = 0;
    this.totalAttempts = 0;
    this.deliveredCount = 0;
    this.lostCount = 0;
    this.ackCount = 0;
    this.history = [];
    this.prngState = { value: this.config.seed };
  }

  step(note: string = 'Simulated telemetry beacon'): LoraPacketLogEntry {
    this.seq += 1;
    this.totalAttempts += 1;
    const r = nextPrng(this.prngState);
    const metrics = computeSimulatedLoraMetrics(this.config, r);

    if (metrics.delivered) {
      this.deliveredCount += 1;
    } else {
      this.lostCount += 1;
    }
    if (metrics.acked) {
      this.ackCount += 1;
    }

    // Gradual simulated battery drain
    this.config.txBatteryPct = Math.max(0, Number((this.config.txBatteryPct - 0.1).toFixed(1)));
    this.config.rxBatteryPct = Math.max(0, Number((this.config.rxBatteryPct - 0.05).toFixed(1)));

    this.lastRssiDbm = metrics.rssiDbm;
    this.lastSnrDb = metrics.snrDb;
    this.signalQualityLabel = metrics.signalQualityLabel;

    const entry: LoraPacketLogEntry = {
      seq: this.seq,
      timestamp: new Date().toISOString(),
      txNode: 'SIM-AMB-01',
      rxNode: 'SIM-ED-GW',
      distanceKm: this.config.distanceKm,
      rssiDbm: metrics.rssiDbm,
      snrDb: metrics.snrDb,
      delivered: metrics.delivered,
      acked: metrics.acked,
      airtimeMs: 148,
      note: metrics.delivered ? note : 'Simulated RF packet drop',
    };

    this.history = [entry, ...this.history].slice(0, 25);
    return entry;
  }

  getStats(): LoraSimulationStats {
    const pdr =
      this.totalAttempts > 0
        ? Math.round((this.deliveredCount / this.totalAttempts) * 100)
        : 100;
    const lossPct =
      this.totalAttempts > 0 ? Math.round((this.lostCount / this.totalAttempts) * 100) : 0;

    return {
      totalAttempts: this.totalAttempts,
      deliveredCount: this.deliveredCount,
      lostCount: this.lostCount,
      ackCount: this.ackCount,
      packetDeliveryRatioPct: pdr,
      packetLossPct: lossPct,
      lastRssiDbm: this.lastRssiDbm,
      lastSnrDb: this.lastSnrDb,
      signalQualityLabel: this.signalQualityLabel,
      txBatteryPct: this.config.txBatteryPct,
      rxBatteryPct: this.config.rxBatteryPct,
      history: this.history,
    };
  }
}
