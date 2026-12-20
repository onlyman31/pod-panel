import { createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ETSY_SCOPES, etsyCreds, etsyRedirectUri } from "@/lib/etsy";

/** "Etsy ile bağlan": Etsy'nin izin ekranına gönderir (OAuth 2 + PKCE) */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.redirect(new URL("/giris", req.url));
  let keystring: string;
  try {
    keystring = (await etsyCreds()).keystring;
  } catch {
    return NextResponse.redirect(new URL("/ayarlar?etsy=anahtar-yok", req.url));
  }
  const state = randomBytes(24).toString("hex");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const url = new URL("https://www.etsy.com/oauth/connect");
  url.search = new URLSearchParams({
    response_type: "code",
    redirect_uri: etsyRedirectUri(req.nextUrl.origin),
    scope: ETSY_SCOPES.join(" "),
    client_id: keystring,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  const res = NextResponse.redirect(url);
  const opt = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/", maxAge: 600 };
  res.cookies.set("etsy_oauth_state", state, opt);
  res.cookies.set("etsy_oauth_verifier", verifier, opt);
  return res;
}
