import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { EtsyError, etsyExchangeCode } from "@/lib/etsy";

const back = (req: NextRequest, q: string) => {
  const res = NextResponse.redirect(new URL(`/ayarlar?${q}#etsy`, req.url));
  res.cookies.delete("etsy_oauth_state");
  res.cookies.delete("etsy_oauth_verifier");
  return res;
};

/** Etsy izin ekranından dönüş */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.redirect(new URL("/giris", req.url));
  const sp = req.nextUrl.searchParams;
  if (sp.get("error")) return back(req, "etsy=reddedildi");
  const state = sp.get("state") ?? "";
  const verifier = req.cookies.get("etsy_oauth_verifier")?.value ?? "";
  if (!state || state !== req.cookies.get("etsy_oauth_state")?.value || !verifier) return back(req, "etsy=gecersiz");
  const code = sp.get("code") ?? "";
  if (!code) return back(req, "etsy=gecersiz");
  try {
    await etsyExchangeCode(code, verifier, req.nextUrl.origin);
    return back(req, "etsy=bagli");
  } catch (e) {
    return back(req, `etsy=hata&m=${encodeURIComponent(e instanceof EtsyError ? e.message : "Bilinmeyen hata")}`);
  }
}
