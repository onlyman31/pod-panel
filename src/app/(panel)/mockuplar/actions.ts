"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import sharp from "sharp";
import { autoFrame, rectOf } from "@/lib/auto-frame";
import { createClient } from "@/lib/supabase/server";
import { isProduct } from "@/lib/products";

const KINDS = ["katli", "model", "duz"] as const;

async function sb() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Giriş yapılmamış.");
  return { supabase, uid: data.user.id };
}

/** Tarayıcı dosyayı depoya yükledikten sonra şablon kaydını açar (Mockup Studio ayarıyla) */
export async function addTemplate(input: { product: string; name: string; storagePath: string; cfg: unknown }) {
  const { supabase, uid } = await sb();
  if (!isProduct(input.product)) return { error: "Geçersiz ürün." };
  if (!input.storagePath.startsWith(uid + "/templates/")) return { error: "Geçersiz dosya yolu." };
  const cfg = input.cfg as { areas?: { folded?: boolean }[] } | null;
  if (!cfg || !Array.isArray(cfg.areas) || !cfg.areas.length) return { error: `${input.name}: Mockup Studio ayarı yok (önce Mockup Studio'da baskı alanını kaydet).` };
  const kind = cfg.areas[0]?.folded ? "katli" : "model";
  const { error } = await supabase
    .from("mockup_templates")
    .upsert(
      { product: input.product, name: input.name.slice(0, 120), storage_path: input.storagePath, cfg, kind },
      { onConflict: "owner_id,product,name" },
    );
  if (error) return { error: `${input.name}: kaydedilemedi.` };
  revalidatePath("/mockuplar");
  return { error: null };
}

const num = (x: unknown, lo: number, hi: number, d: number) => {
  const n = Number(x);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};

/** Panelde fotoğraftan yeni şablon: dosya depoya yüklendikten sonra çağrılır, düzenleyiciye gidilir */
export async function addPhotoTemplate(input: { product: string; name: string; storagePath: string; color: string; kind: string; w: number; h: number }) {
  const { supabase, uid } = await sb();
  if (!isProduct(input.product)) return { error: "Geçersiz ürün.", id: null };
  if (!input.storagePath.startsWith(uid + "/templates/")) return { error: "Geçersiz dosya yolu.", id: null };
  const kind = (KINDS as readonly string[]).includes(input.kind) ? input.kind : "katli";
  const W = num(input.w, 100, 20000, 2000);
  const H = num(input.h, 100, 20000, 2000);
  // Başlangıç kutusu: göğüs bölgesi tahmini; düzenleyicide çizilip kaydedilir
  const rect = [Math.round(W * 0.3), Math.round(H * 0.3), Math.round(W * 0.7), Math.round(H * 0.75)];
  const cfg = { areas: [{ type: "tisort", rect, angle: 0, folded: kind === "katli", align: "top" }], hide: [], enabled: true, draft: true };
  const { data, error } = await supabase
    .from("mockup_templates")
    .upsert(
      { product: input.product, name: input.name.slice(0, 120), storage_path: input.storagePath, cfg, kind, color: input.color.slice(0, 40), enabled: false, sort: 50 },
      { onConflict: "owner_id,product,name" },
    )
    .select("id")
    .single();
  if (error || !data) return { error: "Kaydedilemedi (aynı isimde şablon olabilir).", id: null };
  // yeni fotoğrafın baskı alanı arka planda kendiliğinden çizilir
  after(() => autoFrameTemplate(data.id as string).catch(() => null));
  revalidatePath("/mockuplar");
  return { error: null, id: data.id as string };
}

/**
 * Toplu yükleme: dosya depoya yüklendikten sonra şablonu açar.
 * Yanında mockup_ayarlari.json ayarı geldiyse hemen kullanıma açılır; gelmediyse çerçevesi çizilene kadar taslak kalır.
 */
