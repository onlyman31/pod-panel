-- POD Panel — Köprü eklentisi: Etsy İstatistik sayfasındaki ilan başı ziyaret / favori / sipariş / gelir
-- Eklenti, kullanıcının kendi Chrome'unda Etsy'yi insan hızında okur ve bu anahtarla yazar (sadece yazma yetkisi).

create table if not exists public.listing_stats (
  owner_id uuid not null references auth.users (id) on delete cascade,
  listing_id bigint not null,
  range text not null,                 -- last_7 | last_30 | all_time
  visits integer not null default 0,
  favorites integer not null default 0,
  orders integer not null default 0,
  revenue numeric not null default 0,
  fetched_at timestamptz not null default now(),
  primary key (owner_id, listing_id, range)
);
alter table public.listing_stats enable row level security;
drop policy if exists "istatistik: sahibi okur" on public.listing_stats;
create policy "istatistik: sahibi okur" on public.listing_stats for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.listing_stats from anon;
grant select on public.listing_stats to authenticated;

-- Her gün (dün) ayrı kayıt: günlük geçmiş
create table if not exists public.listing_daily (
  owner_id uuid not null references auth.users (id) on delete cascade,
  listing_id bigint not null,
  day date not null,
  visits integer not null default 0,
  favorites integer not null default 0,
  orders integer not null default 0,
  revenue numeric not null default 0,
  primary key (owner_id, listing_id, day)
);
create index if not exists listing_daily_day on public.listing_daily (owner_id, day);
alter table public.listing_daily enable row level security;
drop policy if exists "günlük: sahibi okur" on public.listing_daily;
create policy "günlük: sahibi okur" on public.listing_daily for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.listing_daily from anon;
grant select on public.listing_daily to authenticated;

-- Köprü çalışma kaydı (panelde "son çekim" göstermek için)
create table if not exists public.kopru_runs (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  range text not null,
  rows integer not null default 0,
  note text,
  created_at timestamptz not null default now()
);
alter table public.kopru_runs enable row level security;
drop policy if exists "köprü kaydı: sahibi okur" on public.kopru_runs;
create policy "köprü kaydı: sahibi okur" on public.kopru_runs for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.kopru_runs from anon;
grant select on public.kopru_runs to authenticated;

create table if not exists public.kopru_tokens (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  token text not null unique,
  created_at timestamptz not null default now()
);
alter table public.kopru_tokens enable row level security;
drop policy if exists "köprü anahtarı: sahibi okur" on public.kopru_tokens;
create policy "köprü anahtarı: sahibi okur" on public.kopru_tokens for select to authenticated using (owner_id = (select auth.uid()));

create or replace function public.kopru_token_get()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  t text;
begin
  if auth.uid() is null then raise exception 'giriş yok'; end if;
  select token into t from public.kopru_tokens where owner_id = auth.uid();
  if t is null then
    t := encode(extensions.gen_random_bytes(24), 'hex');
    insert into public.kopru_tokens (owner_id, token) values (auth.uid(), t);
  end if;
  return t;
end;
$$;

-- Eklenti: bir sayfa (en fazla 100 ilan) yazar. p_day verilirse günlük kayıt, yoksa dönem kaydı.
create or replace function public.kopru_ingest(p_token text, p_range text, p_day date, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  n integer := 0;
begin
  select owner_id into uid from public.kopru_tokens where token = p_token and length(p_token) = 48;
  if uid is null then raise exception 'yetkisiz'; end if;
  if p_range not in ('yesterday', 'last_7', 'last_30', 'all_time') then raise exception 'geçersiz dönem'; end if;
  if p_range = 'yesterday' then
    insert into public.listing_daily (owner_id, listing_id, day, visits, favorites, orders, revenue)
    select uid, (r->>'id')::bigint, p_day, coalesce((r->>'visits')::integer, 0), coalesce((r->>'favorites')::integer, 0),
           coalesce((r->>'orders')::integer, 0), coalesce((r->>'revenue')::numeric, 0)
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
    where (r->>'id') ~ '^[0-9]+$'
    on conflict (owner_id, listing_id, day) do update set visits = excluded.visits, favorites = excluded.favorites, orders = excluded.orders, revenue = excluded.revenue;
  else
    insert into public.listing_stats (owner_id, listing_id, range, visits, favorites, orders, revenue, fetched_at)
    select uid, (r->>'id')::bigint, p_range, coalesce((r->>'visits')::integer, 0), coalesce((r->>'favorites')::integer, 0),
           coalesce((r->>'orders')::integer, 0), coalesce((r->>'revenue')::numeric, 0), now()
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
    where (r->>'id') ~ '^[0-9]+$'
    on conflict (owner_id, listing_id, range) do update set visits = excluded.visits, favorites = excluded.favorites, orders = excluded.orders, revenue = excluded.revenue, fetched_at = now();
  end if;
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.kopru_done(p_token text, p_range text, p_rows integer, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
begin
  select owner_id into uid from public.kopru_tokens where token = p_token and length(p_token) = 48;
  if uid is null then raise exception 'yetkisiz'; end if;
  insert into public.kopru_runs (owner_id, range, rows, note) values (uid, left(p_range, 20), coalesce(p_rows, 0), left(p_note, 300));
end;
$$;

revoke all on function public.kopru_token_get() from public;
revoke all on function public.kopru_ingest(text, text, date, jsonb) from public;
revoke all on function public.kopru_done(text, text, integer, text) from public;
grant execute on function public.kopru_token_get() to authenticated;
grant execute on function public.kopru_ingest(text, text, date, jsonb) to anon, authenticated;
grant execute on function public.kopru_done(text, text, integer, text) to anon, authenticated;

-- Sepette bırakılanlar (Etsy İstatistik → "Total abandoned carts"): dün ayrı gün kaydı, 7/30 gün dönem kaydı
create table if not exists public.shop_carts (
  owner_id uuid not null references auth.users (id) on delete cascade,
  period text not null,                -- 'gun:YYYY-MM-DD' | 'last_7' | 'last_30'
  carts integer not null default 0,
  listings integer not null default 0,
  revenue numeric not null default 0,
  fetched_at timestamptz not null default now(),
  primary key (owner_id, period)
);
alter table public.shop_carts enable row level security;
drop policy if exists "sepet: sahibi okur" on public.shop_carts;
create policy "sepet: sahibi okur" on public.shop_carts for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.shop_carts from anon;
grant select on public.shop_carts to authenticated;

create or replace function public.kopru_carts(p_token text, p_period text, p_carts integer, p_listings integer, p_revenue numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
begin
  select owner_id into uid from public.kopru_tokens where token = p_token and length(p_token) = 48;
  if uid is null then raise exception 'yetkisiz'; end if;
  if p_period !~ '^(gun:[0-9]{4}-[0-9]{2}-[0-9]{2}|last_7|last_30)$' then raise exception 'geçersiz dönem'; end if;
  insert into public.shop_carts (owner_id, period, carts, listings, revenue, fetched_at)
  values (uid, p_period, greatest(0, coalesce(p_carts, 0)), greatest(0, coalesce(p_listings, 0)), greatest(0, coalesce(p_revenue, 0)), now())
  on conflict (owner_id, period) do update set carts = excluded.carts, listings = excluded.listings, revenue = excluded.revenue, fetched_at = now();
end;
$$;
revoke all on function public.kopru_carts(text, text, integer, integer, numeric) from public;
grant execute on function public.kopru_carts(text, text, integer, integer, numeric) to anon, authenticated;
