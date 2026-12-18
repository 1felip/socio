# Handoff
Última tarefa: T18 Voz e briefing diário (doing, passo 3 de 4: workflow n8n pronto)
O que mudou: n8n/briefing-daily.json (10h SP, HMAC por loja de SOCIO_MERCHANT_IDS → POST /api/briefing/:id → replies → wa-buttons); POST assinado agora devolve `replies` (texto + link https do áudio, se houver) para donos com WhatsApp verificado (briefingMessage em apps/web/lib/briefing-endpoint.ts); docs/n8n.md atualizado.
Atenção na próxima: falta na T18 1) áudio recebido → transcrição → "Entendi: …"; 2) texto do briefing no painel (GET /api/briefing/:id). Workflow não importado no n8n (T00). Migration do bucket não aplicada (T00). /campanhas sem teste de UI. Máquina Windows sem Python.
MCP: n8n e supabase falham porque N8N_BASE_URL e SUPABASE_PROJECT_REF não estão no ambiente.
Pendências sem chave: T18 itens acima; MCP analytics_query real (hoje resumo fixo).
Falta do usuário (T00 e cia.): .env, fotos dos cardápios, Vercel, GitHub Secrets, app Meta e n8n (docs/deploy.md e docs/n8n.md); `supabase db push` das migrations.
Próxima tarefa sugerida: continuar T18 (texto do briefing no painel, depois áudio → transcrição); T02 segue bloqueada por T00.
Fluxo: /next → implementar → /done → /clear
