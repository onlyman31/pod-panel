import { askJson } from "@/lib/openai";
import { ipCheck, type IpTerm } from "@/lib/trend-analysis";

/** Etiket kuralları (Ercan'ın kuralı, 26 Ara 2026): en fazla 20 karakter, en az 2 kelime ve eRank'te
 *  ayda 100+ aranan; ya da 30–100 aranıp rakibi 5.000'in altında; ya da 5–30 aranıp rakibi 1.000'in altında.
 *  Uymayanlar bankadan silinmez, kullanılmaz; arama sayısı güncellenince yeniden değerlendirilir. */
export const TAG_MIN_SEARCHES = 5;
export function tagEligible(r: { avg_searches: number; competition: number | null }) {
  const s = r.avg_searches;
  const c = r.competition;
  if (s >= 100) return true;
  if (s >= 30) return c != null && c < 5000;
  if (s >= 5) return c != null && c < 1000;
  return false;
}
export const TAG_MAX_CHARS = 20;
export const MAX_TAGS = 13;

const EXTRA_BANNED = ["most likely to", "road trip", "bill murray", "back to the future", "punxsutawney phil"];

export type BankRow = { keyword: string; avg_searches: number; competition: number | null; chars: number; peak?: boolean };
export type SeoTag = { k: string; searches: number; competition: number | null; peak?: boolean; low?: boolean };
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
  /** kişiye özel ilan: alıcının fotoğrafı ya da yazısı basılır */
  personal?: "none" | "photo" | "text";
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

export { MATERIALS, repeatedWords, tagsInText, seoScore } from "./seo-score";
import { moveCcToEnd, buildRuleTitle } from "./title-rule";
import { repeatedWords, tagsInText } from "./seo-score";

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

/** Tasarımı anlatmayan, her ilana uyan kelimeler (etiket doğrulamasında serbest) */
const LOOSE = new Set(
  "aesthetic aesthetics cozy cute fun funny humor humorous vintage retro graphic gift gifts present idea ideas lover lovers fan fans season seasonal style life lifestyle lettering art artsy minimalist boho classic modern trendy cool unique novelty soft relaxed".split(" "),
);

