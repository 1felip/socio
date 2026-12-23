/**
 * Núcleo de /api/briefing/:merchantId (T18).
 *
 * POST: gera o briefing de ontem (números → roteiro → voz → Storage) e devolve texto + URL.
 *   - n8n (10h): assinatura HMAC; o corpo assinado traz { merchantId } igual ao da URL.
 *   - painel: sessão de membro da loja ("gerar agora").
 * GET: último briefing da loja (texto e URL do áudio), só para membros.
 *   - chamada do n8n recebe também `replies` (texto do briefing para cada dono com WhatsApp
 *     verificado), que o workflow briefing-daily entrega pelo wa-buttons.
 * GET .../audio?day=: áudio guardado em memória (modo demo).
 * Nada aqui escreve na loja do iFood.
 */
import { CostLimitError } from '@socio/llm';
import {
  type ReplayGuard,
  SIGNATURE_HEADER,
  sharedReplayGuard,
  TIMESTAMP_HEADER,
  verifySignature,
} from './agent-auth.ts';
import type { Backend } from './backend/types.ts';
import { errorName } from './log.ts';
import {
  cooldownMessage,
  limitByIp,
  type RateLimiter,
  type RateRule,
  rateLimitMessage,
  sharedLimiter,
} from './rate-limit.ts';
import { isSameOrigin } from './request-origin.ts';
import type { OutboundReply } from './wa-inbound.ts';

export const MAX_BRIEFING_BODY_BYTES = 1024;
/** Um briefing por loja a cada 5 min (cada um gasta voz e modelo). */
export const BRIEFING_COOLDOWN: RateRule = { limit: 1, windowMs: 5 * 60_000 };

export function briefingCooldownKey(merchantId: string): string {
  return `briefing:${merchantId}`;
}

const MERCHANT_RE = /^[A-Za-z0-9-]{1,64}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Limite de corpo de texto da Cloud API. */
const WHATSAPP_TEXT_MAX = 4096;

/** Mensagem de WhatsApp com o briefing. Link do áudio só se for absoluto (URL assinada do Storage). */
export function briefingMessage(script: string, audioUrl: string | null): string {
  const link = audioUrl?.startsWith('https://') ? `\n\nOuça em áudio: ${audioUrl}` : '';
  const head = 'Bom dia! Seu resumo de ontem:\n\n';
  return (head + script).slice(0, WHATSAPP_TEXT_MAX - link.length) + link;
}

type Env = Record<string, string | undefined>;

export interface BriefingDeps {
  backend: Backend;
  env?: Env;
  now?: () => Date;
  limiter?: RateLimiter;
  replay?: ReplayGuard;
}

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/** Sessão do painel com acesso à loja. Devolve a resposta de erro ou null se ok. */
async function requireMember(backend: Backend, merchantId: string): Promise<Response | null> {
  const user = await backend.currentUser();
  if (!user) return error(401, 'Faça login.');
  const merchants = await backend.merchantsFor(user.id);
  if (!merchants.some((m) => m.id === merchantId)) {
    return error(403, 'Você não tem acesso a essa loja.');
  }
  return null;
}

