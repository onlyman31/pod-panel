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
  print?: string;
  materials?: string[];
  partial?: boolean;
  error?: string;
  generatedAt?: string;
};

export const DEFAULT_TEMPLATE = `{INTRO}

PRINT: {PRINT} The same design is printed on every shirt color shown.

CHOOSE YOUR STYLE
Short sleeve: Comfort Colors 1717, adult unisex with a relaxed fit. Sizes S, M, L, XL, 2XL, 3XL and 4XL.
Long sleeve: Comfort Colors 6014, adult unisex with ribbed cuffs. Sizes S, M, L, XL, 2XL and 3XL.
Both styles are garment-dyed, 100% ring-spun cotton, 6.1 oz/yd². Select the style and size together in the Size menu, then choose your color.

SIZE & FIT
Measurements below are in inches. Width is measured across the garment laid flat, not around the body. Compare with a shirt you own. Garment measurements can vary slightly.

1717 SHORT SLEEVE — width x length
S: 18.25 x 26.6
M: 20.25 x 28
L: 22 x 29.4
XL: 24 x 30.75
2XL: 26 x 31.6
3XL: 27.75 x 32.5
4XL: 29.75 x 33.5

6014 LONG SLEEVE — width x length
S: 18.25 x 26.625
M: 20.25 x 28
L: 22 x 29.375
XL: 24 x 30.75
2XL: 26 x 31.625
3XL: 27.75 x 32.5

DESIGN & COLOR
One adult shirt with the front design shown. This design is not personalized. Garment-dyed shades and screen displays may vary slightly; select from the colors offered in the listing.

HOW TO ORDER & PRICE
1. Choose your style and size in the Size menu.
2. Select your color.
3. Review your selection and its price before adding to cart.
Prices vary by style, size and color. The starting price applies to the lowest-priced available combination. Etsy shows shipping and any applicable taxes for your destination.

MADE TO ORDER
Printed and fulfilled by our production partner, Podbul, in Farmingdale, New York. Standard production is usually 1–3 business days; busy periods may take longer. Production time is separate from shipping time. Check Etsy’s estimated delivery dates for your address.

CARE
Turn inside out. Machine wash cold and tumble dry low. Do not bleach, dry clean or iron directly on the print.

AI DISCLOSURE
Artificial intelligence tools were used as part of the creative process for this design. The seller directed the concept and reviewed, refined, and prepared the final artwork.

More designs from our shop:
https://www.etsy.com/shop/SahinKayaStudio`;

/** Etsy "Malzemeler" alanı (her ilanda aynı) */
export const MATERIALS = ["Comfort Colors 1717", "Comfort Colors 6014", "100% ring-spun cotton", "Garment-dyed cotton", "Water-based ink"];

const TITLE_STOP = new Set(["and", "for", "the", "a", "an", "of", "with", "in", "on", "to", "&"]);
/** Başlıkta birden fazla geçen kelimeler (küçük bağlaçlar hariç) */
export function repeatedWords(title: string) {
  const seen = new Map<string, number>();
  for (const w of title.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter(Boolean)) {
    if (TITLE_STOP.has(w)) continue;
    seen.set(w, (seen.get(w) ?? 0) + 1);
  }
  return [...seen].filter(([, n]) => n > 1).map(([w]) => w);
}

/** Açıklamada etiketlerden kaçı geçiyor */
export function tagsInText(text: string, tags: string[]) {
  const t = " " + normKw(text) + " ";
  return tags.filter((k) => t.includes(" " + normKw(k) + " "));
}

