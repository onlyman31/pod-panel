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
  if (!keywords) return { error: "En az bir anahtar kelime yaz (örn. blue jean, m)." };
  if (!alias) return { error: "Podbul'daki eşleme (alias) adını yaz." };
  if (keywords.length > 300 || alias.length > 200) return { error: "Metin çok uzun." };

  const { error } = await supabase.from("mapping_aliases").insert({ store, keywords, alias, note });
  if (error) return { error: "Kaydedilemedi. Tekrar dene." };
  revalidatePath("/eslemeler");
  revalidatePath("/siparisler");
  return { error: null, ok: true };
}

export async function deleteAlias(id: string) {
  const { supabase } = await requireUser();
  await supabase.from("mapping_aliases").delete().eq("id", id);
  revalidatePath("/eslemeler");
  revalidatePath("/siparisler");
}
