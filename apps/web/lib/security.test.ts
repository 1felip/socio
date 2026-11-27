/**
 * T21: anti-replay, cooldown, CSRF, tentativas do código SOCIO, limite por loja e purga.
 */
import { configureLlm, MemoryRunStore } from '@socio/llm';
import { signPayload } from '@socio/whatsapp';
import { beforeEach, describe, expect, it } from 'vitest';
import { ReplayGuard, signBody } from './agent-auth.ts';
import { handleAgentPost } from './agent-endpoint.ts';
import {
  createDemoBackend,
  createDemoState,
  DEMO_DEFAULT_PASSWORD,
  DEMO_OWNER_EMAIL,
  type DemoState,
} from './backend/demo.ts';
import type { Backend, CookieJar } from './backend/types.ts';
import { handleDemoReset } from './demo-reset-endpoint.ts';
import { RateLimiter } from './rate-limit.ts';
import { isSameOrigin } from './request-origin.ts';
import { handleReviewsSyncPost } from './reviews-sync-endpoint.ts';
import { handleWhatsAppInbound, TEXTS } from './wa-inbound.ts';
import { handleWhatsAppReviews } from './wa-reviews.ts';
import { linkCodeHash } from './whatsapp-link.ts';

const SECRET = 'segredo-de-teste-com-32-caracteres!';
const APP = 'app-secret-da-meta';
const NOW = new Date('2026-11-27T12:00:00Z');
const TS = String(Math.floor(NOW.getTime() / 1000));

function memoryJar(): CookieJar {
  const data = new Map<string, string>();
  return {
    get: (n) => data.get(n),
    set: (n, v) => void data.set(n, v),
    delete: (n) => void data.delete(n),
  };
}

let state: DemoState;
beforeEach(() => {
  state = createDemoState({});
  configureLlm({
    store: new MemoryRunStore(),
    env: { LLM_FAKE: '1' },
    limits: { perConversationUsd: 1, perMerchantDayUsd: 1 },
  });
});
const merchantId = () => state.merchants[0]?.id as string;
const backend = () => createDemoBackend(state, memoryJar());
const fresh = (extra: Record<string, unknown> = {}) => ({
  backend: backend(),
  env: { N8N_WEBHOOK_SECRET: SECRET, WHATSAPP_APP_SECRET: APP, SESSION_SECRET: SECRET },
  now: () => NOW,
  limiter: new RateLimiter(),
  replay: new ReplayGuard(),
  ...extra,
});

function signedReq(url: string, body: unknown, ts = TS) {
  const raw = JSON.stringify(body);
  return () =>
    new Request(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-socio-timestamp': ts,
        'x-socio-signature': signBody(SECRET, ts, raw),
      },
      body: raw,
    });
}

describe('ReplayGuard', () => {
  it('mesma assinatura passa uma vez; com ou sem prefixo; volta a valer após release', () => {
    const g = new ReplayGuard();
    const sig = 'a'.repeat(64);
    expect(g.claim(sig, 0)).toBe(true);
    expect(g.claim(`sha256=${sig.toUpperCase()}`, 1)).toBe(false);
    g.release(sig);
    expect(g.claim(sig, 2)).toBe(true);
  });

  it('esquece depois da janela (o timestamp velho já é recusado como stale)', () => {
    const g = new ReplayGuard(1000);
    expect(g.claim('b'.repeat(64), 0)).toBe(true);
    expect(g.claim('b'.repeat(64), 1001)).toBe(true);
  });
});

describe('RateLimiter.prune', () => {
  it('limpeza disparada por balde curto não apaga tentativas de código (janela de 30 min)', () => {
    const l = new RateLimiter();
    const link = { limit: 1, windowMs: 30 * 60_000 };
    expect(l.check('wa-link:5511', link, 0).ok).toBe(true);
    // 15 min depois, enche o mapa com chaves de 10 min até disparar a limpeza.
    const t = 15 * 60_000;
    for (let i = 0; i <= 10_001; i++) l.check(`model:${i}`, { limit: 5, windowMs: 600_000 }, t);
    expect(l.check('wa-link:5511', link, t + 1).ok).toBe(false);
  });
});

