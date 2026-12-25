import { NextResponse, type NextRequest } from "next/server";
import { getAuth, createClient } from "@/lib/supabase/server";
import { loadListingForEdit, prepareSuggest, buildSuggest } from "@/app/(panel)/analiz/edit-actions";
import { repeatedWords, tagsInText } from "@/lib/seo";

export const maxDuration = 120;

// Toplu öneri testi: Düzelt sayfasındaki "Başlık öner / Önerilen etiketleri kullan" ile aynı öneriyi üretir ve kontrol eder.
// SADECE OKUR — Etsy'ye hiçbir şey göndermez.
//  ?list=40  → test için farklı türlerden aktif ilan kimlikleri
//  ?lid=123  → o ilanın önerisi + otomatik kontrol sonucu
export async function GET(req: NextRequest) {
  const me = await getAuth();
  if (!me) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  if (sp.get("list")) {
    const n = Math.min(60, Number(sp.get("list")) || 40);
    const supabase = await createClient();
    const rows: { listing_id: number; title: string }[] = [];
    for (let off = 0; ; off += 1000) {
      const { data } = await supabase.from("shop_listings").select("listing_id, title").eq("state", "active").order("listing_id").range(off, off + 999);
      rows.push(...((data ?? []) as typeof rows));
      if (!data || data.length < 1000) break;
    }
    // farklı konular: başlığın ilk kelimesine göre grupla, her gruptan bir tane
    const seen = new Set<string>();
    const pick: typeof rows = [];
    for (const r of rows.sort(() => Math.random() - 0.5)) {
      const k = r.title.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3)[0] ?? "";
      if (seen.has(k)) continue;
      seen.add(k);
      pick.push(r);
      if (pick.length >= n) break;
    }
    return NextResponse.json({ ok: true, ids: pick.map((r) => r.listing_id) });
  }
  const lid = Number(sp.get("lid"));
  if (!lid) return NextResponse.json({ ok: false, error: "lid yok" });
  const d = await loadListingForEdit(lid);
  if (!d.ok) return NextResponse.json({ ok: false, error: d.error });
  const L = d.data;
  const p = await prepareSuggest(lid, L.title, L.tags, L.images[0]?.full ?? L.images[0]?.url ?? null);
  if (!p.ok) return NextResponse.json({ ok: false, error: p.error });
  const b = await buildSuggest(lid, L.title, L.tags, p.data.seeds, p.data.words, p.data.brief);
  if (!b.ok) return NextResponse.json({ ok: false, error: b.error });
  const s = b.data;
  const t = s.title;
  const tagK = s.tags.map((x) => x.k);
  const issues: string[] = [];
  if (!t) issues.push("başlık boş");
  if (t.length > 140) issues.push(`başlık ${t.length} karakter`);
  if (t.length < 70) issues.push(`başlık kısa (${t.length})`);
  const rep = repeatedWords(t);
  if (rep.length) issues.push(`tekrar: ${rep.join(",")}`);
  const inTitle = tagsInText(t, tagK).length;
  if (inTitle < 3) issues.push(`başlıkta ${inTitle} etiket`);
  if (/(^|[ ,])[a-z]/.test(t.replace(/\b(and|for|with|of|the|a|an|to|in|on)\b/g, ""))) issues.push("küçük harfle başlayan kelime");
  if (t.split(",").some((x) => x.trim().split(/\s+/).length === 1)) issues.push("tek kelimelik parça");
  if (!/comfort colors/i.test(t.split(/\s+/).slice(0, 8).join(" "))) issues.push("Comfort Colors başta değil");
  if (s.tags.length < 13) issues.push(`${s.tags.length} etiket`);
  const weak = s.tags.filter((x) => x.searches < 100).map((x) => x.k);
  if (weak.length) issues.push(`zayıf etiket: ${weak.join(", ")}`);
  for (const n of s.notes) if (/UYARI/.test(n)) issues.push(n);
  return NextResponse.json({ ok: true, lid, current: L.title, title: t, tags: s.tags.map((x) => `${x.k} ${x.searches}`), waiting: p.data.waiting, issues });
}
