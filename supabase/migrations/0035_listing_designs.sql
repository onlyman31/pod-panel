-- İlan → baskı tasarımı: panelden bir kez seçilen tasarım, aynı ilanın sonraki siparişlerinde kendiliğinden gelir
create table if not exists public.listing_designs (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  listing_id bigint not null,
  drive_id text,
  storage_path text,
  name text not null default '',
  updated_at timestamptz not null default now(),
  primary key (owner_id, listing_id)
);
alter table public.listing_designs enable row level security;
drop policy if exists "ilan tasarım: sahibi" on public.listing_designs;
create policy "ilan tasarım: sahibi" on public.listing_designs for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.listing_designs from anon;
grant select, insert, update, delete on public.listing_designs to authenticated;
