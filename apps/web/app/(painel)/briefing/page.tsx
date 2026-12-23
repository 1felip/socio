import { Card, CardTitle } from '@/components/ui/card';
import { briefingCards, formatBriefingDay } from '@/lib/briefing-view';
import { requireMerchant } from '@/lib/session';
import { GenerateBriefingForm } from './generate-form';

export default async function BriefingPage() {
  const { backend, merchant } = await requireMerchant();
  const briefing = await backend.latestBriefing(merchant.id);

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold">Briefing</h1>
        <p className="text-sm text-muted-foreground">
          {briefing
            ? `Resumo de ${formatBriefingDay(briefing.day)}.`
            : 'O resumo do dia anterior, em texto e áudio.'}
        </p>
      </div>

      {briefing ? (
        <>
          <Card className="space-y-3">
            <p className="whitespace-pre-line text-sm leading-relaxed">{briefing.script}</p>
            {briefing.audioUrl ? (
              // biome-ignore lint/a11y/useMediaCaption: o texto completo do áudio está logo acima.
              <audio
                controls
                preload="none"
                src={briefing.audioUrl}
                aria-label="Briefing em áudio"
                className="w-full"
              />
            ) : (
              <p className="text-xs text-muted-foreground">Este briefing saiu só em texto.</p>
            )}
          </Card>
          <div className="grid gap-3 sm:grid-cols-3">
            {briefingCards(briefing.metrics).map((c) => (
              <Card key={c.title}>
                <CardTitle>{c.title}</CardTitle>
                <p className="text-2xl font-semibold">{c.value}</p>
                <p className="text-xs text-muted-foreground">{c.hint}</p>
              </Card>
            ))}
          </div>
          {briefing.metrics.topItems.length > 0 && (
            <Card className="space-y-2">
              <CardTitle>Mais vendidos</CardTitle>
              <ol className="space-y-1 text-sm">
                {briefing.metrics.topItems.map((i) => (
                  <li key={i.name} className="flex justify-between gap-3">
                    <span>{i.name}</span>
                    <span className="text-muted-foreground">{i.units} un.</span>
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </>
      ) : (
        <Card className="text-center text-sm">
          Ainda não há briefing para esta loja. Quer que eu monte o de ontem agora?
        </Card>
      )}

      <GenerateBriefingForm label={briefing ? 'Atualizar briefing' : 'Montar briefing'} />
      {backend.mode === 'demo' && (
        <p className="text-xs text-muted-foreground">
          No modo demonstração os números são ilustrativos e o áudio é mudo.
        </p>
      )}
    </div>
  );
}
