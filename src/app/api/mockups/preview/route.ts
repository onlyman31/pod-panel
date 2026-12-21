import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { createClient } from "@/lib/supabase/server";
import { DARK_SHIRTS } from "@/lib/print-prep";

export const maxDuration = 120;

/** Yerleşim düzenleyicide tek şablonu, kaydedilmemiş ayarla, gerçek bir tasarımla dener */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const uid = u.user.id;
  const { data: sess } = await supabase.auth.getSession();
  const jwt = sess.session?.access_token;
  if (!jwt) return NextResponse.json({ ok: false, error: "Oturum bulunamadı, sayfayı yenile." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { templateId?: string; designId?: string; cfg?: unknown; color?: string } | null;
  const { data: t } = await supabase.from("mockup_templates").select("id, storage_path, color").eq("id", String(body?.templateId ?? "")).maybeSingle();
  if (!t) return NextResponse.json({ ok: false, error: "Şablon bulunamadı." });
  const { data: d } = await supabase
    .from("designs")
    .select("id, print_path, print_status, prep_report")
    .eq("id", String(body?.designId ?? ""))
    .maybeSingle();
  if (!d?.print_path || d.print_status === "none") return NextResponse.json({ ok: false, error: "Denemek için hazırlanmış bir tasarım seç." });

  // Koyu tişörtte krem yazılı sürüm, açıkta normal sürüm (mockup üretimindeki kuralın aynısı)
  const color = typeof body?.color === "string" ? body.color : (t.color as string);
  const darkSrc = (d.prep_report as { dark?: { path?: string } | null } | null)?.dark?.path;
  const useDark = !!darkSrc && DARK_SHIRTS.includes(color);
  const mockPath = `${uid}/${d.id}-mock${useDark ? "-dark" : ""}.png`;
  let ds = (await supabase.storage.from("designs").createSignedUrl(mockPath, 600)).data?.signedUrl ?? null;
  if (ds && !(await fetch(ds, { method: "HEAD" }).then((r) => r.ok).catch(() => false))) ds = null;
  if (!ds) {
    const { data: f } = await supabase.storage.from("designs").download(useDark ? darkSrc! : (d.print_path as string));
    if (!f) return NextResponse.json({ ok: false, error: "Baskı dosyası okunamadı." });
    const small = await sharp(Buffer.from(await f.arrayBuffer())).resize(2100, 2400, { kernel: "lanczos3" }).png({ compressionLevel: 6 }).toBuffer();
    const up = await supabase.storage.from("designs").upload(mockPath, small, { contentType: "image/png", upsert: true });
    if (up.error) return NextResponse.json({ ok: false, error: "Tasarım hazırlanamadı." });
    ds = (await supabase.storage.from("designs").createSignedUrl(mockPath, 600)).data?.signedUrl ?? null;
  }
  const ts = (await supabase.storage.from("mockups").createSignedUrl(t.storage_path as string, 600)).data?.signedUrl;
  if (!ds || !ts) return NextResponse.json({ ok: false, error: "Dosya adresi alınamadı." });

  const res = await fetch(`${req.nextUrl.origin}/api/mockup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
    body: JSON.stringify({ design_url: ds, template_url: ts, cfg: body?.cfg, quality: 85 }),
    signal: AbortSignal.timeout(110000),
  }).catch(() => null);
  if (!res || !res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/jpeg")) {
    const e = res ? ((await res.json().catch(() => null)) as { error?: string } | null) : null;
    return NextResponse.json({ ok: false, error: e?.error ?? "Motor cevap vermedi, bir daha dene." });
  }
  const fill = res.headers.get("x-mockup-fill");
  return new NextResponse(Buffer.from(await res.arrayBuffer()), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store", ...(fill ? { "X-Mockup-Fill": fill } : {}) },
  });
}
