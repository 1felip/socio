import { beforeEach, describe, expect, it } from 'vitest';
import {
  type ApprovalService,
  createApprovalService,
  MemoryApprovalStore,
} from '../approvals/service.ts';
import type { HandlerInput } from '../orchestrator/orchestrator.ts';
import { isReviewMetricQuestion, REVIEWS_MESSAGES, reviewsIntentHandler } from './intent.ts';
import { proposeReviewReply } from './reply.ts';

const M = 'm1';
const input = (text: string): HandlerInput => ({
  request: { merchantId: M, channel: 'whatsapp', text },
  intent: 'avaliacoes',
  conversationId: 'c1',
  history: [],
});

let approvals: ApprovalService;
beforeEach(() => {
  approvals = createApprovalService({ store: new MemoryApprovalStore() });
});

const LONG = `Obrigado pelo retorno. ${'Vamos cuidar melhor da entrega. '.repeat(6)}Até a próxima!`;
const propose = (merchantId: string, n: number, text = LONG) =>
  proposeReviewReply(approvals, {
    merchantId,
    rating: 2,
    payload: { reviewId: `r${n}`, text },
  });

describe('reviewsIntentHandler', () => {
  it('sem fila, avisa e não propõe nada', async () => {
    await propose('outra-loja', 1);
    const out = await reviewsIntentHandler({ approvals })(input('Tem avaliação nova?'));
    expect(out).toEqual({ text: REVIEWS_MESSAGES.none });
  });

  it('mostra até 3 respostas inteiras, sem mudar o estado delas', async () => {
    for (let i = 0; i < 5; i++) await propose(M, i);
    const out = await reviewsIntentHandler({ approvals })(input('Me mostra as avaliações'));
    expect(out.approvals).toHaveLength(3);
    expect(out.approvals?.[0]?.summary).toBe(`Responder avaliação nota 2: "${LONG}"`);
    expect(out.text).toContain('Tem 5 respostas');
    expect(await approvals.list(M, 'pending')).toHaveLength(5);
  });

  it('pergunta sobre números vai para o Analista', async () => {
    const analyst = async () => ({ text: 'Sua média é 4,2.' });
    const handler = reviewsIntentHandler({ approvals, analyst });
    expect(await handler(input('Como está minha nota no app?'))).toEqual({
      text: 'Sua média é 4,2.',
    });
    expect((await handler(input('Responde o comentário de 1 estrela'))).text).toBe(
      REVIEWS_MESSAGES.none,
    );
  });

  it('separa pergunta de número de pedido da fila', () => {
    expect(isReviewMetricQuestion('Quantas avaliações recebi essa semana?')).toBe(true);
    expect(isReviewMetricQuestion('Quantas respostas estão esperando aprovação?')).toBe(false);
    expect(isReviewMetricQuestion('Tem avaliação nova?')).toBe(false);
  });
});
