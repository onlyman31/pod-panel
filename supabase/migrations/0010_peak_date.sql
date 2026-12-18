-- Trend kartına zirve tarihi (özel gün/sezon konularında)
alter table public.trend_cards add column if not exists peak_date date;

-- Mevcut kartlar için geriye dönük doldurma
update public.trend_cards set peak_date = '2026-12-25', lifespan = 'sezonluk'
  where peak_date is null and (title_en ~* '(christmas|xmas|santa|ugly sweater|holiday|advent|vlogmas|white christmas)');
update public.trend_cards set peak_date = '2027-01-01', lifespan = 'sezonluk'
  where peak_date is null and title_en ~* '(new year|january reset|year-end|goodbye-to-2026)';
update public.trend_cards set peak_date = '2027-02-14', lifespan = 'sezonluk'
  where peak_date is null and title_en ~* 'valentine';
update public.trend_cards set peak_date = '2027-02-02', lifespan = 'sezonluk'
  where peak_date is null and title_en ~* 'groundhog';
update public.trend_cards set peak_date = '2026-12-21', lifespan = 'sezonluk'
  where peak_date is null and title_en ~* 'longest night';
select title_en, lifespan, peak_date from public.trend_cards where peak_date is not null order by peak_date;
