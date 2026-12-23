import type {
  AnalystAnswer,
  ApprovalService,
  BriefingRecord,
  ConversationStore,
  createCatalogPublisher,
  createPromoPublisher,
  createReviewReplyPublisher,
  MenuDraft,
  PromoCatalogData,
  ReviewSyncResult,
  VoiceAudio,
} from '@socio/agents';

import type { RunRow } from '../costs.ts';

export interface WhatsAppMember {
  merchantId: string;
  userId: string;
  role: MemberRole;
}

export type BackendMode = 'demo' | 'supabase';

export interface SessionUser {
  id: string;
  email: string;
}

export type MemberRole = 'owner' | 'staff';

export interface MerchantRef {
  id: string;
  name: string;
  role: MemberRole;
}

export type UploadStatus = 'pending' | 'processing' | 'drafted' | 'failed';

export interface MenuUpload {
  id: string;
  merchantId: string;
  status: UploadStatus;
  draft: MenuDraft | null;
  /** Mensagem pronta para o dono quando status = failed. */
  error: string | null;
  createdAt: Date;
}

export interface MenuImage {
  data: Uint8Array;
  mediaType: string;
}

export interface CatalogCategoryRef {
  id: string;
  name: string;
}

/** Catálogo real da loja no iFood: de onde vêm catalogId e categoryIds da publicação. */
export interface CatalogTarget {
  catalogId: string;
  categories: CatalogCategoryRef[];
}

export interface MonthStats {
  itemsPublished: number;
  minutesSaved: number;
  aiCostUsd: number;
}

export interface CookieJar {
  get(name: string): string | undefined;
  set(name: string, value: string, opts?: CookieOptions): void;
  delete(name: string): void;
}

export interface CookieOptions {
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'lax' | 'strict';
  path?: string;
  maxAge?: number;
}

export type CatalogPublisher = ReturnType<typeof createCatalogPublisher>;
export type ReviewReplyPublisher = ReturnType<typeof createReviewReplyPublisher>;
export type PromoPublisher = ReturnType<typeof createPromoPublisher>;

/**
 * Tudo que o painel precisa do mundo lá fora. Duas implementações:
 * `demo` (memória + mock do iFood, sem chaves) e `supabase` (Auth, Storage, Postgres).
 *
 * Autorização (membro/dono da loja) fica em lib/flows.ts, igual para os dois modos.
 */
export interface Backend {
  readonly mode: BackendMode;

  currentUser(): Promise<SessionUser | null>;
  signIn(email: string, password: string): Promise<boolean>;
  signOut(): Promise<void>;

  merchantsFor(userId: string): Promise<MerchantRef[]>;

  /** Canal WhatsApp: número (wa_id) com posse comprovada → membro e loja. null se não. */
  memberByWhatsApp(waId: string): Promise<WhatsAppMember | null>;
  whatsAppStatusFor(
    userId: string,
    merchantId: string,
  ): Promise<{ phone: string | null; verified: boolean }>;
  /** Grava número + hash do código (ou limpa com null). Zera a verificação anterior. */
  startWhatsAppLink(
    userId: string,
    merchantId: string,
    link: { waId: string; codeHash: string; expiresAt: Date } | null,
  ): Promise<void>;
  /** Mensagem do número trouxe o código certo e no prazo → verificado. taken: já é de outro membro. */
  confirmWhatsAppLink(
    waId: string,
    codeHash: string,
    now: Date,
  ): Promise<WhatsAppMember | 'taken' | null>;

  /** Números (wa_id) verificados dos donos da loja: para onde vão os avisos do Sócio. */
  whatsAppOwners(merchantId: string): Promise<string[]>;
  /**
   * Webhook do WhatsApp: marca o wamid como visto. false se já tinha sido processado
   * (a Meta reenvia a mesma mensagem por dias).
   */
  claimInboundMessage(messageId: string, now: Date): Promise<boolean>;
  /** Desfaz o claim quando o processamento falhou (o reenvio da Meta tenta de novo). */
  releaseInboundMessage(messageId: string): Promise<void>;
  /** Apaga wamids vistos antes de `before` (cron diário). Devolve quantos saíram. */
  purgeInboundMessages(before: Date): Promise<number>;

  /**
   * Guarda a foto, roda o Agente Cardápio e salva o rascunho. Não publica nada.
   * `server`: chamada sem sessão (webhook do WhatsApp), com o membro já resolvido pelo
   * número verificado; grava com a service role em vez da sessão do usuário.
   */
  createUpload(
    merchantId: string,
    userId: string,
    image: MenuImage,
    opts?: { server?: boolean },
  ): Promise<MenuUpload>;
  getUpload(id: string, merchantId: string): Promise<MenuUpload | null>;

  catalogTarget(merchantId: string): Promise<CatalogTarget | null>;

  readonly approvals: ApprovalService;
  /** Memória curta do orquestrador (POST /api/agent). */
  readonly conversations: ConversationStore;
  readonly publisher: CatalogPublisher;
  /** Publica resposta de avaliação aprovada (kind review.reply). */
  readonly reviewPublisher: ReviewReplyPublisher;
  /** Itens com preço/custo e margem mínima da loja (vêm do banco, nunca do payload). */
  readonly promoData: PromoCatalogData;
  /** Cria promoção aprovada (kind promo.create). */
  readonly promoPublisher: PromoPublisher;
  /** Agente Avaliações sobre as avaliações novas: só cria aprovações e alertas. */
  syncReviews(merchantId: string): Promise<ReviewSyncResult>;

  /** Agente Analista: pergunta → SQL só leitura (analyst_ro) → resposta curta + gráfico. */
  askAnalyst(merchantId: string, question: string): Promise<AnalystAnswer>;

  /** Áudio do WhatsApp → texto falado; null se não deu para entender. Demo: frase de exemplo. */
  transcribeAudio(merchantId: string, audio: VoiceAudio): Promise<string | null>;

  /**
   * Briefing diário (T18): números de ontem → roteiro → voz → Storage. Só leitura na loja.
   * Demo: números ilustrativos, template e voz fake (sem modelo nem chave).
   */
  generateBriefing(merchantId: string): Promise<BriefingRecord>;
  latestBriefing(merchantId: string): Promise<BriefingRecord | null>;
  /** Áudio guardado em memória (só demo; no Supabase a URL do registro já é assinada). */
  briefingAudio(
    merchantId: string,
    day: string,
  ): Promise<{ data: Uint8Array; mimeType: string } | null>;

  monthStats(merchantId: string, now: Date): Promise<MonthStats>;

  /** Execuções de agentes (agent_runs) da loja desde `since`, para /custos e o aviso de teto. */
  listRuns(merchantId: string, since: Date): Promise<RunRow[]>;

  /**
   * Restaura as lojas demo (cron diário). demo: zera o estado em memória; supabase: apaga
   * aprovações, uploads, conversas, respostas e ROI das lojas em DEMO_MERCHANT_IDS.
   */
  resetDemo(): Promise<{ reset: boolean; merchants: number }>;
}
