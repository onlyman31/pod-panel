import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AreaEditor } from "./area-editor";

export default async function TemplateEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: t } = await supabase.from("mockup_templates").select("id, product, name, color, kind, storage_path, cfg").eq("id", id).maybeSingle();
  if (!t) notFound();
  const { data: s } = await supabase.storage.from("mockups").createSignedUrl(t.storage_path as string, 3600);
  const { data: ready } = await supabase
    .from("designs")
    .select("id, concept, group_title, product_type, storage_path")
    .neq("print_status", "none")
    .eq("product_type", t.product)
    .order("created_at", { ascending: false })
    .limit(30);
  const rows = ready ?? [];
  const { data: dsig } = rows.length ? await supabase.storage.from("designs").createSignedUrls(rows.map((r) => r.storage_path as string), 3600) : { data: [] };
  const dview = new Map((dsig ?? []).map((x) => [x.path, x.signedUrl]));
  const cfg = (t.cfg as { areas?: Record<string, unknown>[]; draft?: boolean } | null) ?? {};
  // toplu yüklemeden sonra: çerçevesi henüz çizilmemiş sıradaki şablon
  const { data: nextRows } = await supabase
    .from("mockup_templates")
    .select("id, name")
    .eq("cfg->>draft", "true")
    .neq("id", t.id)
    .order("sort", { ascending: true })
    .order("name", { ascending: true })
    .limit(1);
  const next = nextRows?.[0] ?? null;
  const { count: draftLeft } = await supabase.from("mockup_templates").select("id", { count: "exact", head: true }).eq("cfg->>draft", "true");
  const a = cfg.areas?.[0] ?? {};

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/mockuplar" className="text-sm text-muted hover:text-ink">
            ← Mockup şablonları
          </Link>
          {next && (
            <Link href={`/mockuplar/${next.id}`} className="ml-auto rounded-lg bg-[#efe9ff] px-3 py-1.5 text-sm font-semibold text-[#5b3cc4] hover:bg-[#e3d9ff]">
              Sıradaki şablon → <span className="font-normal">({draftLeft ?? 0} tanesinin çerçevesi çizilmedi)</span>
            </Link>
          )}
        </div>
        <Link href={`/mockuplar/onay?t=${t.id}`} className="w-fit rounded-lg bg-[#3fb27f] px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90">
          ✓ Bu şablonu yeni ekranda ayarla (Büyük / Minimalist / Cep ayrı · ＋ Baskı alanı ekle)
        </Link>
        <h1 className="font-display text-[26px] font-bold">
          Baskı alanı · {t.name} {t.color ? `· ${t.color}` : ""}
        </h1>
        <p className="text-sm text-muted">
          Tasarım doğrudan tişörtün üzerinde görünür. Köşesinden ya da kenarından tutup büyüt/küçült, ortasından tutup taşı; şekli bozulmaz. Üstteki ↻ tutamacından tutup sağa sola çevir. Beğenince Kaydet: bu şablona giren her tasarım aynı yere, aynı boya oturur.
          {cfg.draft && (cfg as { proposed?: boolean }).proposed && <strong className="text-[#5b3cc4]"> Çerçeveyi Claude önerdi: 👁 Önizleme ile kontrol et, gerekirse düzelt, Kaydet&apos;e basınca kullanılmaya başlar.</strong>}
          {cfg.draft && !(cfg as { proposed?: boolean }).proposed && <strong className="text-warn"> Bu şablon yeni: kaydedince mockup üretiminde kullanılmaya başlar.</strong>}
        </p>
      </header>
      {s?.signedUrl ? (
        <AreaEditor
          id={t.id}
          src={s.signedUrl}
          color={(t.color as string) ?? ""}
          init={{
            rect: Array.isArray(a.rect) ? (a.rect as number[]) : null,
            angle: Number(a.angle ?? 0),
            folded: !!a.folded,
            print_scale: Number(a.print_scale ?? 1),
            fill: !!a.fill,
            corners: Array.isArray(a.corners) && (a.corners as unknown[]).length === 4 ? (a.corners as number[][]) : null,
          }}
          baseCfg={cfg}
          designs={rows.map((d) => ({
            id: d.id as string,
            label: ((d.concept as string) || (d.group_title as string) || (d.id as string).slice(0, 8)).slice(0, 60),
            img: dview.get(d.storage_path as string) ?? null,
          }))}
        />
      ) : (
        <p className="text-sm text-warn">Şablon dosyası açılamadı.</p>
      )}
    </>
  );
}
