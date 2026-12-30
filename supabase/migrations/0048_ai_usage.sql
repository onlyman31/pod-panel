-- Yapay zekâ harcama sayacı: her OpenAI isteği bir satır (görsel üretim, görsel düzenleme, yazı)
create table if not exists public.ai_usage (
  id bigserial primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  kind text not null,         -- gorsel | duzenleme | yazi
  model text,
  quality text,
  size text,
  ok boolean not null default true,
  ref text,                   -- tasarım id'si ya da ilan no
  purpose text,               -- hangi iş (ör. seo, fikir, kontrol)
  in_text int not null default 0,
  in_image int not null default 0,
  out_tokens int not null default 0,
  web_calls int not null default 0,
  cost_usd numeric(10,5) not null default 0
);
create index if not exists ai_usage_owner_time on public.ai_usage (owner_id, created_at desc);
alter table public.ai_usage enable row level security;
create policy "harcama: sahibi okur" on public.ai_usage for select to authenticated using (owner_id = (select auth.uid()));
create policy "harcama: sahibi yazar" on public.ai_usage for insert to authenticated with check (owner_id = (select auth.uid()));
