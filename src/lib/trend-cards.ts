import "server-only";
import { askJson } from "@/lib/openai";
import { BUILTIN_RED, type IpTerm, type Topic } from "@/lib/trend-analysis";
import { PRODUCTS, type ProductType } from "@/lib/products";

export const DEMAND = ["viral", "yuksek", "orta", "dusuk"] as const;
export const IP_RISK = ["yok", "dusuk", "orta", "yuksek"] as const;
export const LIFESPAN = ["cok_kisa", "birkac_gun", "birkac_hafta", "sezonluk", "surekli"] as const;
export const CARD_CATEGORIES = ["spor", "eglence", "ozel_gun", "politika", "kultur", "teknoloji", "hayvan_doga", "mizah", "is", "dunya", "gundem"] as const;

export type Concept = { en: string; tr: string };
export type AiCard = {
  key: string;
  title_en: string;
  title_tr: string;
  summary_tr: string;
  category: (typeof CARD_CATEGORIES)[number];
  pod_score: number;
  demand: (typeof DEMAND)[number];
  ip_risk: (typeof IP_RISK)[number];
  ip_note: string;
  lifespan: (typeof LIFESPAN)[number];
  peak_date: string;
  concepts: Concept[];
};

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["cards"],
  properties: {
    cards: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "title_en", "title_tr", "summary_tr", "category", "pod_score", "demand", "ip_risk", "ip_note", "lifespan", "peak_date", "concepts"],
        properties: {
          key: { type: "string" },
          title_en: { type: "string" },
          title_tr: { type: "string" },
          summary_tr: { type: "string" },
          category: { type: "string", enum: [...CARD_CATEGORIES] },
          pod_score: { type: "integer" },
          demand: { type: "string", enum: [...DEMAND] },
          ip_risk: { type: "string", enum: [...IP_RISK] },
          ip_note: { type: "string" },
          lifespan: { type: "string", enum: [...LIFESPAN] },
          peak_date: { type: "string" },
          concepts: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["en", "tr"],
              properties: { en: { type: "string" }, tr: { type: "string" } },
            },
          },
        },
      },
    },
  },
};

export function ipRulesText(custom: IpTerm[]) {
  const base = BUILTIN_RED.map((t) => t.term).join(", ");
  const extra = custom.map((c) => `${c.term}${c.level === "orange" ? " (caution)" : ""}`).join(", ");
  return `Never use: brand names, logos, trademarks, sports team/league names or logos, player or celebrity names or likenesses, copyrighted characters, movie/TV/song titles or lyrics, the red cross / medical cross symbol, recognizable vehicle silhouettes (VW bus/van, Beetle, Airstream), the phrases "Most Likely To" and "Road Trip". Known risky terms: ${base}${extra ? ". Seller's own list: " + extra : ""}.`;
}

const SYSTEM = (rules: string, today: string) => `TODAY IS ${today}. All dates and timing must be relative to today.
You are a senior print-on-demand (POD) trend analyst for a US Etsy seller whose shops sell mostly Comfort Colors t-shirts (short and long sleeve) to American buyers, with some other shops selling other POD products. The seller is Turkish and does NOT read English: every *_tr field must be natural Turkish.

For each news/search topic you get (with real headlines from US outlets), produce one card:
- key: copy the given key exactly.
- title_en: a short catchy English trend headline (max 12 words), like a trend feed.
- title_tr: the same headline in Turkish.
- summary_tr: 2-4 Turkish sentences: what happened, why Americans care right now, and what kind of POD product/angle could sell (who would buy it, as a gift or for themselves). Be honest when it is a weak POD topic.
- category: best fit.
- pod_score: 1-10, how well IP-SAFE GENERIC designs INSPIRED by this topic could sell on Etsy within its lifespan. The topic itself may involve teams, brands, shows or celebrities — that is fine: judge the best generic angle that uses none of those names (the mood, the joke, the occasion, the fan feeling, the saying, the lifestyle). E.g. a team's comeback win -> generic "Game Day / comeback season" designs can still score 6-8. Crimes, disasters with victims, lawsuits and dry politics/finance with no positive generic angle score 1-3. A notable death of a beloved artist, actor, musician or athlete is NOT automatically low: fans quickly buy tribute-mood items — score the best generic tribute angle (the era, the genre, the feeling, e.g. a nameless 'legends never die' or 'forever in our playlist' style), set ip_risk to yuksek, and in ip_note warn that the person's name, face, signature, lyrics, quotes and song/film titles are strictly forbidden (right of publicity — very fast takedowns).
- demand: viral | yuksek (high) | orta (medium) | dusuk (low) — expected buyer interest.
- ip_risk: yok | dusuk | orta | yuksek — how many protected names/logos/characters are tied to this topic (= what the seller must NOT use). It does not lower pod_score; it only warns.
- ip_note: one Turkish sentence: which exact names, logos, phrases must never appear, and the safe generic angle to use instead.
- lifespan: cok_kisa (1-2 days) | birkac_gun (days) | birkac_hafta (weeks) | sezonluk (tied to a holiday/season that peaks on a date and then stops selling until next year — e.g. Christmas, Valentine's, Halloween) | surekli (evergreen: sells all year, e.g. dog mom humor, coffee, hobbies). A holiday is NEVER "surekli".
- peak_date: if the topic peaks or ends on a specific date (holiday, event, season end), give the NEXT such date after today as YYYY-MM-DD; otherwise "". Etsy listings need about 3-6 weeks to rank: if the peak is less than 21 days away, say in summary_tr that it is too late for this season (and that it can be prepared for next year).
- concepts: exactly 4 IP-safe design concepts. "en" = a precise English art-direction brief for an image model describing ONLY the artwork (layout, exact text in quotes in English, typography style, illustration subject, palette, vibe; generic subjects only). Do NOT name a product type (no "mug", "ornament", "sweatshirt", "poster", "tote") — the seller picks the product later. The artwork must be COMPLETE and print-ready: never use placeholders or brackets like [NAME], [YEAR], [DATE], [CITY]; no personalization fields — write the final text. "tr" = Turkish translation so the seller understands it. Make the 4 concepts clearly different (typography-only, illustration+text, vintage/retro badge, humorous). Concepts must NEVER contain the protected names/logos of the topic; build them on the generic mood/joke/occasion instead. If the topic is weak, still give the best safe generic angle.

IP RULES (mandatory for concepts): ${rules}`;

