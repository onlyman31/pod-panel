import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;

const MON = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** başlık/etiketteki özel gün kelimeleri → sezon ayları (0 = Ocak) */
const SEASONS: { re: RegExp; name: string; months: number[] }[] = [
  { re: /halloween|spooky|witch|pumpkin|ghost|skeleton/i, name: "Cadılar Bayramı", months: [8, 9] },
  { re: /christmas|xmas|santa|holiday|reindeer|grinch|merry|snowman/i, name: "Noel", months: [10, 11] },
  { re: /thanksgiving|thankful|turkey day|fall|autumn/i, name: "Sonbahar / Şükran Günü", months: [8, 9, 10] },
  { re: /valentine|galentine/i, name: "Sevgililer Günü", months: [0, 1] },
  { re: /st\.? ?patrick|shamrock|lucky|irish/i, name: "St. Patrick's", months: [1, 2] },
  { re: /easter|bunny/i, name: "Paskalya", months: [2, 3] },
  { re: /mother'?s day|\bmama\b|\bmom\b/i, name: "Anneler Günü", months: [3, 4] },
  { re: /father'?s day|\bdad\b|daddy/i, name: "Babalar Günü", months: [4, 5] },
  { re: /4th of july|fourth of july|independence|america|patriotic|usa/i, name: "4 Temmuz", months: [5, 6] },
  { re: /graduat|class of/i, name: "Mezuniyet", months: [3, 4, 5] },
  { re: /back to school|first day of school|teacher/i, name: "Okula dönüş", months: [6, 7, 8] },
  { re: /summer|beach|vacation/i, name: "Yaz", months: [4, 5, 6, 7] },
  { re: /winter|snow/i, name: "Kış", months: [10, 11, 0, 1] },
];

type Tx = { transaction_id: number; created_at: string; quantity: number };

/** "Satışı durdu" ilanı için teşhis: kapak satıştan sonra değişti mi, etiketlerin araması düştü mü, ürün sezonluk mu. SADECE OKUR. */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const lid = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isFinite(lid) || lid <= 0) return NextResponse.json({ ok: false, error: "İlan yok." }, { status: 400 });
  try {
    const { data: txs } = await supabase.from("etsy_tx").select("transaction_id, created_at, quantity").eq("listing_id", lid).order("created_at", { ascending: false }).limit(500);
    const tx = (txs ?? []) as Tx[];
    if (!tx.length) return NextResponse.json({ ok: true, stopped: false });
    const lastTs = new Date(tx[0].created_at).getTime();
    const lastDays = Math.floor((Date.now() - lastTs) / 86_400_000);
    if (lastDays <= 30) return NextResponse.json({ ok: true, stopped: false });
    const orders = tx.reduce((s, t) => s + (t.quantity || 1), 0);

    const { etsyCreds, etsyFetch } = await import("@/lib/etsy");
    const c = await etsyCreds();
    type Img = { listing_image_id: number; rank: number; created_timestamp?: number; creation_tsz?: number; url_570xN?: string; url_170x135?: string };
    const [listing, imgs, txd] = await Promise.all([
      etsyFetch<{ title?: string; tags?: string[] }>(`/listings/${lid}`),
      etsyFetch<{ results: Img[] }>(`/listings/${lid}/images`).then((r) => [...r.results].sort((a, b) => a.rank - b.rank)),
      c.shop_id ? etsyFetch<{ listing_image_id?: number | null }>(`/shops/${c.shop_id}/transactions/${tx[0].transaction_id}`).catch(() => null) : Promise.resolve(null),
    ]);

    // 1) Kapak
    const primary = imgs[0];
    const pTs = ((primary?.created_timestamp ?? primary?.creation_tsz ?? 0) as number) * 1000;
    const saleImgId = txd?.listing_image_id ?? null;
    const saleImg = saleImgId ? imgs.find((i) => i.listing_image_id === saleImgId) ?? null : null;
    // Etsy sipariş kaydındaki görsel numarası çoğu zaman ilanın bugünkü görsellerinden biriyle eşleşmez (kopya numara);
    // eşleşirse ona güven, eşleşmezse kapağın ilana yüklenme tarihini son satışla karşılaştır
    const coverChanged = saleImg ? saleImg.listing_image_id !== primary?.listing_image_id : pTs > lastTs;
    const cover = {
      changed: coverChanged,
      currentUrl: primary?.url_570xN ?? primary?.url_170x135 ?? null,
      currentSince: pTs ? new Date(pTs).toISOString() : null,
      saleUrl: saleImg ? saleImg.url_570xN ?? saleImg.url_170x135 ?? null : null,
      saleImageGone: coverChanged && !saleImg,
    };

    // 2) Etiketlerin araması (eRank'in 12 aylık eğilimi): sattığı aylar vs son 2 ay
    const tags = listing.tags ?? [];
    const { data: bank } = tags.length
      ? await supabase.from("keyword_bank").select("keyword, avg_searches, trend").in("keyword", tags.map((t) => t.toLowerCase()))
      : { data: [] };
    const soldKeys = new Set(tx.map((t) => { const d = new Date(t.created_at); return `${EN[d.getUTCMonth()]} ${d.getUTCFullYear()}`; }));
    const tagRows = ((bank ?? []) as { keyword: string; avg_searches: number | null; trend: { date: string; value: number }[] | null }[]).map((b) => {
      const tr = Array.isArray(b.trend) ? b.trend : [];
      const recent = tr.slice(-2).map((x) => x.value);
      const atSale = tr.filter((x) => soldKeys.has(x.date)).map((x) => x.value);
      const avg = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
      const r = avg(recent);
      const s = avg(atSale) ?? avg(tr.map((x) => x.value));
      const change = r != null && s ? Math.round((r / s - 1) * 100) : null;
      return { tag: b.keyword, searches: b.avg_searches, change, dropped: change != null && change <= -40 };
    });
    const missing = tags.filter((t) => !tagRows.some((r) => r.tag === t.toLowerCase()));

    // 3) Sezon: satışların aylara dağılımı + başlık/etiketteki özel gün kelimeleri
    const byMonth = Array(12).fill(0) as number[];
    for (const t of tx) byMonth[new Date(t.created_at).getUTCMonth()] += t.quantity || 1;
    let best = { share: 0, start: 0 };
    for (let m = 0; m < 12; m++) {
      const s = (byMonth[m] + byMonth[(m + 1) % 12] + byMonth[(m + 2) % 12]) / Math.max(1, orders);
      if (s > best.share) best = { share: s, start: m };
    }
    const text = `${listing.title ?? ""} ${tags.join(" ")}`;
    const words = SEASONS.filter((s) => s.re.test(text));
    const salesSeasonal = orders >= 3 && best.share >= 0.7;
    const seasonal = salesSeasonal || words.length > 0;
    const now = new Date().getUTCMonth();
    const peakMonths = salesSeasonal ? [best.start, (best.start + 1) % 12, (best.start + 2) % 12] : words[0]?.months ?? [];
    const untilPeak = peakMonths.length ? Math.min(...peakMonths.map((m) => (m - now + 12) % 12)) : null;
    const season = {
      seasonal,
      name: words.map((w) => w.name).slice(0, 2).join(", ") || null,
      months: peakMonths.map((m) => MON[m]),
      byMonth: byMonth.map((n, i) => ({ m: MON[i], n })),
      inSeasonNow: untilPeak === 0,
      monthsToSeason: untilPeak,
      salesShare: salesSeasonal ? Math.round(best.share * 100) : null,
    };

    // Öneri (sıra önemli: kapak → sezon → etiket)
    const dropped = tagRows.filter((t) => t.dropped);
    const advice: string[] = [];
    if (cover.changed) advice.push(cover.saleUrl ? "Satış eski kapakla gelmiş: önce eski kapağı geri kapak yap (sadece senin onayınla)." : "Kapak son satıştan sonra değişmiş: önce eski kapağa dönmeyi düşün.");
    if (seasonal && !season.inSeasonNow && (season.monthsToSeason ?? 0) > 0) advice.push(`Sezonluk ürün (${season.name ?? season.months.join("–")}). Sezonu ${season.monthsToSeason} ay sonra; şimdi dokunma, sezondan 1 ay önce kontrol et.`);
    if (seasonal && season.inSeasonNow) advice.push("Tam sezonundayken satmıyor: etiket ve fiyatı rakiplerle karşılaştır.");
    if (dropped.length) advice.push(`${dropped.length} etiketin araması sattığı döneme göre çok düşmüş: onları eRank'te güçlü kelimelerle değiştir.`);
    if (!advice.length) advice.push("Kapak aynı, sezonluk değil, etiket aramaları da düşmemiş: fiyatı ve rakipleri kontrol et ya da bu tasarımdan ürün ailesi türet.");
    return NextResponse.json({ ok: true, stopped: true, lastDays, orders, cover, tags: tagRows, missing, season, advice });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Teşhis yapılamadı." });
  }
}
