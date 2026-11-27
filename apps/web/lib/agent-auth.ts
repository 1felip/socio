/**
 * Assinatura das chamadas do n8n para /api/*:
 *   X-Socio-Timestamp: segundos Unix
 *   X-Socio-Signature: hex(HMAC-SHA256(N8N_WEBHOOK_SECRET, `${timestamp}.${corpoBruto}`))
 * O timestamp entra na assinatura e vale ±5 min: corpo capturado não serve para replay longo.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_HEADER = 'x-socio-signature';
export const TIMESTAMP_HEADER = 'x-socio-timestamp';
export const MAX_SKEW_SECONDS = 300;

export function signBody(secret: string, timestamp: string, body: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

export type SignatureCheck =
  | { ok: true }
  | { ok: false; reason: 'no_secret' | 'missing' | 'stale' | 'mismatch' };

export function verifySignature(input: {
  secret: string | undefined;
  signature: string | null;
  timestamp: string | null;
  body: string;
  now?: Date;
}): SignatureCheck {
  // Sem segredo configurado, nunca aceita: falha fechada.
  if (!input.secret || input.secret.length < 16) return { ok: false, reason: 'no_secret' };
  if (!input.signature || !input.timestamp || !/^\d{1,12}$/.test(input.timestamp)) {
    return { ok: false, reason: 'missing' };
  }
  const nowS = Math.floor((input.now ?? new Date()).getTime() / 1000);
  if (Math.abs(nowS - Number(input.timestamp)) > MAX_SKEW_SECONDS) {
    return { ok: false, reason: 'stale' };
  }
  const given = input.signature
    .trim()
    .replace(/^sha256=/i, '')
    .toLowerCase();
  const expected = signBody(input.secret, input.timestamp, input.body);
  if (!/^[0-9a-f]{64}$/.test(given)) return { ok: false, reason: 'mismatch' };
  const ok = timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(expected, 'hex'));
  return ok ? { ok: true } : { ok: false, reason: 'mismatch' };
}

/**
 * Anti-replay: cada assinatura válida só passa uma vez dentro da janela de ±5 min. Fora dela o
 * timestamp já é recusado como `stale`, então basta lembrar por 2 × MAX_SKEW_SECONDS.
 *
 * Em memória, por instância (como o rate limit). Na Vercel um replay pode cair em outra
 * instância; o cooldown por loja dos endpoints cobre esse caso. Quando o processamento falha,
 * o endpoint chama `release` para o retry do n8n (mesmos headers) não ser barrado.
 */
export class ReplayGuard {
  private readonly seen = new Map<string, number>();

  constructor(private readonly ttlMs = 2 * MAX_SKEW_SECONDS * 1000) {}

  /** true na primeira vez; false se a mesma assinatura já passou e ainda vale. */
  claim(signature: string, now = Date.now()): boolean {
    const key = normalize(signature);
    const until = this.seen.get(key);
    if (until !== undefined && until > now) return false;
    this.seen.set(key, now + this.ttlMs);
    if (this.seen.size > 10_000) this.prune(now);
    return true;
  }

  release(signature: string): void {
    this.seen.delete(normalize(signature));
  }

  private prune(now: number): void {
    for (const [k, until] of this.seen) if (until <= now) this.seen.delete(k);
    if (this.seen.size > 10_000) this.seen.clear();
  }
}

function normalize(signature: string): string {
  return signature
    .trim()
    .replace(/^sha256=/i, '')
    .toLowerCase();
}

const REPLAY_KEY = Symbol.for('socio.replayGuard');

export function sharedReplayGuard(): ReplayGuard {
  const g = globalThis as { [REPLAY_KEY]?: ReplayGuard };
  g[REPLAY_KEY] ??= new ReplayGuard();
  return g[REPLAY_KEY];
}
