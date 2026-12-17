/** ABD özel günleri: tarihleri her yıl için hesaplanır. lead = tasarıma kaç gün önce başlanmalı. */

export type UsEvent = {
  name: string;
  tr: string;
  date: Date; // tek gün ya da dönemin ilk günü
  endDate?: Date;
  lead: number;
  size: "büyük" | "orta" | "niş";
  ideas: string;
};

const d = (y: number, m: number, day: number) => new Date(Date.UTC(y, m - 1, day));
/** Ayın n. haftanın günü (wd: 0=Pazar) */
const nth = (y: number, m: number, wd: number, n: number) => {
  const first = d(y, m, 1);
  const offset = (wd - first.getUTCDay() + 7) % 7;
  return d(y, m, 1 + offset + (n - 1) * 7);
};
/** Ayın son haftanın günü */
const last = (y: number, m: number, wd: number) => {
  const end = d(y, m + 1, 0);
  const back = (end.getUTCDay() - wd + 7) % 7;
  return d(y, m, end.getUTCDate() - back);
};
const addDays = (x: Date, n: number) => new Date(x.getTime() + n * 86400_000);

/** Paskalya (Gregoryen, anonim algoritma) */
function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, dd = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - dd - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return d(y, month, day);
}

const HANUKKAH: Record<number, [number, number]> = { 2025: [12, 14], 2026: [12, 4], 2027: [12, 24], 2028: [12, 12] };

