-- Telegram hatırlatmaları (Supabase'in kendi zamanlayıcısıyla, Etsy'ye dokunmadan):
--  * her sabah 10:00 ve akşam 20:00 (TR): atılmayan / "yapıldı" işaretlenmeyen günlük istatistik günleri (birikir)
--  * pazartesi: haftalık işler (reklam, reklam kelimeleri, arama terimleri, son 7 gün kontrolü) + haftalık özet
--  * düzeltmelerin etkisi: değişiklikten 7 gün sonra ilk sonuç, 14 gün sonra kesin sonuç
-- Telegram'daki "Yapıldı" düğmesi /api/telegram/webhook üzerinden reminder_done'a yazar.
create extension if not exists pg_net;
create extension if not exists pg_cron;

create table if not exists public.reminder_done (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('gunluk', 'haftalik')),
  done_at timestamptz not null default now(),
  primary key (owner_id, day, kind)
);
alter table public.reminder_done enable row level security;
drop policy if exists "hatırlatma: sahibi" on public.reminder_done;
create policy "hatırlatma: sahibi" on public.reminder_done for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create table if not exists public.reminder_sent (
  owner_id uuid not null references auth.users (id) on delete cascade,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (owner_id, key)
);
alter table public.reminder_sent enable row level security;

create table if not exists public.tg_hooks (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  secret text not null unique,
  created_at timestamptz not null default now()
);
alter table public.tg_hooks enable row level security;

-- Telegram düğmesinin gizli anahtarını üretir (webhook kurulurken)
create or replace function public.tg_hook_set()
returns text language plpgsql security definer set search_path = '' as $$
declare s text;
begin
  if auth.uid() is null then raise exception 'giriş yok'; end if;
  s := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.tg_hooks (owner_id, secret) values (auth.uid(), s)
  on conflict (owner_id) do update set secret = excluded.secret, created_at = now();
  return s;
end; $$;
revoke all on function public.tg_hook_set() from public;
grant execute on function public.tg_hook_set() to authenticated;

