/** Rakip mağaza (eRank "Shop listings" CSV) yardımcıları */
export type RakipRow = { listing_id: number; shop: string; title: string; tags: string[]; views: number; favorites: number; est_sales: number; daily_views: number; age_days: number | null; price: number | null };

/** Tırnaklı alanları doğru bölen küçük CSV okuyucu */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); cur = "";
      if (row.some((x) => x.trim())) out.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim())) out.push(row);
  return out;
}

const num = (s: string | undefined) => Number(String(s ?? "").replace(/[^\d.]/g, "")) || 0;

/** Tişört ilanı mı: başlıkta shirt/tee geçmeli; sweatshirt, hoodie, kupa, kılıf, poster vb. değil */
const NOT_TEE = /\b(sweat ?shirts?|hoodies?|crewnecks?|sweaters?|jackets?|fleece|mugs?|tumblers?|cups?|cases?|phone|posters?|prints?|canvas|stickers?|ornaments?|blankets?|pillows?|totes?|bags?|hats?|caps?|beanies?|onesies?|bodysuits?|socks|aprons?|candles?|signs?|decor|necklaces?|earrings?|bracelets?|keychains?|magnets?|cards?)\b/i;
const TEE = /\b(t-?shirts?|t shirts?|tshirts?|shirts?|tees?)\b/i;
/** Ana ürün başlığın ilk parçasından anlaşılır ("Loon Shirt, … Sweater" → tişört; "Loon Sweatshirt, … Tee" → değil) */
export const isTee = (title: string) => {
  const first = title.split(/[,:|–-]\s/)[0];
  const clean = (x: string) => x.replace(/\bt-?shirts?\b|\bt shirts?\b/gi, " tee ");
  if (NOT_TEE.test(clean(first))) return false;
  if (TEE.test(first)) return true;
  return TEE.test(title) && !NOT_TEE.test(clean(title));
};

/** eRank CSV → satırlar. Sütun adlarına göre okur (sıra değişse de çalışır). */
export function rakipFromCsv(text: string, shop: string): { rows: RakipRow[]; skipped?: number; error?: string } {
  const t = parseCsv(text.replace(/^\uFEFF/, ""));
  if (t.length < 2) return { rows: [], error: "Dosyada satır yok." };
  const h = t[0].map((x) => x.trim().toUpperCase());
  const col = (...names: string[]) => h.findIndex((x) => names.includes(x));
  const iT = col("LISTING", "TITLE"), iTags = col("TAGS"), iId = col("LISTING ID"), iV = col("TOTAL VIEWS", "VIEWS"), iF = col("FAVORITES"), iS = col("EST. SALES", "EST SALES", "SALES"), iP = col("PRICE"), iA = col("LISTING AGE", "AGE"), iD = col("DAILY VIEWS");
  if (iT < 0 || iTags < 0 || iId < 0) return { rows: [], error: "Bu dosya eRank mağaza ilan listesine benzemiyor (LISTING, TAGS, LISTING ID sütunları yok)." };
  const rows: RakipRow[] = [];
  const seen = new Set<number>();
  let skipped = 0;
  for (const r of t.slice(1)) {
    const id = num(r[iId]);
    if (!id || seen.has(id)) continue; // aynı ilan iki kez geldiyse bir kez sayılır
    seen.add(id);
    // sadece tişört ilanları: sweatshirt, kupa, kılıf, çanta vb. alınmaz
    if (!isTee(r[iT] ?? "")) { skipped++; continue; }
    rows.push({
      listing_id: id,
      shop,
      title: (r[iT] ?? "").trim().slice(0, 300),
      tags: [...new Set((r[iTags] ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean))].slice(0, 13),
      views: num(r[iV]),
      favorites: num(r[iF]),
      est_sales: num(r[iS]),
      daily_views: num(r[iD]),
      age_days: iA >= 0 ? num(r[iA]) || null : null,
      price: iP >= 0 ? num(r[iP]) || null : null,
    });
  }
  return { rows, skipped };
}

