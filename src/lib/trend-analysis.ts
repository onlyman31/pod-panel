/** Gündem maddelerinden konu çıkarır, puanlar ve telif riskini işaretler. Sunucuda da istemcide de çalışır. */

export type TrendRow = {
  kind: string;
  source: string;
  category: string;
  title: string;
  link: string;
  summary: string;
  traffic: number | null;
  published_at: string | null;
  fetched_at: string;
};

export type IpTerm = { term: string; level: "red" | "orange"; note: string };

export type Topic = {
  key: string;
  label: string;
  sources: string[];
  mentions: number;
  traffic: number | null;
  category: string;
  categories: Record<string, number>;
  firstSeen: string;
  lastSeen: string;
  heat: number;
  fit: number;
  risk: "red" | "orange" | "ok";
  riskReasons: string[];
  fitReasons: string[];
  isSearch: boolean;
  headlines: { title: string; link: string; source: string; at: string }[];
};

export const CATEGORY_LABELS: Record<string, string> = {
  gundem: "Gündem",
  politika: "Politika",
  spor: "Spor",
  eglence: "Eğlence",
  is: "İş",
  teknoloji: "Teknoloji",
  bilim: "Bilim",
  saglik: "Sağlık",
  dunya: "Dünya",
};

/** Senin kuralların + bilinen markalar, ligler, takımlar, karakterler (her zaman kırmızı) */
export const BUILTIN_RED: { term: string; note: string }[] = [
  ...[
    ["red cross", "Kızıl haç / tıbbi haç amblemi"],
    ["medical cross", "Kızıl haç / tıbbi haç amblemi"],
    ["most likely to", "Arkadaşların IP şikâyeti aldı"],
    ["road trip", "Volkswagen şikâyeti (19 Kas 2026)"],
    ["volkswagen", "Volkswagen şikâyeti (19 Kas 2026)"],
    ["vw", "Volkswagen şikâyeti (19 Kas 2026)"],
    ["beetle", "Araç silueti"],
    ["airstream", "Araç silueti"],
  ].map(([term, note]) => ({ term, note })),
  ...[
    "NFL", "NBA", "MLB", "NHL", "NCAA", "WNBA", "MLS", "PGA", "UFC", "WWE", "NASCAR", "FIFA", "World Cup", "Super Bowl",
    "Olympics", "Olympic", "March Madness", "Stanley Cup", "World Series", "Final Four", "Disney", "Marvel", "Pixar",
    "Star Wars", "Pokemon", "Pokémon", "Nintendo", "Mario", "Barbie", "Harry Potter", "Hello Kitty", "Sesame Street",
    "Peanuts", "Snoopy", "Grinch", "Dr. Seuss", "Looney Tunes", "Scooby", "SpongeBob", "Paw Patrol", "Bluey", "Minecraft",
    "Fortnite", "Avengers", "Spider-Man", "Batman", "Superman", "Wicked", "Zootopia", "Frozen", "Toy Story", "Minions", "Shrek", "Simpsons", "Grammys", "Grammy", "Oscars", "Emmys", "Taylor Swift", "Swiftie", "Eras Tour", "Stanley", "Nike", "Adidas", "Coca-Cola", "Coke", "Pepsi",
    "Starbucks", "McDonald's", "Apple", "iPhone", "Google", "Netflix", "Hulu", "HBO", "Yellowstone", "Friends",
    "Stranger Things", "Wednesday", "Squid Game", "Lord of the Rings", "Hogwarts", "Jeep", "Ford", "Harley",
    "John Deere", "Jack Daniel", "Budweiser", "Hallmark", "Labubu", "Sanrio", "Care Bears", "Peppa", "Lego",
  ].map((term) => ({ term, note: "Tescilli marka / lisanslı içerik" })),
];

