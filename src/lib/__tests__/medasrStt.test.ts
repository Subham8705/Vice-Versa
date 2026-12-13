import { describe, it, expect, vi, afterEach } from 'vitest';
import { encodeMono16kWav, MEDASR_SAMPLE_RATE } from '../medasrStt';
import {
  LoopbackMedAsrTransport,
  resolveLoopbackMedAsrUrl,
} from '../medasrTransport';

describe('MedASR Local Loopback Transport & 16kHz Mono WAV Encoding', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('Enforces loopback-only MedASR service URLs', () => {
    expect(resolveLoopbackMedAsrUrl()).toBe('http://127.0.0.1:8765');
    expect(resolveLoopbackMedAsrUrl('http://localhost:9001/')).toBe('http://localhost:9001');
    expect(resolveLoopbackMedAsrUrl('http://[::1]:8765')).toBe('http://[::1]:8765');

    expect(() => resolveLoopbackMedAsrUrl('https://cloud-asr.example.com')).toThrow(
      /non-loopback/i
    );
    expect(() => resolveLoopbackMedAsrUrl('http://192.168.1.25:8765')).toThrow(
      /non-loopback/i
    );
  });

  it('Encodes Float32 PCM into standard 16 kHz mono PCM16 RIFF WAV bytes', async () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1.5, -1.5]);
    const wav = encodeMono16kWav(samples, MEDASR_SAMPLE_RATE);

    expect(wav.type).toBe('audio/wav');
    expect(wav.size).toBe(44 + samples.length * 2);

    const buf = await wav.arrayBuffer();
    const view = new DataView(buf);
    const ascii = (start: number, len: number) =>
      String.fromCharCode(...new Uint8Array(buf, start, len));

    expect(ascii(0, 4)).toBe('RIFF');
    expect(ascii(8, 4)).toBe('WAVE');
    expect(ascii(12, 4)).toBe('fmt ');
    expect(view.getUint16(20, true)).toBe(1); // Linear PCM
    expect(view.getUint16(22, true)).toBe(1); // Mono
    expect(view.getUint32(24, true)).toBe(16000); // 16 kHz
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
    expect(ascii(36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(samples.length * 2);

    expect(view.getInt16(44, true)).toBe(0);
    expect(view.getInt16(46, true)).toBe(16384);
    expect(view.getInt16(48, true)).toBe(-16384);
    expect(view.getInt16(50, true)).toBe(32767); // Clamped +1.0
    expect(view.getInt16(52, true)).toBe(-32768); // Clamped -1.0
  });

  it('Reports health status and sends WAV audio to local MedASR /transcribe', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 'ready', model: 'google/medasr' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            text: 'Gave 2 mg midazolam IV push for active seizure.',
            model: 'google/medasr',
            latencyMs: 310,
            durationSec: 2.1,
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      );

    vi.stubGlobal('fetch', fetchMock);
    const transport = new LoopbackMedAsrTransport('http://127.0.0.1:8765');

    expect(await transport.checkHealth()).toBe(true);

    const wav = encodeMono16kWav(new Float32Array(160), MEDASR_SAMPLE_RATE);
    const result = await transport.transcribeWav(wav);
    expect(result.text).toBe('Gave 2 mg midazolam IV push for active seizure.');
    expect(result.model).toBe('google/medasr');
    expect(result.latencyMs).toBe(310);

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://127.0.0.1:8765/transcribe',
      expect.objectContaining({
        method: 'POST',
        body: expect.any(FormData),
      })
    );
  });

  it('Surfaces clear error without fallback when local MedASR service is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const transport = new LoopbackMedAsrTransport('http://127.0.0.1:8765');

    expect(await transport.checkHealth()).toBe(false);
    await expect(
      transport.transcribeWav(encodeMono16kWav(new Float32Array(160)))
    ).rejects.toThrow(/127\.0\.0\.1:8765/);
  });
});