export async function writeCards(topics: Topic[], custom: IpTerm[], today: string): Promise<AiCard[]> {
  const items = topics.map((t) => ({
    key: t.key,
    topic: t.label,
    category_hint: t.category,
    sources: t.sources.length,
    google_searches: t.traffic,
    headlines: t.headlines.slice(0, 5).map((h) => `${h.source}: ${h.title}`),
  }));
  const r = await askJson<{ cards: AiCard[] }>({
    system: SYSTEM(ipRulesText(custom), today),
    user: JSON.stringify({ topics: items }),
    schemaName: "trend_cards",
    schema,
    timeoutMs: 120000,
  });
  const keys = new Set(topics.map((t) => t.key));
  return (r.cards ?? [])
    .filter((c) => keys.has(c.key))
    .map((c) => ({ ...c, pod_score: Math.max(1, Math.min(10, Math.round(c.pod_score))), concepts: c.concepts.slice(0, 4) }));
}

/** Bir kart için yeni konseptler ister (Geliştir / Yeniden yaz) */
export async function rewriteConcepts(card: { title_en: string; summary_tr: string }, custom: IpTerm[], hint: string): Promise<Concept[]> {
  const r = await askJson<{ concepts: Concept[] }>({
    system: `You write IP-safe print-on-demand design concepts for a US Etsy seller. Return exactly 4 different concepts. "en" = precise English art-direction brief for an image model describing ONLY the artwork (layout, exact text in quotes, typography, subject, palette). Never name a product type (no mug, ornament, poster, sweatshirt, tote, t-shirt). The artwork must be COMPLETE and print-ready: never use placeholders or brackets like [NAME], [YEAR], [DATE], [CITY]; no personalization fields — write the final text. "tr" = Turkish translation. IP RULES: ${ipRulesText(custom)}`,
    user: JSON.stringify({ trend: card.title_en, context_tr: card.summary_tr, seller_wish_tr: hint || "(yok)" }),
    schemaName: "concepts",
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["concepts"],
      properties: {
        concepts: {
          type: "array",
          items: { type: "object", additionalProperties: false, required: ["en", "tr"], properties: { en: { type: "string" }, tr: { type: "string" } } },
        },
      },
    },
  });
  return (r.concepts ?? []).slice(0, 4);
}

export { PRODUCTS, type ProductType };

export const QUALITIES = {
  low: "Taslak (en ucuz)",
  medium: "Normal",
  high: "Yüksek (en pahalı)",
} as const;
export type Quality = keyof typeof QUALITIES;

