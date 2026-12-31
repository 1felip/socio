/**
 * Intenção `avaliacoes` no orquestrador (WhatsApp e painel).
 *
 * Pergunta sobre números ("qual minha nota média?") vai para o Analista, que lê `v_reviews`.
 * O resto mostra as respostas já redigidas pelo `reviews:sync` que esperam o dono. Sem modelo
 * e sem escrita: publicar segue exigindo a aprovação.
 */
import type { Approval, ApprovalService } from '../approvals/service.ts';
import type { IntentHandler } from '../orchestrator/orchestrator.ts';
import { normalize } from '../orchestrator/router.ts';
import type { ApprovalRef } from '../orchestrator/schema.ts';
import { REVIEW_REPLY, ReviewReplyPayload } from './reply.ts';

/** Respostas mostradas por vez (cada uma vira uma mensagem com botões no WhatsApp). */
export const MAX_REVIEWS_SHOWN = 3;

export const REVIEWS_MESSAGES = {
  none: 'Nenhuma resposta de avaliação esperando aprovação agora. Quando eu preparar uma, ela aparece em Aprovações.',
} as const;

const METRIC =
  /\b(quant[oa]s?|medias?|minha nota|nota da loja|compar\w*|piorou|melhorou|mais reclam\w*|por ?que|semana|mes)\b/;
const PENDING = /\b(respo\w*|aprov\w*|pendent\w*|esperando|publicar)\b/;

/** true quando a mensagem pede um número ou uma tendência, não a fila de respostas. */
export function isReviewMetricQuestion(text: string): boolean {
  const t = normalize(text);
  return METRIC.test(t) && !PENDING.test(t);
}

/** O resumo da aprovação corta em 120 caracteres; o dono precisa ler a resposta inteira. */
function toRef(a: Approval): ApprovalRef {
  const payload = ReviewReplyPayload.safeParse(a.payload);
  const head = /^Responder avaliação nota \d/.exec(a.summary)?.[0] ?? 'Responder avaliação';
  return {
    id: a.id,
    kind: REVIEW_REPLY,
    summary: payload.success ? `${head}: "${payload.data.text}"` : a.summary,
  };
}

export interface ReviewsIntentDeps {
  approvals: ApprovalService;
  /** Handler do Analista, para perguntas sobre números. */
  analyst?: IntentHandler;
}

export function reviewsIntentHandler(deps: ReviewsIntentDeps): IntentHandler {
  return async (input) => {
    if (deps.analyst && isReviewMetricQuestion(input.request.text ?? '')) {
      return deps.analyst(input);
    }
    const pending = (await deps.approvals.list(input.request.merchantId, 'pending')).filter(
      (a) => a.kind === REVIEW_REPLY,
    );
    if (pending.length === 0) return { text: REVIEWS_MESSAGES.none };

    const approvals = pending.slice(0, MAX_REVIEWS_SHOWN).map(toRef);
    const n = pending.length;
    const head =
      n === 1
        ? 'Tem 1 resposta de avaliação esperando aprovação:'
        : `Tem ${n} respostas de avaliação esperando aprovação${n > approvals.length ? `. As ${approvals.length} mais recentes` : ''}:`;
    return { text: [head, ...approvals.map((a) => `• ${a.summary}`)].join('\n'), approvals };
  };
}
