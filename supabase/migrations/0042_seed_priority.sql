-- eRank sırası öncelikli: tasarım SEO'su / Düzelt için istenen kelimeler önce aranır,
-- rakip mağaza ve referans ilanlardan toplu gelen kelimeler (öncelik 0) boş vakitte aranır.
alter table public.keyword_seeds add column if not exists priority integer not null default 10;
update public.keyword_seeds set priority = 0 where status = 'pending' and (note like 'rakip:%' or note like 'referans ilan%');
create index if not exists keyword_seeds_pending_prio on public.keyword_seeds (owner_id, priority desc, created_at) where status = 'pending';

create or replace function public.kw_pending(p_token text, p_limit integer default 40)
returns table (seed text)
language sql
security definer
set search_path = ''
as $$
  select s.seed from public.keyword_seeds s
  join public.kw_tokens k on k.owner_id = s.owner_id
  where k.token = p_token and length(p_token) = 48 and s.status = 'pending'
  order by s.priority desc, s.created_at
  limit greatest(1, least(p_limit, 100));
$$;
