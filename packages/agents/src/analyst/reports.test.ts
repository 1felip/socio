import { createTestDb } from '@socio/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PgliteAnalystDb } from './db.ts';
import { ReportPeriodError, runReport } from './reports.ts';

const A = '5e3d0000-0000-4000-8000-0000000000a1';
const B = '5e3d0000-0000-4000-8000-0000000000b1';
const PERIOD = { merchantId: A, beginDate: '2026-10-13', endDate: '2026-10-14' };

describe('relatórios fixos (PGlite)', () => {
  let pg: Awaited<ReturnType<typeof createTestDb>>;
  let db: PgliteAnalystDb;

  beforeAll(async () => {
    pg = await createTestDb();
    const order = (n: number, m: string, at: string, cents: number) =>
      `('00000000-0000-4000-8000-00000000000${n}', '${m}', '${at}', 'concluded', ${cents}, ${cents})`;
    await pg.exec(`
      insert into public.merchants (id, name) values ('${A}', 'Loja A'), ('${B}', 'Loja B');
      insert into public.orders (id, merchant_id, placed_at, status, subtotal_cents, total_cents)
      values ${[
        order(1, A, '2026-10-13T15:00:00Z', 3000),
        order(2, A, '2026-10-14T15:00:00Z', 2000),
        order(3, A, '2026-10-20T15:00:00Z', 7000),
        order(4, B, '2026-10-14T15:00:00Z', 9000),
      ].join(', ')};
      insert into public.order_items (order_id, merchant_id, name, quantity, unit_price_cents, total_cents)
      values ('00000000-0000-4000-8000-000000000001', '${A}', 'X-Burguer', 2, 1500, 3000),
             ('00000000-0000-4000-8000-000000000002', '${A}', 'Batata', 1, 2000, 2000),
             ('00000000-0000-4000-8000-000000000003', '${A}', 'Batata', 7, 1000, 7000),
             ('00000000-0000-4000-8000-000000000004', '${B}', 'Pizza', 9, 1000, 9000);
      insert into public.reviews (merchant_id, rating, comment, reviewed_at)
      values ('${A}', 5, 'Ótimo', '2026-10-14T16:00:00Z'),
             ('${A}', 1, 'Frio', '2026-10-15T01:00:00Z'),
             ('${A}', 2, 'Fora do período', '2026-10-15T16:00:00Z'),
             ('${B}', 3, 'Outra loja', '2026-10-14T16:00:00Z');
    `);
    db = new PgliteAnalystDb(pg);
  }, 60_000);
  afterAll(async () => {
    await pg?.close();
  });

  it('vendas por dia só da loja e do período', async () => {
    const rows = await runReport(db, { ...PERIOD, report: 'vendas_por_dia' });
    expect(rows.map((r) => [r.day, r.total_cents])).toEqual([
      ['2026-10-13', 3000],
      ['2026-10-14', 2000],
    ]);
  });

  it('itens mais vendidos no período', async () => {
    expect(await runReport(db, { ...PERIOD, report: 'itens_mais_vendidos' })).toEqual([
      { item_name: 'X-Burguer', units_sold: 2, revenue_cents: 3000 },
      { item_name: 'Batata', units_sold: 1, revenue_cents: 2000 },
    ]);
  });

  it('avaliações por nota, no dia local da loja e sem comentário', async () => {
    // 15/10 01h UTC ainda é 14/10 em São Paulo.
    expect(await runReport(db, { ...PERIOD, report: 'avaliacoes' })).toEqual([
      { rating: 5, reviews_count: 1, unanswered_count: 1 },
      { rating: 1, reviews_count: 1, unanswered_count: 1 },
    ]);
  });

  it('recusa data inexistente, invertida, longa demais ou com SQL', async () => {
    const bad = [
      { beginDate: '2026-02-30', endDate: '2026-03-01' },
      { beginDate: '2026-10-14', endDate: '2026-10-13' },
      { beginDate: '2024-01-01', endDate: '2026-01-01' },
      { beginDate: "2026-10-13' or '1'='1", endDate: '2026-10-14' },
    ];
    for (const p of bad) {
      await expect(
        runReport(db, { merchantId: A, report: 'vendas_por_dia', ...p }),
      ).rejects.toThrow(ReportPeriodError);
    }
  });
});
