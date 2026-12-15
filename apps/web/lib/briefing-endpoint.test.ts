import { beforeEach, describe, expect, it } from 'vitest';
import { ReplayGuard, signBody } from './agent-auth.ts';
import {
  createDemoBackend,
  createDemoState,
  DEMO_DEFAULT_PASSWORD,
  DEMO_OWNER_EMAIL,
  type DemoState,
} from './backend/demo.ts';
import type { CookieJar } from './backend/types.ts';
import {
  handleBriefingAudioGet,
  handleBriefingGet,
  handleBriefingPost,
} from './briefing-endpoint.ts';
import { RateLimiter } from './rate-limit.ts';

const SECRET = 'segredo-de-teste-com-32-caracteres!';
const NOW = new Date('2026-11-10T13:00:00Z');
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
let limiter: RateLimiter;
beforeEach(() => {
  state = createDemoState({});
  limiter = new RateLimiter();
});
const merchantId = () => state.merchants[0]?.id as string;

const deps = (backend = createDemoBackend(state, memoryJar())) => ({
  backend,
  env: { N8N_WEBHOOK_SECRET: SECRET },
  now: () => NOW,
  limiter,
  replay: new ReplayGuard(),
});

function post(raw: string, headers: Record<string, string> = {}) {
  return new Request(`http://localhost/api/briefing/${merchantId()}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: raw,
  });
}

function signed(body: unknown, secret = SECRET) {
  const raw = JSON.stringify(body);
  return post(raw, { 'x-socio-timestamp': TS, 'x-socio-signature': signBody(secret, TS, raw) });
}

async function loggedIn() {
  const backend = createDemoBackend(state, memoryJar());
  await backend.signIn(DEMO_OWNER_EMAIL, DEMO_DEFAULT_PASSWORD);
  return backend;
}

describe('POST /api/briefing/:merchantId', () => {
  it('n8n assinado: gera texto e áudio de ontem com menos de 60 s', async () => {
    const res = await handleBriefingPost(
      signed({ merchantId: merchantId() }),
      merchantId(),
      deps(),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.day).toMatch(/^\d{4}-\d{2}-\d{2}$/); // ontem pelo relógio real
    expect(body.scriptSource).toBe('template');
    expect(body.script).toContain('38 pedidos');
    expect(body.durationSec).toBeGreaterThan(0);
    expect(body.durationSec).toBeLessThan(60);
    expect(body.audioUrl).toBe(`/api/briefing/${merchantId()}/audio?day=${body.day}`);
  });

  it('assinatura errada, ausente sem sessão ou de outra loja: recusa', async () => {
    const id = merchantId();
    expect(
      (await handleBriefingPost(signed({ merchantId: id }, 'x'.repeat(40)), id, deps())).status,
    ).toBe(401);
    expect((await handleBriefingPost(post('{}'), id, deps())).status).toBe(401);
    const other = signed({ merchantId: 'outra-loja' });
    expect((await handleBriefingPost(other, id, deps())).status).toBe(400);
  });

  it('painel: membro gera; outra loja 403; segunda chamada cai no cooldown', async () => {
    const backend = await loggedIn();
    const res = await handleBriefingPost(post('{}'), merchantId(), deps(backend));
    expect(res.status).toBe(200);
    expect((await handleBriefingPost(post('{}'), merchantId(), deps(backend))).status).toBe(429);
    const denied = await handleBriefingPost(post('{}'), 'loja-de-outro', deps(backend));
    expect(denied.status).toBe(403);
  });

  it('POST de outro site é recusado mesmo com sessão', async () => {
    const backend = await loggedIn();
    const req = post('{}', { origin: 'https://malicioso.example' });
    expect((await handleBriefingPost(req, merchantId(), deps(backend))).status).toBe(403);
  });
});

describe('GET do briefing e do áudio', () => {
  it('membro lê o último briefing e toca o áudio; sem sessão 401', async () => {
    const backend = await loggedIn();
    expect((await handleBriefingGet(merchantId(), deps(backend))).status).toBe(404);
    await handleBriefingPost(post('{}'), merchantId(), deps(backend));

    const res = await handleBriefingGet(merchantId(), deps(backend));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.metrics.sales.ordersCount).toBe(38);

    const day = body.day as string;
    const audio = await handleBriefingAudioGet(merchantId(), day, deps(backend));
    expect(audio.status).toBe(200);
    expect(audio.headers.get('content-type')).toBe('audio/wav');
    expect((await audio.arrayBuffer()).byteLength).toBeGreaterThan(44);

    expect((await handleBriefingAudioGet(merchantId(), '../x', deps(backend))).status).toBe(400);
    expect((await handleBriefingGet(merchantId(), deps())).status).toBe(401);
  });
});
