"use server";
import { clearAnalysisCache } from "@/lib/analysis-cache";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { unEntity } from "@/lib/shop-analysis";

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
  effects: Effect[];
};
/** Düzeltmenin etkisi: değişiklikten önceki 7 gün ile sonraki 7 / 14 gün (günlük yüklemelerden) */
export type Effect = { at: string; what: string; days: number; before: Win | null; after7: Win | null; after14: Win | null; verdict: string; next: string };
type Win = { visits: number; favorites: number; orders: number; covered: number };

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
    // hız: Etsy ilanı + görseller ve geçmiş paralel; banka sorguları da paralel (Düzelt sayfası geç açılmasın)
    const { etsyFetch } = await shopAndFetch();
    const supabase = await createClient();
    const [l, images, { data: hist }] = await Promise.all([
      etsyFetch<RawListing>(`/listings/${lid}`),
      liveImages(lid),
      supabase.from("listing_edits").select("kind, created_at, before, after").eq("listing_id", lid).order("created_at", { ascending: false }).limit(10),
    ]);
    const tags = l.tags ?? [];
    const keys = [...new Set(tags.map(norm))];
    // öneri adayları: başlık/etiketlerdeki konu kelimelerini içeren, eRank'te doğrulanmış kelimeler
    const tokens = [...new Set(norm(l.title + " " + tags.join(" ")).split(/[^a-z0-9]+/))].filter((x) => x.length >= 4 && !SKIP.has(x)).slice(0, 10);
    const [{ data: hit }, { data: seeds }, { data: rel }, effects] = await Promise.all([
      keys.length ? supabase.from("keyword_bank").select("keyword, avg_searches, competition").in("keyword", keys) : Promise.resolve({ data: [] as unknown[] }),
      keys.length ? supabase.from("keyword_seeds").select("seed, status").in("seed", keys).eq("status", "pending") : Promise.resolve({ data: [] as unknown[] }),
      tokens.length
        ? supabase
            .from("keyword_bank")
            .select("keyword, avg_searches, competition, chars")
            .or(tokens.map((t) => `keyword.ilike.%${t}%`).join(","))
            .gte("avg_searches", 5)
            .lte("chars", 20)
            .order("avg_searches", { ascending: false })
            .limit(200)
        : Promise.resolve({ data: [] as unknown[] }),
      editEffects(supabase, lid, ((hist ?? []) as { kind: string; created_at: string; before: unknown; after: unknown }[])),
    ]);
    const bank: EditData["bank"] = {};
    for (const r of (hit ?? []) as { keyword: string; avg_searches: number; competition: number | null }[]) bank[r.keyword] = { searches: r.avg_searches, competition: r.competition };
    const mine = new Set(keys);
    const { GENDER, dupKey } = await import("@/lib/seo");
    const mineKeys = new Set(keys.map((k) => dupKey(k)));
    const ideas = ((rel ?? []) as { keyword: string; avg_searches: number; competition: number | null }[])
      .filter((r) => !mine.has(norm(r.keyword)))
      // sadece tişört/hediye aramaları (ör. "heart disease", "light switch cover" gibi alakasızlar çıkar)
      .filter((r) => /\b(shirt|shirts|tee|tees|tshirt|t shirt|gift|gifts)\b/.test(norm(r.keyword)) && !/\b(sweatshirt|hoodie|svg|png|sticker|mug|decal)\b/.test(norm(r.keyword)))
      // unisex: cinsiyet kelimesi önerilmez; mevcut bir etiketle aynı anlamdaki (hiking gift = hiking gifts) önerilmez
      .filter((r) => !GENDER.test(r.keyword) && !mineKeys.has(dupKey(norm(r.keyword))))
      // zayıflar önerilmez (havuzda kalır): ayda 50'den az aranan ya da rakibi aramanın 300 katını geçen
      .filter((r) => r.competition == null || (r.avg_searches >= 50 && r.competition / Math.max(1, r.avg_searches) <= 300))
      .slice(0, 24)
      .map((r) => ({ keyword: r.keyword, searches: r.avg_searches, competition: r.competition }));

    return {
      ok: true,
      data: {
        listingId: l.listing_id,
        state: l.state,
        title: unEntity(l.title),
        tags: tags.map(unEntity),
        url: l.url ?? null,
        views: l.views ?? 0,
        favorites: l.num_favorers ?? 0,
        images,
        bank,
        pending: ((seeds ?? []) as { seed: string }[]).map((s) => s.seed),
        ideas,
        effects,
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
    if (rows.length) await supabase.from("keyword_seeds").update({ priority: 20 }).in("seed", rows.map((r) => (r as { seed: string }).seed)).eq("status", "pending");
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
    clearAnalysisCache();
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
    clearAnalysisCache();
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
    clearAnalysisCache();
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
    clearAnalysisCache();
    revalidatePath("/analiz");
    return { ok: true, data: now };
  } catch (e) {
    return fail(e);
  }
}

