import Link from "next/link";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { loadTrendRows } from "@/lib/trend-data";
import { BUILTIN_RED, buildTopics, type IpTerm } from "@/lib/trend-analysis";
import { TrendView } from "./trend-view";
import { ScanButton } from "./scan-button";
import { IpTermsPanel } from "./ip-terms";
import { CalendarTab } from "./calendar-tab";
import { SalesTab } from "./sales-tab";
import { CardsView, type CardRow, type PickRow } from "./cards-view";
import { PRODUCTS, isProduct } from "@/lib/products";
import { DesignsTab } from "./designs-tab";
import { RadarBox } from "./radar-box";

export const maxDuration = 300;

const TABS = [
  { id: "trendler", label: "Trendler" },
  { id: "tasarimlar", label: "Tasarımlar" },
  { id: "gundem", label: "Ham gündem" },
  { id: "takvim", label: "Özel günler" },
  { id: "satis", label: "Kendi satışlarım" },
  { id: "telif", label: "Telif listesi" },
] as const;

const WINDOWS = [6, 24, 48] as const;

const timeFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

const PERIODS = [
  { id: "24", label: "24 saat", hours: 24 },
  { id: "72", label: "3 gün", hours: 72 },
  { id: "168", label: "7 gün", hours: 168 },
  { id: "all", label: "Tüm zamanlar", hours: 24 * 365 },
  { id: "oneri", label: "⭐ Bugünün önerileri", hours: 72 },
];

async function cardsContent(supabase: Awaited<ReturnType<typeof createClient>>, donem: string, shopParam: string | null) {
  const period = PERIODS.find((p) => p.id === donem) ?? PERIODS[1];
  // HIZ: birbirine bağlı olmayan sorgular aynı anda (önceden sırayla 5 tur)
  const since = new Date(Date.now() - period.hours * 3600_000).toISOString();
  const [{ data: shopsData }, { data: ai }, { data: cards }, { data: last }, { data: designs }, { data: hotCards }, { data: feedRaw }] = await Promise.all([
    supabase.from("shops").select("id, name, products").order("created_at", { ascending: true }),
    supabase.from("openai_connections").select("owner_id").maybeSingle(),
    supabase.from("trend_cards").select("*").gte("updated_at", since).is("feed_at", null).order("pod_score", { ascending: false }).limit(400),
    supabase.from("trend_cards").select("updated_at").order("updated_at", { ascending: false }).limit(1),
    supabase.from("designs").select("card_id").eq("status", "ok").not("card_id", "is", null),
    supabase
      .from("trend_cards")
      .select("*")
      .eq("hot", true)
      .gte("updated_at", new Date(Date.now() - 24 * 3600_000).toISOString())
      .order("trend_score", { ascending: false })
      .limit(12),
    supabase
      .from("trend_cards")
      .select("*")
      .not("feed_at", "is", null)
      .gte("feed_at", new Date(Date.now() - 48 * 3600_000).toISOString())
      .order("feed_at", { ascending: false })
      .limit(90),
  ]);
  const shops = (shopsData ?? []) as { id: string; name: string; products: string[] }[];
  if (shops.length === 0) {
    return (
      <div className="rounded-xl border border-line bg-white p-8 text-center text-muted">
        Önce <Link href="/magazalar" className="font-semibold text-accent underline">Mağazalarım</Link>&apos;dan bir mağaza ekle.
      </div>
    );
  }
  const shop = shops.find((s) => s.id === shopParam) ?? shops[0];
  const { data: pickRow } = await supabase.from("daily_picks").select("created_at, items, context").eq("shop_id", shop.id).maybeSingle();
  // Yalnız son yazılan akış (en yeni feed_at'tan 3 saat içinde yazılanlar)
  const feedTop = feedRaw?.[0]?.feed_at ? new Date(feedRaw[0].feed_at as string).getTime() : 0;
  const feedCards = (feedRaw ?? []).filter((c) => feedTop - new Date(c.feed_at as string).getTime() < 3 * 3600_000) as CardRow[];
  const picks = ((pickRow?.items ?? []) as PickRow[]).filter((p) => p && p.card_id);
  const pickIds = picks.map((p) => p.card_id);
  const { data: pickCards } = pickIds.length
    ? await supabase.from("trend_cards").select("*").in("id", pickIds)
    : { data: [] as CardRow[] };
  const counts: Record<string, number> = {};
  for (const d of designs ?? []) if (d.card_id) counts[d.card_id] = (counts[d.card_id] ?? 0) + 1;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">Mağaza:</span>
        {shops.map((s) => (
          <Link
            key={s.id}
            href={`/trendler?magaza=${s.id}&donem=${period.id}`}
            className={"rounded-full border px-3 py-1 font-semibold " + (s.id === shop.id ? "border-[#f05a22] bg-[#f05a22] text-white" : "border-line-strong bg-white hover:border-ink")}
          >
            {s.name}
          </Link>
        ))}
        <span className="text-xs text-muted">
          · satılan ürünler: {shop.products.map((k) => (isProduct(k) ? PRODUCTS[k].label : k)).join(", ")} (
          <Link href="/magazalar" className="underline">değiştir</Link>)
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {PERIODS.map((p) => (
          <Link
            key={p.id}
            href={`/trendler?magaza=${shop.id}&donem=${p.id}`}
            className={"rounded-full border px-3 py-1 font-semibold " + (p.id === period.id ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}
          >
            {p.label}
          </Link>
        ))}
      </div>
      <RadarBox />
      <CardsView
        cards={(cards ?? []) as CardRow[]}
        connected={!!ai}
        lastCardAt={(last?.[0]?.updated_at as string | undefined) ?? null}
        designCounts={counts}
        picks={picks}
        picksAt={(pickRow?.created_at as string | undefined) ?? null}
        picksContext={((pickRow?.context as { sales?: string } | null)?.sales) ?? ""}
        pickCards={(pickCards ?? []) as CardRow[]}
        shopId={shop.id}
        shopName={shop.name}
        shopProducts={shop.products.filter(isProduct)}
        hotCards={(hotCards ?? []) as CardRow[]}
        feedCards={feedCards}
        focus={period.id === "oneri"}
      />
    </>
  );
}

