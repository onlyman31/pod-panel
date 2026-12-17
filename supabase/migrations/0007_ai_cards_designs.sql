-- POD Panel — Adım 5b: Yapay zekâ trend kartları ve tasarım üretimi (OpenAI)

-- 1) OpenAI anahtarı: Vault'ta şifreli, sadece sahibi kullanır
create table if not exists public.openai_connections (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  key_secret_id uuid not null,
  key_hint text not null default '',
  connected_at timestamptz not null default now()
);
alter table public.openai_connections enable row level security;
drop policy if exists "openai: sahibi okur" on public.openai_connections;
create policy "openai: sahibi okur" on public.openai_connections for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.openai_connections from anon, authenticated;
grant select on public.openai_connections to authenticated;

create or replace function public.openai_save_key(p_key text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.openai_connections%rowtype;
begin
  if v_uid is null then raise exception 'Giriş yapılmamış'; end if;
  if coalesce(char_length(trim(p_key)), 0) < 20 then raise exception 'Geçersiz anahtar'; end if;
  select * into v_row from public.openai_connections where owner_id = v_uid;
  if found then
    perform vault.update_secret(v_row.key_secret_id, trim(p_key));
    update public.openai_connections set key_hint = right(trim(p_key), 4), connected_at = now() where owner_id = v_uid;
  else
    delete from vault.secrets where name = 'openai_key_' || v_uid::text;
    insert into public.openai_connections (owner_id, key_secret_id, key_hint)
      values (v_uid, vault.create_secret(trim(p_key), 'openai_key_' || v_uid::text, 'OpenAI API key'), right(trim(p_key), 4));
  end if;
end; $$;

create or replace function public.openai_get_key()
returns text language sql security definer stable set search_path = '' as $$
  select s.decrypted_secret from public.openai_connections c
  join vault.decrypted_secrets s on s.id = c.key_secret_id
  where c.owner_id = auth.uid();
$$;

create or replace function public.openai_delete_key()
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select key_secret_id into v_id from public.openai_connections where owner_id = auth.uid();
  if v_id is not null then
    delete from vault.secrets where id = v_id;
    delete from public.openai_connections where owner_id = auth.uid();
  end if;
end; $$;

revoke all on function public.openai_save_key(text), public.openai_get_key(), public.openai_delete_key() from public, anon;
grant execute on function public.openai_save_key(text), public.openai_get_key(), public.openai_delete_key() to authenticated;

-- 2) Trend kartları (şirkete özel; yapay zekânın yorumu)
create table if not exists public.trend_cards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  topic_key text not null,
  title_en text not null,
  title_tr text not null,
  summary_tr text not null default '',
  category text not null default 'gundem',
  sources jsonb not null default '[]'::jsonb,
  headlines jsonb not null default '[]'::jsonb,
  trend_score integer not null default 0,
  pod_score integer not null default 0,
  demand text not null default 'orta',
  ip_risk text not null default 'orta',
  ip_note text not null default '',
  lifespan text not null default 'birkac_gun',
  concepts jsonb not null default '[]'::jsonb,
  traffic integer,
  first_seen timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, topic_key)
);
create index if not exists trend_cards_owner_time_idx on public.trend_cards (owner_id, updated_at desc);
alter table public.trend_cards enable row level security;
drop policy if exists "kart: sahibi" on public.trend_cards;
create policy "kart: sahibi" on public.trend_cards for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.trend_cards from anon;
grant select, insert, update, delete on public.trend_cards to authenticated;

-- 3) Üretilen tasarımlar
create table if not exists public.designs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  card_id uuid references public.trend_cards (id) on delete set null,
  group_title text not null default '',
  product_type text not null default 'tshirt',
  concept text not null default '',
  prompt text not null default '',
  model text not null default '',
  quality text not null default 'medium',
  width integer,
  height integer,
  storage_path text,
  status text not null default 'pending' check (status in ('pending', 'ok', 'error')),
  error text not null default '',
  saved boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists designs_owner_time_idx on public.designs (owner_id, created_at desc);
alter table public.designs enable row level security;
drop policy if exists "tasarım: sahibi" on public.designs;
create policy "tasarım: sahibi" on public.designs for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.designs from anon;
grant select, insert, update, delete on public.designs to authenticated;

-- 4) Tasarım dosyaları: gizli depo, her şirket sadece kendi klasörünü görür
insert into storage.buckets (id, name, public) values ('designs', 'designs', false)
  on conflict (id) do nothing;

drop policy if exists "tasarım dosyası: sahibi okur" on storage.objects;
create policy "tasarım dosyası: sahibi okur" on storage.objects for select to authenticated
  using (bucket_id = 'designs' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "tasarım dosyası: sahibi yükler" on storage.objects;
create policy "tasarım dosyası: sahibi yükler" on storage.objects for insert to authenticated
  with check (bucket_id = 'designs' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "tasarım dosyası: sahibi siler" on storage.objects;
create policy "tasarım dosyası: sahibi siler" on storage.objects for delete to authenticated
  using (bucket_id = 'designs' and (storage.foldername(name))[1] = (select auth.uid())::text);
