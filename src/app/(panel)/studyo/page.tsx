import { createClient } from "@/lib/supabase/server";
import { getAuth } from "@/lib/supabase/server";
import { DesignsTab } from "../trendler/designs-tab";
import { RefAdd } from "./ref-add";
import { RefCard, type RefItem } from "./ref-card";

export default async function StudioPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const me = await getAuth();
  const supabase = await createClient();
  const [{ data: refs }, { data: shops }] = await Promise.all([
    supabase.from("design_refs").select("id, storage_path, product_type, title, analysis, ip_status, created_at").eq("archived", false).order("created_at", { ascending: false }).limit(60),
    supabase.from("shops").select("id, name").order("created_at", { ascending: true }),
  ]);
  const rows = refs ?? [];
  const { data: signed } = rows.length ? await supabase.storage.from("designs").createSignedUrls(rows.map((r) => r.storage_path as string), 3600) : { data: [] };
  const view = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  const items: RefItem[] = rows.map((r) => ({
    id: r.id as string,
    view: view.get(r.storage_path as string) ?? null,
    product: r.product_type as string,
    title: (r.title as string | null) ?? null,
    ip: r.ip_status as RefItem["ip"],
    analysis: (r.analysis as RefItem["analysis"]) ?? null,
  }));

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Tasarım Stüdyosu</h1>
        <p className="text-sm text-muted">
          Beğendiğin bir tişört görselini ekle; yapay zekâ önce stilini okur ve telif kontrolü yapar, sonra o stilde <strong>özgün</strong> 3 tasarım
          üretir (kopya değil: yazı, karakter ve kompozisyon yeni olur). Beğendiğini &quot;✏️ Düzenle&quot; ile değiştir, koyu tişörtler için &quot;🌙 Koyu
          sürüm&quot; yap.
        </p>
      </header>
      {me && <RefAdd uid={me.id} shops={(shops ?? []).map((s) => ({ id: s.id as string, name: s.name as string }))} />}
      <div className="grid items-start gap-5 lg:grid-cols-[300px_1fr]">
        <section className="flex flex-col gap-3 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:pr-1">
          <h2 className="font-display text-lg font-bold">Referanslar · {items.length}</h2>
          {items.length ? items.map((r) => <RefCard key={r.id} r={r} />) : <p className="text-sm text-muted">Henüz referans yok. Yukarıdan ekle.</p>}
        </section>
        <section className="flex min-w-0 flex-col gap-3">
          <h2 className="font-display text-lg font-bold">Oluşturulan tasarımlar</h2>
          <DesignsTab cardId={null} onlySaved={sp.saklanan === "1"} refOnly hideFinalize base="/studyo" savedHref="/studyo?saklanan=1" />
        </section>
      </div>
    </>
  );
}
