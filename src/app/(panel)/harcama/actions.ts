"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function setImageSource(src: "api" | "chatgpt") {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return { ok: false as const, error: "Giriş yok." };
  const { error } = await supabase.from("ai_prefs").upsert({ owner_id: u.user.id, image_source: src, updated_at: new Date().toISOString() });
  if (error) return { ok: false as const, error: error.message };
  revalidatePath("/harcama");
  return { ok: true as const };
}
