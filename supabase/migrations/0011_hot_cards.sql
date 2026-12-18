-- POD Panel — Sıcak gündem: saatlik taramayla birlikte kendiliğinden yazılan kartlar

alter table public.trend_cards
  add column if not exists hot boolean not null default false,
  add column if not exists fast_tr text not null default '',
  add column if not exists lasting_tr text not null default '';

-- Tarayıcı (gizli anahtarla) OpenAI bağlı şirketleri, anahtarlarını ve telif listelerini alır
create or replace function public.trends_ai_owners(p_token text)
returns table (owner_id uuid, api_key text, terms jsonb, fresh_keys text[])
language plpgsql security definer set search_path = '' as $$
begin
  if not public.trends_token_ok(p_token) then raise exception 'yetkisiz'; end if;
  return query
    select c.owner_id,
           s.decrypted_secret::text,
           coalesce((select jsonb_agg(jsonb_build_object('term', t.term, 'level', t.level, 'note', t.note))
                     from public.ip_terms t where t.owner_id = c.owner_id), '[]'::jsonb),
           coalesce((select array_agg(k.topic_key) from public.trend_cards k
                     where k.owner_id = c.owner_id and k.hot and k.updated_at > now() - interval '6 hours'), '{}'::text[])
    from public.openai_connections c
    join vault.decrypted_secrets s on s.id = c.key_secret_id;
end; $$;

-- Son saatlerin gündem maddeleri (tarayıcı için)
create or replace function public.trends_recent_rows(p_token text, p_hours integer)
returns table (kind text, source text, category text, title text, link text, summary text, traffic integer, published_at timestamptz, fetched_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.trends_token_ok(p_token) then raise exception 'yetkisiz'; end if;
  return query
    select i.kind, i.source, i.category, i.title, i.link, i.summary, i.traffic, i.published_at, i.fetched_at
    from public.trend_items i
    where i.fetched_at > now() - make_interval(hours => least(greatest(p_hours, 1), 72))
    order by i.id desc
    limit 12000;
end; $$;

-- Sıcak gündem kartlarını şirketin kendi kartları arasına yazar
create or replace function public.trends_save_hot(p_token text, p_owner uuid, p_cards jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.trends_token_ok(p_token) then raise exception 'yetkisiz'; end if;
  insert into public.trend_cards (owner_id, topic_key, title_en, title_tr, summary_tr, category, sources, headlines,
    trend_score, pod_score, demand, ip_risk, ip_note, lifespan, peak_date, concepts, traffic, first_seen, updated_at,
    hot, fast_tr, lasting_tr)
  select p_owner, c->>'topic_key', left(c->>'title_en', 200), left(c->>'title_tr', 200), left(c->>'summary_tr', 1500),
    c->>'category', coalesce(c->'sources', '[]'::jsonb), coalesce(c->'headlines', '[]'::jsonb),
    (c->>'trend_score')::integer, (c->>'pod_score')::integer, c->>'demand', c->>'ip_risk', left(c->>'ip_note', 400),
    c->>'lifespan', nullif(c->>'peak_date', '')::date, coalesce(c->'concepts', '[]'::jsonb), nullif(c->>'traffic', '')::integer,
    coalesce(nullif(c->>'first_seen', '')::timestamptz, now()), now(), true, left(c->>'fast_tr', 600), left(c->>'lasting_tr', 600)
  from jsonb_array_elements(p_cards) c
  on conflict (owner_id, topic_key) do update set
    title_en = excluded.title_en, title_tr = excluded.title_tr, summary_tr = excluded.summary_tr,
    category = excluded.category, sources = excluded.sources, headlines = excluded.headlines,
    trend_score = excluded.trend_score, pod_score = excluded.pod_score, demand = excluded.demand,
    ip_risk = excluded.ip_risk, ip_note = excluded.ip_note, lifespan = excluded.lifespan, peak_date = excluded.peak_date,
    concepts = excluded.concepts, traffic = excluded.traffic, updated_at = now(),
    hot = true, fast_tr = excluded.fast_tr, lasting_tr = excluded.lasting_tr;
  get diagnostics n = row_count;
  return n;
end; $$;

revoke all on function public.trends_ai_owners(text), public.trends_recent_rows(text, integer), public.trends_save_hot(text, uuid, jsonb) from public;
grant execute on function public.trends_ai_owners(text), public.trends_recent_rows(text, integer), public.trends_save_hot(text, uuid, jsonb) to anon;
