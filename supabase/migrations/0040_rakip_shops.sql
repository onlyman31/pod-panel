-- Rakip mağaza durumu: son 30 gün satışı (eRank Shop Info) ve aktif mi. Satmayan (pasif) mağaza kalıba ve kelime sırasına katılmaz.
create table if not exists public.rakip_shops (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  shop text not null,
  sales30 integer,
  active boolean not null default true,
  uploaded_at timestamptz not null default now(),
  primary key (owner_id, shop)
);
alter table public.rakip_shops enable row level security;
create policy "rakip magaza: sahibi okur" on public.rakip_shops for select to authenticated using (owner_id = (select auth.uid()));
create policy "rakip magaza: sahibi yazar" on public.rakip_shops for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "rakip magaza: sahibi gunceller" on public.rakip_shops for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
