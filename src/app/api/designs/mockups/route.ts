import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { createClient } from "@/lib/supabase/server";
import { applyOverride, textVariantPath, variantKey, type TplOverride, resolveMetin } from "@/lib/tpl-override";
import { DARK_SHIRTS, LIGHT_SHIRTS, cleanDesign, darkShirtVersion, fitToPrint, lightShirtVersion } from "@/lib/print-prep";
import { accessToken, createFolder, deleteFile, uploadFile, uploadLarge } from "@/lib/drive-oauth";
import { applyPrintStyle, PRINT_STYLE_TR, strengthFromOverrides, styleFromOverrides, type PrintStyle } from "@/lib/print-style";

export const maxDuration = 300;

const COLOR_SLUG = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "") || "x";
const safeName = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "") || "Genel";

type Tpl = { id: string; name: string; color: string; kind: string; storage_path: string; cfg: unknown; sort: number; product?: string };
/** Çok renkli şablon (renk tablosu vb.): koyu tişört alanı varsa tasarımın koyu sürümü de gönderilir */
const hasDarkArea = (t: { cfg: unknown }) => !!((t.cfg as { areas?: { dark?: boolean }[] } | null)?.areas ?? []).some((a) => a?.dark);

/** Baskıya hazır tasarımı, Mockup Studio motoruyla tüm şablonlara yerleştirir */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const uid = u.user.id;
  const { data: sess } = await supabase.auth.getSession();
  const jwt = sess.session?.access_token;
  if (!jwt) return NextResponse.json({ ok: false, error: "Oturum bulunamadı, sayfayı yenile." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { id?: string; start?: number; count?: number; retry?: boolean; tpls?: string[] } | null;
  const id = String(body?.id ?? "");
  const { data: d } = await supabase
    .from("designs")
    .select("id, product_type, shop_id, print_path, print_status, prep_report, mock_tpls, ref_id, parent_id, dark_of, drive_print_id")
    .eq("id", id)
    .maybeSingle();
  // Mockup için Upscayl beklenmez: temizlenmiş (geçici büyütülmüş) dosya mockupta zaten küçültülüyor
  if (!d || !d.print_path || d.print_status === "none")
    return NextResponse.json({ ok: false, error: "Tasarım önce hazırlanmalı." });

  const { data: tplRows } = await supabase
    .from("mockup_templates")
    .select("id, name, color, kind, storage_path, cfg, sort, product")
    .eq("product", d.product_type)
    .eq("enabled", true)
    .order("sort", { ascending: true })
    .order("name", { ascending: true });
  let allTpls = (tplRows ?? []) as Tpl[];
  // Uzun kol / sweatshirt için şablon yoksa aynı baskı kısa kol tişört şablonlarında gösterilir
  if (!allTpls.length && ["longsleeve", "sweatshirt"].includes(d.product_type as string)) {
    const { data: tee } = await supabase
      .from("mockup_templates")
      .select("id, name, color, kind, storage_path, cfg, sort, product")
      .eq("product", "tshirt")
      .eq("enabled", true)
      .order("sort", { ascending: true })
      .order("name", { ascending: true });
    allTpls = (tee ?? []) as Tpl[];
  }
  // tişört şablonlarından yalnız onaylılar kullanılır (Şablon onayı ekranı)
  allTpls = allTpls.filter((t) => t.product !== "tshirt" || !!(t.cfg as { approved?: boolean } | null)?.approved);
  // Rakip kuralı: rakibin renk+kapak tipi liste dışı bir şablondaysa bu tasarıma o şablon da eklenir
  {
    const { marketFor, refOf } = await import("@/lib/etsy-draft");
    const mk = await marketFor(await refOf(d as { ref_id?: string | null; parent_id?: string | null; dark_of?: string | null }));
    if (mk?.match?.where === "kutuphane" && mk.match.template && !allTpls.some((t) => t.name === mk.match!.template)) {
      const { data: extra } = await supabase.from("mockup_templates").select("id, name, color, kind, storage_path, cfg, sort, product").eq("name", mk.match.template).eq("product", "tshirt").maybeSingle();
      if (extra && (extra.cfg as { approved?: boolean } | null)?.approved) allTpls = [extra as Tpl, ...allTpls];
    }
  }
  // "Mockup seç" ile seçilen şablonlar: gelirse kaydedilir; kayıtlı seçim varsa sadece onlar üretilir
  let sel = (d.mock_tpls as string[] | null) ?? null;
  if (Array.isArray(body?.tpls)) {
    const want = new Set(body.tpls.map(String));
    sel = allTpls.filter((t) => want.has(t.id)).map((t) => t.id);
    if (!sel.length) return NextResponse.json({ ok: false, error: "En az bir mockup seç." });
    await supabase.from("designs").update({ mock_tpls: sel }).eq("id", d.id);
  }
  // Metin tasarımlar: elle seçim yoksa sadece "Metin tasarımlar" listesindeki şablonlar (+ chart görselleri)
  if (!sel) {
    const pr = (d.prep_report ?? null) as { placement?: string; text_design?: unknown } | null;
    if (pr?.text_design || pr?.placement === "metin") {
      const isMetin = (n: string) => /^metin/.test(n.toLocaleLowerCase("tr").replace(/[^a-zçğıöşü]/g, ""));
      const listed = allTpls.filter((t) => (((t.cfg as { lists?: string[] } | null)?.lists ?? []) as string[]).some(isMetin));
      if (listed.length) {
        sel = [...listed, ...allTpls.filter((t) => String(t.color) === "Chart" && !listed.includes(t))].map((t) => t.id);
        await supabase.from("designs").update({ mock_tpls: sel }).eq("id", d.id);
      }
    }
  }
  if (sel) {
    const keep = new Set(sel);
    const picked = allTpls.filter((t) => keep.has(t.id));
    if (picked.length) allTpls = picked;
  }
  if (!allTpls.length) return NextResponse.json({ ok: false, noTemplates: true, error: "Bu ürün için mockup şablonu yok. Mockup şablonları sayfasından ekle." });
  // Parça parça çalışır (bağlantı zaman aşımına düşmesin): start..start+count
  const start = Math.max(0, Math.floor(Number(body?.start ?? 0)));
  const count = Math.max(1, Math.floor(Number(body?.count ?? allTpls.length)));
  const tpls = allTpls.slice(start, start + count);
  const next = start + count < allTpls.length ? start + count : null;

  // Motor için küçültülmüş tasarım (4200×4800 → 2100×2400, aynı yerleşim)
  const mockPath = `${uid}/${d.id}-mock.png`;
  let wide = false;
  {
    const { data: f, error } = await supabase.storage.from("designs").download(d.print_path as string);
    if (error || !f) return NextResponse.json({ ok: false, error: "Baskı dosyası okunamadı." });
    const buf = Buffer.from(await f.arrayBuffer());
    // render.py kuralı: geniş/kısa tasarım (yükseklik < genişliğin yarısı) yakadan biraz daha aşağı iner
    try {
      const { info } = await sharp(buf).trim({ threshold: 0 }).toBuffer({ resolveWithObject: true });
      wide = info.height / Math.max(1, info.width) < 0.5;
    } catch {
      wide = false;
    }
    const small = await sharp(buf).resize(2100, 2400, { kernel: "lanczos3", fit: "inside" }).png({ compressionLevel: 6 }).toBuffer();
    const up = await supabase.storage.from("designs").upload(mockPath, small, { contentType: "image/png", upsert: true });
    if (up.error) return NextResponse.json({ ok: false, error: "Tasarım hazırlanamadı." });
  }
  // Koyu tişörtler için sürüm: 1) yapay zekâ koyu sürümü 2) baskı dosyasındaki koyu sürüm 3) otomatik renk değişimi
  let darkUrl: string | null = null;
  let darkBuf: Buffer | null = null;
  const { data: aiDark } = await supabase
    .from("designs")
    .select("storage_path")
    .eq("dark_of", d.id)
    .eq("status", "ok")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  // elle eklenen koyu tişört konturu, varsa her şeyden önce gelir
  const outlineDark = (d.prep_report as { dark?: { kind?: string } | null } | null)?.dark?.kind === "outline";
  if (aiDark?.storage_path && !outlineDark) {
    const { data: fa } = await supabase.storage.from("designs").download(aiDark.storage_path as string);
    if (fa) {
      try {
        const { png } = await cleanDesign(Buffer.from(await fa.arrayBuffer()));
        darkBuf = (await fitToPrint(png)).png;
      } catch {
        darkBuf = null;
      }
    }
  }
  const darkSrc = (d.prep_report as { dark?: { path?: string } | null } | null)?.dark?.path;
  if (!darkBuf && darkSrc) {
    const { data: f2 } = await supabase.storage.from("designs").download(darkSrc);
    if (f2) darkBuf = Buffer.from(await f2.arrayBuffer());
  }
  if (!darkBuf && tpls.some((t) => DARK_SHIRTS.includes(t.color) || hasDarkArea(t))) {
    const { data: f3 } = await supabase.storage.from("designs").download(d.print_path as string);
    if (f3) {
      const dv = await darkShirtVersion(Buffer.from(await f3.arrayBuffer()));
      if (dv.recolored > 0) darkBuf = dv.png;
    }
  }
  if (darkBuf) {
    {
      const small2 = await sharp(darkBuf).resize(2100, 2400, { kernel: "lanczos3", fit: "inside" }).png({ compressionLevel: 6 }).toBuffer();
      const p2 = `${uid}/${d.id}-mock-dark.png`;
      const up2 = await supabase.storage.from("designs").upload(p2, small2, { contentType: "image/png", upsert: true });
      if (!up2.error) darkUrl = (await supabase.storage.from("designs").createSignedUrl(p2, 900)).data?.signedUrl ?? null;
    }
  }
  // Açık tişörtler (Ivory, White…) için: beyaz yazı/çizgiler koyu renge çevrilmiş sürüm (tasarım aynı)
  let lightUrl: string | null = null;
  if (tpls.some((t) => LIGHT_SHIRTS.includes(t.color))) {
    let lightBuf: Buffer | null = null;
    // elle seçilen "Yazı: Siyah" açık tişört sürümü her şeyden önce gelir
    const manualLight = (d.prep_report as { light?: { path?: string; kind?: string } | null } | null)?.light;
    if (manualLight?.kind === "manual" && manualLight.path) {
      const { data: fm } = await supabase.storage.from("designs").download(manualLight.path);
      if (fm) lightBuf = Buffer.from(await fm.arrayBuffer());
    }
    const { data: lc } = lightBuf ? { data: null } : await supabase
      .from("designs")
      .select("storage_path")
      .eq("parent_id", d.id)
      .eq("variant", "light")
      .eq("status", "ok")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lc?.storage_path) {
      const { data: fl } = await supabase.storage.from("designs").download(lc.storage_path as string);
      if (fl) {
        try {
          lightBuf = (await fitToPrint((await cleanDesign(Buffer.from(await fl.arrayBuffer()))).png)).png;
        } catch {
          lightBuf = null;
        }
      }
    }
    if (!lightBuf) {
      const { data: f4 } = await supabase.storage.from("designs").download(d.print_path as string);
      if (f4) {
        const lv = await lightShirtVersion(Buffer.from(await f4.arrayBuffer()));
        if (lv.recolored > 0) lightBuf = lv.png;
      }
    }
    if (lightBuf) {
      const small3 = await sharp(lightBuf).resize(2100, 2400, { kernel: "lanczos3", fit: "inside" }).png({ compressionLevel: 6 }).toBuffer();
      const p3 = `${uid}/${d.id}-mock-light.png`;
      const up3 = await supabase.storage.from("designs").upload(p3, small3, { contentType: "image/png", upsert: true });
      if (!up3.error) lightUrl = (await supabase.storage.from("designs").createSignedUrl(p3, 900)).data?.signedUrl ?? null;
    }
  }
  const { data: ds } = await supabase.storage.from("designs").createSignedUrl(mockPath, 900);
  const { data: ts } = await supabase.storage.from("mockups").createSignedUrls(tpls.map((t) => t.storage_path), 900);
  const tUrl = new Map((ts ?? []).map((x) => [x.path, x.signedUrl]));
  if (!ds?.signedUrl) return NextResponse.json({ ok: false, error: "Dosya adresi alınamadı." });

  // Drive: POD Panel / Mockuplar / <Mağaza> / <Mağaza-id8>
  let shop = "Genel";
  if (d.shop_id) {
    const { data: s } = await supabase.from("shops").select("name").eq("id", d.shop_id).maybeSingle();
    if (s?.name) shop = s.name as string;
  }
  let driveFolder: string | null = null;
  let driveToken: string | null = null;
  let driveNote = "Drive bağlı değil";
  const { data: dw } = await supabase.from("drive_oauth").select("root_folder_id, shop_folders").maybeSingle();
  if (dw?.root_folder_id) {
    try {
      driveToken = await accessToken();
      const folders = (dw.shop_folders as Record<string, string>) ?? {};
      let root = folders["mockups"];
      if (!root) {
        root = await createFolder(driveToken, "Mockuplar", dw.root_folder_id as string);
        await supabase.rpc("drive_oauth_set_shop_folder", { p_shop: "mockups", p_folder: root });
      }
      let shopF = folders["mockups:" + shop];
      if (!shopF) {
        shopF = await createFolder(driveToken, shop, root);
        await supabase.rpc("drive_oauth_set_shop_folder", { p_shop: "mockups:" + shop, p_folder: shopF });
      }
      const prev = (d.prep_report as { mockupFolder?: string } | null)?.mockupFolder;
      driveFolder = prev ?? (await createFolder(driveToken, `${safeName(shop)}-${d.id.slice(0, 8)}`, shopF));
      driveNote = `Mockuplar/${shop} klasörüne kondu`;
    } catch {
      driveToken = null;
      driveNote = "Drive'a yazılamadı";
    }
  }

  // Eski mockup'ların Drive kopyalarını sil (yeniden üretimde çift olmasın)
  const sortsNow = tpls.map((_, i) => start + i);
  const { data: old } =
    start === 0 && !body?.retry
      ? await supabase.from("design_mockups").select("drive_id").eq("design_id", d.id)
      : await supabase.from("design_mockups").select("drive_id").eq("design_id", d.id).in("sort", sortsNow);
  if (driveToken) for (const o of old ?? []) if (o.drive_id) await deleteFile(driveToken, o.drive_id as string);
  if (start === 0 && !body?.retry) await supabase.from("design_mockups").delete().eq("design_id", d.id);
  else await supabase.from("design_mockups").delete().eq("design_id", d.id).in("sort", sortsNow);

  const origin = req.nextUrl.origin;
  const placement = (d.prep_report as { placement?: string } | null)?.placement ?? "buyuk";
  // "Mockup seç"te bu tasarıma özel (tek seferlik) yapılan şablon ayarı: sadece bu üretimde kullanılır
  const overrides = ((d.prep_report as { tpl_override?: Record<string, TplOverride> } | null)?.tpl_override ?? {}) as Record<string, TplOverride>;
  const wideCfg = (t: Tpl) => {
    const ov = overrides[t.id];
    const c = structuredClone(ov && ov.place === placement ? applyOverride(t.cfg, ov) : t.cfg) as { areas?: Record<string, unknown>[] };
    for (const a of c.areas ?? []) {
      if (wide) a.top_gap = t.kind === "katli" ? 0.16 : 0.18;
      a.placement = placement; // Büyük / Minimalist (göğüs ortası) / Cep / Metin
    }
    return resolveMetin(c) as typeof c;
  };
  // özel ayar: bazı mockuplarda yazı rengi değişmiş kopya kullanılır
  const variantUrl = new Map<string, string>();
  for (const ov of Object.values(overrides)) {
    const key = variantKey(ov);
    if (!key || variantUrl.has(key)) continue;
    const u = (await supabase.storage.from("designs").createSignedUrl(textVariantPath(uid, d.id as string, key), 900)).data?.signedUrl;
    if (u) variantUrl.set(key, u);
  }
  const designFor = (t: Tpl) => {
    const ov = overrides[t.id];
    const vk = ov && ov.place === placement ? variantKey(ov) : null;
    const v = vk ? variantUrl.get(vk) : undefined;
    return v ?? (darkUrl && DARK_SHIRTS.includes(t.color) ? darkUrl : lightUrl && LIGHT_SHIRTS.includes(t.color) ? lightUrl : ds!.signedUrl);
  };
  const results: { name: string; idx: number; ok: boolean; error?: string }[] = [];
  const one = async (t: Tpl, idx: number) => {
    const url = tUrl.get(t.storage_path);
    if (!url) return results.push({ name: t.name, idx, ok: false, error: "şablon dosyası yok" });
    try {
      const res = await fetch(`${origin}/api/mockup`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
        body: JSON.stringify({ design_url: designFor(t), ...(hasDarkArea(t) && darkUrl ? { design_dark_url: darkUrl } : {}), template_url: url, cfg: wideCfg(t), quality: 90 }),
        signal: AbortSignal.timeout(120000),
      });
      if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/jpeg")) {
        const e = (await res.json().catch(() => null)) as { error?: string } | null;
        return results.push({ name: t.name, idx, ok: false, error: e?.error ?? `motor hatası (${res.status})` });
      }
      const jpg = Buffer.from(await res.arrayBuffer());
      let report: unknown = {};
      try {
        report = JSON.parse(res.headers.get("x-mockup-report") ?? "{}");
      } catch {
        report = {};
      }
      const nn = String(idx + 1).padStart(2, "0");
      const label = COLOR_SLUG(t.color || t.name.replace(/\.[a-z]+$/i, ""));
      const path = `${uid}/out/${d.id}/${nn}-${label}.jpg`;
      const up = await supabase.storage.from("mockups").upload(path, jpg, { contentType: "image/jpeg", upsert: true });
      if (up.error) return results.push({ name: t.name, idx, ok: false, error: "kaydedilemedi" });
      let driveId: string | null = null;
      if (driveToken && driveFolder) {
        try {
          driveId = (await uploadFile(driveToken, driveFolder, `${safeName(shop)}-${d.id.slice(0, 8)}-${nn}-${label}.jpg`, jpg, "image/jpeg")).id;
        } catch {
          driveId = null;
        }
      }
      await supabase.from("design_mockups").insert({
        design_id: d.id,
        template_id: t.id,
        template_name: t.name,
        storage_path: path,
        drive_id: driveId,
        sort: idx,
        report: report as object,
      });
      results.push({ name: t.name, idx, ok: true });
    } catch {
      results.push({ name: t.name, idx, ok: false, error: "zaman aşımı" });
    }
  };

  // Her motor çağrısı ayrı bir sunucu örneğinde çalışır: 4'er 4'er paralel yap (8 mockup ≈ 2 mockup süresi)
  const runPool = async (jobs: (readonly [Tpl, number])[]) => {
    let k = 0;
    const worker = async () => {
      while (k < jobs.length) {
        const [t, i] = jobs[k++];
        await one(t, i);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
  };
  await runPool(tpls.map((t, i) => [t, start + i] as const));
  // Olmayanları 2 kez daha dene (motor soğuk başlarken bazen cevap vermiyor)
  for (let round = 0; round < 2; round++) {
    const failedIdx = tpls.map((t, i) => [t, start + i] as const).filter(([t]) => results.some((r) => r.name === t.name && !r.ok));
    if (!failedIdx.length) break;
    for (const [t] of failedIdx) results.splice(results.findIndex((r) => r.name === t.name && !r.ok), 1);
    await new Promise((res) => setTimeout(res, 2000));
    await runPool(failedIdx);
  }

  // Baskı stili (Vintage / DTG 3 / DTG 4): mockupta ne seçildiyse baskı dosyası da öyle olur (müşteri gördüğünü alsın)
  const prevStyle = ((d.prep_report as { print_style?: string } | null)?.print_style ?? null) as PrintStyle | null;
  const prevStrength = Number((d.prep_report as { print_strength?: number } | null)?.print_strength ?? 1) || 1;
  const style = Object.keys(overrides).length ? styleFromOverrides(overrides) : prevStyle;
  const strength = Object.keys(overrides).length ? strengthFromOverrides(overrides, style) : prevStrength;
  let styleNote: string | undefined;
  if (next === null && (style !== prevStyle || (style && strength !== prevStrength)) && d.print_status === "ready" && d.print_path) {
    styleNote = await restylePrint(supabase, uid, d as unknown as StyleRow, style, strength).catch((e) => `Baskı dosyası stili güncellenemedi (${e instanceof Error ? e.message : "hata"}).`);
  }
  await supabase
    .from("designs")
    .update({
      prep_report: {
        ...Object.fromEntries(Object.entries((d.prep_report as Record<string, unknown>) ?? {}).filter(([k]) => (next !== null || k !== "tpl_override") && k !== "print_style" && k !== "print_strength")),
        ...(style ? { print_style: style } : {}),
        ...(style && strength !== 1 ? { print_strength: strength } : {}),
        ...(styleNote ? { printStyleNote: styleNote } : {}),
        mockupFolder: driveFolder ?? undefined,
        mockupDrive: driveNote,
        mockupsAt: new Date().toISOString(),
      },
    })
    .eq("id", d.id);

  const ok = results.filter((r) => r.ok).length;
  return NextResponse.json({ ok: ok > 0 || next !== null, made: ok, total: tpls.length, next, all: allTpls.length, failed: results.filter((r) => !r.ok), drive: driveNote, error: ok ? undefined : results[0]?.error });
}

type StyleRow = { id: string; shop_id: string | null; print_path: string; drive_print_id: string | null; prep_report: Record<string, unknown> | null };
/** Baskı dosyası hazırsa: Drive'daki baskı dosyası seçilen stille (ya da stil kaldırıldıysa orijinalle) yeniden konur.
 *  Paneldeki print_path hep orijinal kalır; stil sadece Drive'a giden (basılacak) dosyaya uygulanır. */
async function restylePrint(supabase: Awaited<ReturnType<typeof createClient>>, uid: string, d: StyleRow, style: PrintStyle | null, strength = 1): Promise<string> {
  const { data: dw } = await supabase.from("drive_oauth").select("print_folder_id, shop_folders").maybeSingle();
  if (!dw?.print_folder_id) return "Drive bağlı değil: baskı dosyasının stili Drive'a yazılamadı.";
  const { data: f } = await supabase.storage.from("designs").download(d.print_path);
  if (!f) return "Baskı dosyası okunamadı.";
  const orig = Buffer.from(await f.arrayBuffer());
  const png = style ? await applyPrintStyle(orig, style, strength) : orig;
  let shop = "Genel";
  if (d.shop_id) {
    const { data: sh } = await supabase.from("shops").select("name").eq("id", d.shop_id).maybeSingle();
    shop = (sh?.name as string) || "Genel";
  }
  const token = await accessToken();
  const folders = { ...((dw.shop_folders as Record<string, string>) ?? {}) };
  let folderId = folders[shop];
  if (!folderId) {
    folderId = await createFolder(token, shop, dw.print_folder_id as string);
    await supabase.rpc("drive_oauth_set_shop_folder", { p_shop: shop, p_folder: folderId });
  }
  if (d.drive_print_id) await deleteFile(token, d.drive_print_id).catch(() => null);
  const tag = style ? `-${PRINT_STYLE_TR[style]}` : "";
  const up = await uploadLarge(token, folderId, `${safeName(shop)}-${d.id.slice(0, 8)}${tag}.png`, png);
  if (style) await supabase.storage.from("designs").upload(`${uid}/${d.id}-print-${style}.png`, png, { contentType: "image/png", upsert: true });
  // koyu tişört dosyası da aynı stille
  const dark = (d.prep_report?.dark ?? null) as { path?: string; driveId?: string | null } | null;
  let darkId = dark?.driveId ?? null;
  if (dark?.path) {
    const { data: fd } = await supabase.storage.from("designs").download(dark.path);
    if (fd) {
      const db = Buffer.from(await fd.arrayBuffer());
      const dpng = style ? await applyPrintStyle(db, style, strength) : db;
      if (darkId) await deleteFile(token, darkId).catch(() => null);
      darkId = (await uploadLarge(token, folderId, `${safeName(shop)}-${d.id.slice(0, 8)}-KOYU${tag}.png`, dpng)).id;
    }
  }
  await supabase
    .from("designs")
    .update({ drive_print_id: up.id, prep_report: { ...(d.prep_report ?? {}), print_style: style ?? undefined, print_strength: style && strength !== 1 ? strength : undefined, ...(dark ? { dark: { ...dark, driveId: darkId } } : {}) } })
    .eq("id", d.id);
  return style ? `Baskı dosyası ${PRINT_STYLE_TR[style]} stiliyle Drive'a kondu.` : "Baskı dosyası orijinal haline döndü.";
}
