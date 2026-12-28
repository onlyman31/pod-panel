-- eRank köprüsü: kuyruk günde en fazla 150 arama yapar, günlük hakkın kalan ~50'si elle araştırmaya kalır.
-- Gün: Türkiye saatiyle gece yarısından beri biten (done/failed) tohumlar sayılır.
create or replace function public.kw_pending(p_token text, p_limit integer default 40)
returns table (seed text)
language sql
security definer
set search_path = ''
as $$
  with own as (
    select k.owner_id from public.kw_tokens k where k.token = p_token and length(p_token) = 48
  ), used as (
    select count(*)::integer as n from public.keyword_seeds d, own
    where d.owner_id = own.owner_id and d.status in ('done', 'failed') and d.done_at >= (date_trunc('day', now() at time zone 'Europe/Istanbul') at time zone 'Europe/Istanbul')
  )
  select s.seed from public.keyword_seeds s, own
  where s.owner_id = own.owner_id and s.status = 'pending'
  order by s.priority desc, s.created_at
  limit greatest(0, least(p_limit, 100, 150 - (select n from used)));
$$;
revoke all on function public.kw_pending(text, integer) from public;
grant execute on function public.kw_pending(text, integer) to anon, authenticated;
