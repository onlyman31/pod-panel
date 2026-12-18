import { askJson } from "@/lib/openai";
import { ipCheck, type IpTerm } from "@/lib/trend-analysis";

/** Etiket kuralları (Ercan'ın kuralı): eRank'te en az 20 aylık arama, en fazla 20 karakter, en az 2 kelime */
export const TAG_MIN_SEARCHES = 20;
export const TAG_MAX_CHARS = 20;
export const MAX_TAGS = 13;

const EXTRA_BANNED = ["most likely to", "road trip"];

export type BankRow = { keyword: string; avg_searches: number; competition: number | null; chars: number };
export type SeoTag = { k: string; searches: number; competition: number | null };
export type SeoResult = {
  status: "ready" | "waiting" | "error";
  seeds: string[];
  title?: string;
  tags?: SeoTag[];
  description?: string;
  intro?: string;
  notes?: string[];
  pool?: number;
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

/** Tasarım konusundan eRank'te aranacak 3-4 tohum kelime */
export async function seedKeywords(concept: string, productLabel: string, custom: IpTerm[]): Promise<string[]> {
  const r = await askJson<{ seeds: string[] }>({
    system:
      "You are an Etsy SEO expert for a US print-on-demand shop that sells only Comfort Colors t-shirts. Given a design brief, return 3 or 4 short Etsy search phrases (2-4 words, lowercase, English) that real US shoppers type to find exactly this kind of shirt. Use the main theme + 'shirt' (e.g. 'valentines day shirt', 'funny valentine shirt', 'love letter shirt'). Each phrase must be a different angle (occasion, style/humor, main subject, recipient/gift). Never use brand, team, celebrity, character, movie, song names or any trademark.",
    user: JSON.stringify({ product: productLabel, design_brief: concept }),
    schemaName: "seeds",
    schema: { type: "object", additionalProperties: false, required: ["seeds"], properties: { seeds: { type: "array", items: { type: "string" } } } },
    timeoutMs: 60000,
  });
  const out: string[] = [];
  for (const s of r.seeds ?? []) {
    const n = normKw(s);
    if (n.split(" ").length >= 2 && n.length <= 60 && !isBlocked(n, custom) && !out.includes(n)) out.push(n);
  }
  return out.slice(0, 4);
}

/** Banktaki doğrulanmış kelimelerden başlık, etiket ve açıklama yazar; etiketleri sunucuda tekrar denetler */
export async function writeSeo(opts: {
  concept: string;
  productLabel: string;
  pool: BankRow[];
  usedLeads: string[];
  custom: IpTerm[];
}): Promise<{ title: string; tags: SeoTag[]; intro: string; notes: string[] }> {
  const notes: string[] = [];
  const tagPool = opts.pool.filter(
    (r) => r.avg_searches >= TAG_MIN_SEARCHES && r.keyword.length <= TAG_MAX_CHARS && r.keyword.includes(" ") && !isBlocked(r.keyword, opts.custom),
  );
  const titlePool = opts.pool.filter((r) => r.avg_searches >= TAG_MIN_SEARCHES && !isBlocked(r.keyword, opts.custom)).slice(0, 120);
  const fmt = (r: BankRow) => `${r.keyword} | searches ${r.avg_searches} | competition ${r.competition ?? "?"}`;

  const r = await askJson<{ title: string; tags: string[]; intro: string }>({
    system: `You write Etsy SEO for a US shop selling Comfort Colors t-shirts. Use ONLY the verified eRank keywords given; never invent keywords.
TAGS: choose up to 13 tags, copied EXACTLY from TAG_CANDIDATES (character-for-character). Only tags that truly describe THIS design. Order: product-specific first, then design style/theme, then gift/recipient tags. Prefer higher searches with lower competition. Do not pick near-duplicates (e.g. both "valentine shirt" and "valentines shirt"). If fewer than 13 relevant candidates exist, return fewer — never pad with irrelevant tags.
TITLE: 13-14 words, max 140 characters, built from TITLE_KEYWORDS phrases that fit this design, most important keyword first. Include "Comfort Colors" within the first 5 words. The title must NOT start with any of these openings already used by other listings: ${JSON.stringify(opts.usedLeads)}. Natural and readable, no keyword spam, no word repeated more than twice, separate phrases with commas only.
INTRO: 2-3 friendly English sentences for the top of the description, describing the design and who it is a gift for. No price, no promises about shipping speed.
Never use brand, team, celebrity, character, movie, song names or trademarks, the phrases "Most Likely To" or "Road Trip".`,
    user: JSON.stringify({
      product: opts.productLabel,
      design_brief: opts.concept,
      TAG_CANDIDATES: tagPool.slice(0, 150).map(fmt),
      TITLE_KEYWORDS: titlePool.map(fmt),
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
  const tags: SeoTag[] = [];
  for (const t of r.tags ?? []) {
    const row = byKw.get(normKw(t));
    if (!row) {
      notes.push(`"${t}" eRank verisi olmadığı için çıkarıldı`);
      continue;
    }
    if (tags.some((x) => x.k === row.keyword)) continue;
    tags.push({ k: row.keyword, searches: row.avg_searches, competition: row.competition });
    if (tags.length >= MAX_TAGS) break;
  }
  let title = (r.title ?? "").replace(/\s+/g, " ").trim().slice(0, 140);
  if (isBlocked(title, opts.custom)) {
    notes.push("Başlıkta telif riskli kelime vardı; yeniden yazdır.");
    title = "";
  }
  if (title && !/comfort colors/i.test(title.split(" ").slice(0, 6).join(" "))) notes.push("Başlıkta 'Comfort Colors' başa yakın değil.");
  if (tags.length < MAX_TAGS) notes.push(`Kurallara uyan ${tags.length} etiket bulundu; boş kalanlar uydurma etiketle doldurulmadı.`);
  return { title, tags, intro: (r.intro ?? "").trim(), notes };
}
