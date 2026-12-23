/**
 * Modo demo: roda o painel inteiro sem chaves (recrutador, dev offline, testes).
 * Estado em memória por processo; iFood é o mock; o "agente" devolve um rascunho fixo.
 * Escrita na loja continua passando pelo serviço de aprovações de verdade.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import {
  type BriefingMetrics,
  catalogPromoData,
  createApprovalService,
  createCatalogPublisher,
  createPromoPublisher,
  createReviewReplyPublisher,
  demoAnalystAnswer,
  demoAnalyzeReview,
  generateBriefing,
  MemoryApprovalStore,
  MemoryBriefingStore,
  MemoryConversationStore,
  MemoryReviewSyncStore,
  MemoryRoiStore,
  syncReviews,
} from '@socio/agents';
import {
  createMemoryStore,
  DEMO_MERCHANT_ID,
  demoSeed,
  type IfoodClient,
  MockIfoodClient,
} from '@socio/ifood-client';
import { FakeSpeechSynthesizer } from '@socio/llm';
import type { RunRow } from '../costs.ts';
import { demoDraft } from './demo-draft.ts';
import { sign, unsign } from './signed-cookie.ts';
import { monthStart, publishedItems } from './stats.ts';
import type { Backend, CookieJar, MemberRole, MenuUpload, MerchantRef } from './types.ts';

export const DEMO_SESSION_COOKIE = 'socio_demo_session';
export const DEMO_OWNER_EMAIL = 'dono@socio.demo';
export const DEMO_STAFF_EMAIL = 'equipe@socio.demo';
export const DEMO_DEFAULT_PASSWORD = 'socio-demo';

/**
 * Custo dos itens do mock (o iFood não guarda custo). Com margem mínima de 30%, a Margherita
 * aguenta até 37% off e a Calabresa (já com preço reduzido) só até 16%.
 */
export const DEMO_ITEM_COSTS: Record<string, number> = {
  'item-margherita': 2400,
  'item-calabresa': 2900,
  'item-guarana': 700,
};
export const DEMO_MIN_MARGIN_PCT = 30;
export const DEMO_TRANSCRIPT = 'Qual dia da semana vende mais?';

/** Custo simulado de uma leitura de cardápio (visão + padronização). */
const DEMO_RUN_COST_USD = 0.0042;

interface DemoUser {
  id: string;
  email: string;
  password: string;
}

export interface DemoState {
  users: DemoUser[];
  merchants: Array<{ id: string; name: string; ifoodMerchantId: string }>;
  members: Array<{
    merchantId: string;
    userId: string;
    role: MemberRole;
    /** wa_id (E.164 sem +) para o canal WhatsApp. */
    whatsappPhone?: string | null;
    whatsappVerifiedAt?: Date | null;
    whatsappCode?: { hash: string; expiresAt: Date } | null;
  }>;
  uploads: Map<string, MenuUpload & { photo: Uint8Array }>;
  runs: Array<RunRow & { merchantId: string }>;
  /** wamid já processados pelo webhook do WhatsApp → quando chegaram. */
  inboundSeen: Map<string, Date>;
  approvalStore: MemoryApprovalStore;
  conversationStore: MemoryConversationStore;
  roi: MemoryRoiStore;
  reviews: MemoryReviewSyncStore;
  briefings: MemoryBriefingStore;
  ifood: IfoodClient;
  secret: string;
}

export function createDemoState(env: Record<string, string | undefined> = process.env): DemoState {
  const password = env.DEMO_PASSWORD || DEMO_DEFAULT_PASSWORD;
  const owner = { id: randomUUID(), email: DEMO_OWNER_EMAIL, password };
  const staff = { id: randomUUID(), email: DEMO_STAFF_EMAIL, password };
  const merchantId = randomUUID();
  return {
    users: [owner, staff],
    merchants: [
      { id: merchantId, name: 'Pizzaria Forno da Vila', ifoodMerchantId: DEMO_MERCHANT_ID },
    ],
    members: [
      { merchantId, userId: owner.id, role: 'owner' },
      { merchantId, userId: staff.id, role: 'staff' },
    ],
    uploads: new Map(),
    inboundSeen: new Map(),
    runs: demoRunHistory(merchantId, new Date()),
    approvalStore: new MemoryApprovalStore(),
    conversationStore: new MemoryConversationStore(),
    roi: new MemoryRoiStore(),
    reviews: new MemoryReviewSyncStore({
      [merchantId]: {
        storeName: 'Pizzaria Forno da Vila',
        tone: 'acolhedor e direto',
        examples: [],
      },
    }),
    briefings: demoBriefingStore(),
    ifood: new MockIfoodClient(createMemoryStore(demoSeed)),
    secret: env.SESSION_SECRET || randomBytes(32).toString('hex'),
  };
}