export function buildImagePrompt(product: ProductType, concept: string, custom: IpTerm[]) {
  const p = PRODUCTS[product];
  return [
    `Create a print-ready graphic design for ${p.hint}, for print-on-demand.`,
    `Design brief: ${concept}`,
    `IMPORTANT: this artwork is for ${p.hint}. If the brief mentions any other product (mug, ornament, poster, sweatshirt, sticker, etc.), ignore that word and design it for this product only. If the brief contains bracketed placeholders like [NAME] or [YEAR], leave that line out completely — never draw brackets or placeholder words.`,
    p.transparent
      ? "Isolated artwork on a fully transparent background. Do NOT draw a shirt, mug, mockup, model, product photo, frame or background color."
      : "Complete poster artwork with its own background. No frame, no mockup, no wall.",
    "Style: professional bestseller-quality Etsy design, clean crisp edges, strong contrast that reads well on both light and dark garments, limited cohesive palette, no tiny details that would not print. Any text must be in English and spelled exactly as given in quotes, no extra words. No watermark, no signature.",
    `IP safety (mandatory): ${ipRulesText(custom)}`,
  ].join("\n");
}

export type ResearchCard = AiCard & { trend_score: number; evidence: { source: string; title: string; url: string }[] };

const researchSchema = (() => {
  const base = (schema.properties.cards.items as { properties: Record<string, unknown>; required: string[] });
  return {
    type: "object",
    additionalProperties: false,
    required: ["cards"],
    properties: {
      cards: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: [...base.required, "trend_score", "evidence"],
          properties: {
            ...base.properties,
            trend_score: { type: "integer" },
            evidence: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["source", "title", "url"],
                properties: { source: { type: "string" }, title: { type: "string" }, url: { type: "string" } },
              },
            },
          },
        },
      },
    },
  };
})();

/**
 * İnternette arama yaparak ABD'de şu an POD olarak satabilecek yükselen konuları bulur
 * (Matesy'deki "Perplexity" kaynağının karşılığı).
 */
export async function researchCards(custom: IpTerm[], occasions: string[], today: string): Promise<ResearchCard[]> {
  const system =
    SYSTEM(ipRulesText(custom), today) +
    `

RESEARCH MODE: Use web search. Today is ${today}. Find 15 DIFFERENT topics that are rising in the United States RIGHT NOW (last 1-14 days) and could sell as print-on-demand merch on Etsy within their lifespan. Look beyond hard news: viral memes and slang, TikTok/Reddit/X culture moments, seasonal and holiday moods, upcoming occasions, hobbies and lifestyle trends, new sayings, weather/nature events, pet and animal trends, family/teacher/nurse/occupation humor, music charts and box-office moments (only as generic themes), trending shirt themes on Etsy/Amazon. Avoid pure politics, crimes, tragedies with victims and anything that only works with a protected name or logo. A notable death of a beloved artist/celebrity may be included only as a nameless generic tribute angle with ip_risk yuksek.
Set key to a short lowercase english slug. trend_score: 0-100 how hot it is now in the US. evidence: 1-3 real pages you found (site name, page title, url).
Upcoming US occasions in the design window: ${occasions.join("; ") || "none"}.`;
  const ask = (model: string) =>
    askJson<{ cards: ResearchCard[] }>({
      system,
      user: "Research now and return the cards.",
      schemaName: "trend_research",
      schema: researchSchema,
      timeoutMs: 200000,
      model,
      webSearch: true,
    });
  let r: { cards: ResearchCard[] };
  try {
    r = await ask("gpt-6-luna");
  } catch {
    r = await ask("gpt-6.2-sol");
  }
  return (r.cards ?? []).map((c) => ({
    ...c,
    key: "ai:" + c.key.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60),
    pod_score: Math.max(1, Math.min(10, Math.round(c.pod_score))),
    trend_score: Math.max(1, Math.min(99, Math.round(c.trend_score))),
    concepts: c.concepts.slice(0, 4),
    evidence: (c.evidence ?? []).filter((e) => /^https?:\/\//.test(e.url)).slice(0, 3),
  }));
}

export type Pick = {
  card_id: string;
  product: ProductType;
  score: number;
  why_tr: string;
  family_tr: string;
  group_tr: string;
  timing_tr: string;
};

