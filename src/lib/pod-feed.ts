import "server-only";
import { askJson } from "@/lib/openai";
import { CARD_CATEGORIES, DEMAND, IP_RISK, LIFESPAN, ipRulesText, type Concept } from "@/lib/trend-cards";
import type { IpTerm, TrendRow } from "@/lib/trend-analysis";
import { upcomingEvents } from "@/lib/us-calendar";

/**
 * Günlük POD trend akışı (PodMate benzeri): haber değil, kültür olayı.
 * Sinyaller: Spotify ABD günlük listesi, Billboard/Variety/E!/TMZ/ESPN başlıkları, Google Trends aramaları,
 * ABD özel gün takvimi + yapay zekânın internet araştırması. Her olay ayrı bir kart; her gün baştan.
 */

export const URGENCY = ["bugun", "bu_hafta", "birkac_hafta", "sezonluk"] as const;

export type FeedCard = {
  key: string;
  title_en: string;
  title_tr: string;
  summary_tr: string;
  category: (typeof CARD_CATEGORIES)[number];
  source_label: string;
  source_url: string;
  trend_score: number;
  pod_score: number;
  demand: (typeof DEMAND)[number];
  ip_risk: (typeof IP_RISK)[number];
  ip_note: string;
  lifespan: (typeof LIFESPAN)[number];
  urgency: (typeof URGENCY)[number];
  peak_date: string;
  fast_tr: string;
  lasting_tr: string;
  concepts: Concept[];
};

const UA = { "User-Agent": "Mozilla/5.0 (compatible; PODPanel/1.0)" };

async function getText(url: string, ms = 12000) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms), cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

/** kworb.net: Spotify ABD günlük ilk 25 (sanatçı - şarkı) */
async function spotifyUS(): Promise<string[]> {
  try {
    const html = await getText("https://kworb.net/spotify/country/us_daily.html");
    const out: string[] = [];
    const clean = (x: string) => x.replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').trim();
    const re = /artist\/[^"']+["'][^>]*>([^<]+)<\/a>\s*-\s*<a[^>]*track\/[^"']+["'][^>]*>([^<]+)<\/a>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) && out.length < 25) out.push(`${clean(m[1])} - ${clean(m[2])}`);
    return out;
  } catch {
    return [];
  }
}

export type FeedSignals = { spotify: string[]; headlines: string[]; searches: string[]; occasions: string[] };

/** Ham sinyalleri toplar: son 36 saatin eğlence/spor başlıkları, Google aramaları, Spotify, takvim */
export async function gatherSignals(rows: TrendRow[]): Promise<FeedSignals> {
  const spotify = await spotifyUS();
  const seen = new Set<string>();
  const headlines: string[] = [];
  for (const r of rows) {
    if (r.kind !== "news") continue;
    if (!["eglence", "spor", "gundem", "teknoloji", "bilim"].includes(r.category)) continue;
    const t = r.title.replace(/\s+/g, " ").trim();
    const k = t.toLowerCase().slice(0, 60);
    if (seen.has(k)) continue;
    seen.add(k);
    headlines.push(`[${r.source}] ${t}`);
    if (headlines.length >= 160) break;
  }
  const searches = rows
    .filter((r) => r.kind === "search")
    .sort((a, b) => (b.traffic ?? 0) - (a.traffic ?? 0))
    .slice(0, 40)
    .map((r) => `${r.title}${r.traffic ? ` (${r.traffic}+ aramalar)` : ""}`);
  const occasions = upcomingEvents(new Date(), 60).map((e) => `${e.name} (${e.date.toISOString().slice(0, 10)})`);
  return { spotify, headlines, searches, occasions };
}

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
        required: [
          "key", "title_en", "title_tr", "summary_tr", "category", "source_label", "source_url", "trend_score", "pod_score",
          "demand", "ip_risk", "ip_note", "lifespan", "urgency", "peak_date", "fast_tr", "lasting_tr", "concepts",
        ],
        properties: {
          key: { type: "string" },
          title_en: { type: "string" },
          title_tr: { type: "string" },
          summary_tr: { type: "string" },
          category: { type: "string", enum: [...CARD_CATEGORIES] },
          source_label: { type: "string" },
          source_url: { type: "string" },
          trend_score: { type: "integer" },
          pod_score: { type: "integer" },
          demand: { type: "string", enum: [...DEMAND] },
          ip_risk: { type: "string", enum: [...IP_RISK] },
          ip_note: { type: "string" },
          lifespan: { type: "string", enum: [...LIFESPAN] },
          urgency: { type: "string", enum: [...URGENCY] },
          peak_date: { type: "string" },
          fast_tr: { type: "string" },
          lasting_tr: { type: "string" },
          concepts: {
            type: "array",
            items: { type: "object", additionalProperties: false, required: ["en", "tr"], properties: { en: { type: "string" }, tr: { type: "string" } } },
          },
        },
      },
    },
  },
};

