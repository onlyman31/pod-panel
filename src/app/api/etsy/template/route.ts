import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { EtsyError } from "@/lib/etsy";
import { loadTemplate, saveTemplate } from "@/lib/etsy-draft";

export const maxDuration = 60;

export async function GET() {
  const t = await loadTemplate();
  return NextResponse.json({ template: t ? { ...t, inventory: { variants: t.inventory.products.length } } : null });
}

/** Şablonu kaydet: { chart: ilan id (chartlar + kargo vb.), price: ilan id (varyant/fiyat) } — Etsy'de hiçbir şey değişmez */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { chart?: number; price?: number } | null;
  if (!b?.chart || !b.price) return NextResponse.json({ ok: false, error: "chart ve price ilan numarası gerekli." });
  try {
    const t = await saveTemplate(Number(b.chart), Number(b.price));
    return NextResponse.json({ ok: true, charts: t.chartImageIds.length, variants: t.inventory.products.length, minPrice: t.minPrice, base: t.base });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof EtsyError ? e.message : String(e) });
  }
}
