-- Etsy rozetleri (Bestseller, Popular now, "In N carts"): köprü satış alan ilanların sayfasından okur
create table if not exists public.listing_badges (
  owner_id uuid not null references auth.users (id) on delete cascade,
  listing_id bigint not null,
  badges text[] not null default '{}',
  fetched_at timestamptz not null default now(),
  primary key (owner_id, listing_id)
);
alter table public.listing_badges enable row level security;
drop policy if exists "rozet: sahibi okur" on public.listing_badges;
create policy "rozet: sahibi okur" on public.listing_badges for select to authenticated using (owner_id = (select auth.uid()));

create or replace function public.kopru_badges(p_token text, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  n integer := 0;
  r jsonb;
begin
  select owner_id into uid from public.kopru_tokens where token = p_token and length(p_token) = 48;
  if uid is null then raise exception 'yetkisiz'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) limit 400 loop
    insert into public.listing_badges (owner_id, listing_id, badges, fetched_at)
    values (uid, (r->>'id')::bigint, coalesce(array(select left(x, 40) from jsonb_array_elements_text(r->'badges') x limit 6), '{}'), now())
    on conflict (owner_id, listing_id) do update set badges = excluded.badges, fetched_at = now();
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.kopru_badges(text, jsonb) from public;
grant execute on function public.kopru_badges(text, jsonb) to anon, authenticated;
