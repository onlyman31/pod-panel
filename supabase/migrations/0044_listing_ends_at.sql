-- Etsy ilanının bitiş (yenileme) tarihi: 4 aylık süre dolmadan uyarı için
alter table public.shop_listings add column if not exists ends_at timestamptz;
