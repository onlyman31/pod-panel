-- İki eRank hesabı (Ercan, 30 Ara 2026): her hesabın kendi köprü anahtarı ve kendi günlük 200 araması.
--   havuz : sadece arka plan kuyruğu (rakip, referans, havuz; öncelik < 20)
--   urun  : sadece ürün işleri (yeni tasarım 30, Toplu düzelt / Düzelt 20) — havuz hesabı varsa eski anahtar otomatik bu rolü alır
--   hepsi : tek hesap (eski davranış: 200'ün en fazla 120'si arka plana)
alter table public.kw_tokens drop constraint if exists kw_tokens_pkey;
alter table public.kw_tokens add column if not exists id bigserial primary key;
alter table public.kw_tokens add column if not exists role text not null default 'hepsi';
create index if not exists kw_tokens_owner on public.kw_tokens (owner_id);
alter table public.keyword_seeds add column if not exists done_token text;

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
  select token into t from public.kw_tokens where owner_id = auth.uid() and role in ('hepsi', 'urun') order by created_at limit 1;
  if t is null then
    t := encode(extensions.gen_random_bytes(24), 'hex');
    insert into public.kw_tokens (owner_id, token) values (auth.uid(), t);
  end if;
  return t;
end;
$$;

create or replace function public.kw_pending(p_token text, p_limit integer default 40)
returns table (seed text)
language sql
security definer
set search_path = ''
as $$
  with tk as (
    select k.owner_id, k.token,
      case when k.role = 'hepsi' and exists (select 1 from public.kw_tokens h where h.owner_id = k.owner_id and h.role = 'havuz') then 'urun' else k.role end as role
    from public.kw_tokens k where k.token = p_token and length(p_token) = 48
  ), today as (
    select d.priority, d.done_token from public.keyword_seeds d, tk
    where d.owner_id = tk.owner_id and d.status in ('done', 'failed') and d.done_at >= (date_trunc('day', now() at time zone 'Europe/Istanbul') at time zone 'Europe/Istanbul')
  ), used as (
    select
      count(t.priority) filter (where tk.role = 'hepsi' or t.done_token = tk.token or (t.done_token is null and tk.role = 'urun'))::integer as n,
      count(t.priority) filter (where t.priority < 20)::integer as bg
    from tk left join today t on true
  ), lim as (
    select greatest(0, least(p_limit, 100, 200 - u.n)) as total,
      case tk.role when 'hepsi' then greatest(0, 120 - u.bg) when 'havuz' then 100000 else 0 end as bg_left,
      case tk.role when 'havuz' then 0 else 100000 end as pri_left
    from used u, tk
  ), pri as (
    select s.seed, s.priority, s.created_at from public.keyword_seeds s, tk
    where s.owner_id = tk.owner_id and s.status = 'pending' and s.priority >= 20
    order by s.priority desc, s.created_at
    limit (select least(total, pri_left) from lim)
  ), bg as (
    select s.seed, s.priority, s.created_at from public.keyword_seeds s, tk
    where s.owner_id = tk.owner_id and s.status = 'pending' and s.priority < 20
    order by s.priority desc, s.created_at
    limit (select least(total - (select count(*) from pri), bg_left) from lim)
  )
  select seed from (select * from pri union all select * from bg) x order by priority desc, created_at;
$$;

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
  insert into public.keyword_seeds (owner_id, seed, status, result_count, note, done_at, done_token)
  values (uid, lower(left(p_seed, 140)), case when p_failed then 'failed' else 'done' end, n, left(p_note, 300), now(), p_token)
  on conflict (owner_id, seed) do update set status = excluded.status, result_count = excluded.result_count, note = excluded.note, done_at = now(), done_token = excluded.done_token;
  return n;
end;
$$;

revoke all on function public.kw_token_get() from public;
revoke all on function public.kw_pending(text, integer) from public;
revoke all on function public.kw_ingest(text, text, jsonb, boolean, text) from public;
grant execute on function public.kw_token_get() to authenticated;
grant execute on function public.kw_pending(text, integer) to anon, authenticated;
grant execute on function public.kw_ingest(text, text, jsonb, boolean, text) to anon, authenticated;
