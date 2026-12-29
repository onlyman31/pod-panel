import { NextResponse, type NextRequest } from "next/server";
import sharp from "sharp";
import { createClient } from "@/lib/supabase/server";
import { askJson } from "@/lib/openai";
import { unEntity } from "@/lib/shop-analysis";

export const maxDuration = 300;

/**
 * Veri yükleme: Etsy sayfalarının ekran görüntüsünü (senin aldığın) okur ve panele yazar. Etsy'ye hiç bağlanmaz.
 * Doğruluk: her görüntü İKİ KEZ ayrı okunur; iki okumada aynı çıkmayan satırlar kaydedilmez, raporda gösterilir.
 * kind: istatistik | reklam | kelime | arama
 */
type Kind = "istatistik" | "reklam" | "kelime" | "arama" | "trend";
type N = number | null;
type StatRead = { period_seen: string; date_text: string; totals: { visits: N; orders: N; revenue: N; conversion: N; favorites: N; carts: N }; listings: { title: string; visits: N; favorites: N; orders: N; revenue: N }[] };
type AdRead = { period_seen: string; rows: { title: string; status: string; views: N; clicks: N; orders: N; revenue: N; spend: N }[] };
type KwRead = { period_seen: string; listing_title: string; rows: { keyword: string; views: N; clicks: N; orders: N; revenue: N; spend: N }[] };
type BuzzRead = { category_seen: string; timeframe_seen: string; rows: { keyword: string; searches: N; clicks: N; ctr: N; competition: N; is_name: boolean }[] };
type TermRead = { period_seen: string; rows: { term: string; visits: N }[] };

const num = { type: ["number", "null"] } as const;
const obj = (props: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(props), properties: props });
const SCHEMA: Record<Kind, object> = {
  istatistik: obj({
    period_seen: { type: "string" },
    date_text: { type: "string" },
    totals: obj({ visits: num, orders: num, revenue: num, conversion: num, favorites: num, carts: num }),
    listings: { type: "array", items: obj({ title: { type: "string" }, visits: num, favorites: num, orders: num, revenue: num }) },
  }),
  reklam: obj({ period_seen: { type: "string" }, rows: { type: "array", items: obj({ title: { type: "string" }, status: { type: "string" }, views: num, clicks: num, orders: num, revenue: num, spend: num }) } }),
  kelime: obj({ period_seen: { type: "string" }, listing_title: { type: "string" }, rows: { type: "array", items: obj({ keyword: { type: "string" }, views: num, clicks: num, orders: num, revenue: num, spend: num }) } }),
  arama: obj({ period_seen: { type: "string" }, rows: { type: "array", items: obj({ term: { type: "string" }, visits: num }) } }),
  trend: obj({ category_seen: { type: "string" }, timeframe_seen: { type: "string" }, rows: { type: "array", items: obj({ keyword: { type: "string" }, searches: num, clicks: num, ctr: num, competition: num, is_name: { type: "boolean" } }) } }),
};
const PROMPT: Record<Kind, string> = {
  istatistik:
    "This is a screenshot of the Etsy seller Stats page. Read EXACTLY what is shown, never guess or estimate. period_seen: the selected date range label exactly as shown (e.g. Today, Yesterday, Last 7 days, Last 30 days, All time). date_text: any calendar date or date range printed on the page (e.g. 'Dec 24, 2026'), empty string if none. totals: the shop summary numbers if visible (Visits, Orders, Revenue in USD as a number, Conversion rate %, total Favorites and items added to cart / abandoned carts from the shopper stats area) — null for anything not visible. listings: every row of the listings table that is visible: the listing title text exactly as shown (keep the visible part, drop a trailing ellipsis) and its Visits, Favorites, Orders, Revenue (USD number) — null where a column is not shown.",
  reklam:
    "This is a screenshot of the Etsy Ads page listing table. Read EXACTLY what is shown, never guess. period_seen: the selected date range. rows: each listing row: title text as shown (drop trailing ellipsis), status: the listing/ad status label shown on that row (e.g. Active, Gone, Paused, Sold out; empty string if none), Views, Clicks, Orders, Revenue (USD number), Spend (USD number); null where not shown.",
  kelime:
    "This is a screenshot of one listing's search-query/keyword table in Etsy Ads. Read EXACTLY what is shown, never guess. period_seen: selected date range. listing_title: the listing title shown on the page (empty string if not visible). rows: every keyword row: the search query text, Views, Clicks, Orders, Revenue (USD), Spend (USD); null where not shown.",
  trend:
    "This is a screenshot of the eRank Trend Buzz table. Read EXACTLY what is shown, never guess. category_seen: the Category dropdown value. timeframe_seen: the Timeframe dropdown value (Yesterday, Last 7 days, Last 30 days…). rows: every table row: the Keywords text exactly, Avg Searches, Avg Clicks, Avg CTR (number without %), Etsy Competition — as plain numbers without commas. Use 0 for '< 20' or '< 20%'. Use null for 'Unknown' or anything not visible. is_name: true if the keyword is or contains a brand, trademark, TV show, movie, song, band, celebrity, sports team or league, character, or an Etsy shop/store name (e.g. 'supernatural', 'joyzestore', 'no more mr nice guy'); false for generic shopping phrases.",
  arama: "This is a screenshot of Etsy Stats search terms (how shoppers found the shop). Read EXACTLY what is shown. period_seen: selected range. rows: each search term and its visits.",
};

