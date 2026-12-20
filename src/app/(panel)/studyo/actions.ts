"use server";

import { revalidatePath } from "next/cache";
import { createClient, getAuth } from "@/lib/supabase/server";
import { isProduct } from "@/lib/products";

/** Tarayıcıdan depoya yüklenen referansı kaydeder */
export async function addRef(input: { storagePath: string; product: string; shopId: string | null; sourceUrl?: string | null }) {
  const me = await getAuth();
  if (!me) return { error: "Giriş yapılmamış.", id: null };
  if (!input.storagePath.startsWith(me.id + "/refs/")) return { error: "Geçersiz dosya.", id: null };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("design_refs")
    .insert({ storage_path: input.storagePath, product_type: isProduct(input.product) ? input.product : "tshirt", shop_id: input.shopId || null, source_url: input.sourceUrl ?? null })
    .select("id")
    .single();
  if (error || !data) return { error: "Kaydedilemedi.", id: null };
  revalidatePath("/studyo");
  return { error: null, id: data.id as string };
}

/** Görsel adresinden referans ekler (sunucu indirir) */
export async function addRefFromUrl(input: { url: string; product: string; shopId: string | null }) {
  const me = await getAuth();
  if (!me) return { error: "Giriş yapılmamış.", id: null };
  let u: URL;
  try {
    u = new URL(input.url.trim());
    if (!/^https?:$/.test(u.protocol)) throw new Error();
  } catch {
    return { error: "Geçerli bir görsel adresi değil.", id: null };
  }
  const res = await fetch(u, { signal: AbortSignal.timeout(20000), headers: { "User-Agent": "Mozilla/5.0" } }).catch(() => null);
  const type = res?.headers.get("content-type") ?? "";
  if (!res?.ok || !type.startsWith("image/")) return { error: "Bu adresten görsel indirilemedi. Görsele sağ tıklayıp 'Resim adresini kopyala' ile alınan adresi yapıştır ya da ekran görüntüsünü Ctrl+V ile yapıştır.", id: null };
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 20 * 1024 * 1024) return { error: "Görsel 20 MB'tan büyük.", id: null };
  const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
  const supabase = await createClient();
  const path = `${me.id}/refs/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from("designs").upload(path, buf, { contentType: type, upsert: false });
  if (up.error) return { error: "Depoya yüklenemedi.", id: null };
  return addRef({ storagePath: path, product: input.product, shopId: input.shopId, sourceUrl: u.toString() });
}

export async function archiveRef(id: string) {
  const supabase = await createClient();
  await supabase.from("design_refs").update({ archived: true }).eq("id", id);
  revalidatePath("/studyo");
}

/** Referansı tamamen siler (görsel dosyası dahil). Ondan üretilmiş tasarımlar silinmez, Tasarımlarım'da kalır. */
export async function deleteRef(id: string) {
  const supabase = await createClient();
  const { data: r } = await supabase.from("design_refs").select("storage_path").eq("id", id).maybeSingle();
  if (!r) return { error: "Referans bulunamadı." };
  if (r.storage_path) await supabase.storage.from("designs").remove([r.storage_path as string]);
  const { error } = await supabase.from("design_refs").delete().eq("id", id);
  revalidatePath("/studyo");
  revalidatePath("/tasarimlarim");
  return { error: error?.message };
}
