import { localDate } from '@socio/agents';
import Link from 'next/link';
import { Card } from '@/components/ui/card';
import { requireMerchant } from '@/lib/session';
import { PromoForm } from './promo-form';

const DAY_MS = 24 * 60 * 60 * 1000;

export default async function CampaignsPage() {
  const { backend, merchant } = await requireMerchant();
  let items: Awaited<ReturnType<typeof backend.promoData.listItems>> | null = null;
  try {
    items = await backend.promoData.listItems(merchant.id);
  } catch {
    items = null;
  }
  const now = Date.now();
  const defaults = {
    startDate: localDate(new Date(now + DAY_MS)),
    endDate: localDate(new Date(now + 3 * DAY_MS)),
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold">Campanhas</h1>
        <p className="text-sm text-muted-foreground">
          Monte uma promoção e veja quanto sobra de margem em cada item antes de pedir aprovação.
          Nada muda na loja sem o ok do dono.
        </p>
      </div>

      {items === null ? (
        <Card>
          <p role="alert" className="text-sm text-red-600">
            Não consegui ler o cardápio agora. Atualize a página daqui a pouco.
          </p>
        </Card>
      ) : items.length === 0 ? (
        <Card className="space-y-2">
          <p className="text-sm">Ainda não tem item publicado para colocar em promoção.</p>
          <Link href="/cardapio/novo" className="text-sm underline">
            Mandar foto do cardápio
          </Link>
        </Card>
      ) : (
        <PromoForm
          items={items.map((i) => ({
            id: i.id,
            name: i.name,
            priceCents: i.priceCents,
            hasCost: i.costCents !== null,
          }))}
          defaults={defaults}
        />
      )}

      <p className="text-xs text-muted-foreground">
        Também dá para pedir pelo WhatsApp: “20% na margherita no fim de semana”.
      </p>
    </div>
  );
}
