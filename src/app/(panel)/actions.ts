"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/giris");
  return { supabase, user: data.user };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/giris");
}

export type FormState = { error: string | null; ok?: boolean };

export async function addShop(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const name = String(formData.get("name") ?? "").trim();
  const driveFolder = String(formData.get("drive_folder") ?? "").trim();

  if (!name) return { error: "Mağaza adını yaz." };
  if (name.length > 80) return { error: "Mağaza adı en fazla 80 karakter olabilir." };

  // owner_id veritabanında giriş yapan kullanıcıdan otomatik gelir (RLS ile korunur)
  const { error } = await supabase.from("shops").insert({ name, drive_folder: driveFolder });
  if (error) return { error: "Mağaza eklenemedi. Tekrar dene." };

  revalidatePath("/magazalar");
  return { error: null, ok: true };
}

export async function setOrderMode(shopId: string, mode: "auto" | "manual") {
  const { supabase } = await requireUser();
  if (mode !== "auto" && mode !== "manual") return;
  await supabase.from("shops").update({ order_mode: mode }).eq("id", shopId);
  revalidatePath("/magazalar");
}

export async function updateDriveFolder(shopId: string, formData: FormData) {
  const { supabase } = await requireUser();
  const driveFolder = String(formData.get("drive_folder") ?? "").trim();
  await supabase.from("shops").update({ drive_folder: driveFolder }).eq("id", shopId);
  revalidatePath("/magazalar");
}

export async function deleteShop(shopId: string) {
  const { supabase } = await requireUser();
  await supabase.from("shops").delete().eq("id", shopId);
  revalidatePath("/magazalar");
}

export async function savePodbulCredentials(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const apiKey = String(formData.get("api_key") ?? "").trim();
  const apiSecret = String(formData.get("api_secret") ?? "").trim();
  if (!apiKey || !apiSecret) return { error: "API key ve API secret'ı yaz." };

  // Önce Podbul'da gerçekten çalışıyor mu dene; çalışmıyorsa kaydetme
  const { podbulLogin, PodbulError } = await import("@/lib/podbul");
  try {
    await podbulLogin(apiKey, apiSecret);
  } catch (e) {
    if (e instanceof PodbulError && e.kind === "network") return { error: e.message };
    return { error: "Podbul bu anahtarı kabul etmedi. API key ve secret'ı kontrol et." };
  }

  const { error } = await supabase.rpc("podbul_save_credentials", { p_api_key: apiKey, p_api_secret: apiSecret });
  if (error) return { error: "Anahtar kaydedilemedi. Tekrar dene." };

  revalidatePath("/", "layout");
  return { error: null, ok: true };
}

export async function saveMercuryToken(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const token = String(formData.get("token") ?? "").trim();
  if (token.length < 10) return { error: "Mercury API anahtarını yapıştır." };
  // Önce Mercury'de dene (sadece hesap listesini okur); çalışmıyorsa kaydetme
  const { listAccounts, MercuryError, clearMercuryCache } = await import("@/lib/mercury");
  try {
    await listAccounts(token);
  } catch (e) {
    return { error: e instanceof MercuryError ? e.message : "Mercury bu anahtarı kabul etmedi." };
  }
  const { error } = await supabase.rpc("mercury_save_token", { p_token: token });
  if (error) return { error: "Anahtar kaydedilemedi. Tekrar dene." };
  clearMercuryCache(user.id);
  revalidatePath("/", "layout");
  return { error: null, ok: true };
}

export async function deleteMercuryToken() {
  const { supabase } = await requireUser();
  await supabase.rpc("mercury_delete_token");
  revalidatePath("/", "layout");
}

export async function deletePodbulCredentials() {
  const { supabase } = await requireUser();
  await supabase.rpc("podbul_delete_credentials");
  revalidatePath("/", "layout");
}

export async function updateCompanyName(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  const companyName = String(formData.get("company_name") ?? "").trim();
  if (!companyName) return { error: "Şirket adını yaz." };
  if (companyName.length > 80) return { error: "En fazla 80 karakter." };

  const { error } = await supabase.from("profiles").update({ company_name: companyName }).eq("id", user.id);
  if (error) return { error: "Kaydedilemedi. Tekrar dene." };

  revalidatePath("/", "layout");
  return { error: null, ok: true };
}

