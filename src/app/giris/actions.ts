"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type LoginState = { error: string | null };

export async function signIn(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "E-posta ve şifreyi yaz." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    // Gerçek sebebi göster: şifre mi yanlış, yoksa bağlantı/ayar sorunu mu
    if (error.code === "invalid_credentials") return { error: "E-posta ya da şifre hatalı. Şifreni hatırlamıyorsan aşağıdan \"Şifremi unuttum\"a bas." };
    if (error.code === "email_not_confirmed") return { error: "E-posta adresi onaylanmamış." };
    return { error: `Giriş yapılamadı: ${error.message}` };
  }

  redirect("/magazalar");
}

export type ResetState = { error: string | null; sent: boolean };

/** Şifre sıfırlama bağlantısını e-postaya gönderir (hesap var mı yok mu söylemez) */
export async function sendReset(_prev: ResetState, formData: FormData): Promise<ResetState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "E-posta adresini yaz.", sent: false };
  const { headers } = await import("next/headers");
  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${origin}/giris/dogrula` });
  if (error && error.code !== "user_not_found") return { error: `Gönderilemedi: ${error.message}`, sent: false };
  return { error: null, sent: true };
}

export type NewPassState = { error: string | null };

/** Bağlantıdan gelen kişinin yeni şifresini kaydeder */
export async function setNewPassword(_prev: NewPassState, formData: FormData): Promise<NewPassState> {
  const p1 = String(formData.get("password") ?? "");
  const p2 = String(formData.get("password2") ?? "");
  if (p1.length < 8) return { error: "Şifre en az 8 karakter olmalı." };
  if (p1 !== p2) return { error: "İki şifre aynı değil." };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: p1 });
  if (error) return { error: `Kaydedilemedi: ${error.message}. Bağlantının süresi dolduysa yeniden "Şifremi unuttum" de.` };
  redirect("/magazalar");
}
