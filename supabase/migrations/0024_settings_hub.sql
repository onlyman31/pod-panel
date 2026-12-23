-- POD Panel — Ayarlar merkezi: Chrome profilleri, mağaza eşleme, takip edilen mailler, tarayıcı işleri, Telegram

-- 1) Gizli olmayan ayarlar (şirkete özel, tek satır JSON)
create table if not exists public.app_settings (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
drop policy if exists "ayarlar: sahibi okur" on public.app_settings;
create policy "ayarlar: sahibi okur" on public.app_settings for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists "ayarlar: sahibi ekler" on public.app_settings;
create policy "ayarlar: sahibi ekler" on public.app_settings for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists "ayarlar: sahibi günceller" on public.app_settings;
create policy "ayarlar: sahibi günceller" on public.app_settings for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.app_settings from anon;
grant select, insert, update on public.app_settings to authenticated;

-- 2) Telegram botu: anahtar Vault'ta şifreli, sohbet numarası açık
create table if not exists public.telegram_connections (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  token_secret_id uuid not null,
  token_hint text not null default '',
  chat_id text not null default '',
  connected_at timestamptz not null default now()
);
alter table public.telegram_connections enable row level security;
drop policy if exists "telegram: sahibi okur" on public.telegram_connections;
create policy "telegram: sahibi okur" on public.telegram_connections for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.telegram_connections from anon, authenticated;
grant select on public.telegram_connections to authenticated;

create or replace function public.telegram_save(p_token text, p_chat text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.telegram_connections%rowtype;
begin
  if v_uid is null then raise exception 'Giriş yapılmamış'; end if;
  select * into v_row from public.telegram_connections where owner_id = v_uid;
  if coalesce(char_length(trim(p_token)), 0) = 0 then
    -- sadece sohbet numarası güncellenir
    if not found then raise exception 'Önce bot anahtarını gir'; end if;
    update public.telegram_connections set chat_id = trim(coalesce(p_chat, '')) where owner_id = v_uid;
    return;
  end if;
  if char_length(trim(p_token)) < 20 then raise exception 'Geçersiz bot anahtarı'; end if;
  if found then
    perform vault.update_secret(v_row.token_secret_id, trim(p_token));
    update public.telegram_connections set token_hint = right(trim(p_token), 4), chat_id = trim(coalesce(p_chat, '')), connected_at = now() where owner_id = v_uid;
  else
    delete from vault.secrets where name = 'telegram_token_' || v_uid::text;
    insert into public.telegram_connections (owner_id, token_secret_id, token_hint, chat_id)
      values (v_uid, vault.create_secret(trim(p_token), 'telegram_token_' || v_uid::text, 'Telegram bot token'), right(trim(p_token), 4), trim(coalesce(p_chat, '')));
  end if;
end; $$;

create or replace function public.telegram_get_token()
returns text language sql security definer stable set search_path = '' as $$
  select s.decrypted_secret from public.telegram_connections c
  join vault.decrypted_secrets s on s.id = c.token_secret_id
  where c.owner_id = auth.uid();
$$;

create or replace function public.telegram_delete()
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select token_secret_id into v_id from public.telegram_connections where owner_id = auth.uid();
  if v_id is not null then
    delete from vault.secrets where id = v_id;
    delete from public.telegram_connections where owner_id = auth.uid();
  end if;
end; $$;

revoke all on function public.telegram_save(text, text), public.telegram_get_token(), public.telegram_delete() from public, anon;
grant execute on function public.telegram_save(text, text), public.telegram_get_token(), public.telegram_delete() to authenticated;