export async function addAlias(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const store = String(formData.get("store") ?? "").trim();
  const keywords = String(formData.get("keywords") ?? "").trim();
  const alias = String(formData.get("alias") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();
  const design = readDesign(formData);
  if (!design) return { error: "Seçilen tasarım geçersiz. Tekrar seç." };
  if (!keywords) return { error: "En az bir anahtar kelime yaz (örn. blue jean, m)." };
  if (!alias) return { error: "Podbul'daki eşleme (alias) adını yaz." };
  if (keywords.length > 300 || alias.length > 200) return { error: "Metin çok uzun." };

  const { error } = await supabase.from("mapping_aliases").insert({ store, keywords, alias, note, ...design });
  if (error) return { error: "Kaydedilemedi. Tekrar dene." };
  revalidatePath("/eslemeler");
  revalidatePath("/siparisler");
  return { error: null, ok: true };
}

function readDesign(formData: FormData) {
  const design_file_id = String(formData.get("design_id") ?? "").trim();
  const design_name = String(formData.get("design_name") ?? "").trim().slice(0, 300);
  if (design_file_id && !/^[A-Za-z0-9_-]{10,200}$/.test(design_file_id)) return null;
  return { design_file_id, design_name: design_file_id ? design_name : "" };
}

/** Var olan kurala tasarım bağlar ya da bağlantıyı kaldırır (boş kimlik) */
export async function setAliasDesign(id: string, fileId: string, name: string): Promise<FormState> {
  const { supabase } = await requireUser();
  const fd = new FormData();
  fd.set("design_id", fileId);
  fd.set("design_name", name);
  const design = readDesign(fd);
  if (!design) return { error: "Seçilen tasarım geçersiz." };
  const { error } = await supabase.from("mapping_aliases").update(design).eq("id", id);
  if (error) return { error: "Kaydedilemedi. Tekrar dene." };
  revalidatePath("/eslemeler");
  revalidatePath("/siparisler");
  return { error: null, ok: true };
}

export type DesignSearchResult =
  | { ok: true; items: { id: string; name: string; date: string | null }[] }
  | { ok: false; error: string };

/** Drive'da adında aranan metin geçen tasarımları bulur */
export async function findDesigns(query: string): Promise<DesignSearchResult> {
  await requireUser();
  const { searchDesigns, DriveError } = await import("@/lib/drive");
  try {
    const hits = await searchDesigns(query);
    return {
      ok: true,
      items: hits.map((h) => {
        const ds = [h.createdTime, h.modifiedTime].filter(Boolean).sort() as string[];
        return { id: h.id, name: h.name, date: ds[0] ?? null };
      }),
    };
  } catch (e) {
    return { ok: false, error: e instanceof DriveError ? e.message : "Arama yapılamadı." };
  }
}

export async function deleteAlias(id: string) {
  const { supabase } = await requireUser();
  await supabase.from("mapping_aliases").delete().eq("id", id);
  revalidatePath("/eslemeler");
  revalidatePath("/siparisler");
}

export type RatesResult =
  | {
      ok: true;
      balance: number | null;
      rates: { carrierCode: string; serviceCode: string; packageType: string | null; totalAmount: number; deliveryDays: number | null; trackable: boolean }[];
    }
  | { ok: false; error: string };

export async function loadShippingRates(orderId: string): Promise<RatesResult> {
  await requireUser();
  const { getShippingRates, getWalletBalance, PodbulError } = await import("@/lib/podbul");
  try {
    const [rates, balance] = await Promise.all([
      getShippingRates(orderId),
      getWalletBalance().catch(() => null),
    ]);
    const clean = (rates ?? [])
      .filter((r) => r.carrierCode && r.serviceCode)
      .map((r) => ({
        carrierCode: r.carrierCode as string,
        serviceCode: r.serviceCode as string,
        packageType: r.packageType,
        totalAmount: r.totalAmount,
        deliveryDays: r.deliveryDays,
        trackable: r.trackable,
      }))
      .sort((a, b) => a.totalAmount - b.totalAmount);
    if (clean.length === 0) return { ok: false, error: "Bu sipariş için kargo seçeneği gelmedi. Adresi Podbul'da kontrol et." };
    return { ok: true, rates: clean, balance };
  } catch (e) {
    return { ok: false, error: e instanceof PodbulError ? e.message : "Kargo seçenekleri alınamadı." };
  }
}

export async function payOrder(
  orderId: string,
  rate: { carrierCode: string; serviceCode: string; packageType: string | null },
): Promise<{ ok: boolean; error?: string }> {
  await requireUser();
  if (!orderId || !rate?.carrierCode || !rate?.serviceCode) return { ok: false, error: "Kargo seçimi eksik." };
  const { submitOrder, clearMyOrdersCache, PodbulError } = await import("@/lib/podbul");
  try {
    await submitOrder(orderId, rate);
    await clearMyOrdersCache();
    revalidatePath("/siparisler");
    revalidatePath("/magazalar");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof PodbulError ? e.message : "Ödeme yapılamadı." };
  }
}

export async function saveDriveKey(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const json = String(formData.get("key_json") ?? "").trim();
  if (!json) return { error: "Anahtar dosyasının içeriğini yapıştır." };
  if (json.length > 10000) return { error: "Metin çok uzun; sadece JSON dosyasının içeriğini yapıştır." };

  const { testServiceKey, DriveError } = await import("@/lib/drive");
  let email: string;
  try {
    email = await testServiceKey(json);
  } catch (e) {
    return { error: e instanceof DriveError ? e.message : "Anahtar doğrulanamadı." };
  }

  const { error } = await supabase.rpc("drive_save_key", { p_key_json: json, p_client_email: email });
  if (error) return { error: "Anahtar kaydedilemedi. Tekrar dene." };
  revalidatePath("/", "layout");
  return { error: null, ok: true };
}

export async function deleteDriveKey() {
  const { supabase } = await requireUser();
  await supabase.rpc("drive_delete_key");
  revalidatePath("/", "layout");
}

export async function saveShopFolder(shopId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const input = String(formData.get("drive_folder") ?? "").trim();
  if (!input) {
    await supabase.from("shops").update({ drive_folder: "" }).eq("id", shopId);
    revalidatePath("/magazalar");
    return { error: null, ok: true };
  }
  const { folderIdFrom, getFolder, DriveError } = await import("@/lib/drive");
  const id = folderIdFrom(input);
  if (!id) return { error: "Bu bir Drive klasör linki değil. Klasörü Drive'da açıp adres çubuğundaki linki yapıştır." };

  const { data: conn } = await supabase.from("drive_connections").select("client_email").maybeSingle();
  if (conn) {
    try {
      await getFolder(id);
    } catch (e) {
      if (e instanceof DriveError && e.kind === "not_found") {
        return { error: `Panel bu klasörü göremiyor. Klasörü ${conn.client_email} adresiyle "Görüntüleyen" olarak paylaş.` };
      }
      return { error: e instanceof DriveError ? e.message : "Klasör kontrol edilemedi." };
    }
  }

  await supabase.from("shops").update({ drive_folder: `https://drive.google.com/drive/folders/${id}` }).eq("id", shopId);
  revalidatePath("/magazalar");
  revalidatePath("/tasarimlar");
  return { error: null, ok: true };
}

/** Gündem taramasını hemen başlatır (son taramadan 5 dk geçmediyse beklemeye alır) */
export async function startTrendScan(): Promise<{ message: string }> {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("trends_start_scan");
  if (error) return { message: "Tarama başlatılamadı." };
  return {
    message:
      data === "başlatıldı"
        ? "Tarama başladı. Yaklaşık 30 saniye sonra sayfayı yenile."
        : "Son 5 dakika içinde zaten tarandı. Birazdan tekrar dene.",
  };
}

export async function addIpTerm(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const term = String(formData.get("term") ?? "").trim();
  const level = formData.get("level") === "orange" ? "orange" : "red";
  const note = String(formData.get("note") ?? "").trim().slice(0, 200);
  if (term.length < 2 || term.length > 100) return { error: "Kelime 2–100 karakter olmalı." };
  const { error } = await supabase.from("ip_terms").insert({ term, level, note });
  if (error) return { error: "Kaydedilemedi. Tekrar dene." };
  revalidatePath("/trendler");
  return { error: null, ok: true };
}

