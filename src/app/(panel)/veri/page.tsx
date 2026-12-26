import { createClient } from "@/lib/supabase/server";
import { KINDS, type VeriKind } from "./kinds";
import { VeriView, type Ambig, type RakipShop } from "./veri-view";
import { isWinner, shopActive, titlePattern, type RakipRow } from "@/lib/rakip";
import { titleNorm } from "@/lib/title-match";

export const dynamic = "force-dynamic";

export default async function VeriPage({ searchParams }: { searchParams: Promise<{ tur?: string }> }) {
  const sp = await searchParams;
  const kind = (KINDS.find((k) => k.id === sp.tur)?.id ?? "istatistik") as VeriKind;
  const supabase = await createClient();
  const { data: ups } = await supabase.from("data_uploads").select("kind, period, summary, created_at").order("created_at", { ascending: false }).limit(12);
  const { data: days } = await supabase.from("shop_daily").select("day").order("day", { ascending: false }).limit(14);
  const { data: done } = await supabase.from("reminder_done").select("day, kind").order("day", { ascending: false }).limit(30);

  // Reklam: ilana bağlanamayan satırlar. Görünen başlık birden fazla ilanın başıyla harfi harfine aynıysa panel tahmin etmez, sana sorar.
  let ambig: Ambig[] = [];
  if (kind === "reklam") {
    const { data: open } = await supabase.from("ad_listings").select("id, title, spend, orders, period").is("listing_id", null).order("spend", { ascending: false }).limit(100);
    const rows = (open ?? []) as { id: number; title: string; spend: number; orders: number; period: string }[];
    if (rows.length) {
      const ls: { listing_id: number; title: string; image_url: string | null; state: string }[] = [];
      for (let off = 0; ; off += 1000) {
        const { data } = await supabase.from("shop_listings").select("listing_id, title, image_url, state").order("listing_id").range(off, off + 999);
        ls.push(...((data ?? []) as typeof ls));
        if (!data || data.length < 1000) break;
      }
      const L = ls.map((l) => ({ ...l, n: titleNorm(l.title) }));
      ambig = rows.map((r) => {
        const t = titleNorm(r.title);
        const c = t.length >= 8 ? L.filter((l) => l.n.startsWith(t)) : [];
        return { id: r.id, title: r.title, spend: Number(r.spend), orders: r.orders, period: r.period, candidates: c.slice(0, 6).map((x) => ({ id: x.listing_id, title: x.title, image: x.image_url, state: x.state })) };
      });
    }
  }
  let rakip: RakipShop[] = [];
  if (kind === "rakip") {
    const all: (RakipRow & { uploaded_at: string })[] = [];
    for (let off = 0; ; off += 1000) {
      const { data } = await supabase.from("rakip_listings").select("listing_id, shop, title, tags, views, favorites, est_sales, daily_views, age_days, price, uploaded_at").order("listing_id").range(off, off + 999);
      all.push(...((data ?? []) as typeof all));
      if (!data || data.length < 1000) break;
    }
    const { data: shopRows } = await supabase.from("rakip_shops").select("shop, sales30, active");
    const meta = Object.fromEntries(((shopRows ?? []) as { shop: string; sales30: number | null; active: boolean }[]).map((x) => [x.shop, x]));
    const by: Record<string, typeof all> = {};
    for (const r of all) (by[r.shop] ??= []).push(r);
    rakip = Object.entries(by)
      .map(([shop, rs]) => ({ shop, listings: rs.length, winners: rs.filter(isWinner).length, uploaded_at: rs.reduce((a, r) => (r.uploaded_at > a ? r.uploaded_at : a), ""), pattern: titlePattern(rs), sales30: meta[shop]?.sales30 ?? null, active: meta[shop]?.active ?? shopActive(null, rs) }))
      .sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at));
  }
  return (
    <VeriView
      rakip={rakip}
      kind={kind}
      uploads={(ups ?? []) as { kind: string; period: string; summary: { okRows?: number; unsure?: number; unmatched?: number; images?: number }; created_at: string }[]}
      days={((days ?? []) as { day: string }[]).map((d) => d.day)}
      done={((done ?? []) as { day: string; kind: string }[]).map((d) => `${d.kind}:${d.day}`)}
      ambig={ambig}
    />
  );
}
