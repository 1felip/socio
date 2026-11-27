/**
 * Rate limit por IP para as rotas que chamam modelo (foto do cardápio, Analista, /api/agent,
 * sync de avaliações pelo painel).
 *
 * Janela deslizante em memória, por processo. Na Vercel cada instância tem o seu contador:
 * é uma trava contra abuso da demo, não um limite exato. O teto de custo em dinheiro continua
 * sendo o de packages/llm (COST_LIMIT_USD_PER_MERCHANT_DAY), que vale para todas as instâncias.
 */

type Env = Record<string, string | undefined>;

/**
 * - model / upload: por IP (painel) ou por loja (WhatsApp).
 * - merchant: por loja no painel, somado ao limite por IP (vários IPs na mesma loja).
 * - link: tentativas do código "SOCIO 123456" por número de WhatsApp.
 */
export type RateBucket = 'model' | 'upload' | 'merchant' | 'link';

export interface RateRule {
  limit: number;
  windowMs: number;
}

/**
 * Padrões: 20 chamadas de modelo e 5 fotos por IP a cada 10 min; 60 chamadas por loja a cada
 * 10 min; 5 tentativas de código por número a cada 30 min (o código vale 30 min, então um
 * chute tem no máximo 5 em 1 milhão de chances por código).
 */
export const DEFAULT_RULES: Record<RateBucket, RateRule> = {
  model: { limit: 20, windowMs: 10 * 60_000 },
  upload: { limit: 5, windowMs: 10 * 60_000 },
  merchant: { limit: 60, windowMs: 10 * 60_000 },
  link: { limit: 5, windowMs: 30 * 60_000 },
};

const ENV_KEYS: Record<RateBucket, string> = {
  model: 'RATE_LIMIT_MODEL_PER_10MIN',
  upload: 'RATE_LIMIT_UPLOAD_PER_10MIN',
  merchant: 'RATE_LIMIT_MERCHANT_PER_10MIN',
  link: 'RATE_LIMIT_LINK_PER_30MIN',
};

export function ruleFor(bucket: RateBucket, env: Env = process.env): RateRule {
  const base = DEFAULT_RULES[bucket];
  const raw = Number(env[ENV_KEYS[bucket]]);
  return Number.isInteger(raw) && raw > 0 ? { ...base, limit: raw } : base;
}

export interface RateResult {
  ok: boolean;
  remaining: number;
  /** Segundos até liberar a próxima chamada (0 se ok). */
  retryAfter: number;
}

/** Máximo de chaves guardadas; passou disso, limpa as expiradas (e no pior caso tudo). */
const MAX_KEYS = 10_000;

export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  /** Janela de cada chave: a limpeza não pode encurtar a de outro balde (link = 30 min). */
  private readonly windows = new Map<string, number>();

  check(key: string, rule: RateRule, now = Date.now()): RateResult {
    this.windows.set(key, Math.max(this.windows.get(key) ?? 0, rule.windowMs));
    const since = now - rule.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > since);
    if (list.length >= rule.limit) {
      this.hits.set(key, list);
      const oldest = list[0] ?? now;
      return {
        ok: false,
        remaining: 0,
        retryAfter: Math.ceil((oldest + rule.windowMs - now) / 1000),
      };
    }
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > MAX_KEYS) this.prune(now);
    return { ok: true, remaining: rule.limit - list.length, retryAfter: 0 };
  }

  /** Desfaz a chamada mais recente da chave (o pedido falhou e não deve contar). */
  undo(key: string): void {
    const list = this.hits.get(key);
    if (!list?.length) return;
    list.pop();
    if (list.length === 0) this.hits.delete(key);
  }

  private prune(now: number): void {
    for (const [k, v] of this.hits) {
      const since = now - (this.windows.get(k) ?? 0);
      if (!v.some((t) => t > since)) {
        this.hits.delete(k);
        this.windows.delete(k);
      }
    }
    // Ainda cheio: descarta só chaves de janela curta; as de tentativa de código (link) ficam.
    if (this.hits.size > MAX_KEYS) {
      for (const [k, w] of this.windows) {
        if (w < DEFAULT_RULES.link.windowMs) {
          this.hits.delete(k);
          this.windows.delete(k);
        }
      }
    }
    // Teto duro de memória: só chega aqui com uma enxurrada de números diferentes.
    if (this.hits.size > 2 * MAX_KEYS) this.reset();
  }

  reset(): void {
    this.hits.clear();
    this.windows.clear();
  }
}

const KEY = Symbol.for('socio.rateLimiter');

export function sharedLimiter(): RateLimiter {
  const g = globalThis as { [KEY]?: RateLimiter };
  g[KEY] ??= new RateLimiter();
  return g[KEY];
}

/**
 * IP do cliente. Na Vercel, x-forwarded-for é montado pela própria plataforma (o primeiro é o
 * cliente); x-real-ip é o reserva. Sem nenhum, tudo cai no mesmo balde "unknown".
 */
export function clientIp(headers: Pick<Headers, 'get'>): string {
  const fwd = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = fwd || headers.get('x-real-ip')?.trim() || 'unknown';
  return ip.slice(0, 64);
}

export function rateLimitMessage(retryAfter: number): string {
  const min = Math.max(1, Math.ceil(retryAfter / 60));
  return `Muitos pedidos seguidos. Tente de novo em ${min} min.`;
}

export interface LimitOptions {
  env?: Env;
  limiter?: RateLimiter;
  now?: number;
}

/** Atalho: confere o balde para o IP dos headers. */
export function limitByIp(
  headers: Pick<Headers, 'get'>,
  bucket: RateBucket,
  opts: LimitOptions = {},
): RateResult {
  return limitByKey(`${bucket}:${clientIp(headers)}`, bucket, opts);
}

/** Mesmo balde, chave livre (loja, número de WhatsApp...). */
export function limitByKey(key: string, bucket: RateBucket, opts: LimitOptions = {}): RateResult {
  const limiter = opts.limiter ?? sharedLimiter();
  return limiter.check(key, ruleFor(bucket, opts.env), opts.now);
}

/**
 * Intervalo mínimo entre sincronizações de avaliações da mesma loja (n8n ou painel). O n8n
 * chama de hora em hora; mais que isso é replay, clique repetido ou abuso de custo.
 */
export const REVIEWS_SYNC_COOLDOWN: RateRule = { limit: 1, windowMs: 2 * 60_000 };

export function reviewsSyncCooldown(
  merchantId: string,
  opts: Omit<LimitOptions, 'env'> = {},
): RateResult {
  const limiter = opts.limiter ?? sharedLimiter();
  return limiter.check(`reviews-sync:${merchantId}`, REVIEWS_SYNC_COOLDOWN, opts.now);
}

/** Sync falhou: libera o cooldown para a próxima tentativa. */
export function releaseReviewsSyncCooldown(merchantId: string, limiter?: RateLimiter): void {
  (limiter ?? sharedLimiter()).undo(`reviews-sync:${merchantId}`);
}

export function cooldownMessage(retryAfter: number): string {
  const s = Math.max(1, retryAfter);
  return s < 60
    ? `Acabei de sincronizar. Tente de novo em ${s} s.`
    : `Acabei de sincronizar. Tente de novo em ${Math.ceil(s / 60)} min.`;
}
