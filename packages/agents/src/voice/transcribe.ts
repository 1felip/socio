/**
 * Áudio recebido → texto (T18). Só transcreve: o texto segue pelo mesmo caminho de uma
 * mensagem escrita (dado não confiável, sem ação sem aprovação).
 */
import { generateObject, loadPrompt } from '@socio/llm';
import { z } from 'zod';

export const VOICE_AGENT = 'voice';
/** Nota de voz do WhatsApp (Opus) usa ~0,2 MB por minuto: 2 MB já passam de 5 minutos. */
export const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
/** Igual ao teto de `text` do AgentRequest. */
export const MAX_TRANSCRIPT_CHARS = 4000;

export type AudioType = 'audio/ogg' | 'audio/mpeg' | 'audio/aac';

export interface VoiceAudio {
  data: Uint8Array;
  mediaType: AudioType;
}

export const VoiceTranscript = z.object({
  understood: z.boolean(),
  text: z.string(),
});

/** Tipo pelo conteúdo. Nota de voz do WhatsApp é OGG; MP3 e AAC são arquivos encaminhados. */
export function sniffAudioType(data: Uint8Array): AudioType | null {
  const ascii = (s: string) => [...s].every((c, i) => data[i] === c.charCodeAt(0));
  if (ascii('OggS')) return 'audio/ogg';
  if (ascii('ID3')) return 'audio/mpeg';
  const b1 = data[1] ?? 0;
  if (data[0] !== 0xff || (b1 & 0xe0) !== 0xe0) return null;
  // Sync de 11 bits: layer 00 é AAC (ADTS, sync de 12 bits); layer 01 é MP3.
  if ((b1 & 0xf6) === 0xf0) return 'audio/aac';
  return (b1 & 0x06) === 0x02 ? 'audio/mpeg' : null;
}

/** Texto falado, ou null se não deu para entender. */
export async function transcribeVoice(
  audio: VoiceAudio,
  opts: { merchantId: string },
): Promise<string | null> {
  const prompt = loadPrompt(VOICE_AGENT, 'transcribe');
  const { object } = await generateObject({
    role: prompt.role,
    system: prompt.body,
    ...(prompt.temperature !== undefined ? { temperature: prompt.temperature } : {}),
    ctx: { merchantId: opts.merchantId, agent: VOICE_AGENT, step: 'transcribe', prompt },
    schema: VoiceTranscript,
    schemaName: 'voice_transcript',
    maxOutputTokens: 2000,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Transcreva este áudio.' },
          { type: 'file', data: audio.data, mediaType: audio.mediaType },
        ],
      },
    ],
  });
  const text = object.text.replace(/\s+/g, ' ').trim().slice(0, MAX_TRANSCRIPT_CHARS);
  return object.understood && text ? text : null;
}
