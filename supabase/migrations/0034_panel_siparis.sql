-- Panelden Podbul'a açılan siparişler: aynı Etsy siparişi ikinci kez gönderilmesin, yerleşim kayıtlı kalsın
create table if not exists public.podbul_panel_orders (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  receipt_id text not null,
  podbul_id text not null,
  external_id text,
  print_path text,
  product_id bigint,
  color_id bigint,
  size_id bigint,
  place jsonb,
  created_at timestamptz not null default now(),
  primary key (owner_id, receipt_id)
);
alter table public.podbul_panel_orders enable row level security;
drop policy if exists "panel siparis: sahibi" on public.podbul_panel_orders;
create policy "panel siparis: sahibi" on public.podbul_panel_orders for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
