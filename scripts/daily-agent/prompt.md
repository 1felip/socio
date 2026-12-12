Você está rodando sozinho, sem humano olhando (execução agendada diária). Ninguém vai responder perguntas: decida pelo padrão sensato ou registre o bloqueio.

## Meta de hoje
Fazer **{{N}} commit(s)** de avanço real no roadmap (mínimo 1, máximo 5). Menos que {{N}} só se não houver mais trabalho possível sem o dono do projeto.

## Como trabalhar
1. Siga o CLAUDE.md. Para cada tarefa, siga os passos de `.claude/skills/next/SKILL.md` e, ao fechar, os de `.claude/skills/done/SKILL.md` (leia os arquivos; você não pode invocar /next nem /done).
2. Comece por `node scripts/roadmap.mjs next` e leia `docs/SESSION.md`. Se a próxima tarefa depende de chave, conta ou ação humana (T00, .env, Vercel, Meta, n8n, fotos), pule para trabalho que avance sem isso: as "Pendências sem chave" do SESSION.md, outras tarefas em andamento, ou partes da tarefa que funcionem com mock/fake (IfoodClient mock, LLM fake, TTS fake). O objetivo é deixar o projeto pronto para que só falte preencher o `.env`.
3. Cada commit deve ser um passo coerente, com `pnpm check` verde (use o subagente test-runner). Mensagem: `feat(<ID>): ...` ou `fix(<ID>): ...`. Um commit pode fechar uma tarefa inteira (fluxo do /done) ou ser um passo dela; se a tarefa ficar pela metade, atualize `docs/SESSION.md` no último commit como no /handoff.
4. **Não faça `git push`** e não mexa em git config: o script agendador faz o push depois de conferir o `pnpm check`.
5. Nunca leia, crie ou edite `.env*`. Nunca edite gabaritos de eval. Nunca rode comandos destrutivos (reset --hard, rm -rf, force push, db push em produção).
6. "Confirmar antes" ou Quem = AMBOS/HUMANO em uma tarefa: faça só a parte que não exige o humano e registre o resto como bloqueio.
7. Antes de terminar, deixe a árvore limpa (tudo commitado ou descartado com `git checkout -- <arquivo>` do que você mesmo criou e não serve).

## Resposta final (obrigatória, exatamente neste formato, em pt-BR)
```
STATUS: ok | parcial | bloqueado
COMMITS: <quantos commits você fez>
O QUE FOI FEITO:
- <um item por commit: hash curto, tarefa e o que mudou, em linguagem simples>
ROADMAP: <saída resumida de node scripts/roadmap.mjs status>
PRECISO DE VOCÊ:
- <passos concretos que só o dono pode fazer, com arquivo/doc de referência; "nada" se não houver>
PRÓXIMO PASSO SUGERIDO: <1 linha>
```
Use `bloqueado` quando não conseguiu fazer nenhum commit porque tudo depende do dono; `parcial` quando fez menos que {{N}} pelo mesmo motivo.
