/**
 * Erro em log sem o texto da mensagem: mensagens de Postgres, Supabase, Meta e provedores de
 * LLM podem citar valores (telefone, trecho de avaliação). Fica só o nome e o código.
 */
export function errorName(err: unknown): string {
  if (err instanceof Error) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' || typeof code === 'number' ? `${err.name}(${code})` : err.name;
  }
  return typeof err;
}