describe('isSameOrigin', () => {
  const req = (headers: Record<string, string>) =>
    new Request('https://socio.example.com/api/agent', { method: 'POST', headers });
  it('aceita o próprio painel e chamadas sem cabeçalho de navegador', () => {
    expect(isSameOrigin(req({ origin: 'https://socio.example.com' }))).toBe(true);
    expect(isSameOrigin(req({ 'sec-fetch-site': 'same-origin' }))).toBe(true);
    expect(isSameOrigin(req({}))).toBe(true);
  });
  it('recusa outro site, origem opaca e sec-fetch-site cross-site', () => {
    expect(isSameOrigin(req({ origin: 'https://evil.example' }))).toBe(false);
    expect(isSameOrigin(req({ origin: 'null' }))).toBe(false);
    expect(isSameOrigin(req({ 'sec-fetch-site': 'cross-site' }))).toBe(false);
    expect(
      isSameOrigin(req({ 'sec-fetch-site': 'same-site', origin: 'https://socio.example.com' })),
    ).toBe(false);
  });
});

describe('POST /api/whatsapp/reviews', () => {
  const url = 'http://localhost/api/whatsapp/reviews';

  it('replay da mesma chamada assinada: 409 e o Agente não roda de novo', async () => {
    const d = fresh();
    const make = signedReq(url, { merchantId: merchantId() });
    expect((await handleWhatsAppReviews(make(), d)).status).toBe(200);
    expect((await handleWhatsAppReviews(make(), d)).status).toBe(409);
  });

  it('nova assinatura da mesma loja dentro de 2 min: 429; depois, passa', async () => {
    const limiter = new RateLimiter();
    const replay = new ReplayGuard();
    const at = (ms: number) => fresh({ limiter, replay, now: () => new Date(NOW.getTime() + ms) });
    const ts = (ms: number) => String(Math.floor((NOW.getTime() + ms) / 1000));
    const body = { merchantId: merchantId() };
    expect((await handleWhatsAppReviews(signedReq(url, body)(), at(0))).status).toBe(200);
    expect(
      (await handleWhatsAppReviews(signedReq(url, body, ts(60_000))(), at(60_000))).status,
    ).toBe(429);
    expect(
      (await handleWhatsAppReviews(signedReq(url, body, ts(130_000))(), at(130_000))).status,
    ).toBe(200);
  });

  it('falha libera assinatura e cooldown para o retry do n8n', async () => {
    const real = backend();
    let calls = 0;
    const flaky: Backend = {
      ...real,
      approvals: real.approvals,
      conversations: real.conversations,
      publisher: real.publisher,
      reviewPublisher: real.reviewPublisher,
      mode: real.mode,
      async syncReviews(id) {
        calls++;
        if (calls === 1) throw new Error('banco caiu');
        return real.syncReviews(id);
      },
    };
    const d = fresh({ backend: flaky });
    const make = signedReq(url, { merchantId: merchantId() });
    expect((await handleWhatsAppReviews(make(), d)).status).toBe(500);
    expect((await handleWhatsAppReviews(make(), d)).status).toBe(200);
  });
});

describe('POST /api/reviews/sync', () => {
  const url = 'http://localhost/api/reviews/sync';

  it('replay assinado: 409', async () => {
    const d = fresh();
    const make = signedReq(url, { merchantId: merchantId() });
    expect((await handleReviewsSyncPost(make(), d)).status).toBe(200);
    expect((await handleReviewsSyncPost(make(), d)).status).toBe(409);
  });

  it('painel: POST de outro site é 403 mesmo com sessão; clique repetido é 429', async () => {
    const b = backend();
    await b.signIn(DEMO_OWNER_EMAIL, DEMO_DEFAULT_PASSWORD);
    const d = fresh({ backend: b });
    const panel = (origin: string) =>
      new Request(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({ merchantId: merchantId() }),
      });
    expect((await handleReviewsSyncPost(panel('https://evil.example'), d)).status).toBe(403);
    expect((await handleReviewsSyncPost(panel('http://localhost'), d)).status).toBe(200);
    expect((await handleReviewsSyncPost(panel('http://localhost'), d)).status).toBe(429);
  });
});

