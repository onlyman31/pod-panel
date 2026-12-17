import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { BUILTIN_RED, buildTopics, type IpTerm, type TrendRow } from "@/lib/trend-analysis";
import { TrendView } from "./trend-view";
import { ScanButton } from "./scan-button";
import { IpTermsPanel } from "./ip-terms";
import { CalendarTab } from "./calendar-tab";
import { SalesTab } from "./sales-tab";

const TABS = [
  { id: "gundem", label: "ABD gündemi" },
  { id: "takvim", label: "Özel günler" },
  { id: "satis", label: "Kendi satışlarım" },
  { id: "telif", label: "Telif listesi" },
] as const;

const WINDOWS = [6, 24, 48] as const;

const timeFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

async function loadRows(supabase: Awaited<ReturnType<typeof createClient>>, hours: number) {
  const since = new Date(Date.now() - hours * 3600_000).toISOString();
  const rows: TrendRow[] = [];
  for (let from = 0; from < 12000; from += 1000) {
    const { data } = await supabase
      .from("trend_items")
      .select("kind, source, category, title, link, summary, traffic, published_at, fetched_at")
      .gte("fetched_at", since)
      .order("id", { ascending: false })
      .range(from, from + 999);
    rows.push(...((data ?? []) as TrendRow[]));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

export default async function TrendsPage({ searchParams }: PageProps<"/trendler">) {
  const sp = await searchParams;
  const tab = TABS.find((t) => t.id === sp.sekme)?.id ?? "gundem";
  const hours = WINDOWS.find((w) => String(w) === sp.saat) ?? 24;
  const supabase = await createClient();

  const [{ data: terms }, { data: runs }] = await Promise.all([
    supabase.from("ip_terms").select("id, term, level, note").order("created_at", { ascending: false }),
    supabase.from("trend_runs").select("ran_at, ok_feeds, new_items, failed").order("ran_at", { ascending: false }).limit(1),
  ]);
  const custom = (terms ?? []) as (IpTerm & { id: string })[];
  const lastRun = runs?.[0] as { ran_at: string; ok_feeds: number; new_items: number; failed: { source: string; error: string }[] } | undefined;

  let content: React.ReactNode = null;
  if (tab === "gundem") {
    const rows = await loadRows(supabase, hours);
    const topics = buildTopics(rows, custom, hours);
    const sourceCount = new Set(rows.map((r) => r.source)).size;
    content = (
      <>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Zaman aralığı:</span>
          {WINDOWS.map((w) => (
            <Link
              key={w}
              href={`/trendler?saat=${w}`}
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

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="font-display text-[30px] font-bold">Trend Raporu</h1>
          <p className="max-w-3xl text-sm leading-relaxed text-muted">
            ABD haber siteleri, Google aramaları ve Reddit saatte bir taranır. Bir konuyu ne kadar çok kaynak yazıyorsa o kadar
            sıcaktır. Her konunun telif riski ve tişörte uygunluğu işaretlenir; Etsy rekabetine eRank linkinden bak.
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

      {content}
    </>
  );
}
