import { signedUrls } from "@/lib/signed-cache";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { ApproveGrid, type ApproveItem } from "./approve-grid";

/** Şablonların yerleşimini bir kere onaylama ekranı: gerçek motor önizlemesi + tek tık ayar */
export default async function ApprovePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const one = typeof (await searchParams).t === "string" ? ((await searchParams).t as string) : "";
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("mockup_templates")
    .select("id, name, color, kind, enabled, cfg, storage_path")
    .eq("product", "tshirt")
    .eq(one ? "id" : "enabled", one ? one : true)
    .order("sort")
    .order("name");
  const { data: ds } = await supabase
    .from("designs")
    .select("id, concept, print_status")
    .eq("status", "ok")
    .not("storage_path", "is", null)
    .is("dark_of", null)
    .eq("product_type", "tshirt")
    .order("created_at", { ascending: false })
    .limit(15);
  const thumbs = (rows ?? []).length
    ? await signedUrls(
        supabase,
        "mockups",
        (rows ?? []).map((r) => `${r.storage_path as string}.p1100.jpg`),
      )
    : [];
  const items: ApproveItem[] = (rows ?? []).map((r, i) => ({
    id: r.id as string,
    name: r.name as string,
    color: (r.color as string) ?? "",
    kind: (r.kind as string) ?? "",
    approved: !!(r.cfg as { approved?: boolean } | null)?.approved,
    thumb: thumbs[i]?.signedUrl ?? null,
    size: ((r.cfg as { size?: number[] } | null)?.size ?? null) as number[] | null,
    corners: ((r.cfg as { areas?: { corners?: number[][] }[] } | null)?.areas?.[0]?.corners ?? null) as number[][] | null,
    placeCorners: ((r.cfg as { areas?: { place_corners?: Record<string, number[][]> }[] } | null)?.areas?.[0]?.place_corners ?? {}) as Record<string, number[][]>,
    areas: (((r.cfg as { areas?: unknown[] } | null)?.areas ?? []) as { corners?: number[][]; place_corners?: Record<string, number[][]>; stretch?: boolean; place_stretch?: Record<string, boolean> }[]).map((a) => ({
      corners: a.corners ?? null,
      placeCorners: a.place_corners ?? {},
      stretch: { buyuk: !!a.stretch, orta: !!a.place_stretch?.orta, cep: !!a.place_stretch?.cep },
    })),
    approvedPlaces: ((r.cfg as { approved_places?: Record<string, boolean> } | null)?.approved_places ?? {}) as Record<string, boolean>,
  }));
  return (
    <>
      <header className="flex flex-col gap-1.5">
        <Link href="/mockuplar" className="text-sm text-muted hover:text-ink">
          ← Mockup şablonları
        </Link>
        <h1 className="font-display text-[30px] font-bold">Şablon onayı</h1>
        <p className="text-sm text-muted">
          Her şablonu bir kere onaylarsın, sonra her tasarım oraya kendiliğinden oturur. Sürükleme yok: beğenmezsen <b>Büyüt / Küçült / ↑ ↓ ← →</b> ile düzelt, beğenince{" "}
          <b>✓ Onayla</b>. Üstteki seçimden yerleşimi (Büyük / Minimalist / Cep) ve deneme tasarımını değiştirebilirsin.
        </p>
      </header>
      {one && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Link href="/mockuplar/onay" className="font-semibold text-accent hover:underline">
            Tüm şablonları göster →
          </Link>
          <Link href={`/mockuplar/${one}`} className="text-muted hover:text-ink">
            (eski serbest düzenleyici)
          </Link>
        </div>
      )}
      <ApproveGrid single={!!one} items={items} designs={(ds ?? []).map((d) => ({ id: d.id as string, label: String(d.concept ?? "").slice(0, 60) }))} />
    </>
  );
}
