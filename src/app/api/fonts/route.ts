import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Kendi fontların: lisansını aldığın .ttf/.otf/.woff2 dosyaları (designs deposunda, sadece sen görürsün) */
export async function GET() {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ fonts: [] }, { status: 401 });
  const { data } = await supabase.storage.from("designs").list(`${u.user.id}/fonts`, { limit: 100 });
  const files = (data ?? []).filter((f) => /\.(ttf|otf|woff2?)$/i.test(f.name));
  if (!files.length) return NextResponse.json({ fonts: [] });
  const { data: signed } = await supabase.storage.from("designs").createSignedUrls(files.map((f) => `${u.user!.id}/fonts/${f.name}`), 3600);
  return NextResponse.json({ fonts: files.map((f, i) => ({ family: f.name.replace(/\.(ttf|otf|woff2?)$/i, ""), url: signed?.[i]?.signedUrl ?? "" })).filter((x) => x.url) });
}

export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (form?.get("license") !== "1") return NextResponse.json({ ok: false, error: "Ticari lisansı onaylamadan font eklenmez." });
  if (!(file instanceof File) || !/\.(ttf|otf|woff2?)$/i.test(file.name)) return NextResponse.json({ ok: false, error: "Sadece .ttf, .otf, .woff ya da .woff2 dosyası." });
  if (file.size > 8_000_000) return NextResponse.json({ ok: false, error: "Font dosyası çok büyük." });
  const name = file.name.replace(/[^\w .-]/g, "").slice(0, 60);
  const up = await supabase.storage.from("designs").upload(`${u.user.id}/fonts/${name}`, Buffer.from(await file.arrayBuffer()), { contentType: "font/" + (name.split(".").pop() ?? "ttf"), upsert: true });
  return NextResponse.json(up.error ? { ok: false, error: "Yüklenemedi." } : { ok: true, family: name.replace(/\.(ttf|otf|woff2?)$/i, "") });
}
