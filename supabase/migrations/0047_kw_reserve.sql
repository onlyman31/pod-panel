-- eRank köprüsü: günlük 200 aramanın en fazla 120'si arka plan kuyruğuna (rakip, referans, havuz) gider.
-- Kalan pay, ilan hazırlarken / Düzelt'te istenen öncelikli kelimelere (priority >= 20) her zaman açık kalır;
-- böylece kuyruk dolu diye yeni ilanın SEO'su ertesi güne kalmaz.
create or replace function public.kw_pending(p_token text, p_limit integer default 40)
returns table (seed text)
language sql
security definer
set search_path = ''
as $$
  with own as (
    select k.owner_id from public.kw_tokens k where k.token = p_token and length(p_token) = 48
  ), today as (
    select d.priority from public.keyword_seeds d, own
    where d.owner_id = own.owner_id and d.status in ('done', 'failed') and d.done_at >= (date_trunc('day', now() at time zone 'Europe/Istanbul') at time zone 'Europe/Istanbul')
  ), used as (
    select count(*)::integer as n, count(*) filter (where priority < 20)::integer as bg from today
  ), lim as (
    select greatest(0, least(p_limit, 100, 200 - u.n)) as total, greatest(0, 120 - u.bg) as bg_left from used u
  ), pri as (
    select s.seed, s.priority, s.created_at from public.keyword_seeds s, own
    where s.owner_id = own.owner_id and s.status = 'pending' and s.priority >= 20
    order by s.priority desc, s.created_at
    limit (select total from lim)
  ), bg as (
    select s.seed, s.priority, s.created_at from public.keyword_seeds s, own
    where s.owner_id = own.owner_id and s.status = 'pending' and s.priority < 20
    order by s.priority desc, s.created_at
    limit (select least(total - (select count(*) from pri), bg_left) from lim)
  )
  select seed from (select * from pri union all select * from bg) x order by priority desc, created_at;
$$;
revoke all on function public.kw_pending(text, integer) from public;
grant execute on function public.kw_pending(text, integer) to anon, authenticated;
