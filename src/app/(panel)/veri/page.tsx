import { createClient } from "@/lib/supabase/server";
import { KINDS, type VeriKind } from "./kinds";
import { VeriView, type Ambig } from "./veri-view";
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
  return (
    <VeriView
      kind={kind}
      uploads={(ups ?? []) as { kind: string; period: string; summary: { okRows?: number; unsure?: number; unmatched?: number; images?: number }; created_at: string }[]}
      days={((days ?? []) as { day: string }[]).map((d) => d.day)}
      done={((done ?? []) as { day: string; kind: string }[]).map((d) => `${d.kind}:${d.day}`)}
      ambig={ambig}
    />
  );
}
