import { signedUrls } from "@/lib/signed-cache";
import Link from "next/link";
import { createClient, getAuth } from "@/lib/supabase/server";
import { listCharts } from "@/lib/charts";
import { Charts } from "./charts";
import { BulkForm } from "./bulk-form";
import { type TemplateItem } from "./template-row";
import { TemplateGrid } from "./template-grid";

const LABEL: Record<string, string> = { tshirt: "Kısa kol tişört", longsleeve: "Uzun kol tişört", sweatshirt: "Sweatshirt" };

export default async function MockupsPage() {
  const supabase = await createClient();
  const me = await getAuth();
  const { data } = await supabase
    .from("mockup_templates")
    .select("id, product, name, color, kind, enabled, sort, storage_path, cfg")
    .order("product")
    .order("sort")
    .order("name");
  const rows = data ?? [];
  const { data: signed } = rows.length
    ? await signedUrls(
        supabase,
        "mockups",
        rows.map((r) => r.storage_path as string),
      ).then((data) => ({ data }))
    : { data: [] };
  const view = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  const charts = me ? await listCharts(supabase, me.id) : [];
  const { data: chartSigned } = charts.length ? await signedUrls(supabase, "mockups", charts.map((c) => c.path)).then((data) => ({ data })) : { data: [] };
  const chartView = new Map((chartSigned ?? []).map((s) => [s.path, s.signedUrl]));
  const groups = new Map<string, TemplateItem[]>();
  for (const r of rows) {
    const g = groups.get(r.product) ?? [];
    g.push({ id: r.id, name: r.name, color: r.color, kind: r.kind, enabled: r.enabled, sort: r.sort, view: view.get(r.storage_path as string) ?? null, draft: !!(r.cfg as { draft?: boolean } | null)?.draft, lists: ((r.cfg as { lists?: string[] } | null)?.lists ?? []) as string[] });
    groups.set(r.product, g);
  }

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-[30px] font-bold">Mockup şablonları</h1>
          <Link href="/mockuplar/onay" className="rounded-lg bg-[#3fb27f] px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90">
            ✓ Şablon onayı (yerleşimi bir kere onayla)
          </Link>
        </div>
        <p className="text-sm text-muted">
          Mockup Studio&apos;nun motoru. Mockup fotoğraflarını klasörden topluca ekleyip baskı alanını burada çizebilirsin. Baskıya hazır tasarımda &quot;🖼 Mockup üret&quot;e basınca tasarım bu şablonların hepsine yerleşir.
          Sıra numarası en küçük olan kapak görselidir.
        </p>
      </header>
      {me && <Charts uid={me.id} items={charts.map((c) => ({ ...c, view: chartView.get(c.path) ?? null }))} />}
      {me && <BulkForm uid={me.id} existing={rows.map((r) => ({ product: r.product as string, name: r.name as string, color: (r.color as string) ?? "", kind: (r.kind as string) ?? "" }))} />}
      {[...groups.entries()].map(([p, items]) => (
        <section key={p} className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4">
          <h2 className="font-display text-base font-bold">
            {LABEL[p] ?? p} · {items.length} şablon
          </h2>
          <TemplateGrid items={items} />
        </section>
      ))}
    </>
  );
}
