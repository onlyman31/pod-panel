-- POD Panel — Mağaza bazlı ürünler ve öneriler
alter table public.shops
  add column if not exists products text[] not null default '{tshirt}';

-- SahinKayaStudio: sadece Comfort Colors kısa kol ve uzun kol tişört
update public.shops set products = '{tshirt,longsleeve}' where name = 'SahinKayaStudio';

-- Tasarım hangi mağaza için üretildi
alter table public.designs
  add column if not exists shop_id uuid references public.shops (id) on delete set null;

-- Öneriler artık mağaza başına
drop table if exists public.daily_picks;
create table public.daily_picks (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  shop_id uuid not null references public.shops (id) on delete cascade,
  created_at timestamptz not null default now(),
  items jsonb not null default '[]'::jsonb,
  context jsonb not null default '{}'::jsonb,
  primary key (owner_id, shop_id)
);
alter table public.daily_picks enable row level security;
create policy "öneri: sahibi" on public.daily_picks for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.daily_picks from anon;
grant select, insert, update, delete on public.daily_picks to authenticated;
