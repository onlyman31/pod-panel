// Mağaza analizi: tarayıcıda da çalışan saf hesaplar (puan, teşhis, kelime havuzu)
import { repeatedWords } from "./seo-score";

export type ListingRow = {
  listing_id: number;
  state: string;
  title: string;
  tags: string[];
  views: number;
  favorites: number;
  price: number | null;
  sku: string | null;
  image_url: string | null;
  url: string | null;
  etsy_created_at: string | null;
  /** Etsy'deki bitiş (yenileme) tarihi; otomatik yenileme kapalıyken 4 ay dolunca ilan düşer */
  ends_at?: string | null;
  /** son satıştan bu yana geçen gün (Etsy sipariş kayıtlarından); hiç satış yoksa null */
  last_sale_days?: number | null;
  /** Düzelt sayfasından yapılan son değişikliğin takibi */
  fix?: import("./fix-track").FixTrack | null;
};

/** Dönem rakamı eklenmiş satır (dönem verisi yoksa null) */
export type Stat = { visits: number; favorites: number; orders: number; revenue: number };
/** Dönem rakamı eklenmiş satır (dönem verisi yoksa null). st = Etsy İstatistik (köprü) dönem rakamı, all = tüm zamanlar */
export type Row = ListingRow & { age: number; pViews: number | null; pFavs: number | null; score: number; checks: Check[]; st: Stat | null; all: Stat | null };
/** goal: hedef açıklaması (ekranda küçük yazı); infoOnly: puanı etkilemez, sadece bilgi */
export type Check = { label: string; ok: boolean; info: string; goal?: string; infoOnly?: boolean };

/** Etsy API başlıkları HTML kodlu döner (&#39; &amp; &quot;): ekranda ve kayıtta düz metin olsun */
export const unEntity = (t: string) =>
  t
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

const DAY = 86_400_000;
export const ageDays = (iso: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / DAY)) : 0);

