"use server";
import { clearAnalysisCache } from "@/lib/analysis-cache";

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
  ending_timestamp?: number;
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
      ends_at: l.ending_timestamp ? new Date(l.ending_timestamp * 1000).toISOString() : null,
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
  clearAnalysisCache();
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

/** Etsy'de gördüğün rozeti (Bestseller / Popular now) ilana elle işaretler */
export async function setBadges(listingId: number, badges: string[]): Promise<{ ok: boolean }> {
  clearAnalysisCache();
  const supabase = await createClient();
  const clean = badges.filter((b) => b === "Bestseller" || b === "Popular now");
  const { error } = clean.length
    ? await supabase.from("listing_badges").upsert({ listing_id: listingId, badges: clean, fetched_at: new Date().toISOString() }, { onConflict: "owner_id,listing_id" })
    : await supabase.from("listing_badges").delete().eq("listing_id", listingId);
  return { ok: !error };
}

export type FamilyMember = { designId: string; listingId: number | null; variant: string; concept: string; createdAt: string; days: number | null; visits: number; favorites: number; orders: number; verdict: string };

/** Kazanan ilandan türetilen ürün ailesi / grup tasarımları ve Etsy'deki sonuçları (14. günde karar) */
export async function familyOf(listingId: number): Promise<FamilyMember[]> {
  const supabase = await createClient();
  const { data: refs } = await supabase.from("design_refs").select("id, analysis").filter("analysis->winner->>listingId", "eq", String(listingId));
  const ids = ((refs ?? []) as { id: string }[]).map((r) => r.id);
  if (!ids.length) return [];
  const { data: ds } = await supabase.from("designs").select("id, variant, concept, created_at, etsy, status").in("ref_id", ids).eq("status", "ok").order("created_at", { ascending: false }).limit(30);
  const rows = (ds ?? []) as { id: string; variant: string | null; concept: string; created_at: string; etsy: { listingId?: number; at?: string } | null }[];
  const lids = rows.map((r) => r.etsy?.listingId).filter((x): x is number => !!x);
  const { data: st } = lids.length ? await supabase.from("listing_stats").select("listing_id, visits, favorites, orders").eq("range", "all_time").in("listing_id", lids) : { data: [] };
  const { data: sl } = lids.length ? await supabase.from("shop_listings").select("listing_id, etsy_created_at, state").in("listing_id", lids) : { data: [] };
  const sm = new Map(((st ?? []) as { listing_id: number; visits: number; favorites: number; orders: number }[]).map((x) => [x.listing_id, x]));
  const lm = new Map(((sl ?? []) as { listing_id: number; etsy_created_at: string | null; state: string }[]).map((x) => [x.listing_id, x]));
  return rows.map((r) => {
    const lid = r.etsy?.listingId ?? null;
    const s = lid ? sm.get(lid) : undefined;
    const l = lid ? lm.get(lid) : undefined;
    const since = l?.state === "active" && l.etsy_created_at ? Math.floor((Date.now() - new Date(l.etsy_created_at).getTime()) / 86_400_000) : null;
    const v = s?.visits ?? 0;
    const f = s?.favorites ?? 0;
    const o = s?.orders ?? 0;
    const verdict = !lid ? "Henüz ilan değil" : since == null ? "Yayında değil" : o > 0 ? "✓ İşe yaradı · satış aldı" : since < 7 ? `Erken · ${since}. gün` : since < 14 ? (f > 0 ? `İlgi var · ${since}. gün, 14. günde karar` : `${since}. gün, 14. günde karar`) : f > 0 || v >= 20 ? "İlgi var, satış yok · başlık/kapak dene" : "✕ Tutmadı";
    return { designId: r.id, listingId: lid, variant: r.variant ?? "", concept: r.concept.slice(0, 90), createdAt: r.created_at, days: since, visits: v, favorites: f, orders: o, verdict };
  });
}

/** Satış kalemlerini (sipariş + gelir) Etsy API'sinden tazeler — Finans'la aynı kayıt. SADECE OKUR. */
export async function syncSalesTx(): Promise<{ ok: boolean; n: number; error?: string }> {
  clearAnalysisCache();
  try {
    const { etsyCreds, etsyFetch } = await import("@/lib/etsy");
    const c = await etsyCreds();
    if (!c.shop_id) return { ok: false, n: 0, error: "Etsy mağazası bulunamadı." };
    const supabase = await createClient();
    const { data: lastTx } = await supabase.from("etsy_tx").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle();
    const stopAt = lastTx?.created_at ? new Date(lastTx.created_at as string).getTime() - 3 * 86_400_000 : 0;
    const money = (m?: { amount: number; divisor: number }) => (m && m.divisor ? Number(m.amount ?? 0) / m.divisor : 0);
    type RawTx = { transaction_id: number; receipt_id: number; listing_id: number | null; title?: string; quantity?: number; price?: { amount: number; divisor: number }; shipping_cost?: { amount: number; divisor: number }; created_timestamp?: number; create_timestamp?: number };
    let n = 0;
    for (let off = 0; off < 5000; off += 100) {
      const { results } = await etsyFetch<{ results: RawTx[] }>(`/shops/${c.shop_id}/transactions?limit=100&offset=${off}`);
      if (!results?.length) break;
      const rows = results.map((t) => ({
        transaction_id: t.transaction_id,
        receipt_id: t.receipt_id,
        listing_id: t.listing_id ?? null,
        title: (t.title ?? "").slice(0, 300),
        quantity: t.quantity ?? 1,
        price: money(t.price),
        shipping: money(t.shipping_cost),
        created_at: new Date(((t.created_timestamp ?? t.create_timestamp ?? 0) as number) * 1000).toISOString(),
      }));
      await supabase.from("etsy_tx").upsert(rows, { onConflict: "owner_id,transaction_id" });
      n += rows.length;
      const oldest = Math.min(...rows.map((r) => new Date(r.created_at).getTime()));
      if (results.length < 100 || oldest < stopAt) break;
    }
    return { ok: true, n };
  } catch (e) {
    return { ok: false, n: 0, error: e instanceof Error ? e.message : "Bilinmeyen hata" };
  }
}

