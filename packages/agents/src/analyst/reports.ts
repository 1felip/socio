/**
 * Relatórios prontos nas views v_* (role analyst_ro, escopo da loja). SQL fixo: de fora só
 * entram datas e fuso já validados. Usado pelo MCP (analytics_query), onde não há SQL livre.
 */
import type { AnalystDb, AnalystRow } from './db.ts';
import { validateAnalystSql } from './guard.ts';
import { DEFAULT_TIMEZONE } from './pipeline.ts';

export const REPORT_NAMES = ['vendas_por_dia', 'itens_mais_vendidos', 'avaliacoes'] as const;
export type ReportName = (typeof REPORT_NAMES)[number];

/** Um ano (com folga para bissexto): mantém a resposta curta para o modelo. */
export const MAX_REPORT_DAYS = 366;
export const MAX_REPORT_ITEMS = 20;

export interface ReportPeriod {
  /** AAAA-MM-DD, inclusivo, no dia local da loja. */
  beginDate: string;
  endDate: string;
}

export class ReportPeriodError extends Error {
  override readonly name = 'ReportPeriodError';
}

const TZ_RE = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/;

/** Data de calendário de verdade (2026-02-30 não passa) → ms em UTC. */
function dayMs(day: string): number {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : Number.NaN;
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== day) {
    throw new ReportPeriodError('Data inválida. Use AAAA-MM-DD.');
  }
  return ms;
}

function checkPeriod({ beginDate, endDate }: ReportPeriod): void {
  const days = (dayMs(endDate) - dayMs(beginDate)) / 86_400_000 + 1;
  if (days < 1) throw new ReportPeriodError('A data inicial precisa vir antes da final.');
  if (days > MAX_REPORT_DAYS) throw new ReportPeriodError('Período longo demais: use até um ano.');
}

function reportSql(name: ReportName, p: ReportPeriod, timeZone: string): string {
  const between = `between '${p.beginDate}' and '${p.endDate}'`;
  switch (name) {
    case 'vendas_por_dia':
      return `select day::text as day, orders_count, cancelled_count, total_cents, avg_ticket_cents
        from v_sales_daily where day ${between} order by day limit ${MAX_REPORT_DAYS}`;
    case 'itens_mais_vendidos':
      return `select item_name, sum(units_sold) as units_sold, sum(revenue_cents) as revenue_cents
        from v_item_sales_daily where day ${between}
        group by item_name order by units_sold desc, revenue_cents desc, item_name
        limit ${MAX_REPORT_ITEMS}`;
    case 'avaliacoes':
      return `select rating, count(*) as reviews_count,
          count(*) filter (where not has_reply) as unanswered_count
        from v_reviews where (reviewed_at at time zone '${timeZone}')::date ${between}
        group by rating order by rating desc`;
  }
}

export async function runReport(
  db: AnalystDb,
  input: ReportPeriod & { merchantId: string; report: ReportName; timeZone?: string },
): Promise<AnalystRow[]> {
  checkPeriod(input);
  const timeZone = input.timeZone ?? DEFAULT_TIMEZONE;
  if (!TZ_RE.test(timeZone)) throw new Error('fuso inválido');
  // Mesmo validador do SQL do modelo, por garantia.
  const guard = await validateAnalystSql(reportSql(input.report, input, timeZone));
  if (!guard.ok) throw new Error(`SQL do relatório recusado: ${guard.reason}`);
  return (await db.query(input.merchantId, guard.sql)).rows;
}