describe('POST /api/agent', () => {
  const url = 'http://localhost/api/agent';

  it('replay assinado: 409', async () => {
    const d = fresh();
    const make = signedReq(url, { merchantId: merchantId(), channel: 'whatsapp', text: 'oi' });
    expect((await handleAgentPost(make(), d)).status).toBe(200);
    expect((await handleAgentPost(make(), d)).status).toBe(409);
  });

  it('painel: POST de outro site é 403 antes de qualquer coisa', async () => {
    const b = backend();
    await b.signIn(DEMO_OWNER_EMAIL, DEMO_DEFAULT_PASSWORD);
    const res = await handleAgentPost(
      new Request(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
        body: JSON.stringify({ merchantId: merchantId(), channel: 'panel', text: 'oi' }),
      }),
      fresh({ backend: b }),
    );
    expect(res.status).toBe(403);
  });

  it('painel: limite por loja vale mesmo trocando de IP', async () => {
    const b = backend();
    await b.signIn(DEMO_OWNER_EMAIL, DEMO_DEFAULT_PASSWORD);
    const d = fresh({
      backend: b,
      env: { N8N_WEBHOOK_SECRET: SECRET, RATE_LIMIT_MERCHANT_PER_10MIN: '2' },
    });
    const from = (ip: string) =>
      new Request(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
        body: JSON.stringify({ merchantId: merchantId(), channel: 'panel', text: 'oi' }),
      });
    expect((await handleAgentPost(from('1.1.1.1'), d)).status).toBe(200);
    expect((await handleAgentPost(from('2.2.2.2'), d)).status).toBe(200);
    expect((await handleAgentPost(from('3.3.3.3'), d)).status).toBe(429);
  });
});

describe('código SOCIO pelo WhatsApp', () => {
  const WA = '5511955554444';
  let n = 0;
  function inbound(text: string) {
    const raw = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'WABA',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: { display_phone_number: '15550000000', phone_number_id: '1' },
                messages: [
                  {
                    id: `wamid.link.${++n}`,
                    timestamp: TS,
                    from: WA,
                    type: 'text',
                    text: { body: text },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    return new Request('http://localhost/api/whatsapp/inbound', {
      method: 'POST',
      headers: {
        'x-socio-timestamp': TS,
        'x-socio-signature': signBody(SECRET, TS, raw),
        'x-hub-signature-256': signPayload(APP, raw),
      },
      body: raw,
    });
  }

  it('depois de 5 chutes errados, nem o código certo confirma (resposta sempre genérica)', async () => {
    const owner = state.members[0] as DemoState['members'][number];
    Object.assign(owner, {
      whatsappPhone: WA,
      whatsappVerifiedAt: null,
      whatsappCode: {
        hash: linkCodeHash(WA, '424242'),
        expiresAt: new Date(NOW.getTime() + 60_000),
      },
    });
    const d = fresh();
    for (let i = 0; i < 5; i++) {
      const r = await (await handleWhatsAppInbound(inbound(`SOCIO 00000${i}`), d)).json();
      expect(r.replies[0].text).toBe(TEXTS.unknown);
    }
    const blocked = await (await handleWhatsAppInbound(inbound('SOCIO 424242'), d)).json();
    expect(blocked.replies[0].text).toBe(TEXTS.unknown);
    expect(owner.whatsappVerifiedAt).toBeNull();
  });

  it('código certo dentro do limite confirma', async () => {
    const owner = state.members[0] as DemoState['members'][number];
    Object.assign(owner, {
      whatsappPhone: WA,
      whatsappVerifiedAt: null,
      whatsappCode: {
        hash: linkCodeHash(WA, '424242'),
        expiresAt: new Date(NOW.getTime() + 60_000),
      },
    });
    const r = await (await handleWhatsAppInbound(inbound('SOCIO 424242'), fresh())).json();
    expect(r.replies[0].text).toBe(TEXTS.linked);
  });
});

describe('cron diário: purga de wa_inbound_messages', () => {
  it('apaga wamids com mais de 8 dias e mantém os recentes', async () => {
    const day = 86_400_000;
    state.inboundSeen.set('wamid.velho', new Date(NOW.getTime() - 9 * day));
    state.inboundSeen.set('wamid.recente', new Date(NOW.getTime() - 6 * day));
    const res = await handleDemoReset(
      new Request('http://localhost/api/cron/demo-reset', {
        headers: { authorization: `Bearer ${SECRET}` },
      }),
      { backend: backend(), env: { CRON_SECRET: SECRET }, now: () => NOW },
    );
    expect(res.status).toBe(200);
    expect((await res.json()).purged).toBe(1);
    expect(state.inboundSeen.has('wamid.velho')).toBe(false);
  });
});
