import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { EtsyError, etsyCreds, etsyFetch } from "@/lib/etsy";

/** SADECE OKUMA: bir ilanın tüm ham alanları + özellikleri (taslak ile dolu ilanı karşılaştırmak için) */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ error: "giriş yok" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id");
  try {
    const { shop_id } = await etsyCreds();
    if (req.nextUrl.searchParams.get("taxonomy")) {
      const t = await etsyFetch(`/seller-taxonomy/nodes/${req.nextUrl.searchParams.get("taxonomy")}/properties`);
      return NextResponse.json(t);
    }
    if (req.nextUrl.searchParams.get("best")) {
      // en çok favori alan aktif ilanlar (satış verisi API'de yok; favori ve görüntülenme yaklaşık gösterge)
      const r = await etsyFetch<{ results: { listing_id: number; title: string; num_favorers: number; views?: number }[] }>(`/shops/${shop_id}/listings?state=active&limit=100&sort_on=score`);
      return NextResponse.json(r.results.map((x) => [x.listing_id, x.title.slice(0, 50), x.num_favorers, x.views]).sort((a, b) => Number(b[2]) - Number(a[2])).slice(0, 15));
    }
    const l = await etsyFetch(`/listings/${id}?includes=Images,Videos,Shipping,Shop,Inventory,Translations`);
    const props = await etsyFetch(`/shops/${shop_id}/listings/${id}/properties`).catch((e) => ({ error: String(e) }));
    return NextResponse.json({ listing: l, properties: props });
  } catch (e) {
    return NextResponse.json({ error: e instanceof EtsyError ? e.message : String(e) }, { status: 500 });
  }
}
