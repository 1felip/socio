/**
 * PromoCatalogData no Supabase: preço e custo de `catalog_items`, margem de `merchants`.
 *
 * O id do item na promoção é o `external_id` (id do item no iFood), porque é ele que vai
 * para `createPromotion`. Item sem `external_id` ainda não foi publicado e fica de fora.
 * Roda com o service role, sempre depois da checagem de membro (lib/flows.ts) ou do
 * número verificado (WhatsApp); por isso todo filtro inclui `merchant_id`.
 */
import type { PromoCatalogData, PromoItemInput } from '@socio/agents';
import type { DbClient } from '@socio/db';

interface ItemRow {
  external_id: string | null;
  name: string;
  price_cents: number;
  cost_cents: number | null;
}

const toItem = (r: ItemRow): PromoItemInput => ({
  id: r.external_id as string,
  name: r.name,
  priceCents: r.price_cents,
  costCents: r.cost_cents,
});

export function supabasePromoData(db: () => DbClient): PromoCatalogData {
  async function select(merchantId: string, itemIds?: string[]): Promise<PromoItemInput[]> {
    let q = db()
      .from('catalog_items')
      .select('external_id, name, price_cents, cost_cents')
      .eq('merchant_id', merchantId)
      .eq('status', 'available')
      .not('external_id', 'is', null)
      .order('name');
    if (itemIds) q = q.in('external_id', itemIds);
    const { data, error } = await q;
    if (error) throw new Error('Não consegui ler o cardápio da loja.');
    return (data as ItemRow[]).map(toItem);
  }

  return {
    listItems: (merchantId) => select(merchantId),
    resolveItems: (merchantId, itemIds) => select(merchantId, itemIds),
    async resolveMinMarginPct(merchantId) {
      const { data, error } = await db()
        .from('merchants')
        .select('min_margin_pct')
        .eq('id', merchantId)
        .maybeSingle();
      if (error || !data) throw new Error('Loja não encontrada.');
      return Number(data.min_margin_pct);
    },
  };
}