export async function addBulkTemplate(input: { product: string; name: string; storagePath: string; color: string; kind: string; w: number; h: number; cfg?: unknown }) {
  const { supabase, uid } = await sb();
  if (!isProduct(input.product)) return { error: "Geçersiz ürün.", id: null, draft: false };
  if (!input.storagePath.startsWith(uid + "/templates/")) return { error: "Geçersiz dosya yolu.", id: null, draft: false };
  const kind = (KINDS as readonly string[]).includes(input.kind) ? input.kind : "katli";
  const given = input.cfg as { areas?: Record<string, unknown>[] } | null | undefined;
  let cfg: Record<string, unknown>;
  let draft = false;
  if (given && Array.isArray(given.areas) && given.areas.length && Array.isArray(given.areas[0]?.rect)) {
    cfg = { ...(given as Record<string, unknown>), enabled: true };
    delete cfg.draft;
  } else {
    const W = num(input.w, 100, 20000, 2000);
    const H = num(input.h, 100, 20000, 2000);
    const rect = [Math.round(W * 0.3), Math.round(H * 0.3), Math.round(W * 0.7), Math.round(H * 0.75)];
    cfg = { areas: [{ type: "tisort", rect, angle: 0, folded: kind === "katli", align: "top" }], hide: [], enabled: true, draft: true };
    draft = true;
  }
  const { data, error } = await supabase
    .from("mockup_templates")
    .upsert(
      { product: input.product, name: input.name.slice(0, 120), storage_path: input.storagePath, cfg, kind, color: input.color.slice(0, 40), enabled: !draft, sort: 50 },
      { onConflict: "owner_id,product,name" },
    )
    .select("id")
    .single();
  if (error || !data) return { error: "Kaydedilemedi.", id: null, draft };
  if (draft) after(() => autoFrameTemplate(data.id as string).catch(() => null));
  return { error: null, id: data.id as string, draft };
}

/**
 * Şablonun büyük baskı alanını fotoğraftan kendiliğinden çizer (yapay zekâ yaka + göğüs genişliğini bulur,
 * çerçeve sabit kuralla çıkar). Taslak şablonda "önerildi" işaretlenir; açık şablonda doğrudan kullanılır.
 */
export async function autoFrameTemplate(id: string): Promise<{ ok: boolean; message: string; corners?: number[][] }> {
  const { supabase } = await sb();
  const { data: t } = await supabase.from("mockup_templates").select("id, storage_path, cfg").eq("id", id).maybeSingle();
  if (!t) return { ok: false, message: "Şablon bulunamadı." };
  const { data: f } = await supabase.storage.from("mockups").download(t.storage_path as string);
  if (!f) return { ok: false, message: "Fotoğraf okunamadı." };
  const buf = Buffer.from(await f.arrayBuffer());
  const meta = await sharp(buf).metadata();
  const W = meta.width ?? 0, H = meta.height ?? 0;
  if (!W || !H) return { ok: false, message: "Fotoğraf boyutu okunamadı." };
  let corners: number[][] | null = null;
  try {
    corners = await autoFrame(buf, W, H);
  } catch (e) {
    return { ok: false, message: "Otomatik yerleşim çalışmadı: " + (e instanceof Error ? e.message : String(e)).slice(0, 160) };
  }
  if (!corners) return { ok: false, message: "Fotoğrafta tişörtün önü bulunamadı; çerçeveyi elle çiz." };
  const cfg = (t.cfg ?? {}) as { areas?: Record<string, unknown>[]; draft?: boolean } & Record<string, unknown>;
  const areas = Array.isArray(cfg.areas) && cfg.areas.length ? cfg.areas : [{ type: "tisort", align: "top" }];
  areas[0] = { ...areas[0], corners, rect: rectOf(corners), angle: 0, folded: false, print_scale: 1, fill: true };
  const next = { ...cfg, areas, ...(cfg.draft ? { proposed: true } : {}) };
  const { error } = await supabase.from("mockup_templates").update({ cfg: next }).eq("id", id);
  if (error) return { ok: false, message: "Kaydedilemedi." };
  revalidatePath("/mockuplar");
  revalidatePath(`/mockuplar/${id}`);
  return { ok: true, message: "Baskı alanı otomatik yerleşti.", corners };
}

export async function refreshMockups() {
  revalidatePath("/mockuplar");
}

