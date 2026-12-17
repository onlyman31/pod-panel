-- POD Panel — Adım 5: Trend raporu (ABD gündemi)
-- Haberler herkese açık veri olduğu için ortak tutulur (şirketler arası bağ kurmaz).
-- Yazma sadece gizli bir anahtarla (Vault'ta, kimse görmez) olur; zamanlayıcı saatte bir taramayı tetikler.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create table if not exists public.trend_items (
  id bigint generated always as identity primary key,
  kind text not null default 'news' check (kind in ('news', 'search', 'social')),
  source text not null,
  category text not null,
  title text not null,
  link text not null unique,
  summary text not null default '',
  traffic integer,
  published_at timestamptz,
  fetched_at timestamptz not null default now()
);
create index if not exists trend_items_time_idx on public.trend_items (coalesce(published_at, fetched_at) desc);
create index if not exists trend_items_fetched_idx on public.trend_items (fetched_at desc);

create table if not exists public.trend_runs (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  ok_feeds integer not null default 0,
  new_items integer not null default 0,
  failed jsonb not null default '[]'::jsonb
);

alter table public.trend_items enable row level security;
alter table public.trend_runs enable row level security;

drop policy if exists "gündem: giriş yapan okur" on public.trend_items;
create policy "gündem: giriş yapan okur" on public.trend_items for select to authenticated using (true);
drop policy if exists "tarama: giriş yapan okur" on public.trend_runs;
create policy "tarama: giriş yapan okur" on public.trend_runs for select to authenticated using (true);

revoke all on public.trend_items, public.trend_runs from anon, authenticated;
grant select on public.trend_items, public.trend_runs to authenticated;

-- Şirkete özel telif / yasak kelime listesi
create table if not exists public.ip_terms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  term text not null check (char_length(term) between 2 and 100),
  level text not null default 'red' check (level in ('red', 'orange')),
  note text not null default '',
  created_at timestamptz not null default now()
);
alter table public.ip_terms enable row level security;
drop policy if exists "telif: sahibi okur" on public.ip_terms;
create policy "telif: sahibi okur" on public.ip_terms for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists "telif: sahibi ekler" on public.ip_terms;
create policy "telif: sahibi ekler" on public.ip_terms for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists "telif: sahibi siler" on public.ip_terms;
create policy "telif: sahibi siler" on public.ip_terms for delete to authenticated using (owner_id = (select auth.uid()));
revoke all on public.ip_terms from anon;
grant select, insert, delete on public.ip_terms to authenticated;

-- Gizli tarama anahtarı (bir kez üretilir, Vault'ta şifreli durur)
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'trends_scan_token') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'trends_scan_token', 'Trend tarama anahtarı');
  end if;
end $$;

create or replace function public.trends_token_ok(p_token text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'trends_scan_token' and decrypted_secret = p_token and length(p_token) = 64
  );
$$;

-- Tarayıcı (Vercel) bulduklarını bununla yazar
create or replace function public.trends_ingest(p_token text, p_items jsonb, p_ok integer, p_failed jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if not public.trends_token_ok(p_token) then
    raise exception 'yetkisiz';
  end if;

  insert into public.trend_items (kind, source, category, title, link, summary, traffic, published_at)
  select
    coalesce(i->>'kind', 'news'),
    left(i->>'source', 80),
    left(i->>'category', 40),
    left(i->>'title', 400),
    left(i->>'link', 1000),
    left(coalesce(i->>'summary', ''), 600),
    nullif(i->>'traffic', '')::integer,
    nullif(i->>'published', '')::timestamptz
  from jsonb_array_elements(p_items) as i
  where coalesce(i->>'title', '') <> '' and coalesce(i->>'link', '') <> ''
  on conflict (link) do update set traffic = excluded.traffic, fetched_at = now()
    where public.trend_items.kind = 'search';
  get diagnostics n = row_count;

  insert into public.trend_runs (ok_feeds, new_items, failed) values (p_ok, n, coalesce(p_failed, '[]'::jsonb));

  delete from public.trend_items where fetched_at < now() - interval '21 days';
  delete from public.trend_runs where ran_at < now() - interval '7 days';
  return n;
end;
$$;

-- Taramayı başlatır (zamanlayıcı ve paneldeki "Şimdi tara" düğmesi)
create or replace function public.trends_start_scan()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  tok text;
begin
  if (select max(ran_at) from public.trend_runs) > now() - interval '5 minutes' then
    return 'yakın zamanda tarandı';
  end if;
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'trends_scan_token';
  perform net.http_post(
    url := 'https://pod-panel.vercel.app/api/trends/scan',
    body := jsonb_build_object('token', tok),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 120000
  );
  return 'başlatıldı';
end;
$$;

revoke all on function public.trends_token_ok(text) from public;
revoke all on function public.trends_ingest(text, jsonb, integer, jsonb) from public;
revoke all on function public.trends_start_scan() from public;
grant execute on function public.trends_token_ok(text) to anon, authenticated;
grant execute on function public.trends_ingest(text, jsonb, integer, jsonb) to anon, authenticated;
grant execute on function public.trends_start_scan() to authenticated;

-- Saatte bir (her saatin 7. dakikası)
select cron.unschedule('trends-hourly') where exists (select 1 from cron.job where jobname = 'trends-hourly');
select cron.schedule('trends-hourly', '7 * * * *', $$ select public.trends_start_scan(); $$);
