import {
  createMemoryStore,
  DEMO_MERCHANT_ID,
  demoSeed,
  MockIfoodClient,
} from '@socio/ifood-client';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  type ApprovalService,
  createApprovalService,
  MemoryApprovalStore,
} from '../approvals/service.ts';
import type { HandlerInput } from '../orchestrator/orchestrator.ts';
import { catalogPromoData, type PromoCatalogData } from './data.ts';
import {
  localDate,
  PROMO_MESSAGES,
  type PromoExtraction,
  type PromoExtractor,
  promoIntentHandler,
} from './intent.ts';

const MERCHANT = 'merchant-a';
const NOW = new Date('2026-11-27T15:00:00Z'); // 12h em São Paulo

function input(text: string | undefined): HandlerInput {
  return {
    request: { merchantId: MERCHANT, channel: 'whatsapp', ...(text ? { text } : {}) },
    intent: 'campanhas',
    conversationId: 'conv-1',
    history: [],
  };
}

const base: PromoExtraction = {
  question: null,
  name: 'Fim de semana da pizza',
  discountPct: 20,
  itemIds: ['item-margherita'],
  startDate: '2026-11-28',
  endDate: '2026-11-29',
};

describe('catalogPromoData', () => {
  it('lê itens disponíveis do catálogo com custo do mapa', async () => {
    const data = catalogPromoData({
      ifood: new MockIfoodClient(createMemoryStore(demoSeed)),
      resolveIfoodMerchantId: async () => DEMO_MERCHANT_ID,
      costs: { 'item-margherita': 2400 },
      minMarginPct: 30,
    });
    const items = await data.listItems(MERCHANT);
    // Guaraná está indisponível no seed e fica de fora.
    expect(items.map((i) => i.id)).toEqual(['item-margherita', 'item-calabresa']);
    expect(items[0]).toMatchObject({ priceCents: 5490, costCents: 2400 });
    expect(items[1]?.costCents).toBeNull();
    expect(await data.resolveItems(MERCHANT, ['item-calabresa'])).toHaveLength(1);
    expect(await data.resolveMinMarginPct(MERCHANT)).toBe(30);
  });
});

describe('promoIntentHandler', () => {
  let approvals: ApprovalService;
  let data: PromoCatalogData;
  let seen: Parameters<PromoExtractor>[0] | undefined;

  const handler = (x: Partial<PromoExtraction>) =>
    promoIntentHandler({
      approvals,
      data,
      now: () => NOW,
      extract: async (i) => {
        seen = i;
        return { ...base, ...x };
      },
    });

  beforeEach(() => {
    approvals = createApprovalService({ store: new MemoryApprovalStore() });
    data = catalogPromoData({
      ifood: new MockIfoodClient(createMemoryStore(demoSeed)),
      resolveIfoodMerchantId: async () => DEMO_MERCHANT_ID,
      costs: { 'item-margherita': 2400, 'item-calabresa': 2900 },
      minMarginPct: 30,
    });
    seen = undefined;
  });

  it('propõe a promoção como aprovação pendente, sem escrever na loja', async () => {
    const out = await handler({})(input('20% na margherita no fim de semana'));
    expect(out.approvals).toHaveLength(1);
    expect(out.approvals?.[0]?.kind).toBe('promo.create');
    expect(out.text).toContain(PROMO_MESSAGES.proposed);
    expect(out.text).toContain('Fim de semana da pizza');
    const pending = await approvals.list(MERCHANT, 'pending');
    expect(pending[0]?.payload).toEqual({
      name: 'Fim de semana da pizza',
      discountPct: 20,
      itemIds: ['item-margherita'],
      startDate: '2026-11-28',
      endDate: '2026-11-29',
    });
    expect(seen?.today).toBe('2026-11-27');
    expect(seen?.items.map((i) => i.id)).toContain('item-calabresa');
  });

  it('descarta ids inventados pelo modelo', async () => {
    const out = await handler({ itemIds: ['item-margherita', 'item-x', 'item-margherita'] })(
      input('20% na margherita'),
    );
    const pending = await approvals.list(MERCHANT, 'pending');
    expect(out.approvals).toHaveLength(1);
    expect(pending[0]?.payload).toMatchObject({ itemIds: ['item-margherita'] });
  });

  it('não propõe quando nenhum item existe', async () => {
    const out = await handler({ itemIds: ['item-x'] })(input('20% no hambúrguer'));
    expect(out.text).toBe(PROMO_MESSAGES.unknownItems);
    expect(await approvals.list(MERCHANT, 'pending')).toHaveLength(0);
  });

  it('repassa a pergunta do extrator quando falta informação', async () => {
    const out = await handler({ question: 'Quanto de desconto?', discountPct: null })(
      input('quero uma promoção'),
    );
    expect(out.text).toBe('Quanto de desconto?');
    expect(out.approvals).toBeUndefined();
  });

  it('recusa quando a margem fura o mínimo da loja', async () => {
    const out = await handler({ discountPct: 30, itemIds: ['item-calabresa'] })(
      input('30% na calabresa'),
    );
    expect(out.text).toMatch(/abaixo da margem mínima de 30%/);
    expect(await approvals.list(MERCHANT, 'pending')).toHaveLength(0);
  });

  it('recusa desconto fora da faixa e datas inválidas com mensagem em pt-BR', async () => {
    const tooMuch = await handler({ discountPct: 90 })(input('90% em tudo'));
    expect(tooMuch.text).toMatch(/entre 1% e 70%/);
    const past = await handler({ startDate: '2026-11-20' })(input('20% semana passada'));
    expect(past.text).toMatch(/passado/);
    const backwards = await handler({ startDate: '2026-11-29', endDate: '2026-11-28' })(
      input('20%'),
    );
    expect(backwards.text).toMatch(/fim vem antes/);
    expect(await approvals.list(MERCHANT, 'pending')).toHaveLength(0);
  });

  it('pede os detalhes quando a mensagem vem vazia', async () => {
    const out = await handler({})(input(undefined));
    expect(out.text).toBe(PROMO_MESSAGES.empty);
  });
});

describe('localDate', () => {
  it('usa o fuso da loja', () => {
    expect(localDate(new Date('2026-11-28T01:00:00Z'))).toBe('2026-11-27');
  });
});