/* ---------------- Başlık / etiket önerisi (anlık eRank + yapay zekâ) ---------------- */

export type Suggestion = { title: string; tags: { k: string; searches: number; competition: number | null; low?: boolean }[]; notes: string[] };

/** 1. adım: ürünün kapak görseline, başlığına ve etiketlerine bakıp eRank'te aranacak kelimeleri çıkarır;
 *  eRank'te aranmamış olanları kuyruğa koyar (köprü hemen arar). Etsy'ye dokunmaz. */
export async function prepareSuggest(lid: number, title: string, tags: string[], cover: string | null): Promise<Result<{ seeds: string[]; words: string[]; brief: string; waiting: boolean }>> {
  try {
    const { askJson } = await import("@/lib/openai");
    const { isBlocked, normKw, genderFree } = await import("@/lib/seo");
    const { loadIpTerms } = await import("@/lib/trend-data");
    const supabase = await createClient();
    const custom = await loadIpTerms(supabase);
    const r = await askJson<{ brief: string; seeds: string[]; design_words: string[] }>({
      system:
        "You are an Etsy SEO expert for a US print-on-demand shop selling Comfort Colors t-shirts. Look at the listing's cover image (the shirt design), its current title and tags. Return: brief = 1-2 English sentences describing exactly what is printed on the shirt (text, subject, style) and who would buy it; seeds = 8 short Etsy search phrases (2-4 words, lowercase) real US shoppers type: first 4 find exactly this shirt, each a different angle (main subject, occasion, recipient, style), ending in shirt/tee where natural; last 4 are close related niches the same buyer also searches, still about the design's subject (e.g. for a harbor seal design: 'sea lion shirt', 'ocean animal tee', 'marine biologist gift', 'beach lover gift'), so there are enough real searched keywords; design_words = 4-8 lowercase English words or 2-word phrases for what is actually drawn or written on the design. The shirt is UNISEX: never use gendered or family-role words (women, men, her, him, girl, boy, mom, dad, mother, father, mothers day, fathers day) in seeds unless that word is printed on the design. Never use brands, teams, celebrities, characters, movies, songs or trademarks, nor 'most likely to' or 'road trip'.",
      user: JSON.stringify({ title, tags }),
      images: cover ? [cover] : undefined,
      schemaName: "listing_seeds",
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["brief", "seeds", "design_words"],
        properties: { brief: { type: "string" }, seeds: { type: "array", items: { type: "string" } }, design_words: { type: "array", items: { type: "string" } } },
      },
      timeoutMs: 60000,
    });
    const seeds = [...new Set((r.seeds ?? []).map(normKw))].filter((x) => x.split(" ").length >= 2 && x.length <= 60 && !isBlocked(x, custom)).slice(0, 8);
    const words = [...new Set((r.design_words ?? []).map(normKw))].filter((w) => w.length >= 3 && !isBlocked(w, custom)).slice(0, 10);
    const seedsOk = seeds.filter((x) => genderFree(x, words));
    seeds.splice(0, seeds.length, ...seedsOk);
    if (!seeds.length) return { ok: false, error: "Arama kelimesi çıkarılamadı, tekrar dene." };
    // aranacaklar: tohumlar + ilanın eRank'te bakılmamış etiketleri
    const tagKeys = [...new Set(tags.map(norm))];
    const { data: have } = tagKeys.length ? await supabase.from("keyword_bank").select("keyword").in("keyword", tagKeys) : { data: [] };
    const haveSet = new Set(((have ?? []) as { keyword: string }[]).map((h) => h.keyword));
    const want = [...seeds, ...tagKeys.filter((t) => !haveSet.has(t))];
    const { data: st } = await supabase.from("keyword_seeds").select("seed, status").in("seed", want);
    const known = new Map(((st ?? []) as { seed: string; status: string }[]).map((x) => [x.seed, x.status]));
    const missing = want.filter((x) => !known.has(x));
    if (missing.length) await supabase.from("keyword_seeds").upsert(missing.map((seed) => ({ seed, status: "pending" })), { onConflict: "owner_id,seed", ignoreDuplicates: true });
    if (missing.length) await supabase.from("keyword_seeds").update({ priority: 20 }).in("seed", missing).eq("status", "pending");
    const waiting = want.some((x) => (known.get(x) ?? "pending") === "pending");
    return { ok: true, data: { seeds, words, brief: r.brief ?? "", waiting } };
  } catch (e) {
    return fail(e);
  }
}