/** Düzenleyiciden gelen baskı alanını kaydeder; yaka, gizlenen alanlar gibi diğer ayarlar korunur */
export async function saveTemplateArea(id: string, area: { rect: number[]; angle: number; folded: boolean; print_scale: number; fill?: boolean; corners?: number[][] }) {
  const { supabase } = await sb();
  const { data: t } = await supabase.from("mockup_templates").select("cfg, kind").eq("id", id).maybeSingle();
  if (!t) return { error: "Şablon bulunamadı." };
  if (!Array.isArray(area.rect) || area.rect.length !== 4) return { error: "Önce baskı alanını çiz." };
  const [a, b, c, d] = area.rect.map((v) => Math.round(num(v, 0, 20000, 0)));
  const rect = [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
  if (rect[2] - rect[0] < 40 || rect[3] - rect[1] < 40) return { error: "Baskı alanı çok küçük." };
  const cfg = structuredClone((t.cfg as { areas?: Record<string, unknown>[]; draft?: boolean } | null) ?? {});
  const areas = cfg.areas?.length ? cfg.areas : [{ type: "tisort", align: "top" }];
  const corners =
    area.fill && Array.isArray(area.corners) && area.corners.length === 4
      ? area.corners.map((q) => [Math.round(num(q?.[0], -20000, 20000, 0)), Math.round(num(q?.[1], -20000, 20000, 0))])
      : null;
  areas[0] = corners
    ? { ...areas[0], rect, angle: 0, folded: false, print_scale: 1, fill: true, corners }
    : { ...areas[0], rect, angle: num(area.angle, -30, 30, 0), folded: !!area.folded, print_scale: num(area.print_scale, 0.5, 1.5, 1), fill: false, corners: null };
  cfg.areas = areas;
  const wasDraft = !!cfg.draft;
  delete cfg.draft;
  delete (cfg as { proposed?: boolean }).proposed;
  const patch: Record<string, unknown> = { cfg };
  // tam doldur modunda şablonun türü (katlı/manken) değişmez — kapak kuralı buna bakıyor
  if (!corners && area.folded && t.kind !== "katli") patch.kind = "katli";
  if (!corners && !area.folded && t.kind === "katli") patch.kind = "model";
  if (wasDraft) patch.enabled = true; // ilk kayıtta kullanıma açılır
  const { error } = await supabase.from("mockup_templates").update(patch).eq("id", id);
  if (error) return { error: "Kaydedilemedi." };
  revalidatePath("/mockuplar");
  revalidatePath(`/mockuplar/${id}`);
  return { error: null };
}

export async function updateTemplate(id: string, patch: { color?: string; kind?: string; enabled?: boolean; sort?: number }) {
  const { supabase } = await sb();
  const p: Record<string, unknown> = {};
  if (typeof patch.color === "string") p.color = patch.color.trim().slice(0, 40);
  if (typeof patch.kind === "string" && (KINDS as readonly string[]).includes(patch.kind)) p.kind = patch.kind;
  if (typeof patch.enabled === "boolean") p.enabled = patch.enabled;
  if (typeof patch.sort === "number" && Number.isFinite(patch.sort)) p.sort = Math.max(0, Math.min(999, Math.round(patch.sort)));
  await supabase.from("mockup_templates").update(p).eq("id", id);
  revalidatePath("/mockuplar");
}

export async function deleteTemplate(id: string) {
  const { supabase } = await sb();
  const { data } = await supabase.from("mockup_templates").select("storage_path").eq("id", id).maybeSingle();
  if (data?.storage_path) await supabase.storage.from("mockups").remove([data.storage_path as string]);
  await supabase.from("mockup_templates").delete().eq("id", id);
  revalidatePath("/mockuplar");
}

/** Seçilen şablonları topluca siler (fotoğrafları da depodan kalkar) */
export async function deleteTemplates(ids: string[]) {
  const { supabase } = await sb();
  const list = [...new Set(ids.filter((x) => typeof x === "string"))].slice(0, 500);
  if (!list.length) return { error: "Seçili şablon yok.", n: 0 };
  const { data } = await supabase.from("mockup_templates").select("id, storage_path").in("id", list);
  const paths = (data ?? []).map((r) => r.storage_path as string).filter(Boolean);
  for (let i = 0; i < paths.length; i += 100) await supabase.storage.from("mockups").remove(paths.slice(i, i + 100));
  const { error } = await supabase.from("mockup_templates").delete().in("id", (data ?? []).map((r) => r.id as string));
  revalidatePath("/mockuplar");
  return { error: error ? "Silinemedi." : null, n: (data ?? []).length };
}

/** Sabit görseli (chart) siler: yalnızca kendi klasöründeki dosya */
export async function deleteChart(path: string) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user || !path.startsWith(`${u.user.id}/charts/`)) return { error: "İzin yok." };
  const { error } = await supabase.storage.from("mockups").remove([path]);
  revalidatePath("/mockuplar");
  revalidatePath("/tasarimlarim");
  return { error: error?.message };
}

