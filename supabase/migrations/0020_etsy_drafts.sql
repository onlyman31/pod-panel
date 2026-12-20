-- Etsy taslak gönderimi: tasarım başına durum + şablon (chartlar, varyant/fiyat, kargo)
alter table public.designs add column if not exists etsy jsonb;
create table if not exists public.etsy_template (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.etsy_template enable row level security;
drop policy if exists "etsy sablon: sahibi" on public.etsy_template;
create policy "etsy sablon: sahibi" on public.etsy_template for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
select 'etsy taslak hazir' as sonuc;
