# Handoff
Última tarefa: pendência 4 — aviso do Turbopack em packages/llm/src/prompts.ts (resolvido; T02 segue doing, bloqueada pela T00).
O que mudou: packages/llm/src/prompts.ts:63, comentário turbopackIgnore movido para dentro do join(); `pnpm build` em apps/web sai sem avisos; pnpm check ok (458 testes).
Atenção na próxima: /campanhas sem teste de UI (rodar ui-tester; MCP do Playwright não conectou nesta sessão); prompt promo/extract sem eval (sem chave); Supabase usa catalog_items.external_id como id do item na promoção. Máquina Windows sem Python; abra o claude dentro de C:\Felipe\socio.
MCP: n8n e supabase falham porque N8N_BASE_URL e SUPABASE_PROJECT_REF não estão no ambiente (setx + reabrir terminal).
Pendências sem chave: 2) T18 voz/briefing com LLM/TTS fake; 3) MCP analytics_query real (hoje resumo fixo).
Falta do usuário (T00 e cia.): .env, fotos dos cardápios, Vercel, GitHub Secrets, app Meta e n8n (docs/deploy.md e docs/n8n.md).
Próxima tarefa sugerida: roadmap aponta T02 (bloqueada por T00); fazer antes as pendências sem chave acima.
Fluxo: /next → implementar → /done → /clear
