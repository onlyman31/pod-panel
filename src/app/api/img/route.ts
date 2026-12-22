import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Sabit görsel adresi: /api/img?b=designs&p=yol → imzalı adrese yönlendirir.
 * Yönlendirme tarayıcıda 45 dk saklanır, böylece sayfa kaç kere yenilenirse yenilensin
 * görseller tarayıcı hafızasından anında gelir (beyaz/boş kart görünmez).
 */
const BUCKETS = new Set(["designs", "mockups"]);

export async function GET(req: NextRequest) {
  const b = req.nextUrl.searchParams.get("b") ?? "";
  const p = req.nextUrl.searchParams.get("p") ?? "";
  if (!BUCKETS.has(b) || !p) return new NextResponse("bad", { status: 400 });
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return new NextResponse("auth", { status: 401 });
  const dl = req.nextUrl.searchParams.get("d") === "1";
  const { data } = await supabase.storage.from(b).createSignedUrl(p, 3600, dl ? { download: true } : undefined);
  if (!data?.signedUrl) return new NextResponse("yok", { status: 404 });
  return new NextResponse(null, {
    status: 302,
    headers: { Location: data.signedUrl, "Cache-Control": "private, max-age=2700" },
  });
}
