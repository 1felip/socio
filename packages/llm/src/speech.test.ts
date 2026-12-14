import { describe, expect, it, vi } from 'vitest';
import {
  createSpeechSynthesizer,
  ElevenLabsSpeechSynthesizer,
  estimateSpeechSeconds,
  FakeSpeechSynthesizer,
  SpeechError,
  silentWav,
  wavDurationSec,
} from './speech.ts';

const words = (n: number) => Array.from({ length: n }, (_, i) => `palavra${i}`).join(' ');

describe('voz (TTS)', () => {
  it('WAV mudo tem a duração pedida', () => {
    const wav = silentWav(3);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(wavDurationSec(wav)).toBeCloseTo(3, 2);
  });

  it('fake: duração ~ palavras / 2,5', async () => {
    const a = await new FakeSpeechSynthesizer().synthesize(words(110));
    expect(a.mimeType).toBe('audio/wav');
    expect(a.durationSec).toBeCloseTo(estimateSpeechSeconds(words(110)), 1);
    expect(a.durationSec).toBeLessThan(60);
  });

  it('recusa texto vazio ou longo demais', async () => {
    const tts = new FakeSpeechSynthesizer();
    await expect(tts.synthesize('  ')).rejects.toBeInstanceOf(SpeechError);
    await expect(tts.synthesize('a'.repeat(3000))).rejects.toBeInstanceOf(SpeechError);
  });

  it('escolhe ElevenLabs só com chave, voz e modelo, fora do modo fake', () => {
    const full = { ELEVENLABS_API_KEY: 'k', ELEVENLABS_VOICE_ID: 'v', ELEVENLABS_MODEL_ID: 'm' };
    expect(createSpeechSynthesizer(full).model).toBe('elevenlabs:m');
    expect(createSpeechSynthesizer({ ...full, LLM_FAKE: '1' }).model).toBe('fake');
    expect(createSpeechSynthesizer({ ELEVENLABS_API_KEY: 'k' }).model).toBe('fake');
    expect(() => createSpeechSynthesizer({}, { required: true })).toThrow(/ELEVENLABS_MODEL_ID/);
  });

  it('ElevenLabs: monta a chamada e calcula a duração do mp3 de 64 kbps', async () => {
    const fetchMock = vi.fn(async () => new Response(new Uint8Array(80_000), { status: 200 }));
    const tts = new ElevenLabsSpeechSynthesizer({
      apiKey: 'segredo',
      voiceId: 'voz/1',
      modelId: 'modelo-x',
      fetch: fetchMock as unknown as typeof fetch,
    });
    const a = await tts.synthesize('Bom dia!');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/v1/text-to-speech/voz%2F1?output_format=mp3_44100_64');
    expect((init.headers as Record<string, string>)['xi-api-key']).toBe('segredo');
    expect(JSON.parse(String(init.body))).toEqual({ text: 'Bom dia!', model_id: 'modelo-x' });
    expect(a.durationSec).toBe(10);
    expect(a.mimeType).toBe('audio/mpeg');
  });

  it('ElevenLabs: erro HTTP vira SpeechError sem ecoar o corpo', async () => {
    const tts = new ElevenLabsSpeechSynthesizer({
      apiKey: 'k',
      voiceId: 'v',
      modelId: 'm',
      fetch: (async () => new Response('texto secreto', { status: 401 })) as typeof fetch,
    });
    await expect(tts.synthesize('oi')).rejects.toThrow('ElevenLabs respondeu 401.');
  });
});
