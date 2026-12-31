# Handoff
Última tarefa: T18 Voz e briefing diário (doing: código completo; falta o aceite com voz real, que depende da T00). Também: T05, T14 e T22 (ver PROGRESS de 2026-12-30).
O que mudou: handlers do orquestrador num lugar só (apps/web/lib/intent-handlers.ts), usados pelo /api/agent e pelo WhatsApp; campanhas agora funcionam no WhatsApp; intenção avaliações (packages/agents/src/reviews/intent.ts) mostra até 3 respostas pendentes com botões; audioUrl do /api/agent transcrito (apps/web/lib/agent-audio.ts), só link assinado do Storage do projeto.
Atenção na próxima: transcrição só testada com LLM fake; validar com nota de voz real (OGG) quando houver chave. Aceite da T18: gerar briefing das 3 lojas com ElevenLabs e conferir < 60 s; aí fechar a tarefa.
Preço do gemini-3.8-flash: reajuste de 01/01/2027 já agendado em packages/llm/src/pricing.ts; conferir na página oficial depois da data.
Workflow não importado no n8n e migration do bucket não aplicada (T00). Máquina Windows sem Python.
MCP: n8n e supabase falham porque N8N_BASE_URL e SUPABASE_PROJECT_REF não estão no ambiente.
Pendências sem chave: teste de UI de /campanhas (ui-tester); foto por imageUrl no /api/agent ainda manda usar o painel.
Falta do usuário (T00 e cia.): .env, fotos dos cardápios, Vercel, GitHub Secrets, app Meta e n8n (docs/deploy.md e docs/n8n.md); `supabase db push` das migrations.
Próxima tarefa sugerida: T00 (usuário) → T02 e aceite da T18.
