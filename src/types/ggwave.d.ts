declare module 'ggwave' {
  export interface GGWaveParameters {
    payloadLength: number;
    sampleRateInp: number;
    sampleRateOut: number;
    sampleRate: number;
    samplesPerFrame: number;
    soundMarkerThreshold: number;
    sampleFormatInp: unknown;
    sampleFormatOut: unknown;
    operatingMode: number;
  }

  export interface GGWaveSampleFormatEnum {
    GGWAVE_SAMPLE_FORMAT_UNDEFINED: unknown;
    GGWAVE_SAMPLE_FORMAT_U8: unknown;
    GGWAVE_SAMPLE_FORMAT_I8: unknown;
    GGWAVE_SAMPLE_FORMAT_U16: unknown;
    GGWAVE_SAMPLE_FORMAT_I16: unknown;
    GGWAVE_SAMPLE_FORMAT_F32: unknown;
  }

  export interface GGWaveProtocolIdEnum {
    GGWAVE_PROTOCOL_AUDIBLE_NORMAL: unknown;
    GGWAVE_PROTOCOL_AUDIBLE_FAST: unknown;
    GGWAVE_PROTOCOL_AUDIBLE_FASTEST: unknown;
    GGWAVE_PROTOCOL_ULTRASOUND_NORMAL: unknown;
    GGWAVE_PROTOCOL_ULTRASOUND_FAST: unknown;
    GGWAVE_PROTOCOL_ULTRASOUND_FASTEST: unknown;
    GGWAVE_PROTOCOL_DT_NORMAL: unknown;
    GGWAVE_PROTOCOL_DT_FAST: unknown;
    GGWAVE_PROTOCOL_DT_FASTEST: unknown;
  }

  export interface GGWaveInstance {
    SampleFormat: GGWaveSampleFormatEnum;
    ProtocolId: GGWaveProtocolIdEnum;
    GGWAVE_OPERATING_MODE_RX: number;
    GGWAVE_OPERATING_MODE_TX: number;
    GGWAVE_OPERATING_MODE_RX_AND_TX: number;
    GGWAVE_OPERATING_MODE_TX_ONLY_TONES: number;
    getDefaultParameters(): GGWaveParameters;
    init(params: GGWaveParameters): number;
    free(instance: number): void;
    encode(
      instance: number,
      payload: string,
      protocolId: unknown,
      volume: number
    ): Int8Array;
    decode(instance: number, waveformBytes: Int8Array): Uint8Array;
    enableLog(): void;
    disableLog(): void;
    rxToggleProtocol?(protocolId: unknown, state: number): void;
    txToggleProtocol?(protocolId: unknown, state: number): void;
  }

  export interface GGWaveModuleConfig {
    print?: (text: string) => void;
    printErr?: (text: string) => void;
  }

  export type GGWaveFactory = (config?: GGWaveModuleConfig) => Promise<GGWaveInstance>;

  const ggwaveFactory: GGWaveFactory;
  export default ggwaveFactory;
}
