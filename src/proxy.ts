import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Her istekte oturumu yeniler; giriş yapmamış kişiyi /giris sayfasına gönderir.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // getClaims: JWT'yi yerelde doğrular (süresi dolmuşsa yeniler); her sayfada Supabase'e ayrı istek atmaz
  const { data: claimsData } = await supabase.auth.getClaims();
  const user = claimsData?.claims?.sub ? claimsData.claims : null;

  const path = request.nextUrl.pathname;
  const isLogin = path.startsWith("/giris");

  if (!user && !isLogin) {
    const url = request.nextUrl.clone();
    url.pathname = "/giris";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // şifre yenileme adımları giriş yapmış kişiye de açık olmalı (bağlantı oturum açar)
  if (user && isLogin && !path.startsWith("/giris/yeni-sifre") && !path.startsWith("/giris/dogrula")) {
    const url = request.nextUrl.clone();
    url.pathname = "/magazalar";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ["/((?!gizlilik|api/trends/scan|api/trends/feed|api/trends/radar|api/keywords/erank|api/kopru|api/telegram/webhook|api/mockup|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2)$).*)"],
};
