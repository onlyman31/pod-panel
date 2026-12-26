"use server";

import { revalidatePath } from "next/cache";
import { createClient, getAuth } from "@/lib/supabase/server";
import { isProduct } from "@/lib/products";

/** Tarayıcıdan depoya yüklenen referansı kaydeder */
export async function addRef(input: { storagePath: string; product: string; shopId: string | null; sourceUrl?: string | null; title?: string | null; market?: unknown }) {
  const me = await getAuth();
  if (!me) return { error: "Giriş yapılmamış.", id: null };
  if (!input.storagePath.startsWith(me.id + "/refs/")) return { error: "Geçersiz dosya.", id: null };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("design_refs")
    .insert({ storage_path: input.storagePath, product_type: isProduct(input.product) ? input.product : "tshirt", shop_id: input.shopId || null, source_url: input.sourceUrl ?? null, ...(input.title ? { title: input.title.slice(0, 300) } : {}), ...(input.market ? { market: input.market } : {}) })
    .select("id")
    .single();
  if (error || !data) return { error: "Kaydedilemedi.", id: null };
  revalidatePath("/studyo");
  return { error: null, id: data.id as string };
}

/** Görsel adresinden ya da Etsy ilan linkinden referans ekler (sunucu indirir) */
export async function addRefFromUrl(input: { url: string; product: string; shopId: string | null }) {
  const me = await getAuth();
  if (!me) return { error: "Giriş yapılmamış.", id: null };
  let u: URL;
  try {
    u = new URL(input.url.trim());
    if (!/^https?:$/.test(u.protocol)) throw new Error();
  } catch {
    return { error: "Geçerli bir görsel adresi değil.", id: null };
  }
  // Etsy ilan linki: ilanın kapak görseli resmî Etsy API'siyle alınır (Etsy sayfası açılmaz, tarama yok)
  let source = u.toString();
  let srcTitle: string | null = null;
  let market: import("@/lib/rakip-market").RakipMarket | null = null;
  const lid = /(^|\.)etsy\.com$/i.test(u.hostname) ? u.pathname.match(/\/listing\/(\d{6,})/)?.[1] : undefined;
  if (lid) {
    try {
      const { etsyFetch } = await import("@/lib/etsy");
      const l = await etsyFetch<{ title?: string; tags?: string[]; price?: { amount: number; divisor: number }; images?: { url_fullxfull?: string; url_570xN?: string }[] }>(`/listings/${lid}?includes=Images`);
      const img = l.images?.[0]?.url_fullxfull ?? l.images?.[0]?.url_570xN;
      if (!img) return { error: "Bu ilanın görseli alınamadı.", id: null };
      u = new URL(img);
      source = `https://www.etsy.com/listing/${lid}`;
      srcTitle = l.title ?? null;
      // ilanın etiketleri eRank doğrulama sırasına girer (bankada / sırada olanlar tekrar eklenmez; marka-telif olanlar alınmaz).
      // Etikete ancak eRank'te ayda 100+ aranırsa girer — tahmini etiket yok.
      // Bizim ürünümüz tişört: sweatshirt/hoodie/sweater/crewneck geçen etiketler "shirt" olarak sıraya girer (eRank yine doğrular).
      const toShirt = (t: string) => t.replace(/\b(sweat ?shirts?|hoodies?|hoody|sweaters?|crew ?necks?|pullovers?|jumpers?)\b/g, (m) => (m.endsWith("s") ? "shirts" : "shirt")).replace(/\bshirt shirt\b/g, "shirt").replace(/\s+/g, " ").trim();
      const tags = [...new Set((l.tags ?? []).map((t) => toShirt(t.trim().toLowerCase())).filter((t) => t.length >= 3 && t.length <= 20))];
      if (tags.length) {
        const sb = await createClient();
        const { isBlocked } = await import("@/lib/seo");
        const { loadIpTerms } = await import("@/lib/trend-data");
        const custom = await loadIpTerms(sb);
        const ok = tags.filter((t) => !isBlocked(t, custom));
        const { data: inBank } = await sb.from("keyword_bank").select("keyword").in("keyword", ok);
        const have = new Set(((inBank ?? []) as { keyword: string }[]).map((x) => x.keyword));
        const fresh = ok.filter((t) => !have.has(t));
        if (fresh.length) await sb.from("keyword_seeds").upsert(fresh.map((seed) => ({ seed, note: `referans ilan ${lid}`, priority: 0 })), { onConflict: "owner_id,seed", ignoreDuplicates: true });
      }
      // rakip kuralları: kapak tipi + renk, bizim kütüphanede o renk var mı (fiyat kuralı kaldırıldı, Ercan 26 Ara 2026)
      try {
        const rm = await import("@/lib/rakip-market");
        market = { listing_id: Number(lid), at: new Date().toISOString(), price: null, variants: [], hook: null, bySize: {}, tags: l.tags ?? [], title: l.title ?? "" };
        const small = l.images?.[0]?.url_570xN ?? img;
        market.cover = await rm.readCover(small).catch(() => undefined);
        if (market.cover) {
          const sb = await createClient();
          const { data: tp } = await sb.from("mockup_templates").select("name, color, kind, enabled, product, cfg");
          market.match = rm.matchTemplate(market.cover, (tp ?? []) as Parameters<typeof rm.matchTemplate>[1]);
        }
      } catch {
        // fiyat/kapak okunamazsa referans yine eklenir
      }
    } catch {
      return { error: "Etsy ilanı okunamadı (ilan kaldırılmış olabilir ya da Etsy bağlantısı kopuk). Görselin ekran görüntüsünü Ctrl+V ile yapıştırabilirsin.", id: null };
    }
  }
  const res = await fetch(u, { signal: AbortSignal.timeout(20000), headers: { "User-Agent": "Mozilla/5.0" } }).catch(() => null);
  const type = res?.headers.get("content-type") ?? "";
  if (!res?.ok || !type.startsWith("image/")) return { error: "Bu adresten görsel indirilemedi. Görsele sağ tıklayıp 'Resim adresini kopyala' ile alınan adresi yapıştır ya da ekran görüntüsünü Ctrl+V ile yapıştır.", id: null };
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 20 * 1024 * 1024) return { error: "Görsel 20 MB'tan büyük.", id: null };
  const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
  const supabase = await createClient();
  const path = `${me.id}/refs/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from("designs").upload(path, buf, { contentType: type, upsert: false });
  if (up.error) return { error: "Depoya yüklenemedi.", id: null };
  return addRef({ storagePath: path, product: input.product, shopId: input.shopId, sourceUrl: source, title: srcTitle, market });
}

/** Rakibin indirim oranı (%) — sadece bu referanstan çıkan ilanlarda fiyat bu indirime göre yükseltilir */
export async function setRefDiscount(id: string, pct: number | null) {
  const supabase = await createClient();
  const { data } = await supabase.from("design_refs").select("market").eq("id", id).maybeSingle();
  if (!data) return { ok: false, error: "Referans bulunamadı." };
  const v = pct == null || !Number.isFinite(pct) || pct <= 0 ? null : Math.min(80, Math.round(pct));
  const market = { ...((data.market as Record<string, unknown> | null) ?? {}), discount: v };
  const { error } = await supabase.from("design_refs").update({ market }).eq("id", id);
  revalidatePath("/studyo");
  return { ok: !error, error: error?.message };
}

export async function archiveRef(id: string) {
  const supabase = await createClient();
  await supabase.from("design_refs").update({ archived: true }).eq("id", id);
  revalidatePath("/studyo");
}

/** Referansı tamamen siler (görsel dosyası dahil). Ondan üretilmiş tasarımlar silinmez, Tasarımlarım'da kalır. */
export async function deleteRef(id: string) {
  const supabase = await createClient();
  const { data: r } = await supabase.from("design_refs").select("storage_path").eq("id", id).maybeSingle();
  if (!r) return { error: "Referans bulunamadı." };
  if (r.storage_path) await supabase.storage.from("designs").remove([r.storage_path as string]);
  const { error } = await supabase.from("design_refs").delete().eq("id", id);
  revalidatePath("/studyo");
  revalidatePath("/tasarimlarim");
  return { error: error?.message };
}

/** Referansları toplu arşivle / sil (görsel dosyaları dahil; üretilmiş tasarımlar kalır) */
export async function bulkRefs(ids: string[], op: "archive" | "delete"): Promise<{ ok: boolean; n: number }> {
  const supabase = await createClient();
  const list = [...new Set(ids.map(String))].slice(0, 500);
  if (!list.length) return { ok: true, n: 0 };
  if (op === "archive") {
    const { error } = await supabase.from("design_refs").update({ archived: true }).in("id", list);
    revalidatePath("/studyo");
    return { ok: !error, n: error ? 0 : list.length };
  }
  const { data } = await supabase.from("design_refs").select("id, storage_path").in("id", list);
  const files = (data ?? []).map((r) => r.storage_path as string | null).filter((x): x is string => !!x);
  for (let i = 0; i < files.length; i += 100) await supabase.storage.from("designs").remove(files.slice(i, i + 100));
  const { error } = await supabase.from("design_refs").delete().in("id", (data ?? []).map((r) => r.id as string));
  revalidatePath("/studyo");
  revalidatePath("/tasarimlarim");
  return { ok: !error, n: error ? 0 : (data ?? []).length };
}

/** Arşivden geri al */
export async function unarchiveRefs(ids: string[]): Promise<{ ok: boolean }> {
  const supabase = await createClient();
  const list = [...new Set(ids.map(String))].slice(0, 500);
  const { error } = list.length ? await supabase.from("design_refs").update({ archived: false }).in("id", list) : { error: null };
  revalidatePath("/studyo");
  return { ok: !error };
}
