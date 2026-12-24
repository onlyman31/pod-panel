import "server-only";
import { XMLParser } from "fast-xml-parser";

export type TrendCategory = "gundem" | "politika" | "spor" | "eglence" | "is" | "teknoloji" | "bilim" | "saglik" | "dunya";

export type Feed = { source: string; category: TrendCategory; url: string; kind?: "news" | "search" | "social" };

const GN = (topic: string) =>
  `https://news.google.com/news/rss/headlines/section/topic/${topic}?hl=en-US&gl=US&ceid=US:en`;

/** Herkese açık ABD haber/gündem akışları. Çalışmayan kaynak taramayı durdurmaz, raporda "alınamadı" görünür. */
export const FEEDS: Feed[] = [
  // Google
  { source: "Google Trends", category: "gundem", url: "https://trends.google.com/trending/rss?geo=US", kind: "search" },
  { source: "Google News", category: "gundem", url: "https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en" },
  { source: "Google News", category: "gundem", url: GN("NATION") },
  { source: "Google News", category: "dunya", url: GN("WORLD") },
  { source: "Google News", category: "is", url: GN("BUSINESS") },
  { source: "Google News", category: "teknoloji", url: GN("TECHNOLOGY") },
  { source: "Google News", category: "eglence", url: GN("ENTERTAINMENT") },
  { source: "Google News", category: "spor", url: GN("SPORTS") },
  { source: "Google News", category: "bilim", url: GN("SCIENCE") },
  { source: "Google News", category: "saglik", url: GN("HEALTH") },
  // Genel haber
  { source: "CNN", category: "gundem", url: "http://rss.cnn.com/rss/cnn_topstories.rss" },
  { source: "CNN", category: "politika", url: "http://rss.cnn.com/rss/cnn_allpolitics.rss" },
  { source: "Fox News", category: "gundem", url: "https://moxie.foxnews.com/google-publisher/latest.xml" },
  { source: "Fox News", category: "politika", url: "https://moxie.foxnews.com/google-publisher/politics.xml" },
  { source: "Fox News", category: "spor", url: "https://moxie.foxnews.com/google-publisher/sports.xml" },
  { source: "Fox News", category: "eglence", url: "https://moxie.foxnews.com/google-publisher/entertainment.xml" },
  { source: "NBC News", category: "gundem", url: "https://feeds.nbcnews.com/nbcnews/public/news" },
  { source: "CBS News", category: "gundem", url: "https://www.cbsnews.com/latest/rss/main" },
  { source: "CBS News", category: "politika", url: "https://www.cbsnews.com/latest/rss/politics" },
  { source: "ABC News", category: "gundem", url: "https://abcnews.go.com/abcnews/topstories" },
  { source: "ABC News", category: "politika", url: "https://abcnews.go.com/abcnews/politicsheadlines" },
  { source: "NPR", category: "gundem", url: "https://feeds.npr.org/1001/rss.xml" },
  { source: "NPR", category: "politika", url: "https://feeds.npr.org/1014/rss.xml" },
  { source: "New York Times", category: "gundem", url: "https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml" },
  { source: "New York Times", category: "politika", url: "https://rss.nytimes.com/services/xml/rss/nyt/Politics.xml" },
  { source: "New York Times", category: "eglence", url: "https://rss.nytimes.com/services/xml/rss/nyt/Arts.xml" },
  { source: "Washington Post", category: "gundem", url: "https://feeds.washingtonpost.com/rss/national" },
  { source: "Washington Post", category: "politika", url: "https://feeds.washingtonpost.com/rss/politics" },
  { source: "Axios", category: "gundem", url: "https://api.axios.com/feed/" },
  { source: "Politico", category: "politika", url: "https://rss.politico.com/politics-news.xml" },
  { source: "The Hill", category: "politika", url: "https://thehill.com/homenews/feed/" },
  // Spor
  { source: "ESPN", category: "spor", url: "https://www.espn.com/espn/rss/news" },
  { source: "ESPN", category: "spor", url: "https://www.espn.com/espn/rss/nfl/news" },
  { source: "ESPN", category: "spor", url: "https://www.espn.com/espn/rss/nba/news" },
  { source: "CBS Sports", category: "spor", url: "https://www.cbssports.com/rss/headlines/" },
  { source: "Yahoo Sports", category: "spor", url: "https://sports.yahoo.com/rss/" },
  // Eğlence / magazin
  { source: "Billboard", category: "eglence", url: "https://www.billboard.com/feed/" },
  { source: "Variety", category: "eglence", url: "https://variety.com/feed/" },
  { source: "E! News", category: "eglence", url: "https://www.eonline.com/syndication/feeds/rssfeeds/topstories.xml" },
  { source: "TMZ", category: "eglence", url: "https://www.tmz.com/rss.xml" },
  // Sosyal: ABD'de o an en çok konuşulanlar (ücretsiz)
  { source: "Reddit", category: "gundem", url: "https://www.reddit.com/r/popular/.rss", kind: "social" },
  { source: "Reddit", category: "eglence", url: "https://www.reddit.com/r/popculturechat/.rss", kind: "social" },
];

export type ScanItem = {
  kind: "news" | "search" | "social";
  source: string;
  category: TrendCategory;
  title: string;
  link: string;
  summary: string;
  traffic: number | null;
  published: string | null;
};

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", textNodeName: "#text", trimValues: true });

const asArray = <T,>(x: T | T[] | undefined | null): T[] => (x == null ? [] : Array.isArray(x) ? x : [x]);

function text(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (typeof v === "object" && "#text" in (v as Record<string, unknown>)) return String((v as Record<string, unknown>)["#text"]);
  return "";
}

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();

