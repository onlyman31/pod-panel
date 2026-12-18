import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { loadIpTerms } from "@/lib/trend-data";
import { PRODUCTS, type ProductType } from "@/lib/products";
import { AiError } from "@/lib/openai";
import { DEFAULT_TEMPLATE, normKw, seedKeywords, writeSeo, type BankRow, type SeoResult } from "@/lib/seo";

export const maxDuration = 180;

/** Tasarıma eRank doğrulamalı başlık / 13 etiket / açıklama yazar. Banka eksikse tohumları eRank kuyruğuna koyar. */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { designId?: string; fresh?: boolean } | null;

  const { data: d } = await supabase.from("designs").select("id, concept, product_type, seo").eq("id", String(body?.designId ?? "")).maybeSingle();
  if (!d) return NextResponse.json({ ok: false, error: "Tasarım bulunamadı." });
  const product = (PRODUCTS[d.product_type as ProductType] ?? PRODUCTS.tshirt).label;
  const custom = await loadIpTerms(supabase);
  const prev = (d.seo as SeoResult | null) ?? null;

  const save = async (seo: SeoResult) => {
    await supabase.from("designs").update({ seo }).eq("id", d.id);
    return NextResponse.json({ ok: true, seo });
  };

  try {
    // 1) Tohumlar: daha önce seçildiyse aynısı (bankası dolmuş olur), "yeniden" istenirse yenisi
    let seeds: string[];
    let words: string[];
    if (!body?.fresh && prev?.seeds?.length) {
      // Aynı aramalar (eRank'te zaten var); tasarım kelimeleri eksikse sadece onlar çıkarılır
      seeds = prev.seeds;
      words = prev.words?.length ? prev.words : (await seedKeywords(d.concept as string, product, custom)).words;
    } else {
      const s = await seedKeywords(d.concept as string, product, custom);
      seeds = s.seeds;
      words = s.words;
    }
    seeds = seeds.map(normKw).filter(Boolean);
    if (!seeds.length) return save({ status: "error", seeds: [], words, error: "Arama kelimesi çıkarılamadı, tekrar dene." });

    // 2) Hangi tohumlar eRank'te arandı?
    const { data: st } = await supabase.from("keyword_seeds").select("seed, status").in("seed", seeds);
    const known = new Map((st ?? []).map((s) => [s.seed as string, s.status as string]));
    const missing = seeds.filter((s) => !known.has(s));
    if (missing.length) {
      await supabase.from("keyword_seeds").upsert(
        missing.map((seed) => ({ seed, design_id: d.id, status: "pending" })),
        { onConflict: "owner_id,seed", ignoreDuplicates: true },
      );
    }
    const waiting = seeds.filter((s) => (known.get(s) ?? "pending") === "pending");
    if (waiting.length) return save({ status: "waiting", seeds, words });

    // 3) Doğrulanmış kelime havuzu
    const { data: bank } = await supabase
      .from("keyword_bank")
      .select("keyword, avg_searches, competition, chars")
      .in("seed", seeds)
      .gte("avg_searches", 20)
      .order("avg_searches", { ascending: false })
      .limit(1500);
    const pool = (bank ?? []) as BankRow[];
    if (pool.length < 5) return save({ status: "error", seeds, words, pool: pool.length, error: "eRank'te bu konu için yeterli aranan kelime çıkmadı. 'Yeni kelimelerle yeniden' dene." });

    // 4) Diğer tasarımların başlık girişleri (aynı kelimeyle başlamasın)
    const { data: others } = await supabase.from("designs").select("seo").not("seo", "is", null).neq("id", d.id).order("created_at", { ascending: false }).limit(40);
    const usedLeads = [
      ...new Set(
        (others ?? [])
          .map((o) => ((o.seo as SeoResult | null)?.title ?? "").split(/[ ,]+/).slice(0, 3).join(" ").toLowerCase())
          .filter(Boolean),
      ),
    ];

    const w = await writeSeo({ concept: d.concept as string, productLabel: product, pool, words, seeds, usedLeads, custom });
    const { data: set } = await supabase.from("seo_settings").select("description_template").maybeSingle();
    const tpl = (set?.description_template as string | undefined)?.trim() || DEFAULT_TEMPLATE;
    const description = tpl.includes("{INTRO}") ? tpl.replace("{INTRO}", w.intro) : `${w.intro}\n\n${tpl}`;
    return save({ status: "ready", seeds, words, title: w.title, tags: w.tags, intro: w.intro, description, notes: w.notes, pool: pool.length, generatedAt: new Date().toISOString() });
  } catch (e) {
    const msg = e instanceof AiError ? e.message : "SEO yazılamadı, tekrar dene.";
    return NextResponse.json({ ok: false, error: msg });
  }
}

/** Açıklama şablonunu kaydeder */
export async function PUT(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { template?: string } | null;
  const template = String(body?.template ?? "").slice(0, 6000);
  const { error } = await supabase.from("seo_settings").upsert({ owner_id: u.user.id, description_template: template, updated_at: new Date().toISOString() });
  return NextResponse.json({ ok: !error });
}

/** Mevcut şablonu döner */
export async function GET() {
  const supabase = await createClient();
  const { data } = await supabase.from("seo_settings").select("description_template").maybeSingle();
  return NextResponse.json({ template: (data?.description_template as string | undefined)?.trim() || DEFAULT_TEMPLATE });
}
