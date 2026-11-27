/**
 * Fontes de `PromoStoreData`: catálogo da loja com preço e custo, mais a margem mínima.
 *
 * - `catalogPromoData`: lê o catálogo pelo IfoodClient (mock no demo) e o custo de um mapa
 *   fixo. O iFood não tem custo do item; no modo real o custo vem de `catalog_items`.
 * - O adapter Supabase fica em apps/web (usa o cliente do banco).
 */
import type { IfoodClient } from '@socio/ifood-client';
import type { PromoStoreData } from './create.ts';
import type { PromoItemInput } from './simulate.ts';

/** PromoStoreData + a lista completa de itens (seletor do painel e extração do pedido). */
export interface PromoCatalogData extends PromoStoreData {
  listItems(merchantId: string): Promise<PromoItemInput[]>;
}

export interface CatalogPromoDataDeps {
  ifood: IfoodClient;
  resolveIfoodMerchantId: (merchantId: string) => Promise<string>;
  /** Custo em centavos por id do item no iFood. Ausente = sem custo cadastrado. */
  costs: Record<string, number>;
  minMarginPct: number | ((merchantId: string) => Promise<number>);
}

const toCents = (value: number) => Math.round(value * 100);

export function catalogPromoData(deps: CatalogPromoDataDeps): PromoCatalogData {
  async function listItems(merchantId: string): Promise<PromoItemInput[]> {
    const ifoodId = await deps.resolveIfoodMerchantId(merchantId);
    const items: PromoItemInput[] = [];
    for (const catalog of await deps.ifood.listCatalogs(ifoodId)) {
      for (const category of await deps.ifood.listCatalog(ifoodId, catalog.catalogId)) {
        for (const item of category.items ?? []) {
          if (item.status !== 'AVAILABLE') continue;
          items.push({
            id: item.id,
            name: item.name,
            priceCents: toCents(item.price.value),
            costCents: deps.costs[item.id] ?? null,
          });
        }
      }
    }
    return items;
  }

  return {
    listItems,
    async resolveItems(merchantId, itemIds) {
      const wanted = new Set(itemIds);
      return (await listItems(merchantId)).filter((i) => wanted.has(i.id));
    },
    async resolveMinMarginPct(merchantId) {
      return typeof deps.minMarginPct === 'number'
        ? deps.minMarginPct
        : deps.minMarginPct(merchantId);
    },
  };
}
