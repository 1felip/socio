/**
 * Núcleo do GET /api/cron/demo-reset (Vercel Cron, 1x por dia): manutenção diária.
 * 1. Purga os wamids de wa_inbound_messages com mais de 8 dias (a Meta reenvia por até 7;
 *    depois disso o id não serve para nada e só acumula).
 * 2. Restaura as lojas demo.
 *
 * A Vercel manda `Authorization: Bearer <CRON_SECRET>`. Sem CRON_SECRET configurado a rota
 * fica fechada (falha fechada), nunca aberta.
 */
import { timingSafeEqual } from 'node:crypto';
import type { Backend } from './backend/types.ts';
import { errorName } from './log.ts';

type Env = Record<string, string | undefined>;

export const MIN_CRON_SECRET = 16;
export const INBOUND_RETENTION_DAYS = 8;

export function cronAuthorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < MIN_CRON_SECRET || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(header);
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export async function handleDemoReset(
  req: Request,
  deps: { backend: Backend; env?: Env; now?: () => Date },
): Promise<Response> {
  const env = deps.env ?? process.env;
  if (!cronAuthorized(req.headers.get('authorization'), env.CRON_SECRET)) {
    return Response.json({ error: 'Não autorizado.' }, { status: 401 });
  }
  const now = deps.now?.() ?? new Date();
  // Independente do reset: uma falha num não impede o outro.
  let purged: number | null = null;
  try {
    purged = await deps.backend.purgeInboundMessages(
      new Date(now.getTime() - INBOUND_RETENTION_DAYS * 86_400_000),
    );
  } catch (err) {
    console.error('[cron/purge-inbound]', errorName(err));
  }
  try {
    const out = await deps.backend.resetDemo();
    return Response.json({ mode: deps.backend.mode, ...out, purged });
  } catch (err) {
    console.error('[cron/demo-reset]', errorName(err));
    return Response.json({ error: 'Falha ao restaurar a demo.', purged }, { status: 500 });
  }
}
