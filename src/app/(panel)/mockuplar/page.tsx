import { createClient, getAuth } from "@/lib/supabase/server";
import { listCharts } from "@/lib/charts";
import { Charts } from "./charts";
import { BulkForm } from "./bulk-form";
import { TemplateCard, type TemplateItem } from "./template-row";

const LABEL: Record<string, string> = { tshirt: "Kısa kol tişört", longsleeve: "Uzun kol tişört", sweatshirt: "Sweatshirt" };

export default async function MockupsPage() {
  const supabase = await createClient();
  const me = await getAuth();
  const { data } = await supabase
    .from("mockup_templates")
    .select("id, product, name, color, kind, enabled, sort, storage_path")
    .order("product")
    .order("sort")
    .order("name");
  const rows = data ?? [];
  const { data: signed } = rows.length
    ? await supabase.storage.from("mockups").createSignedUrls(
        rows.map((r) => r.storage_path as string),
        3600,
      )
    : { data: [] };
  const view = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  const charts = me ? await listCharts(supabase, me.id) : [];
  const { data: chartSigned } = charts.length ? await supabase.storage.from("mockups").createSignedUrls(charts.map((c) => c.path), 3600) : { data: [] };
  const chartView = new Map((chartSigned ?? []).map((s) => [s.path, s.signedUrl]));
  const groups = new Map<string, TemplateItem[]>();
  for (const r of rows) {
    const g = groups.get(r.product) ?? [];
    g.push({ id: r.id, name: r.name, color: r.color, kind: r.kind, enabled: r.enabled, sort: r.sort, view: view.get(r.storage_path as string) ?? null });
    groups.set(r.product, g);
  }

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Mockup şablonları</h1>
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
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
            {items.map((t) => (
              <TemplateCard key={t.id} t={t} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
