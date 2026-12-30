/** ABD'de tişört satışını etkileyen özel günler (Otomatik tasarım penceresi). Tarih: yılın o günü ya da kural. */
export type Occasion = { id: string; name: string; name_en: string; terms: string[]; searches: string[]; date: (y: number) => Date };

const nth = (y: number, m: number, wd: number, n: number) => {
  // m: 0-11, wd: 0=Pazar; n: 1..4 ya da -1 (son)
  if (n > 0) {
    const d = new Date(Date.UTC(y, m, 1));
    const off = (wd - d.getUTCDay() + 7) % 7;
    return new Date(Date.UTC(y, m, 1 + off + (n - 1) * 7));
  }
  const last = new Date(Date.UTC(y, m + 1, 0));
  const off = (last.getUTCDay() - wd + 7) % 7;
  return new Date(Date.UTC(y, m, last.getUTCDate() - off));
};
const fixed = (m: number, d: number) => (y: number) => new Date(Date.UTC(y, m, d));
// Paskalya (Anonim Gregoryen hesap)
const easter = (y: number) => {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, month - 1, day));
};

export const OCCASIONS: Occasion[] = [
  { id: "valentines", name: "Sevgililer Günü", name_en: "Valentine's Day", terms: ["valentine", "galentine", "love"], searches: ["valentines day shirt", "valentine shirt comfort colors", "galentines day shirt"], date: fixed(1, 14) },
  { id: "superbowl", name: "Super Bowl / futbol sezonu", name_en: "Super Bowl and football season (no team names)", terms: ["football", "game day"], searches: ["game day shirt", "football mom shirt", "football season shirt"], date: (y) => nth(y, 1, 0, 2) },
  { id: "mardigras", name: "Mardi Gras", name_en: "Mardi Gras", terms: ["mardi gras", "nola"], searches: ["mardi gras shirt", "nola shirt", "fat tuesday shirt"], date: (y) => new Date(easter(y).getTime() - 47 * 86400000) },
  { id: "stpatricks", name: "St. Patrick's Day", name_en: "St. Patrick's Day", terms: ["st patrick", "irish", "shamrock", "lucky"], searches: ["st patricks day shirt", "lucky shirt", "shamrock shirt"], date: fixed(2, 17) },
  { id: "easter", name: "Paskalya", name_en: "Easter", terms: ["easter", "bunny", "he is risen"], searches: ["easter shirt", "he is risen shirt", "easter bunny shirt"], date: easter },
  { id: "earthday", name: "Dünya Günü", name_en: "Earth Day", terms: ["earth day", "nature", "planet"], searches: ["earth day shirt", "nature lover shirt", "save the planet shirt"], date: fixed(3, 22) },
  { id: "teacher", name: "Öğretmenler Haftası", name_en: "Teacher Appreciation Week", terms: ["teacher"], searches: ["teacher shirt", "teacher appreciation shirt", "teacher gift shirt"], date: (y) => nth(y, 4, 1, 1) },
  { id: "mothers", name: "Anneler Günü", name_en: "Mother's Day", terms: ["mom", "mama", "mother"], searches: ["mama shirt", "mothers day shirt", "mom shirt comfort colors"], date: (y) => nth(y, 4, 0, 2) },
  { id: "graduation", name: "Mezuniyet", name_en: "Graduation season", terms: ["graduat", "senior", "class of"], searches: ["graduation shirt", "senior 2027 shirt", "grad shirt"], date: fixed(4, 25) },
  { id: "pride", name: "Pride ayı", name_en: "Pride Month", terms: ["pride", "rainbow"], searches: ["pride shirt", "rainbow shirt", "lgbtq shirt"], date: fixed(5, 1) },
  { id: "fathers", name: "Babalar Günü", name_en: "Father's Day", terms: ["dad", "father", "papa"], searches: ["dad shirt", "fathers day shirt", "funny dad shirt"], date: (y) => nth(y, 5, 0, 3) },
  { id: "july4", name: "4 Temmuz", name_en: "4th of July / Independence Day", terms: ["4th of july", "fourth of july", "america", "usa", "patriotic"], searches: ["4th of july shirt", "america shirt", "patriotic shirt"], date: fixed(6, 4) },
  { id: "summer", name: "Yaz / tatil", name_en: "Summer vacation", terms: ["summer", "beach", "vacation", "lake"], searches: ["summer shirt", "beach shirt", "lake life shirt"], date: fixed(5, 21) },
  { id: "backtoschool", name: "Okula dönüş", name_en: "Back to school", terms: ["back to school", "school", "teacher"], searches: ["back to school shirt", "teacher shirt", "first day of school shirt"], date: fixed(7, 10) },
  { id: "fall", name: "Sonbahar", name_en: "Fall / autumn season", terms: ["fall", "autumn", "pumpkin"], searches: ["fall shirt", "pumpkin spice shirt", "autumn shirt"], date: fixed(8, 22) },
  { id: "halloween", name: "Halloween", name_en: "Halloween", terms: ["halloween", "spooky", "ghost", "witch"], searches: ["halloween shirt", "spooky season shirt", "ghost shirt"], date: fixed(9, 31) },
  { id: "thanksgiving", name: "Şükran Günü", name_en: "Thanksgiving", terms: ["thanksgiving", "thankful", "turkey", "grateful"], searches: ["thanksgiving shirt", "thankful shirt", "turkey day shirt"], date: (y) => nth(y, 10, 4, 4) },
  { id: "christmas", name: "Noel", name_en: "Christmas", terms: ["christmas", "xmas", "santa", "holiday"], searches: ["christmas shirt", "christmas shirt comfort colors", "funny christmas shirt"], date: fixed(11, 25) },
];

export const occasionById = (id: string) => OCCASIONS.find((o) => o.id === id) ?? null;

/** Bugünden sonraki ilk tarih ve kalan gün */
export function nextDate(o: Occasion, now = new Date()) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  let d = o.date(now.getUTCFullYear());
  if (d.getTime() < today) d = o.date(now.getUTCFullYear() + 1);
  return { date: d, days: Math.round((d.getTime() - today) / 86400000) };
}
