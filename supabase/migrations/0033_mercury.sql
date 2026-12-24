-- Mercury (banka) bağlantısı: SADECE OKUMA anahtarı, Vault'ta şifreli. Panel para hareketi yapmaz.
create table if not exists public.mercury_connections (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  token_secret_id uuid not null,
  token_hint text not null default '',
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.mercury_connections enable row level security;
drop policy if exists "mercury: sadece sahibi okur" on public.mercury_connections;
create policy "mercury: sadece sahibi okur" on public.mercury_connections for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.mercury_connections from anon, authenticated;
grant select on public.mercury_connections to authenticated;

create or replace function public.mercury_save_token(p_token text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.mercury_connections%rowtype;
  v_id uuid;
begin
  if v_uid is null then raise exception 'Giriş yapılmamış'; end if;
  if coalesce(char_length(trim(p_token)), 0) < 10 then raise exception 'Geçersiz anahtar'; end if;
  select * into v_row from public.mercury_connections where owner_id = v_uid;
  if found then
    perform vault.update_secret(v_row.token_secret_id, trim(p_token));
    update public.mercury_connections set token_hint = right(trim(p_token), 4), updated_at = now() where owner_id = v_uid;
  else
    delete from vault.secrets where name = 'mercury_token_' || v_uid::text;
    v_id := vault.create_secret(trim(p_token), 'mercury_token_' || v_uid::text, 'Mercury read-only API token');
    insert into public.mercury_connections (owner_id, token_secret_id, token_hint) values (v_uid, v_id, right(trim(p_token), 4));
  end if;
end;
$$;

create or replace function public.mercury_get_token()
returns text language sql security definer stable set search_path = '' as $$
  select s.decrypted_secret from public.mercury_connections c
  join vault.decrypted_secrets s on s.id = c.token_secret_id
  where c.owner_id = auth.uid();
$$;

create or replace function public.mercury_delete_token()
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Giriş yapılmamış'; end if;
  delete from vault.secrets where id in (select token_secret_id from public.mercury_connections where owner_id = v_uid);
  delete from public.mercury_connections where owner_id = v_uid;
end;
$$;

revoke all on function public.mercury_save_token(text) from public, anon;
revoke all on function public.mercury_get_token() from public, anon;
revoke all on function public.mercury_delete_token() from public, anon;
grant execute on function public.mercury_save_token(text) to authenticated;
grant execute on function public.mercury_get_token() to authenticated;
grant execute on function public.mercury_delete_token() to authenticated;

-- Mercury hesap hareketleri (salt okunur kopya)
create table if not exists public.mercury_tx (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  account_id text not null default '',
  account_name text not null default '',
  amount numeric not null default 0,
  status text not null default '',
  kind text not null default '',
  counterparty text not null default '',
  description text not null default '',
  category text not null default '',
  note text not null default '',
  created_at timestamptz not null,
  posted_at timestamptz,
  primary key (owner_id, id)
);
create index if not exists mercury_tx_time on public.mercury_tx (owner_id, created_at desc);
alter table public.mercury_tx enable row level security;
drop policy if exists "mercury tx: sahibi" on public.mercury_tx;
create policy "mercury tx: sahibi" on public.mercury_tx for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Podbul cüzdanı uyarı sınırı: 50 $ (Ercan'ın isteği)
alter table public.finance_goals alter column low_wallet set default 50;
update public.finance_goals set low_wallet = 50 where low_wallet = 250;
