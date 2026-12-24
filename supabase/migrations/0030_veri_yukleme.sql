-- Veri yükleme (ekran görüntüsünden): reklam, reklam kelimeleri, arama terimleri; rozetler elle işaretlenir
drop policy if exists "rozet: sahibi yazar" on public.listing_badges;
create policy "rozet: sahibi yazar" on public.listing_badges for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter table public.listing_badges alter column owner_id set default auth.uid();

create table if not exists public.ad_listings (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  period text not null,
  listing_id bigint,
  title text not null,
  views integer not null default 0,
  clicks integer not null default 0,
  orders integer not null default 0,
  revenue numeric not null default 0,
  spend numeric not null default 0,
  uploaded_at timestamptz not null default now()
);
create index if not exists ad_listings_owner on public.ad_listings (owner_id, uploaded_at desc);
alter table public.ad_listings enable row level security;
drop policy if exists "reklam: sahibi" on public.ad_listings;
create policy "reklam: sahibi" on public.ad_listings for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create table if not exists public.ad_keywords (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  period text not null,
  listing_id bigint,
  listing_title text not null default '',
  keyword text not null,
  views integer not null default 0,
  clicks integer not null default 0,
  orders integer not null default 0,
  revenue numeric not null default 0,
  spend numeric not null default 0,
  closed boolean not null default false,
  uploaded_at timestamptz not null default now()
);
create index if not exists ad_keywords_owner on public.ad_keywords (owner_id, uploaded_at desc);
alter table public.ad_keywords enable row level security;
drop policy if exists "reklam kelime: sahibi" on public.ad_keywords;
create policy "reklam kelime: sahibi" on public.ad_keywords for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create table if not exists public.search_terms (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  period text not null,
  term text not null,
  visits integer not null default 0,
  uploaded_at timestamptz not null default now()
);
create index if not exists search_terms_owner on public.search_terms (owner_id, uploaded_at desc);
alter table public.search_terms enable row level security;
drop policy if exists "arama terimi: sahibi" on public.search_terms;
create policy "arama terimi: sahibi" on public.search_terms for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create table if not exists public.data_uploads (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null,
  period text not null default '',
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.data_uploads enable row level security;
drop policy if exists "yükleme: sahibi" on public.data_uploads;
create policy "yükleme: sahibi" on public.data_uploads for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Günlük mağaza toplamları ("Dün" ekran görüntüsünden): tüm zamanlar kartı son tam çekimin üstüne bunları ekler
create table if not exists public.shop_daily (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  visits integer,
  orders integer,
  revenue numeric,
  favorites integer,
  carts integer,
  uploaded_at timestamptz not null default now(),
  primary key (owner_id, day)
);
alter table public.shop_daily enable row level security;
drop policy if exists "günlük toplam: sahibi" on public.shop_daily;
create policy "günlük toplam: sahibi" on public.shop_daily for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