/**
 * Şablon onay ekranı: sürükleme yok, tek tıkla ince ayar.
 * op: "buyut" | "kucult" (üst-ortadan %5) · "yukari" | "asagi" | "sola" | "saga" (çerçeve boyunun/eninin %3'ü)
 */
export async function nudgeTemplate(id: string, op: string): Promise<{ ok: boolean; corners?: number[][] }> {
  const { supabase } = await sb();
  const { data: t } = await supabase.from("mockup_templates").select("cfg").eq("id", id).maybeSingle();
  const cfg = (t?.cfg ?? null) as { areas?: Record<string, unknown>[] } & Record<string, unknown>;
  const a = cfg?.areas?.[0];
  const c = a?.corners as number[][] | undefined;
  if (!cfg || !a || !Array.isArray(c) || c.length !== 4) return { ok: false };
  const ux = c[1][0] - c[0][0], uy = c[1][1] - c[0][1];
  const vx = c[3][0] - c[0][0], vy = c[3][1] - c[0][1];
  let n = c.map((p) => [...p]);
  const top = [(c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2];
  const sc = (f: number) => (n = c.map(([x, y]) => [top[0] + (x - top[0]) * f, top[1] + (y - top[1]) * f]));
  const mv = (dx: number, dy: number) => (n = c.map(([x, y]) => [x + dx, y + dy]));
  if (op === "buyut") sc(1.05);
  else if (op === "kucult") sc(1 / 1.05);
  else if (op === "yukari") mv(-vx * 0.03, -vy * 0.03);
  else if (op === "asagi") mv(vx * 0.03, vy * 0.03);
  else if (op === "sola") mv(-ux * 0.03, -uy * 0.03);
  else if (op === "saga") mv(ux * 0.03, uy * 0.03);
  else return { ok: false };
  n = n.map(([x, y]) => [Math.round(x), Math.round(y)]);
  const areas = [...(cfg.areas ?? [])];
  areas[0] = { ...a, corners: n, rect: rectOf(n) };
  const { error } = await supabase.from("mockup_templates").update({ cfg: { ...cfg, areas, approved: false } }).eq("id", id);
  return error ? { ok: false } : { ok: true, corners: n };
}

/** Şablonun yerleşimini onayla (bir kere) — onaylı şablonlar listede ✓ ile görünür */
export async function approveTemplate(id: string, approved: boolean): Promise<{ ok: boolean }> {
  const { supabase } = await sb();
  const { data: t } = await supabase.from("mockup_templates").select("cfg").eq("id", id).maybeSingle();
  if (!t) return { ok: false };
  const { error } = await supabase.from("mockup_templates").update({ cfg: { ...((t.cfg as object) ?? {}), approved } }).eq("id", id);
  revalidatePath("/mockuplar");
  return { ok: !error };
}

/** Onay ekranı hızlı görünümü için tasarımın küçük kopyaları (açık + koyu) */
export async function quickDesignUrls(designId: string): Promise<{ light: string | null; dark: string | null }> {
  const { supabase, uid } = await sb();
  const paths = [`${uid}/${designId}-mock-s.png`, `${uid}/${designId}-mock-dark-s.png`, `${uid}/${designId}-mockraw2-s.png`];
  const { data } = await supabase.storage.from("designs").createSignedUrls(paths, 3600);
  const ok = async (u?: string | null) => (u && (await fetch(u, { method: "HEAD" }).then((r) => r.ok).catch(() => false)) ? u : null);
  // saklanmamış tasarım: ham kopya
  const light = (await ok(data?.[0]?.signedUrl)) ?? (await ok(data?.[2]?.signedUrl));
  return { light, dark: await ok(data?.[1]?.signedUrl) };
}

/** Onay ekranı: ekranda ayarlanan çerçeveyi kaydet ve onayla (tek seferde) */
export async function saveApproveTemplate(id: string, corners: number[][], place: string = "buyuk", areaIdx: number = 0, stretch: boolean = false): Promise<{ ok: boolean }> {
  if (!Array.isArray(corners) || corners.length !== 4 || corners.some((p) => !Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite)))
    return { ok: false };
  const { supabase } = await sb();
  const { data: t } = await supabase.from("mockup_templates").select("cfg").eq("id", id).maybeSingle();
  const cfg = (t?.cfg ?? null) as { areas?: Record<string, unknown>[] } & Record<string, unknown>;
  const ai = Math.max(0, Math.floor(areaIdx));
  if (!cfg?.areas?.[ai]) return { ok: false };
  const n = corners.map(([x, y]) => [Math.round(x), Math.round(y)]);
  const areas = [...cfg.areas];
  // Büyük: ana çerçeve. Minimalist / cep: kendi ayrı alanı (büyüğü değiştirmez)
  if (place === "orta" || place === "cep" || place === "metin") {
    const pc = { ...((areas[ai].place_corners as Record<string, number[][]> | undefined) ?? {}), [place]: n };
    const ps = { ...((areas[ai].place_stretch as Record<string, boolean> | undefined) ?? {}), [place]: stretch };
    areas[ai] = { ...areas[ai], place_corners: pc, place_stretch: ps };
    const ap = { ...((cfg.approved_places as Record<string, boolean> | undefined) ?? {}), [place]: true };
    const { error } = await supabase.from("mockup_templates").update({ cfg: { ...cfg, areas, approved_places: ap } }).eq("id", id);
    revalidatePath("/mockuplar");
    return { ok: !error };
  }
  areas[ai] = { ...areas[ai], corners: n, rect: rectOf(n), stretch };
  const { error } = await supabase.from("mockup_templates").update({ cfg: { ...cfg, areas, approved: true } }).eq("id", id);
  revalidatePath("/mockuplar");
  return { ok: !error };
}


