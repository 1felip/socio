/** Números do briefing prontos para a tela (sem React, para testar). */
import type { BriefingMetrics } from '@socio/agents';
import { formatBRL } from './money.ts';

export interface BriefingCard {
  title: string;
  value: string;
  hint: string;
}

/** 'AAAA-MM-DD' → 'terça-feira, 10 de novembro'. O dia já é local da loja: formata em UTC. */
export function formatBriefingDay(day: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(`${day}T12:00:00Z`));
}

function versusLastWeek(now: number, before: number): string {
  if (before <= 0) return 'sem base na semana passada';
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return 'igual à semana passada';
  return `${Math.abs(pct)}% ${pct > 0 ? 'a mais' : 'a menos'} que na semana passada`;
}

export function briefingCards(m: BriefingMetrics): BriefingCard[] {
  const { sales, lastWeek, reviews } = m;
  const rating = reviews.avgRating;
  return [
    {
      title: 'Faturamento',
      value: formatBRL(sales.totalCents),
      hint: versusLastWeek(sales.totalCents, lastWeek.totalCents),
    },
    {
      title: 'Pedidos',
      value: String(sales.ordersCount),
      hint: versusLastWeek(sales.ordersCount, lastWeek.ordersCount),
    },
    {
      title: 'Avaliações',
      value:
        rating === null
          ? 'Nenhuma'
          : `Nota ${rating.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}`,
      hint:
        reviews.count === 0
          ? 'nenhuma no dia'
          : `${reviews.count} no dia, ${reviews.unanswered} sem resposta`,
    },
  ];
}
