import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { loadIpTerms } from "@/lib/trend-data";
import { isBlocked } from "@/lib/seo";

export const maxDuration = 60;

/** Metin tasarım: tarayıcıda çizilen şeffaf PNG'yi tasarım olarak kaydeder (Oluşturulan tasarımlar'a düşer). Yapay zekâ kullanmaz. */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("png");
  const text = String(form?.get("text") ?? "").trim().slice(0, 500);
  const style = String(form?.get("style") ?? "").slice(0, 120);
  const shopId = String(form?.get("shopId") ?? "") || null;
  // Custom: müşterinin kendi yazısıyla basılan, kişiselleştirmeli ilan (SEO "kişiye özel" görür, taslakta kişiselleştirme kutusu açılır)
  const isCustom = form?.get("custom") === "1";
  if (!(file instanceof File) || !text) return NextResponse.json({ ok: false, error: "Görsel ya da metin eksik." });
  if (file.size > 15_000_000) return NextResponse.json({ ok: false, error: "Görsel çok büyük." });
  // telif / marka kontrolü: yasaklı kelime içeren metin kaydedilmez
  if (isBlocked(text, await loadIpTerms(supabase))) return NextResponse.json({ ok: false, error: "Metinde marka / telif riski olan bir kelime var; kaydedilmedi." });
  const { data: row, error } = await supabase
    .from("designs")
    .insert({ shop_id: shopId, group_title: isCustom ? "Custom metin" : "Metin tasarım", product_type: "tshirt", concept: isCustom ? `Kişiye özel metin tasarım (custom text, personalized): müşterinin yazısı, örnek "${text}" · ${style}` : `Metin tasarım: "${text}" · ${style}`, prompt: `text-design: ${style}`, quality: "high", prep_report: { placement: "buyuk", text_design: { text, style, custom: isCustom } }, width: 1536, height: 1920, status: "pending", studio: true })
    .select("id")
    .single();
  if (error || !row) return NextResponse.json({ ok: false, error: "Kayıt açılamadı." });
  const path = `${u.user.id}/${row.id}.png`;
  const up = await supabase.storage.from("designs").upload(path, Buffer.from(await file.arrayBuffer()), { contentType: "image/png", upsert: false });
  if (up.error) {
    await supabase.from("designs").update({ status: "error", error: "Depoya yüklenemedi." }).eq("id", row.id);
    return NextResponse.json({ ok: false, error: "Depoya yüklenemedi." });
  }
  await supabase.from("designs").update({ status: "ok", storage_path: path, model: "metin" }).eq("id", row.id);
  return NextResponse.json({ ok: true, id: row.id });
}