function eventsFor(y: number): UsEvent[] {
  const thanks = nth(y, 11, 4, 4);
  const ev: UsEvent[] = [
    { name: "New Year's Day", tr: "Yılbaşı", date: d(y, 1, 1), lead: 45, size: "büyük", ideas: "Yeni yıl hedefleri, 'Hello 20xx', aile pijama tişörtü" },
    { name: "Martin Luther King Jr. Day", tr: "MLK Günü", date: nth(y, 1, 1, 3), lead: 30, size: "niş", ideas: "Eşitlik ve hizmet temalı yazı tasarımları (isim/alıntı yok)" },
    { name: "Groundhog Day", tr: "Dağ Sıçanı Günü", date: d(y, 2, 2), lead: 30, size: "niş", ideas: "Sevimli dağ sıçanı, 'six more weeks'" },
    { name: "Super Bowl Sunday", tr: "Super Bowl", date: nth(y, 2, 0, 2), lead: 45, size: "büyük", ideas: "'Game day', atıştırmalık/parti esprileri — NFL, takım, 'Super Bowl' adı YOK" },
    { name: "Valentine's Day", tr: "Sevgililer Günü", date: d(y, 2, 14), lead: 60, size: "büyük", ideas: "Kalpler, çift tişörtleri, öğretmen/hemşire sevgililer günü, Galentine's, anti-valentine mizah" },
    { name: "Presidents' Day", tr: "Başkanlar Günü", date: nth(y, 2, 1, 3), lead: 30, size: "niş", ideas: "Vintage Americana" },
    { name: "St. Patrick's Day", tr: "Aziz Patrick Günü", date: d(y, 3, 17), lead: 60, size: "büyük", ideas: "Yonca, 'lucky', İrlanda mizahı, öğretmen ve hemşire versiyonları" },
    { name: "Easter", tr: "Paskalya", date: easter(y), lead: 60, size: "büyük", ideas: "Tavşan, yumurta avı, çocuk ve aile setleri, Hristiyan temalı" },
    { name: "Earth Day", tr: "Dünya Günü", date: d(y, 4, 22), lead: 40, size: "orta", ideas: "Doğa, botanik, vintage ulusal park tarzı (park adı/logosu yok)" },
    { name: "Autism Awareness Month", tr: "Otizm Farkındalık Ayı", date: d(y, 4, 1), endDate: d(y, 4, 30), lead: 50, size: "orta", ideas: "Kabul, nöroçeşitlilik, öğretmen tişörtleri" },
    { name: "Cinco de Mayo", tr: "Cinco de Mayo", date: d(y, 5, 5), lead: 45, size: "orta", ideas: "Taco, fiesta, mizah (kültürel saygıya dikkat)" },
    { name: "Teacher Appreciation Week", tr: "Öğretmenler Haftası", date: nth(y, 5, 1, 1), endDate: addDays(nth(y, 5, 1, 1), 4), lead: 50, size: "büyük", ideas: "Öğretmen esprileri, okul ekibi grup tişörtleri" },
    { name: "Nurses Week", tr: "Hemşireler Haftası", date: d(y, 5, 6), endDate: d(y, 5, 12), lead: 50, size: "büyük", ideas: "Hemşire esprileri — kızıl haç/tıbbi haç YOK" },
    { name: "Mother's Day", tr: "Anneler Günü", date: nth(y, 5, 0, 2), lead: 60, size: "büyük", ideas: "Mama, anne-çocuk eşleşen tişörtler, isimli/kişiselleştirilebilir, büyükanne" },
    { name: "Graduation Season", tr: "Mezuniyet sezonu", date: d(y, 5, 10), endDate: d(y, 6, 15), lead: 60, size: "büyük", ideas: "'Class of', mezun ailesi tişörtleri (okul adı/logosu yok)" },
    { name: "Memorial Day", tr: "Anma Günü", date: last(y, 5, 1), lead: 45, size: "orta", ideas: "Amerikan bayrağı, saygı temalı tasarımlar" },
    { name: "Pride Month", tr: "Onur Ayı", date: d(y, 6, 1), endDate: d(y, 6, 30), lead: 60, size: "büyük", ideas: "Gökkuşağı, kapsayıcı mesajlar" },
    { name: "Father's Day", tr: "Babalar Günü", date: nth(y, 6, 0, 3), lead: 60, size: "büyük", ideas: "Baba esprileri, balıkçılık, ızgara, 'girl dad', dede" },
    { name: "Juneteenth", tr: "Juneteenth", date: d(y, 6, 19), lead: 45, size: "orta", ideas: "Özgürlük ve tarih temalı yazı tasarımları" },
    { name: "Fourth of July", tr: "Bağımsızlık Günü", date: d(y, 7, 4), lead: 60, size: "büyük", ideas: "Bayrak, Americana, vintage, aile ve köpek tişörtleri" },
    { name: "Back to School", tr: "Okula dönüş", date: d(y, 8, 1), endDate: d(y, 9, 5), lead: 60, size: "büyük", ideas: "Öğretmen, ilk gün, okul personeli, sınıf seviyesi tişörtleri" },
    { name: "Labor Day", tr: "Emek Günü", date: nth(y, 9, 1, 1), lead: 40, size: "orta", ideas: "Meslek tişörtleri, yaz sonu" },
    { name: "Fall / Halloween season", tr: "Sonbahar sezonu", date: d(y, 9, 1), endDate: d(y, 10, 31), lead: 75, size: "büyük", ideas: "Balkabağı, 'spooky season', kara kedi, cadı, iskelet, Comfort Colors sonbahar renkleri" },
    { name: "Breast Cancer Awareness Month", tr: "Meme Kanseri Farkındalık Ayı", date: d(y, 10, 1), endDate: d(y, 10, 31), lead: 60, size: "orta", ideas: "Pembe kurdele, destek ekibi grup tişörtleri" },
    { name: "Halloween", tr: "Cadılar Bayramı", date: d(y, 10, 31), lead: 75, size: "büyük", ideas: "Kostüm tişörtleri, öğretmen Halloween, aile grup kostümü" },
    { name: "Veterans Day", tr: "Gaziler Günü", date: d(y, 11, 11), lead: 45, size: "orta", ideas: "Gazi, asker ailesi (resmî amblem/logo yok)" },
    { name: "Thanksgiving", tr: "Şükran Günü", date: thanks, lead: 60, size: "büyük", ideas: "Hindi, 'thankful', aile yemeği eşleşen tişörtler, 'turkey trot'" },
    { name: "Black Friday / Cyber Monday", tr: "Black Friday", date: addDays(thanks, 1), endDate: addDays(thanks, 4), lead: 45, size: "büyük", ideas: "İndirim dönemi: en çok satanları öne çıkar, reklam bütçesi" },
    { name: "Hanukkah", tr: "Hanuka", date: HANUKKAH[y] ? d(y, HANUKKAH[y][0], HANUKKAH[y][1]) : d(y, 12, 10), lead: 60, size: "niş", ideas: "Menora, dreidel, aile tişörtleri" },
    { name: "Christmas", tr: "Noel", date: d(y, 12, 25), lead: 90, size: "büyük", ideas: "Noel aile pijamaları, çirkin kazak tişörtü, Noel köpeği/kedisi, öğretmen ve hemşire Noel, Grinch YOK" },
  ];
  return ev;
}

/** Bugünden itibaren `days` gün içinde olan ya da tasarım zamanı gelmiş etkinlikler */
export function upcomingEvents(today = new Date(), days = 150) {
  const y = today.getUTCFullYear();
  const start = d(y, today.getUTCMonth() + 1, today.getUTCDate());
  const horizon = addDays(start, days);
  return [...eventsFor(y), ...eventsFor(y + 1)]
    .filter((e) => (e.endDate ?? e.date) >= start && e.date <= horizon)
    .map((e) => {
      const daysLeft = Math.round((e.date.getTime() - start.getTime()) / 86400_000);
      const designBy = addDays(e.date, -e.lead);
      const status: "devam" | "geç" | "şimdi" | "yakında" | "erken" =
        daysLeft <= 0 ? "devam" : daysLeft <= e.lead * 0.5 ? "geç" : daysLeft <= e.lead ? "şimdi" : daysLeft <= e.lead + 21 ? "yakında" : "erken";
      return { ...e, daysLeft, designBy, status };
    })
    .sort((a, b) => a.date.getTime() - b.date.getTime());
}
