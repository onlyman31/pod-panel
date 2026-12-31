-- eRank (Ercan, 31 Ara 2026): "ürün hesabı boşken havuza da yardım etsin" seçeneği.
-- Açıkken ürün hesabı, bekleyen ürün kelimesi yoksa havuz kelimelerini de arar; günlük 200'ün son 50'si hep ürün işine kalır.
alter table public.ai_prefs add column if not exists erank_help boolean not null default false;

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

-- bugünkü eRank kullanımı (hesap başına), Ayarlar kartı için
create or replace function public.kw_usage_today()
returns table (role text, used integer)
language sql stable security definer set search_path = '' as $$
  select case when k.role = 'hepsi' and exists (select 1 from public.kw_tokens h where h.owner_id = k.owner_id and h.role = 'havuz') then 'urun' else k.role end,
    (select count(*)::integer from public.keyword_seeds d where d.owner_id = k.owner_id and d.done_token = k.token and d.status in ('done', 'failed')
      and d.done_at >= (date_trunc('day', now() at time zone 'Europe/Istanbul') at time zone 'Europe/Istanbul'))
  from public.kw_tokens k where k.owner_id = auth.uid() and k.role in ('hepsi', 'urun', 'havuz');
$$;
revoke all on function public.kw_usage_today() from public, anon;
grant execute on function public.kw_usage_today() to authenticated;