const KEY = Symbol.for('socio.demoState');

/** Um estado por processo (sobrevive ao hot reload do `next dev`). */
export function sharedDemoState(): DemoState {
  const g = globalThis as { [KEY]?: DemoState };
  g[KEY] ??= createDemoState();
  return g[KEY];
}

export function createDemoBackend(state: DemoState, jar: CookieJar): Backend {
  const approvals = createApprovalService({ store: state.approvalStore });

  async function resolveIfoodMerchantId(merchantId: string): Promise<string> {
    const m = state.merchants.find((x) => x.id === merchantId);
    if (!m) throw new Error('Loja sem vínculo com o iFood.');
    return m.ifoodMerchantId;
  }

  const publisher = createCatalogPublisher({
    approvals,
    ifood: state.ifood,
    roi: state.roi,
    resolveIfoodMerchantId,
  });
  const reviewPublisher = createReviewReplyPublisher({
    approvals,
    ifood: state.ifood,
    roi: state.roi,
    resolveIfoodMerchantId,
  });

  const promoData = catalogPromoData({
    ifood: state.ifood,
    resolveIfoodMerchantId,
    costs: DEMO_ITEM_COSTS,
    minMarginPct: DEMO_MIN_MARGIN_PCT,
  });
  const promoPublisher = createPromoPublisher({
    approvals,
    ifood: state.ifood,
    data: promoData,
    resolveIfoodMerchantId,
  });

  const publicUpload = (u: MenuUpload & { photo: Uint8Array }): MenuUpload => {
    const { photo: _photo, ...rest } = u;
    return structuredClone(rest);
  };

  return {
    mode: 'demo',
    conversations: state.conversationStore,
    approvals,
    publisher,
    reviewPublisher,
    promoData,
    promoPublisher,

    syncReviews(merchantId) {
      // Sem modelo no demo: classificação por palavra-chave e resposta no modelo seguro.
      return syncReviews(
        {
          ifood: state.ifood,
          approvals,
          store: state.reviews,
          resolveIfoodMerchantId,
          analyze: demoAnalyzeReview,
          lookbackDays: null,
        },
        merchantId,
      );
    },

    async resetDemo() {
      resetDemoState(state);
      return { reset: true, merchants: state.merchants.length };
    },

    async generateBriefing(merchantId) {
      const m = state.merchants.find((x) => x.id === merchantId);
      if (!m) throw new Error('Loja não encontrada.');
      // Sem modelo nem banco no demo: números ilustrativos, template e voz fake.
      return generateBriefing({
        merchantId,
        merchantName: m.name,
        metrics: demoBriefingMetrics,
        useModel: false,
        tts: new FakeSpeechSynthesizer(),
        store: state.briefings,
      });
    },

    latestBriefing(merchantId) {
      return state.briefings.latest(merchantId);
    },

    briefingAudio(merchantId, day) {
      return state.briefings.getAudio(merchantId, day);
    },

    async transcribeAudio() {
      // Sem modelo no demo: qualquer áudio vira a mesma pergunta de exemplo.
      return DEMO_TRANSCRIPT;
    },

    async askAnalyst(_merchantId, question) {
      // Sem modelo nem banco no demo: respostas prontas com números ilustrativos.
      return demoAnalystAnswer(question);
    },

    async currentUser() {
      const id = unsign(jar.get(DEMO_SESSION_COOKIE), state.secret);
      const user = id ? state.users.find((u) => u.id === id) : undefined;
      return user ? { id: user.id, email: user.email } : null;
    },

    async signIn(email, password) {
      const user = state.users.find(
        (u) => u.email === email.trim().toLowerCase() && u.password === password,
      );
      if (!user) return false;
      jar.set(DEMO_SESSION_COOKIE, sign(user.id, state.secret), {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 60 * 60 * 8,
      });
      return true;
    },

    async signOut() {
      jar.delete(DEMO_SESSION_COOKIE);
    },

    async memberByWhatsApp(waId) {
      const m = state.members.find((x) => x.whatsappPhone === waId && x.whatsappVerifiedAt);
      return m ? { merchantId: m.merchantId, userId: m.userId, role: m.role } : null;
    },

    async whatsAppOwners(merchantId) {
      return state.members
        .filter(
          (m) =>
            m.merchantId === merchantId &&
            m.role === 'owner' &&
            m.whatsappVerifiedAt &&
            m.whatsappPhone,
        )
        .map((m) => m.whatsappPhone as string);
    },

    async claimInboundMessage(messageId, now) {
      if (state.inboundSeen.has(messageId)) return false;
      state.inboundSeen.set(messageId, now);
      return true;
    },

    async releaseInboundMessage(messageId) {
      state.inboundSeen.delete(messageId);
    },

    async purgeInboundMessages(before) {
      let n = 0;
      for (const [id, at] of state.inboundSeen) {
        if (at < before) {
          state.inboundSeen.delete(id);
          n++;
        }
      }
      return n;
    },

    async whatsAppStatusFor(userId, merchantId) {
      const m = state.members.find((x) => x.userId === userId && x.merchantId === merchantId);
      return { phone: m?.whatsappPhone ?? null, verified: Boolean(m?.whatsappVerifiedAt) };
    },

    async startWhatsAppLink(userId, merchantId, link) {
      const m = state.members.find((x) => x.userId === userId && x.merchantId === merchantId);
      if (!m) return;
      m.whatsappPhone = link?.waId ?? null;
      m.whatsappVerifiedAt = null;
      m.whatsappCode = link ? { hash: link.codeHash, expiresAt: link.expiresAt } : null;
    },

    async confirmWhatsAppLink(waId, codeHash, now) {
      const m = state.members.find(
        (x) =>
          x.whatsappPhone === waId &&
          !x.whatsappVerifiedAt &&
          x.whatsappCode?.hash === codeHash &&
          x.whatsappCode.expiresAt > now,
      );
      if (!m) return null;
      if (state.members.some((x) => x !== m && x.whatsappPhone === waId && x.whatsappVerifiedAt)) {
        return 'taken';
      }
      m.whatsappVerifiedAt = now;
      m.whatsappCode = null;
      return { merchantId: m.merchantId, userId: m.userId, role: m.role };
    },

    async merchantsFor(userId) {
      return state.members
        .filter((m) => m.userId === userId)
        .flatMap((m): MerchantRef[] => {
          const merchant = state.merchants.find((x) => x.id === m.merchantId);
          return merchant ? [{ id: merchant.id, name: merchant.name, role: m.role }] : [];
        });
    },

    async createUpload(merchantId, _userId, image) {
      const upload = {
        id: randomUUID(),
        merchantId,
        status: 'drafted' as const,
        draft: demoDraft(),
        error: null,
        createdAt: new Date(),
        photo: image.data,
      };
      state.uploads.set(upload.id, upload);
      state.runs.push({
        merchantId,
        agent: 'menu',
        step: 'extract',
        model: 'demo',
        costUsd: DEMO_RUN_COST_USD,
        latencyMs: 8400,
        status: 'ok',
        traceId: null,
        createdAt: new Date(),
      });
      return publicUpload(upload);
    },

    async getUpload(id, merchantId) {
      const u = state.uploads.get(id);
      return u && u.merchantId === merchantId ? publicUpload(u) : null;
    },

    async catalogTarget(merchantId) {
      const ifoodId = await resolveIfoodMerchantId(merchantId);
      const [catalog] = await state.ifood.listCatalogs(ifoodId);
      if (!catalog) return null;
      const categories = await state.ifood.listCatalog(ifoodId, catalog.catalogId);
      return {
        catalogId: catalog.catalogId,
        categories: categories.map((c) => ({ id: c.id, name: c.name })),
      };
    },

    async listRuns(merchantId, since) {
      return state.runs
        .filter((r) => r.merchantId === merchantId && r.createdAt >= since)
        .map(({ merchantId: _m, ...r }) => ({ ...r }));
    },

    async monthStats(merchantId, now) {
      const from = monthStart(now).getTime();
      const executed = [...state.approvalStore.rows.values()].filter(
        (a) =>
          a.merchantId === merchantId &&
          a.status === 'executed' &&
          (a.executedAt?.getTime() ?? 0) >= from,
      );
      return {
        itemsPublished: executed.reduce((n, a) => n + publishedItems(a.kind, a.payload), 0),
        // MemoryRoiStore não guarda data: no demo, tudo é "deste mês".
        minutesSaved: state.roi.events
          .filter((e) => e.merchantId === merchantId)
          .reduce((n, e) => n + e.minutesSaved, 0),
        aiCostUsd: state.runs
          .filter((r) => r.merchantId === merchantId && r.createdAt.getTime() >= from)
          .reduce((n, r) => n + r.costUsd, 0),
      };
    },
  };
}