/** Mağaza aktif mi: son 30 gün satışı girildiyse en az 30; girilmediyse en az bir ilanı günde 5+ görüntüleniyor olmalı.
 *  Satışı durmuş mağaza (ör. 30 günde 0 satış) kalıba ve kelime sırasına katılmaz. */
export const SHOP_MIN_SALES30 = 30;
export const shopActive = (sales30: number | null, rows: Pick<RakipRow, "daily_views">[]) => (sales30 != null ? sales30 >= SHOP_MIN_SALES30 : rows.some((r) => r.daily_views >= 5));

/** Kazanan ilan: satışı olan ya da günde 10+ görüntülenen */
export const isWinner = (r: Pick<RakipRow, "est_sales" | "daily_views">) => r.est_sales >= 10 || r.daily_views >= 10;

/** Kazananların başlık kalıbı özeti */
export function titlePattern(rows: RakipRow[]) {
  const w = rows.filter(isWinner);
  if (!w.length) return null;
  const len = Math.round(w.reduce((s, r) => s + r.title.length, 0) / w.length);
  let ccStart = 0, ccEnd = 0, ccNone = 0;
  const firstEnd: Record<string, number> = {};
  const words: Record<string, number> = {};
  for (const r of w) {
    const t = r.title.toLowerCase();
    const i = t.indexOf("comfort colors");
    if (i < 0) ccNone++; else if (i < 25) ccStart++; else ccEnd++;
    const fe = (r.title.split(",")[0].trim().split(/\s+/).pop() ?? "").toLowerCase();
    firstEnd[fe] = (firstEnd[fe] ?? 0) + 1;
    for (const x of new Set(t.split(/[^a-z']+/).filter((x) => x.length > 3))) words[x] = (words[x] ?? 0) + 1;
  }
  const top = (m: Record<string, number>, n: number) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n);
  return { winners: w.length, len, ccStart, ccEnd, ccNone, firstEnd: top(firstEnd, 3), words: top(words, 12).filter(([k]) => !["comfort", "colors"].includes(k)) };
}

/** Bütün mağazaların kazananları tek havuzda: bir kalıp en az 2 mağazada çoğunluksa "güçlü" */
export function poolPattern(rows: RakipRow[]) {
  const by: Record<string, RakipRow[]> = {};
  for (const r of rows.filter(isWinner)) (by[r.shop] ??= []).push(r);
  const shops = Object.entries(by).filter(([, rs]) => rs.length >= 3).map(([shop, rs]) => ({ shop, p: titlePattern(rs)! }));
  const ccEndShops = shops.filter((x) => x.p.ccEnd > x.p.ccStart + x.p.ccNone).map((x) => x.shop);
  const ccStartShops = shops.filter((x) => x.p.ccStart > x.p.ccEnd + x.p.ccNone).map((x) => x.shop);
  const lens = shops.map((x) => x.p.len).sort((a, b) => a - b);
  return {
    shops: shops.map((x) => ({ shop: x.shop, winners: x.p.winners, len: x.p.len, ccStart: x.p.ccStart, ccEnd: x.p.ccEnd, ccNone: x.p.ccNone })),
    ccEndShops,
    ccStartShops,
    /** Comfort Colors'ı sona koymak: en az 2 mağazada çoğunluk ve başa koyanlardan fazla */
    ccEnd: ccEndShops.length >= 2 && ccEndShops.length > ccStartShops.length,
    medianLen: lens.length ? lens[Math.floor(lens.length / 2)] : null,
  };
}
export type PoolPattern = ReturnType<typeof poolPattern>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadPoolPattern(supabase: any): Promise<PoolPattern> {
  const { data } = await supabase.from("rakip_listings").select("listing_id, shop, title, tags, views, favorites, est_sales, daily_views, age_days, price").or("est_sales.gte.10,daily_views.gte.10").limit(5000);
  const { data: passive } = await supabase.from("rakip_shops").select("shop").eq("active", false);
  const off = new Set(((passive ?? []) as { shop: string }[]).map((x) => x.shop));
  return poolPattern(((data ?? []) as RakipRow[]).filter((r) => !off.has(r.shop)));
}
