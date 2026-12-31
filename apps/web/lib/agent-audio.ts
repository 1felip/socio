/**
 * `audioUrl` do POST /api/agent → texto falado.
 *
 * A URL vem de fora, então só vale link assinado do Storage deste projeto (host exato, https,
 * sem redirect): o servidor não busca endereço escolhido por quem chama (SSRF).
 */
import {
  type AudioHearing,
  type AudioListener,
  MAX_AUDIO_BYTES,
  sniffAudioType,
} from '@socio/agents';
import { readCapped } from '@socio/whatsapp';
import type { Backend } from './backend/types.ts';
import { errorName } from './log.ts';

type Env = Record<string, string | undefined>;

export const AUDIO_TEXTS = {
  bad: 'Não consegui abrir esse áudio. Grava de novo, com até 5 minutos?',
  unclear: 'Não entendi o áudio. Grava de novo ou me manda por escrito?',
} as const;

const SIGNED_PATH = '/storage/v1/object/sign/';
const TIMEOUT_MS = 15_000;

export function isAllowedAudioUrl(raw: string, env: Env): boolean {
  const base = env.NEXT_PUBLIC_SUPABASE_URL?.trim() || env.SUPABASE_URL?.trim();
  if (!base || !URL.canParse(base) || !URL.canParse(raw)) return false;
  const url = new URL(raw);
  return (
    url.protocol === 'https:' &&
    url.host === new URL(base).host &&
    !url.username &&
    !url.password &&
    url.pathname.startsWith(SIGNED_PATH)
  );
}

export function audioListener(
  backend: Pick<Backend, 'transcribeAudio'>,
  env: Env,
  fetchFn: typeof fetch = fetch,
): AudioListener {
  const refuse = (message: string): AudioHearing => ({ ok: false, message });
  return async ({ merchantId, audioUrl }) => {
    if (!isAllowedAudioUrl(audioUrl, env)) return refuse(AUDIO_TEXTS.bad);
    let data: Uint8Array;
    try {
      const res = await fetchFn(audioUrl, {
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) return refuse(AUDIO_TEXTS.bad);
      data = await readCapped(res, MAX_AUDIO_BYTES);
    } catch (err) {
      // Só o nome: a mensagem pode trazer a URL assinada.
      console.error('[agent-audio]', errorName(err));
      return refuse(AUDIO_TEXTS.bad);
    }
    const mediaType = sniffAudioType(data);
    if (!mediaType) return refuse(AUDIO_TEXTS.bad);
    const text = await backend.transcribeAudio(merchantId, { data, mediaType });
    return text ? { ok: true, text } : refuse(AUDIO_TEXTS.unclear);
  };
}