/**
 * Restaura a loja demo (cron diário da T10): apaga uploads, aprovações, conversas, ROI,
 * avaliações sincronizadas e volta o catálogo mock ao seed. Mantém usuários, loja e segredo,
 * então quem está logado continua logado.
 */
export function resetDemoState(
  state: DemoState,
  env: Record<string, string | undefined> = process.env,
): void {
  const fresh = createDemoState(env);
  const reviewsFor = Object.fromEntries(
    state.merchants.map((m) => [
      m.id,
      { storeName: m.name, tone: 'acolhedor e direto', examples: [] },
    ]),
  );
  state.uploads = fresh.uploads;
  state.runs = demoRunHistory(state.merchants[0]?.id ?? '', new Date());
  state.approvalStore = fresh.approvalStore;
  state.conversationStore = fresh.conversationStore;
  state.roi = fresh.roi;
  state.reviews = new MemoryReviewSyncStore(reviewsFor);
  state.briefings = fresh.briefings;
  state.ifood = fresh.ifood;
}

/** Áudio do demo fica em memória; o painel toca pela rota GET /api/briefing/:merchantId/audio. */
export function demoBriefingStore(): MemoryBriefingStore {
  return new MemoryBriefingStore({
    urlFor: (path) => {
      const [merchantId = '', file = ''] = path.split('/');
      const day = file.split('.')[0] ?? '';
      return `/api/briefing/${merchantId}/audio?day=${day}`;
    },
  });
}

