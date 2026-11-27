import type { SimulateResult } from '@socio/agents';
import { Badge } from '@/components/ui/badge';
import { formatBRL } from '@/lib/money';

const pct = (n: number | null) => (n === null ? '—' : `${String(n).replace('.', ',')}%`);

const STATUS = {
  ok: { label: 'Dentro da margem', variant: 'success' },
  below_min_margin: { label: 'Abaixo da margem', variant: 'danger' },
  missing_cost: { label: 'Sem custo', variant: 'warning' },
} as const;

/** Resultado do promo.simulate: o que muda em cada item. Sem estado, serve no servidor e no cliente. */
export function PromoSimulation({ sim }: { sim: SimulateResult }) {
  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {sim.items.map((i) => (
          <li key={i.id} className="rounded-md border border-input p-3 text-sm">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="font-medium">{i.name}</span>
              <Badge variant={STATUS[i.status].variant}>{STATUS[i.status].label}</Badge>
              <span className="ml-auto tabular-nums">
                <s className="text-muted-foreground">{formatBRL(i.priceCents)}</s>{' '}
                {formatBRL(i.promoPriceCents)}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Margem {pct(i.marginPctBefore)} → {pct(i.marginPctAfter)}
              {i.breakEvenUpliftPct !== null &&
                ` · precisa vender ${pct(i.breakEvenUpliftPct)} a mais para empatar`}
              {` · volume esperado +${pct(i.expectedUpliftPct)}`}
            </p>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        Margem mínima da loja: {pct(sim.minMarginPct)}. Estimativa simples: cada 1% de desconto traz{' '}
        {String(sim.assumptions.elasticity).replace('.', ',')}% a mais de pedidos do item, até +
        {pct(sim.assumptions.maxUpliftPct)}. Não é previsão da sua loja.
      </p>
    </div>
  );
}
