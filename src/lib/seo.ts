import { askJson } from "@/lib/openai";
import { ipCheck, type IpTerm } from "@/lib/trend-analysis";

/** Etiket kuralları (Ercan'ın kuralı): eRank'te en az 20 aylık arama, en fazla 20 karakter, en az 2 kelime */
export const TAG_MIN_SEARCHES = 20;
export const TAG_MAX_CHARS = 20;
export const MAX_TAGS = 13;

const EXTRA_BANNED = ["most likely to", "road trip", "bill murray", "back to the future", "punxsutawney phil"];

export type BankRow = { keyword: string; avg_searches: number; competition: number | null; chars: number };
export type SeoTag = { k: string; searches: number; competition: number | null };
export type SeoResult = {
  status: "ready" | "waiting" | "error";
  seeds: string[];
  words?: string[];
  title?: string;
  tags?: SeoTag[];
  description?: string;
  intro?: string;
  notes?: string[];
  pool?: number;
  /** 13'e tamamlamak için eRank'e eklenen ek aramalar */
  extraSeeds?: string[];
  partial?: boolean;
  error?: string;
  generatedAt?: string;
};

export const DEFAULT_TEMPLATE = `{INTRO}

★ PRODUCT DETAILS ★
• Comfort Colors 1717 garment-dyed heavyweight t-shirt
• 100% ring-spun US cotton, soft-washed, relaxed fit
• Printed with eco-friendly water-based inks (DTG)

★ SIZING ★
• Unisex sizing — size up for an oversized look
• Please check the size chart in the photos before ordering

★ CARE ★
• Machine wash cold, inside out, with like colors
• Tumble dry low or hang dry; do not iron the print

★ SHIPPING ★
• Made to order just for you and shipped from the USA`;