/** Çok alanlı şablon (renk tablosu): "Tüm alanlara uygula" açıkken bütün alanlar tek seferde kaydedilir */
export async function saveApproveTemplateAll(id: string, list: { corners: number[][]; stretch: boolean }[], place: string = "buyuk"): Promise<{ ok: boolean }> {
  const okQ = (c: unknown) => Array.isArray(c) && c.length === 4 && c.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
  if (!Array.isArray(list) || !list.length || !list.every((x) => okQ(x?.corners))) return { ok: false };
  const { supabase } = await sb();
  const { data: t } = await supabase.from("mockup_templates").select("cfg").eq("id", id).maybeSingle();
  const cfg = (t?.cfg ?? null) as { areas?: Record<string, unknown>[] } & Record<string, unknown>;
  if (!cfg?.areas?.length || cfg.areas.length !== list.length) return { ok: false };
  const areas = cfg.areas.map((a, i) => {
    const n = list[i].corners.map(([x, y]) => [Math.round(x), Math.round(y)]);
    const st = !!list[i].stretch;
    if (place === "orta" || place === "cep" || place === "metin")
      return { ...a, place_corners: { ...((a.place_corners as Record<string, number[][]> | undefined) ?? {}), [place]: n }, place_stretch: { ...((a.place_stretch as Record<string, boolean> | undefined) ?? {}), [place]: st } };
    return { ...a, corners: n, rect: rectOf(n), stretch: st };
  });
  const extra = place === "orta" || place === "cep" || place === "metin" ? { approved_places: { ...((cfg.approved_places as Record<string, boolean> | undefined) ?? {}), [place]: true } } : { approved: true };
  const { error } = await supabase.from("mockup_templates").update({ cfg: { ...cfg, areas, ...extra } }).eq("id", id);
  revalidatePath("/mockuplar");
  return { ok: !error };
}

/** Şablona ikinci/üçüncü baskı alanı ekle (ikili, önlü-arkalı mockuplar): ilk alanın kopyası, sağa kaydırılmış */
export async function addTemplateArea(id: string): Promise<{ ok: boolean; corners?: number[][] }> {
  const { supabase } = await sb();
  const { data: t } = await supabase.from("mockup_templates").select("cfg").eq("id", id).maybeSingle();
  const cfg = (t?.cfg ?? null) as { areas?: Record<string, unknown>[]; size?: number[] } & Record<string, unknown>;
  const a0 = cfg?.areas?.[0];
  const c = a0?.corners as number[][] | undefined;
  if (!cfg || !a0 || !Array.isArray(c) || c.length !== 4 || (cfg.areas?.length ?? 0) >= 6) return { ok: false };
  const W = cfg.size?.[0] ?? Math.max(...c.map((p) => p[0])) * 2;
  const w = Math.max(...c.map((p) => p[0])) - Math.min(...c.map((p) => p[0]));
  let dx = w * 1.15;
  if (Math.max(...c.map((p) => p[0])) + dx > W) dx = -dx;
  const n = c.map(([x, y]) => [Math.round(x + dx), Math.round(y)]);
  const { place_corners: _pc, ...rest } = a0;
  void _pc;
  const areas = [...(cfg.areas ?? []), { ...rest, corners: n, rect: rectOf(n) }];
  const { error } = await supabase.from("mockup_templates").update({ cfg: { ...cfg, areas } }).eq("id", id);
  revalidatePath("/mockuplar");
  return error ? { ok: false } : { ok: true, corners: n };
}

