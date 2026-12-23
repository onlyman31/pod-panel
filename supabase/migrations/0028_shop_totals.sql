-- POD Panel — Köprü: Etsy İstatistik sayfasının kendi mağaza toplamları (Etsy'deki rakamla birebir) + "bugün"
create table if not exists public.shop_totals (
  owner_id uuid not null references auth.users (id) on delete cascade,
  range text not null,                  -- today | yesterday | last_7 | last_30 | all_time
  visits integer not null default 0,
  orders integer not null default 0,
  revenue numeric not null default 0,
  conversion numeric,
  favorites integer,
  fetched_at timestamptz not null default now(),
  primary key (owner_id, range)
);
alter table public.shop_totals enable row level security;
drop policy if exists "toplam: sahibi okur" on public.shop_totals;
create policy "toplam: sahibi okur" on public.shop_totals for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.shop_totals from anon;
grant select on public.shop_totals to authenticated;

create or replace function public.kopru_totals(p_token text, p_range text, p_visits integer, p_orders integer, p_revenue numeric, p_conversion numeric, p_favorites integer)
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
  if p_range not in ('today', 'yesterday', 'last_7', 'last_30', 'all_time') then raise exception 'geçersiz dönem'; end if;
  insert into public.shop_totals (owner_id, range, visits, orders, revenue, conversion, favorites, fetched_at)
  values (uid, p_range, greatest(0, coalesce(p_visits, 0)), greatest(0, coalesce(p_orders, 0)), greatest(0, coalesce(p_revenue, 0)), p_conversion, p_favorites, now())
  on conflict (owner_id, range) do update set visits = excluded.visits, orders = excluded.orders, revenue = excluded.revenue,
    conversion = excluded.conversion, favorites = coalesce(excluded.favorites, public.shop_totals.favorites), fetched_at = now();
end;
$$;
revoke all on function public.kopru_totals(text, text, integer, integer, numeric, numeric, integer) from public;
grant execute on function public.kopru_totals(text, text, integer, integer, numeric, numeric, integer) to anon, authenticated;

-- ilan rakamlarında "bugün" de olsun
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
  if p_range not in ('today', 'yesterday', 'last_7', 'last_30', 'all_time') then raise exception 'geçersiz dönem'; end if;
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