/** Bu ürüne (Comfort Colors 1717 kısa kol tişört) ait olmayan etiketler */
/** Ercan (26 Ara 2026): ürün unisex — etiket ve başlıkta cinsiyet olmaz (for her / for him / womens / mens …) */
export const GENDER = /\b(for her|for him|her|him|women|womens|women's|woman|ladies|lady|female|feminine|men|mens|men's|man|male|masculine|girl|girls|girly|boy|boys)\b/i;
/** Ercan (30 Ara 2026): unisex tişörtte aile/rol kelimeleri de olmaz (mom, dad, mothers day, fatherhood…) — tasarımın üstünde yazmıyorsa */
export const FAMILY = /\b(moms?|mommy|mama|mothers?|mother's|motherhood|dads?|daddy|papa|fathers?|father's|fatherhood|grandmas?|grandpas?|nana)\b/i;
/** Tişört etiketi/başlığı için cinsiyet kontrolü: GENDER hep yasak; FAMILY sadece tasarım kelimelerinde geçiyorsa serbest */
export function genderFree(text: string, designWords: string[]) {
  if (GENDER.test(text)) return false;
  const m = text.toLowerCase().match(new RegExp(FAMILY.source, "gi")) ?? [];
  if (!m.length) return true;
  const dw = " " + designWords.join(" ").toLowerCase() + " ";
  const root = (w: string) => w.replace(/'s$/, "").replace(/s$/, "").replace(/hood$/, "");
  return m.every((w) => new RegExp(`\\b${root(w)}`).test(dw));
}
const NOT_THIS_PRODUCT = /\b(hoodie|hoodies|sweatshirt|sweatshirts|sweater|sweaters|jumper|jumpers|crewneck|1566|tank|tote|mug|onesie|bodysuit|hat|socks|svg|png|clipart|cricut|sticker|decal|printable|digital|download)\b/;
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
/**
 * Aynı anlamdaki etiketleri tek sayar (Ercan: 13 hakkı tekrar etmeden, farklı aramalara hitap edecek şekilde dolu dolu kullan).
 * "hiking gifts" = "hiker gifts" = "hiking gift"; "vintage bear" = "vintage bear shirt"; tee/tshirt/shirt eki tek başına fark yaratmaz.
 */
export function dupKey(k: string) {
  const stop = new Set(["day", "the", "a", "for", "and", "of", "with", "t", "shirt", "gifts", "idea", "ideas"]);
  const stem = (w: string) => {
    if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
    if (w.length >= 5 && w.endsWith("er") && !/[thvdn]er$/.test(w)) return w.slice(0, -2);
    return w;
  };
  // "nature lover gift" = "nature gifts": hediye aramasında lover/fan farkı yaratmaz (Ercan, 30 Ara 2026)
  const giftish = /\b(gifts?|presents?)\b/.test(k);
  const words = [
    ...new Set(
      k
        .split(" ")
        .filter((w) => !(giftish && /^(lovers?|fans?)$/.test(w)))
        .map((w) => (w === "tee" || w === "tees" || w === "tshirt" || w === "t-shirt" || w === "shirts" ? "shirt" : w))
        .map((w) => (w === "present" || w === "presents" ? "gift" : w))
        .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
        .map(stem)
        .filter((w) => !stop.has(w)),
    ),
  ].sort();
  // tek başına "shirt" / "gift" kalırsa yine ayırt edici say (ör. "comfort colors shirt" ile "comfort colors" aynı)
  return words.join(" ") || k;
}

/** Banktaki doğrulanmış kelimelerden başlık, etiket ve açıklama yazar; etiketleri sunucuda tekrar denetler */
export async function writeSeo(opts: {
  concept: string;
  productLabel: string;
  pool: BankRow[];
  /** 13'e tamamlamak için: tasarıma uyan ama ayda 20'den az aranan doğrulanmış kelimeler */
  lowPool?: BankRow[];
  words: string[];
  seeds: string[];
  usedLeads: string[];
  custom: IpTerm[];
  personal?: "none" | "photo" | "text";
  /** Ayarlar → Başlık kalıbı "rakiplerden öğrenilen" ve rakiplerde güçlüyse: Comfort Colors sona */
  ccEnd?: boolean;
  /** Mevcut ilanın ana kelimesi (ör. "nature shirt"): başlık bununla başlar, düşürülmez */
  lead?: string;
  /** rakip ilanda aynen geçen etiketler (ör. "teacher valentine"): tasarıma özel kelime kontrolünden muaf, aynen kullanılabilir */
  exact?: string[];
}): Promise<{ title: string; tags: SeoTag[]; intro: string; print: string; notes: string[] }> {
  const personal = opts.personal ?? "none";
  const notes: string[] = [];
  const isTee = /shirt|tee|tişört|tisort|sweatshirt|longsleeve/i.test(opts.productLabel);
  const gOk = (t: string) => (isTee ? genderFree(t, opts.words) : !GENDER.test(t));
  const mainLead = opts.lead && gOk(opts.lead) ? opts.lead.toLowerCase().trim() : "";
  const ok = opts.pool.filter((r) => tagEligible(r) && !isBlocked(r.keyword, opts.custom));
  const scored = ok.map((r) => ({ r, rel: relevance(r.keyword, opts.words, opts.seeds) }));
  // "… art", "… poster" gibi duvar sanatı aramaları tişört etiketi olmaz
  const tagOk = (r: BankRow) => r.keyword.length <= TAG_MAX_CHARS && r.keyword.includes(" ") && gOk(r.keyword) && !/\b(png|svg|sticker|mug|download|digital|printable|clipart|mockup|cricut|sublimation|decal)\b/.test(r.keyword) && !/\b(art|painting|print)$/.test(r.keyword) && !/\b(poster|posters|decor|ornament|ornaments|canvas|tumbler|blanket|pillow|card|cards|sign|wall)\b/.test(r.keyword) && !/\b(top|tops|tank|hoodie|sweaters?|jumpers?|onesie|bodysuit|leggings|socks|hat|cap)\b/.test(r.keyword);
  // Rekabete göre: aynı aramada daha az rakip daha iyi
  const value = (r: BankRow) => r.avg_searches / Math.sqrt(Math.max(1, r.competition ?? 50000));
  const specific = scored.filter((x) => x.rel > 0 && tagOk(x.r)).sort((a, b) => b.rel - a.rel || value(b.r) - value(a.r)).map((x) => x.r);
  const broad = scored.filter((x) => x.rel === 0 && tagOk(x.r)).sort((a, b) => value(b.r) - value(a.r)).map((x) => x.r);
  const titleKw = [...scored.filter((x) => x.rel > 0).sort((a, b) => b.rel - a.rel || value(b.r) - value(a.r)), ...scored.filter((x) => x.rel === 0)]
    .slice(0, 120)
    .map((x) => x.r);
  const fmt = (r: BankRow) => `${r.keyword} | searches ${r.avg_searches} | competition ${r.competition ?? "?"}`;
  const tagPool = [...specific, ...broad];

  // KURAL (Ercan): başlık, bu tasarım için en çok aranan kelimeleri kesinlikle içermeli (ör. mothman, cryptid) — düşürülemez, eş anlamlıyla değiştirilemez
  const PRODUCT_WORDS = new Set(["comfort", "colors", "shirt", "shirts", "tee", "tees", "tshirt", "t-shirt", "oversized", "garment", "dyed", "graphic", "gift", "gifts"]);
  const stem0 = (w: string) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
  // ana kelime adayı yalnızca tasarımın kendi kelimeleri olabilir ("stuffed animal" içindeki "stuffed" sayılmaz)
  const designTok = new Set([...opts.words, ...opts.seeds].flatMap((x) => x.split(" ")).map((w) => stem0(w.replace(/[^a-z0-9]/g, ""))));
  const tokScore = new Map<string, number>();
  for (const x of scored) {
    if (x.rel <= 0) continue;
    for (const w of x.r.keyword.split(" ")) {
      const t = w.replace(/[^a-z0-9]/g, "");
      if (t.length < 3 || GENERIC.has(t) || LOOSE.has(t) || PRODUCT_WORDS.has(t) || !designTok.has(stem0(t))) continue;
      tokScore.set(t, Math.max(tokScore.get(t) ?? 0, x.r.avg_searches));
    }
  }
  const mustWords = [...tokScore.entries()].filter(([, n]) => n >= 100).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => t);
  const hasWord = (title: string, w: string) => new RegExp(`\\b${w}s?\\b`, "i").test(title);
  const mustLine = mustWords.length ? `\nTITLE MUST CONTAIN these exact words (the most-searched words for this design on eRank; never drop them, never replace them with synonyms): ${JSON.stringify(mustWords)}.` : "";

  const ask = (extra: string) => askJson<{ title: string; tags: string[]; intro: string }>({
    system: `You write Etsy SEO for a US shop selling Comfort Colors t-shirts. Use ONLY the verified eRank keywords given for tags; never invent tag keywords.
TAGS: up to 20 tags in priority order (best first), copied EXACTLY (character-for-character) from the candidate lists. Fill most tags from SPECIFIC_CANDIDATES (they match what is on this design). From BROAD_CANDIDATES use AT MOST 2, and only product tags like "comfort colors shirt" — never unrelated hobbies, zodiac, holidays, movies, celebrities or other products (hoodie, sweatshirt). Order: product-specific first, then design style/theme, then gift/recipient tags. Prefer high searches with LOW competition. Avoid near-duplicates (e.g. "valentine shirt", "valentines shirt", "valentines day shirt", "valentines day tee" count as the same tag; pick only the best one) — vary the meaning across tags. Every tag must be TRUE for this exact design and its buyer (adults buying a Comfort Colors tee): never pick a tag naming an audience, age group, occupation, place, pet breed, relationship or quoted phrase that the design does not show or clearly target (e.g. classroom, preschool, kids, toddler, teacher, nurse, girlfriend, boyfriend, dog mom, a breed, "i love my ...") unless the brief clearly targets it. Never pick png/svg/sticker/mug/digital-download tags. Return 13 or more tags whenever the candidates allow it; only skip a candidate if it is false for this design.
${personal !== "none" ? `THIS IS A PERSONALIZED LISTING (buyer sends their own ${personal === "photo" ? "photo" : "name/text"}). The TITLE MUST start with "Custom ${personal === "photo" ? "Photo" : "Name"}" or "Personalized ${personal === "photo" ? "Photo" : "Name"}", and at least 4 TAGS must be personalization tags (custom/personalized ${personal === "photo" ? "photo/picture" : "name/text"} …). Do not describe the sample people/names as if they were the product.
` : ""}TITLE: EXACTLY 13 or 14 words (count them), max 140 characters. Start with the most specific phrase that describes THIS design (from TITLE_KEYWORDS, or the design's own theme words: ${JSON.stringify(opts.words)}), then add relevant searched phrases. Include "Comfort Colors" within the first 6 words. The title must NOT start with any of these openings already used by other listings: ${JSON.stringify(opts.usedLeads)}. Natural and readable, no keyword spam. The shirt is UNISEX: never use gendered or family-role words (women, womens, men, mens, for her, for him, ladies, girl, boy, mom, dad, mother, father, mothers day, fathers day) unless printed on the design.${mainLead ? ` The title MUST START with "${mainLead}" (the listing's main keyword) — never drop it or put anything before it.` : ""} NO WORD MAY APPEAR TWICE in the title (except small words like and/for/the) — e.g. do not use "shirt" twice; use "Tee" once and "Shirt" once at most. Phrases separated by commas only.
INTRO: 2-3 friendly English sentences for the top of the description, describing the design and who it is a gift for. No price, no shipping promises.
Never use brand, team, celebrity, character, movie, song names or trademarks, the phrases "Most Likely To" or "Road Trip".${mustLine}${extra}`,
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
  let r = await ask("");
  let miss = mustWords.filter((w) => !hasWord(r.title ?? "", w));
  if (miss.length) {
    // bir kez daha: eksik kelimeyi açıkça iste
    const r2 = await ask(`\nYOUR PREVIOUS TITLE "${r.title}" WAS REJECTED because it is missing: ${JSON.stringify(miss)}. Write a new title that contains every required word.`);
    const miss2 = mustWords.filter((w) => !hasWord(r2.title ?? "", w));
    if (miss2.length < miss.length) {
      r = { ...r, title: r2.title };
      miss = miss2;
    }
  }
  if (miss.length) notes.push(`UYARI: önerilen başlıkta en çok aranan kelime eksik: ${miss.join(", ")} — bu başlığı kabul etme`);

  // Sıkı doğrulama: etiketteki her özel kelime tasarımda olmalı (shirt, gift, vintage gibi genel kelimeler hariç)
  const subject = new Set(
    [
      ...opts.words.flatMap((w) => w.split(" ")),
      ...opts.seeds.flatMap((x) => x.split(" ")),
      ...(personal === "photo" ? ["custom", "personalized", "personalised", "photo", "picture", "pic", "image", "family"] : []),
      ...(personal === "text" ? ["custom", "personalized", "personalised", "name", "text", "word"] : []),
    ]
      .map((w) => w.replace(/s$/, ""))
      .filter((w) => w.length >= 3 && !GENERIC.has(w) && !LOOSE.has(w)),
  );
  const exactSet = new Set((opts.exact ?? []).map((x) => normKw(x)));
  const trueForDesign = (k: string) => {
    if (exactSet.has(normKw(k))) return true;
    const ws = k.split(" ").filter((w) => !GENERIC.has(w) && !LOOSE.has(w));
    if (!ws.length) return PRODUCT_TAG.test(k) && !/\b(mom|moms|dad|dads|men|mens|women|womens|him|her|kids|boy|girl|grandma|grandpa)\b/.test(k);
    return ws.every((w) => subject.has(w.replace(/s$/, "")));
  };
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
    if (PRODUCT_TAG.test(row.keyword) && tags.filter((t) => PRODUCT_TAG.test(t.k)).length >= 3) continue;
    if (!trueForDesign(row.keyword)) {
      notes.push(`"${row.keyword}" tasarımda olmayan bir şeyi anlattığı için çıkarıldı`);
      continue;
    }
    keys.add(key);
    if (isBroad) broadUsed++;
    tags.push({ k: row.keyword, searches: row.avg_searches, competition: row.competition, peak: row.peak });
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
    tags.push({ k: row.keyword, searches: row.avg_searches, competition: row.competition, peak: row.peak });
  };
  // Doldurma SADECE tasarıma özel (ilgili) kelimelerden yapılır; genel kelimelerden sadece bu tişörtün ürün etiketleri
  // doldururken sadece tasarımda geçen kelimeyi içerenler (güçlü ilgi)
  const strong = scored.filter((x) => trueForDesign(x.r.keyword) && tagOk(x.r)).sort((a, b) => b.rel - a.rel || value(b.r) - value(a.r)).map((x) => x.r);
  for (const row of strong) if (!NOT_THIS_PRODUCT.test(row.keyword)) addTag(row, false);
  // ürün etiketlerinden en fazla 2 (comfort colors shirt, comfort colors 1717 gibi)
  for (const row of broad) if (tags.filter((t) => PRODUCT_TAG.test(t.k)).length < 3 && PRODUCT_TAG.test(row.keyword) && !NOT_THIS_PRODUCT.test(row.keyword)) addTag(row, true);
  // Hâlâ 13 değilse (Ercan, 26 Ara 2026: "tamamlasın, sonradan düzeltmeyle değiştiririz"): kurala uymayan ama tasarıma uyan
  // en çok aranan kelimelerle 13'e tamamlanır; bunlar "zayıf" (low) işaretlenir, sonra Düzelt'le değiştirilir.
  if (tags.length < MAX_TAGS) {
    const low = (opts.lowPool ?? [])
      .filter((r) => !isBlocked(r.keyword, opts.custom) && tagOk(r) && !NOT_THIS_PRODUCT.test(r.keyword) && trueForDesign(r.keyword))
      .sort((a, b) => b.avg_searches - a.avg_searches);
    for (const row of low) {
      if (tags.length >= MAX_TAGS) break;
      const before = tags.length;
      addTag(row, false);
      if (tags.length > before) tags[tags.length - 1].low = true;
    }
  }

  // KAPSAMA: tasarımın en çok aranan ana kelimelerinin (ör. bigfoot, fishing, cryptid) her biri en az bir etikette geçmeli.
  // Eksik olan için o kelimeyi içeren en değerli doğrulanmış etiket, en az değerli (ve başka ana kelimeyi tek başına taşımayan) etiketin yerine girer.
  const coverWords = [...tokScore.entries()].filter(([, n]) => n >= 100).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([t]) => t);
  const hasTok = (k: string, w: string) => new RegExp(`\\b${w}s?\\b`).test(k);
  for (const w of coverWords) {
    // yeterince aranan (≥100/ay) bir etiket bu kelimeyi taşıyorsa tamam; sadece zayıf bir etiket taşıyorsa (ör. "bigfoot fishing" 60/ay) güçlüsü aranır
    if (tags.some((t) => hasTok(t.k, w) && t.searches >= 100)) continue;
    const cand = scored
      .filter((x) => hasTok(x.r.keyword, w) && trueForDesign(x.r.keyword) && tagOk(x.r) && !NOT_THIS_PRODUCT.test(x.r.keyword) && fits(x.r.keyword) && !keys.has(dupKey(x.r.keyword)))
      .sort((a, b) => value(b.r) - value(a.r))[0]?.r;
    if (!cand) continue;
    const soleCover = (t: SeoTag) => coverWords.some((cw) => cw !== w && hasTok(t.k, cw) && tags.filter((o) => hasTok(o.k, cw)).length === 1);
    if (cand.avg_searches < 100 && tags.some((t) => hasTok(t.k, w))) continue; // daha güçlüsü yoksa mevcut zayıf etiket kalır
    const victims = tags
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => !PRODUCT_TAG.test(t.k) && !soleCover(t))
      // önce bu kelimeyi zayıf taşıyan etiket, sonra en az aranan
      .sort((a, b) => Number(hasTok(b.t.k, w)) - Number(hasTok(a.t.k, w)) || a.t.searches - b.t.searches);
    const v = tags.length >= MAX_TAGS ? victims[0] : null;
    const row = { k: cand.keyword, searches: cand.avg_searches, competition: cand.competition, peak: cand.peak };
    if (v) {
      keys.delete(dupKey(v.t.k));
      tags[v.i] = row;
    } else if (tags.length < MAX_TAGS) tags.push(row);
    else continue;
    keys.add(dupKey(cand.keyword));
  }

  // OTOMATİK KALİTE KONTROLÜ (öneri ekrana gelmeden):
  // 1) aynı etiketin "shirt/tee/gift" eksik hali (funny bigfoot ↔ funny bigfoot shirt) çift sayılır → zayıfı atılır
  // 2) tasarımda/başlıkta olmayan tarz kelimesi (retro, vintage, boho…) taşıyan etiket atılır
  // 3) ayda 100'den az aranan etiket, kullanılmamış ve tasarıma uyan ≥100'lük bir aday varsa onunla değişir
  // "honey bee" ↔ "honey bee design", "national park" ↔ "national park gift", "nature lover" ↔ "nature lover gift": biri ötekinin sonuna
  // sadece genel bir kelime (gift, design, lover, art) eklenmiş hali → aynı arama sayılır (Ercan, 31 Ara 2026)
  const EXTRA = new Set(["gift", "gifts", "design", "designs", "lover", "lovers", "art"]);
  const prefixDup = (a: string, b: string) => {
    const [x, y] = a.length <= b.length ? [a.split(" "), b.split(" ")] : [b.split(" "), a.split(" ")];
    if (x.length === y.length || !x.every((w, i) => y[i] === w)) return false;
    return y.slice(x.length).every((w) => EXTRA.has(w));
  };
  const core = (k: string) => k.split(" ").filter((x) => !/^(shirts?|tees?|tshirts?|t-shirts?|t)$/.test(x)).map((x) => (x.length > 3 && x.endsWith("s") && !x.endsWith("ss") ? x.slice(0, -1) : x)).join(" ");
  // tarz / ton / meslek dalı kelimeleri: tasarımda (açıklama, başlık, tasarım kelimeleri) geçmiyorsa etiket uydurmasın ("funny teacher shirt", "art teacher shirt")
  const STYLE = /\b(retro|vintage|boho|minimalist|watercolor|groovy|y2k|aesthetic|kawaii|gothic|western|preppy|funny|sarcastic|hilarious|cute|art|math|science|music|kindergarten|preschool|spanish|english|history|nurse|nursing)\b/;
  const briefL = (opts.concept + " " + opts.words.join(" ")).toLowerCase();
  const styleOk = (k: string) => {
    const ws = k.match(new RegExp(STYLE.source, "g")) ?? [];
    return ws.every((w) => new RegExp(`\\b${w}`).test(briefL));
  };
  // ÇAPA: her etiket tasarımın ana konusundan en az bir kelime taşımalı (loon, lake, bird…) — "tree of life", "mom life shirt", "striped shirt" gibi yalnızca yan kelimeye takılanlar elenir
  const stem = (w: string) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
  const anchors = new Set(
    [...opts.seeds.flatMap((x) => x.split(" ")), ...mustWords]
      .map((w) => stem(w.replace(/[^a-z0-9]/g, "")))
      .filter((w) => w.length >= 3 && !GENERIC.has(w) && !LOOSE.has(w) && !PRODUCT_WORDS.has(w)),
  );
  const anchored = (k: string) => !anchors.size || k.split(" ").some((w) => anchors.has(stem(w)));
  for (let i = tags.length - 1; i >= 0; i--) {
    const t = tags[i];
    const twin = tags.findIndex((o, j) => j !== i && (core(o.k) === core(t.k) || prefixDup(o.k, t.k)) && o.searches >= t.searches);
    if ((twin >= 0 || !styleOk(t.k) || !anchored(t.k)) && !PRODUCT_TAG.test(t.k)) {
      notes.push(twin >= 0 ? `"${t.k}" başka bir etiketin aynısı olduğu için çıkarıldı` : !anchored(t.k) ? `"${t.k}" tasarımın ana konusunu içermediği için çıkarıldı` : `"${t.k}" tasarımda olmayan bir tarzı anlattığı için çıkarıldı`);
      keys.delete(dupKey(t.k));
      tags.splice(i, 1);
    }
  }
  const usedCore = () => new Set(tags.map((t) => core(t.k)));
  const strongPool = scored
    .filter((x) => x.r.avg_searches >= 100 && trueForDesign(x.r.keyword) && tagOk(x.r) && styleOk(x.r.keyword) && !NOT_THIS_PRODUCT.test(x.r.keyword) && fits(x.r.keyword) && (anchored(x.r.keyword) || PRODUCT_TAG.test(x.r.keyword)))
    .sort((a, b) => b.rel - a.rel || value(b.r) - value(a.r))
    .map((x) => x.r);
  const takeStrong = () =>
    strongPool.find((c) => !tags.some((t) => t.k === c.keyword || prefixDup(t.k, c.keyword)) && !keys.has(dupKey(c.keyword)) && !usedCore().has(core(c.keyword)) && !(PRODUCT_TAG.test(c.keyword) && tags.filter((t) => PRODUCT_TAG.test(t.k)).length >= 3));
  while (tags.length < MAX_TAGS) {
    const c = takeStrong();
    if (!c) break;
    keys.add(dupKey(c.keyword));
    tags.push({ k: c.keyword, searches: c.avg_searches, competition: c.competition, peak: c.peak });
  }
  // Ayıklamadan sonra hâlâ 13 değilse: tasarıma uyan (ana konuyu taşıyan) daha az aranan doğrulanmış kelimelerle tamamlanır
  if (tags.length < MAX_TAGS) {
    const lowSet = new Set((opts.lowPool ?? []).map((r) => r.keyword));
    const rest = [...scored.map((x) => x.r), ...(opts.lowPool ?? [])]
      .filter((r) => r.avg_searches > 0 && r.keyword.includes(" ") && gOk(r.keyword) && !isBlocked(r.keyword, opts.custom) && trueForDesign(r.keyword) && styleOk(r.keyword) && !NOT_THIS_PRODUCT.test(r.keyword) && fits(r.keyword) && anchored(r.keyword) && !PRODUCT_TAG.test(r.keyword))
      .sort((a, b) => b.avg_searches - a.avg_searches);
    for (const r of rest) {
      if (tags.length >= MAX_TAGS) break;
      if (tags.some((t) => t.k === r.keyword || prefixDup(t.k, r.keyword)) || keys.has(dupKey(r.keyword)) || usedCore().has(core(r.keyword))) continue;
      keys.add(dupKey(r.keyword));
      tags.push({ k: r.keyword, searches: r.avg_searches, competition: r.competition, peak: r.peak, ...(lowSet.has(r.keyword) || !tagOk(r) ? { low: true } : {}) });
    }
  }
  for (const t of [...tags].sort((a, b) => a.searches - b.searches)) {
    if (t.searches >= 100 || PRODUCT_TAG.test(t.k)) continue;
    if (coverWords.some((w) => hasTok(t.k, w) && tags.filter((o) => hasTok(o.k, w)).length === 1)) continue;
    const c = takeStrong();
    if (!c) break;
    const i = tags.indexOf(t);
    keys.delete(dupKey(t.k));
    keys.add(dupKey(c.keyword));
    tags[i] = { k: c.keyword, searches: c.avg_searches, competition: c.competition, peak: c.peak };
  }

  // ÇEŞİTLİLİK: aynı ana kelimeden (ör. camping) en fazla 3 etiket; fazlası diğer ana kelimelerin güçlü etiketleriyle değişir
  const divWords = [...new Set(tags.flatMap((t) => t.k.split(" ").map(stem)))].filter((w) => w.length >= 3 && !GENERIC.has(w) && !LOOSE.has(w) && !PRODUCT_WORDS.has(w) && w !== "comfort" && w !== "color");
  for (const w of divWords) {
    const withW = tags.filter((t) => t.k.split(" ").some((x) => stem(x) === w) && !PRODUCT_TAG.test(t.k)).sort((a, b) => b.searches - a.searches);
    for (const extra of withW.slice(3)) {
      const c = strongPool.find((x) => !x.keyword.split(" ").some((y) => stem(y) === w) && !divWords.some((d) => d !== w && x.keyword.split(" ").some((y) => stem(y) === d) && tags.filter((t) => t.k.split(" ").some((z) => stem(z) === d)).length >= 3) && !tags.some((t) => t.k === x.keyword) && !keys.has(dupKey(x.keyword)) && !usedCore().has(core(x.keyword)));
      if (!c) break;
      const i = tags.indexOf(extra);
      keys.delete(dupKey(extra.k));
      keys.add(dupKey(c.keyword));
      tags[i] = { k: c.keyword, searches: c.avg_searches, competition: c.competition, peak: c.peak };
    }
  }

  // SEO KALİTE KONTROLÜ (Ercan, 31 Ara 2026: "her tasarımda SEO bozuk mu olacak… kontrollerini de yapsın"):
  // başlığa geçmeden önce etiketler denetlenir; başka ürün etiketi ("valentines day gift box") ve tasarımda/arama
  // tohumlarında hiç geçmeyen tuhaf kelimeli etiket ("lucid comfort colors") çıkarılır, yerine güçlü havuzdan uygunu konur.
  if (isTee) {
    const OTHER = /\b(box|boxes|basket|baskets|candle|candles|bag|bags|earrings?|necklaces?|bracelets?|jewelry|wreaths?|banner|garland|keychains?|magnets?|cups?|bottles?|apron|bib|planner|journal|notebook|socks|blanket)\b/;
    const SMALLW = new Set(["and", "for", "the", "with", "of", "to", "in", "on", "a", "an", "day", "gift", "gifts", "shirt", "tee", "tshirt", "colors", "comfort"]);
    const vocab = new Set([...opts.words, ...opts.seeds, opts.concept.toLowerCase()].flatMap((x) => x.toLowerCase().split(/[^a-z0-9]+/)).map(stem0));
    // 3 harfli kelimeler ("dog", "cat") ve sayılar ("67") da denetlenir
    const odd = (k: string) => k.split(/[^a-z0-9]+/).filter((w) => (w.length >= 3 || /\d/.test(w) || (w.length === 2 && !["my", "be", "me", "we", "us", "it", "is", "so", "no", "or", "at", "by", "go", "oh"].includes(w))) && !SMALLW.has(w) && !GENERIC.has(w) && !LOOSE.has(w) && !vocab.has(stem0(w)));
    const wrong = (k: string) => OTHER.test(k) || odd(k).length > 0;
    // yedek havuzu: güçlü havuz + tasarıma uyan, ayda ≥150 aranan tüm doğrulanmış kelimeler (en ilgili / en çok arananlar önce)
    const backup = [
      ...strongPool,
      ...scored
        .filter((x) => x.r.avg_searches >= 150 && tagOk(x.r) && trueForDesign(x.r.keyword) && styleOk(x.r.keyword) && !NOT_THIS_PRODUCT.test(x.r.keyword) && fits(x.r.keyword))
        .sort((a, b) => b.rel - a.rel || b.r.avg_searches - a.r.avg_searches)
        .map((x) => x.r),
    ];
    // çıkarılacaklar: yanlış etiketler + ayda 100'ün altında aranan zayıf etiketler (yerine daha iyisi varsa)
    const bad = [...tags.filter((t) => wrong(t.k)), ...tags.filter((t) => !wrong(t.k) && t.searches < 100 && !PRODUCT_TAG.test(t.k)).sort((a, b) => a.searches - b.searches)];
    if (bad.length) {
      const removed: string[] = [];
      for (const b0 of bad) {
        const rep = backup.find(
          (c) =>
            !tags.some((t) => t.k === c.keyword || prefixDup(t.k, c.keyword)) &&
            !keys.has(dupKey(c.keyword)) &&
            !usedCore().has(core(c.keyword)) &&
            !OTHER.test(c.keyword) &&
            !odd(c.keyword).length,
        );
        // ikinci tur: "aynı çekirdek" kuralı gevşer (ör. valentine gift varken valentine shirt), ürün / cinsiyet / yakın etiket kuralları aynen
        const rep2 =
          rep ??
          backup
            .filter((c) => c.avg_searches >= 150 && !tags.some((t) => t.k === c.keyword || prefixDup(t.k, c.keyword)) && !keys.has(dupKey(c.keyword)) && !wrong(c.keyword))
            .sort((x, y) => y.avg_searches - x.avg_searches)[0] ??
          // üçüncü tur: tüm doğrulanmış havuzdan, tasarımın ana kelimesini içeren, ayda ≥100 aranan herhangi bir uygun etiket
          ok
            .filter((c) => c.avg_searches >= 100 && tagOk(c) && anchored(c.keyword) && !NOT_THIS_PRODUCT.test(c.keyword) && !tags.some((t) => t.k === c.keyword || prefixDup(t.k, c.keyword)) && !keys.has(dupKey(c.keyword)) && !wrong(c.keyword))
            .sort((x, y) => y.avg_searches - x.avg_searches)[0];
        if (!rep2) {
          // yanlış etiket (başka ürün / ilgisiz kelime) hiçbir koşulda kalmaz: yedek yoksa çıkarılır; zayıf etiket ise kalır
          if (wrong(b0.k)) {
            const idx = tags.findIndex((t) => t.k === b0.k);
            keys.delete(dupKey(b0.k));
            tags.splice(idx, 1);
            removed.push(b0.k);
          }
          continue;
        }
        const idx = tags.findIndex((t) => t.k === b0.k);
        keys.delete(dupKey(b0.k));
        tags[idx] = { k: rep2.keyword, searches: rep2.avg_searches, competition: rep2.competition, peak: rep2.peak };
        keys.add(dupKey(rep2.keyword));
        removed.push(b0.k);
      }
      if (removed.length) notes.push(`Kalite kontrolü: ${removed.join(", ")} çıkarıldı (başka ürün, tasarımla ilgisiz kelime ya da az aranan), yerine eRank'te güçlü etiket kondu.`);
      const left = tags.filter((t) => wrong(t.k)).map((t) => t.k);
      if (left.length) notes.push(`Kalite kontrolü: ${left.join(", ")} için uygun yedek bulunamadı, kontrol et.`);
    }
  }
  let naturalTitle = false;
  const tagsIn = (t: string) => tags.filter((x) => (" " + t.toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ").includes(" " + x.k + " ")).length;
  const aiTitle0 = cleanText(r.title ?? "");
  // BAŞLIK SON ETİKETLERDEN YAZILIR: en çok aranan doğrulanmış etiketler başlıkta geçer; tasarımda / etiketlerde olmayan kelime giremez
  {
    const top = [...tags].filter((t) => !PRODUCT_TAG.test(t.k)).sort((a, b) => b.searches - a.searches).slice(0, 6).map((t) => t.k);
    const allowed = new Set(
      [...tags.map((t) => t.k), ...opts.words, ...opts.seeds, opts.concept.toLowerCase()].flatMap((x) => x.toLowerCase().split(/[^a-z0-9]+/)).map(stem0),
    );
    const SMALL = new Set(["and", "for", "the", "with", "of", "to", "in", "on", "a", "an"]);
    const foreign = (t: string) =>
      t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !SMALL.has(w) && !GENERIC.has(w) && !LOOSE.has(w) && !PRODUCT_WORDS.has(w) && w !== "colors" && !allowed.has(stem0(w)));
    // kişiye özel olmayan ilanda "Custom / Personalized" yazılmaz (alıcı isim basılacak sanır)
    const fakeCustom = (t: string) => personal === "none" && /\b(custom|personali[sz]ed)\b/i.test(t);
    // puan kartı: en az 3 etiket başlıkta AYNEN geçmeli
    const startsLead = (t: string) => !mainLead || t.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim().startsWith(mainLead);
    const okTitle = (t: string) => !!t && startsLead(t) && gOk(t) && mustWords.every((w) => hasWord(t, w)) && !foreign(t).length && !repeatedWords(t).length && !fakeCustom(t) && tagsIn(t) >= 3;
    // kural başlığı en az 3 etiket ister; etiket azsa yapay zekâya yazdırılır
    if (top.length >= 3 && tags.length < 3 && !okTitle(r.title ?? "")) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const fx = await askJson<{ title: string }>({
          system: `Write one Etsy title for a Comfort Colors t-shirt. EXACTLY 13 or 14 words, max 140 characters, phrases separated by commas. "Comfort Colors" within the first 6 words. Build it from these eRank-verified search phrases (most searched first), using AT LEAST 3 of them word-for-word as whole phrases (exact same words, same order; most searched first): ${JSON.stringify(top)}. Aim for 120-140 characters. It MUST contain these words: ${JSON.stringify(mustWords)}. Use ONLY words from those phrases or from the design words ${JSON.stringify(opts.words)} (plus Comfort Colors, Tee, Shirt, Gift, and, for).${personal === "none" ? " Never use Custom or Personalized." : ""} NO WORD MAY APPEAR TWICE (except and/for). Never brands, trademarks, "Most Likely To" or "Road Trip".${opts.usedLeads.length ? ` Must NOT start with: ${JSON.stringify(opts.usedLeads.slice(0, 40))}.` : ""}${attempt ? ` Previous attempt was rejected: it must contain at least 3 of the phrases word-for-word, all required words, and only words from the lists.` : ""} Return only the title.`,
          user: opts.concept,
          schemaName: "title",
          schema: { type: "object", additionalProperties: false, required: ["title"], properties: { title: { type: "string" } } },
          timeoutMs: 45000,
        }).catch(() => null);
        const t2 = cleanText(fx?.title ?? "");
        if (okTitle(t2)) {
          r = { ...r, title: t2 };
          break;
        }
      }
    }
    if (mustWords.every((w) => hasWord(r.title ?? "", w))) for (let i = notes.length - 1; i >= 0; i--) if (notes[i].startsWith("UYARI: önerilen başlıkta en çok aranan")) notes.splice(i, 1);
    // Yapay zekâ kurala uyan başlık yazamadıysa: başlığı kuralla kendimiz kurarız
    // [tasarımın kendi sloganı], Comfort Colors + en çok aranan etiketler (kelime tekrarı olmadan, aynen)
    // Başlık her zaman bu kuralla kurulur (yapay zekânın kelime listesi gibi başlıklarını kullanmayız): öngörülebilir ve puan kartına uygun
    const tc = (x: string) => x.replace(/\b[a-z]/g, (c) => c.toUpperCase());
    // DOĞAL BAŞLIK (Ercan, 31 Ara 2026: "kelime doldurmuşuz gibi; tasarımı anlatan güzel cümlelerle o kelimeleri kullanmalı").
    // Etsy rehberi + çok satan mağazalar: en fazla 4 anlamlı parça, tek kelimelik parça yok, 9-15 kelime, ilk parça tasarımı anlatır.
    // Kurallar kodla denetlenir; 3 denemede tutmazsa eski kural başlığına düşülür.
    {
      const partsOf = (t: string) => t.split(/[,:|]/).map((x) => x.trim()).filter(Boolean);
      const wcOf = (t: string) => t.split(/\s+/).filter(Boolean).length;
      const ccEarly = (t: string) => /comfort colors/i.test(t.split(/\s+/).slice(0, 9).join(" "));
      const leadTakenN = (t: string) => opts.usedLeads.includes(t.toLowerCase().split(/[ ,]+/).slice(0, 3).join(" "));
      // sert kurallar: bozulursa başlık kullanılmaz; yumuşak kurallar: 4 denemede tam tutmazsa en az yumuşak hatalı deneme kullanılır
      const hardWhy = (t: string): string | null => {
        if (!t) return "empty";
        const ps = partsOf(t);
        if (ps.length > 5) return `it has ${ps.length} comma-separated parts; use at most 4`;
        const lone = ps.find((x) => wcOf(x) < 2);
        if (lone) return `the part "${lone}" is a single word; every part must be a phrase of 2+ words`;
        if (t.length > 140) return "it is over 140 characters";
        if (wcOf(t) < 7 || wcOf(t) > 18) return `it has ${wcOf(t)} words; use 9 to 15`;
        if (!startsLead(t)) return `it must start with "${mainLead}"`;
        if (personal !== "none" && !/^(custom|personali[sz]ed)\b/i.test(t)) return `it must start with "Custom ${personal === "photo" ? "Photo" : "Name"}"`;
        if (useSlogan && !norm2(partsOf(t)[0] ?? "").includes(norm2(slogan))) return `the first part must keep the design's printed phrase "${slogan}" word-for-word`;
        if (/\b(sweaters?|sweatshirts?|hoodies?|jumpers?|crewnecks?|mugs?|posters?|stickers?|tumblers?)\b/i.test(t)) return "it names another product; this is a t-shirt (use Tee or Shirt)";
        const miss = mustWords.filter((w) => !hasWord(t, w));
        if (miss.length) return `it is missing the required words ${JSON.stringify(miss)}`;
        if (repeatedWords(t).length) return `these words repeat: ${repeatedWords(t).join(", ")}`;
        const fw = foreign(t);
        if (fw.length) return `these words are not on the design or in the keywords: ${fw.join(", ")}`;
        if (!gOk(t)) return "it uses a gendered or family-role word";
        if (fakeCustom(t) || isBlocked(t, opts.custom)) return "it uses a forbidden word";
        return null;
      };
      const softIssues = (t: string): string[] => {
        const out: string[] = [];
        const ps = partsOf(t);
        if (ps.length > 4) out.push(`it has ${ps.length} comma-separated parts; use at most 4`);
        const wc = wcOf(t);
        if (wc < 9 || wc > 15) out.push(`it has ${wc} words; use 9 to 15`);
        if (!ccEarly(t)) out.push(`"Comfort Colors" must appear within the first 8 words`);
        if (tagsIn(t) < 2) out.push("it must contain at least 2 of the tag phrases word-for-word");
        if (leadTakenN(t)) out.push("another listing already starts the same way");
        return out;
      };
      const why = (t: string): string | null => hardWhy(t) ?? (softIssues(t)[0] || null);
      let best: { t: string; n: number } | null = null;
      // tasarımın üstünde yazan slogan (mevcut başlığın ilk parçası, ör. "Jesus Is The Reason For The Season") korunur
      const curT = opts.concept.match(/Current Etsy title: (.*)/)?.[1] ?? "";
      const slogan = cleanText(curT.split(/[,:|]/)[0] ?? "").replace(/comfort colors®?/gi, " ").replace(/\b(t-?shirts?|tshirts?|shirts?|tees?)\s*$/i, "").replace(/\s+/g, " ").trim();
      const useSlogan = !mainLead && wcOf(slogan) >= 3 && wcOf(slogan) <= 8 && !repeatedWords(slogan).length && gOk(slogan) && !isBlocked(slogan, opts.custom);
      const norm2 = (x: string) => " " + x.toLowerCase().replace(/[^a-z0-9']+/g, " ").trim() + " ";
      const tagPhrases = [...tags].filter((x) => !PRODUCT_TAG.test(x.k)).sort((a, b) => b.searches - a.searches).slice(0, 8).map((x) => x.k);
      let fb = "";
      for (let attempt = 0; attempt < 4 && !naturalTitle; attempt++) {
        const nt = await askJson<{ title: string }>({
          system: `Write one Etsy listing title for a Comfort Colors t-shirt, the way top-selling Etsy shops do: short, clear, natural phrases a shopper can read aloud — not a keyword list.
Structure (2 to 4 parts separated by commas; a colon is fine after the first part):
1) First part: a natural phrase describing exactly what is on the design${mainLead ? `, and it MUST START with "${mainLead}"` : useSlogan ? `, and it MUST keep the design's printed phrase "${slogan}" word-for-word (you may add Shirt or Tee after it)` : ", starting with the design's main keyword"}.
2) Second part: starts with "Comfort Colors" and describes the shirt/design subject (e.g. "Comfort Colors Forest Animal Tee with Fox and Bear").
3) Optional 1-2 short parts for gift/recipient/occasion (e.g. "Wildlife Lover Gift").${personal !== "none" ? `\nTHIS IS A PERSONALIZED LISTING: the title MUST START with "Custom ${personal === "photo" ? "Photo" : "Name"}" (the buyer sends their own ${personal === "photo" ? "photo" : "name/text"}).` : ""}
Rules: 9 to 15 words total, max 140 characters. Every part is a phrase of 2+ words — never a lone word. Use at least 2 of these eRank-verified search phrases word-for-word: ${JSON.stringify(tagPhrases)}. It MUST contain these words: ${JSON.stringify(mustWords)}. Use only words that describe this design or come from those phrases (plus small words like with, and, for, of). No word twice (except and/for/with). No subjective fluff (perfect, best, awesome). ${personal === "none" ? "Never use Custom or Personalized. " : ""}Never gendered or family words (women, men, mom, dad, her, him). It is a T-shirt: never call it a sweater, sweatshirt or hoodie. Never brands, trademarks, "Most Likely To" or "Road Trip".
Good examples from bestsellers: "Embroidered Penguin Pocket Tee, Comfort Colors Vintage Style Garment-Dyed T-Shirt" · "Vintage Linocut Flower Shirt: Comfort Colors Peonies and Ranunculus Tee" · "Respect the Locals Nature Shirt, Comfort Colors Forest Animal Tee with Fox and Bear, Wildlife Lover Gift".${fb ? `\nYour previous title "${fb}" was rejected because ${why(fb)}. Fix that.` : ""}
Return only the title.`,
          user: opts.concept,
          schemaName: "title",
          schema: { type: "object", additionalProperties: false, required: ["title"], properties: { title: { type: "string" } } },
          timeoutMs: 45000,
        }).catch(() => null);
        const t2 = tc(cleanText(nt?.title ?? "")).replace(/\bComfort Colors®/g, "Comfort Colors");
        if (!why(t2)) {
          r = { ...r, title: t2 };
          naturalTitle = true;
        } else {
          if (!hardWhy(t2)) {
            const n = softIssues(t2).length;
            if (!best || n < best.n) best = { t: t2, n };
          }
          fb = t2;
        }
      }
      if (!naturalTitle && best) {
        r = { ...r, title: best.t };
        naturalTitle = true;
        notes.push(`Doğal başlık küçük bir kurala tam uymadı (${softIssues(best.t).join("; ")}); yine de en iyi deneme kullanıldı.`);
      }
      // Yapay zekâ 4 denemede de sert kurala takıldıysa: virgül listesi yerine etiketlerden doğal kalıp kurulur
      // "[ana etiket] Shirt: Comfort Colors [ikinci etiket] Tee, [hediye etiketi]"
      if (!naturalTitle) {
        const wordsOf = (x: string) => x.toLowerCase().split(/[^a-z0-9']+/).filter(Boolean);
        const PROD = /^(shirts?|tees?|t-?shirts?|tshirts?|comfort|colors?)$/;
        const core = (x: string) => wordsOf(x).filter((w) => !PROD.test(w)).join(" ");
        const cands = [...tags].filter((x) => !PRODUCT_TAG.test(x.k) && core(x.k)).sort((a, b) => b.searches - a.searches).map((x) => core(x.k));
        const firstOpts = [...(mainLead ? [mainLead] : useSlogan ? [slogan.toLowerCase()] : []), ...cands.filter((c) => !/\bgifts?\b/.test(c))];
        outer: for (const f of firstOpts.slice(0, 6)) {
          const used = new Set(wordsOf(f));
          const pick = (pred: (c: string) => boolean) => {
            const c = cands.find((c) => c !== f && pred(c) && wordsOf(c).every((w) => !used.has(w) && !["shirt", "tee", "comfort", "colors"].includes(w)));
            if (c) wordsOf(c).forEach((w) => used.add(w));
            return c;
          };
          const second = pick((c) => !/\bgifts?\b/.test(c));
          const gift = pick((c) => /\bgifts?\b/.test(c));
          const variants = [
            [f + " Shirt", "Comfort Colors " + (second ?? "") + " Tee", gift ?? ""],
            [f + " Shirt", "Comfort Colors " + (second ?? "") + " Tee"],
            [f + " Shirt", "Comfort Colors Tee", gift ?? ""],
          ];
          for (const v of variants) {
            // zorunlu kelimeler eksikse ikinci parçaya eklenir ("Comfort Colors Candy Box ... Tee")
            const have = new Set(v.flatMap((x) => wordsOf(x)));
            const miss = mustWords.filter((w) => !have.has(w.toLowerCase()));
            if (miss.length && v[1]) v[1] = v[1].replace(/^Comfort Colors /, "Comfort Colors " + miss.join(" ") + " ");
            let t = v.map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x.split(" ").length >= 2);
            const t2 = tc(t[0] + (t.length > 1 ? ": " + t.slice(1).join(", ") : ""));
            if (!hardWhy(t2)) {
              r = { ...r, title: t2 };
              naturalTitle = true;
              notes.push("Doğal başlık yapay zekâdan tutmadı; etiketlerden doğal kalıpla kuruldu.");
              break outer;
            }
          }
        }
      }
      if (!naturalTitle) notes.push("Doğal başlık kurala uymadı; eski kural başlığı kullanıldı.");
    }
    if (!naturalTitle) {
      const cur = opts.concept.match(/Current Etsy title: (.*)/)?.[1] ?? "";
      const GEN = /^(shirts?|tees?|t-?shirts?|tshirts?|with|comfort|colors?|gifts?|for|and|the|a)$/i;
      // slogan: yapay zekânın ilk başlığında "Comfort Colors"tan önceki tasarım sözcükleri; yoksa mevcut Etsy başlığının ilk parçası
      const fromAi = aiTitle0.split(/,|comfort colors/i)[0].split(/\s+/).filter((w) => w && !GEN.test(w));
      const fromCur = cur.split(",")[0].split(/\s+/).filter((w) => w && !GEN.test(w));
      const pre = personal === "photo" ? "Custom Photo" : personal !== "none" ? "Custom Name" : "";
      let t = buildRuleTitle({ tags: tags.map((x) => ({ k: x.k, searches: x.searches })), mustWords, pre, hookCands: [fromCur, fromAi], okWord: (w) => !foreign(w).length && !isBlocked(w, opts.custom) && gOk(w), usedLeads: opts.usedLeads, lead: mainLead, fillers: [...aiTitle0.split(","), ...cur.split(","), ...opts.words] });
      t = tc(t);
      if (tagsIn(t) >= 3 && !repeatedWords(t).length && startsLead(t) && gOk(t)) {
        r = { ...r, title: t };
        const mm = mustWords.filter((w) => !hasWord(t, w) && !/^(mugs?|posters?|decor|ornaments?|stickers?|canvas|prints?|hoodies?|sweatshirts?|wall)$/i.test(w));
        if (mm.length) notes.push(`UYARI: önerilen başlıkta en çok aranan kelime eksik: ${mm.join(", ")}`);
      } else {
        notes.push(`UYARI: başlık kuralı tutmadı (${tagsIn(t)} etiket geçiyor${repeatedWords(t).length ? ", tekrar eden: " + repeatedWords(t).join(", ") : ""}) — bu başlığı kabul etme`);
        if (okTitle(r.title ?? "")) r = { ...r, title: tc(r.title ?? "") };
      }
    }
    const fr = foreign(r.title ?? "");
    if (fr.length) notes.push(`UYARI: önerilen başlıkta tasarımda olmayan kelime var: ${fr.join(", ")}`);
  }

  let title = cleanText(r.title ?? "")
    .replace(/\b(graphic )?(sweatshirt|hoodie|crewneck)s?\b/gi, "Tee")
    .slice(0, 140);
  const wc = title.split(/\s+/).filter(Boolean).length;
  const lead = (t: string) => t.toLowerCase().split(/[ ,]+/).slice(0, 3).join(" ");
  const leadTaken = (t: string) => opts.usedLeads.includes(lead(t));
  const personalOk = (t: string) => personal === "none" || /^(custom|personali[sz]ed)\b/i.test(t);
  if (title && !naturalTitle && ((tagsIn(title) < 3 && (wc < 12 || wc > 15)) || repeatedWords(title).length || leadTaken(title) || !personalOk(title))) {
    // Kelime sayısı tutmadıysa bir kez düzelttir
    const fix = await askJson<{ title: string }>({
      system: `Rewrite this Etsy title to EXACTLY 13 or 14 words (max 140 characters), keeping the same keywords and order as much as possible, "Comfort Colors" within the first 6 words, commas only. No word may appear twice (except and/for/the): replace a repeated word with a different searched phrase. The title must NOT start with any of these openings (reorder phrases so it starts differently, e.g. with the design's own theme words or with "Comfort Colors"): ${JSON.stringify(opts.usedLeads.slice(0, 40))}. ${personal !== "none" ? `It MUST start with "Custom ${personal === "photo" ? "Photo" : "Name"}" or "Personalized ${personal === "photo" ? "Photo" : "Name"}". ` : ""}Return only the title.`,
      user: title,
      schemaName: "title",
      schema: { type: "object", additionalProperties: false, required: ["title"], properties: { title: { type: "string" } } },
      timeoutMs: 45000,
    }).catch(() => null);
    const t2 = cleanText(fix?.title ?? "");
    const wc2 = t2.split(/\s+/).filter(Boolean).length;
    if (t2 && wc2 >= 12 && wc2 <= 15 && tagsIn(t2) >= Math.min(3, tagsIn(title)) && repeatedWords(t2).length <= repeatedWords(title).length && (!leadTaken(t2) || leadTaken(title)) && (personalOk(t2) || !personalOk(title)) && (!mainLead || t2.toLowerCase().startsWith(mainLead) || !title.toLowerCase().startsWith(mainLead)) && (gOk(t2) || !gOk(title))) title = t2.slice(0, 140);
    else if (tagsIn(title) < 3 && (wc < 12 || wc > 15)) notes.push(`Başlık ${wc} kelime oldu; 13-14 olmalı, "Yeniden yaz" ile tekrar dene.`);
  }
  if (title && !gOk(title)) {
    const kept = title.split(",").map((x) => x.trim()).filter((x) => x && gOk(x));
    title = kept.join(", ");
    if (title.split(/\s+/).filter(Boolean).length < 5) {
      // hepsi gittiyse: cinsiyetsiz doğrulanmış etiketlerden kural başlığı
      title = buildRuleTitle({ tags: tags.filter((x) => gOk(x.k)).map((x) => ({ k: x.k, searches: x.searches })), mustWords: mustWords.filter((w) => gOk(w)), pre: personal === "photo" ? "Custom Photo" : personal !== "none" ? "Custom Name" : "", hookCands: [], okWord: () => false });
    }
    notes.push("Başlıktan cinsiyet/aile kelimesi geçen parça çıkarıldı (unisex tişört).");
  }
  if (isBlocked(title, opts.custom)) {
    // riskli kelime: slogan ve ek ifadeler olmadan, sadece doğrulanmış etiketlerden yeniden kur
    const safe = buildRuleTitle({ tags: tags.filter((x) => !isBlocked(x.k, opts.custom)).map((x) => ({ k: x.k, searches: x.searches })), mustWords: mustWords.filter((w) => !isBlocked(w, opts.custom)), pre: personal === "photo" ? "Custom Photo" : personal !== "none" ? "Custom Name" : "", hookCands: [], okWord: () => false });
    title = safe && !isBlocked(safe, opts.custom) ? safe : "";
    if (!title) notes.push("Başlıkta telif riskli kelime vardı; yeniden yazdır.");
  }
  if (title && !/comfort colors/i.test(title.split(" ").slice(0, 7).join(" "))) notes.push("Başlıkta 'Comfort Colors' başa yakın değil.");
  if (tags.length < MAX_TAGS) notes.push(`Şimdilik ${tags.length} doğrulanmış etiket var; eksikler için eRank'te ek arama yapılıyor.`);
  const lowN = tags.filter((t) => t.low).length;
  if (lowN) notes.push(`${lowN} etiket 13'e tamamlamak için arama/rakip kuralına uymayan (daha az aranan) kelimelerden seçildi.`);
  // Açıklamanın tasarıma özel kısmı: son etiketlerden en az 7'si doğal cümlelerle geçmeli
  const tagList = tags.map((t) => t.k);
  const need = Math.min(7, tagList.length);
  let intro = cleanText(r.intro ?? "");
  let print = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    const have = tagsInText(intro, tagList);
    const missingNow = tagList.filter((k) => !have.includes(k));
    const retryHint = attempt > 0 && have.length < need ? ` Your last try used only ${have.length} of them. This time you MUST include these exact phrases too: ${JSON.stringify(missingNow.slice(0, need - have.length + 2))}. Up to 5 sentences is fine.` : "";
    const c = await askJson<{ intro: string; print: string }>({
      system: `You write the design-specific part of an Etsy description for a US shop selling Comfort Colors tees. Write in plain, friendly American English.
INTRO: 2-4 sentences.${personal === "photo" ? " This is a CUSTOM PHOTO listing: say the buyer's own photo (and optional text) is printed in this style; do not describe the sample family as if they were in the product." : personal === "text" ? " This is a PERSONALIZED listing: say the buyer's own name/text is printed in this style." : ""} Describe what is drawn/written on this design, then say it is printed on a soft garment-dyed Comfort Colors tee, and who it is a fun gift for. You MUST use at least ${need} of these exact tag phrases word-for-word (same words, same order; normal capitalization like "Comfort Colors" is fine) where they read naturally: ${JSON.stringify(tagList)}. Do not list them; weave them into sentences. Do not use any phrase that would be false for this design.
PRINT: one short phrase describing the print style, e.g. "a full-color vintage-style print with soft, worn edges." (end with a period).
No prices, no shipping promises, no brand/celebrity/movie names, never the phrases "Most Likely To" or "Road Trip".${retryHint}`,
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
  // Yapay zekâ yine 7'ye ulaşmadıysa eksik etiketler tek doğal cümleyle eklenir (puan kartı: açıklamada en az 7 etiket)
  {
    const have = tagsInText(intro, tagList);
    if (intro && have.length < need) {
      const add = tagList.filter((k) => !have.includes(k)).slice(0, need - have.length);
      if (add.length) {
        const list = add.length === 1 ? add[0] : `${add.slice(0, -1).join(", ")} and ${add[add.length - 1]}`;
        intro = `${intro.replace(/\s+$/, "")} It fits right in with ${list} looks.`;
      }
    }
  }
  if (print && !/[.!]$/.test(print)) print += ".";
  if (opts.ccEnd) {
    const moved = moveCcToEnd(title);
    if (moved !== title) notes.push("Başlık kalıbı: rakiplerden öğrenilen (Comfort Colors sonda).");
    return { title: moved, tags, intro, print, notes };
  }
  return { title, tags, intro, print, notes };
}


/** 13 etikete ulaşmak için tasarımda gerçekten olan öğelerden yeni eRank aramaları önerir */
export async function moreSeeds(concept: string, words: string[], known: string[], custom: IpTerm[]): Promise<string[]> {
  const r = await askJson<{ seeds: string[] }>({
    system:
      "You help find Etsy tags for a Comfort Colors t-shirt design. Suggest 5 NEW short Etsy search phrases (2-3 words, lowercase English) that US shoppers type and that are TRUE for this design: built from what is actually drawn or written on it (objects, animals, season, mood, text theme) plus 'shirt' or 'tee'. Do not repeat or rephrase the known phrases. Never use brand, celebrity, movie, character names or trademarks.",
    user: JSON.stringify({ design_brief: concept, design_words: words, known }),
    schemaName: "more",
    schema: { type: "object", additionalProperties: false, required: ["seeds"], properties: { seeds: { type: "array", items: { type: "string" } } } },
    timeoutMs: 45000,
  }).catch(() => null);
  return [...new Set((r?.seeds ?? []).map(normKw))].filter((x) => x.split(" ").length >= 2 && x.length <= 40 && !isBlocked(x, custom) && !known.includes(x)).slice(0, 5);
}
