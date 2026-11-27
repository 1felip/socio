# Handoff
Última tarefa: T22 Campanhas, continuação: promo no orquestrador e no painel (done; pendência 1 do handoff anterior).
O que mudou: packages/agents/src/promo/{data,intent}.ts + prompts/promo/extract.v1.md (intenção campanhas → aprovação promo.create); apps/web/lib/backend/{promo-data.ts, demo.ts (DEMO_ITEM_COSTS), supabase.ts, types.ts (promoData, promoPublisher)}; flows.ts (simulatePromoFor, proposePromoFor, decideFor executa promo.create e checa margem antes do approve); app/(painel)/campanhas, components/promo-simulation.tsx, tela da aprovação re-simula; D26.
Atenção na próxima: /campanhas sem teste de UI (rodar ui-tester); prompt promo/extract sem eval (sem chave); Supabase usa catalog_items.external_id como id do item na promoção. Máquina Windows sem Python; abra o claude dentro de C:\Felipe\socio.
MCP: n8n e supabase falham porque N8N_BASE_URL e SUPABASE_PROJECT_REF não estão no ambiente (setx + reabrir terminal).
Pendências sem chave: 2) T18 voz/briefing com LLM/TTS fake; 3) MCP analytics_query real (hoje resumo fixo); 4) aviso do Turbopack em packages/llm/src/prompts.ts:63.
Falta do usuário (T00 e cia.): .env, fotos dos cardápios, Vercel, GitHub Secrets, app Meta e n8n (docs/deploy.md e docs/n8n.md).
Próxima tarefa sugerida: roadmap aponta T02 (bloqueada por T00); fazer antes as pendências sem chave acima.
