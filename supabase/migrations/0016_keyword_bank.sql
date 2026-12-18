-- Adım 8: eRank doğrulamalı SEO
-- Kelime bankası: eRank'ten çekilen her kelime (aylık arama, rekabet, karakter, trend). Her hesap kendi bankasını görür.
create table if not exists public.keyword_bank (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  keyword text not null,
  avg_searches integer not null default 0,   -- eRank "< 20" → 0
  avg_clicks integer not null default 0,
  ctr integer not null default 0,
  competition integer,                      -- bilinmiyorsa null
  chars integer not null,
  trend jsonb not null default '[]'::jsonb, -- son 12 ay [{date,value}]
  seed text not null,                       -- hangi eRank aramasından geldi
  fetched_at timestamptz not null default now(),
  primary key (owner_id, keyword)
);
create index if not exists keyword_bank_seed on public.keyword_bank (owner_id, seed);
alter table public.keyword_bank enable row level security;
create policy "kelime: sahibi okur" on public.keyword_bank for select to authenticated using (owner_id = (select auth.uid()));
create policy "kelime: sahibi siler" on public.keyword_bank for delete to authenticated using (owner_id = (select auth.uid()));

-- eRank'te aranmayı bekleyen tohum kelimeler (günlük görev bunları arar)
create table if not exists public.keyword_seeds (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  seed text not null,
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  design_id uuid,
  result_count integer,
  note text,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  primary key (owner_id, seed)
);
alter table public.keyword_seeds enable row level security;
create policy "tohum: sahibi okur" on public.keyword_seeds for select to authenticated using (owner_id = (select auth.uid()));
create policy "tohum: sahibi ekler" on public.keyword_seeds for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "tohum: sahibi günceller" on public.keyword_seeds for update to authenticated using (owner_id = (select auth.uid()));
create policy "tohum: sahibi siler" on public.keyword_seeds for delete to authenticated using (owner_id = (select auth.uid()));

-- Tasarımın SEO'su (başlık, etiketler, açıklama ve hangi verilerle seçildiği)
alter table public.designs add column if not exists seo jsonb;

-- Açıklama şablonu (sabit bölümler) hesap başına
create table if not exists public.seo_settings (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  description_template text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.seo_settings enable row level security;
create policy "seo ayar: sahibi" on public.seo_settings for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- eRank bağlantı anahtarı: günlük görev eRank sayfasından bununla yazar. Sadece tohum okuma ve kelime yazma yetkisi var.
create table if not exists public.kw_tokens (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  token text not null unique,
  created_at timestamptz not null default now()
);
alter table public.kw_tokens enable row level security;
create policy "anahtar: sahibi okur" on public.kw_tokens for select to authenticated using (owner_id = (select auth.uid()));

-- Anahtarı üretir (yoksa) ve döner
create or replace function public.kw_token_get()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  t text;
begin
  if auth.uid() is null then raise exception 'giriş yok'; end if;
  select token into t from public.kw_tokens where owner_id = auth.uid();
  if t is null then
    t := encode(extensions.gen_random_bytes(24), 'hex');
    insert into public.kw_tokens (owner_id, token) values (auth.uid(), t);
  end if;
  return t;
end;
$$;

-- Görev: bekleyen tohumları alır
create or replace function public.kw_pending(p_token text, p_limit integer default 40)
returns table (seed text)
language sql
security definer
set search_path = ''
as $$
  select s.seed from public.keyword_seeds s
  join public.kw_tokens k on k.owner_id = s.owner_id
  where k.token = p_token and length(p_token) = 48 and s.status = 'pending'
  order by s.created_at
  limit greatest(1, least(p_limit, 100));
$$;

-- Görev: bir tohumun eRank sonuçlarını yazar
create or replace function public.kw_ingest(p_token text, p_seed text, p_items jsonb, p_failed boolean default false, p_note text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  n integer := 0;
begin
  select owner_id into uid from public.kw_tokens where token = p_token and length(p_token) = 48;
  if uid is null then raise exception 'yetkisiz'; end if;
  if not p_failed then
    insert into public.keyword_bank (owner_id, keyword, avg_searches, avg_clicks, ctr, competition, chars, trend, seed, fetched_at)
    select distinct on (lower(left(trim(i->>'keyword'), 140))) uid,
      lower(left(trim(i->>'keyword'), 140)),
      coalesce((i->>'searches')::integer, 0),
      coalesce((i->>'clicks')::integer, 0),
      coalesce((i->>'ctr')::integer, 0),
      nullif(i->>'competition', '')::integer,
      coalesce((i->>'chars')::integer, length(trim(i->>'keyword'))),
      coalesce(i->'trend', '[]'::jsonb),
      lower(left(p_seed, 140)),
      now()
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) as i
    where coalesce(trim(i->>'keyword'), '') <> ''
    order by lower(left(trim(i->>'keyword'), 140)), coalesce((i->>'searches')::integer, 0) desc
    on conflict (owner_id, keyword) do update set
      avg_searches = excluded.avg_searches, avg_clicks = excluded.avg_clicks, ctr = excluded.ctr,
      competition = excluded.competition, chars = excluded.chars, trend = excluded.trend, fetched_at = now();
    get diagnostics n = row_count;
  end if;
  insert into public.keyword_seeds (owner_id, seed, status, result_count, note, done_at)
  values (uid, lower(left(p_seed, 140)), case when p_failed then 'failed' else 'done' end, n, left(p_note, 300), now())
  on conflict (owner_id, seed) do update set status = excluded.status, result_count = excluded.result_count, note = excluded.note, done_at = now();
  return n;
end;
$$;

revoke all on function public.kw_token_get() from public;
revoke all on function public.kw_pending(text, integer) from public;
revoke all on function public.kw_ingest(text, text, jsonb, boolean, text) from public;
grant execute on function public.kw_token_get() to authenticated;
grant execute on function public.kw_pending(text, integer) to anon, authenticated;
grant execute on function public.kw_ingest(text, text, jsonb, boolean, text) to anon, authenticated;
