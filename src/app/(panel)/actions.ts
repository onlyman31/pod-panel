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