-- Telegram'da "Yapıldı"ya basılınca (webhook çağırır): kaydı yazar, bot anahtarını ve o günün yüklenip yüklenmediğini döner
create or replace function public.hatirlat_isaretle(p_secret text, p_kind text, p_day date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid; tok text; chat text; up boolean;
begin
  select owner_id into uid from public.tg_hooks where secret = p_secret and length(p_secret) = 48;
  if uid is null then raise exception 'yetkisiz'; end if;
  if p_kind not in ('gunluk', 'haftalik') then raise exception 'geçersiz'; end if;
  insert into public.reminder_done (owner_id, day, kind) values (uid, p_day, p_kind)
  on conflict (owner_id, day, kind) do update set done_at = now();
  if p_kind = 'gunluk' then
    up := exists (select 1 from public.shop_daily where owner_id = uid and day = p_day)
       or exists (select 1 from public.listing_daily where owner_id = uid and day = p_day);
  else
    up := exists (select 1 from public.data_uploads where owner_id = uid and kind = 'reklam' and created_at >= p_day);
  end if;
  select s.decrypted_secret, c.chat_id into tok, chat from public.telegram_connections c
    join vault.decrypted_secrets s on s.id = c.token_secret_id where c.owner_id = uid;
  return jsonb_build_object('token', tok, 'chat', chat, 'uploaded', up);
end; $$;
revoke all on function public.hatirlat_isaretle(text, text, date) from public;
grant execute on function public.hatirlat_isaretle(text, text, date) to anon, authenticated;

create or replace function public.tg_html(t text) returns text language sql immutable as $$
  select replace(replace(replace(coalesce(t, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
$$;

create or replace function public.tr_gun(d date) returns text language sql immutable as $$
  select extract(day from d)::int || ' ' || (array['Oca','Şub','Mar','Nis','May','Haz','Tem','Ağu','Eyl','Eki','Kas','Ara'])[extract(month from d)::int]
$$;

-- Bir kullanıcı için hatırlatmaları hazırlar ve Telegram'a gönderir (slot: sabah | aksam | test)
create or replace function public.hatirlat_owner(p_uid uuid, p_slot text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  tok text; chat text;
  today date := (now() at time zone 'Europe/Istanbul')::date;
  mon date := date_trunc('week', (now() at time zone 'Europe/Istanbul'))::date;
  d date; up boolean; dn boolean;
  missing text[] := '{}'; undone text[] := '{}'; btn jsonb := '[]'::jsonb;
  msg text := ''; sent integer := 0;
  w_reklam boolean; w_kelime boolean; w_arama boolean; w_son7 boolean;
  r record; b_v int; a_v int; a_o int; ch int; vtxt text;
begin
  select s.decrypted_secret, c.chat_id into tok, chat from public.telegram_connections c
    join vault.decrypted_secrets s on s.id = c.token_secret_id where c.owner_id = p_uid;
  if tok is null or coalesce(chat, '') = '' then return 0; end if;

  -- 1) günlük istatistik: 24 Aralık'tan (en fazla son 14 gün) dünə kadar
  for d in select g::date from generate_series(greatest(date '2026-12-24', today - 14), today - 1, interval '1 day') g loop
    up := exists (select 1 from public.shop_daily where owner_id = p_uid and day = d)
       or exists (select 1 from public.listing_daily where owner_id = p_uid and day = d);
    dn := exists (select 1 from public.reminder_done where owner_id = p_uid and day = d and kind = 'gunluk');
    if not up then missing := missing || public.tr_gun(d); end if;
    if up and not dn then undone := undone || public.tr_gun(d); end if;
    if not dn and jsonb_array_length(btn) < 7 then
      btn := btn || jsonb_build_array(jsonb_build_array(jsonb_build_object('text', '✅ ' || public.tr_gun(d) || ' yapıldı', 'callback_data', 'g:' || d::text)));
    end if;
  end loop;
  if array_length(missing, 1) > 0 or array_length(undone, 1) > 0 then
    msg := '📊 <b>Günlük Etsy istatistiği</b>' || chr(10) || 'Etsy → Stats → Yesterday: özet + ziyareti olan sayfalar → panelde Veri yükleme → İstatistik (Ctrl+V).';
    if array_length(missing, 1) > 0 then msg := msg || chr(10) || chr(10) || '⏳ Atılmayan günler: ' || array_to_string(missing, ', ') || chr(10) || '(Kaçırdığın günü Etsy''de o tarihi seçip sonradan atabilirsin.)'; end if;
    if array_length(undone, 1) > 0 then msg := msg || chr(10) || chr(10) || '⚠️ Görüntüyü attın ama "Yapıldı" işaretlenmedi: ' || array_to_string(undone, ', ') || chr(10) || 'Aşağıdan yapıldı yap.'; end if;
    perform net.http_post(url := 'https://api.telegram.org/bot' || tok || '/sendMessage',
      body := jsonb_build_object('chat_id', chat, 'text', msg, 'parse_mode', 'HTML', 'reply_markup', jsonb_build_object('inline_keyboard', btn)),
      headers := '{"Content-Type":"application/json"}'::jsonb);
    sent := sent + 1;
  end if;

  -- 2) haftalık işler (pazartesiden itibaren, yapıldı denene kadar her gün)
  if (today >= mon) and not exists (select 1 from public.reminder_done where owner_id = p_uid and day = mon and kind = 'haftalik')
     and (extract(isodow from today) >= 1) and today >= date '2026-12-28' then
    w_reklam := exists (select 1 from public.data_uploads where owner_id = p_uid and kind = 'reklam' and created_at >= mon);
    w_kelime := exists (select 1 from public.data_uploads where owner_id = p_uid and kind = 'kelime' and created_at >= mon);
    w_arama := exists (select 1 from public.data_uploads where owner_id = p_uid and kind = 'arama' and created_at >= mon);
    w_son7 := exists (select 1 from public.data_uploads where owner_id = p_uid and kind = 'istatistik' and period = 'son7' and created_at >= mon);
    msg := '🗓 <b>Haftalık işler</b> (' || public.tr_gun(mon) || ' haftası)' || chr(10)
      || (case when w_reklam then '✅' else '⬜' end) || ' Reklam: Etsy Ads, Last 30 days, Spend''e göre ilk 2 sayfa' || chr(10)
      || (case when w_kelime then '✅' else '⬜' end) || ' Reklam kelimeleri: para harcayıp satmayan ilanların kelime tablosu' || chr(10)
      || (case when w_arama then '✅' else '⬜' end) || ' Arama terimleri: Stats → Etsy search terms (Last 7 days)' || chr(10)
      || (case when w_son7 then '✅' else '⬜' end) || ' Son 7 gün istatistik (günlüklerin kontrolü)';
    if w_reklam and w_kelime and w_arama and w_son7 then msg := msg || chr(10) || chr(10) || '⚠️ Hepsi atılmış ama "Yapıldı" işaretlenmedi.'; end if;
    perform net.http_post(url := 'https://api.telegram.org/bot' || tok || '/sendMessage',
      body := jsonb_build_object('chat_id', chat, 'text', msg, 'parse_mode', 'HTML', 'reply_markup',
        jsonb_build_object('inline_keyboard', jsonb_build_array(jsonb_build_array(jsonb_build_object('text', '✅ Haftalık yapıldı', 'callback_data', 'h:' || mon::text))))),
      headers := '{"Content-Type":"application/json"}'::jsonb);
    sent := sent + 1;
  end if;

  if p_slot = 'aksam' then return sent; end if;

  -- 3) haftalık özet: pazartesi sabahı bir kez
  if extract(isodow from today) = 1 and not exists (select 1 from public.reminder_sent where owner_id = p_uid and key = 'ozet:' || mon) then
    select coalesce(sum(visits), 0), coalesce(sum(orders), 0) into a_v, a_o from public.shop_daily where owner_id = p_uid and day between today - 7 and today - 1;
    msg := '📈 <b>Haftalık özet</b> (son 7 gün)' || chr(10) || a_v || ' ziyaret · ' || a_o || ' sipariş · $'
      || coalesce((select round(sum(revenue))::text from public.shop_daily where owner_id = p_uid and day between today - 7 and today - 1), '0') || ' gelir' || chr(10);
    vtxt := '';
    for r in select l.title, sum(d2.orders) o from public.listing_daily d2 join public.shop_listings l on l.owner_id = d2.owner_id and l.listing_id = d2.listing_id
             where d2.owner_id = p_uid and d2.day between today - 7 and today - 1 group by l.title having sum(d2.orders) > 0 order by 2 desc limit 3 loop
      vtxt := vtxt || '• ' || public.tg_html(left(r.title, 60)) || ' — ' || r.o || ' sipariş' || chr(10);
    end loop;
    if vtxt <> '' then msg := msg || chr(10) || '🏆 En çok satanlar:' || chr(10) || vtxt; end if;
    select count(*) into ch from public.ad_keywords where owner_id = p_uid and orders = 0 and spend >= 1 and clicks >= 3 and not closed;
    if ch > 0 then msg := msg || chr(10) || '✂️ Reklamda para yakıp satış getirmeyen ' || ch || ' kelime var (panel → Mağaza analizi → Reklamlar).'; end if;
    perform net.http_post(url := 'https://api.telegram.org/bot' || tok || '/sendMessage',
      body := jsonb_build_object('chat_id', chat, 'text', msg, 'parse_mode', 'HTML'), headers := '{"Content-Type":"application/json"}'::jsonb);
    insert into public.reminder_sent (owner_id, key) values (p_uid, 'ozet:' || mon) on conflict do nothing;
    sent := sent + 1;
  end if;

  -- 4) düzeltmelerin etkisi: 7. günde ilk sonuç, 14. günde kesin sonuç
  for r in select e.id, e.listing_id, e.kind, e.before, e.after, (e.created_at at time zone 'Europe/Istanbul')::date ed, l.title
           from public.listing_edits e left join public.shop_listings l on l.owner_id = e.owner_id and l.listing_id = e.listing_id
           where e.owner_id = p_uid and e.kind in ('metin', 'gorsel_sira', 'gorsel_ekle')
             and (e.created_at at time zone 'Europe/Istanbul')::date in (today - 8, today - 15) loop
    if exists (select 1 from public.reminder_sent where owner_id = p_uid and key = 'etki:' || r.id || ':' || (today - r.ed)) then continue; end if;
    select coalesce(sum(visits), 0) into b_v from public.listing_daily where owner_id = p_uid and listing_id = r.listing_id and day between r.ed - 7 and r.ed - 1;
    select coalesce(sum(visits), 0), coalesce(sum(orders), 0) into a_v, a_o from public.listing_daily where owner_id = p_uid and listing_id = r.listing_id and day between r.ed + 1 and today - 1;
    -- 7 günlük ortalamaya çevir
    a_v := round(a_v * 7.0 / greatest(1, (today - 1) - r.ed));
    ch := case when b_v > 0 then round((a_v - b_v) * 100.0 / b_v) else case when a_v > 0 then 100 else 0 end end;
    vtxt := case when r.kind <> 'metin' then 'Kapak / görsel'
                 when coalesce(r.before->>'title', '') <> coalesce(r.after->>'title', '') and coalesce(r.before->>'tags', '') <> coalesce(r.after->>'tags', '') then 'Başlık + etiketler'
                 when coalesce(r.before->>'title', '') <> coalesce(r.after->>'title', '') then 'Başlık' else 'Etiketler' end;
    msg := (case when today - r.ed >= 15 then '🔎 <b>Kesin sonuç (14 gün)</b>' else '🔎 <b>İlk sonuç (7 gün)</b>' end) || chr(10)
      || public.tg_html(left(coalesce(r.title, '#' || r.listing_id), 70)) || chr(10) || 'Değişen: ' || vtxt || chr(10)
      || 'Haftalık ziyaret: ' || b_v || ' → ' || a_v || ' (' || (case when ch >= 0 then '+' else '' end) || ch || '%)' || (case when a_o > 0 then ' · ' || a_o || ' sipariş' else '' end) || chr(10)
      || (case when a_o > 0 or ch >= 20 then '✅ İşe yaradı.'
               when ch <= -20 then '❌ Kötüleşti.'
               else '➖ Belirgin fark yok.' end)
      || (case when today - r.ed >= 15 and not (a_o > 0 or ch >= 20) then chr(10) || '💡 Sıradaki adım: ' || (case vtxt when 'Başlık' then 'etiketleri değiştir.' when 'Etiketler' then 'kapak görselini dene.' else 'başlığı değiştir.' end) else '' end);
    perform net.http_post(url := 'https://api.telegram.org/bot' || tok || '/sendMessage',
      body := jsonb_build_object('chat_id', chat, 'text', msg, 'parse_mode', 'HTML'), headers := '{"Content-Type":"application/json"}'::jsonb);
    insert into public.reminder_sent (owner_id, key) values (p_uid, 'etki:' || r.id || ':' || (today - r.ed)) on conflict do nothing;
    sent := sent + 1;
  end loop;
  return sent;
end; $$;
revoke all on function public.hatirlat_owner(uuid, text) from public;

create or replace function public.hatirlat_calistir(p_slot text)
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in select owner_id from public.telegram_connections where coalesce(chat_id, '') <> '' loop
    n := n + public.hatirlat_owner(r.owner_id, p_slot);
  end loop;
  return n;
end; $$;
revoke all on function public.hatirlat_calistir(text) from public;

-- Panelden "şimdi dene": sadece kendi hesabın için
create or replace function public.hatirlat_test()
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'giriş yok'; end if;
  return public.hatirlat_owner(auth.uid(), 'test');
end; $$;
revoke all on function public.hatirlat_test() from public;
grant execute on function public.hatirlat_test() to authenticated;

-- Zamanlama (UTC): 07:00 = 10:00 TR sabah, 17:00 = 20:00 TR akşam
select cron.unschedule(jobid) from cron.job where jobname in ('pod-hatirlat-sabah', 'pod-hatirlat-aksam');
select cron.schedule('pod-hatirlat-sabah', '0 7 * * *', $$select public.hatirlat_calistir('sabah')$$);
select cron.schedule('pod-hatirlat-aksam', '0 17 * * *', $$select public.hatirlat_calistir('aksam')$$);
