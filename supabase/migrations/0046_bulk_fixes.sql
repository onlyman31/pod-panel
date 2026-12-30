-- Toplu düzeltme: sorunlu kapaklı ilanlar için hazırlanan öneriler (Etsy'ye ancak kullanıcı onayıyla gider)
create table if not exists public.bulk_fixes (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  listing_id bigint not null,
  cover_status text,          -- hazir | hata | atlandi | uygulandi
  cover_path text,            -- designs kovasında yeni kapak jpg
  cover_note text,
  seo_status text,            -- hazir | bekliyor | hata | uygulandi
  seo_prep jsonb,             -- {seeds, words, brief}
  new_title text,
  new_tags jsonb,             -- [{k, searches, competition, low}]
  seo_note text,
  updated_at timestamptz not null default now(),
  primary key (owner_id, listing_id)
);
alter table public.bulk_fixes enable row level security;
create policy "toplu: sahibi okur" on public.bulk_fixes for select to authenticated using (owner_id = (select auth.uid()));
create policy "toplu: sahibi yazar" on public.bulk_fixes for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "toplu: sahibi günceller" on public.bulk_fixes for update to authenticated using (owner_id = (select auth.uid()));
create policy "toplu: sahibi siler" on public.bulk_fixes for delete to authenticated using (owner_id = (select auth.uid()));
