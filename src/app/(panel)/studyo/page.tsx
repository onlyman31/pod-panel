import { createClient } from "@/lib/supabase/server";
import { getAuth } from "@/lib/supabase/server";
import { DesignsTab } from "../trendler/designs-tab";
import { RefAdd } from "./ref-add";
import { RefCard, type RefItem } from "./ref-card";

export default async function StudioPage() {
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
      {items.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-display text-lg font-bold">Referanslar</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
            {items.map((r) => (
              <RefCard key={r.id} r={r} />
            ))}
          </div>
        </section>
      )}
      <section className="flex flex-col gap-3">
        <h2 className="font-display text-lg font-bold">Stüdyodan çıkan tasarımlar</h2>
        <p className="text-sm text-muted">Beğendiklerini &quot;♡ Sakla&quot; ile sakla; saklananlar baskı hazırlığı, mockup ve SEO adımlarına geçer.</p>
        <DesignsTab cardId={null} onlySaved={false} refOnly />
      </section>
    </>
  );
}
