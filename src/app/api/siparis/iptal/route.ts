import { NextResponse, type NextRequest } from "next/server";
import { cancelOrder, PodbulError } from "@/lib/podbul";
import { createClient, getAuth } from "@/lib/supabase/server";

// Panelin daha önce Podbul'da açtığı (ödenmemiş) özel siparişi iptal eder. Başka siparişe dokunmaz.
export async function POST(req: NextRequest) {
  const me = await getAuth();
  if (!me) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { podbulId?: string; confirm?: boolean } | null;
  if (!b?.podbulId || !b.confirm) return NextResponse.json({ ok: false, error: "Onay yok." });
  const supabase = await createClient();
  const { data: row } = await supabase.from("podbul_panel_orders").select("receipt_id").eq("podbul_id", b.podbulId).maybeSingle();
  if (!row) return NextResponse.json({ ok: false, error: "Bu sipariş panelden açılmamış; panel iptal etmez." });
  try {
    await cancelOrder(b.podbulId);
    await supabase.from("podbul_panel_orders").delete().eq("podbul_id", b.podbulId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof PodbulError ? e.message : "İptal edilemedi." });
  }
}
