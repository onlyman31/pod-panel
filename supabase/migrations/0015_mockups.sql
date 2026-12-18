-- POD Panel — Adım 7: Mockup (Mockup Studio motoru + şablonları)
create table if not exists public.mockup_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  product text not null default 'tshirt',
  name text not null,
  color text not null default '',
  kind text not null default 'katli' check (kind in ('katli', 'model', 'duz')),
  storage_path text not null,
  cfg jsonb not null,
  enabled boolean not null default true,
  sort int not null default 100,
  created_at timestamptz not null default now(),
  unique (owner_id, product, name)
);
alter table public.mockup_templates enable row level security;
drop policy if exists "mockup sablon: sahibi" on public.mockup_templates;
create policy "mockup sablon: sahibi" on public.mockup_templates for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create table if not exists public.design_mockups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  design_id uuid not null references public.designs (id) on delete cascade,
  template_id uuid references public.mockup_templates (id) on delete set null,
  template_name text not null default '',
  storage_path text not null,
  drive_id text,
  sort int not null default 100,
  report jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (design_id, template_name)
);
alter table public.design_mockups enable row level security;
drop policy if exists "tasarim mockup: sahibi" on public.design_mockups;
create policy "tasarim mockup: sahibi" on public.design_mockups for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Dosyalar: şablon fotoğrafları ve üretilen mockup'lar (her kullanıcı kendi klasörü)
insert into storage.buckets (id, name, public) values ('mockups', 'mockups', false) on conflict (id) do nothing;
drop policy if exists "mockups: sahibi okur" on storage.objects;
create policy "mockups: sahibi okur" on storage.objects for select to authenticated
  using (bucket_id = 'mockups' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "mockups: sahibi yazar" on storage.objects;
create policy "mockups: sahibi yazar" on storage.objects for insert to authenticated
  with check (bucket_id = 'mockups' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "mockups: sahibi gunceller" on storage.objects;
create policy "mockups: sahibi gunceller" on storage.objects for update to authenticated
  using (bucket_id = 'mockups' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "mockups: sahibi siler" on storage.objects;
create policy "mockups: sahibi siler" on storage.objects for delete to authenticated
  using (bucket_id = 'mockups' and (storage.foldername(name))[1] = (select auth.uid())::text);
