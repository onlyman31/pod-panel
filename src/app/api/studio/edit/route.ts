import { NextResponse, type NextRequest } from "next/server";
import { createClient, getAuth } from "@/lib/supabase/server";
import { loadIpTerms } from "@/lib/trend-data";
import { AiError, editImage } from "@/lib/openai";
import { PRODUCTS, isProduct, type ProductType } from "@/lib/products";
import { editPrompt } from "@/lib/studio";
import { darkShirtVersion, lightShirtVersion } from "@/lib/print-prep";

export const maxDuration = 300;

/** Tasarımı düzenler (talimatla) ya da koyu tişört sürümünü yapar; sonuç yeni bir tasarım olur */
export async function POST(req: NextRequest) {
  const me = await getAuth();
  if (!me) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const supabase = await createClient();
  const body = (await req.json().catch(() => null)) as { designId?: string; instruction?: string; mode?: "edit" | "dark" } | null;
  const mode = body?.mode === "dark" ? "dark" : "edit";
  const instruction = String(body?.instruction ?? "").trim().slice(0, 600);
  if (mode === "edit" && instruction.length < 3) return NextResponse.json({ ok: false, error: "Ne değişsin? Kısaca yaz." });

  const { data: d } = await supabase
    .from("designs")
    .select("id, card_id, shop_id, group_title, product_type, concept, quality, width, height, storage_path, clean_path, status, ref_id, dark_of")
    .eq("id", String(body?.designId ?? ""))
    .maybeSingle();
  if (!d || d.status !== "ok" || !d.storage_path) return NextResponse.json({ ok: false, error: "Tasarım bulunamadı." });
  if (mode === "dark" && d.dark_of) return NextResponse.json({ ok: false, error: "Bu zaten bir koyu sürüm." });

  const product: ProductType = isProduct(d.product_type as string) ? (d.product_type as ProductType) : "tshirt";
  const p = PRODUCTS[product];
  const custom = await loadIpTerms(supabase);
  const prompt = editPrompt(instruction, product, custom);

  // Koyu sürüm: yapay zekâ ile yeniden çizilmez. Tasarım birebir aynı kalır; sadece koyu tişörtte kaybolacak
  // siyah/koyu yazı ve çizgiler açık renge çevrilir (fotoğraf ve renkli kısımlara dokunulmaz).
  if (mode === "dark") {
    const { data: f0 } = await supabase.storage.from("designs").download(d.storage_path as string);
    if (!f0) return NextResponse.json({ ok: false, error: "Tasarım dosyası okunamadı." });
    const src0 = Buffer.from(await f0.arrayBuffer());
    // Hangi tarafta kaybolan yazı var? Siyah yazı → koyu tişört sürümü; beyaz yazı → açık tişört sürümü
    let side: "dark" | "light" = "dark";
    let dv = await darkShirtVersion(src0);
    if (!dv.recolored) {
      dv = await lightShirtVersion(src0);
      side = "light";
    }
    if (!dv.recolored)
      return NextResponse.json({
        ok: false,
        error: "Bu tasarımda ne koyu ne açık tişörtte kaybolacak yazı/çizgi var; her renkte olduğu gibi kullanılır.",
      });
    if (side === "dark") await supabase.from("designs").update({ dark_of: null }).eq("dark_of", d.id);
    else await supabase.from("designs").delete().eq("parent_id", d.id).eq("variant", "light");
    const { data: drow, error: derr } = await supabase
      .from("designs")
      .insert({
        card_id: d.card_id,
        shop_id: d.shop_id,
        group_title: d.group_title,
        product_type: product,
        concept: (side === "dark" ? `🌙 Koyu tişört sürümü — ${d.concept}` : `☀️ Açık tişört sürümü — ${d.concept}`).slice(0, 2000),
        prompt: side === "dark" ? "koyu tişört: siyah yazı/çizgiler krem rengine çevrildi (tasarım aynı)" : "açık tişört: beyaz yazı/çizgiler koyu renge çevrildi (tasarım aynı)",
        quality: d.quality,
        width: d.width ?? p.width,
        height: d.height ?? p.height,
        status: "pending",
        ref_id: d.ref_id,
        parent_id: d.id,
        variant: side,
        dark_of: side === "dark" ? d.id : null,
      })
      .select("id")
      .single();
    if (derr || !drow) return NextResponse.json({ ok: false, error: "Kayıt açılamadı." });
    const dpath = `${me.id}/${drow.id}.png`;
    const up = await supabase.storage.from("designs").upload(dpath, dv.png, { contentType: "image/png", upsert: true });
    if (up.error) {
      await supabase.from("designs").update({ status: "error", error: "Depoya yüklenemedi." }).eq("id", drow.id);
      return NextResponse.json({ ok: false, error: "Depoya yüklenemedi." });
    }
    await supabase.from("designs").update({ status: "ok", storage_path: dpath, model: "recolor" }).eq("id", drow.id);
    return NextResponse.json({ ok: true, id: drow.id, side, recolored: dv.recolored });
  }

  const { data: row, error } = await supabase
    .from("designs")
    .insert({
      card_id: d.card_id,
      shop_id: d.shop_id,
      group_title: d.group_title,
      product_type: product,
      concept: `✏️ ${instruction} — ${d.concept}`.slice(0, 2000),
      prompt,
      quality: d.quality,
      width: d.width ?? p.width,
      height: d.height ?? p.height,
      status: "pending",
      ref_id: d.ref_id,
      parent_id: d.id,
      variant: "edit",
      dark_of: null,
    })
    .select("id")
    .single();
  if (error || !row) return NextResponse.json({ ok: false, error: "Kayıt açılamadı." });

  try {
    // Arka planı temizlenmiş sürüm varsa onu kullan (daha temiz sonuç)
    const src = (d.clean_path as string | null) ?? (d.storage_path as string);
    const { data: f } = await supabase.storage.from("designs").download(src);
    if (!f) throw new AiError("Tasarım dosyası okunamadı.", "api");
    const img = await editImage({ images: [Buffer.from(await f.arrayBuffer())], prompt, width: d.width ?? p.width, height: d.height ?? p.height, quality: (d.quality as string) || "medium", ref: d.id, purpose: "düzenleme" });
    const path = `${me.id}/${row.id}.png`;
    const up = await supabase.storage.from("designs").upload(path, img.png, { contentType: "image/png", upsert: true });
    if (up.error) throw new AiError("Tasarım depoya yüklenemedi.", "api");
    await supabase.from("designs").update({ status: "ok", storage_path: path, model: img.model }).eq("id", row.id);
    return NextResponse.json({ ok: true, id: row.id });
  } catch (e) {
    const msg = e instanceof AiError ? e.message : "Düzenlenemedi.";
    await supabase.from("designs").update({ status: "error", error: msg }).eq("id", row.id);
    return NextResponse.json({ ok: false, id: row.id, error: msg });
  }
}
