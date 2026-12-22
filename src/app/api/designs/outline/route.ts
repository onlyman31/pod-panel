import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { createClient } from "@/lib/supabase/server";
import { TEXT_COLORS, textVariantPath } from "@/lib/tpl-override";

export const maxDuration = 120;

/**
 * Koyu tişört konturu (elle, butonla):
 *  make   → tasarımın koyu parçalarının dışına ince krem kontur çizilmiş KOYU SÜRÜM önizlemesi (henüz uygulanmaz)
 *  apply  → önizleneni koyu tişört sürümü yapar (sadece Pepper/Espresso/Black… mockuplarında kullanılır)
 *  remove → konturu kaldırır, önceki koyu sürüm (varsa) geri gelir
 *  status → uygulanmış mı
 * Tasarımın kendisine ve açık tişört sürümüne dokunulmaz.
 */
const WIDTH: Record<string, number> = { cep: 0.012, orta: 0.007, buyuk: 0.0045 };
const THICK: Record<string, number> = { ince: 0.7, orta: 1, kalin: 1.5 };

type Dark = { path?: string; kind?: string; at?: string } | null;
// "siyah" yazı: AÇIK tişört sürümü (Ivory, White, Butter, Blossom, Chalky Mint); diğerleri koyu tişört sürümü

