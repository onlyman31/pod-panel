"use server";

import { createClient } from "@/lib/supabase/server";

export type MsgKind = "alindi" | "kargo" | "teslim";

/** Mesaj gönderildi işaretini aç/kapat (sadece panelin kendi kaydı; Etsy'ye bir şey gitmez) */
export async function toggleOrderMessage(orderId: string, kind: MsgKind, sent: boolean): Promise<{ ok: boolean; error?: string }> {
  if (!["alindi", "kargo", "teslim"].includes(kind) || !orderId) return { ok: false, error: "Geçersiz." };
  const supabase = await createClient();
  const { error } = sent
    ? await supabase.from("order_messages").upsert({ order_id: orderId, kind }, { onConflict: "owner_id,order_id,kind", ignoreDuplicates: true })
    : await supabase.from("order_messages").delete().eq("order_id", orderId).eq("kind", kind);
  return error ? { ok: false, error: "Kaydedilemedi." } : { ok: true };
}
