# Handoff
Última tarefa: T18 Voz e briefing diário (doing: código completo; falta o aceite com voz real, que depende da T00). MCP analytics_query (T13) também foi completado.
O que mudou: tela /briefing (texto, áudio, números, "gerar agora" com o mesmo cooldown da rota); áudio do WhatsApp → packages/agents/src/voice/transcribe.ts (role audio) → "Entendi: …" → orquestrador (handleAudio em apps/web/lib/wa-inbound.ts); trace do Langfuse sem bytes de foto/áudio (traceInput); relatórios fixos nas views v_* em packages/agents/src/analyst/reports.ts, usados pelo MCP.
Atenção na próxima: transcrição só testada com LLM fake; validar com nota de voz real (OGG) quando houver chave. Aceite da T18: gerar briefing das 3 lojas com ElevenLabs e conferir < 60 s; aí fechar a tarefa.
Preço do gemini-3.8-flash dobra em 01/01/2027 (US$ 1,50 / 7,50 / 0,15): atualizar packages/llm/src/pricing.ts nessa data.
Workflow não importado no n8n e migration do bucket não aplicada (T00). Máquina Windows sem Python.
MCP: n8n e supabase falham porque N8N_BASE_URL e SUPABASE_PROJECT_REF não estão no ambiente.
Pendências sem chave: áudio no POST /api/agent (audioUrl ainda responde "não consigo ouvir"); teste de UI de /campanhas.
Falta do usuário (T00 e cia.): .env, fotos dos cardápios, Vercel, GitHub Secrets, app Meta e n8n (docs/deploy.md e docs/n8n.md); `supabase db push` das migrations.
Próxima tarefa sugerida: T00 (usuário) → T02 e aceite da T18.
