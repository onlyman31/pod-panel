import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { createClient } from "@/lib/supabase/server";
import { loadIpTerms } from "@/lib/trend-data";
import { askJson } from "@/lib/openai";
import { ipRulesText } from "@/lib/trend-cards";
import type { RefAnalysis } from "@/lib/studio";

export const maxDuration = 180;

const FAMILY_RULES = `Grow a PRODUCT FAMILY around this proven seller (our Etsy coach's rule) — new separate listings for the same buyers, never a copy of the seller:
- variant "style": KEEP the exact same illustration style, typography feel, palette and layout; CHANGE the subject (another animal/character/theme from the same niche that the same buyer loves) and its text.
- variant "free": KEEP the same subject/theme and audience; CHANGE the style to a proven bestseller Etsy shirt style (pick the best fit: arch text, big ball/circle badge, fake concert tee, fake dictionary definition, circle logo, small front + big back text). New text in the same spirit.
- variant "fresh": a GROUP / MATCHING version that brings group orders (family, team, school staff, coworkers, friends trip) built on the same theme; keep any customizable words simple.`;

const GROUP_RULES = `Turn this proven seller into GROUP-ORDER designs (our Etsy coach: designs bought by groups — family, school/teacher team, work team, friends — bring multi-shirt orders). Same spirit, theme and look as the seller, but made for a group to wear together; new separate listings, never a copy:
- variant "style": the closest group version — SAME style and theme, text turned into a team/crew line everyone can wear (e.g. "[Theme] Crew", "Team [Theme]"), optionally one simple customizable word (name, role or year) shown as a sample.
- variant "free": a FAMILY / REUNION / TRIP matching version of the same theme (e.g. "[Family] [Theme] Squad 2027") with a simple customizable family name or year.
- variant "fresh": a WORKPLACE / SCHOOL STAFF / CLUB version of the same theme ("Different roles, one purpose" type message) for coworkers or staff teams.
Keep every customizable part to ONE short word so group buyers can fill it easily; the rest of the design is identical for the whole group.`;