export async function handleBriefingPost(
  req: Request,
  merchantId: string,
  deps: BriefingDeps,
): Promise<Response> {
  const env = deps.env ?? process.env;
  if (!MERCHANT_RE.test(merchantId)) return error(400, 'Loja inválida.');
  if (Number(req.headers.get('content-length') ?? '0') > MAX_BRIEFING_BODY_BYTES) {
    return error(413, 'Corpo grande demais.');
  }
  const raw = await req.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BRIEFING_BODY_BYTES) {
    return error(413, 'Corpo grande demais.');
  }

  const signature = req.headers.get(SIGNATURE_HEADER);
  if (signature === null && !isSameOrigin(req)) return error(403, 'Origem não permitida.');

  if (signature !== null) {
    const check = verifySignature({
      secret: env.N8N_WEBHOOK_SECRET,
      signature,
      timestamp: req.headers.get(TIMESTAMP_HEADER),
      body: raw,
      ...(deps.now ? { now: deps.now() } : {}),
    });
    if (!check.ok) return error(401, 'Assinatura inválida.');
    // A URL não entra na assinatura: o corpo assinado precisa apontar a mesma loja.
    let signedId: unknown;
    try {
      signedId = (JSON.parse(raw) as { merchantId?: unknown } | null)?.merchantId;
    } catch {
      return error(400, 'JSON inválido.');
    }
    if (signedId !== merchantId) return error(400, 'merchantId do corpo difere da URL.');
  } else {
    const rate = limitByIp(req.headers, 'model', {
      env,
      ...(deps.limiter ? { limiter: deps.limiter } : {}),
    });
    if (!rate.ok) return error(429, rateLimitMessage(rate.retryAfter));
    const denied = await requireMember(deps.backend, merchantId);
    if (denied) return denied;
  }

  const nowMs = (deps.now?.() ?? new Date()).getTime();
  const replay = deps.replay ?? sharedReplayGuard();
  if (signature !== null && !replay.claim(signature, nowMs)) {
    return error(409, 'Chamada repetida.');
  }
  const limiter = deps.limiter ?? sharedLimiter();
  const key = briefingCooldownKey(merchantId);
  const cooldown = limiter.check(key, BRIEFING_COOLDOWN, nowMs);
  if (!cooldown.ok) {
    if (signature !== null) replay.release(signature);
    return error(429, cooldownMessage(cooldown.retryAfter));
  }

  try {
    const r = await deps.backend.generateBriefing(merchantId);
    const replies: OutboundReply[] = [];
    if (signature !== null) {
      const text = briefingMessage(r.script, r.audioUrl);
      for (const to of await deps.backend.whatsAppOwners(merchantId)) replies.push({ to, text });
    }
    return Response.json({
      merchantId: r.merchantId,
      day: r.day,
      script: r.script,
      scriptSource: r.scriptSource,
      audioUrl: r.audioUrl,
      durationSec: r.durationSec,
      costUsd: r.costUsd,
      ...(signature !== null ? { replies } : {}),
    });
  } catch (err) {
    if (signature !== null) replay.release(signature);
    limiter.undo(key);
    if (err instanceof CostLimitError) return error(429, err.userMessage);
    console.error('[api/briefing]', errorName(err));
    return error(500, 'Não consegui montar o briefing agora. Tento de novo mais tarde.');
  }
}

export async function handleBriefingGet(merchantId: string, deps: BriefingDeps) {
  if (!MERCHANT_RE.test(merchantId)) return error(400, 'Loja inválida.');
  const denied = await requireMember(deps.backend, merchantId);
  if (denied) return denied;
  const r = await deps.backend.latestBriefing(merchantId);
  if (!r) return error(404, 'Ainda não há briefing para esta loja.');
  return Response.json({
    merchantId: r.merchantId,
    day: r.day,
    script: r.script,
    scriptSource: r.scriptSource,
    metrics: r.metrics,
    audioUrl: r.audioUrl,
    durationSec: r.durationSec,
    createdAt: r.createdAt.toISOString(),
  });
}

export async function handleBriefingAudioGet(
  merchantId: string,
  day: string | null,
  deps: BriefingDeps,
): Promise<Response> {
  if (!MERCHANT_RE.test(merchantId)) return error(400, 'Loja inválida.');
  if (!day || !DAY_RE.test(day)) return error(400, 'Dia inválido.');
  const denied = await requireMember(deps.backend, merchantId);
  if (denied) return denied;
  const audio = await deps.backend.briefingAudio(merchantId, day);
  if (!audio) return error(404, 'Áudio não encontrado.');
  return new Response(audio.data.slice().buffer as ArrayBuffer, {
    headers: {
      'content-type': audio.mimeType,
      'cache-control': 'private, max-age=3600',
    },
  });
}
