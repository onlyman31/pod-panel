import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { createClient, getAuth } from "@/lib/supabase/server";
import { loadIpTerms } from "@/lib/trend-data";
import { buildImagePrompt } from "@/lib/trend-cards";
import { AiError, askJson, generateImage } from "@/lib/openai";
import { PRODUCTS, isProduct, type ProductType } from "@/lib/products";
import { occasionById } from "@/lib/occasions";

export const maxDuration = 300;

/**
 * Otomatik tasarım (Üret → Otomatik tasarım).
 * POST { action: "ideas", mode: "ozel"|"trend", occasion?, count, product } → özgün fikirler (Etsy'ye hiçbir şey göndermez)
 * POST { action: "produce", idea, product, shopId, tpls[] }                 → tasarımı üretir + kendi kendini kontrol eder
 * POST { action: "queue", id }                                              → SEO hazırsa kuyruğa koyar
 * Mockup, SEO ve Etsy taslağı mevcut uç noktalarla (designs/prepare, designs/mockups, designs/seo, etsy/draft) yapılır.
 */

export type Idea = { title_tr: string; text: string; concept_en: string; keyword: string; why_tr: string };

const RULES =
  'Never use: brands, trademarks, sports teams, celebrities, characters, movies, TV, songs, games or their slogans; a red cross / medical cross emblem; any recognizable vehicle silhouette (VW bus or van, Beetle, Airstream, etc.); the phrases "Most Likely To" or "Road Trip". Shirts are unisex: no "for her/for him/womens/mens" angle. No personalization (no names, no [NAME] placeholders).';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function POST(req: NextRequest) {
  const me = await getAuth();
  if (!me) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const supabase = await createClient();
  const b = (await req.json().catch(() => null)) as {
    action?: string;
    mode?: string;
    occasion?: string;
    count?: number;
    product?: string;
    idea?: Idea;
    shopId?: string | null;
    tpls?: string[];
    id?: string;
    label?: string;
  } | null;
  const product: ProductType = isProduct(b?.product) ? b.product : "tshirt";

  try {
    if (b?.action === "ideas") return NextResponse.json(await ideas());
    if (b?.action === "produce") return NextResponse.json(await produce());
    if (b?.action === "queue") return NextResponse.json(await queue());
    return NextResponse.json({ ok: false, error: "Bilinmeyen işlem." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof AiError ? e.message : e instanceof Error ? e.message : "Bir hata oldu." });
  }

  /* ---------- 1) Araştırma + fikirler ---------- */
  async function ideas() {
    const count = Math.min(20, Math.max(1, Math.round(Number(b?.count) || 5)));
    const mode = b?.mode === "trend" ? "trend" : "ozel";
    const occ = mode === "ozel" ? occasionById(String(b?.occasion ?? "")) : null;
    if (mode === "ozel" && !occ) return { ok: false, error: "Özel gün seçilmedi." };
    const custom = await loadIpTerms(supabase);

    // a) Etsy'de satanlar: resmî Etsy API ile birkaç arama, aralarında insan gibi bekleyerek (toplu tarama yok)
    const { etsyFetch } = await import("@/lib/etsy");
    const queries = occ ? occ.searches.slice(0, 3) : ["comfort colors shirt", "graphic tee", "funny shirt"];
    const seen = new Set<number>();
    const market: { title: string; favs: number }[] = [];
    for (const q of queries) {
      try {
        const qs = new URLSearchParams({ keywords: q, limit: "40", sort_on: "score" });
        const r = await etsyFetch<{ results?: { listing_id: number; title: string; num_favorers?: number }[] }>(`/listings/active?${qs}`);
        for (const l of r.results ?? []) {
          if (seen.has(l.listing_id)) continue;
          seen.add(l.listing_id);
          market.push({ title: l.title.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").slice(0, 140), favs: l.num_favorers ?? 0 });
        }
      } catch {
        /* bir arama düşerse diğerleriyle devam */
      }
      await sleep(2500 + Math.random() * 2500);
    }
    market.sort((x, y) => y.favs - x.favs);

    // b) eRank bankası: o konuda gerçekten aranan kelimeler
    const terms = occ ? occ.terms : [];
    const { data: kws } = terms.length
      ? await supabase.from("keyword_bank").select("keyword, avg_searches").or(terms.map((t) => `keyword.ilike.%${t}%`).join(",")).gte("avg_searches", 100).order("avg_searches", { ascending: false }).limit(60)
      : await supabase.from("keyword_bank").select("keyword, avg_searches").ilike("keyword", "%shirt%").gte("avg_searches", 500).order("avg_searches", { ascending: false }).limit(60);

    // c) mağazada zaten olanlar (aynı fikri tekrar üretmemek için)
    const { data: mine } = await supabase.from("shop_listings").select("title").eq("state", "active").limit(2500);
    const mineTitles = ((mine ?? []) as { title: string }[]).map((m) => m.title.slice(0, 70));
    const rel = occ ? mineTitles.filter((t) => occ.terms.some((k) => t.toLowerCase().includes(k))) : mineTitles.slice(0, 150);

    const p = PRODUCTS[product];
    const r = await askJson<{ ideas: Idea[] }>({
      system:
        `You are a senior Etsy print-on-demand product researcher and designer for a US shop selling ${p.label}. ` +
        `From real market data (best-scoring Etsy listings for the searches, with favorite counts), real eRank search volumes, and the shop's existing listings, propose exactly ${count} ORIGINAL design ideas that would sell now. ` +
        "Each idea must follow a proven selling theme but be clearly original (new wording, new composition) — never copy a listing's text or design. Prefer themes with high favorites and high eRank searches. Avoid ideas the shop already has. Mix styles (retro, vintage distressed, cute illustration, bold typography, minimal) so the ideas are not all the same. " +
        "For each idea: title_tr = short Turkish name; text = the exact English words to print (short, catchy, 0-8 words; empty string if purely illustrative); concept_en = a precise English art brief for the image model (subject, exact text in quotes, style, palette, layout); keyword = the main eRank keyword it targets (from the list when possible); why_tr = one short Turkish sentence why it should sell (cite favorites/searches). " +
        RULES,
      user: JSON.stringify({
        product: p.label,
        mode: occ ? `special day: ${occ.name_en}` : "what is selling right now (no special day)",
        etsy_top_listings: market.slice(0, 80),
        erank_keywords: ((kws ?? []) as { keyword: string; avg_searches: number }[]).map((k) => `${k.keyword} (${k.avg_searches}/mo)`),
        shop_already_has: rel.slice(0, 120),
        custom_blocked_terms: custom.map((c) => c.term).slice(0, 200),
      }),
      schemaName: "auto_ideas",
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["ideas"],
        properties: {
          ideas: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["title_tr", "text", "concept_en", "keyword", "why_tr"],
              properties: { title_tr: { type: "string" }, text: { type: "string" }, concept_en: { type: "string" }, keyword: { type: "string" }, why_tr: { type: "string" } },
            },
          },
        },
      },
      timeoutMs: 150000,
    });
    const { isBlocked } = await import("@/lib/seo");
    // Claude bazen "title_tr" yerine "title" yazıyor: düzelt
    for (const i of r.ideas ?? []) { const x = i as Idea & { title?: string }; if (!x.title_tr && x.title) x.title_tr = x.title; }
    const list = (r.ideas ?? []).filter((i) => i.concept_en && !isBlocked(`${i.text} ${i.concept_en}`, custom)).slice(0, count);
    if (!list.length) return { ok: false, error: "Fikir çıkarılamadı, tekrar dene." };
    return { ok: true, ideas: list, market: market.length };
  }

  /* ---------- 2) Üretim + otomatik kontrol (en fazla 2 deneme) ---------- */
  async function produce() {
    const idea = b?.idea;
    if (!idea?.concept_en) return { ok: false, error: "Fikir yok." };
    const custom = await loadIpTerms(supabase);
    const p = PRODUCTS[product];
    const tpls = Array.isArray(b?.tpls) ? b.tpls.map(String).slice(0, 60) : [];
    const base = buildImagePrompt(product, idea.concept_en, custom) + "\n" + RULES;
    // ChatGPT sırası uzunsa tarayıcı aynı kaydı (id) tekrar yollar: yeni kayıt açılmaz, aynı iş beklenir
    const again = b?.id ? await supabase.from("designs").select("id").eq("id", String(b.id)).eq("status", "pending").maybeSingle() : null;
    const { data: row, error } = again?.data ? { data: again.data, error: null } : await supabase
      .from("designs")
      .insert({
        card_id: null,
        shop_id: b?.shopId || null,
        group_title: `Otomatik: ${String(b?.label ?? "tasarım").slice(0, 80)}`,
        product_type: product,
        concept: `${idea.title_tr} · "${idea.text}" · ${idea.why_tr}`.slice(0, 2000),
        prompt: base,
        quality: "high",
        width: p.width,
        height: p.height,
        status: "pending",
        studio: true,
        saved: true,
        variant: "fresh",
        mock_tpls: tpls.length ? tpls : null,
        prep_report: { placement: "buyuk", otomatik: { keyword: idea.keyword, text: idea.text } },
      })
      .select("id")
      .single();
    if (error || !row) return { ok: false, error: "Kayıt açılamadı." };

    let extra = "";
    const checks: { attempt: number; ok: boolean; problems: string[] }[] = [];
    try {
      let maxA = 2;
      for (let attempt = 1; attempt <= maxA; attempt++) {
        const img = await generateImage({ prompt: base + extra, width: p.width, height: p.height, quality: "high", ref: row.id, purpose: "otomatik", waitMs: 150_000 });
        if (img.model === "chatgpt") maxA = 1; // ChatGPT köprüsü: tek deneme (rota süresi)
        const onWhite = await sharp(img.png).flatten({ background: "#ffffff" }).resize(1024, 1024, { fit: "inside" }).jpeg({ quality: 88 }).toBuffer();
        const v = await askJson<{ text_seen: string; text_ok: boolean; clean: boolean; ip_risk: boolean; printable: boolean; problems: string[] }>({
          system:
            "You are a strict print-on-demand quality inspector. The image is a t-shirt print design (shown on white). Check: text_seen = every word printed, exactly as you read it; text_ok = true only if the printed words match the intended text exactly (spelling, no extra or missing words; if intended text is empty, there must be no text); clean = isolated artwork, no shirt/mockup/frame/background box, nothing cut off at the edges; ip_risk = true if it shows any brand, logo, character, team, celebrity, red/medical cross or recognizable vehicle; printable = crisp, not blurry, no tiny unprintable details, readable at small size. problems = short English list of every issue (empty if none).",
          user: `Intended text: "${idea.text}"\nBrief: ${idea.concept_en}`,
          images: [`data:image/jpeg;base64,${onWhite.toString("base64")}`],
          schemaName: "auto_qc",
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["text_seen", "text_ok", "clean", "ip_risk", "printable", "problems"],
            properties: { text_seen: { type: "string" }, text_ok: { type: "boolean" }, clean: { type: "boolean" }, ip_risk: { type: "boolean" }, printable: { type: "boolean" }, problems: { type: "array", items: { type: "string" } } },
          },
          timeoutMs: 90000,
        });
        const ok = v.text_ok && v.clean && !v.ip_risk && v.printable;
        checks.push({ attempt, ok, problems: v.problems ?? [] });
        if (ok || attempt === 2) {
          if (!ok) {
            const msg = `Kontrolden geçmedi: ${(v.problems ?? []).slice(0, 3).join("; ") || "kalite"}`;
            await supabase.from("designs").update({ status: "error", error: msg, prep_report: { placement: "buyuk", otomatik: { keyword: idea.keyword, text: idea.text, checks } } }).eq("id", row.id);
            return { ok: false, id: row.id, error: msg };
          }
          const path = `${me!.id}/${row.id}.png`;
          const up = await supabase.storage.from("designs").upload(path, img.png, { contentType: "image/png", upsert: true });
          if (up.error) throw new AiError("Tasarım depoya yüklenemedi.", "api");
          await supabase.from("designs").update({ status: "ok", storage_path: path, model: img.model, prep_report: { placement: "buyuk", otomatik: { keyword: idea.keyword, text: idea.text, checks } } }).eq("id", row.id);
          return { ok: true, id: row.id, attempts: attempt };
        }
        extra = `\nA previous attempt was rejected. Fix exactly: ${[...(v.text_ok ? [] : [`the text must read exactly "${idea.text}" (it read "${v.text_seen}")`]), ...(v.problems ?? [])].join("; ")}.`;
      }
      return { ok: false, id: row.id, error: "Üretilemedi." };
    } catch (e) {
      const msg = e instanceof AiError ? e.message : e instanceof Error ? e.message : "Tasarım üretilemedi.";
      // ChatGPT köprüsü henüz bitirmediyse hata değil: iş sırada, tarayıcı birazdan tekrar sorar
      if (/henüz bitirmedi/.test(msg)) return { ok: false, pending: true, id: row.id, error: msg };
      await supabase.from("designs").update({ status: "error", error: msg }).eq("id", row.id);
      return { ok: false, id: row.id, error: msg };
    }
  }

  /* ---------- 3) Kuyruğa al (SEO 13/13 hazırsa) ---------- */
  async function queue() {
    const { data: d } = await supabase.from("designs").select("id, seo, queued_at").eq("id", String(b?.id ?? "")).maybeSingle();
    if (!d) return { ok: false, error: "Tasarım yok." };
    const seo = d.seo as { status?: string; tags?: unknown[]; title?: string } | null;
    if (!(seo?.status === "ready" && (seo.tags?.length ?? 0) >= 13 && seo.title)) return { ok: false, error: "SEO hazır değil." };
    if (!d.queued_at) await supabase.from("designs").update({ queued_at: new Date().toISOString(), saved: true }).eq("id", d.id);
    return { ok: true };
  }
}