/** Başlık + etiket puanı (0–100) ve kontrol listesi — SahinKayaStudio SEO kartının kuralları */
export function scoreListing(l: Pick<ListingRow, "title" | "tags">): { score: number; checks: Check[] } {
  const t = l.title.trim();
  const low = t.toLowerCase();
  const rep = repeatedWords(t);
  const tags = l.tags ?? [];
  const multi = tags.filter((x) => x.trim().includes(" ")).length;
  const inTitle = tags.filter((x) => low.includes(x.toLowerCase())).length;
  const ccPos = low.indexOf("comfort colors");
  const words = low.match(/[a-z0-9']+/g) ?? [];
  const times = (w: string) => words.filter((x) => x === w).length;
  const checks: Check[] = [
    { label: "Başlık uzunluğu", ok: t.length >= 60 && t.length <= 140, info: `${t.length} karakter`, goal: "Hedef: 60–140 karakter" },
    {
      label: "Başlıkta tekrar eden kelime",
      ok: rep.length === 0,
      info: rep.length ? rep.map((w) => `"${w}" ${times(w)} kez`).join(", ") : "yok",
      goal: rep.length ? "Aynı kelime başlıkta bir kez geçmeli; fazlasını çıkar, yerine yeni bir arama kelimesi koy" : "Her kelime bir kez geçiyor",
    },
    { label: "13 etiketin hepsi dolu", ok: tags.length >= 13, info: `${tags.length}/13`, goal: "Hedef: 13/13" },
    { label: "Etiketler uzun kuyruk (2+ kelime)", ok: multi >= 10, info: `${multi}/${tags.length || 13}`, goal: "Hedef: en az 10 etiket 2+ kelime" },
    { label: "Etiketler başlıkta geçiyor", ok: inTitle >= 3, info: `${inTitle}/${tags.length || 13}`, goal: "Hedef: en az 3 etiket başlıkta aynen geçmeli" },
    {
      label: '"Comfort Colors" başa yakın',
      ok: ccPos >= 0 && ccPos <= 40,
      info: ccPos < 0 ? "başlıkta yok" : ccPos <= 40 ? "başta" : "sonda",
      goal: "Puanı etkilemez · Etsy: kelimenin yeri sıralamayı değiştirmez, sadece müşteri başta görür",
      infoOnly: true,
    },
  ];
  // Ağırlıklar; "Comfort Colors başa yakın" bilgi amaçlı (0). Toplam 90 → 100'e ölçeklenir.
  const w = [15, 20, 25, 15, 15, 0];
  const total = w.reduce((a, b) => a + b, 0);
  const score = Math.round((checks.reduce((s, c, i) => s + (c.ok ? w[i] : 0), 0) / total) * 100);
  return { score, checks };
}

/** Ölü ilan: hiç satışı yok ve Etsy API'ye göre hiç görüntülenme ve favori almamış */
export function isDead(r: Row) {
  // satış almış ilan asla ölü değildir; ilan başı ziyaret artık yok, Etsy API'nin görüntülenme + favorisine bakılır
  if ((r.all?.orders ?? 0) > 0) return false;
  return r.views === 0 && r.favorites === 0;
}

/** İlanın durumu: tabloda renkli etiket */
export function statusOf(r: Row): { label: string; tone: "warn" | "mid" | "ok" | "gray" } {
  if (r.state === "draft") return { label: "Taslak", tone: "gray" };
  if (r.age < 30) return { label: "Yeni", tone: "gray" };
  if (isDead(r)) return { label: "Ölü ilan", tone: "warn" };
  if (r.all && r.all.orders > 0) {
    // son 30 günde satış yoksa artık "satış yapıyor" değil: eskiden satmış, durmuş
    if (r.last_sale_days != null && r.last_sale_days > 30) return { label: "Satışı durdu", tone: "mid" };
    return { label: "Satış yapıyor", tone: "ok" };
  }
  if (r.favorites === 0) return { label: "Görünüyor, ilgi yok", tone: "mid" };
  if (r.score < 50) return { label: "Zayıf SEO", tone: "mid" };
  return { label: "Normal", tone: "ok" };
}

/** Durum etiketinin üstüne gelince çıkan açıklama: ne demek + ne yapmalı */
export function statusHelp(r: Row): { title: string; meaning: string; advice: string } {
  const st = statusOf(r);
  const v = r.all ? `${r.all.visits} ziyaret, ${r.all.favorites} favori, ${r.all.orders} sipariş (tüm zamanlar)` : `${r.views} görüntülenme, ${r.favorites} favori`;
  switch (st.label) {
    case "Ölü ilan":
      return { title: st.label, meaning: `${r.age} gündür yayında ama hiç satış, görüntülenme ve favori almamış. Etsy bu ilanı aramalarda neredeyse hiç göstermiyor.`, advice: "Başlık ve etiketleri eRank'te aranan kelimelerle yenile; kelime havuzundaki çalışan etiketleri ekle. Düzelmezse ilanı yenile ya da kaldır." };
    case "Görünüyor, ilgi yok":
      return { title: st.label, meaning: `Aramalarda görünüyor ama kimse favoriye eklememiş (${v}). Müşteri görüyor, tıklamıyor ya da beğenmiyor.`, advice: "Büyük ihtimalle kapak mockup'ı: katlı Ivory ya da manken mockup'ı dene, tasarım küçük görsellerde okunuyor mu bak. Fiyatı benzerleriyle karşılaştır." };
    case "Zayıf SEO":
      return { title: st.label, meaning: `Başlık/etiket puanı düşük (${r.score}/100). Etsy ilanı doğru aramalarla eşleştiremiyor.`, advice: "Düzelt sayfasında başlıktaki tekrarları çıkar, 13 etiketi uzun kuyruk kelimelerle doldur, ana kelimeyi başa al." };
    case "Satışı durdu":
      return { title: st.label, meaning: `Eskiden satış yapmış (toplam ${r.all?.orders ?? 0} satış) ama son satış ${r.last_sale_days} gün önce; son 30 günde hiç satmadı.`, advice: "Sezonu geçmiş olabilir; değilse fiyatı, kapak görselini ve etiketleri rakiplerle karşılaştır. Ana görseline dokunmadan önce düşün: bir zamanlar satan görsel bu." };
    case "Satış yapıyor":
      return { title: st.label, meaning: `Bu ilan son 30 günde satış yaptı (${v}${r.last_sale_days != null ? ` · son satış ${r.last_sale_days === 0 ? "bugün" : `${r.last_sale_days} gün önce`}` : ""}).`, advice: "Kazanan ilan: ana görseline dokunma. Aynı tasarımın başka renk/ürün çeşitlerini ve benzerlerini çıkar." };
    case "Taslak":
      return { title: st.label, meaning: "Henüz yayında değil.", advice: "Mockup ve SEO hazırsa yayınla." };
    case "Yeni":
      return { title: st.label, meaning: `${r.age} günlük yeni ilan; karar vermek için erken.`, advice: "En az 30 gün bekle, sonra rakamlarına bak." };
    default:
      return { title: st.label, meaning: `Belirgin bir sorun yok (${v}).`, advice: "Favori alıyor; satışa çevirmek için fiyatı, kargo süresini ve kapak görselini kontrol et." };
  }
}

/** Neden çalışmıyor? + düzeltme fikirleri (kurallarla, para harcamadan) */
export function diagnose(r: Row, swaps: SwapForListing[]): { why: string[]; fix: string[] } {
  const why: string[] = [];
  const fix: string[] = [];
  if (r.state === "active" && r.age >= 30 && isDead(r)) {
    why.push(`${r.age} gündür yayında ama aramada hiç görüntülenmemiş → Etsy bu ilanı hiçbir aramada göstermiyor.`);
    fix.push("Başlığı ve etiketleri gerçekten aranan kelimelerle yenile (eRank ile doğrulanarak).");
  } else if (r.views > 0 && r.favorites === 0 && r.age >= 30) {
    why.push(`${r.views} kez görüntülenmiş ama hiç favori almamış → görünüyor, ilgi çekmiyor.`);
    fix.push("Kapak görselini dene: en çok satan ilanlarındaki gibi katlı Ivory mockup.");
  }
  for (const c of r.checks) if (!c.ok && !c.infoOnly) why.push(`${c.label}: ${c.info}.`);
  if (r.tags.length < 13) fix.push(`${13 - r.tags.length} boş etiket yerini doldur.`);
  if (r.checks[1] && !r.checks[1].ok) fix.push("Başlıkta tekrar eden kelimeyi çıkar, yerine yeni bir arama kelimesi koy.");
  if (swaps.length) fix.push(`Kelime havuzundan ${swaps.length} değişiklik önerisi var (Etiketler sekmesi).`);
  return { why, fix };
}

/* ---------------- Kelime havuzu ---------------- */

export type TagStat = { tag: string; n: number; views: number; favs: number; avgViews: number; avgFavs: number; kind: "good" | "bad" | "idle" };
export type SwapForListing = { weak: string; strong: string };
export type SwapGroup = { weak: string; strong: string; listings: number[]; strongStat: TagStat; weakStat: TagStat };

const norm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, " ");
const STOP = new Set(["shirt", "shirts", "tee", "tees", "tshirt", "tshirts", "t-shirt", "gift", "gifts", "for", "and", "the", "comfort", "colors", "colours", "women", "men", "unisex", "top"]);
const keyWords = (tag: string) => norm(tag).split(/[\s-]+/).filter((w) => w.length > 2 && !STOP.has(w));

/** Etiket başına performans: o etiketi kullanan 30+ günlük aktif ilanların ortalaması.
 *  Şimdilik görüntülenme ve favoriye göre; Etsy arama verisi gelince kesinleşir. */
export function tagPool(rows: Row[]): Map<string, TagStat> {
  const acc = new Map<string, { n: number; views: number; favs: number }>();
  for (const r of rows) {
    if (r.state !== "active" || r.age < 30) continue;
    const v = r.pViews ?? r.views;
    const f = r.pFavs ?? r.favorites;
    for (const raw of r.tags) {
      const t = norm(raw);
      const a = acc.get(t) ?? { n: 0, views: 0, favs: 0 };
      a.n++;
      a.views += v;
      a.favs += f;
      acc.set(t, a);
    }
  }
  // eşik: mağaza ortalamasının üstü "çalışan", hiç favori/görüntülenme getirmeyen ve 3+ ilanda olan "çalışmayan"
  const all = [...acc.values()];
  const tot = all.reduce((s, a) => ({ v: s.v + a.views, n: s.n + a.n }), { v: 0, n: 0 });
  const avgShop = tot.n ? tot.v / tot.n : 0;
  const out = new Map<string, TagStat>();
  for (const [tag, a] of acc) {
    const avgViews = a.views / a.n;
    const avgFavs = a.favs / a.n;
    let kind: TagStat["kind"] = "idle";
    if (a.n >= 2 && a.favs > 0 && avgViews >= avgShop * 1.2) kind = "good";
    else if (a.n >= 3 && a.favs === 0 && avgViews < Math.max(1, avgShop * 0.25)) kind = "bad";
    out.set(tag, { tag, n: a.n, views: a.views, favs: a.favs, avgViews, avgFavs, kind });
  }
  return out;
}

/** Çalışan kelime, ilanı anlatıyor (anahtar kelimeleri başlıkta/etiketlerde geçiyor) ama ilanda yok →
 *  ilandaki en zayıf (çalışmayan) etiketin yerine öner */
export function swapSuggestions(rows: Row[], pool: Map<string, TagStat>, maxStrong = 300): { byListing: Map<number, SwapForListing[]>; groups: SwapGroup[] } {
  // hız: güçlü etiketlerin kelimeleri bir kez hesaplanır (2.000+ ilan × 300 etiket döngüsünde tekrar bölünmesin)
  const strong = [...pool.values()]
    .filter((t) => t.kind === "good" && keyWords(t.tag).length > 0)
    .sort((a, b) => b.avgViews - a.avgViews)
    .slice(0, maxStrong)
    .map((t) => ({ tag: t.tag, kw: keyWords(t.tag), padded: " " + t.tag + " " }));
  const byListing = new Map<number, SwapForListing[]>();
  const groups = new Map<string, SwapGroup>();
  for (const r of rows) {
    if (r.state !== "active" && r.state !== "draft") continue;
    const mine = new Set(r.tags.map(norm));
    const weak = r.tags.map(norm).filter((t) => pool.get(t)?.kind === "bad").sort((a, b) => (pool.get(a)?.avgViews ?? 0) - (pool.get(b)?.avgViews ?? 0));
    if (!weak.length) continue;
    const text = " " + norm(r.title + " " + r.tags.join(" ")) + " ";
    const used = new Set<string>();
    const picks: SwapForListing[] = [];
    const has = (hay: string, w: string) => hay.includes(" " + w + " ") || hay.includes(" " + w + "s ") || (w.endsWith("s") && hay.includes(" " + w.slice(0, -1) + " "));
    for (const wk of weak) {
      if (picks.length >= 3) break;
      // Ercan: konu kelimesi asla kaybolmaz — zayıf etiketin konu kelimeleri (bunny, cow…) yeni etikette de olmalı
      const topic = keyWords(wk);
      for (const s of strong) {
        if (mine.has(s.tag) || used.has(s.tag)) continue;
        // tam kelime eşleşmesi ("cow" kelimesi "coworker" içinde sayılmaz); çoğul eki serbest
        if (!topic.every((w) => has(s.padded, w))) continue;
        if (!s.kw.every((w) => has(text, w))) continue;
        used.add(s.tag);
        picks.push({ weak: wk, strong: s.tag });
        break;
      }
    }
    if (!picks.length) continue;
    byListing.set(r.listing_id, picks);
    for (const p of picks) {
      const k = p.weak + "→" + p.strong;
      const g = groups.get(k) ?? { weak: p.weak, strong: p.strong, listings: [], strongStat: pool.get(p.strong)!, weakStat: pool.get(p.weak)! };
      g.listings.push(r.listing_id);
      groups.set(k, g);
    }
  }
  return { byListing, groups: [...groups.values()].sort((a, b) => b.listings.length - a.listings.length) };
}

/** Excel'de doğru açılan CSV (Türkçe Excel: noktalı virgül + UTF-8 BOM) */
export function toCsv(head: string[], rows: (string | number | null)[][]) {
  const esc = (v: string | number | null) => {
    const s = v == null ? "" : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + [head, ...rows].map((r) => r.map(esc).join(";")).join("\r\n");
}

/** 4 aylık süre bitimine kalan gün (bitiş tarihi bilinmiyorsa null) */
export const daysLeft = (iso: string | null | undefined) => (iso ? Math.ceil((new Date(iso).getTime() - Date.now()) / DAY) : null);
