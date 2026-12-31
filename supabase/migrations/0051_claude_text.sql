-- Claude API (Ercan, 31 Ara 2026): yazı işleri (fikir, SEO, kontrol) OpenAI yerine Claude'da çalışabilsin (hediye kredi).
-- Anahtar OpenAI'daki gibi Vault'ta şifreli; seçim ai_prefs.text_source.
alter table public.ai_prefs add column if not exists text_source text not null default 'openai' check (text_source in ('openai', 'claude'));

create table if not exists public.claude_connections (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  key_secret_id uuid not null,
  key_hint text not null,
  connected_at timestamptz not null default now()
);
alter table public.claude_connections enable row level security;
drop policy if exists "claude: sahibi okur" on public.claude_connections;
create policy "claude: sahibi okur" on public.claude_connections for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.claude_connections from anon, authenticated;
grant select on public.claude_connections to authenticated;

create or replace function public.claude_save_key(p_key text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then raise exception 'giriş yok'; end if;
  select key_secret_id into v_id from public.claude_connections where owner_id = v_uid;
  if v_id is not null then
    perform vault.update_secret(v_id, trim(p_key));
    update public.claude_connections set key_hint = right(trim(p_key), 4), connected_at = now() where owner_id = v_uid;
  else
    delete from vault.secrets where name = 'claude_key_' || v_uid::text;
    insert into public.claude_connections (owner_id, key_secret_id, key_hint)
      values (v_uid, vault.create_secret(trim(p_key), 'claude_key_' || v_uid::text, 'Claude API key'), right(trim(p_key), 4));
  end if;
end;
$$;

create or replace function public.claude_get_key()
returns text language sql stable security definer set search_path = '' as $$
  select s.decrypted_secret from public.claude_connections c join vault.decrypted_secrets s on s.id = c.key_secret_id where c.owner_id = auth.uid();
$$;

create or replace function public.claude_delete_key()
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select key_secret_id into v_id from public.claude_connections where owner_id = auth.uid();
  if v_id is not null then
    delete from vault.secrets where id = v_id;
    delete from public.claude_connections where owner_id = auth.uid();
  end if;
  update public.ai_prefs set text_source = 'openai' where owner_id = auth.uid();
end;
$$;

revoke all on function public.claude_save_key(text), public.claude_get_key(), public.claude_delete_key() from public, anon;
grant execute on function public.claude_save_key(text), public.claude_get_key(), public.claude_delete_key() to authenticated;