export async function deleteIpTerm(id: string) {
  const { supabase } = await requireUser();
  await supabase.from("ip_terms").delete().eq("id", id);
  revalidatePath("/trendler");
}

// ───────── OpenAI (yapay zekâ) ─────────

export async function saveOpenAiKey(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const key = String(formData.get("key") ?? "").trim();
  if (!/^sk-[A-Za-z0-9_\-]{20,}$/.test(key)) return { error: "Bu bir OpenAI API anahtarına benzemiyor (sk- ile başlamalı)." };
  const { testOpenAiKey, AiError } = await import("@/lib/openai");
  try {
    await testOpenAiKey(key);
  } catch (e) {
    return { error: e instanceof AiError ? e.message : "Anahtar denenemedi." };
  }
  const { error } = await supabase.rpc("openai_save_key", { p_key: key });
  if (error) return { error: "Kaydedilemedi. Tekrar dene." };
  revalidatePath("/ayarlar");
  revalidatePath("/trendler");
  return { error: null, ok: true };
}

export async function saveClaudeKey(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const key = String(formData.get("key") ?? "").trim();
  if (!/^sk-ant-[A-Za-z0-9_\-]{20,}$/.test(key)) return { error: "Bu bir Claude API anahtarına benzemiyor (sk-ant- ile başlamalı)." };
  const { testClaudeKey, ClaudeError } = await import("@/lib/claude");
  try {
    await testClaudeKey(key);
  } catch (e) {
    return { error: e instanceof ClaudeError ? e.message : "Anahtar denenemedi." };
  }
  const { error } = await supabase.rpc("claude_save_key", { p_key: key });
  if (error) return { error: "Kaydedilemedi. Tekrar dene." };
  revalidatePath("/ayarlar");
  revalidatePath("/harcama");
  return { error: null, ok: true };
}

export async function deleteClaudeKey() {
  const { supabase } = await requireUser();
  await supabase.rpc("claude_delete_key");
  revalidatePath("/ayarlar");
  revalidatePath("/harcama");
}

export async function deleteOpenAiKey() {
  const { supabase } = await requireUser();
  await supabase.rpc("openai_delete_key");
  revalidatePath("/ayarlar");
  revalidatePath("/trendler");
}

export type CardsResult = { ok: boolean; message: string; added?: number };

/**
 * Trend kartlarını günceller:
 * 1) Haber gündeminden en sıcak konular (politika/spor sınırlı) → yapay zekâ kartı
 * 2) İnternet araştırması: ABD'de şu an POD olarak satabilecek konular (12 saatte bir ya da elle)
 * Son 6 saatte yazılan haber kartları atlanır.
 */
export async function refreshTrendCards(force = false): Promise<CardsResult> {
  const { supabase } = await requireUser();
  const { data: conn } = await supabase.from("openai_connections").select("owner_id").maybeSingle();
  if (!conn) return { ok: false, message: "OpenAI bağlı değil. Ayarlar'dan API anahtarını gir." };

  const { loadTrendRows, loadIpTerms } = await import("@/lib/trend-data");
  const { buildTopics } = await import("@/lib/trend-analysis");
  const { writeCards, researchCards } = await import("@/lib/trend-cards");
  const { upcomingEvents } = await import("@/lib/us-calendar");
  const { AiError } = await import("@/lib/openai");

  const sixH = new Date(Date.now() - 6 * 3600_000).toISOString();
  const [rows, custom, { data: existing }, { data: lastAi }] = await Promise.all([
    loadTrendRows(supabase, 36),
    loadIpTerms(supabase),
    supabase.from("trend_cards").select("topic_key").gte("updated_at", sixH),
    supabase.from("trend_cards").select("updated_at").like("topic_key", "ai:%").order("updated_at", { ascending: false }).limit(1),
  ]);
  const fresh = new Set(force ? [] : (existing ?? []).map((e) => e.topic_key as string));

  // 1) Haber konuları: politika ve spordan en fazla 6'şar, toplam 24
  const topics = buildTopics(rows, custom, 24);
  const maxHeat = Math.max(1, ...topics.map((t) => t.heat));
  const perCat: Record<string, number> = {};
  const pick = topics.filter((t) => {
    if (fresh.has(t.key)) return false;
    const cap = t.category === "politika" || t.category === "spor" ? 6 : 99;
    perCat[t.category] = (perCat[t.category] ?? 0) + 1;
    return perCat[t.category] <= cap;
  }).slice(0, 24);

  // 2) Araştırma: elle basınca ya da son araştırma 12 saatten eskiyse
  const lastAiAt = lastAi?.[0]?.updated_at ? new Date(lastAi[0].updated_at as string).getTime() : 0;
  const doResearch = force || Date.now() - lastAiAt > 12 * 3600_000;
  const occasions = upcomingEvents(new Date(), 120)
    .filter((e) => e.status === "şimdi" || e.status === "yakında" || e.status === "devam")
    .map((e) => `${e.name} (${e.date.toISOString().slice(0, 10)})`);

  const chunks: (typeof pick)[] = [];
  for (let i = 0; i < pick.length; i += 12) chunks.push(pick.slice(i, i + 12));
  const [newsRes, researchRes] = await Promise.all([
    Promise.allSettled(chunks.map((c) => writeCards(c, custom, new Date().toISOString().slice(0, 10)))),
    doResearch ? researchCards(custom, occasions, new Date().toISOString().slice(0, 10)).then(
      (v) => ({ ok: true as const, v }),
      (e) => ({ ok: false as const, e }),
    ) : Promise.resolve(null),
  ]);

  const now = new Date().toISOString();
  const byKey = new Map(pick.map((t) => [t.key, t]));
  const upserts: Record<string, unknown>[] = [];
  for (const r of newsRes) {
    if (r.status !== "fulfilled") continue;
    for (const c of r.value) {
      const t = byKey.get(c.key)!;
      upserts.push({
        topic_key: c.key,
        title_en: c.title_en.slice(0, 200),
        title_tr: c.title_tr.slice(0, 200),
        summary_tr: c.summary_tr.slice(0, 1500),
        category: c.category,
        sources: t.sources,
        headlines: t.headlines.slice(0, 6),
        trend_score: Math.min(99, Math.round(30 + (69 * t.heat) / maxHeat)),
        pod_score: c.pod_score,
        demand: c.demand,
        ip_risk: c.ip_risk,
        ip_note: c.ip_note.slice(0, 400),
        lifespan: c.lifespan,
        peak_date: /^\d{4}-\d{2}-\d{2}$/.test(c.peak_date) ? c.peak_date : null,
        concepts: c.concepts,
        traffic: t.traffic,
        first_seen: t.firstSeen,
        updated_at: now,
      });
    }
  }
  let researchNote = "";
  if (researchRes && researchRes.ok) {
    for (const c of researchRes.v) {
      upserts.push({
        topic_key: c.key,
        title_en: c.title_en.slice(0, 200),
        title_tr: c.title_tr.slice(0, 200),
        summary_tr: c.summary_tr.slice(0, 1500),
        category: c.category,
        sources: ["Yapay zekâ araştırması", ...new Set(c.evidence.map((e) => e.source))],
        headlines: c.evidence.map((e) => ({ title: e.title, link: e.url, source: e.source, at: now })),
        trend_score: c.trend_score,
        pod_score: c.pod_score,
        demand: c.demand,
        ip_risk: c.ip_risk,
        ip_note: c.ip_note.slice(0, 400),
        lifespan: c.lifespan,
        peak_date: /^\d{4}-\d{2}-\d{2}$/.test(c.peak_date) ? c.peak_date : null,
        concepts: c.concepts,
        traffic: null,
        first_seen: now,
        updated_at: now,
      });
    }
  } else if (researchRes && !researchRes.ok) {
    researchNote = " İnternet araştırması yapılamadı" + (researchRes.e instanceof AiError ? `: ${researchRes.e.message}` : ".");
  }

  if (upserts.length === 0) {
    const firstErr = newsRes.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    if (firstErr) return { ok: false, message: (firstErr.reason instanceof AiError ? firstErr.reason.message : "Kartlar yazılamadı.") + researchNote };
    return { ok: true, message: "Kartlar güncel. Yeni konu gelince tekrar dene." + researchNote, added: 0 };
  }
  // Aynı anahtar iki kez gelirse sonuncusu kalsın
  const uniq = [...new Map(upserts.map((u) => [u.topic_key as string, u])).values()];
  const { error } = await supabase.from("trend_cards").upsert(uniq, { onConflict: "owner_id,topic_key" });
  if (error) return { ok: false, message: "Kartlar kaydedilemedi." };
  revalidatePath("/trendler");
  const nResearch = researchRes && researchRes.ok ? researchRes.v.length : 0;
  return {
    ok: true,
    message: `${uniq.length} trend kartı hazırlandı${nResearch ? ` (${nResearch} tanesi internet araştırmasından)` : ""}.${researchNote}`,
    added: uniq.length,
  };
}