/** Eklenmiş baskı alanını sil (ilk alan silinmez) */
export async function removeTemplateArea(id: string, idx: number): Promise<{ ok: boolean }> {
  const { supabase } = await sb();
  const { data: t } = await supabase.from("mockup_templates").select("cfg").eq("id", id).maybeSingle();
  const cfg = (t?.cfg ?? null) as { areas?: Record<string, unknown>[] } & Record<string, unknown>;
  if (!cfg?.areas || idx < 1 || idx >= cfg.areas.length) return { ok: false };
  const areas = cfg.areas.filter((_, i) => i !== idx);
  const { error } = await supabase.from("mockup_templates").update({ cfg: { ...cfg, areas } }).eq("id", id);
  revalidatePath("/mockuplar");
  return { ok: !error };
}

/**
 * Bir şablonda ayarlanan alanın BOYUTUNU ve KONUMUNU diğer şablonlara aktarır (başlangıç noktası; sonra her şablonda ince ayar yapılır).
 * - Minimalist / cep: her şablonun kendi büyük alanına oranla (tişört fotoğrafta küçük/büyük, yamuk olsa da aynı yere, aynı büyüklükte).
 * - Büyük: fotoğraf boyutuna oranla, yalnız aynı çekim türündeki şablonlara (katlı → katlı, modelli → modelli).
 * Eski alanlar *_before_copy içinde yedeklenir.
 */
