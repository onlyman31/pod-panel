import { NextResponse, type NextRequest } from "next/server";
import { createClient, getAuth } from "@/lib/supabase/server";
import { loadIpTerms } from "@/lib/trend-data";
import { canvasFor, isPlacement, placementPrompt } from "@/lib/placement";
import { AiError, askJson, editImage, generateImage } from "@/lib/openai";
import { PRODUCTS, isProduct, type ProductType } from "@/lib/products";
import { freePrompt, stylePrompt, toDataUrl, type RefAnalysis, type Variant } from "@/lib/studio";

export const maxDuration = 300;

/** Referanstan tek bir özgün tasarım üretir (style | free | fresh); istemci 3'ünü sırayla ister */
export async function POST(req: NextRequest) {
  const me = await getAuth();
  if (!me) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const supabase = await createClient();
  const body = (await req.json().catch(() => null)) as { refId?: string; variant?: Variant; quality?: string; placement?: string; safe?: boolean } | null;
  const variant: Variant = body?.variant === "free" || body?.variant === "fresh" ? body.variant : "style";
  const quality = ["low", "medium", "high"].includes(String(body?.quality)) ? String(body?.quality) : "medium";
  const { data: ref } = await supabase.from("design_refs").select("id, storage_path, product_type, shop_id, title, analysis, ip_status").eq("id", String(body?.refId ?? "")).maybeSingle();
  if (!ref) return NextResponse.json({ ok: false, error: "Referans bulunamadı." });
  const a = ref.analysis as RefAnalysis | null;
  if (!a) return NextResponse.json({ ok: false, error: "Önce referans okunmalı." });
  // Telifli referans: yalnız "telifsiz sürüm" ile — markalı öğeler markasız eşdeğerleriyle değiştirilir, referans görseli modele verilmez
  const safe = ref.ip_status === "red";
  if (safe && !body?.safe) return NextResponse.json({ ok: false, error: "Bu referansta telifli karakter/marka var; '🛡 Telifsiz sürüm' ile üret." });

  const product: ProductType = isProduct(ref.product_type as string) ? (ref.product_type as ProductType) : "tshirt";
  const p = PRODUCTS[product];
  let c = a.concepts.find((x) => x.variant === variant) ?? a.concepts[0];
  if (safe) {
    try {
      const r = await askJson<{ concept_en: string; concept_tr: string }>({
        system:
          "You rewrite t-shirt design concepts so they are 100% free of intellectual property. Remove EVERY copyrighted or trademarked character, mascot, brand, product design (e.g. Game Boy, Nintendo controller, Switch Joy-Con, iPod), logo, team, celebrity, movie/TV/game/song reference and trademarked slogan. Replace each with a generic, unbranded equivalent that keeps the same theme, humor and mood (e.g. a generic retro handheld game console with no logo, a cassette tape, a floppy disk, a VHS tape, a rotary phone). Never describe a shape that is recognizably a specific branded product. Keep any generic short phrase if it is not a trademark. Output English concept_en (exact text to print in quotes, subject, style, palette) and a short Turkish concept_tr.",
        user: `Reference summary: ${a.summary_tr}\nIP problem: ${a.ip_reason_tr}\nReference style: ${a.style_en}; palette: ${a.palette_en}; layout: ${a.layout_en}\nConcept to rewrite (${variant}): ${c.concept_en}`,
        schemaName: "safe_concept",
        schema: { type: "object", additionalProperties: false, required: ["concept_en", "concept_tr"], properties: { concept_en: { type: "string" }, concept_tr: { type: "string" } } },
      });
      c = { ...c, concept_en: r.concept_en, concept_tr: "🛡 " + r.concept_tr };
    } catch {
      return NextResponse.json({ ok: false, error: "Telifsiz sürüm hazırlanamadı." });
    }
  }
  const custom = await loadIpTerms(supabase);
  const placement = isPlacement(body?.placement) ? body.placement : "buyuk";
  // Minimalist / cep: yerleşim kuralı referansın düzenini ve ayrıntı seviyesini ezer (yoksa "aynı stil" referansın büyük sahnesini kopyalıyor)
  const override =
    placement === "orta" || placement === "cep"
      ? "\nIMPORTANT: The PLACEMENT rules below OVERRIDE the reference's layout, size and level of detail. Keep only the reference's color mood and drawing feel; simplify the subject heavily so it fits the placement. Do NOT make a full scene."
      : "";
  const prompt = override + "\n" + (safe || (variant === "style" && placement === "cep") ? freePrompt(product, c.concept_en, a, custom) : variant === "style" ? stylePrompt(product, c.concept_en, a, custom) : freePrompt(product, c.concept_en, variant === "free" ? a : null, custom)) + placementPrompt(placement);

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
    // Cep: referans görseli verilmez (verilince referansın büyük sahnesini kopyalıyor); stil yazıyla anlatılır
    if (variant === "style" && !safe && placement !== "cep") {
      const { data: f } = await supabase.storage.from("designs").download(ref.storage_path as string);
      if (!f) throw new AiError("Referans görseli okunamadı.", "api");
      const { png } = await toDataUrl(Buffer.from(await f.arrayBuffer()));
      img = await editImage({ images: [png], prompt, ...canvasFor(placement, p.width, p.height), quality, ref: row.id, purpose: "benzer" });
    } else {
      img = await generateImage({ prompt, ...canvasFor(placement, p.width, p.height), quality, ref: row.id, purpose: "benzer" });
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
