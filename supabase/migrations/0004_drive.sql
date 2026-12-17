-- POD Panel — Adım 4: Google Drive bağlantısı (servis hesabı)
-- Servis hesabı anahtarı (JSON) Supabase Vault'ta ŞİFRELİ saklanır; tabloda sadece robotun e-posta adresi durur.

create table if not exists public.drive_connections (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  key_secret_id uuid not null,
  client_email text not null,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.drive_connections enable row level security;

drop policy if exists "drive: sadece sahibi okur" on public.drive_connections;
create policy "drive: sadece sahibi okur" on public.drive_connections
  for select to authenticated using (owner_id = (select auth.uid()));

revoke all on public.drive_connections from anon, authenticated;
grant select on public.drive_connections to authenticated;

create or replace function public.drive_save_key(p_key_json text, p_client_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.drive_connections%rowtype;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Giriş yapılmamış';
  end if;
  if coalesce(char_length(p_key_json), 0) < 100 or coalesce(char_length(p_client_email), 0) < 5 then
    raise exception 'Geçersiz anahtar';
  end if;

  select * into v_row from public.drive_connections where owner_id = v_uid;
  if found then
    perform vault.update_secret(v_row.key_secret_id, p_key_json);
    update public.drive_connections set client_email = p_client_email, updated_at = now() where owner_id = v_uid;
  else
    delete from vault.secrets where name = 'drive_key_' || v_uid::text;
    v_id := vault.create_secret(p_key_json, 'drive_key_' || v_uid::text, 'Google Drive service account key');
    insert into public.drive_connections (owner_id, key_secret_id, client_email) values (v_uid, v_id, p_client_email);
  end if;
end;
$$;

create or replace function public.drive_get_key()
returns text
language sql
security definer
stable
set search_path = ''
as $$
  select k.decrypted_secret
  from public.drive_connections c
  join vault.decrypted_secrets k on k.id = c.key_secret_id
  where c.owner_id = auth.uid();
$$;

create or replace function public.drive_delete_key()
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
  delete from vault.secrets where id in (select key_secret_id from public.drive_connections where owner_id = v_uid);
  delete from public.drive_connections where owner_id = v_uid;
end;
$$;

revoke all on function public.drive_save_key(text, text) from public, anon;
revoke all on function public.drive_get_key() from public, anon;
revoke all on function public.drive_delete_key() from public, anon;
grant execute on function public.drive_save_key(text, text) to authenticated;
grant execute on function public.drive_get_key() to authenticated;
grant execute on function public.drive_delete_key() to authenticated;
