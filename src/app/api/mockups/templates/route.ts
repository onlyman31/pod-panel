import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** "Mockup seç" penceresi için: ürünün etkin şablonları, görsel adresi ve baskı alanı (önizleme tarayıcıda çizilir) */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const product = req.nextUrl.searchParams.get("product") ?? "tshirt";
  const q = (p: string) =>
    supabase.from("mockup_templates").select("id, name, color, kind, storage_path, cfg, product").eq("product", p).eq("enabled", true).order("sort", { ascending: true }).order("name", { ascending: true });
  let { data: rows } = await q(product);
  if (!rows?.length && ["longsleeve", "sweatshirt"].includes(product)) rows = (await q("tshirt")).data;
  // tişört şablonlarından yalnız "Şablon onayı"nda onaylananlar gösterilir
  const list = (rows ?? []).filter((t) => t.product !== "tshirt" || !!(t.cfg as { approved?: boolean } | null)?.approved);
  const { data: sig } = list.length ? await supabase.storage.from("mockups").createSignedUrls(list.map((t) => t.storage_path as string), 3600) : { data: [] };
  const url = new Map((sig ?? []).map((s) => [s.path, s.signedUrl]));
  // listeler: onaylı olmayan şablonlardaki listeler de görünsün (kaç tanesinin onaylı olduğu ayrıca yazılır)
  const listTotals: Record<string, number> = {};
  for (const t of rows ?? []) for (const n of ((t.cfg as { lists?: string[] } | null)?.lists ?? []) as string[]) listTotals[n] = (listTotals[n] ?? 0) + 1;
  return NextResponse.json({
    ok: true,
    listTotals,
    templates: list.map((t) => {
      const a = ((t.cfg as { areas?: Record<string, unknown>[] } | null)?.areas?.[0] ?? {}) as Record<string, unknown>;
      return {
        id: t.id as string,
        name: t.name as string,
        color: (t.color as string) ?? "",
        kind: (t.kind as string) ?? "",
        url: url.get(t.storage_path as string) ?? null,
        // tek tasarıma özel ayar için: tüm alanlar (büyük / minimalist / cep çerçeveleri) ve fotoğraf boyu
        areas: ((t.cfg as { areas?: Record<string, unknown>[] } | null)?.areas ?? []).map((x) => ({ corners: x.corners ?? null, place_corners: x.place_corners ?? null, stretch: !!x.stretch, place_stretch: x.place_stretch ?? null })),
        size: (t.cfg as { size?: number[] } | null)?.size ?? null,
        lists: ((t.cfg as { lists?: string[] } | null)?.lists ?? []) as string[],
        area: {
          fill: !!a.fill,
          corners: Array.isArray(a.corners) && (a.corners as unknown[]).length === 4 ? (a.corners as number[][]) : null,
          rect: Array.isArray(a.rect) ? (a.rect as number[]) : null,
          angle: Number(a.angle ?? 0),
          print_scale: Number(a.print_scale ?? 1),
        },
      };
    }),
  });
}
