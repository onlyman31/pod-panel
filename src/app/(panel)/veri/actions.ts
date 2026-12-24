"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

/** Hatırlatmadaki işi "yapıldı" olarak işaretler (Telegram'daki düğmeyle aynı kayıt) */
export async function markDone(kind: "gunluk" | "haftalik", day: string, done: boolean) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false };
  const supabase = await createClient();
  if (done) await supabase.from("reminder_done").upsert({ kind, day, done_at: new Date().toISOString() }, { onConflict: "owner_id,day,kind" });
  else await supabase.from("reminder_done").delete().eq("kind", kind).eq("day", day);
  revalidatePath("/veri");
  return { ok: true };
}

/** Telegram hatırlatmalarını açar: "Yapıldı" düğmesinin adresini Telegram'a bildirir ve hemen bir deneme gönderir */
export async function enableReminders(): Promise<{ ok: boolean; message: string }> {
  const supabase = await createClient();
  const [{ data: token }, { data: secret, error: e1 }] = await Promise.all([supabase.rpc("telegram_get_token"), supabase.rpc("tg_hook_set")]);
  if (!token) return { ok: false, message: "Telegram botu bağlı değil (Ayarlar → Telegram)." };
  if (e1 || !secret) return { ok: false, message: "Hatırlatma kurulamadı (veritabanı güncellemesi eksik olabilir)." };
  const r = (await fetch(`https://api.telegram.org/bot${token as string}/setWebhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: "https://pod-panel.vercel.app/api/telegram/webhook", secret_token: secret, allowed_updates: ["callback_query"] }),
  })
    .then((x) => x.json())
    .catch(() => null)) as { ok?: boolean } | null;
  if (!r?.ok) return { ok: false, message: "Telegram düğme adresini kabul etmedi." };
  const { data: n } = await supabase.rpc("hatirlat_test");
  return { ok: true, message: n ? `Açıldı. Şu an bekleyen ${n} hatırlatma Telegram'a gönderildi.` : "Açıldı. Şu an bekleyen bir iş yok; her sabah 10:00 ve akşam 20:00 bakılacak." };
}

/** Reklam satırını senin seçtiğin ilana bağlar (başlığı birden fazla ilana uyan satırlar için) */
export async function setAdListing(adId: number, listingId: number) {
  const supabase = await createClient();
  if (!Number.isFinite(listingId) || listingId <= 0) return { ok: false, error: "İlan numarası geçersiz." };
  const { data: l } = await supabase.from("shop_listings").select("listing_id").eq("listing_id", listingId).maybeSingle();
  if (!l) return { ok: false, error: "Bu numarada bir ilan panelde yok. Numarayı kontrol et." };
  const { error } = await supabase.from("ad_listings").update({ listing_id: listingId }).eq("id", adId).is("listing_id", null);
  revalidatePath("/veri");
  revalidatePath("/finans");
  return { ok: !error, error: error ? "Kaydedilemedi." : undefined };
}
