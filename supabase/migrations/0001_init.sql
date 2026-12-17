-- POD Panel — Adım 1: hesaplar ve mağazalar
-- Her giriş yapan kullanıcı bir "şirket hesabı"dır.
-- Satır bazlı güvenlik (RLS): her hesap SADECE kendi satırlarını görür ve değiştirir.

-- 1) Şirket profili (her kullanıcı için bir satır)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  company_name text not null default '',
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profil: sadece kendisi okur" on public.profiles;
create policy "profil: sadece kendisi okur" on public.profiles
  for select to authenticated using (id = (select auth.uid()));

drop policy if exists "profil: sadece kendisi günceller" on public.profiles;
create policy "profil: sadece kendisi günceller" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Yeni kullanıcı açılınca profil satırı otomatik oluşur
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, company_name)
  values (new.id, split_part(new.email, '@', 1))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Daha önce açılmış kullanıcılar için profil satırı
insert into public.profiles (id, company_name)
select id, split_part(email, '@', 1) from auth.users
on conflict (id) do nothing;

-- 2) Mağazalar
create table if not exists public.shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  producer text not null default 'podbul' check (producer in ('podbul')),
  drive_folder text not null default '',
  order_mode text not null default 'manual' check (order_mode in ('auto', 'manual')),
  created_at timestamptz not null default now()
);

create index if not exists shops_owner_idx on public.shops (owner_id);

alter table public.shops enable row level security;

drop policy if exists "mağaza: sadece sahibi okur" on public.shops;
create policy "mağaza: sadece sahibi okur" on public.shops
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists "mağaza: sadece sahibi ekler" on public.shops;
create policy "mağaza: sadece sahibi ekler" on public.shops
  for insert to authenticated with check (owner_id = (select auth.uid()));

drop policy if exists "mağaza: sadece sahibi günceller" on public.shops;
create policy "mağaza: sadece sahibi günceller" on public.shops
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists "mağaza: sadece sahibi siler" on public.shops;
create policy "mağaza: sadece sahibi siler" on public.shops
  for delete to authenticated using (owner_id = (select auth.uid()));

-- Giriş yapmamış (anon) kimse hiçbir tabloya erişemez
revoke all on public.profiles from anon;
revoke all on public.shops from anon;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.shops to authenticated;