function isoDate(s: string): string | null {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function parseTraffic(s: string): number | null {
  const m = s.replace(/[,+\s]/g, "").match(/^(\d+(?:\.\d+)?)([KkMm]?)$/);
  if (!m) return null;
  const n = Number(m[1]) * (m[2].toLowerCase() === "k" ? 1_000 : m[2].toLowerCase() === "m" ? 1_000_000 : 1);
  return Math.round(n);
}

/** RSS ya da Atom metnini maddelere çevirir */
export function parseFeed(xml: string, feed: Feed): ScanItem[] {
  const doc = parser.parse(xml) as Record<string, unknown>;
  const kind = feed.kind ?? "news";
  const out: ScanItem[] = [];

  const rss = (doc.rss as Record<string, unknown> | undefined)?.channel as Record<string, unknown> | undefined;
  if (rss) {
    for (const it of asArray(rss.item as Record<string, unknown>[])) {
      let title = decode(text(it.title));
      let source = feed.source;
      // Google News başlıkları "Başlık - Kaynak" şeklinde gelir: asıl yayıncıyı ayır
      if (feed.source === "Google News") {
        const src = decode(text(it.source));
        if (src) {
          source = src;
          if (title.endsWith(" - " + src)) title = title.slice(0, -(src.length + 3));
        }
      }
      if (kind === "search") {
        const traffic = parseTraffic(text(it["ht:approx_traffic"]));
        const news = asArray(it["ht:news_item"] as Record<string, unknown>[])
          .map((n) => decode(text(n["ht:news_item_title"])))
          .filter(Boolean)
          .slice(0, 3);
        const day = (isoDate(text(it.pubDate)) ?? new Date().toISOString()).slice(0, 10);
        out.push({
          kind,
          source,
          category: feed.category,
          title,
          link: `https://trends.google.com/explore?geo=US&q=${encodeURIComponent(title)}#${day}`,
          summary: news.join(" | "),
          traffic,
          published: isoDate(text(it.pubDate)),
        });
        continue;
      }
      const link = text(it.link) || text(it.guid);
      out.push({
        kind,
        source,
        category: feed.category,
        title,
        link,
        summary: decode(text(it.description)).slice(0, 400),
        traffic: null,
        published: isoDate(text(it.pubDate) || text(it["dc:date"])),
      });
    }
    return out.filter((i) => i.title && i.link);
  }

  const atom = doc.feed as Record<string, unknown> | undefined;
  if (atom) {
    for (const e of asArray(atom.entry as Record<string, unknown>[])) {
      const links = asArray(e.link as Record<string, unknown>[]);
      const link = String(links.find((l) => !l["@rel"] || l["@rel"] === "alternate")?.["@href"] ?? links[0]?.["@href"] ?? "");
      out.push({
        kind,
        source: feed.source,
        category: feed.category,
        title: decode(text(e.title)),
        link,
        summary: "",
        traffic: null,
        published: isoDate(text(e.published) || text(e.updated)),
      });
    }
  }
  return out.filter((i) => i.title && i.link);
}

const UA = "Mozilla/5.0 (compatible; PodPanelTrends/1.0; +https://pod-panel.vercel.app)";

export async function fetchFeed(feed: Feed): Promise<ScanItem[]> {
  const get = (url: string) =>
    fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*" },
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(12000),
    });
  let res = await get(feed.url);
  // "Çok fazla istek" (429) ya da Reddit'in ara sıra verdiği 404/403: biraz bekleyip bir kez daha dene (Reddit'te old.reddit adresiyle)
  if (res.status === 429 || (/reddit\.com/.test(feed.url) && (res.status === 404 || res.status === 403))) {
    const wait = Math.min(8, Number(res.headers.get("retry-after")) || 4) * 1000;
    await new Promise((r) => setTimeout(r, wait));
    res = await get(/reddit\.com/.test(feed.url) ? feed.url.replace("://www.reddit.com", "://old.reddit.com") : feed.url);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  const items = parseFeed(xml, feed);
  if (items.length === 0) throw new Error("boş");
  // Sadece son 3 günün haberleri
  const cutoff = Date.now() - 3 * 86400_000;
  return items.filter((i) => !i.published || new Date(i.published).getTime() > cutoff).slice(0, 80);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Farklı sitelere aynı anda, aynı siteye sırayla (araya bekleme koyarak) gider; böylece "çok fazla istek" hatası almaz */
export async function scanAll() {
  const results: PromiseSettledResult<ScanItem[]>[] = new Array(FEEDS.length);
  const byHost = new Map<string, number[]>();
  FEEDS.forEach((f, i) => {
    const h = new URL(f.url).hostname.replace(/^(www|old|api|rss|feeds|moxie)\./, "");
    byHost.set(h, [...(byHost.get(h) ?? []), i]);
  });
  await Promise.all(
    [...byHost.values()].map(async (idxs) => {
      for (const [n, i] of idxs.entries()) {
        if (n > 0) await sleep(1500);
        try {
          results[i] = { status: "fulfilled", value: await fetchFeed(FEEDS[i]) };
        } catch (e) {
          results[i] = { status: "rejected", reason: e };
        }
      }
    }),
  );
  const items: ScanItem[] = [];
  const failed: { source: string; url: string; error: string }[] = [];
  let ok = 0;
  results.forEach((r, i) => {
    if (r.status === "fulfilled") {
      ok++;
      items.push(...r.value);
    } else {
      failed.push({
        source: FEEDS[i].source,
        url: FEEDS[i].url,
        error: r.reason instanceof Error ? r.reason.message : String(r.reason),
      });
    }
  });
  // Aynı link bir kez
  const seen = new Set<string>();
  const unique = items.filter((i) => (seen.has(i.link) ? false : (seen.add(i.link), true)));
  return { items: unique, ok, failed };
}
