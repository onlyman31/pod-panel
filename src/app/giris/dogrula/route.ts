import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// E-postadaki şifre yenileme bağlantısı buraya gelir: kod oturuma çevrilir, yeni şifre sayfasına gidilir
export async function GET(req: NextRequest) {
  const url = req.nextUrl.clone();
  const code = url.searchParams.get("code");
  url.search = "";
  if (!code) {
    url.pathname = "/giris/sifre";
    return NextResponse.redirect(url);
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  url.pathname = error ? "/giris/sifre" : "/giris/yeni-sifre";
  return NextResponse.redirect(url);
}
