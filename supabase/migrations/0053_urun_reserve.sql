-- eRank (Ercan, 2 Oca 2027): ürün hesabının günlük son 50 araması yeni tasarımlara (öncelik 30) ayrılır.
-- Toplu düzelt kelimeleri (öncelik 20) ürün hesabında günde en çok 150 arama yapar; yeni tasarım kelimeleri hep önce ve 200'e kadar aranır.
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
      case tk.role when 'hepsi' then greatest(0, 120 - u.bg) when 'havuz' then 100000
        else case when exists (select 1 from public.ai_prefs p where p.owner_id = tk.owner_id and p.erank_help) then greatest(0, 150 - u.n) else 0 end end as bg_left,
      case tk.role when 'havuz' then 0 else 100000 end as pri_left,
      case tk.role when 'havuz' then 0 else greatest(0, 150 - u.n) end as fix_left
    from used u, tk
  ), p30 as (
    select s.seed, s.priority, s.created_at from public.keyword_seeds s, tk
    where s.owner_id = tk.owner_id and s.status = 'pending' and s.priority >= 30
    order by s.priority desc, s.created_at
    limit (select least(total, pri_left) from lim)
  ), p20 as (
    select s.seed, s.priority, s.created_at from public.keyword_seeds s, tk
    where s.owner_id = tk.owner_id and s.status = 'pending' and s.priority >= 20 and s.priority < 30
    order by s.priority desc, s.created_at
    limit (select greatest(0, least(total - (select count(*) from p30), pri_left, fix_left)) from lim)
  ), bg as (
    select s.seed, s.priority, s.created_at from public.keyword_seeds s, tk
    where s.owner_id = tk.owner_id and s.status = 'pending' and s.priority < 20
    order by s.priority desc, s.created_at
    limit (select greatest(0, least(total - (select count(*) from p30) - (select count(*) from p20), bg_left)) from lim)
  )
  select seed from (select * from p30 union all select * from p20 union all select * from bg) x order by priority desc, created_at;
$$;
