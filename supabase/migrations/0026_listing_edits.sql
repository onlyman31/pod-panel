-- POD Panel — Mağaza analizi: panelden yapılan her ilan düzeltmesinin kaydı (öncesi/sonrası, geri almak için)
create table if not exists public.listing_edits (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  listing_id bigint not null,
  kind text not null,               -- metin | gorsel_sira | gorsel_sil | gorsel_ekle
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index if not exists listing_edits_listing on public.listing_edits (owner_id, listing_id, created_at desc);
alter table public.listing_edits enable row level security;
drop policy if exists "düzeltme: sahibi okur" on public.listing_edits;
create policy "düzeltme: sahibi okur" on public.listing_edits for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists "düzeltme: sahibi ekler" on public.listing_edits;
create policy "düzeltme: sahibi ekler" on public.listing_edits for insert to authenticated with check (owner_id = (select auth.uid()));
revoke all on public.listing_edits from anon;
grant select, insert on public.listing_edits to authenticated;
