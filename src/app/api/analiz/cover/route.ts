import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { createClient } from "@/lib/supabase/server";
import { DARK_SHIRTS } from "@/lib/print-prep";
import { applyOverride, variantKey, type TplOverride } from "@/lib/tpl-override";
import { makeVariant } from "@/lib/design-variant";

export const maxDuration = 300;

/**
 * Düzelt → "Kapak öner": ilanın tasarımını bulur ya da mockup'tan birebir yeniden üretir (kendi kendini test eder),
 * şablon kütüphanesinden kapak önerir ve mockup'ı çizer. Etsy'ye HİÇBİR ŞEY göndermez;
 * kapak yapma ayrı adımda, kullanıcının onayıyla /api/analiz/image üzerinden olur.
 *
 * POST { action: "source", listingId }            → tasarım dosyası (Drive'da SKU ile ya da yeniden üretim + test)
 * POST { action: "suggest", listingId, skip[] }   → önerilen şablon
 * POST { action: "render", listingId, templateId } → mockup görseli (jpg adresi)
 */

type Check = { attempt: number; textSame: boolean; elementsSame: boolean; color: number; layout: number; pixel: number | null; differences: string[]; passed: boolean };
type Meta = { source: "drive" | "ai"; name?: string; checks?: Check[]; at: string };

