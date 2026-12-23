import { beforeEach, describe, expect, it } from 'vitest';
import {
  createDemoBackend,
  createDemoState,
  DEMO_DEFAULT_PASSWORD,
  DEMO_STAFF_EMAIL,
  type DemoState,
  demoBriefingMetrics,
} from './backend/demo.ts';
import type { SessionUser } from './backend/types.ts';
import { briefingCards, formatBriefingDay } from './briefing-view.ts';
import { generateBriefingFor } from './flows.ts';
import { RateLimiter } from './rate-limit.ts';

describe('números do briefing', () => {
  it('formata o dia sem mudar de data', () => {
    expect(formatBriefingDay('2026-11-10')).toBe('terça-feira, 10 de novembro');
  });

  it('compara com a semana passada', () => {
    const cards = briefingCards(demoBriefingMetrics('2026-11-10'));
    expect(cards.map((c) => c.value)).toEqual(['R$ 2.546,00', '38', 'Nota 4,3']);
    expect(cards[0]?.hint).toBe('15% a mais que na semana passada');
    expect(cards[2]?.hint).toBe('4 no dia, 1 sem resposta');
  });

  it('dia sem pedido, sem base e sem avaliação', () => {
    const zero = { ordersCount: 0, cancelledCount: 0, totalCents: 0, avgTicketCents: 0 };
    const cards = briefingCards({
      day: '2026-11-10',
      sales: zero,
      lastWeek: zero,
      topItems: [],
      reviews: { count: 0, avgRating: null, lowCount: 0, unanswered: 0 },
    });
    expect(cards[0]?.hint).toBe('sem base na semana passada');
    expect(cards[2]).toMatchObject({ value: 'Nenhuma', hint: 'nenhuma no dia' });
  });
});

describe('gerar briefing pelo painel', () => {
  let state: DemoState;
  let limiter: RateLimiter;
  const now = new Date('2026-11-10T13:00:00Z');
  beforeEach(() => {
    state = createDemoState({});
    limiter = new RateLimiter();
  });

  async function staff() {
    const data = new Map<string, string>();
    const backend = createDemoBackend(state, {
      get: (n) => data.get(n),
      set: (n, v) => void data.set(n, v),
      delete: (n) => void data.delete(n),
    });
    await backend.signIn(DEMO_STAFF_EMAIL, DEMO_DEFAULT_PASSWORD);
    return {
      backend,
      user: (await backend.currentUser()) as SessionUser,
      merchantId: state.merchants[0]?.id as string,
    };
  }

  it('membro gera, a tela lê o último e o segundo pedido espera', async () => {
    const { backend, user, merchantId } = await staff();
    expect((await generateBriefingFor(backend, user, merchantId, { limiter, now })).ok).toBe(true);
    expect((await backend.latestBriefing(merchantId))?.script.length).toBeGreaterThan(20);
    const again = await generateBriefingFor(backend, user, merchantId, { limiter, now });
    expect(again).toEqual({
      ok: false,
      error: 'Acabei de montar um briefing. Tente de novo em 5 min.',
    });
  });

  it('quem não é da loja não gera; falha não consome o cooldown', async () => {
    const { backend, user, merchantId } = await staff();
    const stranger = { id: 'outro', email: 'x@y.z' };
    expect((await generateBriefingFor(backend, stranger, merchantId, { limiter, now })).ok).toBe(
      false,
    );
    const broken = {
      ...backend,
      generateBriefing: async () => {
        throw new Error('fora do ar');
      },
    };
    expect((await generateBriefingFor(broken, user, merchantId, { limiter, now })).ok).toBe(false);
    expect((await generateBriefingFor(backend, user, merchantId, { limiter, now })).ok).toBe(true);
  });
});
