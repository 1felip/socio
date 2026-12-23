'use client';

import { useActionState } from 'react';
import { type FormState, generateBriefingAction } from '@/app/actions';
import { Button } from '@/components/ui/button';

export function GenerateBriefingForm({ label }: { label: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(generateBriefingAction, {});
  return (
    <form action={action} className="space-y-2">
      <Button type="submit" disabled={pending}>
        {pending ? 'Montando…' : label}
      </Button>
      <p className="text-sm" aria-live="polite">
        {pending
          ? 'Juntando os números de ontem e gravando o áudio.'
          : (state.error ?? state.message ?? '')}
      </p>
    </form>
  );
}
