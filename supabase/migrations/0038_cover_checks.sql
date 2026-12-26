-- Kapak kontrolü: "görülmüş ama favori almamış" ilanların kapak görselini yapay zekâ ile kontrol eder (sadece okur, Etsy'de bir şey değiştirmez)
create table if not exists public.listing_cover_checks (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  listing_id bigint not null,
  verdict text not null check (verdict in ('iyi', 'sorun')),
  notes text[] not null default '{}',
  image_url text,
  checked_at timestamptz not null default now(),
  primary key (owner_id, listing_id)
);
alter table public.listing_cover_checks enable row level security;
drop policy if exists "kapak: sahibi okur" on public.listing_cover_checks;
create policy "kapak: sahibi okur" on public.listing_cover_checks for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists "kapak: sahibi yazar" on public.listing_cover_checks;
create policy "kapak: sahibi yazar" on public.listing_cover_checks for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists "kapak: sahibi günceller" on public.listing_cover_checks;
create policy "kapak: sahibi günceller" on public.listing_cover_checks for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
