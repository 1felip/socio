/**
 * Roteiro do briefing: modelo `fast` com os números de ontem; texto longo demais é
 * cortado na última frase que cabe. Modelo falhou ou devolveu lixo → roteiro de modelo
 * (template) com os mesmos números. O áudio sai sempre.
 */
import { countWords, generateText, loadPrompt, untrusted } from '@socio/llm';
import type { BriefingMetrics } from './metrics.ts';

export const BRIEFING_AGENT = 'briefing';
/** ~45 s de fala (skill tom-socio). */
export const MAX_SCRIPT_WORDS = 110;
const MIN_SCRIPT_WORDS = 12;

export function brl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  });
}

export function pctChange(now: number, before: number): number | null {
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}

/** Corta em frases inteiras até caber em `max` palavras. null se nem a primeira cabe. */
export function fitWords(text: string, max = MAX_SCRIPT_WORDS): string | null {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (countWords(clean) <= max) return clean;
  const sentences = clean.match(/[^.!?]+[.!?]+/g) ?? [];
  let out = '';
  for (const s of sentences) {
    const next = `${out} ${s.trim()}`.trim();
    if (countWords(next) > max) break;
    out = next;
  }
  return out ? out : null;
}

/** Sem modelo: frases prontas com os mesmos números. */
export function templateScript(merchantName: string, m: BriefingMetrics): string {
  const parts: string[] = [`Bom dia! Aqui é o Sócio com o resumo de ontem da ${merchantName}.`];
  if (m.sales.ordersCount === 0) {
    parts.push('Ontem não entrou nenhum pedido.');
  } else {
    const change = pctChange(m.sales.totalCents, m.lastWeek.totalCents);
    const cmp =
      change === null
        ? ''
        : change === 0
          ? ', igual à semana passada'
          : `, ${Math.abs(change)}% ${change > 0 ? 'a mais' : 'a menos'} que no mesmo dia da semana passada`;
    parts.push(
      `Foram ${m.sales.ordersCount} pedidos e ${brl(m.sales.totalCents)} de faturamento${cmp}.`,
    );
    const top = m.topItems[0];
    if (top) parts.push(`O campeão foi ${top.name}, com ${top.units} vendidos.`);
  }
  if (m.reviews.lowCount > 0) {
    parts.push(
      `Atenção: ${m.reviews.lowCount} ${m.reviews.lowCount === 1 ? 'avaliação ruim' : 'avaliações ruins'} ontem.`,
    );
  } else if (m.reviews.count > 0 && m.reviews.avgRating !== null) {
    parts.push(
      `As avaliações foram bem, nota média ${m.reviews.avgRating.toLocaleString('pt-BR')}.`,
    );
  }
  if (m.reviews.unanswered > 0) {
    parts.push(
      `Tem ${m.reviews.unanswered} sem resposta. Quer que eu prepare as respostas para você aprovar?`,
    );
  } else if (m.sales.ordersCount === 0) {
    parts.push('Quer que eu monte uma promoção para hoje?');
  } else {
    parts.push('Quer ver os números da semana no painel?');
  }
  return fitWords(parts.join(' ')) ?? parts.slice(0, 2).join(' ');
}

export interface BriefingScript {
  text: string;
  words: number;
  source: 'model' | 'template';
  costUsd: number;
}

/** Remove marcação que atrapalha a leitura em voz (markdown, listas, emojis). */
function speakable(text: string): string {
  return text
    .replace(/[*_#`>]/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function writeBriefingScript(input: {
  merchantId: string;
  merchantName: string;
  metrics: BriefingMetrics;
  timeZone?: string;
}): Promise<BriefingScript> {
  const { merchantName, metrics } = input;
  try {
    const prompt = loadPrompt(BRIEFING_AGENT, 'script');
    const res = await generateText({
      role: prompt.role,
      system: prompt.body,
      ...(prompt.temperature !== undefined ? { temperature: prompt.temperature } : {}),
      ctx: {
        merchantId: input.merchantId,
        agent: BRIEFING_AGENT,
        step: 'script',
        prompt,
        ...(input.timeZone ? { timeZone: input.timeZone } : {}),
      },
      maxOutputTokens: 400,
      prompt: [
        untrusted('loja', merchantName.slice(0, 80)),
        untrusted('numeros', JSON.stringify(metrics)),
      ].join('\n\n'),
    });
    const fitted = fitWords(speakable(res.text));
    if (fitted && countWords(fitted) >= MIN_SCRIPT_WORDS) {
      return { text: fitted, words: countWords(fitted), source: 'model', costUsd: res.costUsd };
    }
  } catch (err) {
    // Teto de custo, timeout ou modelo fora: cai para o template.
    console.warn(
      `[briefing] roteiro do modelo falhou: ${err instanceof Error ? err.message : err}`,
    );
  }
  const text = templateScript(merchantName, metrics);
  return { text, words: countWords(text), source: 'template', costUsd: 0 };
}
