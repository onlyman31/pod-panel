"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isProduct } from "@/lib/products";

const KINDS = ["katli", "model", "duz"] as const;

async function sb() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Giriş yapılmamış.");
  return { supabase, uid: data.user.id };
}

/** Tarayıcı dosyayı depoya yükledikten sonra şablon kaydını açar (Mockup Studio ayarıyla) */
export async function addTemplate(input: { product: string; name: string; storagePath: string; cfg: unknown }) {
  const { supabase, uid } = await sb();
  if (!isProduct(input.product)) return { error: "Geçersiz ürün." };
  if (!input.storagePath.startsWith(uid + "/templates/")) return { error: "Geçersiz dosya yolu." };
  const cfg = input.cfg as { areas?: { folded?: boolean }[] } | null;
  if (!cfg || !Array.isArray(cfg.areas) || !cfg.areas.length) return { error: `${input.name}: Mockup Studio ayarı yok (önce Mockup Studio'da baskı alanını kaydet).` };
  const kind = cfg.areas[0]?.folded ? "katli" : "model";
  const { error } = await supabase
    .from("mockup_templates")
    .upsert(
      { product: input.product, name: input.name.slice(0, 120), storage_path: input.storagePath, cfg, kind },
      { onConflict: "owner_id,product,name" },
    );
  if (error) return { error: `${input.name}: kaydedilemedi.` };
  revalidatePath("/mockuplar");
  return { error: null };
}

export async function updateTemplate(id: string, patch: { color?: string; kind?: string; enabled?: boolean; sort?: number }) {
  const { supabase } = await sb();
  const p: Record<string, unknown> = {};
  if (typeof patch.color === "string") p.color = patch.color.trim().slice(0, 40);
  if (typeof patch.kind === "string" && (KINDS as readonly string[]).includes(patch.kind)) p.kind = patch.kind;
  if (typeof patch.enabled === "boolean") p.enabled = patch.enabled;
  if (typeof patch.sort === "number" && Number.isFinite(patch.sort)) p.sort = Math.max(0, Math.min(999, Math.round(patch.sort)));
  await supabase.from("mockup_templates").update(p).eq("id", id);
  revalidatePath("/mockuplar");
}

export async function deleteTemplate(id: string) {
  const { supabase } = await sb();
  const { data } = await supabase.from("mockup_templates").select("storage_path").eq("id", id).maybeSingle();
  if (data?.storage_path) await supabase.storage.from("mockups").remove([data.storage_path as string]);
  await supabase.from("mockup_templates").delete().eq("id", id);
  revalidatePath("/mockuplar");
}