/** Takım adları çoğu zaman sıradan kelime (Eagles, Heat, Lightning): sadece spor konularında kırmızı */
export const TEAM_NAMES: { term: string; note: string }[] = [
  ...[
    // NFL
    "Cardinals", "Falcons", "Ravens", "Bills", "Panthers", "Bears", "Bengals", "Browns", "Cowboys", "Broncos", "Lions",
    "Packers", "Texans", "Colts", "Jaguars", "Chiefs", "Raiders", "Chargers", "Rams", "Dolphins", "Vikings", "Patriots",
    "Saints", "Giants", "Jets", "Eagles", "Steelers", "49ers", "Seahawks", "Buccaneers", "Titans", "Commanders",
    // NBA
    "Hawks", "Celtics", "Nets", "Hornets", "Bulls", "Cavaliers", "Mavericks", "Nuggets", "Pistons", "Warriors", "Rockets",
    "Pacers", "Clippers", "Lakers", "Grizzlies", "Heat", "Bucks", "Timberwolves", "Pelicans", "Knicks", "Thunder",
    "Magic", "76ers", "Sixers", "Suns", "Trail Blazers", "Kings", "Spurs", "Raptors", "Jazz", "Wizards",
    // MLB
    "Diamondbacks", "Braves", "Orioles", "Red Sox", "Cubs", "White Sox", "Reds", "Guardians", "Rockies", "Tigers", "Astros",
    "Royals", "Angels", "Dodgers", "Marlins", "Brewers", "Twins", "Mets", "Yankees", "Athletics", "Phillies", "Pirates",
    "Padres", "Mariners", "Rays", "Rangers", "Blue Jays", "Nationals",
    // NHL
    "Ducks", "Bruins", "Sabres", "Flames", "Hurricanes", "Blackhawks", "Avalanche", "Blue Jackets", "Stars", "Red Wings",
    "Oilers", "Wild", "Canadiens", "Predators", "Devils", "Islanders", "Senators", "Flyers", "Penguins", "Sharks",
    "Kraken", "Blues", "Lightning", "Maple Leafs", "Canucks", "Golden Knights", "Capitals", "Utah Hockey",
  ].map((term) => ({ term, note: "Spor takımı adı (tescilli)" })),
];

const STOP = new Set(
  `a an the and or but of to in on at for with from by as is are was were be been being it its this that these those
  he she they we you i his her their our your my me him them us not no yes more most over after before into than
  about up down out off just how why what when where who whom which will would can could should may might must do does
  did has have had says said say report reports watch live video photos update updates breaking news today tonight
  week year day days time first last top best man woman men women people says amid after during inside near via vs
  here there all some any every one two three four five six seven eight nine ten get gets got make makes made take
  takes took see sees seen show shows know knows need needs want wants back again still even now then also only very
  mr mrs ms dr jr sr st us u.s. uk america american americans states home former official
  officials police team game games season fans fan star stars family dies dead death killed police judge
  january february march april may june july august september october november december monday tuesday wednesday
  thursday friday saturday sunday`.split(/\s+/),
);

/** Tek başına konu olmayan genel yer/kurum adları (haberlerin çoğunda geçer, trend değildir) */
const GENERIC = new Set(
  `alabama alaska arizona arkansas california colorado connecticut delaware florida georgia hawaii idaho illinois indiana
  iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri montana nebraska
  nevada ohio oklahoma oregon pennsylvania tennessee texas utah vermont virginia washington wisconsin wyoming
  chicago houston miami boston seattle atlanta dallas
  china chinese russia russian ukraine ukrainian iran israel israeli gaza canada mexico europe european india japan
  korea venezuela germany france britain british uk australia
  senate house congress pentagon democrats republicans gop democratic republican
  fbi cia doj ice dhs irs fda cdc nasa administration government federal president supreme
  opinion analysis exclusive breaking`
    .split(/\s+/)
    .filter(Boolean),
);
const GENERIC_PHRASES = [
  "new york", "new jersey", "new mexico", "north carolina", "south carolina", "north dakota", "south dakota",
  "west virginia", "rhode island", "new york city", "york city", "york", "new", "house", "los angeles", "san francisco", "north korea", "white house",
  "supreme court", "live updates", "the latest", "president trump", "trump administration", "united states",
  "u.s", "us", "senate republicans", "house republicans", "house democrats", "senate democrats",
];
const isGeneric = (key: string) => GENERIC.has(key) || GENERIC_PHRASES.includes(key);

const PERSONISH_OK = new Set([
  "christmas", "new", "year", "eve", "day", "thanksgiving", "halloween", "easter", "valentine", "valentine's",
  "independence", "memorial", "labor", "veterans", "mother's", "father's", "st.", "patrick's", "black", "friday",
  "cyber", "monday", "winter", "summer", "spring", "fall", "solstice", "moon", "storm", "snow", "hurricane",
]);

const FIT_UP =
  /\b(christmas|xmas|holiday|santa|reindeer|snow|winter|new year|valentine|easter|halloween|thanksgiving|mother'?s day|father'?s day|graduation|teacher|nurse|dog|dogs|cat|cats|puppy|kitten|pet|bird|cow|horse|farm|garden|fishing|hunting|camping|hiking|coffee|beer|wine|taco|pizza|book|reading|knit|crochet|craft|gym|fitness|yoga|running|retirement|birthday|wedding|bride|mom|dad|grandma|grandpa|aunt|uncle|sister|brother|meme|funny|vintage|retro|cowboy|western|country|camp|summer|beach|eclipse|aurora|moon|solstice|bigfoot|cryptid|frog|bee|mushroom)\b/i;

