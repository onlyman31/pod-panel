-- Pod Trend Radar: "POD TREND FIRSATI" kartları (konular) da saklanır
alter table public.trend_radar add column if not exists kind text not null default 'urun';
alter table public.trend_radar add column if not exists verdict text;
alter table public.trend_radar add column if not exists interest text;
alter table public.trend_radar add column if not exists speed text;
alter table public.trend_radar add column if not exists etsy_signal text;
alter table public.trend_radar add column if not exists pod_fit text;
alter table public.trend_radar add column if not exists idea text;

create or replace function public.radar_ingest(p_token text, p_rows jsonb, p_alert text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare uid uuid; n integer := 0; tok text; chat text;
begin
  select owner_id into uid from public.kopru_tokens where token = p_token and length(p_token) = 48;
  if uid is null then raise exception 'yetkisiz'; end if;
  insert into public.trend_radar (owner_id, msg_id, pos, posted_at, title, url, favorites, price, fav_per_hour, reviews_7d, reviews_24h, first_listed, kind, verdict, interest, speed, etsy_signal, pod_fit, idea)
  select uid, (r->>'msg_id')::bigint, (r->>'pos')::integer, nullif(r->>'posted_at', '')::timestamptz, left(r->>'title', 300), left(coalesce(r->>'url', ''), 600),
    nullif(r->>'favorites', '')::integer, left(r->>'price', 30), nullif(r->>'fav_per_hour', '')::numeric,
    nullif(r->>'reviews_7d', '')::integer, nullif(r->>'reviews_24h', '')::integer, left(r->>'first_listed', 30),
    case when r->>'kind' = 'konu' then 'konu' else 'urun' end, left(r->>'verdict', 60), left(r->>'interest', 60), left(r->>'speed', 60),
    left(r->>'etsy_signal', 80), left(r->>'pod_fit', 60), left(r->>'idea', 600)
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  where coalesce(r->>'title', '') <> '' and (r->>'msg_id') ~ '^[0-9]+$' and (r->>'pos') ~ '^[0-9]+$'
  on conflict (owner_id, msg_id, pos) do nothing;
  get diagnostics n = row_count;
  delete from public.trend_radar where owner_id = uid and created_at < now() - interval '60 days';
  if coalesce(p_alert, '') <> '' then
    select s.decrypted_secret, c.chat_id into tok, chat from public.telegram_connections c
      join vault.decrypted_secrets s on s.id = c.token_secret_id where c.owner_id = uid;
    if tok is not null and coalesce(chat, '') <> '' then
      perform net.http_post(url := 'https://api.telegram.org/bot' || tok || '/sendMessage',
        body := jsonb_build_object('chat_id', chat, 'text', '⚠️ Pod Trend Radar: ' || left(p_alert, 500)),
        headers := '{"Content-Type":"application/json"}'::jsonb);
    end if;
  end if;
  return n;
end; $$;
revoke all on function public.radar_ingest(text, jsonb, text) from public;
grant execute on function public.radar_ingest(text, jsonb, text) to anon, authenticated;
