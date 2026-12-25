-- Pod Trend Radar (Podbul ekibinin Telegram kanalı): bilgisayardaki okuyucu program kanaldaki yeni mesajları
-- panele gönderir; panel ürünleri ayıklayıp buraya yazar. Trend raporunda ayrı kaynak olarak görünür.
create table if not exists public.trend_radar (
  owner_id uuid not null references auth.users (id) on delete cascade,
  msg_id bigint not null,
  pos integer not null,
  posted_at timestamptz,
  title text not null,
  url text not null default '',
  favorites integer,
  price text,
  fav_per_hour numeric,
  reviews_7d integer,
  reviews_24h integer,
  first_listed text,
  created_at timestamptz not null default now(),
  primary key (owner_id, msg_id, pos)
);
create index if not exists trend_radar_time on public.trend_radar (owner_id, posted_at desc);
alter table public.trend_radar enable row level security;
drop policy if exists "radar: sahibi okur" on public.trend_radar;
create policy "radar: sahibi okur" on public.trend_radar for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists "radar: sahibi siler" on public.trend_radar;
create policy "radar: sahibi siler" on public.trend_radar for delete to authenticated using (owner_id = (select auth.uid()));

-- Okuyucunun kaldığı yer (son okunan mesaj)
create or replace function public.radar_last(p_token text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  select owner_id into uid from public.kopru_tokens where token = p_token and length(p_token) = 48;
  if uid is null then raise exception 'yetkisiz'; end if;
  return coalesce((select max(msg_id) from public.trend_radar where owner_id = uid), 0);
end; $$;

-- Ürünleri yazar; p_alert doluysa (mesaj düzeni değişti vb.) sahibine Telegram'dan uyarı gönderir
create or replace function public.radar_ingest(p_token text, p_rows jsonb, p_alert text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare uid uuid; n integer := 0; tok text; chat text;
begin
  select owner_id into uid from public.kopru_tokens where token = p_token and length(p_token) = 48;
  if uid is null then raise exception 'yetkisiz'; end if;
  insert into public.trend_radar (owner_id, msg_id, pos, posted_at, title, url, favorites, price, fav_per_hour, reviews_7d, reviews_24h, first_listed)
  select uid, (r->>'msg_id')::bigint, (r->>'pos')::integer, nullif(r->>'posted_at', '')::timestamptz, left(r->>'title', 300), left(coalesce(r->>'url', ''), 600),
    nullif(r->>'favorites', '')::integer, left(r->>'price', 30), nullif(r->>'fav_per_hour', '')::numeric,
    nullif(r->>'reviews_7d', '')::integer, nullif(r->>'reviews_24h', '')::integer, left(r->>'first_listed', 30)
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
revoke all on function public.radar_last(text) from public;
revoke all on function public.radar_ingest(text, jsonb, text) from public;
grant execute on function public.radar_last(text) to anon, authenticated;
grant execute on function public.radar_ingest(text, jsonb, text) to anon, authenticated;
