-- T18 · Bucket privado do briefing diário.
-- Caminho: <merchant_id>/<dia>.mp3 (áudio) e <merchant_id>/<dia>.json (texto e números).
-- Só o servidor (service role) grava; membros da loja leem (URL assinada).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('briefings', 'briefings', false, 5242880, array['audio/mpeg', 'audio/wav', 'application/json'])
on conflict (id) do nothing;

create policy briefings_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'briefings'
    and (storage.foldername(name))[1] in (
      select m.merchant_id::text from public.merchant_members m
      where m.user_id = (select auth.uid())
    )
  );
