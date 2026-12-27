-- Müşteri mesaj takibi: her sipariş için "sipariş alındı / kargoya verildi / teslim edildi" mesajı gönderildi mi
create table if not exists public.order_messages (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  order_id text not null,
  kind text not null check (kind in ('alindi', 'kargo', 'teslim')),
  sent_at timestamptz not null default now(),
  primary key (owner_id, order_id, kind)
);
alter table public.order_messages enable row level security;
create policy "siparis mesaj: sahibi okur" on public.order_messages for select to authenticated using (owner_id = (select auth.uid()));
create policy "siparis mesaj: sahibi yazar" on public.order_messages for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "siparis mesaj: sahibi siler" on public.order_messages for delete to authenticated using (owner_id = (select auth.uid()));