export async function applyPlaceSizeToAll(sourceId: string, place: string, includeApproved = false): Promise<{ ok: boolean; count?: number; skipped?: number; message?: string }> {
  if (place !== "orta" && place !== "cep" && place !== "metin" && place !== "buyuk") return { ok: false };
  const { supabase } = await sb();
  const { data: src } = await supabase.from("mockup_templates").select("id, product, kind, cfg").eq("id", sourceId).maybeSingle();
  const scfg = (src?.cfg ?? null) as { areas?: Record<string, unknown>[]; size?: number[] } | null;
  const sa = scfg?.areas?.[0];
  const B = sa?.corners as number[][] | undefined;
  if (!src || !sa || !B || B.length !== 4) return { ok: false, message: "Önce bu şablonun alanını kaydet." };
  const C = place === "buyuk" ? B : (sa.place_corners as Record<string, number[][]> | undefined)?.[place];
  if (!C || C.length !== 4) return { ok: false, message: "Önce bu şablonun alanını kaydet." };
  const S = scfg?.size;
  if (place === "buyuk" && !(S && S[0] > 0 && S[1] > 0)) return { ok: false, message: "Şablon boyutu bilinmiyor." };

  // Referans çerçeve: büyük için fotoğrafın kendisi, diğerleri için şablonun büyük alanı
  const frameOf = (cfg: { areas?: Record<string, unknown>[]; size?: number[] }) =>
    place === "buyuk"
      ? cfg.size && cfg.size[0] > 0 ? [[0, 0], [cfg.size[0], 0], [cfg.size[0], cfg.size[1]], [0, cfg.size[1]]] : null
      : ((cfg.areas?.[0]?.corners as number[][] | undefined) ?? null);
  const F = frameOf(scfg!)!;
  const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1]];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1];
  // köşeleri çerçevenin (u,v) eksenlerinde ifade et → hedef çerçevede aynı oranla yeniden kur (boy + konum + açı)
  const fo = F[0], fu = sub(F[1], F[0]), fv = sub(F[3], F[0]);
  const det = fu[0] * fv[1] - fu[1] * fv[0];
  if (!det) return { ok: false };
  const rel = C.map((p) => {
    const d = sub(p, fo);
    return [(d[0] * fv[1] - d[1] * fv[0]) / det, (fu[0] * d[1] - fu[1] * d[0]) / det];
  });
  void dot;
  const stretch = place === "buyuk" ? !!sa.stretch : !!(sa.place_stretch as Record<string, boolean> | undefined)?.[place];

  let q = supabase.from("mockup_templates").select("id, cfg").eq("product", src.product).neq("id", sourceId);
  if (place === "buyuk") q = q.eq("kind", src.kind);
  const { data: all } = await q;
  let count = 0;
  let skipped = 0;
  for (const tp of all ?? []) {
    const cfg = (tp.cfg ?? null) as { areas?: Record<string, unknown>[]; size?: number[] } & Record<string, unknown>;
    const a0 = cfg?.areas?.[0];
    // Onaylı olanlara, kutu işaretli değilse dokunma
    const approved = place === "buyuk" ? cfg?.approved === true : (cfg?.approved_places as Record<string, boolean> | undefined)?.[place] === true;
    if (approved && !includeApproved) {
      skipped++;
      continue;
    }
    const TF = cfg ? frameOf(cfg) : null;
    if (!cfg || !a0 || !TF || TF.length !== 4) continue;
    const to = TF[0], tu = sub(TF[1], TF[0]), tv = sub(TF[3], TF[0]);
    const n = rel.map(([a, b]) => [Math.round(to[0] + tu[0] * a + tv[0] * b), Math.round(to[1] + tu[1] * a + tv[1] * b)]);
    const areas = [...cfg.areas!];
    if (place === "buyuk") {
      const xs = n.map((p) => p[0]), ys = n.map((p) => p[1]);
      areas[0] = { ...a0, corners: n, rect: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], stretch, corners_before_copy: a0.corners ?? null };
    } else {
      const old = (a0.place_corners as Record<string, number[][]> | undefined)?.[place] ?? null;
      const before = { ...((a0.place_corners_before_copy as Record<string, unknown> | undefined) ?? {}), [place]: old };
      const pc = { ...((a0.place_corners as Record<string, number[][]> | undefined) ?? {}), [place]: n };
      const ps = { ...((a0.place_stretch as Record<string, boolean> | undefined) ?? {}), [place]: stretch };
      areas[0] = { ...a0, place_corners: pc, place_stretch: ps, place_corners_before_copy: before };
    }
    const { error } = await supabase.from("mockup_templates").update({ cfg: { ...cfg, areas } }).eq("id", tp.id);
    if (!error) count++;
  }
  revalidatePath("/mockuplar");
  return { ok: true, count, skipped };
}

/**
 * Şablon listeleri ("Katlılar", "Kış" gibi): seçili şablonları listeye ekler ya da listeden çıkarır.
 * Bir şablon birden çok listede olabilir; liste adı şablonun ayarında (cfg.lists) tutulur, yerleşim ayarlarına dokunulmaz.
 */
export async function setTemplateList(ids: string[], name: string, add: boolean): Promise<{ ok: boolean; n?: number; error?: string }> {
  const { supabase } = await sb();
  const list = name.trim().replace(/\s+/g, " ").slice(0, 40);
  if (!list) return { ok: false, error: "Liste adı boş olamaz." };
  const only = [...new Set(ids.filter((x) => typeof x === "string"))].slice(0, 500);
  if (!only.length) return { ok: false, error: "Seçili şablon yok." };
  const { data } = await supabase.from("mockup_templates").select("id, cfg").in("id", only);
  let n = 0;
  for (const r of data ?? []) {
    const cfg = ((r.cfg ?? {}) as Record<string, unknown>) ?? {};
    const cur = Array.isArray(cfg.lists) ? (cfg.lists as string[]) : [];
    const next = add ? [...new Set([...cur, list])] : cur.filter((x) => x !== list);
    if (next.length === cur.length && next.every((x, i) => x === cur[i])) continue;
    // sadece liste alanı değişir; okuma-yazma arasında başka ayar değişmesin diye taze cfg ile birleştir
    const { error } = await supabase.from("mockup_templates").update({ cfg: { ...cfg, lists: next } }).eq("id", r.id);
    if (!error) n++;
  }
  revalidatePath("/mockuplar");
  return { ok: true, n };
}
