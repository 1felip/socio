import { configureLlm, MemoryRunStore, setFakeResponder } from '@socio/llm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_TRANSCRIPT_CHARS, sniffAudioType, transcribeVoice } from './transcribe.ts';

const audio = { data: new TextEncoder().encode('OggS....'), mediaType: 'audio/ogg' as const };
let store: MemoryRunStore;

beforeEach(() => {
  store = new MemoryRunStore();
  configureLlm({
    store,
    env: { LLM_FAKE: '1' },
    limits: { perConversationUsd: 1, perMerchantDayUsd: 1 },
  });
});
afterEach(() => setFakeResponder(undefined));

describe('sniffAudioType', () => {
  it('reconhece pelo conteúdo e recusa o resto', () => {
    expect(sniffAudioType(audio.data)).toBe('audio/ogg');
    expect(sniffAudioType(new Uint8Array([0x49, 0x44, 0x33, 4]))).toBe('audio/mpeg');
    expect(sniffAudioType(new Uint8Array([0xff, 0xfb, 0x90]))).toBe('audio/mpeg');
    expect(sniffAudioType(new Uint8Array([0xff, 0xf1, 0x50]))).toBe('audio/aac');
    expect(sniffAudioType(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull(); // JPEG
    expect(sniffAudioType(new Uint8Array())).toBeNull();
  });
});

describe('transcribeVoice', () => {
  it('usa o papel audio, manda o arquivo e registra a execução', async () => {
    let seen = '';
    setFakeResponder((req) => {
      expect(req.role).toBe('audio');
      seen = req.prompt;
      return JSON.stringify({ understood: true, text: ' Quanto vendi\nontem? ' });
    });
    expect(await transcribeVoice(audio, { merchantId: 'm1' })).toBe('Quanto vendi ontem?');
    expect(seen).toContain('audio/ogg');
    expect(store.runs).toHaveLength(1);
    expect(store.runs[0]).toMatchObject({ agent: 'voice', step: 'transcribe', status: 'ok' });
  });

  it('áudio incompreensível ou vazio vira null; texto longo é cortado', async () => {
    setFakeResponder(() => JSON.stringify({ understood: false, text: 'chiado' }));
    expect(await transcribeVoice(audio, { merchantId: 'm1' })).toBeNull();
    setFakeResponder(() => JSON.stringify({ understood: true, text: '  ' }));
    expect(await transcribeVoice(audio, { merchantId: 'm1' })).toBeNull();
    setFakeResponder(() => JSON.stringify({ understood: true, text: 'a'.repeat(9000) }));
    expect(await transcribeVoice(audio, { merchantId: 'm1' })).toHaveLength(MAX_TRANSCRIPT_CHARS);
  });
});
