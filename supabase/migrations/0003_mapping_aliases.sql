-- POD Panel — Adım 3: Eşleme rehberi
-- "Blue Jean + M -> Blue Jean Tshirt M" gibi kurallar. Panel eşleme bekleyen siparişte hangi Podbul alias'ının seçileceğini gösterir.

create table if not exists public.mapping_aliases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  store text not null default '',          -- boş = tüm mağazalar
  keywords text not null check (char_length(keywords) between 1 and 300), -- virgülle ayrılmış, hepsi geçmeli
  alias text not null check (char_length(alias) between 1 and 200),       -- Podbul'daki kayıtlı eşleme adı
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists mapping_aliases_owner_idx on public.mapping_aliases (owner_id);

alter table public.mapping_aliases enable row level security;

drop policy if exists "eşleme: sadece sahibi okur" on public.mapping_aliases;
create policy "eşleme: sadece sahibi okur" on public.mapping_aliases
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists "eşleme: sadece sahibi ekler" on public.mapping_aliases;
create policy "eşleme: sadece sahibi ekler" on public.mapping_aliases
  for insert to authenticated with check (owner_id = (select auth.uid()));

drop policy if exists "eşleme: sadece sahibi günceller" on public.mapping_aliases;
create policy "eşleme: sadece sahibi günceller" on public.mapping_aliases
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists "eşleme: sadece sahibi siler" on public.mapping_aliases;
create policy "eşleme: sadece sahibi siler" on public.mapping_aliases
  for delete to authenticated using (owner_id = (select auth.uid()));

revoke all on public.mapping_aliases from anon;
grant select, insert, update, delete on public.mapping_aliases to authenticated;