export async function newConcepts(cardId: string, hint: string): Promise<{ ok: boolean; message?: string; concepts?: { en: string; tr: string }[] }> {
  const { supabase } = await requireUser();
  const { data: card } = await supabase.from("trend_cards").select("id, title_en, summary_tr").eq("id", cardId).maybeSingle();
  if (!card) return { ok: false, message: "Kart bulunamadı." };
  const { loadIpTerms } = await import("@/lib/trend-data");
  const { rewriteConcepts } = await import("@/lib/trend-cards");
  const { AiError } = await import("@/lib/openai");
  try {
    const concepts = await rewriteConcepts(card, await loadIpTerms(supabase), hint.slice(0, 500));
    await supabase.from("trend_cards").update({ concepts }).eq("id", cardId);
    return { ok: true, concepts };
  } catch (e) {
    return { ok: false, message: e instanceof AiError ? e.message : "Konsept yazılamadı." };
  }
}

export async function setDesignSaved(id: string, saved: boolean) {
  const { supabase } = await requireUser();
  await supabase.from("designs").update({ saved }).eq("id", id);
  revalidatePath("/trendler");
  revalidatePath("/tasarimlarim");
  revalidatePath("/studyo");
}

/** Trendden üretilen tasarımı Tasarım Stüdyosu'na aktar */
export async function setDesignStudio(id: string, on: boolean) {
  const { supabase } = await requireUser();
  await supabase.from("designs").update({ studio: on }).eq("id", id);
  revalidatePath("/trendler");
  revalidatePath("/studyo");
}

/** Otomasyon: pasif tasarıma dokunulmaz */
export async function setAutoPaused(id: string, paused: boolean) {
  const { supabase } = await requireUser();
  await supabase.from("designs").update({ auto_paused: paused }).eq("id", id);
  revalidatePath("/studyo");
}

/** Listeleme kuyruğu: hazır tasarımı kuyruğa ekle / çıkar */
export async function setDesignQueued(id: string, queued: boolean) {
  const { supabase } = await requireUser();
  await supabase.from("designs").update({ queued_at: queued ? new Date().toISOString() : null }).eq("id", id);
  revalidatePath("/kuyruk");
  revalidatePath("/trendler");
  revalidatePath("/tasarimlarim");
  revalidatePath("/studyo");
}

export async function deleteDesign(id: string) {
  const { supabase } = await requireUser();
  const { data } = await supabase.from("designs").select("storage_path").eq("id", id).maybeSingle();
  if (data?.storage_path) await supabase.storage.from("designs").remove([data.storage_path]);
  await supabase.from("designs").delete().eq("id", id);
  revalidatePath("/trendler");
  revalidatePath("/tasarimlarim");
  revalidatePath("/studyo");
}

/**
 * Tasarımın birebir kopyası (aynı görsel, aynı boyut, aynı renkler): düzenlemeden önce orijinali korumak için.
 * Dosyalar yeni adla kopyalanır; Etsy taslağı, kuyruk, mockup ve renk sürümleri kopyalanmaz (kopya temiz başlar).
 */
