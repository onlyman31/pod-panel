-- POD Panel — Adım 6c: "Baskı Dosyaları" altında her mağazanın kendi klasörü
alter table public.drive_oauth add column if not exists shop_folders jsonb not null default '{}'::jsonb;
grant select (shop_folders) on public.drive_oauth to authenticated;

-- Mağaza klasörünün kimliğini kaydeder (mağaza adı -> klasör kimliği)
create or replace function public.drive_oauth_set_shop_folder(p_shop text, p_folder text)
returns void language sql security definer set search_path = '' as $$
  update public.drive_oauth
    set shop_folders = shop_folders || jsonb_build_object(left(p_shop, 100), left(p_folder, 200)), updated_at = now()
    where owner_id = auth.uid();
$$;
revoke all on function public.drive_oauth_set_shop_folder(text, text) from public, anon;
grant execute on function public.drive_oauth_set_shop_folder(text, text) to authenticated;
