-- POD Panel — Günlük POD trend akışı (PodMate benzeri, olay bazlı, günde birkaç kez baştan)
alter table public.trend_cards
  add column if not exists feed_at timestamptz,
  add column if not exists source_label text not null default '',
  add column if not exists source_url text not null default '',
  add column if not exists urgency text not null default '';
create index if not exists trend_cards_feed_idx on public.trend_cards (owner_id, feed_at desc);

-- Akış yenilenmeli mi (son akış 6 saatten eski)
create or replace function public.trends_feed_due(p_token text, p_owner uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.trends_token_ok(p_token) then raise exception 'yetkisiz'; end if;
  return coalesce((select max(feed_at) from public.trend_cards where owner_id = p_owner), 'epoch'::timestamptz) < now() - interval '6 hours';
end; $$;

create or replace function public.trends_save_feed(p_token text, p_owner uuid, p_cards jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.trends_token_ok(p_token) then raise exception 'yetkisiz'; end if;
  insert into public.trend_cards (owner_id, topic_key, title_en, title_tr, summary_tr, category, sources, headlines,
    trend_score, pod_score, demand, ip_risk, ip_note, lifespan, peak_date, concepts, traffic, first_seen, updated_at,
    hot, fast_tr, lasting_tr, feed_at, source_label, source_url, urgency)
  select p_owner, c->>'topic_key', left(c->>'title_en', 200), left(c->>'title_tr', 200), left(c->>'summary_tr', 1500),
    c->>'category', coalesce(c->'sources', '[]'::jsonb), coalesce(c->'headlines', '[]'::jsonb),
    (c->>'trend_score')::integer, (c->>'pod_score')::integer, c->>'demand', c->>'ip_risk', left(c->>'ip_note', 400),
    c->>'lifespan', nullif(c->>'peak_date', '')::date, coalesce(c->'concepts', '[]'::jsonb), null,
    now(), now(), false, left(c->>'fast_tr', 600), left(c->>'lasting_tr', 600), now(),
    left(coalesce(c->>'source_label', ''), 40), left(coalesce(c->>'source_url', ''), 500), coalesce(c->>'urgency', '')
  from jsonb_array_elements(p_cards) c
  on conflict (owner_id, topic_key) do update set
    title_en = excluded.title_en, title_tr = excluded.title_tr, summary_tr = excluded.summary_tr,
    category = excluded.category, sources = excluded.sources, headlines = excluded.headlines,
    trend_score = excluded.trend_score, pod_score = excluded.pod_score, demand = excluded.demand,
    ip_risk = excluded.ip_risk, ip_note = excluded.ip_note, lifespan = excluded.lifespan, peak_date = excluded.peak_date,
    concepts = excluded.concepts, updated_at = now(), fast_tr = excluded.fast_tr, lasting_tr = excluded.lasting_tr,
    feed_at = now(), source_label = excluded.source_label, source_url = excluded.source_url, urgency = excluded.urgency;
  get diagnostics n = row_count;
  return n;
end; $$;

revoke all on function public.trends_feed_due(text, uuid), public.trends_save_feed(text, uuid, jsonb) from public;
grant execute on function public.trends_feed_due(text, uuid), public.trends_save_feed(text, uuid, jsonb) to anon, authenticated;

-- 2 saatte bir akış kontrolü (asıl yenileme 6 saatte bir; sayfa açıkken elle de yenilenebilir)
create or replace function public.trends_start_feed()
returns text language plpgsql security definer set search_path = '' as $$
declare tok text;
begin
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'trends_scan_token';
  perform net.http_post(
    url := 'https://pod-panel.vercel.app/api/trends/feed',
    body := jsonb_build_object('token', tok),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 300000
  );
  return 'başlatıldı';
end; $$;
revoke all on function public.trends_start_feed() from public;
select cron.unschedule('pod-feed') where exists (select 1 from cron.job where jobname = 'pod-feed');
select cron.schedule('pod-feed', '27 */2 * * *', $$ select public.trends_start_feed(); $$);
