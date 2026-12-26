import { BulkProvider, TileSelect } from "../trendler/bulk";
import { signedUrls } from "@/lib/signed-cache";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getAuth } from "@/lib/supabase/server";
import { AutomationBar } from "./automation-bar";
import { DesignsTab } from "../trendler/designs-tab";
import { RefAdd } from "./ref-add";
import { RefCard, type RefItem } from "./ref-card";
import { ArchiveList } from "./archive-list";

export default async function StudioPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const tab = sp.sekme === "tasarim" ? "tasarim" : sp.sekme === "arsiv" ? "arsiv" : "ref";
  const me = await getAuth();
  const supabase = await createClient();
  const [{ data: auto }, { data: refs }, { data: shops }, { data: arch }] = await Promise.all([
    supabase.from("automation").select("status, note, done").maybeSingle(),
    supabase.from("design_refs").select("id, storage_path, product_type, title, analysis, ip_status, created_at, market").eq("archived", false).order("created_at", { ascending: false }).limit(60),
    supabase.from("shops").select("id, name").order("created_at", { ascending: true }),
    supabase.from("design_refs").select("id, storage_path, title").eq("archived", true).order("created_at", { ascending: false }).limit(100),
  ]);
  const archItems = (await signedUrls(supabase, "designs", (arch ?? []).map((r) => r.storage_path as string))).map((x, i) => ({
    id: (arch ?? [])[i].id as string,
    title: ((arch ?? [])[i].title as string | null) ?? null,
    view: x.signedUrl,
  }));
  const rows = refs ?? [];
  const { data: signed } = rows.length ? await signedUrls(supabase, "designs", rows.map((r) => r.storage_path as string)).then((data) => ({ data })) : { data: [] };
  const view = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  const items: RefItem[] = rows.map((r) => ({
    id: r.id as string,
    view: view.get(r.storage_path as string) ?? null,
    product: r.product_type as string,
    title: (r.title as string | null) ?? null,
    ip: r.ip_status as RefItem["ip"],
    analysis: (r.analysis as RefItem["analysis"]) ?? null,
    market: (r.market as RefItem["market"]) ?? null,
  }));

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display text-[30px] font-bold">Tasarım Stüdyosu</h1>
        <p className="text-sm text-muted">
          Beğendiğin bir tişört görselini ekle; yapay zekâ önce stilini okur ve telif kontrolü yapar, sonra o stilde <strong>özgün</strong> 3 tasarım
          üretir (kopya değil: yazı, karakter ve kompozisyon yeni olur). Beğendiğini &quot;✏️ Düzenle&quot; ile değiştir, koyu ya da açık tişörtte kaybolan yazılar için &quot;🎨 Renk
          sürümü&quot; yap.
        </p>
      </header>
      {/* Üç yol yan yana: referanstan, hazır metinden, kişiye özel (custom) */}
      <div className="grid items-stretch gap-4 xl:grid-cols-[1.7fr_1fr_1fr]">
        {me && <RefAdd uid={me.id} shops={(shops ?? []).map((s) => ({ id: s.id as string, name: s.name as string }))} />}
        <section className="flex flex-col gap-3 rounded-xl border border-line bg-white p-5">
          <h2 className="font-display text-base font-bold">🔤 Metin tasarım</h2>
          <p className="text-sm text-muted">
            Hazır yazılı tasarım: İncil sözü, sevgililer günü sözü, mizah gibi yazıyı sen yazarsın; 25 ücretsiz font ve 8 stilden seçip şeffaf PNG tasarım olarak kaydedersin.
          </p>
          <Link href="/studyo/metin" className="mt-auto inline-flex h-10 items-center justify-center rounded-lg bg-ink px-4 text-sm font-semibold text-white hover:opacity-90">
            Metin tasarımı aç
          </Link>
        </section>
        <section className="flex flex-col gap-3 rounded-xl border border-dashed border-line-strong bg-[#fafbfc] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold">✍️ Custom (kişiye özel)</h2>
            <span className="rounded-full bg-[#fff6e0] px-2 py-0.5 text-[11px] font-bold text-[#8a5a00]">Hazırlanıyor</span>
          </div>
          <p className="text-sm text-muted">
            Müşterinin kendi yazısıyla basılan ilanlar: bir yazı şablonu kurulur, ilana kişiselleştirme kutusu eklenir; sipariş gelince panel müşterinin yazısını şablona koyup baskı dosyasını çıkarır.
          </p>
          <span className="mt-auto inline-flex h-10 items-center justify-center rounded-lg border border-line-strong px-4 text-sm font-semibold text-muted">Yakında</span>
        </section>
      </div>
      <nav className="flex gap-1 border-b border-line">
        {[
          { k: "ref", t: `Referanslar · ${items.length}`, href: "/studyo" },
          { k: "tasarim", t: "Oluşturulan tasarımlar", href: "/studyo?sekme=tasarim" },
          { k: "arsiv", t: `🗄 Arşiv · ${archItems.length}`, href: "/studyo?sekme=arsiv" },
        ].map((x) => (
          <Link
            key={x.k}
            href={x.href}
            className={
              "-mb-px rounded-t-lg border px-4 py-2 text-sm font-semibold " +
              (tab === x.k ? "border-line border-b-[#f4f5f7] bg-[#f4f5f7] text-ink" : "border-transparent text-muted hover:text-ink")
            }
          >
            {x.t}
          </Link>
        ))}
      </nav>
      {tab === "arsiv" ? (
        <ArchiveList items={archItems} />
      ) : tab === "ref" ? (
        items.length ? (
          <BulkProvider allIds={items.map((r) => r.id)} kind="ref">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
              {items.map((r) => (
                <TileSelect key={r.id} id={r.id}>
                  <RefCard r={r} />
                </TileSelect>
              ))}
            </div>
          </BulkProvider>
        ) : (
          <p className="text-sm text-muted">Henüz referans yok. Yukarıdan ekle.</p>
        )
      ) : (
        <>
          <AutomationBar status={(auto?.status as string) ?? "idle"} note={(auto?.note as string) ?? ""} done={(auto?.done as number) ?? 0} />
          <DesignsTab cardId={null} onlySaved={sp.saklanan === "1"} source={sp.kaynak === "ref" || sp.kaynak === "trend" ? sp.kaynak : undefined} day={typeof sp.tarih === "string" ? sp.tarih : null} refOnly automation hideFinalize byDate base="/studyo?sekme=tasarim" savedHref="/studyo?sekme=tasarim&saklanan=1" />
        </>
      )}
    </>
  );
}
