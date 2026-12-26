-- Rakip mağaza hafızası: eRank'ten indirilen mağaza ilan listesi (CSV). Ürün üretmez; başlık kalıbı ve kelime için saklanır.
-- Aynı ilan yeniden yüklenirse güncellenir (listing_id tekil), çift kayıt olmaz.
create table if not exists public.rakip_listings (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  listing_id bigint not null,
  shop text not null,
  title text not null,
  tags text[] not null default '{}',
  views integer not null default 0,
  favorites integer not null default 0,
  est_sales integer not null default 0,
  daily_views numeric not null default 0,
  age_days integer,
  price numeric,
  uploaded_at timestamptz not null default now(),
  primary key (owner_id, listing_id)
);
create index if not exists rakip_listings_shop on public.rakip_listings (owner_id, shop);
alter table public.rakip_listings enable row level security;
create policy "rakip: sahibi okur" on public.rakip_listings for select to authenticated using (owner_id = (select auth.uid()));
create policy "rakip: sahibi yazar" on public.rakip_listings for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "rakip: sahibi günceller" on public.rakip_listings for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