export async function duplicateDesign(id: string): Promise<{ ok: boolean; id?: string; message?: string }> {
  const { supabase, user } = await requireUser();
  const { data: d } = await supabase.from("designs").select("*").eq("id", id).maybeSingle();
  if (!d || d.status !== "ok" || !d.storage_path) return { ok: false, message: "Bu tasarım kopyalanamaz (hazır değil)." };
  const {
    id: _i, created_at: _c, updated_at: _u, etsy: _e, queued_at: _q, auto: _a, video: _v, mock_tpls: _m, saved: _s, auto_paused: _p,
    ...rest
  } = d as Record<string, unknown>;
  void [_i, _c, _u, _e, _q, _a, _v, _m, _s, _p];
  // Hazırlık bilgisi: yerleşim gibi ayarlar kalır; orijinalin dosyalarına bağlı kontur/açık-koyu sürüm ve tek seferlik ayar alınmaz
  const pr = { ...((d.prep_report as Record<string, unknown> | null) ?? {}) };
  for (const k of ["dark", "dark_prev", "light", "tpl_override"]) delete pr[k];
  const { data: row, error } = await supabase
    .from("designs")
    .insert({ ...rest, concept: `📄 Kopya — ${String(d.concept ?? "")}`.slice(0, 2000), prep_report: pr, status: "pending", storage_path: null, clean_path: null, print_path: null })
    .select("id")
    .single();
  if (error || !row) return { ok: false, message: "Kopya açılamadı." };
  const copy = async (src: string | null, suffix: string) => {
    if (!src) return null;
    const ext = src.includes(".") ? src.slice(src.lastIndexOf(".")) : ".png";
    const dst = `${user.id}/${row.id}${suffix}${ext}`;
    const { error: ce } = await supabase.storage.from("designs").copy(src, dst);
    return ce ? null : dst;
  };
  const storage_path = await copy(d.storage_path as string, "");
  if (!storage_path) {
    await supabase.from("designs").delete().eq("id", row.id);
    return { ok: false, message: "Görsel kopyalanamadı." };
  }
  const clean_path = await copy(d.clean_path as string | null, "-clean");
  const print_path = await copy(d.print_path as string | null, "-print");
  await supabase
    .from("designs")
    .update({ status: "ok", storage_path, clean_path, print_path, print_status: clean_path || print_path ? d.print_status : "none" })
    .eq("id", row.id);
  revalidatePath("/trendler");
  revalidatePath("/tasarimlarim");
  revalidatePath("/studyo");
  return { ok: true, id: row.id as string };
}

/** "Bugün ne üretmeli": adayları eler, satış verisiyle yapay zekâya sıralatır, kaydeder */
export async function refreshDailyPicks(shopId: string): Promise<{ ok: boolean; message: string }> {
  const { supabase } = await requireUser();
  const { data: shop } = await supabase.from("shops").select("id, name, products").eq("id", shopId).maybeSingle();
  if (!shop) return { ok: false, message: "Mağaza bulunamadı." };
  const { isProduct } = await import("@/lib/products");
  const shopProducts = ((shop.products ?? []) as string[]).filter(isProduct);
  const { data: conn } = await supabase.from("openai_connections").select("owner_id").maybeSingle();
  if (!conn) return { ok: false, message: "OpenAI bağlı değil." };
  const { pickToday } = await import("@/lib/trend-cards");
  const { upcomingEvents } = await import("@/lib/us-calendar");
  const { AiError } = await import("@/lib/openai");

  const since = new Date(Date.now() - 72 * 3600_000).toISOString();
  const { data: cardsAll } = await supabase
    .from("trend_cards")
    .select("id, title_en, title_tr, summary_tr, pod_score, trend_score, demand, lifespan, peak_date, ip_risk, category")
    .gte("updated_at", since)
    .gte("pod_score", 5)
    .neq("lifespan", "cok_kisa")
    .order("pod_score", { ascending: false })
    .limit(40);
  // Zirvesine 21 günden az kalan konular Etsy için geç: öneriye girmez
  const tooLate = new Date(Date.now() + 21 * 86400_000).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const cards = (cardsAll ?? []).filter((c) => !c.peak_date || (c.peak_date as string) >= tooLate).slice(0, 25);
  if (cards.length === 0) return { ok: false, message: "Önerilecek uygun trend yok. Önce kartları güncelle." };

  // Satış özeti (Podbul bağlıysa)
  let sales = "unknown";
  let salesTr = "";
  try {
    const { data: pb } = await supabase.from("podbul_connections").select("owner_id").maybeSingle();
    if (pb) {
      const { getRecentOrders } = await import("@/lib/podbul");
      const { analyzeSales } = await import("@/lib/sales-analysis");
      const s = analyzeSales((await getRecentOrders()).items, 30, Date.now(), shop.name);
      const fmt = (xs: { key: string; now: number }[]) => xs.slice(0, 5).map((x) => `${x.key} (${x.now})`).join(", ");
      sales = `orders: ${s.ordersNow}; product types: ${fmt(s.products)}; colors: ${fmt(s.colors)}; stores: ${fmt(s.stores)}`;
      salesTr = s.ordersNow
        ? `${shop.name} son 30 gün: ${s.ordersNow} sipariş · en çok: ${s.products.slice(0, 2).map((x) => x.key).join(", ")} · renk: ${s.colors.slice(0, 3).map((x) => x.key).join(", ")}`
        : `${shop.name}: son 30 günde Podbul siparişi yok`;
    }
  } catch {
    sales = "unknown";
  }
  const occasions = upcomingEvents(new Date(), 120)
    .filter((e) => e.status !== "erken")
    .map((e) => `${e.name} ${e.date.toISOString().slice(0, 10)} (design by ${e.designBy.toISOString().slice(0, 10)})`)
    .join("; ");

  try {
    const picks = await pickToday(cards, sales, occasions, { name: shop.name, products: shopProducts }, today);
    if (picks.length === 0) return { ok: false, message: "Öneri çıkmadı, tekrar dene." };
    const { error } = await supabase
      .from("daily_picks")
      .upsert({ shop_id: shop.id, items: picks, context: { sales: salesTr }, created_at: new Date().toISOString() }, { onConflict: "owner_id,shop_id" });
    if (error) return { ok: false, message: "Öneriler kaydedilemedi." };
    revalidatePath("/trendler");
    return { ok: true, message: `Bugün için ${picks.length} öneri hazır.` };
  } catch (e) {
    return { ok: false, message: e instanceof AiError ? e.message : "Öneriler hazırlanamadı." };
  }
}


