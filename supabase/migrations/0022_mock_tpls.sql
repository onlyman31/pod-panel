-- Tasarım başına seçili mockup şablonları (null = etkin şablonların hepsi)
alter table public.designs add column if not exists mock_tpls uuid[];
