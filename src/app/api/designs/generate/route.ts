import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AiError, generateImage } from "@/lib/openai";
import { buildImagePrompt, PRODUCTS, QUALITIES, type ProductType, type Quality } from "@/lib/trend-cards";
import { loadIpTerms } from "@/lib/trend-data";
import { canvasFor, isPlacement, placementPrompt } from "@/lib/placement";

export const maxDuration = 300;

/** Tek bir tasarım üretir: OpenAI → PNG → şirketin gizli deposu */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  const user = u.user;
  if (!user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as {
    cardId?: string | null;
    shopId?: string | null;
    concept?: string;
    conceptTr?: string;
    product?: string;
    quality?: string;
    placement?: string;
  } | null;
  const concept = String(body?.concept ?? "").trim().slice(0, 2000);
  const product = (body?.product && body.product in PRODUCTS ? body.product : "tshirt") as ProductType;
  const quality = (body?.quality && body.quality in QUALITIES ? body.quality : "medium") as Quality;
  if (concept.length < 5) return NextResponse.json({ ok: false, error: "Konsept boş." }, { status: 400 });

  let shopId: string | null = null;
  if (body?.shopId) {
    const { data: shop } = await supabase.from("shops").select("id, products").eq("id", body.shopId).maybeSingle();
    if (shop) {
      if (!(shop.products as string[]).includes(product))
        return NextResponse.json({ ok: false, error: "Bu ürün bu mağazanın ürünleri arasında yok." }, { status: 400 });
      shopId = shop.id;
    }
  }

  let groupTitle = "Serbest tasarım";
  let cardId: string | null = null;
  if (body?.cardId) {
    const { data: card } = await supabase.from("trend_cards").select("id, title_tr").eq("id", body.cardId).maybeSingle();
    if (card) {
      cardId = card.id;
      groupTitle = card.title_tr;
    }
  }

  const p = PRODUCTS[product];
  const placement = isPlacement(body?.placement) ? body.placement : "buyuk";
  const prompt = buildImagePrompt(product, concept, await loadIpTerms(supabase)) + placementPrompt(placement);
  const { data: row, error: insErr } = await supabase
    .from("designs")
    .insert({
      card_id: cardId,
      shop_id: shopId,
      group_title: groupTitle,
      product_type: product,
      concept: (body?.conceptTr || concept).slice(0, 2000),
      prompt,
      quality,
      prep_report: { placement },
      width: p.width,
      height: p.height,
      status: "pending",
    })
    .select("id")
    .single();
  if (insErr || !row) return NextResponse.json({ ok: false, error: "Kayıt açılamadı." }, { status: 500 });

  try {
    const img = await generateImage({ prompt, ...canvasFor(placement, p.width, p.height), quality, ref: row.id, purpose: "tasarım" });
    const path = `${user.id}/${row.id}.png`;
    const { error: upErr } = await supabase.storage.from("designs").upload(path, img.png, { contentType: "image/png", upsert: false });
    if (upErr) throw new AiError("Tasarım depoya yüklenemedi.", "api");
    await supabase.from("designs").update({ status: "ok", storage_path: path, model: img.model }).eq("id", row.id);
    return NextResponse.json({ ok: true, id: row.id, model: img.model, transparent: img.transparent });
  } catch (e) {
    const msg = e instanceof AiError ? e.message : "Tasarım üretilemedi.";
    await supabase.from("designs").update({ status: "error", error: msg }).eq("id", row.id);
    return NextResponse.json({ ok: false, id: row.id, error: msg }, { status: 200 });
  }
}
