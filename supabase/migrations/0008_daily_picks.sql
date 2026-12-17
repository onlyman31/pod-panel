-- POD Panel — "Bugün ne üretmeli" önerileri (şirkete özel)
create table if not exists public.daily_picks (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  items jsonb not null default '[]'::jsonb,
  context jsonb not null default '{}'::jsonb
);
alter table public.daily_picks enable row level security;
drop policy if exists "öneri: sahibi" on public.daily_picks;
create policy "öneri: sahibi" on public.daily_picks for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.daily_picks from anon;
grant select, insert, update, delete on public.daily_picks to authenticated;
