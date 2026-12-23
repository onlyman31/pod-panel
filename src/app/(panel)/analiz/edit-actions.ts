"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

/* Mağaza analizi → Düzelt. Etsy'deki YAYINDAKİ ilanı değiştirir: her işlem ancak kullanıcı ekranda
   "Onayla, Etsy'de uygula" dediğinde çağrılır (confirmed=true şart). Öncesi listing_edits'e yedeklenir. */

export type EditImage = { id: number; rank: number; url: string; full: string };
export type EditData = {
  listingId: number;
  state: string;
  title: string;
  tags: string[];
  url: string | null;
  views: number;
  favorites: number;
  images: EditImage[];
  bank: Record<string, { searches: number; competition: number | null }>;
  pending: string[];
  ideas: { keyword: string; searches: number; competition: number | null }[];
  history: { kind: string; at: string; before: unknown; after: unknown }[];
};

type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };
const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: e instanceof Error ? e.message : "Bilinmeyen hata" });

const norm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, " ");
const cleanTag = (t: string) => t.replace(/[^\p{L}\p{N}\s'&-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 20);
const cleanTitle = (t: string) => t.replace(/[^\p{L}\p{N}\s,.'&:%\-|/()!]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 140);
const SKIP = new Set(["shirt", "shirts", "tee", "tees", "tshirt", "funny", "cute", "vintage", "retro", "graphic", "comfort", "colors", "gift", "gifts", "design", "lover", "style", "cozy", "with", "for", "and", "the"]);

async function shopAndFetch() {
  const { etsyCreds, etsyFetch } = await import("@/lib/etsy");
  const c = await etsyCreds();
  if (!c.shop_id) throw new Error("Etsy mağazası bulunamadı; Ayarlar'dan Etsy'yi yeniden bağla.");
  return { shop: c.shop_id, etsyFetch };
}

type RawListing = { listing_id: number; state: string; title: string; tags?: string[]; url?: string; views?: number; num_favorers?: number };
type RawImage = { listing_image_id: number; rank: number; url_570xN?: string; url_fullxfull?: string; url_170x135?: string };

async function liveImages(lid: number): Promise<EditImage[]> {
  const { etsyFetch } = await shopAndFetch();
  const { results } = await etsyFetch<{ results: RawImage[] }>(`/listings/${lid}/images`);
  return [...results].sort((a, b) => a.rank - b.rank).map((i) => ({ id: i.listing_image_id, rank: i.rank, url: i.url_570xN ?? i.url_170x135 ?? "", full: i.url_fullxfull ?? i.url_570xN ?? "" }));
}

/** Düzelt sayfası: ilanın Etsy'deki GÜNCEL hali + eRank bankasındaki rakamlar + öneri adayları (sadece okur) */
export async function loadListingForEdit(lid: number): Promise<Result<EditData>> {
  try {
    const { etsyFetch } = await shopAndFetch();
    const l = await etsyFetch<RawListing>(`/listings/${lid}`);
    const images = await liveImages(lid);
    const supabase = await createClient();
    const tags = l.tags ?? [];
    const keys = [...new Set(tags.map(norm))];
    const { data: hit } = keys.length ? await supabase.from("keyword_bank").select("keyword, avg_searches, competition").in("keyword", keys) : { data: [] };
    const bank: EditData["bank"] = {};
    for (const r of (hit ?? []) as { keyword: string; avg_searches: number; competition: number | null }[]) bank[r.keyword] = { searches: r.avg_searches, competition: r.competition };
    const { data: seeds } = keys.length ? await supabase.from("keyword_seeds").select("seed, status").in("seed", keys).eq("status", "pending") : { data: [] };

    // öneri adayları: başlık/etiketlerdeki konu kelimelerini içeren, eRank'te doğrulanmış (aylık ≥ 20 arama) kelimeler
    const tokens = [...new Set(norm(l.title + " " + tags.join(" ")).split(/[^a-z0-9]+/))].filter((x) => x.length >= 4 && !SKIP.has(x)).slice(0, 10);
    const { data: rel } = tokens.length
      ? await supabase
          .from("keyword_bank")
          .select("keyword, avg_searches, competition, chars")
          .or(tokens.map((t) => `keyword.ilike.%${t}%`).join(","))
          .gte("avg_searches", 20)
          .lte("chars", 20)
          .order("avg_searches", { ascending: false })
          .limit(60)
      : { data: [] };
    const mine = new Set(keys);
    const ideas = ((rel ?? []) as { keyword: string; avg_searches: number; competition: number | null }[])
      .filter((r) => !mine.has(norm(r.keyword)))
      .slice(0, 24)
      .map((r) => ({ keyword: r.keyword, searches: r.avg_searches, competition: r.competition }));

    const { data: hist } = await supabase.from("listing_edits").select("kind, created_at, before, after").eq("listing_id", lid).order("created_at", { ascending: false }).limit(10);
    return {
      ok: true,
      data: {
        listingId: l.listing_id,
        state: l.state,
        title: l.title,
        tags,
        url: l.url ?? null,
        views: l.views ?? 0,
        favorites: l.num_favorers ?? 0,
        images,
        bank,
        pending: ((seeds ?? []) as { seed: string }[]).map((s) => s.seed),
        ideas,
        history: ((hist ?? []) as { kind: string; created_at: string; before: unknown; after: unknown }[]).map((h) => ({ kind: h.kind, at: h.created_at, before: h.before, after: h.after })),
      },
    };
  } catch (e) {
    return fail(e);
  }
}

/** eRank'te bakılmamış kelimeleri günlük eRank görevinin kuyruğuna ekler (Etsy'ye dokunmaz) */
export async function askErank(keywords: string[]): Promise<Result<number>> {
  try {
    const supabase = await createClient();
    const rows = [...new Set(keywords.map(norm).filter(Boolean))].slice(0, 30).map((seed) => ({ seed, status: "pending" }));
    if (rows.length) await supabase.from("keyword_seeds").upsert(rows, { onConflict: "owner_id,seed", ignoreDuplicates: true });
    return { ok: true, data: rows.length };
  } catch (e) {
    return fail(e);
  }
}

/** Başlık + etiketleri Etsy'de günceller. SADECE kullanıcı onayıyla (confirmed). */
export async function applyTextEdit(lid: number, title: string, tags: string[], confirmed: boolean): Promise<Result> {
  if (!confirmed) return { ok: false, error: "Onay olmadan Etsy'de değişiklik yapılmaz." };
  try {
    const { shop, etsyFetch } = await shopAndFetch();
    const before = await etsyFetch<RawListing>(`/listings/${lid}`);
    const t = cleanTitle(title);
    const tg = [...new Set(tags.map(cleanTag).filter(Boolean))].slice(0, 13);
    if (t.length < 10) return { ok: false, error: "Başlık çok kısa." };
    const supabase = await createClient();
    await supabase.from("listing_edits").insert({ listing_id: lid, kind: "metin", before: { title: before.title, tags: before.tags ?? [] }, after: { title: t, tags: tg } });
    await etsyFetch(`/shops/${shop}/listings/${lid}`, { method: "PATCH", form: { title: t, tags: tg.join(",") } });
    await supabase.from("shop_listings").update({ title: t, tags: tg }).eq("listing_id", lid);
    revalidatePath("/analiz");
    return { ok: true, data: null };
  } catch (e) {
    return fail(e);
  }
}

/** Görsel sırasını değiştirir (ilk görsel = kapak). SADECE kullanıcı onayıyla. */
export async function applyImageOrder(lid: number, ids: number[], confirmed: boolean): Promise<Result<EditImage[]>> {
  if (!confirmed) return { ok: false, error: "Onay olmadan Etsy'de değişiklik yapılmaz." };
  try {
    const { shop, etsyFetch } = await shopAndFetch();
    const cur = await liveImages(lid);
    const supabase = await createClient();
    await supabase.from("listing_edits").insert({ listing_id: lid, kind: "gorsel_sira", before: cur.map((i) => i.id), after: ids });
    for (let k = 0; k < ids.length; k++) {
      if (cur[k]?.id === ids[k]) continue;
      const fd = new FormData();
      fd.append("listing_image_id", String(ids[k]));
      fd.append("rank", String(k + 1));
      await etsyFetch(`/shops/${shop}/listings/${lid}/images`, { method: "POST", body: fd });
      await new Promise((r) => setTimeout(r, 400));
    }
    const now = await liveImages(lid);
    if (now[0]) await supabase.from("shop_listings").update({ image_url: now[0].url }).eq("listing_id", lid);
    revalidatePath("/analiz");
    return { ok: true, data: now };
  } catch (e) {
    return fail(e);
  }
}

/** Bilgisayardan seçilen görseli ilana ekler (istenen sıraya). SADECE kullanıcı onayıyla. */
export async function applyImageUpload(lid: number, form: FormData, confirmed: boolean): Promise<Result<EditImage[]>> {
  if (!confirmed) return { ok: false, error: "Onay olmadan Etsy'de değişiklik yapılmaz." };
  try {
    const file = form.get("image");
    if (!(file instanceof File) || !file.size) return { ok: false, error: "Görsel seçilmedi." };
    if (file.size > 10 * 1024 * 1024) return { ok: false, error: "Görsel 10 MB'tan büyük olamaz." };
    const { shop, etsyFetch } = await shopAndFetch();
    const cur = await liveImages(lid);
    if (cur.length >= 20) return { ok: false, error: "Etsy en fazla 20 görsele izin veriyor; önce birini çıkar." };
    const rank = Math.min(Math.max(1, Number(form.get("rank")) || cur.length + 1), cur.length + 1);
    const fd = new FormData();
    fd.append("image", file);
    fd.append("rank", String(rank));
    const r = await etsyFetch<{ listing_image_id: number }>(`/shops/${shop}/listings/${lid}/images`, { method: "POST", body: fd });
    const supabase = await createClient();
    await supabase.from("listing_edits").insert({ listing_id: lid, kind: "gorsel_ekle", before: cur.map((i) => i.id), after: { added: r.listing_image_id, rank } });
    const now = await liveImages(lid);
    if (now[0]) await supabase.from("shop_listings").update({ image_url: now[0].url }).eq("listing_id", lid);
    revalidatePath("/analiz");
    return { ok: true, data: now };
  } catch (e) {
    return fail(e);
  }
}

/** Bir görseli ilandan çıkarır. SADECE kullanıcı onayıyla; son görsel çıkarılamaz. */
export async function applyImageDelete(lid: number, imageId: number, confirmed: boolean): Promise<Result<EditImage[]>> {
  if (!confirmed) return { ok: false, error: "Onay olmadan Etsy'de değişiklik yapılmaz." };
  try {
    const { shop, etsyFetch } = await shopAndFetch();
    const cur = await liveImages(lid);
    if (cur.length <= 1) return { ok: false, error: "İlanın son görseli çıkarılamaz." };
    const img = cur.find((i) => i.id === imageId);
    if (!img) return { ok: false, error: "Görsel bulunamadı." };
    const supabase = await createClient();
    await supabase.from("listing_edits").insert({ listing_id: lid, kind: "gorsel_sil", before: { ids: cur.map((i) => i.id), removed: img }, after: null });
    await etsyFetch(`/shops/${shop}/listings/${lid}/images/${imageId}`, { method: "DELETE" });
    const now = await liveImages(lid);
    if (now[0]) await supabase.from("shop_listings").update({ image_url: now[0].url }).eq("listing_id", lid);
    revalidatePath("/analiz");
    return { ok: true, data: now };
  } catch (e) {
    return fail(e);
  }
}
