# Segurança: modelo de ameaças

Escopo: painel (Next.js na Vercel), rotas `/api/*`, canal WhatsApp via n8n, MCP `ifood-parceiro`, Supabase e chamadas a modelos. Revisão da T21 em 27/11/2026.

## Ativos

| Ativo | Por que importa |
|---|---|
| Escrita na loja (cardápio, respostas, promoções) | Publicar errado custa dinheiro e reputação do restaurante |
| Dados de clientes (nome e telefone em avaliações e pedidos) | LGPD; nunca devem chegar ao modelo nem aos logs |
| Orçamento de IA | Cada mensagem gasta tokens; abuso vira conta |
| Vínculo número de WhatsApp → loja | Quem controla o número fala e aprova em nome do dono |
| Segredos (service role, tokens da Meta, HMAC do n8n) | Dão acesso total ao banco ou ao canal |

## Atores

- **Cliente do restaurante**: escreve avaliações e mensagens. Texto não confiável, com possível injeção de prompt.
- **Pessoa de fora**: manda mensagem ao número do Sócio, chama as rotas públicas e tenta replay ou CSRF.
- **Funcionário da loja**: membro sem papel de dono. Pode propor, mas não aprova.
- **Provedores** (Meta, n8n, LLMs, iFood): confiáveis para transporte, não para conteúdo.

## Controles

| Ameaça | Controle | Onde |
|---|---|---|
| Escrita sem o dono | Toda tool de escrita exige `approvalId` + token de uso único (hash, 24 h, UPDATE atômico). O token nunca chega ao modelo. Só `owner` aprova | `packages/agents/src/approvals`, `lib/flows.ts` `decideFor` |
| Injeção de prompt | Texto de terceiros vai em `untrusted()`, que mascara PII e remove o fechamento do delimitador até não sobrar nenhum. Os passos que leem esse texto não têm tools de escrita | `packages/llm/src/client.ts`, prompts |
| SQL do Analista | Parser real, só SELECT, só views `v_*`, LIMIT ≤ 1000, role `analyst_ro`, transação read only, timeout de 5 s, `app.merchant_id` fixado pelo servidor | `packages/agents/src/analyst/guard.ts`, `db.ts` |
| Webhook falso | Meta: `X-Hub-Signature-256`. n8n: HMAC com timestamp ±5 min. Cron: Bearer `CRON_SECRET`. Sem segredo, a rota falha fechada | `lib/agent-auth.ts`, `lib/wa-inbound.ts` |
| Replay | Dedup por wamid (WhatsApp). Assinatura do n8n vale uma vez (`ReplayGuard`). Cooldown de 2 min por loja no sync de avaliações | `lib/agent-auth.ts`, `lib/rate-limit.ts` |
| SSRF pelo `audioUrl` | Só link assinado do Storage deste projeto: https, host exato, sem redirect, até 2 MB | `lib/agent-audio.ts` |
| CSRF no painel | `Sec-Fetch-Site`/`Origin` conferidos nos POST com cookie. Cookies `sameSite=lax` | `lib/request-origin.ts` |
| Número sequestrado | Posse comprovada por código de 6 dígitos atrelado ao número (só o hash fica salvo, 30 min). 5 tentativas por número a cada 30 min. Resposta sempre genérica | `lib/whatsapp-link.ts`, `lib/wa-inbound.ts` |
| Abuso de custo | Limite por IP e por loja, teto de US$ por conversa e por loja/dia | `lib/rate-limit.ts`, `packages/llm/src/limits.ts` |
| Vazamento de PII | `maskPII` antes do LLM. Conversa do WhatsApp identificada por HMAC do número. Logs só com nome do erro e telefone mascarado. `wa_inbound_messages` guarda só id e hora, apagados após 8 dias | `packages/llm/src/pii.ts`, `lib/log.ts`, cron diário |
| Acesso entre lojas | RLS em todas as tabelas. `merchant_members` sem UPDATE pelo painel. Service role só no servidor (`createServiceClient` recusa o navegador) | `supabase/migrations`, `packages/db` |

## Riscos aceitos

1. **Rate limit, anti-replay e cooldown em memória, por instância.** Na Vercel, um replay pode cair em outra instância dentro dos 5 min. O teto de custo em US$ (que vale para todas as instâncias), o dedup por wamid e as aprovações limitam o dano. Se o tráfego crescer, a saída é Upstash/Redis.
2. **Segredo do n8n único, não por loja.** Quem tiver `N8N_WEBHOOK_SECRET` age por qualquer loja nas rotas do n8n, mas mesmo assim não publica nada sem o dono aprovar. A mitigação é guardar o segredo só no n8n e na Vercel e trocá-lo se vazar.
3. **Nome de cliente solto no comentário** ("Obrigada, João!") só é mascarado depois de gatilhos como "me chamo" e "Sr.". O iFood não entrega o nome do autor para passar ao `maskPII`. O impacto é baixo: o texto já é público na loja.
4. **MCP HTTP sem checagem de Origin.** Escuta em 127.0.0.1, exige Bearer de 32+ caracteres e não publica nesse modo (sem elicitation). Antes de expor além do localhost, colocar uma lista de Origin permitidos.
5. **Cooldown do sync liberado em falha.** Sync que falha devolve o cooldown para o retry. Falhas forçadas pelo painel continuam presas ao limite por IP e por loja, e ao teto de custo.
6. **Demo pública sem chaves.** O modo demo roda com mock do iFood e LLM fake. Os dados são sintéticos e restaurados todo dia.
7. **Áudio não pode ser mascarado antes da transcrição.** A voz vai inteira para o provedor do papel `audio`. O arquivo não é guardado nem vai ao Langfuse (`traceInput`), a transcrição vai mascarada para o trace, e o texto segue pelo `untrusted()` como qualquer mensagem. Só número verificado tem áudio baixado; falar "aprovo" não aprova.
