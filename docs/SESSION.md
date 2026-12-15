# Handoff
Última tarefa: T18 Voz e briefing diário (doing, passo 2 de 4: endpoint pronto)
O que mudou: POST/GET /api/briefing/[merchantId] (+ /audio no demo) em apps/web/lib/briefing-endpoint.ts; Backend.generateBriefing/latestBriefing/briefingAudio (demo: números fixos, template, voz fake; supabase: Analista + ElevenLabs + bucket `briefings`, SupabaseBriefingStore guarda áudio e JSON por dia, sem tabela nova); migration 20261214000001_briefings_bucket.sql.
Atenção na próxima: falta na T18 1) áudio recebido → transcrição → "Entendi: …"; 2) workflow n8n/briefing-daily.json (10h SP, HMAC, corpo {merchantId}); 3) texto do briefing no painel (GET /api/briefing/:id). Migration não aplicada (T00). /campanhas sem teste de UI. Máquina Windows sem Python.
MCP: n8n e supabase falham porque N8N_BASE_URL e SUPABASE_PROJECT_REF não estão no ambiente.
Pendências sem chave: T18 itens acima; MCP analytics_query real (hoje resumo fixo).
Falta do usuário (T00 e cia.): .env, fotos dos cardápios, Vercel, GitHub Secrets, app Meta e n8n (docs/deploy.md e docs/n8n.md); `supabase db push` das migrations.
Próxima tarefa sugerida: continuar T18 (painel + workflow n8n); T02 segue bloqueada por T00.
Fluxo: /next → implementar → /done → /clear
