declare module 'ggwave-js' {
  export const GGWAVE_OPERATING_MODE_RX: number;
  export const GGWAVE_OPERATING_MODE_TX: number;
  export const GGWAVE_OPERATING_MODE_RX_AND_TX: number;
  export const GGWAVE_OPERATING_MODE_TX_ONLY_TONES: number;
  export const GGWAVE_OPERATING_MODE_USE_DSS: number;

  export const ProtocolId: Record<string, number>;

  export interface GGWaveParameters {
    sampleRateInp: number;
    sampleRateOut: number;
    sampleRate: number;
    samplesPerFrame: number;
    soundMarkerThreshold: number;
    sampleFormatInp: number;
    sampleFormatOut: number;
    operatingMode: number;
  }

  export function getDefaultParameters(): GGWaveParameters;

  export class GGWave {
    constructor(params?: GGWaveParameters);
    initTx(data: string | Uint8Array, protocolId: number, volume?: number): boolean;
    encode(): Float32Array | null;
    decode(samples: Float32Array): void;
    rxTakeData(): Uint8Array | null;
  }
}