/** Mağazanın sattığı ürün tipleri (trend önerileri ve Tasarım üret buna göre çalışır) */
export async function saveShopProducts(shopId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const { isProduct } = await import("@/lib/products");
  const products = formData.getAll("products").map(String).filter(isProduct);
  if (products.length === 0) return { error: "En az bir ürün seç." };
  const { error } = await supabase.from("shops").update({ products }).eq("id", shopId);
  if (error) return { error: "Kaydedilemedi." };
  revalidatePath("/magazalar");
  revalidatePath("/trendler");
  return { error: null, ok: true };
}

// ───────── Drive'a yazma (OAuth) ─────────

export async function saveDriveOAuthClient(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const clientId = String(formData.get("client_id") ?? "").trim();
  const secret = String(formData.get("client_secret") ?? "").trim();
  if (!/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(clientId))
    return { error: "İstemci kimliği ...apps.googleusercontent.com ile bitmeli." };
  if (secret.length < 10) return { error: "İstemci gizli anahtarı eksik." };
  const { error } = await supabase.rpc("drive_oauth_save_client", { p_client_id: clientId, p_client_secret: secret });
  if (error) return { error: "Kaydedilemedi. Bilgileri kontrol et." };
  revalidatePath("/ayarlar");
  return { error: null, ok: true };
}

// ───────── Etsy API (taslak ilan) ─────────

export async function saveEtsyApp(_prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  const keystring = String(formData.get("keystring") ?? "").trim().toLowerCase();
  const secret = String(formData.get("secret") ?? "").trim();
  if (!/^[a-z0-9]{20,40}$/.test(keystring)) return { error: "Keystring Developer Portal'daki gibi olmalı (harf ve rakam)." };
  if (secret.length < 6) return { error: "Shared Secret eksik." };
  const { error } = await supabase.rpc("etsy_oauth_save_app", { p_keystring: keystring, p_secret: secret });
  if (error) return { error: "Kaydedilemedi. Bilgileri kontrol et." };
  revalidatePath("/ayarlar");
  return { error: null, ok: true };
}

export async function deleteEtsyOAuth() {
  const { supabase } = await requireUser();
  await supabase.rpc("etsy_oauth_delete");
  revalidatePath("/ayarlar");
}

export async function deleteDriveOAuth() {
  const { supabase } = await requireUser();
  await supabase.rpc("drive_oauth_delete");
  revalidatePath("/ayarlar");
}

/** Güncel POD trend akışını şimdi baştan yazar (kullanıcının kendi OpenAI anahtarıyla) */
export async function refreshPodFeed(): Promise<CardsResult> {
  const { supabase } = await requireUser();
  const { data: conn } = await supabase.from("openai_connections").select("owner_id").maybeSingle();
  if (!conn) return { ok: false, message: "OpenAI bağlı değil. Ayarlar'dan API anahtarını gir." };
  const { loadTrendRows, loadIpTerms } = await import("@/lib/trend-data");
  const { gatherSignals, writePodFeed, feedRow } = await import("@/lib/pod-feed");
  const [rows, custom] = await Promise.all([loadTrendRows(supabase, 36), loadIpTerms(supabase)]);
  const sig = await gatherSignals(rows);
  let cards;
  try {
    cards = await writePodFeed(sig, custom, new Date().toISOString().slice(0, 10));
  } catch (e) {
    return { ok: false, message: "Akış yazılamadı: " + (e instanceof Error ? e.message : String(e)).slice(0, 200) };
  }
  if (!cards.length) return { ok: false, message: "Yapay zekâ kart döndürmedi, biraz sonra tekrar dene." };
  const now = new Date().toISOString();
  const { error } = await supabase.from("trend_cards").upsert(
    cards.map((c) => ({ ...feedRow(c), owner_id: conn.owner_id, feed_at: now, first_seen: now, updated_at: now })),
    { onConflict: "owner_id,topic_key" },
  );
  if (error) return { ok: false, message: "Kaydedilemedi: " + error.message };
  revalidatePath("/trendler");
  return { ok: true, message: `${cards.length} güncel trend yazıldı.`, added: cards.length };
}

/** Tasarımın tişörtteki yerleşimi: büyük (ön yüz), orta (minimalist, göğüs ortası), cep (sol göğüs) */
export async function setDesignPlacement(id: string, placement: string): Promise<{ ok: boolean }> {
  const { supabase } = await requireUser();
  if (!["buyuk", "orta", "cep", "metin"].includes(placement)) return { ok: false };
  const { data: d } = await supabase.from("designs").select("prep_report").eq("id", id).maybeSingle();
  if (!d) return { ok: false };
  const { error } = await supabase
    .from("designs")
    .update({ prep_report: { ...((d.prep_report as object) ?? {}), placement } })
    .eq("id", id);
  return { ok: !error };
}

/** Toplu sil (Tasarım Stüdyosu toplu seçim): kayıt + depodaki dosyaları */
export async function deleteDesigns(ids: string[]): Promise<{ ok: boolean; n: number }> {
  const { supabase } = await requireUser();
  const list = [...new Set(ids.map(String))].slice(0, 500);
  if (!list.length) return { ok: true, n: 0 };
  const { data } = await supabase.from("designs").select("id, storage_path, clean_path, print_path").in("id", list);
  const files = (data ?? []).flatMap((r) => [r.storage_path, r.clean_path, r.print_path]).filter((x): x is string => !!x);
  for (let i = 0; i < files.length; i += 100) await supabase.storage.from("designs").remove(files.slice(i, i + 100));
  const { error } = await supabase.from("designs").delete().in("id", (data ?? []).map((r) => r.id as string));
  revalidatePath("/trendler");
  revalidatePath("/tasarimlarim");
  revalidatePath("/studyo");
  return { ok: !error, n: error ? 0 : (data ?? []).length };
}

