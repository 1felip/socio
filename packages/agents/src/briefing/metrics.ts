/**
 * Números do briefing: SQL fixo nas views v_* do Analista (role analyst_ro, escopo da loja).
 * Nada aqui vem do modelo; o SQL passa pelo mesmo validador por garantia.
 */
import type { AnalystDb, AnalystRow } from '../analyst/db.ts';
import { validateAnalystSql } from '../analyst/guard.ts';
import { DEFAULT_TIMEZONE } from '../analyst/pipeline.ts';

export interface DaySales {
  ordersCount: number;
  cancelledCount: number;
  totalCents: number;
  avgTicketCents: number;
}

export interface TopItem {
  name: string;
  units: number;
  revenueCents: number;
}

export interface BriefingMetrics {
  /** Dia (local da loja) que o briefing resume: AAAA-MM-DD. */
  day: string;
  sales: DaySales;
  /** Mesmo dia da semana anterior, para comparar. */
  lastWeek: DaySales;
  topItems: TopItem[];
  reviews: {
    count: number;
    avgRating: number | null;
    lowCount: number;
    /** Avaliações do dia ainda sem resposta. */
    unanswered: number;
  };
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TZ_RE = /^[A-Za-z_]+(\/[A-Za-z_+-]+)*$/;

export function localDay(d: Date, timeZone = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(d);
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Ontem no fuso da loja. */
export function yesterday(now: Date, timeZone = DEFAULT_TIMEZONE): string {
  return addDays(localDay(now, timeZone), -1);
}

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

async function run(db: AnalystDb, merchantId: string, sql: string): Promise<AnalystRow[]> {
  const guard = await validateAnalystSql(sql);
  if (!guard.ok) throw new Error(`SQL do briefing recusado: ${guard.reason}`);
  return (await db.query(merchantId, guard.sql)).rows;
}

const EMPTY_DAY: DaySales = { ordersCount: 0, cancelledCount: 0, totalCents: 0, avgTicketCents: 0 };

function toDay(r: AnalystRow | undefined): DaySales {
  if (!r) return { ...EMPTY_DAY };
  return {
    ordersCount: num(r.orders_count),
    cancelledCount: num(r.cancelled_count),
    totalCents: num(r.total_cents),
    avgTicketCents: num(r.avg_ticket_cents),
  };
}

export async function loadBriefingMetrics(
  db: AnalystDb,
  merchantId: string,
  day: string,
  timeZone = DEFAULT_TIMEZONE,
): Promise<BriefingMetrics> {
  if (!DAY_RE.test(day)) throw new Error(`dia inválido: ${day}`);
  if (!TZ_RE.test(timeZone)) throw new Error(`fuso inválido: ${timeZone}`);
  const prev = addDays(day, -7);

  const [salesRows, itemRows, reviewRows] = await Promise.all([
    run(
      db,
      merchantId,
      `select day::text as day, orders_count, cancelled_count, total_cents, avg_ticket_cents
       from v_sales_daily where day in ('${day}', '${prev}')`,
    ),
    run(
      db,
      merchantId,
      `select item_name, sum(units_sold) as units, sum(revenue_cents) as revenue
       from v_item_sales_daily where day = '${day}'
       group by item_name order by units desc, revenue desc limit 3`,
    ),
    run(
      db,
      merchantId,
      `select count(*) as n, round(avg(rating)::numeric, 1) as avg_rating,
              count(*) filter (where rating <= 2) as low,
              count(*) filter (where not has_reply) as unanswered
       from v_reviews where (reviewed_at at time zone '${timeZone}')::date = '${day}'`,
    ),
  ]);

  const r = reviewRows[0] ?? {};
  const count = num(r.n);
  return {
    day,
    sales: toDay(salesRows.find((x) => String(x.day) === day)),
    lastWeek: toDay(salesRows.find((x) => String(x.day) === prev)),
    topItems: itemRows.map((x) => ({
      name: String(x.item_name ?? '').slice(0, 80),
      units: num(x.units),
      revenueCents: num(x.revenue),
    })),
    reviews: {
      count,
      avgRating: count > 0 && r.avg_rating !== null ? num(r.avg_rating) : null,
      lowCount: num(r.low),
      unanswered: num(r.unanswered),
    },
  };
}