const FIT_DOWN = /\b(killed|dies|died|death|dead|shooting|shot|crash|lawsuit|sued|arrest|arrested|charged|trial|murder|war|attack|strike|tariff|stocks?|earnings|recall|outbreak|virus|cancer|fire|flood|earthquake|investigation|indicted|guilty|abuse)\b/i;

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^a-z0-9'&.\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Başlıktan büyük harfle başlayan özel isim öbeklerini çıkarır ("Taylor Swift", "Winter Storm Blair") */
export function phrases(title: string): string[] {
  const words = title.replace(/[“”"’]/g, (c) => (c === "’" ? "'" : " ")).split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let run: string[] = [];
  const flush = () => {
    while (run.length && STOP.has(norm(run[run.length - 1]))) run.pop();
    while (run.length && STOP.has(norm(run[0]))) run.shift();
    if (run.length >= 2 && run.length <= 4) out.push(run.join(" "));
    else if (run.length === 1) {
      const w = norm(run[0]);
      if (w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w)) out.push(run[0]);
    }
    run = [];
  };
  words.forEach((raw, i) => {
    const w = raw.replace(/^[^\w'#]+|[^\w']+$/g, "").replace(/'s$/i, "");
    const isCap = /^[A-Z][\w'.-]*$/.test(w);
    const joiner = run.length > 0 && /^(of|the|&|de|and)$/.test(w) && i + 1 < words.length && /^[A-Z]/.test(words[i + 1]);
    if ((isCap && !(i === 0 && STOP.has(norm(w)))) || joiner) {
      run.push(w);
      if (/[,:;?!]$|[.]$/.test(raw) && !/^[A-Z]\.$/.test(raw)) flush();
    } else flush();
  });
  flush();
  return out.map((p) => p.replace(/^['"‘]+|['"’.,]+$/g, "")).filter((p) => p.length >= 3);
}

function matchTerms(text: string, terms: { term: string; note: string; level?: "red" | "orange" }[]) {
  const hay = " " + norm(text) + " ";
  return terms.filter((t) => {
    const n = norm(t.term);
    return n.length > 0 && hay.includes(" " + n + " ");
  });
}

export function ipCheck(text: string, custom: IpTerm[], sports = false) {
  const red = [
    ...matchTerms(text, BUILTIN_RED),
    ...(sports ? matchTerms(text, TEAM_NAMES) : []),
    ...matchTerms(text, custom.filter((c) => c.level === "red")),
  ];
  const orange = matchTerms(text, custom.filter((c) => c.level === "orange"));
  return { red, orange };
}

function looksLikePerson(label: string) {
  const ws = label.split(" ");
  if (ws.length < 2 || ws.length > 3) return false;
  if (ws.some((w) => PERSONISH_OK.has(w.toLowerCase()) || /\d/.test(w))) return false;
  return ws.every((w) => /^[A-Z][a-z'’.-]+$/.test(w));
}

const hoursAgo = (iso: string) => (Date.now() - new Date(iso).getTime()) / 3600_000;

/** Son `windowHours` saatin maddelerinden konu listesi çıkarır */
export function buildTopics(rows: TrendRow[], custom: IpTerm[], windowHours = 24): Topic[] {
  const recent = rows.filter((r) => hoursAgo(r.published_at ?? r.fetched_at) <= windowHours);
  type Acc = {
    label: string;
    labels: Map<string, number>;
    sources: Set<string>;
    mentions: number;
    cats: Record<string, number>;
    first: string;
    last: string;
    traffic: number | null;
    isSearch: boolean;
    heads: Topic["headlines"];
    seenLinks: Set<string>;
  };
  const acc = new Map<string, Acc>();

  const touch = (key: string, label: string, r: TrendRow, isSearch = false) => {
    const at = r.published_at ?? r.fetched_at;
    let a = acc.get(key);
    if (!a) {
      a = { label, labels: new Map(), sources: new Set(), mentions: 0, cats: {}, first: at, last: at, traffic: null, isSearch, heads: [], seenLinks: new Set() };
      acc.set(key, a);
    }
    if (a.seenLinks.has(r.link)) return;
    a.seenLinks.add(r.link);
    a.labels.set(label, (a.labels.get(label) ?? 0) + 1);
    a.sources.add(r.source);
    a.mentions++;
    a.cats[r.category] = (a.cats[r.category] ?? 0) + 1;
    if (at < a.first) a.first = at;
    if (at > a.last) a.last = at;
    if (isSearch) {
      a.isSearch = true;
      a.traffic = Math.max(a.traffic ?? 0, r.traffic ?? 0) || a.traffic;
    } else if (a.heads.length < 8) a.heads.push({ title: r.title, link: r.link, source: r.source, at });
  };

  // 1) Google'da aranan terimler doğrudan konu olur
  const searches = recent.filter((r) => r.kind === "search");
  for (const s of searches) touch(norm(s.title), s.title, s, true);

  // 2) Haber başlıklarındaki özel isimler
  const news = recent.filter((r) => r.kind !== "search");
  for (const r of news) {
    const hay = " " + norm(r.title) + " ";
    for (const s of searches) {
      const k = norm(s.title);
      if (k.length >= 3 && hay.includes(" " + k + " ")) touch(k, s.title, r);
    }
    for (const p of phrases(r.title)) touch(norm(p), p, r);
  }

  // 3) Tek kelimelik konu, onu içeren çok kelimeli bir konunun gölgesindeyse at
  const keys = [...acc.keys()];
  for (const k of keys) {
    if (k.includes(" ")) continue;
    const a = acc.get(k)!;
    if (a.isSearch) continue;
    const parent = keys.find((o) => o !== k && o.split(" ").includes(k) && acc.get(o)!.sources.size >= a.sources.size * 0.6);
    if (parent) acc.delete(k);
  }

  const topics: Topic[] = [];
  for (const [key, a] of acc) {
    // Tek kelimelik haber konusu daha çok kaynak ister (Million, Kids gibi gürültüyü eler)
    const minSources = a.isSearch ? 1 : key.includes(" ") ? 3 : 4;
    if (a.sources.size < minSources) continue;
    if (!a.isSearch && isGeneric(key)) continue;
    const label = [...a.labels.entries()].sort((x, y) => y[1] - x[1])[0][0];
    const category = Object.entries(a.cats).sort((x, y) => y[1] - x[1])[0]?.[0] ?? "gundem";
    const text = [label, ...a.heads.map((h) => h.title)].join(" ");

    // Telif riski
    const ip = ipCheck(label, custom, category === "spor");
    const riskReasons: string[] = [];
    let risk: Topic["risk"] = "ok";
    if (ip.red.length) {
      risk = "red";
      riskReasons.push(...new Set(ip.red.map((t) => `"${t.term}": ${t.note || "yasak listende"}`)));
    }
    if (risk !== "red") {
      if (ip.orange.length) riskReasons.push(...ip.orange.map((t) => `"${t.term}": ${t.note || "dikkat listende"}`));
      if (looksLikePerson(label)) riskReasons.push("Kişi adı olabilir (kişilik hakkı)");
      if (category === "politika") riskReasons.push("Politik konu: isim ve slogan kullanma");
      if (category === "spor" && risk === "ok") riskReasons.push("Spor: takım/oyuncu adı ve logosu kullanma");
      if (riskReasons.length) risk = "orange";
    }

    // Sıcaklık: kaç farklı kaynak + Google arama hacmi + tazelik
    const age = hoursAgo(a.last);
    const heat = Math.round(
      a.sources.size * 10 + a.mentions * 2 + (a.traffic ? Math.log10(a.traffic) * 12 : 0) + Math.max(0, 12 - age),
    );

    // Tişörte uygunluk (0-100)
    let fit = 50;
    const fitReasons: string[] = [];
    if (FIT_UP.test(text)) {
      fit += 25;
      fitReasons.push("Tişörte uygun konu (hayvan, hobi, özel gün, doğa…)");
    }
    if (FIT_DOWN.test(text)) {
      fit -= 35;
      fitReasons.push("Olumsuz haber (ölüm, kaza, dava vb.)");
    }
    if (category === "eglence" || category === "bilim") fit += 5;
    if (category === "politika") {
      fit -= 15;
      fitReasons.push("Politika");
    }
    if (category === "spor") {
      fit -= 10;
      fitReasons.push("Spor");
    }
    if (category === "is" || category === "saglik" || category === "dunya") fit -= 15;
    if (looksLikePerson(label)) fit -= 15;
    if (risk === "red") {
      fit = 0;
      fitReasons.push("Telifli");
    }
    fit = Math.max(0, Math.min(100, fit));

    topics.push({
      key,
      label,
      sources: [...a.sources].sort(),
      mentions: a.mentions,
      traffic: a.traffic,
      category,
      categories: a.cats,
      firstSeen: a.first,
      lastSeen: a.last,
      heat,
      fit,
      risk,
      riskReasons,
      fitReasons,
      isSearch: a.isSearch,
      headlines: a.heads.sort((x, y) => (x.at < y.at ? 1 : -1)),
    });
  }
  return topics.sort((x, y) => y.heat - x.heat).slice(0, 300);
}

export const researchLinks = (label: string) => {
  const term = label + " shirt";
  const q = encodeURIComponent(term);
  return {
    term,
    label,
    etsy: `https://www.etsy.com/search?q=${q}`,
    erank: `https://members.erank.com/keyword-tool?keyword=${q}&source=etsy&country=USA`,
    uspto: `https://tmsearch.uspto.gov/search/search-results?query=${encodeURIComponent(label)}&section=default`,
    gtrends: `https://trends.google.com/explore?geo=US&date=now%207-d&q=${encodeURIComponent(label)}`,
  };
};