/** 2. adım: eRank'te doğrulanmış kelimelerle başlık + 13 etiket önerir (Etsy'ye dokunmaz; uygulamak senin onayınla) */
export async function buildSuggest(lid: number, title: string, tags: string[], seeds: string[], words: string[], brief: string): Promise<Result<Suggestion>> {
  try {
    const { writeSeo, tagEligible, normKw, GENDER, genderFree: gf } = await import("@/lib/seo");
    const genderFree = Object.assign((t: string, w: string[]) => gf(t, w), { blocks: (x: string, w: string[]) => !gf(x, w) });
    type BankRow = { keyword: string; avg_searches: number; competition: number | null; chars: number; trend?: { value: number }[] | null; peak?: boolean };
    const { loadIpTerms } = await import("@/lib/trend-data");
    const supabase = await createClient();
    const custom = await loadIpTerms(supabase);
    const tagKeys = [...new Set(tags.map(norm))];
    const cols = "keyword, avg_searches, competition, chars, trend";
    const { data: bySeed } = await supabase.from("keyword_bank").select(cols).in("seed", [...seeds, ...tagKeys]).order("avg_searches", { ascending: false }).limit(5000);
    const { data: mineRows } = tagKeys.length ? await supabase.from("keyword_bank").select(cols).in("keyword", tagKeys) : { data: [] };
    const { data: prodRows } = await supabase
      .from("keyword_bank")
      .select("keyword, avg_searches, competition, chars")
      .or("keyword.ilike.%comfort colors%,keyword.ilike.%garment dyed%,keyword.ilike.%oversized tee%,keyword.ilike.%oversized shirt%")
      .gte("avg_searches", 5)
      .order("avg_searches", { ascending: false })
      .limit(60);
    const SK = new Set(["shirt", "shirts", "tee", "tees", "tshirt", "funny", "cute", "vintage", "retro", "graphic", "comfort", "colors", "gift", "gifts", "design", "lover", "style", "cozy"]);
    // Etsy'deki kayıtlı başlığın konu kelimeleri de tasarım kelimesi sayılır (yapay zekâ "fishing", "cryptid" gibi ana konuyu atlamasın)
    const FILLER = new Set(["with", "for", "and", "the", "casual", "lovers", "lover", "fans", "fan", "outdoors", "unisex", "women", "womens", "men", "mens", "adult", "present", "perfect", "best", "great", "awesome", "classic", "premium", "soft", "heavyweight", "dyed", "garment", "oversized", "long", "sleeve", "short", "crewneck", "sweatshirt", "hoodie", "apparel", "clothing", "outfit"]);
    const titleWords = [...new Set(title.toLowerCase().replace(/[®™]/g, " ").split(/[^a-z0-9]+/))].filter((x) => x.length >= 4 && !SK.has(x) && !FILLER.has(x));
    words = [...new Set([...words, ...titleWords])].slice(0, 18);
    const tokens = [...new Set([...titleWords, ...words.flatMap((x) => x.split(" ")), ...seeds.flatMap((x) => x.split(" "))])]
      .map((x) => x.replace(/[^a-z0-9]/g, ""))
      .filter((x) => x.length >= 4 && !SK.has(x))
      .slice(0, 16);
    const { data: related } = tokens.length
      ? await supabase.from("keyword_bank").select(cols).or(tokens.map((t) => `keyword.ilike.%${t}%`).join(",")).order("avg_searches", { ascending: false }).limit(3000)
      : { data: [] };
    const eff = (r: BankRow) => {
      const peak = Math.max(0, ...((r.trend ?? []).map((t) => Number(t.value) || 0)));
      return peak > r.avg_searches ? { ...r, avg_searches: peak, peak: true } : r;
    };
    const all = [...((bySeed ?? []) as BankRow[]), ...((mineRows ?? []) as BankRow[]), ...((related ?? []) as BankRow[])].map(eff);
    const seenL = new Set<string>();
    const lowPool = all.filter((r) => !tagEligible(r) && r.avg_searches > 0 && !seenL.has(r.keyword) && !!seenL.add(r.keyword));
    const seen = new Set<string>();
    const pool = [...all, ...((prodRows ?? []) as BankRow[])].filter((r) => tagEligible(r)).filter((r) => !seen.has(r.keyword) && !!seen.add(r.keyword));
    if (pool.length < 5) return { ok: false, error: "eRank'te bu ilanın konusu için yeterli aranan kelime yok. Köprü eRank'te aradıktan sonra tekrar dene." };
    const concept = `${brief}\nCurrent Etsy title: ${title}\nCurrent tags: ${tags.join(", ")}`;
    const ccEnd = await (async () => {
      const { data: st } = await supabase.from("app_settings").select("data").maybeSingle();
      if ((st?.data as { titleMode?: string } | null)?.titleMode !== "rakip") return false;
      const { loadPoolPattern } = await import("@/lib/rakip");
      return (await loadPoolPattern(supabase)).ccEnd;
    })();
    // Ana kelime (Ercan, 30 Ara 2026): mevcut başlığın ilk parçası (ör. "Nature Shirt") düşürülmez, yeni başlık bununla başlar.
    // eRank'te doğrulanmış, o parçanın konu kelimelerini taşıyan en çok aranan ifade seçilir; yoksa parçanın kendisi (en fazla 4 sözcük).
    const lead = (() => {
      const GEN = /^(comfort|colors?|shirts?|tees?|t|tshirts?|gifts?|funny|cute|vintage|retro|graphic|oversized|unisex|for|and|the|a|with)$/;
      const seg = normKw(title.replace(/[®™]/g, " ").split(/[,|–—-]/)[0] ?? "").replace(/\bcomfort colors\b/g, " ").replace(/\s+/g, " ").trim();
      const core = seg.split(" ").filter((x) => x && !GEN.test(x) && !GENDER.test(x) && !genderFree.blocks(x, words));
      if (!core.length || core.length > 3) return undefined;
      const hit = pool
        .filter((r) => r.keyword.split(" ").length <= 4 && core.every((c) => r.keyword.split(" ").includes(c)) && genderFree(r.keyword, words))
        .sort((x, y) => Number(y.keyword === seg) - Number(x.keyword === seg) || y.avg_searches - x.avg_searches)[0];
      if (hit) return hit.keyword;
      return seg.split(" ").length <= 4 && genderFree(seg, words) ? seg : undefined;
    })();
    // kişiye özel ilan (mevcut başlıkta Custom/Personalized + Photo/Name): başlık "Custom Photo/Name" ile başlar, boş kalmaz
    const personal: "none" | "photo" | "text" = /\b(custom|personali[sz]ed)\b/i.test(title) ? (/\b(photo|picture|pic|portrait|image)\b/i.test(title) ? "photo" : "text") : "none";
    const w = await writeSeo({ concept, productLabel: "Comfort Colors t-shirt", pool, lowPool, words, seeds, usedLeads: [], custom, ccEnd, lead: personal === "none" ? lead : undefined, personal });
    return { ok: true, data: { title: w.title, tags: w.tags, notes: w.notes } };
  } catch (e) {
    const { AiError } = await import("@/lib/openai");
    return { ok: false, error: e instanceof AiError ? e.message : e instanceof Error ? e.message : "Öneri yazılamadı, tekrar dene." };
  }
}

