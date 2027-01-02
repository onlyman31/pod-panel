import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { loadIpTerms } from "@/lib/trend-data";
import { refListing, toShirt } from "@/lib/ref-tags";
import { PRODUCTS, type ProductType } from "@/lib/products";
import { AiError } from "@/lib/openai";
import { DEFAULT_TEMPLATE, MATERIALS, isBlocked, moreSeeds, normKw, seedKeywords, tagEligible, writeSeo, type BankRow, type SeoResult } from "@/lib/seo";

export const maxDuration = 180;

/** Tasarıma eRank doğrulamalı başlık / 13 etiket / açıklama yazar. Banka eksikse tohumları eRank kuyruğuna koyar. */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { designId?: string; fresh?: boolean; personal?: "none" | "photo" | "text" } | null;

  const { data: d } = await supabase.from("designs").select("id, concept, product_type, seo, ref_id").eq("id", String(body?.designId ?? "")).maybeSingle();
  if (!d) return NextResponse.json({ ok: false, error: "Tasarım bulunamadı." });
  const product = (PRODUCTS[d.product_type as ProductType] ?? PRODUCTS.tshirt).label;
  const custom = await loadIpTerms(supabase);
  const prev = (d.seo as SeoResult | null) ?? null;

  // Kişiye özel mi? (alıcının fotoğrafı / ismi basılan ilan) — seçim > önceki seçim > açıklamadan tahmin
  let refTitle = "";
  let winnerTags: string[] = [];
  let refTags: string[] = [];
  let audExact: string[] = [];
  let audBlock: (t: string) => boolean = () => false;
  let refTitleWords: string[] = [];
  if (d.ref_id) {
    const { data: rf } = await supabase.from("design_refs").select("title, analysis, source_url, market").eq("id", d.ref_id).maybeSingle();
    refTitle = (rf?.title as string) ?? "";
    // Etsy linkiyle eklenen referans: rakip ilanın etiketleri SEO'nun ana tohumları, başlığındaki konu kelimeleri tasarım kelimesi sayılır
    // (Ercan: başlık ve etiketler referans ilana benzemeli). Sweatshirt → shirt, cinsiyet ve marka/telif kelimeleri atılır.
    const ref = await refListing(rf?.source_url as string | null, rf?.market as { tags?: string[]; title?: string } | null);
    if (ref?.tags.length) {
      const { GENDER } = await import("@/lib/seo");
      // rakibin hedef kitlesi (teacher, nurse, mom…) bizim tasarımda yoksa alınmaz: kalp tasarımı "teacher gift" olarak satılmaz
      const AUD = /\b(teachers?|nurses?|moms?|mama|mommy|mother|dads?|daddy|father|grandma|nana|grandpa|wife|husband|girlfriend|boyfriend|kids?|toddler|student|school|class|classroom|coworker|boss|bride|groom|bridesmaid|nicu|doctor|vet)\b/;
      const brief = normKw(String(d.concept ?? ""));
      const audOk = (t: string) => !AUD.test(t) || (t.match(AUD) ?? []).every((w) => brief.includes(w.replace(/s$/, "")));
      // rakibin etiketleri (hedef kitleli olanlar dahil, ör. "teacher valentine") aynen etiket olabilir;
      // ama hedef kitle kelimesi tasarıma genellenmez: "teacher gift", "teacher shirt" gibi geniş aramalar girmez
      refTags = [...new Set(ref.tags.map((t) => toShirt(normKw(t))).filter((t) => t.split(" ").length >= 2 && t.length <= 20 && !GENDER.test(t) && !isBlocked(t, custom)))];
      audExact = refTags.filter((t) => !audOk(t));
      audBlock = (t: string) => !audOk(t);
      refTitleWords = [...new Set(normKw(ref.title || refTitle).split(/[^a-z0-9]+/))].filter((w) => w.length >= 4 && !GENDER.test(w) && audOk(w) && !/^(shirt|shirts|tee|tees|tshirt|sweatshirt|sweater|hoodie|gift|gifts|comfort|colors|unisex|oversized|graphic)$/.test(w));
      if (ref.fetched) await supabase.from("design_refs").update({ market: { ...((rf?.market as object | null) ?? {}), tags: ref.tags, title: ref.title } }).eq("id", d.ref_id);
    }
    // Mağaza analizinden "aile / grup türet": kazanan ilanın etiketleri SEO'nun başlangıcı (eRank'te en çok arananlar)
    const wt = ((rf?.analysis as { winner?: { tags?: string[] } } | null)?.winner?.tags ?? []).map(normKw).filter((x) => x.split(" ").length >= 2);
    if (wt.length) {
      const { data: wb } = await supabase.from("keyword_bank").select("keyword, avg_searches").in("keyword", wt).gte("avg_searches", 5).order("avg_searches", { ascending: false }).limit(3);
      winnerTags = ((wb ?? []) as { keyword: string }[]).map((x) => x.keyword);
    }
  }
  const guess = (t: string): "none" | "photo" | "text" =>
    /custom photo|kişiye özel.*foto|aile foto|fotoğraf bask|kendi foto|personali[sz]ed photo|your photo/i.test(t)
      ? "photo"
      : /kişiye özel|custom name|personali[sz]ed|isim yaz|kendi isim/i.test(t)
        ? "text"
        : "none";
  const personal: "none" | "photo" | "text" = body?.personal ?? prev?.personal ?? guess(`${refTitle} ${d.concept}`);
  const PERSONAL_SEEDS: Record<string, string[]> = {
    photo: ["custom photo shirt", "personalized photo shirt", "custom picture shirt", "photo t shirt", "custom family shirt"],
    text: ["custom text shirt", "personalized name shirt", "custom name shirt", "personalized shirt"],
    none: [],
  };

  const save = async (seo: SeoResult) => {
    seo.personal = personal;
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
    seeds = [...new Set([...refTags, ...seeds, ...PERSONAL_SEEDS[personal], ...winnerTags].map(normKw).filter(Boolean))];
    if (refTitleWords.length) words = [...new Set([...refTitleWords, ...words])];
    // önceki yazımdan kalmış hedef kitle kelimeleri de (ör. "teacher") tasarım kelimesi sayılmaz
    words = words.filter((w) => !audBlock(w));
    if (!seeds.length) return save({ status: "error", seeds: [], words, error: "Arama kelimesi çıkarılamadı, tekrar dene." });

    // Daha önce 13'e tamamlamak için eklenen ek aramalar da havuza girer
    const extraPrev = !body?.fresh ? (prev?.extraSeeds ?? []) : [];
    if (prev?.partial && extraPrev.length && !body?.fresh && (prev.tags?.length ?? 0) >= 13) {
      const { data: ex } = await supabase.from("keyword_seeds").select("seed, status").in("seed", extraPrev);
      if ((ex ?? []).some((x) => x.status === "pending")) return NextResponse.json({ ok: true, seo: prev });
    }

    // 2) Hangi tohumlar eRank'te arandı?
    const { data: st } = await supabase.from("keyword_seeds").select("seed, status").in("seed", seeds);
    const known = new Map((st ?? []).map((s) => [s.seed as string, s.status as string]));
    // havuzda verisi olan kelime tekrar eRank'e sorulmaz (günlük hak boşa gitmesin)
    const { data: inBank } = await supabase.from("keyword_bank").select("keyword").in("keyword", seeds);
    for (const b of inBank ?? []) known.set(b.keyword as string, "done");
    const missing = seeds.filter((s) => !known.has(s));
    if (missing.length) {
      await supabase.from("keyword_seeds").upsert(
        missing.map((seed) => ({ seed, design_id: d.id, status: "pending" })),
        { onConflict: "owner_id,seed", ignoreDuplicates: true },
      );
    }
    const waiting = seeds.filter((s) => (known.get(s) ?? "pending") === "pending");
    // bu tasarımın beklediği kelimeler sıranın EN başına alınır (30): toplu rakip ve Toplu düzelt (20) kelimelerinin arkasında beklemesin (Ercan, 30 Ara 2026)
    if (waiting.length) await supabase.from("keyword_seeds").update({ priority: 30 }).in("seed", waiting).eq("status", "pending");
    // Ürün hesabının bugünkü eRank hakkı bittiyse beklemek boşuna (yarına kadar aranmaz): havuzdaki doğrulanmış kelimelerle devam edilir (Ercan, 2 Oca 2027)
    let quotaOut = false;
    if (waiting.length) {
      const { data: use } = await supabase.rpc("kw_usage_today");
      const used = ((use ?? []) as { role: string; used: number }[]).filter((x) => x.role === "urun").reduce((a, x) => a + x.used, 0);
      quotaOut = used >= 200;
    }
    if (waiting.length && !quotaOut) return save({ status: "waiting", seeds, words });
    // hak bittiyse ve elde 13/13 hazır SEO varsa eksik veriyle onu bozma (Ercan, 2 Oca 2027)
    if (quotaOut && prev?.status === "ready" && (prev.tags?.length ?? 0) >= 13) return NextResponse.json({ ok: true, seo: prev });

    // 3) Doğrulanmış kelime havuzu
    const { data: bankBySeed } = await supabase
      .from("keyword_bank")
      .select("keyword, avg_searches, competition, chars, trend")
      .in("seed", [...seeds, ...extraPrev])
      .order("avg_searches", { ascending: false })
      .limit(5000);
    // aranmadan atlanan (havuzda zaten olan) tohumların kendi verisi de havuza girer
    const { data: bankSelf } = await supabase.from("keyword_bank").select("keyword, avg_searches, competition, chars, trend").in("keyword", [...seeds, ...extraPrev]);
    const seenKw = new Set((bankBySeed ?? []).map((b) => b.keyword as string));
    const bank = [...(bankBySeed ?? []), ...(bankSelf ?? []).filter((b) => !seenKw.has(b.keyword as string))];
    // Bankanın tamamındaki ürün etiketleri (comfort colors tee vb.) da aday: hepsi eRank'te doğrulanmış
    const { data: prodRows } = await supabase
      .from("keyword_bank")
      .select("keyword, avg_searches, competition, chars")
      .or("keyword.ilike.%comfort colors%,keyword.ilike.%garment dyed%,keyword.ilike.%oversized tee%,keyword.ilike.%oversized shirt%")
      .gte("avg_searches", 5)
      .order("avg_searches", { ascending: false })
      .limit(60);
    // Bankadaki (başka tasarımlar için aranmış) ama bu tasarımın konusunu içeren doğrulanmış kelimeler de havuza girer
    const SKIP = new Set(["shirt", "shirts", "tee", "tees", "tshirt", "funny", "cute", "vintage", "retro", "graphic", "comfort", "colors", "gift", "gifts", "design", "lover", "style", "cozy"]);
    const tokens = [...new Set([...words.flatMap((x) => x.split(" ")), ...seeds.flatMap((x) => x.split(" "))])]
      .map((x) => x.replace(/[^a-z0-9]/g, ""))
      // çoğul ek atılır: "valentines" → "valentine" (yoksa "valentine shirt" gibi güçlü kelimeler havuza girmiyordu)
      .map((x) => (x.length > 4 && x.endsWith("s") && !x.endsWith("ss") ? x.slice(0, -1) : x))
      .filter((x) => x.length >= 4 && !SKIP.has(x))
      .filter((x, i, a) => a.indexOf(x) === i)
      .slice(0, 12);
    const { data: related } = tokens.length
      ? await supabase
          .from("keyword_bank")
          .select("keyword, avg_searches, competition, chars, trend")
          .or(tokens.map((t) => `keyword.ilike.%${t}%`).join(","))
          .order("avg_searches", { ascending: false })
          .limit(3000)
      : { data: [] };

    // Sezonluk kelimeler: eRank'in 12 aylık trendindeki zirve ay da sayılır (Groundhog Day ocak-şubatta aranır)
    const eff = (r: BankRow & { trend?: { value: number }[] | null }) => {
      const peak = Math.max(0, ...((r.trend ?? []).map((t) => Number(t.value) || 0)));
      return peak > r.avg_searches ? { ...r, avg_searches: peak, peak: true } : r;
    };
    const allRows = [...((bank ?? []) as BankRow[]).map(eff), ...((related ?? []) as BankRow[]).map(eff)];
    const lowSeen = new Set<string>();
    const lowPool = allRows.filter((r) => !tagEligible(r) && r.avg_searches > 0 && !lowSeen.has(r.keyword) && !!lowSeen.add(r.keyword));
    const seen = new Set<string>();
    const pool = [...((bank ?? []) as BankRow[]).map(eff), ...((related ?? []) as BankRow[]).map(eff), ...((prodRows ?? []) as BankRow[])]
      .filter((r) => tagEligible(r))
      .filter((r) => !seen.has(r.keyword) && !!seen.add(r.keyword));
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

    const ccEnd = await (async () => {
      const { data: st } = await supabase.from("app_settings").select("data").maybeSingle();
      if ((st?.data as { titleMode?: string } | null)?.titleMode !== "rakip") return false;
      const { loadPoolPattern } = await import("@/lib/rakip");
      return (await loadPoolPattern(supabase)).ccEnd;
    })();
    const w = await writeSeo({ concept: d.concept as string, productLabel: product, pool, lowPool, words, seeds: seeds.filter((x) => !audBlock(x)), exact: audExact, usedLeads, custom, personal, ccEnd });
    const { data: set } = await supabase.from("seo_settings").select("description_template").maybeSingle();
    const tpl = (set?.description_template as string | undefined)?.trim() || DEFAULT_TEMPLATE;
    let description = tpl.includes("{INTRO}") ? tpl.replace("{INTRO}", w.intro) : `${w.intro}\n\n${tpl}`;
    description = description.replace("{PRINT}", w.print || "a full-color print.");
    if (personal !== "none") {
      const block =
        personal === "photo"
          ? `PERSONALIZATION
Send your own photo and we print it on the shirt in this same style. After ordering, send your photo through Etsy Messages (a clear, well-lit, high-resolution photo works best). Type the text you want above the photo in the Personalization box, or write "same text" to keep the text shown. We place your photo and text exactly as in the listing design.`
          : `PERSONALIZATION
Type the name or text you want in the Personalization box. Please double-check spelling, capitalization and punctuation; we print it exactly as typed, in the same style as the listing design.`;
      description = description.replace(/DESIGN & COLOR\n[^\n]*This design is not personalized\.[^\n]*/, `${block}\n\nDESIGN & COLOR\nOne adult shirt with the front design. Garment-dyed shades and screen displays may vary slightly; select from the colors offered in the listing.`);
    }
    // 13'e ulaşmadıysa: eRank'te ek aramalar (tasarım kelimesi + shirt, ürün aramaları) kuyruğa konur; gelince kendiliğinden tamamlanır
    let extraSeeds = extraPrev;
    let partial = false;
    if (w.tags.length < 13) {
      const cand = [
        ...seeds.flatMap((x) => x.split(" ")).filter((x) => x.length >= 5 && !["shirt", "shirts", "funny", "vintage", "retro", "graphic", "comfort", "colors"].includes(x)).slice(0, 2).map((x) => `${x} shirt`),
        ...words.filter((x) => x.length >= 4).slice(0, 4).map((x) => `${x} shirt`),
        "comfort colors tee",
        "comfort colors shirt",
        ...words.filter((x) => x.length >= 4).slice(0, 2).map((x) => `${x} tee`),
      ]
        .map(normKw)
        .filter((x) => x.split(" ").length >= 2 && !isBlocked(x, custom) && !seeds.includes(x) && !extraPrev.includes(x));
      const { data: had } = await supabase.from("keyword_seeds").select("seed").in("seed", cand);
      const hadSet = new Set((had ?? []).map((h) => h.seed as string));
      const { data: hadBank } = await supabase.from("keyword_bank").select("keyword").in("keyword", cand);
      for (const b of hadBank ?? []) hadSet.add(b.keyword as string);
      let fresh = cand.filter((x) => !hadSet.has(x)).slice(0, 3);
      // Hazır adaylar bittiyse: tasarımdaki öğelerden yapay zekâya yeni aramalar önerttir (en fazla 16 ek arama)
      if (!fresh.length && extraPrev.length < 16) {
        const more = await moreSeeds(d.concept as string, words, [...seeds, ...extraPrev, ...cand], custom);
        const { data: had2 } = more.length ? await supabase.from("keyword_seeds").select("seed").in("seed", more) : { data: [] };
        const had2Set = new Set((had2 ?? []).map((h) => h.seed as string));
        fresh = more.filter((x) => !had2Set.has(x)).slice(0, 4);
        for (const x of more) if (had2Set.has(x)) hadSet.add(x), cand.push(x);
      }
      // daha önce aranmış ama havuza girmemiş olanlar da eklenir
      extraSeeds = [...new Set([...extraPrev, ...cand.filter((x) => hadSet.has(x)), ...fresh])].slice(0, 20);
      if (fresh.length) {
        await supabase.from("keyword_seeds").upsert(
          fresh.map((seed) => ({ seed, design_id: d.id, status: "pending" })),
          { onConflict: "owner_id,seed", ignoreDuplicates: true },
        );
      }
      if (extraSeeds.length) await supabase.from("keyword_seeds").update({ priority: 30 }).in("seed", extraSeeds).eq("status", "pending");
      // ek aramalardan hâlâ eRank'te aranmayı bekleyen varsa: gelince tekrar yazılır
      const { data: st2 } = await supabase.from("keyword_seeds").select("status").in("seed", extraSeeds);
      partial = (st2 ?? []).some((x) => x.status === "pending") || extraSeeds.length > extraPrev.length || quotaOut;
    }
    if (quotaOut) partial = true;
    return save({ status: "ready", seeds, words, title: w.title, tags: w.tags, intro: w.intro, print: w.print, materials: MATERIALS, description, notes: w.notes, pool: pool.length, extraSeeds, partial, generatedAt: new Date().toISOString() });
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
