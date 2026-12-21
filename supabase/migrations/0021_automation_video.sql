-- Stüdyoya aktarma, otomasyon (aktif/pasif), slayt video
alter table public.designs
  add column if not exists studio boolean not null default false,
  add column if not exists auto_paused boolean not null default false,
  add column if not exists auto jsonb,
  add column if not exists video jsonb;
create table if not exists public.automation (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  run_id text,
  status text not null default 'idle',
  stopped boolean not null default false,
  done int not null default 0,
  note text not null default '',
  started_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.automation enable row level security;
drop policy if exists "otomasyon: sahibi" on public.automation;
create policy "otomasyon: sahibi" on public.automation for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
select 'otomasyon hazir' as sonuc;