/** Números ilustrativos de um dia da Pizzaria Forno da Vila (mesmos itens do mock). */
export function demoBriefingMetrics(day: string): BriefingMetrics {
  return {
    day,
    sales: { ordersCount: 38, cancelledCount: 2, totalCents: 254_600, avgTicketCents: 6_700 },
    lastWeek: { ordersCount: 33, cancelledCount: 1, totalCents: 221_100, avgTicketCents: 6_700 },
    topItems: [
      { name: 'Pizza Margherita', units: 17, revenueCents: 101_830 },
      { name: 'Pizza Calabresa', units: 11, revenueCents: 59_290 },
      { name: 'Guaraná 2L', units: 14, revenueCents: 18_200 },
    ],
    reviews: { count: 4, avgRating: 4.25, lowCount: 1, unanswered: 1 },
  };
}

/** Agentes e passos que aparecem no histórico de exemplo (custos e latências ilustrativos). */
const DEMO_STEPS = [
  { agent: 'menu', step: 'extract', model: 'demo-vision', cost: 0.0031, ms: 7800 },
  { agent: 'menu', step: 'refine', model: 'demo-orchestrator', cost: 0.0011, ms: 2600 },
  { agent: 'reviews', step: 'classify', model: 'demo-fast', cost: 0.0002, ms: 900 },
  { agent: 'reviews', step: 'reply', model: 'demo-orchestrator', cost: 0.0009, ms: 2100 },
  { agent: 'analyst', step: 'sql', model: 'demo-orchestrator', cost: 0.0024, ms: 3300 },
  { agent: 'analyst', step: 'answer', model: 'demo-fast', cost: 0.0003, ms: 1100 },
  { agent: 'orchestrator', step: 'router', model: 'demo-fast', cost: 0.0001, ms: 600 },
] as const;

/**
 * 14 dias de uso de exemplo para a página /custos do modo demo. Determinístico (sem Math.random)
 * para a tela e os testes não mudarem a cada carga.
 */
export function demoRunHistory(
  merchantId: string,
  now: Date,
): Array<RunRow & { merchantId: string }> {
  const out: Array<RunRow & { merchantId: string }> = [];
  for (let day = 13; day >= 0; day--) {
    const perDay = 6 + ((day * 7) % 9);
    for (let i = 0; i < perDay; i++) {
      const s = DEMO_STEPS[(day + i * 3) % DEMO_STEPS.length] as (typeof DEMO_STEPS)[number];
      const jitter = 0.7 + ((day * 13 + i * 29) % 60) / 100;
      out.push({
        merchantId,
        agent: s.agent,
        step: s.step,
        model: s.model,
        costUsd: Number((s.cost * jitter).toFixed(6)),
        latencyMs: Math.round(s.ms * jitter),
        status: (day * 31 + i) % 47 === 0 ? 'error' : 'ok',
        traceId: null,
        createdAt: new Date(now.getTime() - day * 86_400_000 - (i + 1) * 37 * 60_000),
      });
    }
  }
  return out;
}
