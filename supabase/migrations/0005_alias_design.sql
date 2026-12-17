-- POD Panel — Adım 4: eşleme kuralına Drive tasarımı bağlama
alter table public.mapping_aliases
  add column if not exists design_file_id text not null default '' check (design_file_id ~ '^[A-Za-z0-9_-]{0,200}$'),
  add column if not exists design_name text not null default '' check (char_length(design_name) <= 300);