const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(iso));
const addDays = (d: string, n: number) => new Date(new Date(d + "T12:00:00Z").getTime() + n * 86_400_000).toISOString().slice(0, 10);

/** Ne değişti: başlık / etiket / kapak-görsel */
function whatChanged(kind: string, before: unknown, after: unknown) {
  if (kind !== "metin") return kind === "gorsel_sira" ? "Kapak / görsel sırası" : kind === "gorsel_ekle" ? "Görsel eklendi" : "Görsel çıkarıldı";
  const b = (before ?? {}) as { title?: string; tags?: string[] };
  const a = (after ?? {}) as { title?: string; tags?: string[] };
  const t = (b.title ?? "") !== (a.title ?? "");
  const g = (b.tags ?? []).join("|") !== (a.tags ?? []).join("|");
  return t && g ? "Başlık + etiketler" : t ? "Başlık" : g ? "Etiketler" : "Metin";
}

async function editEffects(supabase: Awaited<ReturnType<typeof createClient>>, lid: number, hist: { kind: string; created_at: string; before: unknown; after: unknown }[]): Promise<Effect[]> {
  if (!hist.length) return [];
  const today = dayOf(new Date().toISOString());
  const first = addDays(dayOf(hist[hist.length - 1].created_at), -7);
  const [{ data: daily }, { data: cover }] = await Promise.all([
    supabase.from("listing_daily").select("day, visits, favorites, orders").eq("listing_id", lid).gte("day", first),
    supabase.from("shop_daily").select("day").gte("day", first),
  ]);
  const dm = new Map(((daily ?? []) as { day: string; visits: number; favorites: number; orders: number }[]).map((d) => [d.day, d]));
  const covered = new Set(((cover ?? []) as { day: string }[]).map((d) => d.day));
  const win = (from: string, to: string): Win | null => {
    const w: Win = { visits: 0, favorites: 0, orders: 0, covered: 0 };
    for (let d = from; d <= to; d = addDays(d, 1)) {
      if (!covered.has(d) && !dm.has(d)) continue;
      w.covered++;
      const x = dm.get(d);
      if (x) {
        w.visits += x.visits;
        w.favorites += x.favorites;
        w.orders += x.orders;
      }
    }
    return w.covered >= 5 ? w : null; // en az 5 günlük veri yoksa karar verilmez
  };
  const ORDER = ["Başlık", "Etiketler", "Kapak / görsel sırası"];
  return hist
    .filter((h) => h.kind === "metin" || h.kind === "gorsel_sira" || h.kind === "gorsel_ekle")
    .map((h) => {
      const d = dayOf(h.created_at);
      const days = Math.max(0, Math.round((new Date(today + "T12:00:00Z").getTime() - new Date(d + "T12:00:00Z").getTime()) / 86_400_000));
      const what = whatChanged(h.kind, h.before, h.after);
      const before = win(addDays(d, -7), addDays(d, -1));
      const after7 = days >= 8 ? win(addDays(d, 1), addDays(d, 7)) : null;
      const after14 = days >= 15 ? win(addDays(d, 1), addDays(d, 14)) : null;
      const per = (w: Win | null, n: number) => (w ? w.visits / Math.max(1, Math.min(n, w.covered)) : null);
      const b = per(before, 7);
      const a = after14 ? per(after14, 14) : per(after7, 7);
      const orders = (after14 ?? after7)?.orders ?? 0;
      let verdict = days < 7 ? `Bekleniyor · ${days}. gün (7. günde ilk sonuç)` : "Yeterli günlük veri yok (Veri yükleme → İstatistik)";
      if (a != null && b != null) {
        const ch = b > 0 ? ((a - b) / b) * 100 : a > 0 ? 100 : 0;
        const tag = after14 ? "Kesin sonuç (14 gün)" : "İlk sonuç (7 gün)";
        verdict = orders > 0 || ch >= 20 ? `✓ ${tag}: işe yaradı (ziyaret ${ch >= 0 ? "+" : ""}${Math.round(ch)}%${orders ? `, ${orders} sipariş` : ""})` : ch <= -20 ? `✕ ${tag}: kötüleşti (ziyaret ${Math.round(ch)}%)` : `${tag}: belirgin fark yok (ziyaret ${ch >= 0 ? "+" : ""}${Math.round(ch)}%)`;
      }
      const i = ORDER.findIndex((o) => what.startsWith(o));
      const next = days < 14 ? "Sonuç gelene kadar bu ilanda başka bir şey değiştirme (tek seferde tek değişiklik)." : verdict.startsWith("✓") ? "İşe yaradı; bu ilana şimdilik dokunma." : `Sıradaki adım: ${ORDER[(i + 1) % ORDER.length] ?? "Etiketler"} değiştir.`;
      return { at: h.created_at, what, days, before, after7, after14, verdict, next };
    });
}
