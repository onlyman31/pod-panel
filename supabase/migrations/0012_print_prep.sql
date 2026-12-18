-- POD Panel — Adım 6a: baskıya hazırlık (temizlik, büyütme, 4200×4800 300 DPI)
alter table public.designs
  add column if not exists clean_path text,
  add column if not exists print_path text,
  add column if not exists print_status text not null default 'none'
    check (print_status in ('none', 'clean', 'upscaled', 'ready')),
  add column if not exists prep_report jsonb not null default '{}'::jsonb;

drop policy if exists "tasarım dosyası: sahibi günceller" on storage.objects;
create policy "tasarım dosyası: sahibi günceller" on storage.objects for update to authenticated
  using (bucket_id = 'designs' and (storage.foldername(name))[1] = (select auth.uid())::text);