const norm = (s: string) => unEntity(s).toLowerCase().replace(/[®™]/g, "").replace(/[…]|\.\.\.$/g, "").replace(/[^a-z0-9]+/g, " ").trim();

export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ ok: false, error: "Geçersiz istek." }, { status: 400 });
  const kind = String(form.get("kind")) as Kind;
  if (!(kind in SCHEMA)) return NextResponse.json({ ok: false, error: "Bilinmeyen tür." }, { status: 400 });
  const range = String(form.get("range") ?? "dun"); // dun | son7 | son30 | tum
  const again = form.get("yeniden") === "1"; // aynı günü bilerek yeniden yükleme
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(form.get("day") ?? "")) ? String(form.get("day")) : null;
  // tek seferde en fazla 6 görüntü (fazlası sunucuda zaman aşımına düşüyordu)
  const MAX_IMAGES = 6;
  const files = form.getAll("images").filter((f): f is File => f instanceof File && f.size > 0).slice(0, MAX_IMAGES);
  if (!files.length) return NextResponse.json({ ok: false, error: "Görüntü yok. Ekran görüntüsünü Ctrl+V ile yapıştır." }, { status: 400 });

  try {
    // 1) Okuma: her görüntü iki kez, birbirinden bağımsız
    const reads: { a: unknown; b: unknown }[] = [];
    for (const f of files) {
      const buf = await sharp(Buffer.from(await f.arrayBuffer())).resize(2400, 2400, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
      const url = `data:image/png;base64,${buf.toString("base64")}`;
      const ask = () => askJson<unknown>({ system: PROMPT[kind], user: "Read the screenshot.", images: [url], schemaName: `veri_${kind}`, schema: SCHEMA[kind], timeoutMs: 120000 });
      const [a, b] = await Promise.all([ask(), ask()]);
      reads.push({ a, b });
    }

    // 2) İki okumayı karşılaştır: satır anahtarı + sayılar aynı olmalı
    const same = (x: Record<string, unknown>, y: Record<string, unknown>, keys: string[]) => keys.every((k) => (x[k] ?? null) === (y[k] ?? null) || (typeof x[k] === "number" && typeof y[k] === "number" && Math.abs((x[k] as number) - (y[k] as number)) < 0.011));
    const agree = <T extends Record<string, unknown>>(ra: T[], rb: T[], keyF: (r: T) => string, keys: string[]) => {
      const mb = new Map(rb.map((r) => [keyF(r), r]));
      const ok: T[] = [];
      const bad: string[] = [];
      for (const r of ra) {
        const o = mb.get(keyF(r));
        if (o && same(r, o, keys)) ok.push(r);
        else bad.push(String(Object.values(r)[0]).slice(0, 60));
      }
      return { ok, bad };
    };

    // ilan eşleştirme (başlıktan)
    // Tüm ilanlar sayfa sayfa (Supabase tek sorguda en fazla 1000 satır verir; mağazada 2000+ ilan var)
    const ls: { listing_id: number; title: string; state?: string }[] = [];
    for (let off = 0; ; off += 1000) {
      const { data } = await supabase.from("shop_listings").select("listing_id, title, state").order("listing_id").range(off, off + 999);
      ls.push(...((data ?? []) as { listing_id: number; title: string; state?: string }[]));
      if (!data || data.length < 1000) break;
    }
    const listings = ls.map((l) => ({ id: l.listing_id, n: norm(l.title), active: (l.state ?? "active") === "active" }));
    const candidates = (title: string) => {
      const t = norm(title);
      if (t.length < 8) return [];
      // Görüntüde görünen kısım ilan başlığının başıyla harfi harfine aynı olmalı (büyük/küçük harf ve noktalama hariç)
      return listings.filter((l) => l.n.startsWith(t));
    };
    const matchId = (title: string) => {
      const c = candidates(title);
      return c.length === 1 ? c[0].id : null;
    };

    const report = { okRows: 0, dup: 0, ambiguous: [] as string[], unsure: [] as string[], unmatched: [] as string[], warnings: [] as string[], period: "" };
    const tok = async () => (await supabase.rpc("kopru_token_get")).data as string;

    if (kind === "istatistik") {
      // "iki": Etsy geçmişte tek gün seçtirmiyor (Custom en az 2 gün). Seçilen gün + ertesi gün aralığı yüklenir,
      // ertesi günün kayıtlı rakamları çıkarılır, kalan seçilen günün rakamı olarak kaydedilir.
      const pair = range === "iki";
      const RANGE: Record<string, string> = { dun: "yesterday", iki: "yesterday", son7: "last_7", son30: "last_30", tum: "all_time" };
      const rg = RANGE[range] ?? "yesterday";
      const ist = new Date(Date.now() + 3 * 3600_000);
      const yday = day ?? new Date(ist.getTime() - 86400_000).toISOString().slice(0, 10);
      const rows: { id: string; visits: number; favorites: number; orders: number; revenue: number }[] = [];
      let totals: StatRead["totals"] | null = null;
      // KONTROL 1: görüntüdeki dönem seçilen dönemle aynı mı (yanlış tarih seçiliyse hiçbir şey kaydedilmez)
      const PER: Record<string, RegExp> = { dun: /yesterday|dün/i, iki: /custom|özel/i, son7: /7/, son30: /30/, tum: /all\s*time|tüm/i };
      const LBL: Record<string, string> = { dun: "Dün", iki: "Custom (iki gün)", son7: "Son 7 gün", son30: "Son 30 gün", tum: "Tüm zamanlar" };
      // tablo sayfalarının görüntüsünde tarih seçici görünmez: dönemi sadece gösteren görüntülerden kontrol et
      let matched = false;
      for (const { a, b } of reads) {
        const pa = ((a as StatRead).period_seen ?? "").trim();
        const pb = ((b as StatRead).period_seen ?? "").trim();
        const seen = `${pa} ${pb}`.trim();
        if (!seen) continue;
        if (!PER[range]?.test(seen)) return NextResponse.json({ ok: false, error: `Görüntüde seçili dönem "${pa || pb}" görünüyor, sen "${LBL[range] ?? range}" seçtin. Etsy'de aynı dönemi seçip görüntüyü yeniden al. Hiçbir şey kaydedilmedi.` });
        matched = true;
      }
      if (!matched) return NextResponse.json({ ok: false, error: `Hiçbir görüntüde Etsy'de seçili dönem görünmüyor. İlk görüntüyü sayfanın en üstünden, tarih seçicisi (${LBL[range] ?? range}) görünecek şekilde al. Hiçbir şey kaydedilmedi.` });
      if (rg === "yesterday" && !pair) {
        const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
        const want = new Date(yday + "T12:00:00Z");
        const dt = (reads[0].a as StatRead).date_text.toLowerCase();
        const m = dt.match(/([a-z]{3})[a-z]*\.?\s+(\d{1,2})/);
        if (m && months.indexOf(m[1]) >= 0 && (months.indexOf(m[1]) !== want.getUTCMonth() || Number(m[2]) !== want.getUTCDate()))
          return NextResponse.json({ ok: false, error: `Görüntüdeki tarih (${(reads[0].a as StatRead).date_text}) seçtiğin günle (${yday}) aynı değil. Hiçbir şey kaydedilmedi.` });
      }
      for (const { a, b } of reads) {
        const A = a as StatRead;
        const B = b as StatRead;
        report.period = report.period || A.period_seen;
        const g = agree(A.listings, B.listings, (r) => norm(r.title), ["visits", "favorites", "orders", "revenue"]);
        report.unsure.push(...g.bad);
        for (const r of g.ok) {
          const id = matchId(r.title);
          if (!id) {
            report.unmatched.push(r.title.slice(0, 60));
            continue;
          }
          rows.push({ id: String(id), visits: r.visits ?? 0, favorites: r.favorites ?? 0, orders: r.orders ?? 0, revenue: r.revenue ?? 0 });
        }
        // özet rakamları birden fazla görüntüye dağılabilir (üst özet + aşağıdaki Shopper Stats):
        // her alan, iki okumada aynı çıktığı görüntüden alınır; farklı çıkan alan kaydedilmez
        if (A.totals) {
          for (const k of ["visits", "orders", "revenue", "conversion", "favorites", "carts"] as const) {
            const va = A.totals[k];
            const vb = B.totals?.[k];
            if (va == null) continue;
            if (vb != null && Number(va) === Number(vb)) {
              if (!totals) totals = { visits: null, orders: null, revenue: null, conversion: null, favorites: null, carts: null } as unknown as StatRead["totals"];
              if (totals[k] == null) (totals as Record<string, N>)[k] = va;
            } else if (k === "visits" || k === "orders" || k === "favorites") {
              report.warnings.push(`Özetteki ${k === "visits" ? "ziyaret" : k === "orders" ? "sipariş" : "favori"} rakamı iki okumada farklı çıktı; kaydedilmedi, görüntüyü daha net at.`);
            }
          }
        }
      }
      // İki günlük aralık: tarih kontrolü + ertesi günün kayıtlı rakamlarını çıkar
      if (pair) {
        const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
        const want = new Date(yday + "T12:00:00Z");
        const next = new Date(want.getTime() + 86400_000);
        const nday = next.toISOString().slice(0, 10);
        const txt = reads.map((r) => `${(r.a as StatRead).period_seen} ${(r.a as StatRead).date_text}`).join(" ").toLowerCase();
        const ds = [...txt.matchAll(/([a-z]{3})[a-z]*\.?\s+(\d{1,2})/g)].filter((m) => months.indexOf(m[1]) >= 0).map((m) => [months.indexOf(m[1]), Number(m[2])]);
        const okA = ds.some(([mo, d]) => mo === want.getUTCMonth() && d === want.getUTCDate());
        const okB = ds.some(([mo, d]) => mo === next.getUTCMonth() && d === next.getUTCDate());
        if (!okA || !okB) return NextResponse.json({ ok: false, error: `Görüntüde ${yday} – ${nday} aralığı görünmüyor. Etsy'de Custom ile başlangıca seçtiğin günü, bitişe ertesi günü ver. Hiçbir şey kaydedilmedi.` });
        const { data: nd } = await supabase.from("shop_daily").select("visits, orders, revenue, favorites, carts").eq("day", nday).maybeSingle();
        if (!nd) return NextResponse.json({ ok: false, error: `Önce ${nday} günü yüklenmeli (çıkarmak için onun rakamı lazım). En yeni günden geriye doğru git. Hiçbir şey kaydedilmedi.` });
        const { data: nl } = await supabase.from("listing_daily").select("listing_id, visits, favorites, orders, revenue").eq("day", nday);
        const nm = new Map(((nl ?? []) as { listing_id: number; visits: number; favorites: number; orders: number; revenue: number }[]).map((r) => [String(r.listing_id), r]));
        for (const r of rows) {
          const n = nm.get(r.id);
          if (!n) continue;
          r.visits = Math.max(0, r.visits - (n.visits ?? 0));
          r.favorites = Math.max(0, r.favorites - (n.favorites ?? 0));
          r.orders = Math.max(0, r.orders - (n.orders ?? 0));
          r.revenue = Math.max(0, Math.round((r.revenue - Number(n.revenue ?? 0)) * 100) / 100);
        }
        if (totals) {
          const sub = (a: N, b: unknown) => (a == null || b == null ? null : Math.max(0, Math.round((Number(a) - Number(b)) * 100) / 100));
          const nt = nd as Record<string, unknown>;
          totals = { visits: sub(totals.visits, nt.visits), orders: sub(totals.orders, nt.orders), revenue: sub(totals.revenue, nt.revenue), conversion: null, favorites: sub(totals.favorites, nt.favorites), carts: sub(totals.carts, nt.carts) } as StatRead["totals"];
          if (totals.visits != null && totals.orders != null && totals.visits > 0) totals.conversion = Math.round((totals.orders / totals.visits) * 1000) / 10;
        }
        report.warnings.push(`İki günlük aralıktan ${nday} günü çıkarıldı; kalan ${yday} günü olarak kaydedildi.`);
      }
      // KONTROL 2: aynı günün özeti ikinci kez geliyorsa (bilerek "yeniden" denmediyse) kaydetme
      if (rg === "yesterday" && totals) {
        const { data: had } = await supabase.from("shop_daily").select("day").eq("day", yday).maybeSingle();
        if (had && !again) return NextResponse.json({ ok: false, error: `${yday} günü zaten yüklenmiş. Düzeltmek için "Bu günü yeniden yükle" kutusunu işaretleyip tekrar gönder. Hiçbir şey kaydedilmedi.` });
      }
      // KONTROL 3: ilan toplamları ile özet tutarlı mı
      // sadece özet atıldıysa (ilan tablosu yok) bu bir eksik değil: özet kaydedilir, uyarı verilmez
      if (totals?.visits != null && rows.length === 0) report.warnings.push("✓ Mağaza özeti kaydedildi. İlan başına ziyaret de görmek istersen aynı sayfadaki ilan tablosunun sayfalarını da yapıştır.");
      if (totals?.visits != null && rows.length > 0) {
        const sv = rows.reduce((s, r) => s + r.visits, 0);
        if (sv < totals.visits * 0.9) report.warnings.push(`İlanların ziyaret toplamı (${sv}) özetteki ziyaretten (${totals.visits}) az: listenin bir sayfası eksik olabilir, sıfıra kadar olan sayfaların hepsini yapıştır.`);
      }
      if (totals?.orders != null && rows.length > 0) {
        const so = rows.reduce((s, r) => s + r.orders, 0);
        if (so > totals.orders * 2 + 2) report.warnings.push(`İlanlardaki sipariş toplamı (${so}) özetteki siparişten (${totals.orders}) çok fazla; dönem seçimini kontrol et.`);
      }
      const token = await tok();
      if (rows.length) {
        const { error } = await supabase.rpc("kopru_ingest", { p_token: token, p_range: rg, p_day: rg === "yesterday" ? yday : null, p_rows: rows });
        if (error) throw new Error("İlan rakamları yazılamadı.");
      }
      if (totals) {
        if (rg === "yesterday") {
          await supabase.from("shop_daily").upsert({ day: yday, visits: totals.visits, orders: totals.orders, revenue: totals.revenue, favorites: totals.favorites, carts: totals.carts, uploaded_at: new Date().toISOString() }, { onConflict: "owner_id,day" });
        }
        if (totals.visits == null || totals.orders == null) {
          // bu yüklemede üst özet yoksa (sadece Shopper Stats) aynı dönemin kayıtlı ziyaret/siparişi korunur
          const { data: prev } = await supabase.from("shop_totals").select("visits, orders, revenue, conversion, favorites").eq("range", rg).maybeSingle();
          if (prev) {
            totals.visits ??= prev.visits as number;
            totals.orders ??= prev.orders as number;
            totals.revenue ??= prev.revenue as number;
            totals.conversion ??= prev.conversion as number;
            totals.favorites ??= prev.favorites as number;
          }
        }
        if (totals.visits != null && totals.orders != null)
          await supabase.rpc("kopru_totals", { p_token: token, p_range: rg, p_visits: Math.round(totals.visits), p_orders: Math.round(totals.orders), p_revenue: totals.revenue ?? 0, p_conversion: totals.conversion, p_favorites: totals.favorites == null ? null : Math.round(totals.favorites) });
        if (totals.carts != null && rg !== "all_time")
          await supabase.rpc("kopru_carts", { p_token: token, p_period: rg === "yesterday" ? `gun:${yday}` : rg, p_carts: Math.round(totals.carts), p_listings: 0, p_revenue: 0 });
      }
      // KONTROL 4: "Son 7 gün" özeti, o 7 günün tek tek yüklenen "Dün" toplamlarıyla karşılaştırılır
      if (rg === "last_7" && totals?.visits != null) {
        const days = Array.from({ length: 7 }, (_, k) => new Date(ist.getTime() - (k + 1) * 86400_000).toISOString().slice(0, 10));
        const { data: sd } = await supabase.from("shop_daily").select("day, visits, orders").in("day", days);
        const have = new Map(((sd ?? []) as { day: string; visits: number | null; orders: number | null }[]).map((d) => [d.day, d]));
        const missing = days.filter((d) => !have.has(d));
        if (missing.length) report.warnings.push(`Son 7 günden ${missing.length} günün "Dün" görüntüsü eksik: ${missing.reverse().join(", ")}.`);
        else {
          const v = [...have.values()].reduce((s, d) => s + (d.visits ?? 0), 0);
          const o = [...have.values()].reduce((s, d) => s + (d.orders ?? 0), 0);
          if (v !== totals.visits || (totals.orders != null && o !== totals.orders))
            report.warnings.push(`Kontrol: 7 günlük özet ${totals.visits} ziyaret / ${totals.orders ?? "?"} sipariş, günlük yüklemelerin toplamı ${v} / ${o}. Fark var; Etsy rakamları bazen sonradan güncelliyor, en eski günü yeniden yükleyebilirsin.`);
          else report.warnings.push("✓ Kontrol: son 7 günün günlük yüklemeleri 7 günlük özetle birebir tutuyor.");
        }
      }
      await supabase.rpc("kopru_done", { p_token: token, p_range: rg, p_rows: rows.length, p_note: "ekran görüntüsü" });
      report.okRows = rows.length;
      Object.assign(report, { totals, day: rg === "yesterday" ? yday : null });
    } else if (kind === "reklam") {
      // Başı aynı olan birden fazla ilan varsa tahmin edilmez: satır eşleşmemiş kaydedilir, Veri yükleme
      // sayfasında "hangisi?" diye sorulur.
      // Etsy Ads satırındaki durum (Active / Gone) eşleştirmede kullanılır:
      // "Gone" (silinmiş) satırın harcaması aktif bir ilana yazılmaz; "Active" satır sadece aktif ilanlar arasından seçilir.
      const adMatch = (title: string, status: string) => {
        let c = candidates(title);
        const st = status.trim().toLowerCase();
        if (st === "gone" || st === "deleted" || st === "removed") c = c.filter((x) => !x.active);
        else if (st === "active" && c.some((x) => x.active)) c = c.filter((x) => x.active);
        if (c.length > 1) report.ambiguous.push(title.slice(0, 80));
        return c.length === 1 ? c[0].id : null;
      };
      const out: { title: string; listing_id: number | null; views: number; clicks: number; orders: number; revenue: number; spend: number; period: string }[] = [];
      for (const { a, b } of reads) {
        const A = a as AdRead;
        report.period = report.period || A.period_seen;
        const g = agree(A.rows, (b as AdRead).rows, (r) => norm(r.title), ["views", "clicks", "orders", "revenue", "spend"]);
        report.unsure.push(...g.bad);
        for (const r of g.ok) out.push({ title: r.title, listing_id: adMatch(r.title, r.status ?? ""), views: r.views ?? 0, clicks: r.clicks ?? 0, orders: r.orders ?? 0, revenue: r.revenue ?? 0, spend: r.spend ?? 0, period: range });
      }
      // Aynı satır iki görüntüde (sayfalar üst üste binerse) bir kez sayılır: başlık + rakamların hepsi aynıysa tekrardır.
      // (Başlığı aynı, rakamları farklı satırlar ayrı ilandır; ikisi de kalır.)
      const key = (o: (typeof out)[number]) => `${norm(o.title)}|${o.views}|${o.clicks}|${o.orders}|${o.revenue}|${o.spend}`;
      const uniq = [...new Map(out.map((o) => [key(o), o])).values()];
      // 30 dakika içindeki yüklemeler aynı oturum sayılır, üst üste eklenir (sayfa sayfa yapıştırma);
      // daha eskiyse bu dönemin eski listesi tamamen yenilenir.
      const { data: lastUp } = await supabase.from("ad_listings").select("uploaded_at").eq("period", range).order("uploaded_at", { ascending: false }).limit(1).maybeSingle();
      const sameSession = lastUp?.uploaded_at && Date.now() - new Date(lastUp.uploaded_at as string).getTime() < 30 * 60_000;
      if (!sameSession) await supabase.from("ad_listings").delete().eq("period", range);
      else {
        const { data: prev } = await supabase.from("ad_listings").select("id, title, views, clicks, orders, revenue, spend").eq("period", range);
        const have = new Set(((prev ?? []) as { title: string; views: number; clicks: number; orders: number; revenue: number; spend: number }[]).map((o) => key({ ...o, listing_id: null, period: range, revenue: Number(o.revenue), spend: Number(o.spend) })));
        for (let i = uniq.length - 1; i >= 0; i--) if (have.has(key(uniq[i]))) uniq.splice(i, 1);
      }
      if (uniq.length) await supabase.from("ad_listings").insert(uniq);
      report.okRows = uniq.length;
      report.dup = out.length - uniq.length;
      report.unmatched = out.filter((o) => !o.listing_id && !report.ambiguous.includes(o.title.slice(0, 80))).map((o) => o.title.slice(0, 60));
    } else if (kind === "kelime") {
      let n = 0;
      for (const { a, b } of reads) {
        const A = a as KwRead;
        report.period = report.period || A.period_seen;
        const g = agree(A.rows, (b as KwRead).rows, (r) => norm(r.keyword), ["views", "clicks", "orders", "revenue", "spend"]);
        report.unsure.push(...g.bad);
        const lid = A.listing_title ? matchId(A.listing_title) : null;
        if (A.listing_title) await supabase.from("ad_keywords").delete().eq("period", range).eq("listing_title", A.listing_title);
        if (g.ok.length)
          await supabase.from("ad_keywords").insert(g.ok.map((r) => ({ period: range, listing_id: lid, listing_title: A.listing_title, keyword: r.keyword, views: r.views ?? 0, clicks: r.clicks ?? 0, orders: r.orders ?? 0, revenue: r.revenue ?? 0, spend: r.spend ?? 0 })));
        n += g.ok.length;
        if (!lid && A.listing_title) report.unmatched.push(A.listing_title.slice(0, 60));
      }
      report.okRows = n;
    } else if (kind === "trend") {
      // eRank Trend Buzz → kelime bankası. Aynı okuma iki kez tutmalı; mevcut kelimelerin 12 aylık eğrisi korunur.
      const items = new Map<string, { keyword: string; searches: number; clicks: number; ctr: number; competition: number | null; chars: number; trend: unknown }>();
      const { isBlocked } = await import("@/lib/seo");
      const { loadIpTerms } = await import("@/lib/trend-data");
      const custom = await loadIpTerms(supabase);
      const blocked: string[] = [];
      let weak = 0;
      for (const { a, b } of reads) {
        const A = a as BuzzRead;
        report.period = report.period || `${A.category_seen} · ${A.timeframe_seen}`;
        const g = agree(A.rows, (b as BuzzRead).rows, (r) => norm(r.keyword), ["searches", "clicks", "ctr", "competition"]);
        report.unsure.push(...g.bad);
        for (const r of g.ok) {
          const k = norm(r.keyword);
          if (k.length < 3 || k.length > 140) continue;
          // süzgeç: marka/dizi/ünlü/mağaza adı, telif bankasındaki riskli kelimeler ve ayda 100'den az aranan (ya da bilinmeyen) kelimeler bankaya girmez
          if (r.is_name || isBlocked(k, custom)) {
            blocked.push(k);
            continue;
          }
          if ((r.searches ?? 0) < 100) {
            weak++;
            continue;
          }
          items.set(k, { keyword: k, searches: Math.round(r.searches ?? 0), clicks: Math.round(r.clicks ?? 0), ctr: Math.round(r.ctr ?? 0), competition: r.competition == null ? null : Math.round(r.competition), chars: k.length, trend: [] });
        }
      }
      const keys = [...items.keys()];
      for (let i = 0; i < keys.length; i += 200) {
        const { data: old } = await supabase.from("keyword_bank").select("keyword, trend").in("keyword", keys.slice(i, i + 200));
        for (const o of (old ?? []) as { keyword: string; trend: unknown }[]) {
          const it = items.get(o.keyword);
          if (it && Array.isArray(o.trend) && o.trend.length) it.trend = o.trend;
        }
      }
      const before = new Set<string>();
      for (let i = 0; i < keys.length; i += 200) {
        const { data: ex } = await supabase.from("keyword_bank").select("keyword").in("keyword", keys.slice(i, i + 200));
        for (const x of (ex ?? []) as { keyword: string }[]) before.add(x.keyword);
      }
      if (items.size) {
        const { data: kt } = await supabase.rpc("kw_token_get");
        const { error } = await supabase.rpc("kw_ingest", { p_token: kt as string, p_seed: `trend buzz ${range}`, p_items: [...items.values()], p_failed: false, p_note: report.period });
        if (error) throw new Error(`Kelime bankasına yazılamadı: ${error.message}`);
      }
      report.okRows = items.size;
      const added = keys.filter((k) => !before.has(k)).length;
      report.warnings.push(`${added} yeni kelime eklendi, ${items.size - added} kelimenin sayısı güncellendi.`);
      if (blocked.length) report.warnings.push(`Marka / dizi / ünlü / mağaza adı ya da telif riski olduğu için alınmadı: ${blocked.slice(0, 15).join(", ")}${blocked.length > 15 ? "…" : ""}`);
      if (weak) report.warnings.push(`${weak} kelime ayda 100'den az arandığı (ya da sayısı bilinmediği) için alınmadı.`);
    } else {
      const out: { period: string; term: string; visits: number }[] = [];
      for (const { a, b } of reads) {
        const A = a as TermRead;
        report.period = report.period || A.period_seen;
        const g = agree(A.rows, (b as TermRead).rows, (r) => norm(r.term), ["visits"]);
        report.unsure.push(...g.bad);
        out.push(...g.ok.map((r) => ({ period: range, term: norm(r.term), visits: r.visits ?? 0 })));
      }
      await supabase.from("search_terms").delete().eq("period", range);
      if (out.length) await supabase.from("search_terms").insert(out);
      report.okRows = out.length;
    }
    await supabase.from("data_uploads").insert({ kind, period: range, summary: { okRows: report.okRows, ozet: !!(report as { totals?: unknown }).totals, unsure: report.unsure.length, unmatched: report.unmatched.length, images: files.length } });
    return NextResponse.json({ ok: true, report });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Okunamadı, tekrar dene." });
  }
}
