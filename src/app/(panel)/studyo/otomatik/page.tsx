import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { OCCASIONS, nextDate } from "@/lib/occasions";
import { PRODUCTS, PRODUCT_KEYS } from "@/lib/products";
import { AutoDesigner, type TplList } from "./auto-designer";

export const dynamic = "force-dynamic";

export default async function AutoDesignPage() {
  const supabase = await createClient();
  const [{ data: shops }, { data: tpls }] = await Promise.all([
    supabase.from("shops").select("id, name").order("created_at", { ascending: true }),
    supabase.from("mockup_templates").select("id, product, color, enabled, cfg").eq("enabled", true),
  ]);
  // mockup listeleri: ürün başına, onaylı şablonlar; chart görselleri her listeye kendiliğinden eklenir
  const lists: TplList[] = [];
  for (const product of PRODUCT_KEYS) {
    const rows = ((tpls ?? []) as { id: string; product: string; color: string; cfg: { approved?: boolean; lists?: string[] } | null }[]).filter((t) => t.product === product && (product !== "tshirt" || t.cfg?.approved));
    if (!rows.length) continue;
    const charts = rows.filter((t) => t.color === "Chart").map((t) => t.id);
    const names = [...new Set(rows.flatMap((t) => t.cfg?.lists ?? []))];
    for (const name of names) {
      const ids = rows.filter((t) => t.color !== "Chart" && (t.cfg?.lists ?? []).includes(name)).map((t) => t.id);
      if (ids.length) lists.push({ product, name, ids: [...ids, ...charts.filter((c) => !ids.includes(c))], count: ids.length });
    }
    lists.push({ product, name: "Tüm şablonlar", ids: rows.map((t) => t.id), count: rows.filter((t) => t.color !== "Chart").length });
  }
  const now = new Date();
  const occasions = OCCASIONS.map((o) => {
    const n = nextDate(o, now);
    return { id: o.id, name: o.name, days: n.days, date: n.date.toISOString().slice(0, 10) };
  }).sort((a, b) => a.days - b.days);
  const products = PRODUCT_KEYS.filter((p) => lists.some((l) => l.product === p)).map((p) => ({ id: p, label: PRODUCTS[p].label }));
  return (
    <>
      <header className="flex flex-col gap-1.5">
        <Link href="/studyo" className="text-sm font-semibold text-accent">← Tasarım Stüdyosu</Link>
        <h1 className="font-display text-[30px] font-bold">🤖 Otomatik tasarım</h1>
        <p className="text-sm text-muted">
          Özel gün ya da şu an satanlar: panel araştırır, seçtiğin sayı kadar özgün fikir çıkarır, tasarlar, kendi kontrol eder, mockup ve 13/13 SEO&apos;yu yapar, kuyruğa koyup Etsy&apos;ye <strong className="text-ink">taslak</strong> gönderir. Yayınlamaz, reklama koymaz.
        </p>
      </header>
      <AutoDesigner shops={(shops ?? []) as { id: string; name: string }[]} lists={lists} occasions={occasions} products={products} />
    </>
  );
}