/** Toplu sakla / saklamadan çıkar */
export async function setDesignsSaved(ids: string[], saved: boolean): Promise<{ ok: boolean }> {
  const { supabase } = await requireUser();
  const list = [...new Set(ids.map(String))].slice(0, 500);
  const { error } = list.length ? await supabase.from("designs").update({ saved }).in("id", list) : { error: null };
  revalidatePath("/trendler");
  revalidatePath("/studyo");
  return { ok: !error };
}

/** "Mockup seç": bu tasarıma özel, tek seferlik şablon ayarları (üretim bitince kendiliğinden silinir; şablona yazılmaz) */
export async function setMockOverride(id: string, ov: Record<string, { place: string; quads: number[][][]; stretch: boolean[]; text?: string; vintage?: boolean; opacity?: number; print?: string; strength?: number; outline?: string }> | null): Promise<{ ok: boolean }> {
  const { supabase } = await requireUser();
  const { data: d } = await supabase.from("designs").select("prep_report").eq("id", id).maybeSingle();
  if (!d) return { ok: false };
  const pr = { ...((d.prep_report as Record<string, unknown>) ?? {}) };
  const clean: Record<string, { place: string; quads: number[][][]; stretch: boolean[]; text?: string; vintage?: boolean; opacity?: number; print?: string; strength?: number; outline?: string }> = {};
  for (const [k, v] of Object.entries(ov ?? {})) {
    if (!v || !["buyuk", "orta", "cep", "metin"].includes(v.place) || !Array.isArray(v.quads)) continue;
    const quads = v.quads.map((q) => (Array.isArray(q) && q.length === 4 && q.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)) ? q.map(([x, y]) => [Math.round(x), Math.round(y)]) : []));
    clean[k] = { place: v.place, quads, stretch: (v.stretch ?? []).map(Boolean), ...(["krem", "beyaz", "siyah"].includes(String(v.text)) ? { text: String(v.text) } : {}), ...(v.vintage ? { vintage: true } : {}), ...(["vintage", "dtg2", "dtg3", "dtg4"].includes(String(v.print)) ? { print: String(v.print) } : {}), ...(typeof v.opacity === "number" && Number.isFinite(v.opacity) ? { opacity: Math.min(1, Math.max(0.3, v.opacity)) } : {}), ...(typeof v.strength === "number" && Number.isFinite(v.strength) ? { strength: Math.min(1.5, Math.max(0.1, v.strength)) } : {}), ...(["ince", "orta", "kalin"].includes(String(v.outline)) ? { outline: String(v.outline) } : {}) };
  }
  if (Object.keys(clean).length) pr.tpl_override = clean;
  else delete pr.tpl_override;
  const { error } = await supabase.from("designs").update({ prep_report: pr }).eq("id", id);
  return { ok: !error };
}

/** Ayarlar merkezi: sadece verilen bölüm(ler) güncellenir, diğerleri olduğu gibi kalır */
export async function saveAppSettings(patch: Partial<import("@/lib/app-settings").AppSettings>): Promise<{ ok: boolean; error?: string }> {
  const { supabase, user } = await requireUser();
  const { normalizeSettings } = await import("@/lib/app-settings");
  const { data: row } = await supabase.from("app_settings").select("data").eq("owner_id", user.id).maybeSingle();
  const cur = normalizeSettings(row?.data);
  const next = normalizeSettings({ ...cur, ...patch });
  // e-posta ve klasör adlarını temizle
  next.profiles = next.profiles
    .map((p) => ({ id: p.id, label: String(p.label ?? "").trim().slice(0, 60), dir: String(p.dir ?? "").trim().slice(0, 80), email: String(p.email ?? "").trim().toLowerCase().slice(0, 120) }))
    .filter((p) => p.dir || p.email || p.label);
  next.mails = [...new Map(next.mails.map((m) => [m.email.trim().toLowerCase(), { email: m.email.trim().toLowerCase(), note: String(m.note ?? "").slice(0, 80) }])).values()].filter((m) => /.+@.+\..+/.test(m.email));
  const { error } = await supabase.from("app_settings").upsert({ owner_id: user.id, data: next, updated_at: new Date().toISOString() });
  revalidatePath("/ayarlar");
  return error ? { ok: false, error: "Kaydedilemedi." } : { ok: true };
}

/** Telegram botu: anahtar şifreli kasaya, sohbet numarası açık */
export async function saveTelegram(_: unknown, form: FormData): Promise<{ ok: boolean; message: string }> {
  const { supabase } = await requireUser();
  const token = String(form.get("token") ?? "").trim();
  const chat = String(form.get("chat") ?? "").trim();
  if (token && !/^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(token)) return { ok: false, message: "Bot anahtarı biçimi yanlış (ör. 123456789:AA...)." };
  if (chat && !/^-?\d{3,}$/.test(chat)) return { ok: false, message: "Sohbet numarası sadece rakam olmalı (grup için başında - olabilir)." };
  const { error } = await supabase.rpc("telegram_save", { p_token: token, p_chat: chat });
  revalidatePath("/ayarlar");
  return error ? { ok: false, message: error.message.includes("Önce") ? "Önce bot anahtarını gir." : "Kaydedilemedi." } : { ok: true, message: "Kaydedildi." };
}

export async function deleteTelegram() {
  const { supabase } = await requireUser();
  await supabase.rpc("telegram_delete");
  revalidatePath("/ayarlar");
}

