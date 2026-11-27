/**
 * Intenção `campanhas` no orquestrador (WhatsApp e painel).
 *
 * mensagem → extração (modelo `fast`, ou fake nos testes) → itens filtrados contra o
 * catálogo → `proposePromoCreate` (simula com custo e margem do banco) → aprovação pendente.
 * Nada é escrito na loja aqui: a promoção só é criada depois que o dono aprova.
 */
import { generateObject, loadPrompt, renderPrompt, untrusted } from '@socio/llm';
import { z } from 'zod';
import type { ApprovalService } from '../approvals/service.ts';
import type { IntentHandler } from '../orchestrator/orchestrator.ts';
import { MAX_PROMO_DAYS, PROMO_CREATE, PromoMarginError, proposePromoCreate } from './create.ts';
import type { PromoCatalogData } from './data.ts';
import { MAX_DISCOUNT_PCT, type PromoItemInput } from './simulate.ts';

export const PROMO_AGENT = 'promo';

export const PROMO_MESSAGES = {
  empty: 'Me conta a promoção: quanto de desconto, em quais itens e de quando a quando.',
  noItems: 'Não achei itens disponíveis no cardápio para colocar em promoção.',
  unknownItems: 'Não achei esses itens no cardápio. Pode me dizer o nome do jeito que aparece lá?',
  failed: 'Não consegui montar essa promoção agora. Tente de novo em instantes.',
  proposed:
    'Montei a promoção e ela está esperando sua aprovação. Nada muda na loja antes do seu ok.',
} as const;

/** Saída da extração. `question` preenchida = falta informação (nada é proposto). */
export const PromoExtraction = z.object({
  question: z.string().nullable(),
  name: z.string().nullable(),
  discountPct: z.number().nullable(),
  itemIds: z.array(z.string()),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
});
export type PromoExtraction = z.infer<typeof PromoExtraction>;

export interface ExtractInput {
  merchantId: string;
  conversationId: string;
  text: string;
  items: PromoItemInput[];
  /** YYYY-MM-DD no fuso da loja. */
  today: string;
}

export type PromoExtractor = (input: ExtractInput) => Promise<PromoExtraction>;

/** Extrator padrão: modelo `fast` com o prompt promo/extract. */
export const modelPromoExtractor: PromoExtractor = async (input) => {
  const prompt = loadPrompt(PROMO_AGENT, 'extract');
  const catalog = input.items.map((i) => `- ${i.id}: ${i.name}`).join('\n');
  const r = await generateObject({
    role: prompt.role,
    ctx: {
      merchantId: input.merchantId,
      conversationId: input.conversationId,
      agent: PROMO_AGENT,
      step: 'extract',
      prompt,
    },
    ...(prompt.temperature !== undefined ? { temperature: prompt.temperature } : {}),
    prompt: renderPrompt(prompt.body, {
      today: input.today,
      maxDays: String(MAX_PROMO_DAYS),
      maxDiscount: String(MAX_DISCOUNT_PCT),
      // Nomes de itens vieram de foto/cadastro: também são dado não confiável.
      catalog: untrusted('cardapio', catalog),
      message: untrusted('mensagem', input.text),
    }),
    schema: PromoExtraction,
    schemaName: 'promo',
    maxOutputTokens: 400,
    timeoutMs: 15_000,
  });
  return r.object;
};

export interface PromoIntentDeps {
  approvals: ApprovalService;
  data: PromoCatalogData;
  extract?: PromoExtractor;
  now?: () => Date;
  timeZone?: string;
}

/** YYYY-MM-DD no fuso informado. */
export function localDate(d: Date, timeZone = 'America/Sao_Paulo'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(d);
}

export function promoIntentHandler(deps: PromoIntentDeps): IntentHandler {
  const extract = deps.extract ?? modelPromoExtractor;
  const now = deps.now ?? (() => new Date());

  return async ({ request, conversationId }) => {
    const text = request.text?.trim();
    if (!text) return { text: PROMO_MESSAGES.empty };

    const items = await deps.data.listItems(request.merchantId);
    if (items.length === 0) return { text: PROMO_MESSAGES.noItems };

    const at = now();
    const today = localDate(at, deps.timeZone);
    const x = await extract({
      merchantId: request.merchantId,
      conversationId,
      text,
      items,
      today,
    });
    if (x.question?.trim()) return { text: x.question.trim() };

    // A saída do modelo não é confiável: só ids que existem no catálogo, sem repetição.
    const known = new Set(items.map((i) => i.id));
    const itemIds = [...new Set(x.itemIds.filter((id) => known.has(id)))];
    if (itemIds.length === 0) return { text: PROMO_MESSAGES.unknownItems };
    if (x.discountPct === null || !x.startDate || !x.endDate) return { text: PROMO_MESSAGES.empty };

    const discount = Math.round(x.discountPct);
    if (discount < 1 || discount > MAX_DISCOUNT_PCT) {
      return { text: `O desconto precisa ficar entre 1% e ${MAX_DISCOUNT_PCT}%.` };
    }
    const name = x.name?.trim() || `${discount}% off`;
    try {
      const { approval } = await proposePromoCreate(deps.approvals, deps.data, {
        merchantId: request.merchantId,
        payload: {
          name,
          discountPct: discount,
          itemIds,
          startDate: x.startDate,
          endDate: x.endDate,
        },
        requestedBy: `agent:${PROMO_AGENT}`,
        now: new Date(`${today}T12:00:00Z`),
      });
      return {
        text: `${PROMO_MESSAGES.proposed}\n\n${approval.summary}`,
        approvals: [{ id: approval.id, kind: PROMO_CREATE, summary: approval.summary }],
      };
    } catch (err) {
      if (err instanceof PromoMarginError) return { text: err.message };
      if (err instanceof z.ZodError) {
        // Só as mensagens custom estão em pt-BR; as padrão do Zod viram a pergunta genérica.
        const custom = err.issues.find((i) => i.code === 'custom');
        return { text: custom?.message ?? PROMO_MESSAGES.empty };
      }
      throw err;
    }
  };
}
