-- POD Panel — Adım 6b: Panelin kendi Drive klasörlerine yazabilmesi (OAuth, sadece drive.file)
create table if not exists public.drive_oauth (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  client_id text not null,
  client_secret_id uuid not null,
  refresh_secret_id uuid,
  google_email text not null default '',
  root_folder_id text,
  todo_folder_id text,
  upscaled_folder_id text,
  print_folder_id text,
  connected_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.drive_oauth enable row level security;
drop policy if exists "drive oauth: sahibi okur" on public.drive_oauth;
create policy "drive oauth: sahibi okur" on public.drive_oauth for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.drive_oauth from anon, authenticated;
grant select (owner_id, client_id, google_email, root_folder_id, todo_folder_id, upscaled_folder_id, print_folder_id, connected_at, updated_at)
  on public.drive_oauth to authenticated;

-- İstemci kimliği + gizli anahtar (gizli anahtar Vault'ta)
create or replace function public.drive_oauth_save_client(p_client_id text, p_client_secret text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_row public.drive_oauth%rowtype;
begin
  if v_uid is null then raise exception 'Giriş yapılmamış'; end if;
  if p_client_id !~ '^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$' or char_length(coalesce(p_client_secret, '')) < 10 then
    raise exception 'Geçersiz istemci bilgisi';
  end if;
  select * into v_row from public.drive_oauth where owner_id = v_uid;
  if found then
    perform vault.update_secret(v_row.client_secret_id, p_client_secret);
    update public.drive_oauth set client_id = p_client_id, updated_at = now() where owner_id = v_uid;
  else
    delete from vault.secrets where name in ('drive_oauth_secret_' || v_uid::text, 'drive_oauth_refresh_' || v_uid::text);
    insert into public.drive_oauth (owner_id, client_id, client_secret_id)
      values (v_uid, p_client_id, vault.create_secret(p_client_secret, 'drive_oauth_secret_' || v_uid::text, 'Google OAuth client secret'));
  end if;
end; $$;

-- Google'ın verdiği yenileme anahtarını ve hesabı kaydeder
create or replace function public.drive_oauth_save_token(p_refresh text, p_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_row public.drive_oauth%rowtype;
begin
  if v_uid is null then raise exception 'Giriş yapılmamış'; end if;
  select * into v_row from public.drive_oauth where owner_id = v_uid;
  if not found then raise exception 'Önce istemci bilgisini kaydet'; end if;
  if v_row.refresh_secret_id is not null then
    perform vault.update_secret(v_row.refresh_secret_id, p_refresh);
    update public.drive_oauth set google_email = p_email, connected_at = now(), updated_at = now() where owner_id = v_uid;
  else
    update public.drive_oauth
      set refresh_secret_id = vault.create_secret(p_refresh, 'drive_oauth_refresh_' || v_uid::text, 'Google OAuth refresh token'),
          google_email = p_email, connected_at = now(), updated_at = now()
      where owner_id = v_uid;
  end if;
end; $$;

create or replace function public.drive_oauth_set_folders(p_root text, p_todo text, p_upscaled text, p_print text)
returns void language sql security definer set search_path = '' as $$
  update public.drive_oauth set root_folder_id = p_root, todo_folder_id = p_todo, upscaled_folder_id = p_upscaled,
    print_folder_id = p_print, updated_at = now() where owner_id = auth.uid();
$$;

-- Sunucu kullanır: istemci + gizli anahtar + yenileme anahtarı
create or replace function public.drive_oauth_get()
returns table (client_id text, client_secret text, refresh_token text)
language sql security definer stable set search_path = '' as $$
  select o.client_id, cs.decrypted_secret::text, rt.decrypted_secret::text
  from public.drive_oauth o
  join vault.decrypted_secrets cs on cs.id = o.client_secret_id
  left join vault.decrypted_secrets rt on rt.id = o.refresh_secret_id
  where o.owner_id = auth.uid();
$$;

create or replace function public.drive_oauth_delete()
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.drive_oauth%rowtype;
begin
  select * into v_row from public.drive_oauth where owner_id = auth.uid();
  if found then
    delete from vault.secrets where id in (v_row.client_secret_id, v_row.refresh_secret_id);
    delete from public.drive_oauth where owner_id = auth.uid();
  end if;
end; $$;

revoke all on function public.drive_oauth_save_client(text, text), public.drive_oauth_save_token(text, text),
  public.drive_oauth_set_folders(text, text, text, text), public.drive_oauth_get(), public.drive_oauth_delete() from public, anon;
grant execute on function public.drive_oauth_save_client(text, text), public.drive_oauth_save_token(text, text),
  public.drive_oauth_set_folders(text, text, text, text), public.drive_oauth_get(), public.drive_oauth_delete() to authenticated;

-- Tasarımın Drive'daki dosyaları
alter table public.designs
  add column if not exists drive_todo_id text,
  add column if not exists drive_print_id text;
