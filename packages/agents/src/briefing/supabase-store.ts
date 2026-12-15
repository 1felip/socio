/**
 * BriefingStore sobre o Supabase Storage (service role, só no servidor).
 * Bucket privado `briefings`: `<merchant_id>/<dia>.mp3` (áudio) e `<merchant_id>/<dia>.json`
 * (texto, números e metadados). Sem tabela nova: o briefing é um arquivo por dia.
 * URLs do áudio são assinadas a cada leitura (expiram em 7 dias).
 */
import type { DbClient } from '@socio/db';
import type { BriefingMetrics } from './metrics.ts';
import {
  type BriefingAudioRef,
  type BriefingRecord,
  type BriefingStore,
  briefingAudioPath,
} from './service.ts';

export const BRIEFING_BUCKET = 'briefings';
export const BRIEFING_URL_TTL_SEC = 7 * 24 * 3600;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

type StoredRecord = Omit<BriefingRecord, 'createdAt' | 'audioUrl'> & { createdAt: string };

export class SupabaseBriefingStore implements BriefingStore {
  private readonly db: DbClient;
  constructor(db: DbClient) {
    this.db = db;
  }

  private bucket() {
    return this.db.storage.from(BRIEFING_BUCKET);
  }

  private async sign(path: string): Promise<string> {
    const { data, error } = await this.bucket().createSignedUrl(path, BRIEFING_URL_TTL_SEC);
    if (error || !data) throw new Error(`briefings: ${error?.message ?? 'sem URL assinada'}`);
    return data.signedUrl;
  }

  async putAudio(
    merchantId: string,
    day: string,
    audio: { data: Uint8Array; mimeType: string },
  ): Promise<BriefingAudioRef> {
    const path = briefingAudioPath(merchantId, day, audio.mimeType);
    const { error } = await this.bucket().upload(path, audio.data, {
      contentType: audio.mimeType,
      upsert: true,
    });
    if (error) throw new Error(`briefings: ${error.message}`);
    return { path, url: await this.sign(path) };
  }

  async save(record: BriefingRecord): Promise<void> {
    if (!DAY_RE.test(record.day)) throw new Error(`dia inválido: ${record.day}`);
    const { audioUrl: _url, createdAt, ...rest } = record;
    const stored: StoredRecord = { ...rest, createdAt: createdAt.toISOString() };
    const { error } = await this.bucket().upload(
      `${record.merchantId}/${record.day}.json`,
      new TextEncoder().encode(JSON.stringify(stored)),
      { contentType: 'application/json', upsert: true },
    );
    if (error) throw new Error(`briefings: ${error.message}`);
  }

  async latest(merchantId: string): Promise<BriefingRecord | null> {
    const { data: files, error } = await this.bucket().list(merchantId, {
      limit: 100,
      sortBy: { column: 'name', order: 'desc' },
    });
    if (error) throw new Error(`briefings: ${error.message}`);
    const newest = (files ?? [])
      .map((f) => f.name)
      .filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n))
      .sort()
      .at(-1);
    if (!newest) return null;

    const { data: blob, error: dlError } = await this.bucket().download(`${merchantId}/${newest}`);
    if (dlError || !blob) throw new Error(`briefings: ${dlError?.message ?? 'arquivo vazio'}`);
    return parseStored(await blob.text(), merchantId, (path) => this.sign(path));
  }
}

/** JSON guardado → registro. Arquivo de outra loja ou corrompido vira null. */
export async function parseStored(
  json: string,
  merchantId: string,
  sign: (path: string) => Promise<string>,
): Promise<BriefingRecord | null> {
  let raw: Partial<StoredRecord>;
  try {
    raw = JSON.parse(json) as Partial<StoredRecord>;
  } catch {
    return null;
  }
  if (raw.merchantId !== merchantId || typeof raw.day !== 'string' || !DAY_RE.test(raw.day)) {
    return null;
  }
  if (typeof raw.script !== 'string' || !raw.metrics) return null;
  const audioPath =
    typeof raw.audioPath === 'string' && raw.audioPath.startsWith(`${merchantId}/`)
      ? raw.audioPath
      : null;
  return {
    merchantId,
    day: raw.day,
    script: raw.script,
    scriptSource: raw.scriptSource === 'model' ? 'model' : 'template',
    metrics: raw.metrics as BriefingMetrics,
    audioPath,
    audioUrl: audioPath ? await sign(audioPath) : null,
    durationSec: typeof raw.durationSec === 'number' ? raw.durationSec : null,
    voiceModel: typeof raw.voiceModel === 'string' ? raw.voiceModel : null,
    costUsd: typeof raw.costUsd === 'number' ? raw.costUsd : 0,
    createdAt: new Date(typeof raw.createdAt === 'string' ? raw.createdAt : 0),
  };
}
