"use server";

import { unEntity } from "@/lib/shop-analysis";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type EtsyListing = {
  listing_id: number;
  shop_id: number;
  state: string;
  title: string;
  tags?: string[];
  views?: number;
  num_favorers?: number;
  price?: { amount: number; divisor: number; currency_code: string };
  skus?: string[];
  shop_section_id?: number | null;
  url?: string;
  original_creation_timestamp?: number;
  created_timestamp?: number;
  updated_timestamp?: number;
  images?: { url_170x135?: string; url_570xN?: string }[];
};

const istanbulDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());

/** Etsy'den 100 ilanlık bir sayfa okur ve panele kaydeder. SADECE OKUR — Etsy'de hiçbir şey değişmez. */
export async function syncListingsPage(state: "active" | "draft", offset: number): Promise<{ ok: boolean; got: number; total: number; error?: string }> {
  try {
    const { etsyCreds, etsyFetch } = await import("@/lib/etsy");
    const c = await etsyCreds();
    if (!c.shop_id) return { ok: false, got: 0, total: 0, error: "Etsy mağazası bulunamadı; Ayarlar'dan Etsy'yi yeniden bağla." };
    const j = await etsyFetch<{ count: number; results: EtsyListing[] }>(`/shops/${c.shop_id}/listings?state=${state}&limit=100&offset=${offset}&includes=Images`);
    const supabase = await createClient();
    const now = new Date().toISOString();
    const rows = j.results.map((l) => ({
      listing_id: l.listing_id,
      shop_id: l.shop_id,
      state: l.state,
      title: unEntity(l.title ?? ""),
      tags: l.tags ?? [],
      views: l.views ?? 0,
      favorites: l.num_favorers ?? 0,
      price: l.price ? l.price.amount / (l.price.divisor || 100) : null,
      currency: l.price?.currency_code ?? null,
      sku: l.skus?.[0] ?? null,
      section_id: l.shop_section_id ?? null,
      image_url: l.images?.[0]?.url_170x135 ?? l.images?.[0]?.url_570xN ?? null,
      url: l.url ?? null,
      etsy_created_at: new Date(((l.original_creation_timestamp ?? l.created_timestamp ?? 0) as number) * 1000).toISOString(),
      etsy_updated_at: l.updated_timestamp ? new Date(l.updated_timestamp * 1000).toISOString() : null,
      synced_at: now,
    }));
    if (rows.length) {
      const { error } = await supabase.from("shop_listings").upsert(rows, { onConflict: "owner_id,listing_id" });
      if (error) return { ok: false, got: 0, total: j.count, error: "Kaydedilemedi: " + error.message };
      if (state === "active") {
        const day = istanbulDay();
        const snaps = rows.map((r) => ({ listing_id: r.listing_id, day, views: r.views, favorites: r.favorites }));
        await supabase.from("listing_snapshots").upsert(snaps, { onConflict: "owner_id,listing_id,day" });
      }
    }
    return { ok: true, got: rows.length, total: j.count };
  } catch (e) {
    return { ok: false, got: 0, total: 0, error: e instanceof Error ? e.message : "Bilinmeyen hata" };
  }
}

/** Çekim bitti: bu çekimde görünmeyen ilanlar (satıldı/silindi/pasif) "yok" olarak işaretlenir */
export async function finishSync(startedAt: string) {
  const supabase = await createClient();
  await supabase.from("shop_listings").update({ state: "gone" }).lt("synced_at", startedAt).in("state", ["active", "draft"]);
  revalidatePath("/analiz");
  return { ok: true };
}

/** Köprü eklentisini panele bağlamak için: köprü anahtarı + mağaza no + tarayıcı ayarları (sadece bu hesaba) */
export async function getKopruPairing(): Promise<{ ok: true; token: string; kwToken: string | null; shopId: number; delaySec: number; nightHour: number } | { ok: false; error: string }> {
  try {
    const supabase = await createClient();
    const { data: token, error } = await supabase.rpc("kopru_token_get");
    if (error || !token) return { ok: false, error: "Köprü anahtarı alınamadı." };
    const { etsyCreds } = await import("@/lib/etsy");
    const c = await etsyCreds();
    if (!c.shop_id) return { ok: false, error: "Etsy mağazası bulunamadı." };
    const { data: s } = await supabase.from("app_settings").select("data").maybeSingle();
    const { normalizeSettings } = await import("@/lib/app-settings");
    const st = normalizeSettings((s?.data as Record<string, unknown>) ?? {});
    const { data: kw } = await supabase.rpc("kw_token_get");
    return { ok: true, token: token as string, kwToken: (kw as string) ?? null, shopId: c.shop_id, delaySec: st.browser.delaySec, nightHour: st.browser.nightHour };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Bilinmeyen hata" };
  }
}
