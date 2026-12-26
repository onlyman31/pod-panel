-- Etsy linkiyle eklenen rakip ilanın fiyat/kapak bilgisi ve tasarım başına fiyat seçimi
alter table public.design_refs add column if not exists market jsonb;
alter table public.designs add column if not exists price_mode text check (price_mode in ('bizim', 'rakip'));