export const normKw = (s: string) => s.toLowerCase().replace(/[^a-z0-9' &-]+/g, " ").replace(/\s+/g, " ").trim();

export function isBlocked(text: string, custom: IpTerm[]) {
  const t = normKw(text);
  if (EXTRA_BANNED.some((b) => t.includes(b))) return true;
  return ipCheck(t, custom, true).red.length > 0;
}

/** Tasarım konusundan eRank'te aranacak 3-4 tohum kelime + tasarımı anlatan İngilizce kelimeler */
export async function seedKeywords(concept: string, productLabel: string, custom: IpTerm[]): Promise<{ seeds: string[]; words: string[] }> {
  const r = await askJson<{ seeds: string[]; design_words: string[] }>({
    system:
      "You are an Etsy SEO expert for a US print-on-demand shop that sells only Comfort Colors t-shirts. The design brief may be in Turkish. Return (1) seeds: 3 or 4 short Etsy search phrases (2-4 words, lowercase, English) that real US shoppers type to find exactly this kind of shirt — main theme + 'shirt', each a different angle (occasion, humor/style, main subject, recipient); prefer phrases specific to THIS design over generic ones; (2) design_words: 4-8 lowercase English words or 2-word phrases that describe what is actually drawn or written on this design (subject, objects, text theme, style), e.g. 'love letter', 'envelope', 'hearts', 'low key', 'weird'. Never use brand, team, celebrity, character, movie, song names or any trademark.",
    user: JSON.stringify({ product: productLabel, design_brief: concept }),
    schemaName: "seeds",
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["seeds", "design_words"],
      properties: { seeds: { type: "array", items: { type: "string" } }, design_words: { type: "array", items: { type: "string" } } },
    },
    timeoutMs: 60000,
  });
  const seeds: string[] = [];
  for (const x of r.seeds ?? []) {
    const n = normKw(x);
    if (n.split(" ").length >= 2 && n.length <= 60 && !isBlocked(n, custom) && !seeds.includes(n)) seeds.push(n);
  }
  const words = [...new Set((r.design_words ?? []).map(normKw).filter((w) => w.length >= 3 && !isBlocked(w, custom)))].slice(0, 10);
  return { seeds: seeds.slice(0, 4), words };
}

/** Bu ürüne (Comfort Colors 1717 kısa kol tişört) ait olmayan etiketler */
const NOT_THIS_PRODUCT = /\b(hoodie|hoodies|sweatshirt|sweatshirts|crewneck|long sleeve|6014|1566|tank|tote|mug|onesie|bodysuit|hat|socks)\b/;
/** Genel ama doğru ürün etiketleri */
const PRODUCT_TAG = /\b(comfort colors|garment dyed|oversized tee|oversized shirt|graphic tee)\b/;

/** Genel (her ilanda olan) kelimeler: alakayı bunlar belirlemez */
const GENERIC = new Set(
  "shirt shirts tee tees tshirt t-shirt t graphic comfort colors color colored gift gifts for her him women woman men man mom dad funny cute vintage retro aesthetic trendy oversized unisex top tops png svg design designs day the a and of with to in on my you me".split(" "),
);

/** Kelime tasarıma özel mi? (tasarım kelimelerinden / tohumların özel kelimelerinden biri geçiyorsa) */
export function relevance(keyword: string, words: string[], seeds: string[]) {
  const kw = " " + keyword + " ";
  let score = 0;
  for (const w of words) if (kw.includes(" " + w + " ")) score += w.includes(" ") ? 3 : 2;
  const seedWords = new Set(seeds.flatMap((x) => x.split(" ")).filter((w) => !GENERIC.has(w) && w.length > 2));
  for (const w of keyword.split(" ")) if (seedWords.has(w)) score += 1;
  return score;
}

/** Yapay zekâ çıktısını temizler: Latin harfleri ve normal noktalama dışında bir şey görürse orada keser */
export function cleanText(t: string) {
  const m = t.replace(/\s+/g, " ").match(/^[A-Za-z0-9\s.,!?'’"“”&()\-–—:;/%$#+*]+/);
  return (m ? m[0] : "").trim().replace(/[\s,;:–—-]+$/, "");
}

/** Yakın tekrar etiketleri yakalamak için anlam anahtarı (çoğul eki, "day", tee/tshirt farkı yok sayılır) */
export function dupKey(k: string) {
  const stop = new Set(["day", "the", "a", "for", "and", "of", "t"]);
  return [
    ...new Set(
      k
        .split(" ")
        .map((w) => (w === "tee" || w === "tees" || w === "tshirt" || w === "t-shirt" || w === "shirts" ? "shirt" : w))
        .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
        .filter((w) => !stop.has(w)),
    ),
  ]
    .sort()
    .join(" ");
}

/** Banktaki doğrulanmış kelimelerden başlık, etiket ve açıklama yazar; etiketleri sunucuda tekrar denetler */
export async function writeSeo(opts: {
  concept: string;
  productLabel: string;
  pool: BankRow[];
  words: string[];
  seeds: string[];
  usedLeads: string[];
  custom: IpTerm[];
}): Promise<{ title: string; tags: SeoTag[]; intro: string; notes: string[] }> {
  const notes: string[] = [];
  const ok = opts.pool.filter((r) => r.avg_searches >= TAG_MIN_SEARCHES && !isBlocked(r.keyword, opts.custom));
  const scored = ok.map((r) => ({ r, rel: relevance(r.keyword, opts.words, opts.seeds) }));
  const tagOk = (r: BankRow) => r.keyword.length <= TAG_MAX_CHARS && r.keyword.includes(" ") && !/\b(png|svg|sticker|mug|download|digital|printable|clipart|mockup|cricut|sublimation|decal)\b/.test(r.keyword);
  // Rekabete göre: aynı aramada daha az rakip daha iyi
  const value = (r: BankRow) => r.avg_searches / Math.sqrt(Math.max(1, r.competition ?? 50000));
  const specific = scored.filter((x) => x.rel > 0 && tagOk(x.r)).sort((a, b) => b.rel - a.rel || value(b.r) - value(a.r)).map((x) => x.r);
  const broad = scored.filter((x) => x.rel === 0 && tagOk(x.r)).sort((a, b) => value(b.r) - value(a.r)).map((x) => x.r);
  const titleKw = [...scored.filter((x) => x.rel > 0).sort((a, b) => b.rel - a.rel || value(b.r) - value(a.r)), ...scored.filter((x) => x.rel === 0)]
    .slice(0, 120)
    .map((x) => x.r);
  const fmt = (r: BankRow) => `${r.keyword} | searches ${r.avg_searches} | competition ${r.competition ?? "?"}`;
  const tagPool = [...specific, ...broad];

  const r = await askJson<{ title: string; tags: string[]; intro: string }>({
    system: `You write Etsy SEO for a US shop selling Comfort Colors t-shirts. Use ONLY the verified eRank keywords given for tags; never invent tag keywords.
TAGS: up to 20 tags in priority order (best first), copied EXACTLY (character-for-character) from the candidate lists. Fill most tags from SPECIFIC_CANDIDATES (they match what is on this design). From BROAD_CANDIDATES use AT MOST 2, and only product tags like "comfort colors shirt" — never unrelated hobbies, zodiac, holidays, movies, celebrities or other products (hoodie, sweatshirt). Order: product-specific first, then design style/theme, then gift/recipient tags. Prefer high searches with LOW competition. Avoid near-duplicates (e.g. "valentine shirt", "valentines shirt", "valentines day shirt", "valentines day tee" count as the same tag; pick only the best one) — vary the meaning across tags. Every tag must be TRUE for this exact design and its buyer (adults buying a Comfort Colors tee): never pick a tag naming an audience, age group, occupation, place, pet breed, relationship or quoted phrase that the design does not show or clearly target (e.g. classroom, preschool, kids, toddler, teacher, nurse, girlfriend, boyfriend, dog mom, a breed, "i love my ...") unless the brief clearly targets it. Never pick png/svg/sticker/mug/digital-download tags. Return 13 or more tags whenever the candidates allow it; only skip a candidate if it is false for this design.
TITLE: EXACTLY 13 or 14 words (count them), max 140 characters. Start with the most specific phrase that describes THIS design (from TITLE_KEYWORDS, or the design's own theme words: ${JSON.stringify(opts.words)}), then add relevant searched phrases. Include "Comfort Colors" within the first 6 words. The title must NOT start with any of these openings already used by other listings: ${JSON.stringify(opts.usedLeads)}. Natural and readable, no keyword spam, no word more than twice, phrases separated by commas only.
INTRO: 2-3 friendly English sentences for the top of the description, describing the design and who it is a gift for. No price, no shipping promises.
Never use brand, team, celebrity, character, movie, song names or trademarks, the phrases "Most Likely To" or "Road Trip".`,
    user: JSON.stringify({
      product: opts.productLabel,
      design_brief: opts.concept,
      design_words: opts.words,
      SPECIFIC_CANDIDATES: specific.slice(0, 100).map(fmt),
      BROAD_CANDIDATES: broad.slice(0, 40).map(fmt),
      TITLE_KEYWORDS: titleKw.map(fmt),
    }),
    schemaName: "seo",
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["title", "tags", "intro"],
      properties: { title: { type: "string" }, tags: { type: "array", items: { type: "string" } }, intro: { type: "string" } },
    },
    timeoutMs: 90000,
  });

  const byKw = new Map(tagPool.map((x) => [x.keyword, x]));
  const specSet = new Set(specific.map((x) => x.keyword));
  const tags: SeoTag[] = [];
  const keys = new Set<string>();
  let broadUsed = 0;
  for (const t of r.tags ?? []) {
    const row = byKw.get(normKw(t));
    if (!row) {
      notes.push(`"${t}" eRank verisi olmadığı için çıkarıldı`);
      continue;
    }
    const key = dupKey(row.keyword);
    if (keys.has(key)) continue; // aynı anlamda etiket zaten var
    const isBroad = !specSet.has(row.keyword);
    if (isBroad && broadUsed >= 3) continue;
    if (NOT_THIS_PRODUCT.test(row.keyword) || (isBroad && !PRODUCT_TAG.test(row.keyword))) continue;
    keys.add(key);
    if (isBroad) broadUsed++;
    tags.push({ k: row.keyword, searches: row.avg_searches, competition: row.competition });
    if (tags.length >= MAX_TAGS) break;
  }
  // 13'e tamamla: yapay zekâ az seçtiyse, aynı doğrulanmış listeden en değerlileri sırayla eklenir
  const brief = (opts.concept + " " + opts.words.join(" ") + " " + opts.seeds.join(" ")).toLowerCase();
  const AUDIENCE = /\b(kids?|toddlers?|baby|babies|youth|boys?|girls?|preschool|classroom|teachers?|nurses?|girlfriend|boyfriend|wife|husband|grandma|grandpa|nana|dog mom|cat mom|mama|papa)\b/;
  const fits = (k: string) => {
    const m = k.match(AUDIENCE);
    return !m || brief.includes(m[0]);
  };
  const addTag = (row: BankRow, isBroad: boolean) => {
    if (tags.length >= MAX_TAGS || tags.some((t) => t.k === row.keyword) || !fits(row.keyword)) return;
    const key = dupKey(row.keyword);
    if (keys.has(key)) return;
    keys.add(key);
    if (isBroad) broadUsed++;
    tags.push({ k: row.keyword, searches: row.avg_searches, competition: row.competition });
  };
  // Doldurma SADECE tasarıma özel (ilgili) kelimelerden yapılır; genel kelimelerden sadece bu tişörtün ürün etiketleri
  // doldururken sadece tasarımda geçen kelimeyi içerenler (güçlü ilgi)
  const strong = scored.filter((x) => x.rel >= 2 && tagOk(x.r)).sort((a, b) => b.rel - a.rel || value(b.r) - value(a.r)).map((x) => x.r);
  for (const row of strong) if (!NOT_THIS_PRODUCT.test(row.keyword)) addTag(row, false);
  // ürün etiketlerinden en fazla 2 (comfort colors shirt, comfort colors 1717 gibi)
  for (const row of broad) if (broadUsed < 2 && PRODUCT_TAG.test(row.keyword) && !NOT_THIS_PRODUCT.test(row.keyword)) addTag(row, true);

  let title = cleanText(r.title ?? "").slice(0, 140);
  const wc = title.split(/\s+/).filter(Boolean).length;
  if (title && (wc < 12 || wc > 15)) {
    // Kelime sayısı tutmadıysa bir kez düzelttir
    const fix = await askJson<{ title: string }>({
      system: `Rewrite this Etsy title to EXACTLY 13 or 14 words (max 140 characters), keeping the same keywords and order as much as possible, "Comfort Colors" within the first 6 words, commas only. Return only the title.`,
      user: title,
      schemaName: "title",
      schema: { type: "object", additionalProperties: false, required: ["title"], properties: { title: { type: "string" } } },
      timeoutMs: 45000,
    }).catch(() => null);
    const t2 = cleanText(fix?.title ?? "");
    const wc2 = t2.split(/\s+/).filter(Boolean).length;
    if (t2 && wc2 >= 12 && wc2 <= 15) title = t2.slice(0, 140);
    else notes.push(`Başlık ${wc} kelime oldu; 13-14 olmalı, "Yeniden yaz" ile tekrar dene.`);
  }
  if (isBlocked(title, opts.custom)) {
    notes.push("Başlıkta telif riskli kelime vardı; yeniden yazdır.");
    title = "";
  }
  if (title && !/comfort colors/i.test(title.split(" ").slice(0, 7).join(" "))) notes.push("Başlıkta 'Comfort Colors' başa yakın değil.");
  if (tags.length < MAX_TAGS) notes.push(`Şimdilik ${tags.length} doğrulanmış etiket var; eksikler için eRank'te ek arama yapılıyor.`);
  return { title, tags, intro: cleanText(r.intro ?? ""), notes };
}