export default async function TrendsPage({ searchParams }: PageProps<"/trendler">) {
  const sp = await searchParams;
  const tab = TABS.find((t) => t.id === sp.sekme)?.id ?? "trendler";
  const hours = WINDOWS.find((w) => String(w) === sp.saat) ?? 24;
  const supabase = await createClient();

  const [{ data: terms }, { data: runs }] = await Promise.all([
    supabase.from("ip_terms").select("id, term, level, note").order("created_at", { ascending: false }),
    supabase.from("trend_runs").select("ran_at, ok_feeds, new_items, failed").order("ran_at", { ascending: false }).limit(1),
  ]);
  const custom = (terms ?? []) as (IpTerm & { id: string })[];
  const lastRun = runs?.[0] as { ran_at: string; ok_feeds: number; new_items: number; failed: { source: string; error: string }[] } | undefined;

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="font-display text-[30px] font-bold">Trend Raporu</h1>
          <p className="max-w-3xl text-sm leading-relaxed text-muted">
            38 ABD haber sitesi ve Google aramaları saatte bir taranır; yapay zekâ en sıcak konuları okuyup Türkçe trend
            kartlarına çevirir, telif riskini ve satış ihtimalini puanlar, tasarım fikirlerini yazar. Beğendiğin trendde
            &quot;Tasarım üret&quot;e bas.
          </p>
        </div>
        <div className="flex flex-col items-end gap-1 text-xs text-muted">
          <ScanButton />
          {lastRun ? (
            <span>
              Son tarama: {timeFmt.format(new Date(lastRun.ran_at))} · {lastRun.ok_feeds} kaynak çalıştı
              {lastRun.failed.length > 0 && (
                <span title={lastRun.failed.map((f) => `${f.source}: ${f.error}`).join("\n")}> · {lastRun.failed.length} kaynak alınamadı</span>
              )}
            </span>
          ) : (
            <span>Henüz tarama yapılmadı.</span>
          )}
        </div>
      </header>

      <nav className="flex flex-wrap gap-1 border-b border-line" aria-label="Bölümler">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={`/trendler?sekme=${t.id}`}
            className={
              "-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold " +
              (t.id === tab ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink")
            }
          >
            {t.label}
          </Link>
        ))}
      </nav>

      <Suspense
        key={JSON.stringify(sp)}
        fallback={
          <div className="flex flex-col gap-3" aria-busy="true">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-24 animate-pulse rounded-xl bg-white motion-reduce:animate-none" />
            ))}
          </div>
        }
      >
        <TabBody sp={sp} tab={tab} hours={hours} custom={custom} />
      </Suspense>
    </>
  );
}

/** Sekme içeriği: başlık ve sekmeler beklemeden açılır, içerik ardından gelir */
async function TabBody({
  sp,
  tab,
  hours,
  custom,
}: {
  sp: Record<string, string | string[] | undefined>;
  tab: string;
  hours: number;
  custom: (IpTerm & { id: string })[];
}) {
  const supabase = await createClient();
  let content: React.ReactNode = null;
  if (tab === "trendler") {
    content = await cardsContent(supabase, String(sp.donem ?? "72"), typeof sp.magaza === "string" ? sp.magaza : null);
  } else if (tab === "tasarimlar") {
    content = <DesignsTab cardId={typeof sp.kart === "string" ? sp.kart : null} onlySaved={sp.saklanan === "1"} />;
  } else if (tab === "gundem") {
    const rows = await loadTrendRows(supabase, hours);
    const topics = buildTopics(rows, custom, hours);
    const sourceCount = new Set(rows.map((r) => r.source)).size;
    content = (
      <>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Zaman aralığı:</span>
          {WINDOWS.map((w) => (
            <Link
              key={w}
              href={`/trendler?sekme=gundem&saat=${w}`}
              className={
                "rounded-full border px-3 py-1 font-semibold " +
                (w === hours ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")
              }
            >
              Son {w} saat
            </Link>
          ))}
          <span className="text-muted">
            · {rows.length} haber/arama, {sourceCount} yayıncı
          </span>
        </div>
        <TrendView topics={topics} />
      </>
    );
  } else if (tab === "telif") {
    content = <IpTermsPanel terms={custom} builtinCount={BUILTIN_RED.length} />;
  } else if (tab === "takvim") {
    content = <CalendarTab />;
  } else {
    const { data: conn } = await supabase.from("podbul_connections").select("owner_id").maybeSingle();
    const days = [7, 30, 90].find((n) => String(n) === sp.gun) ?? 30;
    content = <SalesTab days={days} connected={!!conn} />;
  }

  return content;
}