/** Etsy SEO puanı (Ercan'ın kullandığı puan kartının kuralları) */
export function seoScore(seo: SeoResult | null, images: number) {
  const title = seo?.title ?? "";
  const tags = (seo?.tags ?? []).map((t) => t.k);
  const desc = seo?.description ?? "";
  const rep = repeatedWords(title);
  const used = tagsInText(desc, tags).length;
  const words = desc.split(/\s+/).filter(Boolean).length;
  const mats = seo?.materials?.length ?? 0;
  const longTail = tags.filter((k) => k.includes(" ")).length;
  type C = { label: string; state: "ok" | "warn" | "bad"; info: string };
  const checks: C[] = [
    { label: "Başlık uzunluğu", state: title.length >= 70 && title.length <= 140 ? "ok" : title.length ? "warn" : "bad", info: `${title.length}/140 karakter` },
    { label: "Kelime tekrarı yok", state: rep.length ? "warn" : "ok", info: rep.length ? `Tekrar: ${rep.join(", ")}` : "Tekrar yok" },
    { label: "Etiketler dolu", state: tags.length >= 13 ? "ok" : tags.length >= 8 ? "warn" : "bad", info: `${tags.length}/13` },
    { label: "Etiket çeşitliliği", state: longTail >= 10 ? "ok" : "warn", info: `${longTail} long-tail etiket` },
    { label: "Açıklama uzunluğu", state: words >= 300 ? "ok" : words >= 150 ? "warn" : "bad", info: `${words} kelime` },
    { label: "Açıklamada keyword", state: used >= 7 ? "ok" : used >= 3 ? "warn" : "bad", info: `${used}/${tags.length || 13} etiket kullanıldı` },
    { label: "Görseller", state: images >= 10 ? "ok" : images >= 5 ? "warn" : "bad", info: `${images} görsel` },
    { label: "Malzemeler", state: mats > 0 ? "ok" : "bad", info: `${mats} malzeme` },
  ];
  const pts = checks.reduce((a, c) => a + (c.state === "ok" ? 1 : c.state === "warn" ? 0.5 : 0), 0);
  return { score: Math.round((pts / checks.length) * 100), checks };
}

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
const NOT_THIS_PRODUCT = /\b(hoodie|hoodies|sweatshirt|sweatshirts|crewneck|1566|tank|tote|mug|onesie|bodysuit|hat|socks)\b/;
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
}): Promise<{ title: string; tags: SeoTag[]; intro: string; print: string; notes: string[] }> {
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
TITLE: EXACTLY 13 or 14 words (count them), max 140 characters. Start with the most specific phrase that describes THIS design (from TITLE_KEYWORDS, or the design's own theme words: ${JSON.stringify(opts.words)}), then add relevant searched phrases. Include "Comfort Colors" within the first 6 words. The title must NOT start with any of these openings already used by other listings: ${JSON.stringify(opts.usedLeads)}. Natural and readable, no keyword spam. NO WORD MAY APPEAR TWICE in the title (except small words like and/for/the) — e.g. do not use "shirt" twice; use "Tee" once and "Shirt" once at most. Phrases separated by commas only.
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
  if (title && (wc < 12 || wc > 15 || repeatedWords(title).length)) {
    // Kelime sayısı tutmadıysa bir kez düzelttir
    const fix = await askJson<{ title: string }>({
      system: `Rewrite this Etsy title to EXACTLY 13 or 14 words (max 140 characters), keeping the same keywords and order as much as possible, "Comfort Colors" within the first 6 words, commas only. No word may appear twice (except and/for/the): replace a repeated word with a different searched phrase. Return only the title.`,
      user: title,
      schemaName: "title",
      schema: { type: "object", additionalProperties: false, required: ["title"], properties: { title: { type: "string" } } },
      timeoutMs: 45000,
    }).catch(() => null);
    const t2 = cleanText(fix?.title ?? "");
    const wc2 = t2.split(/\s+/).filter(Boolean).length;
    if (t2 && wc2 >= 12 && wc2 <= 15 && repeatedWords(t2).length <= repeatedWords(title).length) title = t2.slice(0, 140);
    else if (wc < 12 || wc > 15) notes.push(`Başlık ${wc} kelime oldu; 13-14 olmalı, "Yeniden yaz" ile tekrar dene.`);
  }
  if (isBlocked(title, opts.custom)) {
    notes.push("Başlıkta telif riskli kelime vardı; yeniden yazdır.");
    title = "";
  }
  if (title && !/comfort colors/i.test(title.split(" ").slice(0, 7).join(" "))) notes.push("Başlıkta 'Comfort Colors' başa yakın değil.");
  if (tags.length < MAX_TAGS) notes.push(`Şimdilik ${tags.length} doğrulanmış etiket var; eksikler için eRank'te ek arama yapılıyor.`);
  // Açıklamanın tasarıma özel kısmı: son etiketlerden en az 7'si doğal cümlelerle geçmeli
  const tagList = tags.map((t) => t.k);
  const need = Math.min(7, tagList.length);
  let intro = cleanText(r.intro ?? "");
  let print = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const c = await askJson<{ intro: string; print: string }>({
      system: `You write the design-specific part of an Etsy description for a US shop selling Comfort Colors tees. Write in plain, friendly American English.
INTRO: 2-4 sentences. Describe what is drawn/written on this design, then say it is printed on a soft garment-dyed Comfort Colors tee, and who it is a fun gift for. You MUST use at least ${need} of these exact tag phrases word-for-word (same words, same order) where they read naturally: ${JSON.stringify(tagList)}. Do not list them; weave them into sentences. Do not use any phrase that would be false for this design.
PRINT: one short phrase describing the print style, e.g. "a full-color vintage-style print with soft, worn edges." (end with a period).
No prices, no shipping promises, no brand/celebrity/movie names, never the phrases "Most Likely To" or "Road Trip".`,
      user: JSON.stringify({ design_brief: opts.concept, design_words: opts.words, title }),
      schemaName: "copy",
      schema: { type: "object", additionalProperties: false, required: ["intro", "print"], properties: { intro: { type: "string" }, print: { type: "string" } } },
      timeoutMs: 60000,
    }).catch(() => null);
    if (!c) break;
    const i2 = cleanText(c.intro ?? "");
    const p2 = cleanText(c.print ?? "");
    if (tagsInText(i2, tagList).length >= tagsInText(intro, tagList).length) {
      intro = i2;
      print = p2;
    }
    if (tagsInText(intro, tagList).length >= need) break;
  }
  if (print && !/[.!]$/.test(print)) print += ".";
  return { title, tags, intro, print, notes };
}
