-- Listeleme kuyruğu: hazır tasarımı "Kuyruğa ekle" ile işaretle
alter table public.designs add column if not exists queued_at timestamptz;
create index if not exists designs_queued_at_idx on public.designs (queued_at) where queued_at is not null;
