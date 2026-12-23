import { createClient } from "@/lib/supabase/server";
import type { ListingRow } from "@/lib/shop-analysis";
import { AnalysisView } from "./analysis-view";

export const dynamic = "force-dynamic";

const PERIODS: Record<string, number> = { "7": 7, "30": 30, "90": 90 };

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
  const period = sp.donem && PERIODS[sp.donem] ? sp.donem : "tum";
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
  if (period !== "tum" && firstSnap?.day && firstSnap.day < today) {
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

  return <AnalysisView rows={rows} lastSync={lastSync} period={period} base={base} baseDay={baseDay} firstSnap={(firstSnap?.day as string) ?? null} />;
}
