/**
 * Defesa contra CSRF nas rotas POST que usam a sessão do painel (cookie).
 *
 * Navegadores mandam `Sec-Fetch-Site` e/ou `Origin` em todo POST. Se algum deles indica outro
 * site, recusa. Sem nenhum dos dois (curl, testes, chamada de servidor), deixa passar: quem não
 * é navegador não carrega o cookie da vítima, e a sessão continua obrigatória.
 */
export function isSameOrigin(req: Request): boolean {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return false;

  const origin = req.headers.get('origin');
  if (origin === null) return true;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false; // "null" ou lixo: origem opaca, nunca o próprio painel.
  }
  const hosts = new Set<string>();
  try {
    hosts.add(new URL(req.url).host);
  } catch {
    // URL relativa (não acontece no Next): fica só com os headers.
  }
  for (const h of ['x-forwarded-host', 'host']) {
    const v = req.headers.get(h)?.split(',')[0]?.trim();
    if (v) hosts.add(v);
  }
  return hosts.has(originHost);
}
