import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Bir Etsy ilanının başlığı, etiketleri ve kapak görseli (resmî API, sadece okur). Referans eklemeden önce kontrol için. */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const raw = req.nextUrl.searchParams.get("u") ?? "";
  const id = raw.match(/\/listing\/(\d{6,})/)?.[1] ?? raw.match(/^\d{6,}$/)?.[0];
  if (!id) return NextResponse.json({ ok: false, error: "İlan numarası bulunamadı." });
  try {
    const { etsyFetch } = await import("@/lib/etsy");
    const l = await etsyFetch<{ title?: string; tags?: string[]; state?: string; shop_id?: number; price?: { amount: number; divisor: number }; images?: { url_570xN?: string }[] }>(`/listings/${id}?includes=Images`);
    const market = req.nextUrl.searchParams.get("fiyat") ? await (await import("@/lib/rakip-market")).readMarket(id, l.price) : undefined;
    return NextResponse.json({ ok: true, market, id, title: l.title ?? null, state: l.state ?? null, tags: l.tags ?? [], image: l.images?.[0]?.url_570xN ?? null });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Okunamadı." });
  }
}
