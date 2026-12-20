-- Etsy Open API v3 bağlantısı (taslak ilan gönderme). Anahtarlar Vault'ta şifreli.
create table if not exists public.etsy_oauth (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  keystring text not null,
  secret_id uuid not null,
  refresh_id uuid,
  access_id uuid,
  access_expires timestamptz,
  etsy_user_id bigint,
  shop_id bigint,
  shop_name text not null default '',
  connected_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.etsy_oauth enable row level security;
drop policy if exists "etsy oauth: sahibi okur" on public.etsy_oauth;
create policy "etsy oauth: sahibi okur" on public.etsy_oauth for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.etsy_oauth from anon, authenticated;
grant select (owner_id, keystring, etsy_user_id, shop_id, shop_name, connected_at, updated_at) on public.etsy_oauth to authenticated;

create or replace function public.etsy_oauth_save_app(p_keystring text, p_secret text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_row public.etsy_oauth%rowtype;
begin
  if v_uid is null then raise exception 'Giriş yapılmamış'; end if;
  if p_keystring !~ '^[a-z0-9]{20,40}$' or char_length(coalesce(p_secret, '')) < 6 then raise exception 'Geçersiz anahtar'; end if;
  select * into v_row from public.etsy_oauth where owner_id = v_uid;
  if found then
    perform vault.update_secret(v_row.secret_id, p_secret);
    update public.etsy_oauth set keystring = p_keystring, updated_at = now() where owner_id = v_uid;
  else
    delete from vault.secrets where name like 'etsy_%_' || v_uid::text;
    insert into public.etsy_oauth (owner_id, keystring, secret_id)
      values (v_uid, p_keystring, vault.create_secret(p_secret, 'etsy_secret_' || v_uid::text, 'Etsy shared secret'));
  end if;
end; $$;

-- Etsy yenileme anahtarını her yenilemede değiştirir: hep yenisini sakla
create or replace function public.etsy_oauth_save_token(p_refresh text, p_access text, p_expires_in int, p_user_id bigint, p_shop_id bigint, p_shop_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_row public.etsy_oauth%rowtype;
begin
  if v_uid is null then raise exception 'Giriş yapılmamış'; end if;
  select * into v_row from public.etsy_oauth where owner_id = v_uid;
  if not found then raise exception 'Önce uygulama anahtarını kaydet'; end if;
  if v_row.refresh_id is null then
    v_row.refresh_id := vault.create_secret(p_refresh, 'etsy_refresh_' || v_uid::text, 'Etsy refresh token');
    v_row.access_id := vault.create_secret(p_access, 'etsy_access_' || v_uid::text, 'Etsy access token');
  else
    perform vault.update_secret(v_row.refresh_id, p_refresh);
    perform vault.update_secret(v_row.access_id, p_access);
  end if;
  update public.etsy_oauth set refresh_id = v_row.refresh_id, access_id = v_row.access_id,
    access_expires = now() + make_interval(secs => greatest(p_expires_in - 120, 60)),
    etsy_user_id = coalesce(p_user_id, etsy_user_id), shop_id = coalesce(p_shop_id, shop_id),
    shop_name = coalesce(p_shop_name, shop_name),
    connected_at = coalesce(connected_at, now()), updated_at = now()
  where owner_id = v_uid;
end; $$;

create or replace function public.etsy_oauth_get()
returns table (keystring text, secret text, refresh_token text, access_token text, access_expires timestamptz, shop_id bigint, etsy_user_id bigint)
language sql security definer stable set search_path = '' as $$
  select o.keystring, s.decrypted_secret::text, r.decrypted_secret::text, a.decrypted_secret::text, o.access_expires, o.shop_id, o.etsy_user_id
  from public.etsy_oauth o
  join vault.decrypted_secrets s on s.id = o.secret_id
  left join vault.decrypted_secrets r on r.id = o.refresh_id
  left join vault.decrypted_secrets a on a.id = o.access_id
  where o.owner_id = auth.uid();
$$;

create or replace function public.etsy_oauth_delete()
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.etsy_oauth%rowtype;
begin
  select * into v_row from public.etsy_oauth where owner_id = auth.uid();
  if found then
    delete from vault.secrets where id in (v_row.secret_id, v_row.refresh_id, v_row.access_id);
    delete from public.etsy_oauth where owner_id = auth.uid();
  end if;
end; $$;

revoke all on function public.etsy_oauth_save_app(text, text), public.etsy_oauth_save_token(text, text, int, bigint, bigint, text),
  public.etsy_oauth_get(), public.etsy_oauth_delete() from public, anon;
grant execute on function public.etsy_oauth_save_app(text, text), public.etsy_oauth_save_token(text, text, int, bigint, bigint, text),
  public.etsy_oauth_get(), public.etsy_oauth_delete() to authenticated;
