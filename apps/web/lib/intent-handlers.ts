/**
 * Handlers do orquestrador ligados ao backend. Um lugar só: painel/n8n (/api/agent) e
 * WhatsApp (/api/whatsapp/inbound) precisam saber fazer as mesmas coisas.
 */
import {
  analystIntentHandler,
  type Intent,
  type IntentHandler,
  promoIntentHandler,
  reviewsIntentHandler,
} from '@socio/agents';
import type { Backend } from './backend/types.ts';

export function backendIntentHandlers(
  backend: Backend,
  now?: () => Date,
): Partial<Record<Intent, IntentHandler>> {
  const analista = analystIntentHandler((merchantId, question) =>
    backend.askAnalyst(merchantId, question),
  );
  return {
    analista,
    avaliacoes: reviewsIntentHandler({ approvals: backend.approvals, analyst: analista }),
    campanhas: promoIntentHandler({
      approvals: backend.approvals,
      data: backend.promoData,
      ...(now ? { now } : {}),
    }),
  };
}
