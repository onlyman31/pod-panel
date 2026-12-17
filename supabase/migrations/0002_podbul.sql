-- POD Panel — Adım 2: Podbul bağlantısı
-- API anahtarı ve secret, Supabase Vault'ta ŞİFRELİ saklanır.
-- Tabloda sadece kasadaki kaydın kimliği ve anahtarın son 4 hanesi durur.
-- Kayıt/okuma/silme sadece aşağıdaki fonksiyonlarla ve sadece giriş yapan hesabın kendi kaydı için yapılabilir.

create table if not exists public.podbul_connections (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  key_secret_id uuid not null,
  secret_secret_id uuid not null,
  key_hint text not null default '',
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.podbul_connections enable row level security;

drop policy if exists "podbul: sadece sahibi okur" on public.podbul_connections;
create policy "podbul: sadece sahibi okur" on public.podbul_connections
  for select to authenticated using (owner_id = (select auth.uid()));

revoke all on public.podbul_connections from anon, authenticated;
grant select on public.podbul_connections to authenticated;

-- Kaydet / güncelle
create or replace function public.podbul_save_credentials(p_api_key text, p_api_secret text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.podbul_connections%rowtype;
  v_key_id uuid;
  v_secret_id uuid;
begin
  if v_uid is null then
    raise exception 'Giriş yapılmamış';
  end if;
  if coalesce(char_length(trim(p_api_key)), 0) < 4 or coalesce(char_length(trim(p_api_secret)), 0) < 4 then
    raise exception 'Geçersiz anahtar';
  end if;

  select * into v_row from public.podbul_connections where owner_id = v_uid;

  if found then
    perform vault.update_secret(v_row.key_secret_id, trim(p_api_key));
    perform vault.update_secret(v_row.secret_secret_id, trim(p_api_secret));
    update public.podbul_connections
      set key_hint = right(trim(p_api_key), 4), updated_at = now()
      where owner_id = v_uid;
  else
    delete from vault.secrets where name in ('podbul_key_' || v_uid::text, 'podbul_secret_' || v_uid::text);
    v_key_id := vault.create_secret(trim(p_api_key), 'podbul_key_' || v_uid::text, 'Podbul API key');
    v_secret_id := vault.create_secret(trim(p_api_secret), 'podbul_secret_' || v_uid::text, 'Podbul API secret');
    insert into public.podbul_connections (owner_id, key_secret_id, secret_secret_id, key_hint)
      values (v_uid, v_key_id, v_secret_id, right(trim(p_api_key), 4));
  end if;
end;
$$;

-- Sunucu tarafının Podbul'a giriş yapması için: sadece kendi anahtarını döner
create or replace function public.podbul_get_credentials()
returns table (api_key text, api_secret text)
language sql
security definer
stable
set search_path = ''
as $$
  select k.decrypted_secret, s.decrypted_secret
  from public.podbul_connections c
  join vault.decrypted_secrets k on k.id = c.key_secret_id
  join vault.decrypted_secrets s on s.id = c.secret_secret_id
  where c.owner_id = auth.uid();
$$;

-- Bağlantıyı kaldır
create or replace function public.podbul_delete_credentials()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Giriş yapılmamış';
  end if;
  delete from vault.secrets
    where id in (
      select key_secret_id from public.podbul_connections where owner_id = v_uid
      union all
      select secret_secret_id from public.podbul_connections where owner_id = v_uid
    );
  delete from public.podbul_connections where owner_id = v_uid;
end;
$$;

revoke all on function public.podbul_save_credentials(text, text) from public, anon;
revoke all on function public.podbul_get_credentials() from public, anon;
revoke all on function public.podbul_delete_credentials() from public, anon;
grant execute on function public.podbul_save_credentials(text, text) to authenticated;
grant execute on function public.podbul_get_credentials() to authenticated;
grant execute on function public.podbul_delete_credentials() to authenticated;