/** Günün POD trend akışını yazar (internet araştırmasıyla). 25 civarı, birbirinden farklı, somut olay. */
export async function writePodFeed(sig: FeedSignals, custom: IpTerm[], today: string, apiKey?: string): Promise<FeedCard[]> {
  const system = `TODAY IS ${today}. You build the daily "POD trend feed" for a US Etsy print-on-demand seller (mostly Comfort Colors t-shirts, also long sleeves). The seller is Turkish and does NOT read English: every *_tr field must be natural Turkish.

Goal: like a trend radar for POD sellers — list 25 DIFFERENT, SPECIFIC, CURRENT moments Americans are talking about RIGHT NOW (last 72 hours) or that are coming up within 45 days, each as one card. Think pop culture first: music charts and songs going viral, movies/streaming/box office, TV moments, viral internet moments and memes, sports moments (generic angle only), holidays and seasonal moments, weather/winter, food and drink trends, pets, school/teacher/nurse/work culture, family and parenting moments, faith and kindness moments. Use the signals below AND search the web to find more and to confirm facts and numbers. Avoid: tragedies with victims, crimes, lawsuits, dry politics and elections. A notable death of a beloved artist, actor, musician or athlete IS allowed as one card: a nameless, faceless generic tribute angle (era, genre, feeling), ip_risk yuksek, and ip_note must forbid the name, face, signature, lyrics, quotes and titles. Other limits (at most 1 political card, only if there is a positive, non-partisan generic angle).

Card rules:
- title_en: a concrete headline of the actual event with a number when possible, like a news-style trend feed (e.g. "Nine Million Plays in a Day — A Holiday Classic Tops Global Charts"). It MUST name the real song, artist, film, show, team or person so the seller knows exactly what is trending (names are fine in headlines and summaries — only the design concepts must avoid them). Never write vague headlines like "a holiday classic" or "a period drama".
- title_tr: same headline in Turkish.
- summary_tr: 2-3 Turkish sentences: what happened, why it matters to US buyers now, which IP-SAFE generic POD angle could sell (who buys it).
- source_label: the main source (e.g. "Billboard", "Spotify ABD", "Google Trends", "Box Office", "ESPN", "TikTok", "Takvim"); source_url: a real URL you found ("" if none).
- trend_score 1-100 = how hot right now in the US. pod_score 1-10 = how well IP-SAFE generic designs inspired by it could sell on Etsy within its lifespan (judge the best generic angle — mood, joke, saying, occasion, fan feeling — never the protected names).
- demand, ip_risk (risk of the TOPIC itself being protected names/logos), ip_note (Turkish: what to avoid), lifespan, urgency (bugun = design today; bu_hafta; birkac_hafta; sezonluk), peak_date YYYY-MM-DD.
- fast_tr: Turkish, 1 sentence — the quick play (today/this week, e.g. with ads) or "Değmez: ..." if not worth it.
- lasting_tr: Turkish, 1 sentence — an evergreen generic slogan/angle that can sell for weeks, or "Yok".
- concepts: exactly 4 IP-safe design concepts. "en" = precise English art-direction brief for an image model describing ONLY the artwork (layout, exact final text in quotes, typography, illustration subject, palette, vibe). No product type words, no placeholders like [NAME], no protected names/logos/lyrics/titles. "tr" = Turkish translation.
- key: short lowercase English slug of the event.
- MIX (mandatory): at least 12 cards must be specific pop-culture / viral moments from the last 72 hours (a named song or artist climbing charts, a movie or series release/box office result, a TV/streaming moment, a viral TikTok/meme/phrase, a celebrity or sports moment with a generic angle) — each with a real source_url. At most 7 cards may be calendar/holiday/seasonal items, and at most 2 about weather. Do not write vague cards like "shoppers are still looking for gifts" — every card must be one concrete, nameable event or moment.
- Order by pod_score * trend_score descending. All 25 cards must be about different events.
IP RULES: ${ipRulesText(custom)}`;
  const user = JSON.stringify({
    spotify_us_daily_top: sig.spotify,
    us_headlines_last_36h: sig.headlines,
    google_trends_searches: sig.searches,
    upcoming_us_occasions_60_days: sig.occasions,
  });
  const ask = (model?: string) =>
    askJson<{ cards: FeedCard[] }>({ system, user, schemaName: "pod_feed", schema, timeoutMs: 240000, model, webSearch: true, apiKey });
  let r: { cards: FeedCard[] };
  try {
    r = await ask();
  } catch {
    r = await ask("gpt-6.2-sol");
  }
  const day = today.replace(/-/g, "");
  const seen = new Set<string>();
  return (r.cards ?? [])
    .map((c) => ({
      ...c,
      key: `feed:${day}:` + c.key.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50),
      pod_score: Math.max(1, Math.min(10, Math.round(c.pod_score))),
      trend_score: Math.max(1, Math.min(99, Math.round(c.trend_score))),
      source_url: /^https?:\/\//.test(c.source_url) ? c.source_url.slice(0, 500) : "",
      peak_date: /^\d{4}-\d{2}-\d{2}$/.test(c.peak_date) ? c.peak_date : "",
      concepts: (c.concepts ?? []).slice(0, 4),
    }))
    .filter((c) => !seen.has(c.key) && seen.add(c.key))
    .slice(0, 30);
}

/** Kart satırı (trend_cards) — hem zamanlanmış hem elle yenilemede aynı */
export function feedRow(c: FeedCard) {
  return {
    topic_key: c.key,
    title_en: c.title_en.slice(0, 200),
    title_tr: c.title_tr.slice(0, 200),
    summary_tr: c.summary_tr.slice(0, 1500),
    category: c.category,
    sources: c.source_label ? [c.source_label.slice(0, 40)] : [],
    headlines: c.source_url ? [{ title: c.title_en.slice(0, 200), link: c.source_url, source: c.source_label.slice(0, 40), at: new Date().toISOString() }] : [],
    trend_score: c.trend_score,
    pod_score: c.pod_score,
    demand: c.demand,
    ip_risk: c.ip_risk,
    ip_note: c.ip_note.slice(0, 400),
    lifespan: c.lifespan,
    peak_date: c.peak_date || null,
    concepts: c.concepts,
    traffic: null,
    hot: false,
    fast_tr: c.fast_tr.slice(0, 600),
    lasting_tr: c.lasting_tr.slice(0, 600),
    source_label: c.source_label.slice(0, 40),
    source_url: c.source_url,
    urgency: c.urgency,
  };
}
