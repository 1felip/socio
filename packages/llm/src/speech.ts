/**
 * Texto → áudio (briefing diário). ElevenLabs de verdade ou fake determinístico.
 *
 * IDs (voz e modelo) vêm do env, como os dos modelos de texto. Sem chave, ou com
 * LLM_FAKE=1, devolve um WAV mudo com a duração estimada da fala: dá para testar o
 * fluxo inteiro (Storage, URL, painel) sem conta.
 */
import { isFakeMode } from './fake.ts';

type Env = Record<string, string | undefined>;

export interface SpeechAudio {
  data: Uint8Array;
  mimeType: 'audio/mpeg' | 'audio/wav';
  /** Duração em segundos (calculada do arquivo, não do texto). */
  durationSec: number;
  /** Quem gerou: `elevenlabs:<modelo>` ou `fake`. */
  model: string;
  characters: number;
}

export interface SpeechSynthesizer {
  readonly model: string;
  synthesize(text: string, opts?: { signal?: AbortSignal }): Promise<SpeechAudio>;
}

export class SpeechError extends Error {
  override readonly name = 'SpeechError';
}

/** Teto de caracteres por chamada: o briefing tem ~110 palavras (~700 caracteres). */
export const MAX_SPEECH_CHARS = 2500;

/** Fala em pt-BR: ~2,5 palavras por segundo. */
export const WORDS_PER_SECOND = 2.5;

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function estimateSpeechSeconds(text: string): number {
  return Math.round((countWords(text) / WORDS_PER_SECOND) * 10) / 10;
}

function cleanText(text: string): string {
  const t = text.trim();
  if (!t) throw new SpeechError('texto vazio para síntese de voz.');
  if (t.length > MAX_SPEECH_CHARS) {
    throw new SpeechError(`texto longo demais para voz (${t.length} > ${MAX_SPEECH_CHARS}).`);
  }
  return t;
}

const FAKE_SAMPLE_RATE = 8000;

/** WAV PCM 8 bits mono, só silêncio. */
export function silentWav(seconds: number, sampleRate = FAKE_SAMPLE_RATE): Uint8Array {
  const samples = Math.max(1, Math.round(seconds * sampleRate));
  const buf = new Uint8Array(44 + samples);
  const view = new DataView(buf.buffer);
  const ascii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) buf[offset + i] = s.charCodeAt(i);
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true); // byte rate (8 bits mono)
  view.setUint16(32, 1, true); // block align
  view.setUint16(34, 8, true); // bits por amostra
  ascii(36, 'data');
  view.setUint32(40, samples, true);
  buf.fill(128, 44); // 128 = silêncio em PCM 8 bits
  return buf;
}

/** Duração de um WAV PCM pelo cabeçalho. */
export function wavDurationSec(wav: Uint8Array): number {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const byteRate = view.getUint32(28, true);
  const dataSize = view.getUint32(40, true);
  return byteRate > 0 ? dataSize / byteRate : 0;
}

export class FakeSpeechSynthesizer implements SpeechSynthesizer {
  readonly model = 'fake';
  async synthesize(text: string): Promise<SpeechAudio> {
    const t = cleanText(text);
    const data = silentWav(estimateSpeechSeconds(t));
    return {
      data,
      mimeType: 'audio/wav',
      durationSec: Math.round(wavDurationSec(data) * 10) / 10,
      model: this.model,
      characters: t.length,
    };
  }
}

/** mp3 a 64 kbps constante: a duração sai do tamanho do arquivo. */
const ELEVENLABS_FORMAT = 'mp3_44100_64';
const ELEVENLABS_KBPS = 64;
const ELEVENLABS_URL = 'https://api.elevenlabs.io/v1/text-to-speech';

export interface ElevenLabsConfig {
  apiKey: string;
  voiceId: string;
  modelId: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export class ElevenLabsSpeechSynthesizer implements SpeechSynthesizer {
  readonly model: string;
  private readonly cfg: ElevenLabsConfig;
  constructor(cfg: ElevenLabsConfig) {
    this.cfg = cfg;
    this.model = `elevenlabs:${cfg.modelId}`;
  }

  async synthesize(text: string, opts: { signal?: AbortSignal } = {}): Promise<SpeechAudio> {
    const t = cleanText(text);
    const doFetch = this.cfg.fetch ?? fetch;
    const url = `${ELEVENLABS_URL}/${encodeURIComponent(this.cfg.voiceId)}?output_format=${ELEVENLABS_FORMAT}`;
    const res = await doFetch(url, {
      method: 'POST',
      headers: {
        'xi-api-key': this.cfg.apiKey,
        'content-type': 'application/json',
        accept: 'audio/mpeg',
      },
      body: JSON.stringify({ text: t, model_id: this.cfg.modelId }),
      signal: opts.signal ?? AbortSignal.timeout(this.cfg.timeoutMs ?? 30_000),
    });
    if (!res.ok) {
      // Só o status: o corpo do erro pode ecoar o texto enviado.
      throw new SpeechError(`ElevenLabs respondeu ${res.status}.`);
    }
    const data = new Uint8Array(await res.arrayBuffer());
    if (data.byteLength === 0) throw new SpeechError('ElevenLabs devolveu áudio vazio.');
    return {
      data,
      mimeType: 'audio/mpeg',
      durationSec: Math.round(((data.byteLength * 8) / (ELEVENLABS_KBPS * 1000)) * 10) / 10,
      model: this.model,
      characters: t.length,
    };
  }
}

/**
 * ElevenLabs quando ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID e ELEVENLABS_MODEL_ID existem
 * e não é modo fake; senão o fake. `required`: em produção, falta de config é erro.
 */
export function createSpeechSynthesizer(
  env: Env = process.env,
  opts: { required?: boolean; fetch?: typeof fetch } = {},
): SpeechSynthesizer {
  if (isFakeMode(env)) return new FakeSpeechSynthesizer();
  const apiKey = env.ELEVENLABS_API_KEY?.trim();
  const voiceId = env.ELEVENLABS_VOICE_ID?.trim();
  const modelId = env.ELEVENLABS_MODEL_ID?.trim();
  if (apiKey && voiceId && modelId) {
    return new ElevenLabsSpeechSynthesizer({
      apiKey,
      voiceId,
      modelId,
      ...(opts.fetch ? { fetch: opts.fetch } : {}),
    });
  }
  if (opts.required) {
    throw new SpeechError(
      'voz não configurada: defina ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID e ELEVENLABS_MODEL_ID.',
    );
  }
  return new FakeSpeechSynthesizer();
}
