import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isWinner, rakipFromCsv, shopActive, SHOP_MIN_SALES30 } from "@/lib/rakip";

export const maxDuration = 60;

/** Rakip mağaza CSV'si (eRank Shop listings): ilanları hafızaya yazar, kazananların etiketlerini eRank doğrulama sırasına koyar.
 *  Ürün üretmez, Etsy'ye bağlanmaz. */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ ok: false, error: "Oturum yok" }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Dosya gelmedi." });
  if (file.size > 5_000_000) return NextResponse.json({ ok: false, error: "Dosya çok büyük (en fazla 5 MB)." });
  // mağaza adı: kutuya yazılan ya da dosya adı ("PineTrailCo - Shop listings.csv" → PineTrailCo)
  const shop = (String(form?.get("shop") ?? "").trim() || file.name.replace(/\.csv$/i, "").split(/\s*[-_]\s*shop/i)[0].trim() || "rakip").slice(0, 60);
  const { rows, skipped = 0, error } = rakipFromCsv(await file.text(), shop);
  if (error) return NextResponse.json({ ok: false, error });
  if (!rows.length) return NextResponse.json({ ok: false, error: skipped ? `Dosyadaki ${skipped} ilanın hiçbiri tişört değil; mağaza alınmadı.` : "Dosyada okunabilir ilan bulunamadı." });

  const { data: prevRows } = await supabase.from("rakip_listings").select("listing_id").in("listing_id", rows.map((r) => r.listing_id));
  const prev = new Set(((prevRows ?? []) as { listing_id: number }[]).map((r) => r.listing_id));
  for (let i = 0; i < rows.length; i += 500) {
    const { error: e } = await supabase.from("rakip_listings").upsert(rows.slice(i, i + 500).map((r) => ({ ...r, uploaded_at: new Date().toISOString() })), { onConflict: "owner_id,listing_id" });
    if (e) return NextResponse.json({ ok: false, error: `Kaydedilemedi: ${e.message}` });
  }

  const s30raw = String(form?.get("sales30") ?? "").replace(/\D/g, "");
  const sales30 = s30raw ? Number(s30raw) : null;
  const active = shopActive(sales30, rows);
  await supabase.from("rakip_shops").upsert({ shop, sales30, active, uploaded_at: new Date().toISOString() }, { onConflict: "owner_id,shop" });
  if (!active) {
    await supabase.from("data_uploads").insert({ kind: "rakip", period: shop, summary: { okRows: rows.length, winners: 0, queued: 0, pasif: true } });
    return NextResponse.json({ ok: true, report: { shop, skipped, rows: rows.length, fresh: rows.filter((r) => !prev.has(r.listing_id)).length, updated: rows.filter((r) => prev.has(r.listing_id)).length, winners: 0, tags: 0, blocked: 0, inBank: 0, already: 0, queued: 0, pasif: sales30 != null ? `Son 30 gün satışı ${sales30} (en az ${SHOP_MIN_SALES30} olmalı)` : "Hiçbir ilanı günde 5+ görüntülenmiyor" } });
  }

  // kazananların etiketleri → eRank doğrulama sırası (bankada ya da sırada olanlar tekrar eklenmez)
  const { isBlocked } = await import("@/lib/seo");
  const { loadIpTerms } = await import("@/lib/trend-data");
  const custom = await loadIpTerms(supabase);
  const winners = rows.filter(isWinner);
  const cand = [...new Set(winners.flatMap((r) => r.tags))].filter((t) => t.length >= 3 && t.length <= 20 && !isBlocked(t, custom));
  const blocked = [...new Set(winners.flatMap((r) => r.tags))].length - cand.length;
  let inBank = 0, queued = 0, already = 0;
  for (let i = 0; i < cand.length; i += 200) {
    const part = cand.slice(i, i + 200);
    const { data: b } = await supabase.from("keyword_bank").select("keyword").in("keyword", part);
    const { data: s } = await supabase.from("keyword_seeds").select("seed").in("seed", part);
    const have = new Set(((b ?? []) as { keyword: string }[]).map((x) => x.keyword));
    const queuedSet = new Set(((s ?? []) as { seed: string }[]).map((x) => x.seed));
    inBank += part.filter((k) => have.has(k)).length;
    already += part.filter((k) => !have.has(k) && queuedSet.has(k)).length;
    const fresh = part.filter((k) => !have.has(k) && !queuedSet.has(k));
    if (fresh.length) {
      await supabase.from("keyword_seeds").upsert(fresh.map((seed) => ({ seed, note: `rakip: ${shop}`, priority: 0 })), { onConflict: "owner_id,seed", ignoreDuplicates: true });
      queued += fresh.length;
    }
  }
  await supabase.from("data_uploads").insert({ kind: "rakip", period: shop, summary: { okRows: rows.length, winners: winners.length, queued } });
  return NextResponse.json({ ok: true, report: { shop, skipped, rows: rows.length, fresh: rows.filter((r) => !prev.has(r.listing_id)).length, updated: rows.filter((r) => prev.has(r.listing_id)).length, winners: winners.length, tags: cand.length + blocked, blocked, inBank, already, queued } });
}
