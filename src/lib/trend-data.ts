import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { IpTerm, TrendRow } from "@/lib/trend-analysis";

type Sb = Awaited<ReturnType<typeof createClient>>;

export async function loadTrendRows(supabase: Sb, hours: number) {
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

export async function loadIpTerms(supabase: Sb) {
  const { data } = await supabase.from("ip_terms").select("id, term, level, note").order("created_at", { ascending: false });
  return (data ?? []) as (IpTerm & { id: string })[];
}
