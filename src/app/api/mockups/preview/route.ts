import { NextResponse, type NextRequest } from "next/server";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { createClient } from "@/lib/supabase/server";
import { DARK_SHIRTS, LIGHT_SHIRTS } from "@/lib/print-prep";
import { applyOverride, TEXT_COLORS, textVariantPath, type TplOverride, resolveMetin } from "@/lib/tpl-override";

export const maxDuration = 120;

/** Isıtma: panel açıkken servis hazır kalsın (hiçbir şey yapmaz) */
export function GET() {
  return NextResponse.json({ ok: true });
}

/** Yerleşim düzenleyicide tek şablonu, kaydedilmemiş ayarla, gerçek bir tasarımla dener */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const uid = u.user.id;
  const { data: sess } = await supabase.auth.getSession();
  const jwt = sess.session?.access_token;
  if (!jwt) return NextResponse.json({ ok: false, error: "Oturum bulunamadı, sayfayı yenile." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { templateId?: string; designId?: string; cfg?: unknown; color?: string; cache?: boolean; occluder?: boolean; placement?: string; quads?: number[][][]; override?: TplOverride; plan?: boolean } | null;
  const { data: t } = await supabase.from("mockup_templates").select("id, storage_path, color, cfg").eq("id", String(body?.templateId ?? "")).maybeSingle();
  if (!t) return NextResponse.json({ ok: false, error: "Şablon bulunamadı." });
  const { data: d } = await supabase
    .from("designs")
    .select("id, print_path, print_status, prep_report, storage_path, status")
    .eq("id", String(body?.designId ?? ""))
    .maybeSingle();
  // saklanmamış (temizlenmemiş) tasarım: üretilen ham PNG ile önizleme
  const raw = !d?.print_path || d.print_status === "none";
  if (!d || (raw && !(d.status === "ok" && d.storage_path))) return NextResponse.json({ ok: false, error: "Denemek için hazırlanmış bir tasarım seç." });

  // "Mockup seç" penceresi: kayıtlı ayarla gerçek motor çıktısı; şablon ayarı değişmedikçe saklanan kopya kullanılır
  // "Mockup seç" büyütme penceresi: bu tasarıma özel, kaydedilmemiş tek seferlik ayar (şablona yazılmaz)
  const baseCfg = applyOverride((body?.cfg ?? t.cfg) as { areas?: Record<string, unknown>[] } | null, body?.override && !body?.cache ? body.override : null);
  // yerleşim: istekte yoksa tasarımın kayıtlı seçimi (Büyük / Minimalist / Cep)
  const placement = ["buyuk", "orta", "cep", "metin"].includes(String(body?.placement)) ? String(body?.placement) : ((d.prep_report as { placement?: string } | null)?.placement ?? "buyuk");
  const cfg = baseCfg ? structuredClone(baseCfg) : baseCfg;
  for (const a of cfg?.areas ?? []) a.placement = placement;
  if (!Array.isArray(body?.quads)) resolveMetin(cfg);
  // ayar ekranı: kaydedilmemiş (ekranda ayarlanan) alanlarla kolye katmanı
  if (Array.isArray(body?.quads))
    (cfg?.areas ?? []).forEach((a, i) => {
      const q = body!.quads![i];
      if (Array.isArray(q) && q.length === 4) {
        a.corners = q;
        a.placement = "buyuk";
        delete a.place_corners;
      }
    });
  // elle eklenen kontür: değişince eski önizlemeler kullanılmaz
  const darkRep = (d.prep_report as { dark?: { path?: string; kind?: string; at?: string } | null } | null)?.dark;
  const lightRep = (d.prep_report as { light?: { path?: string; kind?: string; at?: string } | null } | null)?.light;
  const outlineKey = (darkRep?.kind === "outline" ? `o${darkRep.at ?? ""}` : "") + (lightRep?.kind === "manual" ? `l${lightRep.at ?? ""}` : "");
  const cachePath = body?.cache ? `${uid}/prev/${d.id}/${t.id}-${raw ? "raw2-" : ""}${createHash("sha1").update((placement === "buyuk" ? "v5" : "v6net") + outlineKey + JSON.stringify(cfg ?? {})).digest("hex").slice(0, 10)}.jpg` : null;
  if (cachePath) {
    const { data: hit } = await supabase.storage.from("mockups").download(cachePath);
    if (hit) return new NextResponse(Buffer.from(await hit.arrayBuffer()), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
  }

  // Koyu tişörtte krem yazılı sürüm, açıkta normal sürüm (mockup üretimindeki kuralın aynısı)
  const color = typeof body?.color === "string" ? body.color : (t.color as string);
  const darkSrc = (d.prep_report as { dark?: { path?: string } | null } | null)?.dark?.path;
  const useDark = (!raw || darkRep?.kind === "outline") && !!darkSrc && DARK_SHIRTS.includes(color);
  // elle seçilen "Yazı: Siyah" açık tişört sürümü (sadece açık tişörtlerde)
  const useLight = !useDark && lightRep?.kind === "manual" && !!lightRep.path && LIGHT_SHIRTS.includes(color);
  const mockPath = `${uid}/${d.id}-mock${useDark ? "-dark" : useLight ? "-lightm" : raw ? "raw2" : ""}.png`;
  let ds = (await supabase.storage.from("designs").createSignedUrl(mockPath, 600)).data?.signedUrl ?? null;
  if (ds && !(await fetch(ds, { method: "HEAD" }).then((r) => r.ok).catch(() => false))) ds = null;
  if (!ds) {
    const { data: f } = await supabase.storage.from("designs").download(useDark ? darkSrc! : useLight ? lightRep!.path! : raw ? (d.storage_path as string) : (d.print_path as string));
    if (!f) return NextResponse.json({ ok: false, error: "Baskı dosyası okunamadı." });
    const small = await sharp(Buffer.from(await f.arrayBuffer())).resize(2100, 2400, { kernel: "lanczos3", fit: "inside" }).png({ compressionLevel: 6 }).toBuffer();
    const up = await supabase.storage.from("designs").upload(mockPath, small, { contentType: "image/png", upsert: true });
    if (up.error) return NextResponse.json({ ok: false, error: "Tasarım hazırlanamadı." });
    ds = (await supabase.storage.from("designs").createSignedUrl(mockPath, 600)).data?.signedUrl ?? null;
  }
  // özel ayar: bu mockupta yazı rengi değişmiş kopya (önceden "variant" ile hazırlanır)
  const ovText = !body?.cache && body?.override?.text && TEXT_COLORS.includes(body.override.text) ? body.override.text : null;
  if (ovText) {
    const vu = (await supabase.storage.from("designs").createSignedUrl(textVariantPath(uid, d.id as string, ovText), 600)).data?.signedUrl ?? null;
    if (vu) ds = vu;
  }
  // HIZ: "Mockup seç" önizlemesi küçük kopyalarla çalışır (şablon 1100 px JPEG, tasarım ~1000 px) — dosya indirme 10-20 kat az
  let ts: string | null | undefined = null;
  let cfgScale = 0;
  if (body?.cache && !body?.occluder && placement === "buyuk") {
    try {
      const thumbPath = `${t.storage_path as string}.p1100.jpg`;
      const tcfg = (t.cfg ?? {}) as { size?: number[] } & Record<string, unknown>;
      let size = Array.isArray(tcfg.size) && tcfg.size.length === 2 ? tcfg.size : null;
      let thumbUrl = size ? ((await supabase.storage.from("mockups").createSignedUrl(thumbPath, 600)).data?.signedUrl ?? null) : null;
      if (thumbUrl && !(await fetch(thumbUrl, { method: "HEAD" }).then((r) => r.ok).catch(() => false))) thumbUrl = null;
      if (!thumbUrl) {
        const { data: tf } = await supabase.storage.from("mockups").download(t.storage_path as string);
        if (tf) {
          const buf = Buffer.from(await tf.arrayBuffer());
          const meta = await sharp(buf).metadata();
          size = [meta.width ?? 0, meta.height ?? 0];
          const th = await sharp(buf).resize(1100, 1100, { fit: "inside" }).jpeg({ quality: 90 }).toBuffer();
          const up = await supabase.storage.from("mockups").upload(thumbPath, th, { contentType: "image/jpeg", upsert: true });
          if (!up.error && size[0]) {
            await supabase.from("mockup_templates").update({ cfg: { ...tcfg, size } }).eq("id", t.id);
            thumbUrl = (await supabase.storage.from("mockups").createSignedUrl(thumbPath, 600)).data?.signedUrl ?? null;
          }
        }
      }
      if (thumbUrl && size && size[0]) {
        ts = thumbUrl;
        cfgScale = Math.min(1, 1100 / Math.max(size[0], size[1]));
      }
      // tasarımın küçük kopyası
      const sPath = mockPath.replace(/\.png$/, "-s.png");
      let su = (await supabase.storage.from("designs").createSignedUrl(sPath, 600)).data?.signedUrl ?? null;
      if (su && !(await fetch(su, { method: "HEAD" }).then((r) => r.ok).catch(() => false))) su = null;
      if (!su && ds) {
        const big = await fetch(ds).then((r) => r.arrayBuffer()).catch(() => null);
        if (big) {
          const sm = await sharp(Buffer.from(big)).resize(1050, 1200, { kernel: "lanczos3", fit: "inside" }).png({ compressionLevel: 6 }).toBuffer();
          const up2 = await supabase.storage.from("designs").upload(sPath, sm, { contentType: "image/png", upsert: true });
          if (!up2.error) su = (await supabase.storage.from("designs").createSignedUrl(sPath, 600)).data?.signedUrl ?? null;
        }
      }
      if (su) ds = su;
    } catch {
      ts = null;
      cfgScale = 0;
    }
  }
  if (!ts) ts = (await supabase.storage.from("mockups").createSignedUrl(t.storage_path as string, 600)).data?.signedUrl;
  if (!ds || !ts) return NextResponse.json({ ok: false, error: "Dosya adresi alınamadı." });

  // Çok renkli şablon (renk tablosu): koyu tişört alanları tasarımın koyu sürümünü kullanır
  let dsDark: string | null = null;
  if (darkSrc && (!raw || darkRep?.kind === "outline") && ((cfg?.areas ?? []) as { dark?: boolean }[]).some((a) => a?.dark)) {
    const dPath = `${uid}/${d.id}-mock-dark.png`;
    dsDark = (await supabase.storage.from("designs").createSignedUrl(dPath, 600)).data?.signedUrl ?? null;
    if (dsDark && !(await fetch(dsDark, { method: "HEAD" }).then((r) => r.ok).catch(() => false))) dsDark = null;
    if (!dsDark) {
      const { data: fd } = await supabase.storage.from("designs").download(darkSrc);
      if (fd) {
        const small = await sharp(Buffer.from(await fd.arrayBuffer())).resize(2100, 2400, { kernel: "lanczos3", fit: "inside" }).png({ compressionLevel: 6 }).toBuffer();
        const up = await supabase.storage.from("designs").upload(dPath, small, { contentType: "image/png", upsert: true });
        if (!up.error) dsDark = (await supabase.storage.from("designs").createSignedUrl(dPath, 600)).data?.signedUrl ?? null;
      }
    }
  }
  const engineBody = { design_url: ds, ...(dsDark ? { design_dark_url: dsDark } : {}), template_url: ts, cfg, quality: 85, occluder: !!body?.occluder, ...(cfgScale ? { cfg_scale: cfgScale } : { max_side: body?.cache && placement === "buyuk" ? 1100 : 1600 }) };
  // BİLGİSAYARDAKİ MOTOR: çizim işini tarayıcı senin bilgisayarındaki motora yaptırır (aynı kod, aynı ayar);
  // burada sadece hazır iş tarifi döner. Motor yoksa tarayıcı normal yoldan (sunucu motoru) ister.
  if (body?.plan) return NextResponse.json({ ok: true, engine: engineBody });
  const res = await fetch(`${req.nextUrl.origin}/api/mockup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
    body: JSON.stringify(engineBody),
    signal: AbortSignal.timeout(110000),
  }).catch(() => null);
  if (body?.occluder && res && res.ok && (res.headers.get("content-type") ?? "").startsWith("image/png")) {
    return new NextResponse(Buffer.from(await res.arrayBuffer()), { headers: { "Content-Type": "image/png", "Cache-Control": "no-store" } });
  }
  if (!res || !res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/jpeg")) {
    const e = res ? ((await res.json().catch(() => null)) as { error?: string } | null) : null;
    return NextResponse.json({ ok: false, error: e?.error ?? "Motor cevap vermedi, bir daha dene." });
  }
  const jpg = Buffer.from(await res.arrayBuffer());
  if (cachePath) {
    // minimalist/cep küçük basılır: önizleme büyük ve net saklanır ki yazı okunsun
    const net = placement !== "buyuk";
    const small = await sharp(jpg).resize(net ? 1600 : 900, net ? 1600 : 900, { fit: "inside" }).jpeg({ quality: net ? 90 : 82 }).toBuffer();
    await supabase.storage.from("mockups").upload(cachePath, small, { contentType: "image/jpeg", upsert: true });
    return new NextResponse(small, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
  }
  const fill = res.headers.get("x-mockup-fill");
  return new NextResponse(jpg, {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store", ...(fill ? { "X-Mockup-Fill": fill } : {}) },
  });
}