/**
 * Mağaza analizi → satan ilan → "Ürün ailesi türet" (Esra hocanın kuralı): kazanan ilanı Tasarım Stüdyosu'na
 * referans olarak koyar; 3 konsept aile kuralına göre yazılır:
 *   style = aynı stil, yeni konu (hayvanı/karakteri değiştir)
 *   free  = aynı konu, yeni çok satan stil (arch text, big ball, fake concert tee, fake definition, circle logo…)
 *   fresh = grup / ekip / aile eşleşen sürüm (grup siparişi getirir)
 * Kazanan ilanın başlık ve etiketleri saklanır; bu tasarımların SEO'su onlardan başlar. Etsy'deki ilana dokunmaz.
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const uid = u.user.id;
  const body = (await req.json().catch(() => null)) as { listingId?: number; mode?: string } | null;
  const grup = body?.mode === "grup";
  const lid = Number(body?.listingId);
  if (!Number.isFinite(lid) || lid <= 0) return NextResponse.json({ ok: false, error: "İlan yok." }, { status: 400 });

  try {
    const { data: l } = await supabase.from("shop_listings").select("listing_id, title, tags, image_url, sku").eq("listing_id", lid).maybeSingle();
    if (!l) return NextResponse.json({ ok: false, error: "İlan bulunamadı; önce listeyi yenile." });
    const { data: st } = await supabase.from("listing_stats").select("visits, favorites, orders, revenue").eq("listing_id", lid).eq("range", "all_time").maybeSingle();

    // görsel: kapaktan çıkarılmış/bulunmuş tasarım dosyası varsa o, yoksa Etsy'deki kapak
    let img: Buffer | null = null;
    const { data: f } = await supabase.storage.from("designs").download(`${uid}/listing/${lid}.png`);
    if (f) img = Buffer.from(await f.arrayBuffer());
    if (!img) {
      const { etsyFetch } = await import("@/lib/etsy");
      const { results } = await etsyFetch<{ results: { rank: number; url_fullxfull?: string; url_570xN?: string }[] }>(`/listings/${lid}/images`);
      const c = [...results].sort((a, b) => a.rank - b.rank)[0];
      const r = c ? await fetch(c.url_fullxfull ?? c.url_570xN ?? "").catch(() => null) : null;
      if (r?.ok) img = Buffer.from(await r.arrayBuffer());
    }
    if (!img) return NextResponse.json({ ok: false, error: "İlanın görseli okunamadı." });
    const png = await sharp(img).resize(1536, 1536, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
    const path = `${uid}/refs/kazanan-${lid}.png`;
    const up = await supabase.storage.from("designs").upload(path, png, { contentType: "image/png", upsert: true });
    if (up.error) return NextResponse.json({ ok: false, error: "Görsel kaydedilemedi." });

    const custom = await loadIpTerms(supabase);
    const sales = st ? `${st.orders} orders, ${st.visits} visits, ${st.favorites} favorites, $${Number(st.revenue).toFixed(0)} revenue (all time)` : "has sales";
    const a = await askJson<RefAnalysis & { group_plan_tr: string }>({
      images: [`data:image/png;base64,${(await sharp(png).resize(1024, 1024, { fit: "inside" }).png().toBuffer()).toString("base64")}`],
      system: `You are the art director of OUR OWN US Etsy shop (Comfort Colors t-shirts). The image is OUR bestselling listing (it may be a mockup photo; study only the printed artwork). Sales: ${sales}. Title: "${l.title}". Tags: ${JSON.stringify(l.tags)}.
${grup ? GROUP_RULES : FAMILY_RULES}
Each concept: exact English text to print in quotes (or "no text"), subject, style, palette; concept_en = full English brief for an image model; concept_tr = 1 Turkish sentence. Also fill style_en, palette_en, layout_en (of the seller's artwork), title_tr (max 6 words, start with "${grup ? "Grup:" : "Aile:"}"), group_plan_tr (${grup ? "3-5 short Turkish sentences: how to turn this seller into a group-order listing — who orders in groups, what the personalization box should ask (keep it simple, e.g. one name/role/year), how to name variants, quantity/bulk tip" : "empty string"}), summary_tr (1-2 Turkish sentences on why it sells), ip_status/ip_reason_tr (IP check of the seller's artwork).
Never use: a red cross/medical cross emblem; any recognizable vehicle silhouette; the phrases "Most Likely To" or "Road Trip". IP rules: ${ipRulesText(custom)}`,
      user: "Build the family.",
      schemaName: "family",
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["title_tr", "summary_tr", "group_plan_tr", "style_en", "palette_en", "layout_en", "ip_status", "ip_reason_tr", "concepts"],
        properties: {
          title_tr: { type: "string" },
          summary_tr: { type: "string" },
          group_plan_tr: { type: "string" },
          style_en: { type: "string" },
          palette_en: { type: "string" },
          layout_en: { type: "string" },
          ip_status: { type: "string", enum: ["ok", "warn", "red"] },
          ip_reason_tr: { type: "string" },
          concepts: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["variant", "concept_en", "concept_tr"],
              properties: { variant: { type: "string", enum: ["style", "free", "fresh"] }, concept_en: { type: "string" }, concept_tr: { type: "string" } },
            },
          },
        },
      },
      timeoutMs: 120000,
    });
    const analysis = { ...a, winner: { listingId: lid, title: l.title, tags: l.tags ?? [], sku: l.sku ?? null, stats: st ?? null } };
    const { data: row, error } = await supabase
      .from("design_refs")
      .insert({ storage_path: path, product_type: "tshirt", title: (a.title_tr || `${grup ? "Grup" : "Aile"}: ${l.title}`).slice(0, 80), analysis, ip_status: a.ip_status })
      .select("id")
      .single();
    if (error || !row) return NextResponse.json({ ok: false, error: "Stüdyoya eklenemedi." });
    return NextResponse.json({ ok: true, refId: row.id, concepts: a.concepts.map((c) => ({ variant: c.variant, tr: c.concept_tr })), plan: a.group_plan_tr ?? "" });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Aile türetilemedi." });
  }
}
