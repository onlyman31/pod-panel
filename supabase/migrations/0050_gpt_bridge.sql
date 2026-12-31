-- ChatGPT köprüsü (Ercan, 31 Ara 2026): tasarım ve kapak görselleri OpenAI API yerine, Ercan'ın kendi ChatGPT'sinde
-- (ETSY-SAHINKAYA Chrome profili) bir eklentiyle yavaş yavaş, insan hızında üretilir.
--   ai_prefs   : görsel kaynağı seçimi (api | chatgpt)
--   gpt_jobs   : bekleyen / işlenen görsel işleri
--   gpt_chunks : eklentinin parça parça gönderdiği sonuç görseli (istek boyutu sınırı yüzünden)

create table if not exists public.ai_prefs (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  image_source text not null default 'api' check (image_source in ('api', 'chatgpt')),
  updated_at timestamptz not null default now()
);
alter table public.ai_prefs enable row level security;
drop policy if exists "ai_prefs: sahibi" on public.ai_prefs;
create policy "ai_prefs: sahibi" on public.ai_prefs for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create table if not exists public.gpt_jobs (
  id bigserial primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  job_key text not null,
  status text not null default 'bekliyor' check (status in ('bekliyor', 'calisiyor', 'hazir', 'hata', 'alindi')),
  prompt text not null,
  refs jsonb not null default '[]'::jsonb,
  width integer not null,
  height integer not null,
  purpose text,
  ref text,
  error text,
  tries integer not null default 0,
  started_at timestamptz,
  done_at timestamptz
);
create index if not exists gpt_jobs_owner_status on public.gpt_jobs (owner_id, status, created_at);
create index if not exists gpt_jobs_key on public.gpt_jobs (owner_id, job_key);
alter table public.gpt_jobs enable row level security;
drop policy if exists "gpt_jobs: sahibi" on public.gpt_jobs;
create policy "gpt_jobs: sahibi" on public.gpt_jobs for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create table if not exists public.gpt_chunks (
  job_id bigint not null references public.gpt_jobs (id) on delete cascade,
  seq integer not null,
  data text not null,
  primary key (job_id, seq)
);
alter table public.gpt_chunks enable row level security;
drop policy if exists "gpt_chunks: sahibi okur" on public.gpt_chunks;
create policy "gpt_chunks: sahibi okur" on public.gpt_chunks for select to authenticated
  using (exists (select 1 from public.gpt_jobs j where j.id = job_id and j.owner_id = (select auth.uid())));
drop policy if exists "gpt_chunks: sahibi siler" on public.gpt_chunks;
create policy "gpt_chunks: sahibi siler" on public.gpt_chunks for delete to authenticated
  using (exists (select 1 from public.gpt_jobs j where j.id = job_id and j.owner_id = (select auth.uid())));

-- eklentinin anahtarı: kw_tokens içinde role = 'gpt'
create or replace function public.gpt_owner(p_token text)
returns uuid language sql stable security definer set search_path = '' as $$
  select owner_id from public.kw_tokens where token = p_token and role = 'gpt' and length(p_token) = 48 limit 1;
$$;

-- sıradaki işi al (15 dk'dan uzun "çalışıyor"da kalan iş yeniden sıraya döner)
create or replace function public.gpt_claim(p_token text)
returns table (id bigint, prompt text, refs jsonb, width integer, height integer)
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.gpt_owner(p_token);
  jid bigint;
begin
  if uid is null then raise exception 'yetkisiz'; end if;
  update public.gpt_jobs set status = 'bekliyor', started_at = null
    where owner_id = uid and status = 'calisiyor' and started_at < now() - interval '15 minutes';
  select j.id into jid from public.gpt_jobs j
    where j.owner_id = uid and j.status = 'bekliyor' and j.tries < 3
    order by j.created_at limit 1 for update skip locked;
  if jid is null then return; end if;
  update public.gpt_jobs set status = 'calisiyor', started_at = now(), tries = tries + 1 where gpt_jobs.id = jid;
  delete from public.gpt_chunks where job_id = jid;
  return query select j.id, j.prompt, j.refs, j.width, j.height from public.gpt_jobs j where j.id = jid;
end;
$$;

create or replace function public.gpt_chunk(p_token text, p_id bigint, p_seq integer, p_data text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.gpt_owner(p_token);
begin
  if uid is null or not exists (select 1 from public.gpt_jobs where id = p_id and owner_id = uid and status = 'calisiyor') then raise exception 'yetkisiz'; end if;
  insert into public.gpt_chunks (job_id, seq, data) values (p_id, p_seq, p_data)
    on conflict (job_id, seq) do update set data = excluded.data;
end;
$$;

-- p_error: boşsa hazır; 'limit' / 'login' → iş sıraya geri döner (deneme sayılmaz); diğer hata → 3 denemeden sonra 'hata'
create or replace function public.gpt_finish(p_token text, p_id bigint, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.gpt_owner(p_token);
begin
  if uid is null then raise exception 'yetkisiz'; end if;
  if p_error is null or p_error = '' then
    update public.gpt_jobs set status = 'hazir', done_at = now(), error = null where id = p_id and owner_id = uid;
  elsif p_error in ('limit', 'login') then
    update public.gpt_jobs set status = 'bekliyor', started_at = null, tries = greatest(tries - 1, 0), error = p_error where id = p_id and owner_id = uid;
  else
    update public.gpt_jobs set status = case when tries >= 3 then 'hata' else 'bekliyor' end, started_at = null, error = left(p_error, 300) where id = p_id and owner_id = uid;
  end if;
end;
$$;

revoke all on function public.gpt_owner(text) from public;
revoke all on function public.gpt_claim(text) from public;
revoke all on function public.gpt_chunk(text, bigint, integer, text) from public;
revoke all on function public.gpt_finish(text, bigint, text) from public;
grant execute on function public.gpt_claim(text) to anon, authenticated;
grant execute on function public.gpt_chunk(text, bigint, integer, text) to anon, authenticated;
grant execute on function public.gpt_finish(text, bigint, text) to anon, authenticated;
