/**
 * Briefing diário: números de ontem (views do Analista) → roteiro (~110 palavras) →
 * voz → Storage → URL. Só leitura na loja: nada aqui escreve no iFood.
 */
import { countWords, type SpeechSynthesizer } from '@socio/llm';
import type { AnalystDb } from '../analyst/db.ts';
import { DEFAULT_TIMEZONE } from '../analyst/pipeline.ts';
import { type BriefingMetrics, loadBriefingMetrics, yesterday } from './metrics.ts';
import { type BriefingScript, templateScript, writeBriefingScript } from './script.ts';

/** Teto do aceite da T18: áudio com menos de 60 s. */
export const MAX_AUDIO_SECONDS = 60;

export interface BriefingAudioRef {
  /** Caminho no Storage: <merchant_id>/<dia>.<ext>. */
  path: string;
  /** URL para tocar (assinada no Supabase; rota local no demo). */
  url: string;
}

export interface BriefingRecord {
  merchantId: string;
  day: string;
  script: string;
  scriptSource: BriefingScript['source'];
  metrics: BriefingMetrics;
  audioPath: string | null;
  audioUrl: string | null;
  durationSec: number | null;
  voiceModel: string | null;
  costUsd: number;
  createdAt: Date;
}

/** Onde o áudio e o texto ficam. Supabase (bucket `briefings` + tabela) ou memória. */
export interface BriefingStore {
  putAudio(
    merchantId: string,
    day: string,
    audio: { data: Uint8Array; mimeType: string },
  ): Promise<BriefingAudioRef>;
  save(record: BriefingRecord): Promise<void>;
  latest(merchantId: string): Promise<BriefingRecord | null>;
}

export class BriefingError extends Error {
  override readonly name = 'BriefingError';
}

export interface GenerateBriefingInput {
  merchantId: string;
  merchantName: string;
  /** Lê as views do Analista. Dispensado quando `metrics` já vem pronto (modo demo). */
  db?: AnalystDb;
  /** Números já calculados (demo, sem banco). */
  metrics?: (day: string) => BriefingMetrics;
  /** false: pula o modelo e usa o roteiro de template (demo não chama modelo). */
  useModel?: boolean;
  tts: SpeechSynthesizer;
  store: BriefingStore;
  /** Dia a resumir. Padrão: ontem no fuso da loja. */
  day?: string;
  timeZone?: string;
  now?: () => Date;
}

const EXT: Record<string, string> = { 'audio/mpeg': 'mp3', 'audio/wav': 'wav' };

export function briefingAudioPath(merchantId: string, day: string, mimeType: string): string {
  return `${merchantId}/${day}.${EXT[mimeType] ?? 'bin'}`;
}

function templateBriefing(merchantName: string, metrics: BriefingMetrics): BriefingScript {
  const text = templateScript(merchantName, metrics);
  return { text, words: countWords(text), source: 'template', costUsd: 0 };
}

export async function generateBriefing(input: GenerateBriefingInput): Promise<BriefingRecord> {
  const tz = input.timeZone ?? DEFAULT_TIMEZONE;
  const now = (input.now ?? (() => new Date()))();
  const day = input.day ?? yesterday(now, tz);

  let metrics: BriefingMetrics;
  if (input.metrics) metrics = input.metrics(day);
  else if (input.db) metrics = await loadBriefingMetrics(input.db, input.merchantId, day, tz);
  else throw new BriefingError('sem banco do Analista para ler os números.');

  const script: BriefingScript =
    input.useModel === false
      ? templateBriefing(input.merchantName, metrics)
      : await writeBriefingScript({
          merchantId: input.merchantId,
          merchantName: input.merchantName,
          metrics,
          timeZone: tz,
        });

  // Voz falhou: o briefing em texto ainda vale (painel e WhatsApp). Áudio fica null.
  let audio: BriefingAudioRef | null = null;
  let durationSec: number | null = null;
  try {
    const speech = await input.tts.synthesize(script.text);
    if (speech.durationSec >= MAX_AUDIO_SECONDS) {
      throw new BriefingError(`áudio com ${speech.durationSec}s (teto ${MAX_AUDIO_SECONDS}s).`);
    }
    audio = await input.store.putAudio(input.merchantId, day, speech);
    durationSec = speech.durationSec;
  } catch (err) {
    console.error(`[briefing] áudio falhou: ${err instanceof Error ? err.message : err}`);
  }

  const record: BriefingRecord = {
    merchantId: input.merchantId,
    day,
    script: script.text,
    scriptSource: script.source,
    metrics,
    audioPath: audio?.path ?? null,
    audioUrl: audio?.url ?? null,
    durationSec,
    voiceModel: audio ? input.tts.model : null,
    costUsd: script.costUsd,
    createdAt: now,
  };
  await input.store.save(record);
  return record;
}

/** Memória (testes e modo demo). URL: rota do painel que serve o áudio guardado. */
export class MemoryBriefingStore implements BriefingStore {
  readonly audio = new Map<string, { data: Uint8Array; mimeType: string }>();
  private readonly records = new Map<string, BriefingRecord>();
  private readonly urlFor: (path: string) => string;

  constructor(opts: { urlFor?: (path: string) => string } = {}) {
    this.urlFor = opts.urlFor ?? ((path) => `memory://briefings/${path}`);
  }

  async putAudio(merchantId: string, day: string, audio: { data: Uint8Array; mimeType: string }) {
    const path = briefingAudioPath(merchantId, day, audio.mimeType);
    this.audio.set(path, { data: audio.data, mimeType: audio.mimeType });
    return { path, url: this.urlFor(path) };
  }

  async save(record: BriefingRecord): Promise<void> {
    this.records.set(`${record.merchantId}:${record.day}`, record);
  }

  async latest(merchantId: string): Promise<BriefingRecord | null> {
    const mine = [...this.records.values()].filter((r) => r.merchantId === merchantId);
    mine.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
    return mine[0] ?? null;
  }

  async getAudio(merchantId: string, day: string) {
    for (const [path, audio] of this.audio) {
      if (path.startsWith(`${merchantId}/${day}.`)) return audio;
    }
    return null;
  }

  clear(): void {
    this.audio.clear();
    this.records.clear();
  }
}
