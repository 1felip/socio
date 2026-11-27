'use client';

import { useActionState } from 'react';
import { type PromoFormState, promoAction } from '@/app/actions';
import { PromoSimulation } from '@/components/promo-simulation';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { formatBRL } from '@/lib/money';

export interface PromoFormItem {
  id: string;
  name: string;
  priceCents: number;
  hasCost: boolean;
}

export function PromoForm({
  items,
  defaults,
}: {
  items: PromoFormItem[];
  defaults: { startDate: string; endDate: string };
}) {
  const [state, action, pending] = useActionState<PromoFormState, FormData>(promoAction, {});
  const sim = state.simulation;

  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="name">Nome da promoção</Label>
          <Input
            id="name"
            name="name"
            required
            maxLength={120}
            placeholder="Ex.: Fim de semana da pizza"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="discountPct">Desconto (%)</Label>
          <Input
            id="discountPct"
            name="discountPct"
            type="number"
            inputMode="numeric"
            min={1}
            max={70}
            step={1}
            required
            defaultValue={15}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor="startDate">Início</Label>
            <Input
              id="startDate"
              name="startDate"
              type="date"
              required
              defaultValue={defaults.startDate}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="endDate">Fim</Label>
            <Input
              id="endDate"
              name="endDate"
              type="date"
              required
              defaultValue={defaults.endDate}
            />
          </div>
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Itens</legend>
        {items.map((i) => (
          <label
            key={i.id}
            className="flex items-center gap-2 rounded-md border border-input p-2 text-sm"
          >
            <input type="checkbox" name="item" value={i.id} className="size-4" />
            <span>{i.name}</span>
            {!i.hasCost && <span className="text-xs text-amber-700">sem custo cadastrado</span>}
            <span className="ml-auto tabular-nums text-muted-foreground">
              {formatBRL(i.priceCents)}
            </span>
          </label>
        ))}
      </fieldset>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="submit" name="op" value="simulate" variant="outline" disabled={pending}>
          {pending ? 'Calculando…' : 'Simular'}
        </Button>
        {sim?.ok && (
          <Button type="submit" name="op" value="propose" disabled={pending}>
            Pedir aprovação
          </Button>
        )}
      </div>

      {state.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}

      {sim && !pending && (
        <Card className="space-y-3" aria-live="polite">
          <p className="text-sm">
            {sim.ok
              ? 'Todos os itens ficam dentro da sua margem mínima. Se estiver bom, peça a aprovação.'
              : 'Algum item fura a margem mínima ou está sem custo. Ajuste o desconto ou tire o item.'}
          </p>
          <PromoSimulation sim={sim} />
        </Card>
      )}
    </form>
  );
}
