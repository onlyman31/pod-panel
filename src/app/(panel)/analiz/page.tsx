import { createClient } from "@/lib/supabase/server";
import type { ListingRow, Stat } from "@/lib/shop-analysis";
import { AnalysisView } from "./analysis-view";

export const dynamic = "force-dynamic";

const PERIODS: Record<string, number> = { "7": 7, "30": 30 };
const STAT_RANGE: Record<string, string> = { bugun: "today", "7": "last_7", "30": "last_30", tum: "all_time" };
const TOTAL_RANGE: Record<string, string> = { bugun: "today", dun: "yesterday", "7": "last_7", "30": "last_30", tum: "all_time" };

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

async function fetchAll<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < 50_000; from += 1000) {
    const { data } = await q(from, from + 999);
    if (!data?.length) break;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

export default async function AnalysisPage({ searchParams }: { searchParams: Promise<{ donem?: string }> }) {
  const sp = await searchParams;
  const period = sp.donem && (PERIODS[sp.donem] || sp.donem === "dun" || sp.donem === "bugun") ? sp.donem : "tum";
  const supabase = await createClient();

  const rows = await fetchAll<ListingRow & { synced_at: string }>((a, b) =>
    supabase
      .from("shop_listings")
      .select("listing_id, state, title, tags, views, favorites, price, sku, image_url, url, etsy_created_at, synced_at")
      .in("state", ["active", "draft"])
      .order("listing_id")
      .range(a, b),
  );
  const lastSync = rows.reduce((m, r) => (r.synced_at > m ? r.synced_at : m), "");

  // Dönem: iki günlük kayıt arasındaki fark. Kayıt yeterince eski değilse en eski kayıttan bu yana.
  let base: Record<number, { v: number; f: number }> | null = null;
  let baseDay: string | null = null;
  const { data: firstSnap } = await supabase.from("listing_snapshots").select("day").order("day", { ascending: true }).limit(1).maybeSingle();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  if (PERIODS[period] && firstSnap?.day && firstSnap.day < today) {
    const cutoff = daysAgo(PERIODS[period]);
    const { data: d } = await supabase.from("listing_snapshots").select("day").gte("day", cutoff).order("day", { ascending: true }).limit(1).maybeSingle();
    if (d?.day && d.day < today) {
      baseDay = d.day as string;
      const snaps = await fetchAll<{ listing_id: number; views: number; favorites: number }>((a, b) =>
        supabase.from("listing_snapshots").select("listing_id, views, favorites").eq("day", baseDay!).order("listing_id").range(a, b),
      );
      base = Object.fromEntries(snaps.map((s) => [s.listing_id, { v: s.views, f: s.favorites }]));
    }
  }

  // Köprü (Etsy İstatistik): dönem + tüm zamanlar
  type SRow = { listing_id: number; range: string; visits: number; favorites: number; orders: number; revenue: number };
  const ranges = [...new Set([STAT_RANGE[period] ?? "all_time", "all_time"])];
  const srows = period === "dun" ? [] : await fetchAll<SRow>((a, b) => supabase.from("listing_stats").select("listing_id, range, visits, favorites, orders, revenue").in("range", ranges).order("listing_id").range(a, b));
  const pick = (r: SRow): Stat => ({ visits: r.visits, favorites: r.favorites, orders: r.orders, revenue: Number(r.revenue) });
  const stats: Record<number, Stat> = {};
  const all: Record<number, Stat> = {};
  for (const r of srows) {
    if (r.range === "all_time") all[r.listing_id] = pick(r);
    if (r.range === (STAT_RANGE[period] ?? "all_time")) stats[r.listing_id] = pick(r);
  }
  let statDay: string | null = null;
  if (period === "dun") {
    const { data: last } = await supabase.from("listing_daily").select("day").order("day", { ascending: false }).limit(1).maybeSingle();
    statDay = (last?.day as string) ?? null;
    if (statDay) {
      const d = await fetchAll<{ listing_id: number; visits: number; favorites: number; orders: number; revenue: number }>((a, b) =>
        supabase.from("listing_daily").select("listing_id, visits, favorites, orders, revenue").eq("day", statDay!).order("listing_id").range(a, b),
      );
      for (const r of d) stats[r.listing_id] = { visits: r.visits, favorites: r.favorites, orders: r.orders, revenue: Number(r.revenue) };
    }
    const allRows = await fetchAll<SRow>((a, b) => supabase.from("listing_stats").select("listing_id, range, visits, favorites, orders, revenue").eq("range", "all_time").order("listing_id").range(a, b));
    for (const r of allRows) all[r.listing_id] = pick(r);
  }
  const { data: tot } = await supabase.from("shop_totals").select("visits, orders, revenue, conversion, favorites, fetched_at").eq("range", TOTAL_RANGE[period] ?? "all_time").maybeSingle();
  const { data: carts } = await supabase.from("shop_carts").select("period, carts, listings, revenue");
  // tablo henüz yoksa (göç çalışmadıysa) boş döner
  const { data: bdg } = await supabase.from("listing_badges").select("listing_id, badges");
  const badges: Record<number, string[]> = {};
  for (const b of (bdg ?? []) as { listing_id: number; badges: string[] }[]) if (b.badges?.length) badges[b.listing_id] = b.badges;
  const { data: lastRun } = await supabase.from("kopru_runs").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const hasStats = Object.keys(all).length > 0;
  // Etsy'nin mağaza sayfasında yazan toplam satış ("255 sales") — sadece tüm zamanlarda gösterilir
  let soldCount: number | null = null;
  if (period === "tum") {
    try {
      const { etsyCreds, etsyFetch } = await import("@/lib/etsy");
      const c = await etsyCreds();
      if (c.shop_id) soldCount = (await etsyFetch<{ transaction_sold_count?: number }>(`/shops/${c.shop_id}`)).transaction_sold_count ?? null;
    } catch {
      soldCount = null;
    }
  }

  return (
    <AnalysisView
      rows={rows}
      lastSync={lastSync}
      period={period}
      base={base}
      baseDay={baseDay}
      firstSnap={(firstSnap?.day as string) ?? null}
      stats={hasStats || period === "dun" ? stats : null}
      all={hasStats ? all : null}
      statDay={statDay}
      carts={(carts ?? []) as { period: string; carts: number; listings: number; revenue: number }[]}
      lastKopru={(lastRun?.created_at as string) ?? null}
      soldCount={soldCount}
      badges={badges}
      totals={tot ? { visits: tot.visits as number, orders: tot.orders as number, revenue: Number(tot.revenue), conversion: tot.conversion == null ? null : Number(tot.conversion), favorites: (tot.favorites as number | null) ?? null } : null}
    />
  );
}
