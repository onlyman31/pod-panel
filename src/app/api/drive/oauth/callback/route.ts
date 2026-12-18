import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { DriveWriteError, exchangeCode, setupFolders } from "@/lib/drive-oauth";

export const maxDuration = 60;

const back = (req: NextRequest, q: string) => {
  const res = NextResponse.redirect(new URL(`/ayarlar?${q}`, req.url));
  res.cookies.delete("drive_oauth_state");
  return res;
};

/** Google izin ekranından dönüş: yenileme anahtarını şifreli kaydeder, POD Panel klasörlerini kurar */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.redirect(new URL("/giris", req.url));

  const sp = req.nextUrl.searchParams;
  if (sp.get("error")) return back(req, "drive=reddedildi");
  const state = sp.get("state") ?? "";
  if (!state || state !== req.cookies.get("drive_oauth_state")?.value) return back(req, "drive=gecersiz");
  const code = sp.get("code") ?? "";
  if (!code) return back(req, "drive=gecersiz");

  try {
    const t = await exchangeCode(code, req.nextUrl.origin);
    if (!t.refresh) return back(req, "drive=yenileme-yok");
    // Google'ın yeni izin ekranında Drive kutusu işaretlenmeden devam edilebiliyor
    if (!t.scope.includes("drive.file")) return back(req, "drive=kutu");
    const { error } = await supabase.rpc("drive_oauth_save_token", { p_refresh: t.refresh, p_email: t.email });
    if (error) return back(req, "drive=kayit-hatasi");

    const { data: row } = await supabase.from("drive_oauth").select("root_folder_id").maybeSingle();
    if (!row?.root_folder_id) {
      const { data: sa } = await supabase.from("drive_connections").select("client_email").maybeSingle();
      const f = await setupFolders((sa?.client_email as string | undefined) ?? null);
      await supabase.rpc("drive_oauth_set_folders", { p_root: f.root, p_todo: f.todo, p_upscaled: f.upscaled, p_print: f.print });
    }
    return back(req, "drive=bagli");
  } catch (e) {
    return back(req, `drive=hata&m=${encodeURIComponent(e instanceof DriveWriteError ? e.message : "Bilinmeyen hata")}`);
  }
}