const normText = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const uid = u.user.id;
  const body = (await req.json().catch(() => null)) as { action?: string; listingId?: number; templateId?: string; skip?: string[]; fresh?: boolean; override?: TplOverride; draft?: boolean } | null;
  const lid = Number(body?.listingId);
  if (!Number.isFinite(lid) || lid <= 0) return NextResponse.json({ ok: false, error: "İlan yok." }, { status: 400 });
  const base = `${uid}/listing/${lid}`;
  const sign = async (p: string) => (await supabase.storage.from("designs").createSignedUrl(p, 900)).data?.signedUrl ?? null;

  try {
    if (body?.action === "source") return NextResponse.json(await findOrRecreate());
    if (body?.action === "suggest") return NextResponse.json(await suggest());
    if (body?.action === "render") return NextResponse.json(await render());
    return NextResponse.json({ ok: false, error: "Bilinmeyen işlem." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Bir hata oldu, tekrar dene." });
  }

  /* ---------- 1) Tasarım dosyası ---------- */
  async function findOrRecreate() {
    // daha önce bulunduysa/üretildiyse aynısı
    if (!body?.fresh) {
      const { data: mf } = await supabase.storage.from("designs").download(`${base}.json`);
      const url = mf ? await sign(`${base}.png`) : null;
      if (mf && url) return { ok: true, url, meta: JSON.parse(await mf.text()) as Meta };
    }
    // a) Drive: SKU ile orijinal baskı dosyası (birebir)
    const { data: row } = await supabase.from("shop_listings").select("sku").eq("listing_id", lid).maybeSingle();
    const sku = ((row?.sku as string | null) ?? "").trim();
    if (sku.length >= 3) {
      try {
        const { searchDesigns, downloadFile } = await import("@/lib/drive");
        const hits = (await searchDesigns(sku)).filter((h) => /\.png$/i.test(h.name) && !/mock|mockup|kapak|cover/i.test(h.name));
        // en uygun: adı SKU ile başlayan, koyu sürüm olmayan
        hits.sort((a, b) => Number(/dark|koyu/i.test(a.name)) - Number(/dark|koyu/i.test(b.name)) || Number(!a.name.toLowerCase().startsWith(sku.toLowerCase())) - Number(!b.name.toLowerCase().startsWith(sku.toLowerCase())));
        if (hits[0]) {
          const buf = await downloadFile(hits[0].id);
          const png = await sharp(buf).png().toBuffer();
          return await save(png, { source: "drive", name: hits[0].name, at: new Date().toISOString() });
        }
      } catch {
        /* Drive'a ulaşılamadı: yeniden üretime geç */
      }
    }
    // b) Mockup'tan birebir yeniden üretim + otomatik test (en fazla 3 deneme)
    const photos = await listingPhotos();
    if (!photos.length) return { ok: false, error: "İlanın görselleri okunamadı." };
    const { editImage, askJson } = await import("@/lib/openai");
    const checks: Check[] = [];
    let extra = "";
    // ChatGPT köprüsünde her deneme ~2 dk: rota süresi yetmez, tek deneme (kontrol yine yapılır)
    let maxA = 3;
    for (let attempt = 1; attempt <= maxA; attempt++) {
      const out = await editImage({
        images: photos.map((p) => p.png),
        prompt:
          "These are product photos of ONE t-shirt print design shown on mockups. Recreate ONLY the printed graphic as a flat, front-facing print file, EXACTLY as printed: identical text (every letter, word, spelling, capitalization and line break), identical fonts and letter shapes, identical colors, identical drawings, shapes, positions and proportions. Use the photo where the whole print is visible and undistorted. Remove the shirt, fabric texture, wrinkles, folds, shadows, lighting and the background — output the artwork alone on a fully transparent background, centered, filling the canvas. Do NOT add, remove, restyle, fix or redesign anything." +
          extra,
        width: 1024,
        height: 1536,
        quality: "high",
        ref: `ilan ${lid}`,
        purpose: "kapak yeniden üretim",
      });
      if (out.model === "chatgpt") maxA = 1;
      const png = await sharp(out.png).trim({ threshold: 1 }).png().toBuffer().catch(() => out.png);
      const onWhite = await sharp(png).flatten({ background: "#ffffff" }).jpeg({ quality: 90 }).toBuffer();
      const toUrl = (b: Buffer, t: string) => `data:${t};base64,${b.toString("base64")}`;
      const v = await askJson<{ text_photo: string; text_new: string; same_elements: boolean; color_match: number; layout_match: number; full_print_visible: boolean; flat_front: boolean; print_box: number[]; differences: string[] }>({
        system:
          "You are a strict print-quality inspector. Image 1 is the original mockup photo of a t-shirt. Image 2 is a recreated flat print file of that shirt's design. Compare them in extreme detail. text_photo: transcribe EVERY word printed on the shirt in image 1 exactly (in reading order). text_new: transcribe every word in image 2 exactly. same_elements: true only if image 2 has exactly the same drawings/icons/shapes as the print in image 1, nothing added or missing. color_match and layout_match: 0-100. full_print_visible: is the entire print visible in image 1 (not cut by a fold, hair, jewelry or frame edge)? flat_front: is the print in image 1 seen flat from the front (little perspective or wrinkles)? print_box: [x0,y0,x1,y1] of the print in image 1 as fractions 0-1 of width/height. differences: every difference you see, short English phrases (empty if none).",
        user: "Compare.",
        images: [toUrl(photos[0].jpg, "image/jpeg"), toUrl(onWhite, "image/jpeg")],
        schemaName: "print_check",
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["text_photo", "text_new", "same_elements", "color_match", "layout_match", "full_print_visible", "flat_front", "print_box", "differences"],
          properties: {
            text_photo: { type: "string" },
            text_new: { type: "string" },
            same_elements: { type: "boolean" },
            color_match: { type: "number" },
            layout_match: { type: "number" },
            full_print_visible: { type: "boolean" },
            flat_front: { type: "boolean" },
            print_box: { type: "array", items: { type: "number" } },
            differences: { type: "array", items: { type: "string" } },
          },
        },
        timeoutMs: 90000,
      });
      // piksel testi: kapaktaki baskı alanı ile yeni dosya aynı boyda gri tonlu karşılaştırılır (düz çekimlerde)
      let pixel: number | null = null;
      if (v.flat_front && v.print_box?.length === 4) pixel = await pixelScore(photos[0].jpg, png, v.print_box).catch(() => null);
      const textSame = normText(v.text_photo) === normText(v.text_new);
      const passed = textSame && v.same_elements && v.color_match >= 85 && v.layout_match >= 85 && (pixel == null || pixel >= 80);
      checks.push({ attempt, textSame, elementsSame: v.same_elements, color: Math.round(v.color_match), layout: Math.round(v.layout_match), pixel, differences: v.differences ?? [], passed });
      if (passed) return await save(png, { source: "ai", checks, at: new Date().toISOString() });
      extra = ` A previous attempt was rejected for these differences, fix them exactly: ${[...(textSame ? [] : [`text must read exactly: "${v.text_photo}"`]), ...(v.differences ?? [])].join("; ")}.`;
    }
    return { ok: false, error: "Tasarım 3 denemede birebir üretilemedi; bu ilan için kapak önerilmedi.", checks };
  }

  async function listingPhotos() {
    const { etsyFetch } = await import("@/lib/etsy");
    const { results } = await etsyFetch<{ results: { rank: number; url_fullxfull?: string; url_570xN?: string }[] }>(`/listings/${lid}/images`);
    const top = [...results].sort((a, b) => a.rank - b.rank).slice(0, 3);
    const out: { png: Buffer; jpg: Buffer }[] = [];
    for (const i of top) {
      const r = await fetch(i.url_fullxfull ?? i.url_570xN ?? "").catch(() => null);
      if (!r?.ok) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      const img = sharp(buf).resize(1500, 1500, { fit: "inside" });
      out.push({ png: await img.clone().png().toBuffer(), jpg: await img.clone().jpeg({ quality: 88 }).toBuffer() });
    }
    return out;
  }

  async function pixelScore(photoJpg: Buffer, design: Buffer, box: number[]) {
    const m = await sharp(photoJpg).metadata();
    const W = m.width ?? 0;
    const H = m.height ?? 0;
    const [x0, y0, x1, y1] = box.map((v) => Math.min(1, Math.max(0, v)));
    const left = Math.round(x0 * W);
    const top = Math.round(y0 * H);
    const width = Math.max(8, Math.round((x1 - x0) * W));
    const height = Math.max(8, Math.round((y1 - y0) * H));
    const S = 96;
    const crop = await sharp(photoJpg).extract({ left, top, width: Math.min(width, W - left), height: Math.min(height, H - top) }).resize(S, S, { fit: "fill" }).greyscale().normalise().raw().toBuffer();
    // tişört rengini kırpılan alanın köşesinden al, yeni dosyayı onun üstüne koy
    const { dominant } = await sharp(photoJpg).extract({ left, top, width: Math.max(4, Math.round(width * 0.05)), height: Math.max(4, Math.round(height * 0.05)) }).stats();
    const comp = await sharp(design).resize(S, S, { fit: "fill" }).flatten({ background: { r: dominant.r, g: dominant.g, b: dominant.b } }).greyscale().normalise().raw().toBuffer();
    let diff = 0;
    for (let i = 0; i < crop.length; i++) diff += Math.abs(crop[i] - comp[i]);
    return Math.round(100 - (diff / crop.length / 255) * 100);
  }

  async function save(png: Buffer, meta: Meta) {
    const up = await supabase.storage.from("designs").upload(`${base}.png`, png, { contentType: "image/png", upsert: true });
    if (up.error) throw new Error("Tasarım kaydedilemedi.");
    await supabase.storage.from("designs").upload(`${base}.json`, Buffer.from(JSON.stringify(meta)), { contentType: "application/json", upsert: true });
    return { ok: true, url: await sign(`${base}.png`), meta };
  }

  /* ---------- 2) Şablon önerisi: önce katlı Ivory, sonra manken Ivory, arada başka açık renkler ---------- */
  async function suggest() {
    const { data: rows } = await supabase.from("mockup_templates").select("id, name, color, kind, storage_path, cfg").eq("product", "tshirt").eq("enabled", true);
    const skip = new Set(body?.skip ?? []);
    const ok = (rows ?? []).filter((t) => !!(t.cfg as { approved?: boolean } | null)?.approved && !DARK_SHIRTS.includes(String(t.color)) && String(t.color) !== "Chart" && !/^Chart \d+ - /.test(String(t.name)) && !skip.has(t.id as string)); // chart şablonları asla kapak önerilmez
    const rank = (t: { color: unknown; kind: unknown }) => (String(t.color) === "Ivory" ? 0 : 2) + (t.kind === "katli" ? 0 : 1);
    // aynı sıradakiler arasında rastgele: mağaza kopyala-yapıştır gibi görünmesin
    ok.sort((a, b) => rank(a) - rank(b) || Math.random() - 0.5);
    // her 4 öneriden biri farklı (Ivory olmayan) olsun
    const pick = skip.size % 4 === 3 ? (ok.find((t) => String(t.color) !== "Ivory") ?? ok[0]) : ok[0];
    if (!pick) return { ok: false, error: "Önerilecek onaylı açık renk şablon kalmadı." };
    const url = (await supabase.storage.from("mockups").createSignedUrl(pick.storage_path as string, 900)).data?.signedUrl ?? null;
    // büyütme penceresindeki "sadece bu kapak için ayarla" düğmeleri şablonun baskı alanından başlar
    const areas = (((pick.cfg as { areas?: { corners?: number[][]; stretch?: boolean }[] } | null)?.areas) ?? []).map((a) => ({ corners: Array.isArray(a.corners) && a.corners.length === 4 ? a.corners : [], stretch: !!a.stretch }));
    const size = ((pick.cfg as { size?: number[] } | null)?.size ?? null) as number[] | null;
    return { ok: true, template: { id: pick.id, name: pick.name, color: pick.color, kind: pick.kind, url, areas, size }, left: ok.length - 1 };
  }

  /* ---------- 3) Mockup çizimi (sunucu motoru) ---------- */
  async function render() {
    const { data: t } = await supabase.from("mockup_templates").select("id, storage_path, cfg").eq("id", String(body?.templateId ?? "")).maybeSingle();
    if (!t) return { ok: false, error: "Şablon bulunamadı." };
    let ds = await sign(`${base}.png`);
    const ts = (await supabase.storage.from("mockups").createSignedUrl(t.storage_path as string, 900)).data?.signedUrl ?? null;
    if (!ds || !ts) return { ok: false, error: "Önce tasarım dosyası hazırlanmalı." };
    // override: sadece bu kapak için baskı yeri ayarı (şablon kütüphanesine yazılmaz)
    const ov = body?.override && Array.isArray(body.override.quads) ? { ...body.override, place: "buyuk" } : null;
    // bu kapakta yazı rengi / kontür: tasarımın o ayarlı kopyası (bir kez hazırlanır, sonra hazırdan)
    const vk = variantKey(ov);
    if (vk) {
      const vp = `${base}-v9-${vk}.png`;
      let vu = await sign(vp);
      if (vu && !(await fetch(vu, { method: "HEAD" }).then((r) => r.ok).catch(() => false))) vu = null;
      if (!vu) {
        const { data: sess0 } = await supabase.auth.getSession();
        const { data: f } = await supabase.storage.from("designs").download(`${base}.png`);
        if (!f || !sess0.session?.access_token) return { ok: false, error: "Tasarım dosyası okunamadı." };
        const v = await makeVariant(req.nextUrl.origin, sess0.session.access_token, ds, Buffer.from(await f.arrayBuffer()), ov?.text ?? null, ov?.outline ?? null);
        if (!v.ok) return { ok: false, error: v.error };
        await supabase.storage.from("designs").upload(vp, v.png, { contentType: "image/png", upsert: true });
        vu = await sign(vp);
      }
      if (vu) ds = vu;
    }
    const cfg = applyOverride(structuredClone((t.cfg ?? {}) as { areas?: Record<string, unknown>[] }), ov);
    for (const a of cfg.areas ?? []) a.placement = "buyuk";
    const { data: sess } = await supabase.auth.getSession();
    const jwt = sess.session?.access_token;
    const res = await fetch(`${req.nextUrl.origin}/api/mockup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
      // draft: ayar yaparken hızlı önizleme (küçük boy); "Kapak yap" tam boy çizer
      body: JSON.stringify({ design_url: ds, template_url: ts, cfg, quality: body?.draft ? 80 : 92, occluder: false, max_side: body?.draft ? 1000 : 2000 }),
      signal: AbortSignal.timeout(170000),
    }).catch(() => null);
    if (!res?.ok || !(res.headers.get("content-type") ?? "").startsWith("image/jpeg")) {
      const e = res ? ((await res.json().catch(() => null)) as { error?: string } | null) : null;
      return { ok: false, error: e?.error ?? "Mockup motoru cevap vermedi, tekrar dene." };
    }
    const jpg = Buffer.from(await res.arrayBuffer());
    const path = `${base}-kapak-${t.id}${ov ? "-ayar" : ""}${vk ? "-" + vk : ""}${body?.draft ? "-taslak" : ""}.jpg`;
    await supabase.storage.from("designs").upload(path, jpg, { contentType: "image/jpeg", upsert: true });
    return { ok: true, url: await sign(path), bytes: jpg.length };
  }
}