export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const uid = u.user.id;
  const body = (await req.json().catch(() => null)) as { id?: string; action?: string; thick?: string; text?: string; side?: string } | null;
  const { data: d } = await supabase
    .from("designs")
    .select("id, storage_path, clean_path, print_path, print_status, prep_report")
    .eq("id", String(body?.id ?? ""))
    .maybeSingle();
  if (!d) return NextResponse.json({ ok: false, error: "Tasarım bulunamadı." });
  const rep = (d.prep_report ?? {}) as Record<string, unknown> & { dark?: Dark; dark_prev?: Dark; light?: Dark; placement?: string };
  const light = body?.side === "light" || body?.text === "siyah";
  const base = `${uid}/${d.id}-outline${light ? "-L" : ""}`;
  const sign = async (p: string) => (await supabase.storage.from("designs").createSignedUrl(p, 900)).data?.signedUrl ?? null;
  const dropDarkCache = () => supabase.storage.from("designs").remove([`${uid}/${d.id}-mock-dark.png`, `${uid}/${d.id}-mock-dark-s.png`, `${uid}/${d.id}-mock-lightm.png`, `${uid}/${d.id}-mock-lightm-s.png`]);
  const action = String(body?.action ?? "status");

  if (action === "status") {
    const applied = rep.dark?.kind === "outline";
    const appliedLight = rep.light?.kind === "manual";
    return NextResponse.json({
      ok: true,
      applied,
      view: applied ? await sign(`${uid}/${d.id}-outline-s.png`) : null,
      appliedLight,
      viewLight: appliedLight ? await sign(`${uid}/${d.id}-outline-L-s.png`) : null,
    });
  }

  // "Mockup seç" özel ayarı: tek mockupta yazı rengi için yazısı boyanmış kopya (yoksa üretilir; uygulanmaz)
  if (action === "variant") {
    const text = TEXT_COLORS.includes(String(body?.text)) ? String(body?.text) : null;
    if (!text) return NextResponse.json({ ok: false, error: "Renk seç." });
    const vp = textVariantPath(uid, d.id as string, text);
    const have = await sign(vp);
    if (have && (await fetch(have, { method: "HEAD" }).then((r) => r.ok).catch(() => false))) return NextResponse.json({ ok: true, path: vp });
    const { data: sess } = await supabase.auth.getSession();
    const jwt = sess.session?.access_token;
    if (!jwt) return NextResponse.json({ ok: false, error: "Oturum bulunamadı, sayfayı yenile." }, { status: 401 });
    const src = d.print_path && d.print_status !== "none" ? (d.print_path as string) : ((d.clean_path as string | null) ?? (d.storage_path as string));
    const { data: f } = await supabase.storage.from("designs").download(src);
    const srcUrl = await sign(src);
    if (!f || !srcUrl) return NextResponse.json({ ok: false, error: "Tasarım dosyası okunamadı." });
    const res = await fetch(`${req.nextUrl.origin}/api/mockup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
      body: JSON.stringify({ outline: true, design_url: srcUrl, width: 0, text }),
      signal: AbortSignal.timeout(110000),
    }).catch(() => null);
    const j = res && res.ok ? ((await res.json().catch(() => null)) as { ok?: boolean; text?: string } | null) : null;
    if (!j?.ok) return NextResponse.json({ ok: false, error: "Çizilemedi, bir daha dene." });
    if (!j.text) return NextResponse.json({ ok: false, error: text === "siyah" ? "Bu tasarımda beyaz / açık yazı bulunamadı." : "Bu tasarımda koyu yazı bulunamadı." });
    const out = await sharp(Buffer.from(await f.arrayBuffer())).composite([{ input: Buffer.from(j.text, "base64"), blend: "atop" }]).png({ compressionLevel: 6 }).toBuffer();
    const up = await supabase.storage.from("designs").upload(vp, out, { contentType: "image/png", upsert: true });
    if (up.error) return NextResponse.json({ ok: false, error: "Kaydedilemedi." });
    return NextResponse.json({ ok: true, path: vp });
  }

  if (action === "make") {
    const { data: sess } = await supabase.auth.getSession();
    const jwt = sess.session?.access_token;
    if (!jwt) return NextResponse.json({ ok: false, error: "Oturum bulunamadı, sayfayı yenile." }, { status: 401 });
    const src = d.print_path && d.print_status !== "none" ? (d.print_path as string) : ((d.clean_path as string | null) ?? (d.storage_path as string));
    const { data: f } = await supabase.storage.from("designs").download(src);
    const srcUrl = await sign(src);
    if (!f || !srcUrl) return NextResponse.json({ ok: false, error: "Tasarım dosyası okunamadı." });
    const thick = String(body?.thick ?? "orta");
    const text = ["krem", "beyaz", "siyah"].includes(String(body?.text)) ? String(body?.text) : null;
    const width = light ? 0 : THICK[thick] ? (WIDTH[rep.placement ?? "buyuk"] ?? WIDTH.buyuk) * THICK[thick] : 0;
    if (!width && !text) return NextResponse.json({ ok: false, error: "Kontür ya da yazı rengi seç." });
    const res = await fetch(`${req.nextUrl.origin}/api/mockup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
      body: JSON.stringify({ outline: true, design_url: srcUrl, width, text }),
      signal: AbortSignal.timeout(110000),
    }).catch(() => null);
    const j = res && res.ok ? ((await res.json().catch(() => null)) as { ok?: boolean; outline?: string; text?: string } | null) : null;
    if (!j?.ok) return NextResponse.json({ ok: false, error: "Çizilemedi, bir daha dene." });
    if (text && !j.text && !j.outline) return NextResponse.json({ ok: false, error: light ? "Bu tasarımda beyaz / açık yazı bulunamadı." : "Bu tasarımda koyu yazı bulunamadı." });
    // 1) koyu yazılar açık renge (sadece yazı pikselleri; alfa aynı kalır)
    let img = Buffer.from(await f.arrayBuffer());
    if (j.text) img = await sharp(img).composite([{ input: Buffer.from(j.text, "base64"), blend: "atop" }]).png().toBuffer();
    // 2) kontur ALTTA, tasarım ÜSTTE: tasarımın kendi pikselleri değişmez
    const out = j.outline
      ? await sharp(Buffer.from(j.outline, "base64")).composite([{ input: img }]).png({ compressionLevel: 6 }).toBuffer()
      : await sharp(img).png({ compressionLevel: 6 }).toBuffer();
    const small = await sharp(out).resize(1000, 1000, { fit: "inside", kernel: "lanczos3" }).png().toBuffer();
    const a = await supabase.storage.from("designs").upload(`${base}-new.png`, out, { contentType: "image/png", upsert: true });
    const b = await supabase.storage.from("designs").upload(`${base}-new-s.png`, small, { contentType: "image/png", upsert: true });
    if (a.error || b.error) return NextResponse.json({ ok: false, error: "Kontür kaydedilemedi." });
    return NextResponse.json({ ok: true, side: light ? "light" : "dark", view: await sign(`${base}-new-s.png`) });
  }

  if (action === "apply") {
    const c1 = await supabase.storage.from("designs").copy(`${base}-new.png`, `${base}.png`);
    if (c1.error) {
      await supabase.storage.from("designs").remove([`${base}.png`, `${base}-s.png`]);
      const r1 = await supabase.storage.from("designs").copy(`${base}-new.png`, `${base}.png`);
      if (r1.error) return NextResponse.json({ ok: false, error: "Önce kontürü önizle." });
    }
    await supabase.storage.from("designs").remove([`${base}-s.png`]);
    await supabase.storage.from("designs").copy(`${base}-new-s.png`, `${base}-s.png`);
    const at = new Date().toISOString();
    const next: Record<string, unknown> = light ? { ...rep, light: { path: `${base}.png`, kind: "manual", at } } : { ...rep, dark: { path: `${base}.png`, kind: "outline", at } };
    if (!light && rep.dark && rep.dark.kind !== "outline") next.dark_prev = rep.dark;
    const { error } = await supabase.from("designs").update({ prep_report: next }).eq("id", d.id);
    if (error) return NextResponse.json({ ok: false, error: "Kaydedilemedi." });
    await dropDarkCache();
    return NextResponse.json({ ok: true, applied: true, side: light ? "light" : "dark", view: await sign(`${base}-s.png`) });
  }

  if (action === "remove") {
    const next: Record<string, unknown> = { ...rep };
    if (light) {
      if (rep.light?.kind === "manual") {
        delete next.light;
        const { error } = await supabase.from("designs").update({ prep_report: next }).eq("id", d.id);
        if (error) return NextResponse.json({ ok: false, error: "Kaydedilemedi." });
        await dropDarkCache();
      }
      return NextResponse.json({ ok: true, applied: false, side: "light" });
    }
    if (rep.dark?.kind === "outline") {
      if (rep.dark_prev) next.dark = rep.dark_prev;
      else delete next.dark;
      delete next.dark_prev;
      const { error } = await supabase.from("designs").update({ prep_report: next }).eq("id", d.id);
      if (error) return NextResponse.json({ ok: false, error: "Kaydedilemedi." });
      await dropDarkCache();
    }
    return NextResponse.json({ ok: true, applied: false });
  }
  return NextResponse.json({ ok: false, error: "Bilinmeyen işlem." });
}