/** Bağlantı testi: bot anahtarı geçerli mi, sohbet numarasına mesaj gidiyor mu */
export async function testTelegram(): Promise<{ ok: boolean; message: string }> {
  const { supabase } = await requireUser();
  const [{ data: token }, { data: conn }] = await Promise.all([
    supabase.rpc("telegram_get_token"),
    supabase.from("telegram_connections").select("chat_id").maybeSingle(),
  ]);
  if (!token) return { ok: false, message: "Bot anahtarı kayıtlı değil." };
  const base = `https://api.telegram.org/bot${token as string}`;
  const me = (await fetch(`${base}/getMe`, { cache: "no-store", signal: AbortSignal.timeout(10000) }).then((r) => r.json()).catch(() => null)) as { ok?: boolean; result?: { username?: string } } | null;
  if (!me?.ok) return { ok: false, message: "Telegram bu bot anahtarını kabul etmedi." };
  if (!conn?.chat_id) return { ok: true, message: `Bot çalışıyor (@${me.result?.username ?? "?"}). Mesaj gelmesi için sohbet numarasını da gir.` };
  const sent = (await fetch(`${base}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: conn.chat_id, text: "✅ POD Panel bağlantı testi: bot çalışıyor." }),
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  }).then((r) => r.json()).catch(() => null)) as { ok?: boolean; description?: string } | null;
  return sent?.ok
    ? { ok: true, message: `Bot çalışıyor (@${me.result?.username ?? "?"}), test mesajı gönderildi.` }
    : { ok: false, message: "Bot çalışıyor ama sohbete mesaj gidemedi: önce Telegram'da bota /start yaz, sohbet numarasını kontrol et." };
}

export type ConnTest = { id: string; label: string; ok: boolean | null; message: string };

/** Ayarlar → "Hepsini test et": her bağlantıyı sadece OKUYARAK dener; hiçbir şeyi değiştirmez, para harcamaz */
export async function testConnections(): Promise<ConnTest[]> {
  const { supabase } = await requireUser();
  const err = (e: unknown) => (e instanceof Error ? e.message : "Bilinmeyen hata").slice(0, 200);
  const within = <T,>(p: Promise<T>, ms = 20000) =>
    Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("Cevap gelmedi (zaman aşımı).")), ms))]);

  const etsy = async (): Promise<ConnTest> => {
    const base = { id: "etsy", label: "Etsy" };
    try {
      const { etsyCreds, etsyFetch } = await import("@/lib/etsy");
      const c = await etsyCreds();
      if (!c.shop_id) return { ...base, ok: false, message: "Bağlı ama mağaza bulunamadı; Etsy'yi yeniden bağla." };
      const s = await within(etsyFetch<{ shop_name?: string; listing_active_count?: number }>(`/shops/${c.shop_id}`));
      return { ...base, ok: true, message: `${s.shop_name ?? "Mağaza"} okundu · ${s.listing_active_count ?? "?"} aktif ilan` };
    } catch (e) {
      return { ...base, ok: false, message: err(e) };
    }
  };
  const podbul = async (): Promise<ConnTest> => {
    const base = { id: "podbul", label: "Podbul" };
    try {
      const { getWalletBalance } = await import("@/lib/podbul");
      const b = await within(getWalletBalance());
      return { ...base, ok: true, message: `Giriş tamam · bakiye $${b.toFixed(2)}` };
    } catch (e) {
      return { ...base, ok: false, message: err(e) };
    }
  };
  const driveRead = async (): Promise<ConnTest> => {
    const base = { id: "drive", label: "Google Drive (okuma)" };
    try {
      const { checkDriveRead } = await import("@/lib/drive");
      const who = await within(checkDriveRead());
      return { ...base, ok: true, message: `Okuma çalışıyor${who ? ` · ${who}` : ""}` };
    } catch (e) {
      return { ...base, ok: false, message: err(e) };
    }
  };
  const driveWrite = async (): Promise<ConnTest> => {
    const base = { id: "drivew", label: "Google Drive (yazma)" };
    try {
      const { data: dw } = await supabase.from("drive_oauth").select("connected_at, root_folder_id").maybeSingle();
      if (!dw?.connected_at) return { ...base, ok: null, message: "Kurulmamış." };
      const { accessToken } = await import("@/lib/drive-oauth");
      const t = await within(accessToken());
      if (dw.root_folder_id) {
        const r = await within(fetch(`https://www.googleapis.com/drive/v3/files/${dw.root_folder_id}?fields=name&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${t}` }, cache: "no-store" }));
        if (!r.ok) return { ...base, ok: false, message: `İzin var ama kayıt klasörüne ulaşılamadı (${r.status}).` };
        const j = (await r.json()) as { name?: string };
        return { ...base, ok: true, message: `Yazma izni geçerli · klasör: ${j.name ?? "?"}` };
      }
      return { ...base, ok: true, message: "Yazma izni geçerli." };
    } catch (e) {
      return { ...base, ok: false, message: err(e) };
    }
  };
  const openai = async (): Promise<ConnTest> => {
    const base = { id: "openai", label: "OpenAI" };
    try {
      const { checkOpenAi } = await import("@/lib/openai");
      await within(checkOpenAi());
      return { ...base, ok: true, message: "Anahtar geçerli (görsel üretilmedi, ücret yok)." };
    } catch (e) {
      return { ...base, ok: false, message: err(e) };
    }
  };
  const telegram = async (): Promise<ConnTest> => {
    const base = { id: "telegram", label: "Telegram" };
    try {
      const { data: token } = await supabase.rpc("telegram_get_token");
      if (!token) return { ...base, ok: null, message: "Kurulmamış." };
      const me = (await within(fetch(`https://api.telegram.org/bot${token as string}/getMe`, { cache: "no-store" }).then((r) => r.json()))) as { ok?: boolean; result?: { username?: string } };
      return me?.ok ? { ...base, ok: true, message: `Bot çalışıyor · @${me.result?.username ?? "?"}` } : { ...base, ok: false, message: "Telegram bot anahtarını kabul etmedi." };
    } catch (e) {
      return { ...base, ok: false, message: err(e) };
    }
  };
  return Promise.all([etsy(), podbul(), driveRead(), driveWrite(), openai(), telegram()]);
}

// ───────── eRank hesapları ─────────

/** Kelime havuzu araması elle başlatılır/durdurulur (Ercan, 2 Oca 2027) */
export async function setPoolOn(on: boolean) {
  const { supabase } = await requireUser();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return { ok: false as const, error: "Giriş yok." };
  const { error } = await supabase.from("ai_prefs").upsert({ owner_id: u.user.id, pool_on: on, updated_at: new Date().toISOString() });
  if (error) return { ok: false as const, error: error.message };
  revalidatePath("/", "layout");
  return { ok: true as const };
}

export async function setErankHelp(on: boolean) {
  const { supabase } = await requireUser();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return { ok: false as const, error: "Giriş yok." };
  const { error } = await supabase.from("ai_prefs").upsert({ owner_id: u.user.id, erank_help: on, updated_at: new Date().toISOString() });
  if (error) return { ok: false as const, error: error.message };
  revalidatePath("/ayarlar");
  return { ok: true as const };
}
