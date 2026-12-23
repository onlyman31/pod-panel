-- POD Panel — Mağaza analizi: Etsy ilanlarının kopyası + günlük sayaç kayıtları (sadece okuma; Etsy'de hiçbir şeyi değiştirmez)

create table if not exists public.shop_listings (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  listing_id bigint not null,
  shop_id bigint not null,
  state text not null,
  title text not null default '',
  tags text[] not null default '{}',
  views integer not null default 0,
  favorites integer not null default 0,
  price numeric,
  currency text,
  sku text,
  section_id bigint,
  image_url text,
  url text,
  etsy_created_at timestamptz,
  etsy_updated_at timestamptz,
  synced_at timestamptz not null default now(),
  primary key (owner_id, listing_id)
);
alter table public.shop_listings enable row level security;
drop policy if exists "ilanlar: sahibi" on public.shop_listings;
create policy "ilanlar: sahibi" on public.shop_listings for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.shop_listings from anon;
grant select, insert, update, delete on public.shop_listings to authenticated;

-- Her gün ilanın toplam görüntülenme/favori sayısı; iki gün arasındaki fark = o dönemin rakamı
create table if not exists public.listing_snapshots (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  listing_id bigint not null,
  day date not null,
  views integer not null default 0,
  favorites integer not null default 0,
  primary key (owner_id, listing_id, day)
);
create index if not exists listing_snapshots_day on public.listing_snapshots (owner_id, day);
alter table public.listing_snapshots enable row level security;
drop policy if exists "sayaç: sahibi" on public.listing_snapshots;
create policy "sayaç: sahibi" on public.listing_snapshots for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.listing_snapshots from anon;
grant select, insert, update, delete on public.listing_snapshots to authenticated;
