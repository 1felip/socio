/**
 * Núcleo do POST /api/agent, separado da rota para testar sem Next.
 *
 * Dois jeitos de entrar:
 * - n8n: assinatura HMAC (lib/agent-auth.ts). Confia no merchantId do corpo, que o n8n
 *   resolveu pelo número do WhatsApp.
 * - painel: sessão. O usuário precisa ser membro da loja; canal vira `panel` e a conversa
 *   é a do próprio usuário.
 */
import {
  analystIntentHandler,
  createOrchestrator,
  InvalidAgentRequest,
  type OrchestratorDeps,
  promoIntentHandler,
} from '@socio/agents';
import {
  type ReplayGuard,
  SIGNATURE_HEADER,
  sharedReplayGuard,
  TIMESTAMP_HEADER,
  verifySignature,
} from './agent-auth.ts';
import type { Backend } from './backend/types.ts';
import { errorName } from './log.ts';
import { limitByIp, limitByKey, type RateLimiter, rateLimitMessage } from './rate-limit.ts';
import { isSameOrigin } from './request-origin.ts';

export const MAX_BODY_BYTES = 16 * 1024;

type Env = Record<string, string | undefined>;

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

export interface AgentEndpointDeps {
  backend: Backend;
  env?: Env;
  now?: () => Date;
  /** Testes injetam handlers e tetos. */
  orchestrator?: Partial<Pick<OrchestratorDeps, 'handlers' | 'limits'>>;
  /** Rate limit por IP do caminho do painel (testes injetam o seu). */
  limiter?: RateLimiter;
  /** Anti-replay da assinatura do n8n (testes injetam o seu). */
  replay?: ReplayGuard;
}

export async function handleAgentPost(req: Request, deps: AgentEndpointDeps): Promise<Response> {
  const env = deps.env ?? process.env;
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY_BYTES) return error(413, 'Mensagem grande demais.');
  const raw = await req.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    return error(413, 'Mensagem grande demais.');
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return error(400, 'JSON inválido.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return error(400, 'JSON inválido.');
  }
  let input = body as Record<string, unknown>;

  const signature = req.headers.get(SIGNATURE_HEADER);
  const replay = deps.replay ?? sharedReplayGuard();
  if (signature !== null) {
    const check = verifySignature({
      secret: env.N8N_WEBHOOK_SECRET,
      signature,
      timestamp: req.headers.get(TIMESTAMP_HEADER),
      body: raw,
      ...(deps.now ? { now: deps.now() } : {}),
    });
    if (!check.ok) return error(401, 'Assinatura inválida.');
    // Mensagem assinada capturada não roda o orquestrador de novo (custo, aprovações duplicadas).
    if (!replay.claim(signature, (deps.now?.() ?? new Date()).getTime())) {
      return error(409, 'Chamada repetida.');
    }
  } else {
    // Painel usa cookie: POST vindo de outro site é CSRF, mesmo com sessão válida.
    if (!isSameOrigin(req)) return error(403, 'Origem não permitida.');
    // n8n assinado não passa aqui: o limite é para quem chega pelo navegador.
    const limits = { env, ...(deps.limiter ? { limiter: deps.limiter } : {}) };
    const rate = limitByIp(req.headers, 'model', limits);
    if (!rate.ok) return error(429, rateLimitMessage(rate.retryAfter));
    const user = await deps.backend.currentUser();
    if (!user) return error(401, 'Faça login.');
    const merchants = await deps.backend.merchantsFor(user.id);
    if (!merchants.some((m) => m.id === input.merchantId)) {
      return error(403, 'Você não tem acesso a essa loja.');
    }
    // Além do IP: vários navegadores na mesma loja somam no balde da loja.
    const perMerchant = limitByKey(`merchant:${String(input.merchantId)}`, 'merchant', limits);
    if (!perMerchant.ok) return error(429, rateLimitMessage(perMerchant.retryAfter));
    input = { ...input, channel: 'panel', externalRef: user.id };
  }

  const orchestrator = createOrchestrator({
    approvals: deps.backend.approvals,
    conversations: deps.backend.conversations,
    ...(deps.now ? { now: deps.now } : {}),
    ...deps.orchestrator,
    handlers: {
      analista: analystIntentHandler((merchantId, question) =>
        deps.backend.askAnalyst(merchantId, question),
      ),
      campanhas: promoIntentHandler({
        approvals: deps.backend.approvals,
        data: deps.backend.promoData,
        ...(deps.now ? { now: deps.now } : {}),
      }),
      ...deps.orchestrator?.handlers,
    },
  });
  try {
    return Response.json(await orchestrator.handle(input));
  } catch (err) {
    if (err instanceof InvalidAgentRequest) return error(400, err.message);
    // Falha transitória: o retry do n8n (mesmos headers) precisa passar.
    if (signature !== null) replay.release(signature);
    console.error('[api/agent]', errorName(err));
    return error(500, 'Não consegui responder agora. Tente de novo em instantes.');
  }
}
