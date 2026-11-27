# Handoff
Última tarefa: T21 Revisão de segurança e PII (done; deps T14/T15/T17 ainda doing, adiantada sem chaves).
O que mudou: apps/web/lib/{agent-auth (ReplayGuard), rate-limit (baldes merchant/link, cooldown do sync, undo), request-origin, log, wa-reviews, reviews-sync-endpoint, agent-endpoint, wa-inbound, demo-reset-endpoint (purga 8 dias), security.test}.ts; backend.purgeInboundMessages; app/actions.ts (limite por loja); packages/llm untrusted() com stripClosingTag; mcp-ifood publishPreview; docs/security.md; D25.
env.example corrigido: WHATSAPP_TOKEN (não ACCESS_TOKEN) + SESSION_SECRET, CRON_SECRET, SOCIO_APP_URL, DEMO_MERCHANT_IDS, RATE_LIMIT_*, SOCIO_MCP_*.
Atenção na próxima: máquina nova (Windows) com Node 26 (sem corepack; pnpm 12.15 via npm -g) e Git; abra o claude DENTRO de C:\Felipe\socio, senão os subagentes do projeto não carregam.
Pendências sem chave (o usuário quer adiantar tudo antes do .env): 1) promo no orquestrador e no painel + PromoStoreData Supabase; 2) T18 voz/briefing com LLM/TTS fake; 3) MCP analytics_query real (hoje resumo fixo); 4) aviso do Turbopack em packages/llm/src/prompts.ts:63.
Falta do usuário (T00 e cia.): .env, fotos dos cardápios, Vercel, GitHub Secrets, app Meta e n8n (lista completa em docs/deploy.md e docs/n8n.md).
Próxima tarefa sugerida: roadmap aponta T02 (bloqueada por T00); fazer antes as pendências sem chave acima.