/** Adaylar arasından bugün üretilecek en iyi 5 trendi seçer (satış verisi + Esra Hoca kuralları) */
export async function pickToday(
  candidates: { id: string; title_en: string; title_tr: string; summary_tr: string; pod_score: number; trend_score: number; demand: string; lifespan: string; peak_date: string | null; ip_risk: string; category: string }[],
  sales: string,
  occasions: string,
  shop: { name: string; products: ProductType[] },
  today: string,
): Promise<Pick[]> {
  const allowed = shop.products.length ? shop.products : (["tshirt"] as ProductType[]);
  const r = await askJson<{ picks: Pick[] }>({
    system: `You are the production planner for the US Etsy print-on-demand shop "${shop.name}". This shop sells ONLY these products: ${allowed.map((k) => PRODUCTS[k].label).join(", ")}. Recommend only from these. The owner is Turkish: every *_tr field must be natural, short Turkish.
Choose the 5 best trends to design TODAY from the candidates and rank them. Decide with these rules, in order:
1) Etsy timing (TODAY IS ${today}): a new listing needs ~3-6 weeks to rank. Never pick a topic whose peak_date is less than 21 days away (it is too late for this season). Prefer "surekli" (evergreen), "birkac_hafta", or "sezonluk" topics whose peak_date is 4+ weeks away. In timing_tr give a real date after today.
2) High pod_score (IP-safe generic potential) and real demand.
3) Fit with what this shop already sells (its sales data: product types, colors) — recommend the best product among the allowed ones.
4) The owner's teacher's rules: prefer ideas that can become a PRODUCT FAMILY (same idea in several styles, or same style with several animals/occupations), and ideas that bring GROUP/MATCHING orders (family, teacher/school team, office team, friends).
5) Variety: don't pick 5 near-identical topics.
Fields: card_id (copy exactly), product (one of: ${allowed.join("|")}), score 1-100, why_tr (1-2 sentences why this one now), family_tr (one concrete product-family idea), group_tr (one concrete group-order idea, or "" if none), timing_tr (e.g. "3 hafta ömrü var, bu hafta listele").`,
    user: JSON.stringify({ shop_sales_last_30_days: sales, upcoming_occasions: occasions, candidates }),
    schemaName: "daily_picks",
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["picks"],
      properties: {
        picks: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["card_id", "product", "score", "why_tr", "family_tr", "group_tr", "timing_tr"],
            properties: {
              card_id: { type: "string" },
              product: { type: "string", enum: allowed },
              score: { type: "integer" },
              why_tr: { type: "string" },
              family_tr: { type: "string" },
              group_tr: { type: "string" },
              timing_tr: { type: "string" },
            },
          },
        },
      },
    },
  });
  const ids = new Set(candidates.map((c) => c.id));
  return (r.picks ?? []).filter((p) => ids.has(p.card_id)).slice(0, 5);
}

export type HotCard = AiCard & { fast_tr: string; lasting_tr: string };

/** Bugün patlayan olaylar için kart: hızlı yol (reklamla) ve kalıcı slogan potansiyeli */
export async function writeHotCards(topics: Topic[], custom: IpTerm[], today: string, apiKey: string): Promise<HotCard[]> {
  const base = schema.properties.cards.items as { properties: Record<string, unknown>; required: string[] };
  const hotSchema = {
    type: "object",
    additionalProperties: false,
    required: ["cards"],
    properties: {
      cards: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: [...base.required, "fast_tr", "lasting_tr"],
          properties: { ...base.properties, fast_tr: { type: "string" }, lasting_tr: { type: "string" } },
        },
      },
    },
  };
  const items = topics.map((t) => ({
    key: t.key,
    topic: t.label,
    category_hint: t.category,
    sources: t.sources.length,
    google_searches: t.traffic,
    headlines: t.headlines.slice(0, 5).map((h) => `${h.source}: ${h.title}`),
  }));
  const r = await askJson<{ cards: HotCard[] }>({
    apiKey,
    system:
      SYSTEM(ipRulesText(custom), today) +
      `

HOT NEWS MODE: these topics EXPLODED in the US in the last 24 hours (politics, sports, entertainment, viral moments). Organic Etsy ranking is too slow for them, so also write:
- fast_tr: Turkish, 1-2 sentences: the fast path — is it worth designing TODAY and publishing TOMORROW with Etsy Ads to catch the spike? Say clearly "değmez" if the spike is too short, too sad, or only works with protected names.
- lasting_tr: Turkish, 1 sentence: is there a LASTING angle — a phrase/saying, joke or feeling born from this event that people may keep using for weeks (IP-safe, without names)? If none, say so.
Politics: never use politicians' names, faces, campaign slogans or party logos; only generic, non-hateful humor or civic themes. Crimes and tragedies with victims: pod_score 1, fast_tr "değmez". Notable deaths of artists/celebrities: do NOT hide them — follow the tribute rule above, and in fast_tr say clearly that only nameless, faceless generic tribute designs are allowed.`,
    user: JSON.stringify({ topics: items }),
    schemaName: "hot_cards",
    schema: hotSchema,
    timeoutMs: 150000,
  });
  const keys = new Set(topics.map((t) => t.key));
  return (r.cards ?? [])
    .filter((c) => keys.has(c.key))
    .map((c) => ({ ...c, pod_score: Math.max(1, Math.min(10, Math.round(c.pod_score))), concepts: c.concepts.slice(0, 4) }));
}