import { cleanCover, type CoverCheck } from "@/lib/cover-check";
export type { CoverCheck };


/** Kapak kontrolü: ilanların kapak görselini yapay zekâya kontrol ettirir. Etsy'de hiçbir şey değiştirmez, sadece not yazar. */
export async function checkCovers(ids: number[]): Promise<{ ok: boolean; results: CoverCheck[]; error?: string }> {
  clearAnalysisCache();
  try {
    const supabase = await createClient();
    const { data: ls } = await supabase.from("shop_listings").select("listing_id, title, image_url").in("listing_id", ids.slice(0, 6));
    const { askJson } = await import("@/lib/openai");
    const big = (u: string) => u.replace(/il_\d+x\w+\./, "il_570xN.");
    const out: CoverCheck[] = [];
    await Promise.all(
      ((ls ?? []) as { listing_id: number; title: string; image_url: string | null }[]).map(async (l) => {
        if (!l.image_url) return;
        try {
        const img = big(l.image_url);
        const r = await askJson<{ verdict: "iyi" | "sorun"; notes: string[] }>({
          system:
            "Sen bir Etsy tişört (print-on-demand) mağazasının kapak görseli denetçisisin. Görsel, ilanın arama sonuçlarında görünen ilk fotoğrafı. İlan görüntülenmiş ama hiç favori almamış; sebebi kapakta mı, ona bak. Sadece görselde gerçekten gördüğünü yaz, tahmin etme. Kontrol et: (1) arama sonucundaki küçük boyutta (telefonda) tasarım ve yazı okunuyor mu, (2) tasarım tişört rengiyle kontrast yapıyor mu, kayboluyor mu, (3) tasarım bulanık, pikselli ya da yamuk mu (katın, belin ya da fotoğraf kenarının altında kalan kısım kesik sayılmaz), (4) mockup gerçekçi mi (tasarım kumaşa oturmuş mu; saç ya da kolye tasarımın ÜSTÜNDEN geçiyorsa bu DOĞRU, sorun ancak tasarım saçın ya da kolyenin üstüne basılmış görünüyorsa), (5) görsel kalabalık ya da amatör mü. Bilerek yapılanları sorun sayma: görselin köşesindeki tişört rengi adı yazısı (Moss, Blossom, Ivory, Espresso, White, Pepper gibi tek kelimelik renk adı) mağazanın kuralı, okunur olması istenir, ASLA sorun yazma; katlı tişört mockup'ında tasarımın alt kısmının katın altında kalması da doğaldır, kesik sayma; askı, düz serim ya da başka mockup tipleri de mağazada bilerek karışık kullanılıyor, sadece mockup tipi yüzünden sorun deme. Ciddi bir sorun yoksa verdict 'iyi' ve notes içine tek not: 'Kapak iyi → sorun büyük ihtimalle fiyat, etiket ya da talep'. Sorun varsa verdict 'sorun' ve en önemli 1-3 sorunu yaz. Notlar Türkçe, her biri en fazla 8 kelime, sade.",
          user: `İlan başlığı: ${l.title}`,
          schemaName: "kapak",
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["verdict", "notes"],
            properties: { verdict: { type: "string", enum: ["iyi", "sorun"] }, notes: { type: "array", items: { type: "string" }, maxItems: 3 } },
          },
          images: [img],
          timeoutMs: 60000,
        });
        const cl = cleanCover({ listing_id: l.listing_id, verdict: r.verdict, notes: (r.notes ?? []).slice(0, 3).map((n) => n.slice(0, 120)), checked_at: new Date().toISOString() });
        const row = { ...cl, image_url: img };
        await supabase.from("listing_cover_checks").upsert(row, { onConflict: "owner_id,listing_id" });
        out.push({ listing_id: row.listing_id, verdict: row.verdict, notes: row.notes, checked_at: row.checked_at });
        } catch {
          // tek bir ilanın hatası diğerlerini düşürmesin; bu ilan bir sonraki basışta yeniden denenir
        }
      }),
    );
    return { ok: true, results: out };
  } catch (e) {
    return { ok: false, results: [], error: e instanceof Error ? e.message : "Bilinmeyen hata" };
  }
}
