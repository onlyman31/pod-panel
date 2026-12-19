-- Tasarım Stüdyosu: referans görseller ve tasarımlar arası bağlar
create table if not exists public.design_refs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  storage_path text not null,          -- designs deposunda: <uid>/refs/<id>.<uzantı>
  source_url text,
  product_type text not null default 'tshirt',
  shop_id uuid,
  title text,
  analysis jsonb,                      -- stil, renkler, düzen, yazı teması, telif kontrolü
  ip_status text not null default 'pending' check (ip_status in ('pending', 'ok', 'warn', 'red')),
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists design_refs_owner on public.design_refs (owner_id, created_at desc);
alter table public.design_refs enable row level security;
create policy "referans: sahibi" on public.design_refs for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

alter table public.designs add column if not exists ref_id uuid references public.design_refs (id) on delete set null;
alter table public.designs add column if not exists parent_id uuid references public.designs (id) on delete set null;
alter table public.designs add column if not exists variant text;   -- style | free | fresh | edit | dark
alter table public.designs add column if not exists dark_of uuid references public.designs (id) on delete set null;
create index if not exists designs_ref on public.designs (ref_id);
create index if not exists designs_dark_of on public.designs (dark_of);
