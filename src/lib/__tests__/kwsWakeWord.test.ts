import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  KWS_ASSETS,
  KWS_ASSETS_CACHE_NAME,
  KWS_MODEL_ID,
  KWS_TOTAL_BYTES,
  KWS_WASM_CACHE_NAME,
  hasCachedKwsAssets,
} from '../kwsAssets';
import {
  KWS_SAMPLE_RATE,
  clampPcmSamples,
  computeRmsAmplitude,
  concatFloat32Arrays,
  downsampleFloat32To16k,
} from '../kwsWakeWord';
import { HEY_MEDDY_KEYWORD_ENTRY } from '../kwsTypes';

describe('Hey Meddy KWS Assets, Tokenization & Shared Mic PCM Helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('Pins @sherpaw/kws runtime and GigaSpeech 3.3M INT8 model checksums with expected total bytes', () => {
    expect(KWS_MODEL_ID).toBe('sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01');
    expect(KWS_ASSETS).toHaveLength(5);

    const sumBytes = KWS_ASSETS.reduce((acc, item) => acc + item.expectedBytes, 0);
    expect(KWS_TOTAL_BYTES).toBe(sumBytes);
    expect(KWS_TOTAL_BYTES).toBe(18520202);

    for (const asset of KWS_ASSETS) {
      expect(asset.expectedSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(asset.expectedBytes).toBeGreaterThan(0);
    }
    expect(KWS_ASSETS_CACHE_NAME).toBe('f2r-kws-assets-v1');
    expect(KWS_WASM_CACHE_NAME).toBe('f2r-kws-wasm-v1');
  });

  it('Represents Hey Meddy with verified SentencePiece Unigram BPE uppercase tokens', () => {
    expect(HEY_MEDDY_KEYWORD_ENTRY.label).toBe('Hey Meddy');
    expect(HEY_MEDDY_KEYWORD_ENTRY.matches[0]?.tokens).toEqual([
      '\u2581HE',
      'Y',
      '\u2581ME',
      'D',
      'D',
      'Y',
    ]);
    for (const match of HEY_MEDDY_KEYWORD_ENTRY.matches) {
      expect(match.tokens.length).toBeGreaterThan(0);
      for (const tok of match.tokens) {
        expect(tok).toBe(tok.toUpperCase());
        expect(tok).not.toMatch(/\s/);
      }
    }
  });

  it('Resamples 48 kHz mono PCM cleanly to 16 kHz and clamps out-of-range samples', () => {
    const input48k = new Float32Array([
      0.3, 0.3, 0.3,
      -0.6, -0.6, -0.6,
      2.5, 2.5, 2.5,
      -3.0, -3.0, -3.0,
    ]);
    const out16k = downsampleFloat32To16k(input48k, 48000);
    expect(out16k).toHaveLength(4);
    expect(out16k[0]).toBeCloseTo(0.3, 5);
    expect(out16k[1]).toBeCloseTo(-0.6, 5);
    expect(out16k[2]).toBe(1);
    expect(out16k[3]).toBe(-1);

    const clamped = clampPcmSamples(new Float32Array([Number.NaN, 1.4, -1.2, 0.25]));
    expect(Array.from(clamped)).toEqual([0, 1, -1, 0.25]);

    const merged = concatFloat32Arrays([
      new Float32Array([0.1, 0.2]),
      new Float32Array([0.3]),
    ]);
    expect(merged).toHaveLength(3);
    expect(merged[2]).toBeCloseTo(0.3, 5);
    expect(computeRmsAmplitude(new Float32Array([0.5, -0.5]))).toBeCloseTo(0.5, 5);
    expect(KWS_SAMPLE_RATE).toBe(16000);
  });

  it('Reports uncached when CacheStorage is unavailable or empty', async () => {
    expect(await hasCachedKwsAssets()).toBe(false);
  });
});
