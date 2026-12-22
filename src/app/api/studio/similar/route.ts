import { NextResponse, type NextRequest } from "next/server";
import { createClient, getAuth } from "@/lib/supabase/server";
import { loadIpTerms } from "@/lib/trend-data";
import { canvasFor, isPlacement, placementPrompt } from "@/lib/placement";
import { AiError, editImage, generateImage } from "@/lib/openai";
import { PRODUCTS, isProduct, type ProductType } from "@/lib/products";
import { freePrompt, stylePrompt, toDataUrl, type RefAnalysis, type Variant } from "@/lib/studio";

export const maxDuration = 300;

/** Referanstan tek bir özgün tasarım üretir (style | free | fresh); istemci 3'ünü sırayla ister */
export async function POST(req: NextRequest) {
  const me = await getAuth();
  if (!me) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const supabase = await createClient();
  const body = (await req.json().catch(() => null)) as { refId?: string; variant?: Variant; quality?: string; placement?: string } | null;
  const variant: Variant = body?.variant === "free" || body?.variant === "fresh" ? body.variant : "style";
  const quality = ["low", "medium", "high"].includes(String(body?.quality)) ? String(body?.quality) : "medium";
  const { data: ref } = await supabase.from("design_refs").select("id, storage_path, product_type, shop_id, title, analysis, ip_status").eq("id", String(body?.refId ?? "")).maybeSingle();
  if (!ref) return NextResponse.json({ ok: false, error: "Referans bulunamadı." });
  const a = ref.analysis as RefAnalysis | null;
  if (!a) return NextResponse.json({ ok: false, error: "Önce referans okunmalı." });
  if (ref.ip_status === "red") return NextResponse.json({ ok: false, error: "Bu referansta telifli karakter/marka var; benzeri üretilmez." });

  const product: ProductType = isProduct(ref.product_type as string) ? (ref.product_type as ProductType) : "tshirt";
  const p = PRODUCTS[product];
  const c = a.concepts.find((x) => x.variant === variant) ?? a.concepts[0];
  const custom = await loadIpTerms(supabase);
  const placement = isPlacement(body?.placement) ? body.placement : "buyuk";
  const prompt = (variant === "style" ? stylePrompt(product, c.concept_en, a, custom) : freePrompt(product, c.concept_en, variant === "free" ? a : null, custom)) + placementPrompt(placement);

  const { data: row, error } = await supabase
    .from("designs")
    .insert({
      card_id: null,
      shop_id: ref.shop_id ?? null,
      group_title: `Referans: ${ref.title ?? "görsel"}`,
      product_type: product,
      concept: c.concept_tr.slice(0, 2000),
      prompt,
      quality,
      width: p.width,
      height: p.height,
      status: "pending",
      ref_id: ref.id,
      variant,
      prep_report: { placement },
    })
    .select("id")
    .single();
  if (error || !row) return NextResponse.json({ ok: false, error: "Kayıt açılamadı." });

  try {
    let img;
    if (variant === "style") {
      const { data: f } = await supabase.storage.from("designs").download(ref.storage_path as string);
      if (!f) throw new AiError("Referans görseli okunamadı.", "api");
      const { png } = await toDataUrl(Buffer.from(await f.arrayBuffer()));
      img = await editImage({ images: [png], prompt, ...canvasFor(placement, p.width, p.height), quality });
    } else {
      img = await generateImage({ prompt, ...canvasFor(placement, p.width, p.height), quality });
    }
    const path = `${me.id}/${row.id}.png`;
    const up = await supabase.storage.from("designs").upload(path, img.png, { contentType: "image/png", upsert: true });
    if (up.error) throw new AiError("Tasarım depoya yüklenemedi.", "api");
    await supabase.from("designs").update({ status: "ok", storage_path: path, model: img.model }).eq("id", row.id);
    return NextResponse.json({ ok: true, id: row.id });
  } catch (e) {
    const msg = e instanceof AiError ? e.message : "Tasarım üretilemedi.";
    await supabase.from("designs").update({ status: "error", error: msg }).eq("id", row.id);
    return NextResponse.json({ ok: false, id: row.id, error: msg });
  }
}
