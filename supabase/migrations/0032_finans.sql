-- Finans: Etsy satış kalemleri ve ödeme hesabı kayıtları (API, salt okunur), üretim maliyetleri (Podbul vb.),
-- harici giderler (elle / mail / Mercury), hedefler ve günlük döviz kuru
create table if not exists public.etsy_tx (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  transaction_id bigint not null,
  receipt_id bigint not null,
  listing_id bigint,
  title text not null default '',
  quantity integer not null default 1,
  price numeric not null default 0,      -- birim fiyat, USD (indirim sonrası)
  shipping numeric not null default 0,
  created_at timestamptz not null,
  primary key (owner_id, transaction_id)
);
create index if not exists etsy_tx_time on public.etsy_tx (owner_id, created_at desc);
create index if not exists etsy_tx_receipt on public.etsy_tx (owner_id, receipt_id);
alter table public.etsy_tx enable row level security;
drop policy if exists "etsy tx: sahibi" on public.etsy_tx;
create policy "etsy tx: sahibi" on public.etsy_tx for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create table if not exists public.etsy_ledger (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entry_id bigint not null,
  created_at timestamptz not null,
  description text not null default '',
  ledger_type text not null default '',
  reference_type text not null default '',
  reference_id text not null default '',
  amount numeric not null default 0,     -- USD, işaretli (+ gelen, − kesinti)
  balance numeric,
  primary key (owner_id, entry_id)
);
create index if not exists etsy_ledger_time on public.etsy_ledger (owner_id, created_at desc);
alter table public.etsy_ledger enable row level security;
drop policy if exists "etsy defter: sahibi" on public.etsy_ledger;
create policy "etsy defter: sahibi" on public.etsy_ledger for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create table if not exists public.prod_costs (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  supplier text not null default 'Podbul',
  order_ref text not null,               -- tedarikçideki sipariş no
  receipt_id text,                       -- Etsy sipariş no (pazaryeri)
  cost numeric not null default 0,       -- ürün + baskı + kargo, USD
  refund numeric not null default 0,     -- tedarikçinin geri ödediği
  status text not null default '',
  created_at timestamptz,
  primary key (owner_id, supplier, order_ref)
);
alter table public.prod_costs enable row level security;
drop policy if exists "üretim maliyeti: sahibi" on public.prod_costs;
create policy "üretim maliyeti: sahibi" on public.prod_costs for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create table if not exists public.expenses (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  company text not null default 'SahinKayaStudio',
  day date not null,
  description text not null,
  amount numeric not null check (amount >= 0),
  currency text not null default 'USD' check (currency in ('USD', 'TRY')),
  recurring boolean not null default false,  -- her ay tekrar eder
  source text not null default 'manual',     -- manual | mail | mercury
  ref text,                                   -- mail/Mercury kaydının kimliği (çift sayılmasın)
  created_at timestamptz not null default now(),
  unique (owner_id, ref)
);
alter table public.expenses enable row level security;
drop policy if exists "gider: sahibi" on public.expenses;
create policy "gider: sahibi" on public.expenses for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create table if not exists public.finance_goals (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  daily_orders integer not null default 10,
  monthly_profit numeric not null default 2000,
  low_wallet numeric not null default 250
);
alter table public.finance_goals enable row level security;
drop policy if exists "hedef: sahibi" on public.finance_goals;
create policy "hedef: sahibi" on public.finance_goals for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create table if not exists public.fx_rates (
  day date primary key,
  usd_try numeric not null
);
alter table public.fx_rates enable row level security;
drop policy if exists "kur: okunur" on public.fx_rates;
create policy "kur: okunur" on public.fx_rates for select to authenticated using (true);
drop policy if exists "kur: yazılır" on public.fx_rates;
create policy "kur: yazılır" on public.fx_rates for insert to authenticated with check (true);
drop policy if exists "kur: güncellenir" on public.fx_rates;
create policy "kur: güncellenir" on public.fx_rates for update to authenticated using (true);
