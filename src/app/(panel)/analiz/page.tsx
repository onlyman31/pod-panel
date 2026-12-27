import { createClient } from "@/lib/supabase/server";
import type { ListingRow, Stat } from "@/lib/shop-analysis";
import { getAnalysisCache, setAnalysisCache } from "@/lib/analysis-cache";
import { AnalysisView, type AdKw, type AdRow, type Props as AnalysisProps } from "./analysis-view";
import { cleanCover, type CoverCheck } from "@/lib/cover-check";
import { trackFix, type FixTrack } from "@/lib/fix-track";

export const dynamic = "force-dynamic";

const PERIODS: Record<string, number> = { "7": 7, "30": 30 };
const STAT_RANGE: Record<string, string> = { bugun: "today", "7": "last_7", "30": "last_30", tum: "all_time" };
const TOTAL_RANGE: Record<string, string> = { bugun: "today", dun: "yesterday", "7": "last_7", "30": "last_30", tum: "all_time" };

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const nowMs = () => Date.now();

/** Supabase 1000 satır sınırı: sayfaları 4'erli paralel çeker (sıra korunur) */
async function fetchAll<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < 50_000; from += 4000) {
    const pages = await Promise.all([0, 1, 2, 3].map((k) => q(from + k * 1000, from + k * 1000 + 999)));
    let done = false;
    for (const { data } of pages) {
      if (!data?.length) {
        done = true;
        break;
      }
      out.push(...data);
      if (data.length < 1000) {
        done = true;
        break;
      }
    }
    if (done) break;
  }
  return out;
}

// Etsy'deki toplam satış sayısı: her sayfa açılışında Etsy'ye gitmesin (10 dk önbellek)
const soldCache = new Map<string, { n: number | null; at: number }>();
async function getSoldCount(): Promise<number | null> {
  try {
    const { etsyCreds, etsyFetch } = await import("@/lib/etsy");
    const c = await etsyCreds();
    if (!c.shop_id) return null;
    const hit = soldCache.get(String(c.shop_id));
    if (hit && Date.now() - hit.at < 600_000) return hit.n;
    const n = (await etsyFetch<{ transaction_sold_count?: number }>(`/shops/${c.shop_id}`)).transaction_sold_count ?? null;
    soldCache.set(String(c.shop_id), { n, at: Date.now() });
    return n;
  } catch {
    return null;
  }
}

export default async function AnalysisPage({ searchParams }: { searchParams: Promise<{ donem?: string }> }) {
  const sp = await searchParams;
  const period = sp.donem && (PERIODS[sp.donem] || sp.donem === "dun" || sp.donem === "bugun") ? sp.donem : "tum";
  const supabase = await createClient();

  // 5 dk hafıza: veri değişmediyse hesaplanmış sayfa doğrudan gelir (sürüm = son çekim / sipariş / düzeltme / yükleme / kapak / rozet)
  const { data: who } = await supabase.auth.getUser();
  const one = (t: string, c: string) => supabase.from(t).select(c).order(c, { ascending: false }).limit(1).maybeSingle();
  const vers = await Promise.all([
    one("shop_listings", "synced_at"),
    one("etsy_tx", "created_at"),
    one("listing_edits", "created_at"),
    one("data_uploads", "created_at"),
    one("listing_cover_checks", "checked_at"),
    one("listing_badges", "fetched_at"),
    one("listing_snapshots", "day"),
  ]);
  const version = vers.map((v) => JSON.stringify(v.data ?? null)).join("|");
  const cacheKey = `${who.user?.id ?? "?"}|${period}`;
  const hit = getAnalysisCache<AnalysisProps>(cacheKey, version);
  if (hit) return <AnalysisView {...hit} />;

  // Birbirine bağlı olmayan sorgular aynı anda başlar (sayfa daha hızlı açılır)
  const pFirstSnap = supabase.from("listing_snapshots").select("day").order("day", { ascending: true }).limit(1).maybeSingle();
  const pAtRow = supabase.from("listing_stats").select("fetched_at").eq("range", "all_time").order("fetched_at", { ascending: false }).limit(1).maybeSingle();
  const pTdRow = supabase.from("listing_stats").select("fetched_at").eq("range", "today").order("fetched_at", { ascending: false }).limit(1).maybeSingle();
  const pTot0 = supabase.from("shop_totals").select("visits, orders, revenue, conversion, favorites, fetched_at").eq("range", TOTAL_RANGE[period] ?? "all_time").maybeSingle();
  const pTdTot = supabase.from("shop_totals").select("visits, orders, revenue, favorites, fetched_at").eq("range", "today").maybeSingle();
  const pCarts = supabase.from("shop_carts").select("period, carts, listings, revenue");
  const pDsrc = supabase.from("designs").select("card_id, ref_id, etsy").not("etsy->listingId", "is", null).limit(3000);
  const pAdl = supabase.from("ad_listings").select("period, listing_id, title, views, clicks, orders, revenue, spend, uploaded_at").order("spend", { ascending: false }).limit(200);
  const pAdk = supabase.from("ad_keywords").select("id, period, listing_id, listing_title, keyword, views, clicks, orders, revenue, spend, closed, uploaded_at").order("spend", { ascending: false }).limit(500);
  const pBdg = supabase.from("listing_badges").select("listing_id, badges");
  const pCov = supabase.from("listing_cover_checks").select("listing_id, verdict, notes, checked_at");
  const pLastRun = supabase.from("kopru_runs").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const pSold: Promise<number | null> = period !== "tum" ? Promise.resolve(null) : getSoldCount();
  type SRow0 = { listing_id: number; range: string; visits: number; favorites: number; orders: number; revenue: number };
  const ranges0 = [...new Set([STAT_RANGE[period] ?? "all_time", "all_time"])];
  const pSrows = period === "dun" ? Promise.resolve([] as SRow0[]) : fetchAll<SRow0>((a, b) => supabase.from("listing_stats").select("listing_id, range, visits, favorites, orders, revenue").in("range", ranges0).order("listing_id").range(a, b));

  // sipariş kayıtları ve düzeltme geçmişi de baştan, paralel çekilir
  const pTxs = fetchAll<{ listing_id: number | null; receipt_id: number; quantity: number; price: number; created_at: string }>((a, b) =>
    supabase.from("etsy_tx").select("listing_id, receipt_id, quantity, price, created_at").order("transaction_id").range(a, b),
  );
  const pEdits = fetchAll<{ listing_id: number; kind: string; created_at: string }>((a, b) =>
    supabase.from("listing_edits").select("listing_id, kind, created_at").order("created_at").range(a, b),
  );
  const pKw = Promise.all([
    supabase.from("keyword_bank").select("keyword", { count: "exact", head: true }),
    supabase.from("keyword_seeds").select("seed", { count: "exact", head: true }).neq("status", "pending"),
    supabase.from("keyword_seeds").select("seed", { count: "exact", head: true }).eq("status", "pending"),
  ]);
  const rows = await fetchAll<ListingRow & { synced_at: string }>((a, b) =>
    supabase
      .from("shop_listings")
      .select("listing_id, state, title, tags, views, favorites, price, sku, image_url, url, etsy_created_at, ends_at, synced_at")
      .in("state", ["active", "draft"])
      .order("listing_id")
      .range(a, b),
  );
  const lastSync = rows.reduce((m, r) => (r.synced_at > m ? r.synced_at : m), "");
  // tarayıcıya giden veri küçülsün: ilan linki ilan numarasından kurulur, senkron zamanı satırda gerekmez
  for (const r of rows as (ListingRow & { synced_at?: string })[]) {
    delete r.synced_at;
    r.url = null;
  }

  // Dönem: iki günlük kayıt arasındaki fark. Kayıt yeterince eski değilse en eski kayıttan bu yana.
  let base: Record<number, { v: number; f: number }> | null = null;
  let baseDay: string | null = null;
  const { data: firstSnap } = await pFirstSnap;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  if (PERIODS[period] && firstSnap?.day && firstSnap.day < today) {
    const cutoff = daysAgo(PERIODS[period]);
    const { data: d } = await supabase.from("listing_snapshots").select("day").gte("day", cutoff).order("day", { ascending: true }).limit(1).maybeSingle();
    if (d?.day && d.day < today) {
      baseDay = d.day as string;
      const snaps = await fetchAll<{ listing_id: number; views: number; favorites: number }>((a, b) =>
        supabase.from("listing_snapshots").select("listing_id, views, favorites").eq("day", baseDay!).order("listing_id").range(a, b),
      );
      base = Object.fromEntries(snaps.map((s) => [s.listing_id, { v: s.views, f: s.favorites }]));
    }
  }

  // Köprü (Etsy İstatistik): dönem + tüm zamanlar
  type SRow = { listing_id: number; range: string; visits: number; favorites: number; orders: number; revenue: number };
  const srows: SRow[] = await pSrows;
  const pick = (r: SRow): Stat => ({ visits: r.visits, favorites: r.favorites, orders: r.orders, revenue: Number(r.revenue) });
  const stats: Record<number, Stat> = {};
  const all: Record<number, Stat> = {};
  for (const r of srows) {
    if (r.range === "all_time") all[r.listing_id] = pick(r);
    if (r.range === (STAT_RANGE[period] ?? "all_time")) stats[r.listing_id] = pick(r);
  }
  // Tüm zamanlar = son tam çekim (çekildiği günün kısmi rakamı düşülür) + sonraki günlerin "Dün" yüklemeleri (çift sayım yok)
  const istDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(iso));
  const { data: atRow } = await pAtRow;
  let addFrom: string | null = null;
  let subToday = false;
  if (atRow?.fetched_at) {
    const { data: tdRow } = await pTdRow;
    subToday = !!tdRow?.fetched_at && Math.abs(new Date(tdRow.fetched_at as string).getTime() - new Date(atRow.fetched_at as string).getTime()) < 15 * 60_000;
    const d0 = istDay(atRow.fetched_at as string);
    addFrom = subToday ? d0 : new Date(new Date(d0 + "T12:00:00Z").getTime() + 86400_000).toISOString().slice(0, 10);
    const later = await fetchAll<{ listing_id: number; visits: number; favorites: number; orders: number; revenue: number }>((a, b) =>
      supabase.from("listing_daily").select("listing_id, visits, favorites, orders, revenue").gte("day", addFrom!).order("listing_id").range(a, b),
    );
    if (later.length) {
      if (subToday) {
        const td = await fetchAll<SRow>((a, b) => supabase.from("listing_stats").select("listing_id, range, visits, favorites, orders, revenue").eq("range", "today").order("listing_id").range(a, b));
        for (const r of td) {
          const x = all[r.listing_id];
          if (x) all[r.listing_id] = { visits: Math.max(0, x.visits - r.visits), favorites: Math.max(0, x.favorites - r.favorites), orders: Math.max(0, x.orders - r.orders), revenue: Math.max(0, x.revenue - Number(r.revenue)) };
        }
      }
      for (const r of later) {
        const x = all[r.listing_id] ?? { visits: 0, favorites: 0, orders: 0, revenue: 0 };
        all[r.listing_id] = { visits: x.visits + r.visits, favorites: x.favorites + r.favorites, orders: x.orders + r.orders, revenue: x.revenue + Number(r.revenue) };
      }
      if (period === "tum") for (const k of Object.keys(all)) stats[Number(k)] = all[Number(k)];
    } else addFrom = null;
  }
  let statDay: string | null = null;
  if (period === "dun") {
    const { data: last } = await supabase.from("listing_daily").select("day").order("day", { ascending: false }).limit(1).maybeSingle();
    statDay = (last?.day as string) ?? null;
    if (statDay) {
      const d = await fetchAll<{ listing_id: number; visits: number; favorites: number; orders: number; revenue: number }>((a, b) =>
        supabase.from("listing_daily").select("listing_id, visits, favorites, orders, revenue").eq("day", statDay!).order("listing_id").range(a, b),
      );
      for (const r of d) stats[r.listing_id] = { visits: r.visits, favorites: r.favorites, orders: r.orders, revenue: Number(r.revenue) };
    }
    const allRows = await fetchAll<SRow>((a, b) => supabase.from("listing_stats").select("listing_id, range, visits, favorites, orders, revenue").eq("range", "all_time").order("listing_id").range(a, b));
    for (const r of allRows) all[r.listing_id] = pick(r);
  }
  const { data: tot0 } = await pTot0;
  let tot = tot0;
  // tüm zamanlar kartı: aynı kural (son tam çekim − o günün kısmı + sonraki günlük özetler)
  if (tot0 && (TOTAL_RANGE[period] ?? "all_time") === "all_time" && tot0.fetched_at) {
    const { data: tdTot } = await pTdTot;
    const same = !!tdTot?.fetched_at && Math.abs(new Date(tdTot.fetched_at as string).getTime() - new Date(tot0.fetched_at as string).getTime()) < 15 * 60_000;
    const d0 = istDay(tot0.fetched_at as string);
    const from = same ? d0 : new Date(new Date(d0 + "T12:00:00Z").getTime() + 86400_000).toISOString().slice(0, 10);
    const { data: sd } = await supabase.from("shop_daily").select("visits, orders, revenue, favorites").gte("day", from);
    const days = (sd ?? []) as { visits: number | null; orders: number | null; revenue: number | null; favorites: number | null }[];
    if (days.length) {
      const sum = (k: "visits" | "orders" | "revenue" | "favorites") => days.reduce((s, d) => s + Number(d[k] ?? 0), 0);
      const sub = (k: "visits" | "orders" | "revenue" | "favorites") => (same && tdTot ? Number(tdTot[k] ?? 0) : 0);
      tot = { ...tot0, visits: (tot0.visits as number) - sub("visits") + sum("visits"), orders: (tot0.orders as number) - sub("orders") + sum("orders"), revenue: Number(tot0.revenue) - sub("revenue") + sum("revenue"), favorites: tot0.favorites == null ? null : (tot0.favorites as number) - sub("favorites") + sum("favorites") };
    }
  }
  // ── KESİN VERİ (Etsy API) ──
  // Sipariş + gelir: Etsy sipariş kayıtları (Finans'la aynı). Görüntülenme + favori: günlük API kayıtlarının farkı.
  // Ekran görüntüsünden gelen sayılar bunların yerine geçmez.
  const dayStart = (d: string) => new Date(`${d}T00:00:00+03:00`).getTime();
  const yday = new Date(dayStart(today) - 12 * 3600_000).toISOString().slice(0, 10);
  const win: [number, number] | null =
    period === "tum" ? null : period === "dun" ? [dayStart(yday), dayStart(today)] : period === "bugun" ? [dayStart(today), nowMs() + 1] : [nowMs() - PERIODS[period] * 86_400_000, nowMs() + 1];
  const txs = await pTxs;
  if (!tot) tot = { visits: null, orders: 0, revenue: 0, conversion: null, favorites: null, fetched_at: null } as unknown as typeof tot;
  if (txs.length) {
    const zero = (): Stat => ({ visits: 0, favorites: 0, orders: 0, revenue: 0 });
    const allTx: Record<number, { o: number; r: number }> = {};
    const perTx: Record<number, { o: number; r: number }> = {};
    const rcpt = new Set<number>();
    let tR = 0;
    for (const t of txs) {
      if (!t.listing_id) continue;
      const q = Number(t.quantity) || 1;
      const rv = q * Number(t.price);
      const a = (allTx[t.listing_id] ??= { o: 0, r: 0 });
      a.o += q;
      a.r += rv;
      const ts = new Date(t.created_at).getTime();
      if (!win || (ts >= win[0] && ts < win[1])) {
        const p = (perTx[t.listing_id] ??= { o: 0, r: 0 });
        p.o += q;
        p.r += rv;
        rcpt.add(t.receipt_id);
        tR += rv;
      }
    }
    const lastTs: Record<number, number> = {};
    for (const t of txs) if (t.listing_id) lastTs[t.listing_id] = Math.max(lastTs[t.listing_id] ?? 0, new Date(t.created_at).getTime());
    const nowT = nowMs();
    for (const r of rows) {
      const id = r.listing_id;
      r.last_sale_days = lastTs[id] ? Math.floor((nowT - lastTs[id]) / 86_400_000) : null;
      all[id] = { ...(all[id] ?? zero()), orders: allTx[id]?.o ?? 0, revenue: Math.round((allTx[id]?.r ?? 0) * 100) / 100 };
      stats[id] = { ...(stats[id] ?? zero()), orders: perTx[id]?.o ?? 0, revenue: Math.round((perTx[id]?.r ?? 0) * 100) / 100 };
    }
    // sipariş = Etsy'deki gibi sipariş (fiş) sayısı; ilan satırlarında adet
    if (tot) tot = { ...tot, orders: rcpt.size, revenue: Math.round(tR * 100) / 100 };
  }
  // görüntülenme + favori: dönem başındaki API kaydı ile bugünkü sayı arasındaki fark
  let snapBase = base;
  if (period === "dun") {
    const prev = await fetchAll<{ listing_id: number; views: number; favorites: number }>((a, b) =>
      supabase.from("listing_snapshots").select("listing_id, views, favorites").eq("day", yday).order("listing_id").range(a, b),
    );
    const cur = await fetchAll<{ listing_id: number; views: number; favorites: number }>((a, b) =>
      supabase.from("listing_snapshots").select("listing_id, views, favorites").eq("day", today).order("listing_id").range(a, b),
    );
    if (prev.length && cur.length) {
      const pm = Object.fromEntries(prev.map((x) => [x.listing_id, x]));
      snapBase = null;
      const dunBase: Record<number, { v: number; f: number }> = {};
      let tv = 0;
      let tf = 0;
      for (const c of cur) {
        const p = pm[c.listing_id];
        if (!p) continue;
        const v = Math.max(0, c.views - p.views);
        const f = Math.max(0, c.favorites - p.favorites);
        stats[c.listing_id] = { ...(stats[c.listing_id] ?? { visits: 0, favorites: 0, orders: 0, revenue: 0 }), favorites: f };
        dunBase[c.listing_id] = { v: c.views - v, f: c.favorites - f };
        tv += v;
        tf += f;
      }
      if (tot) tot = { ...tot, favorites: (tot.favorites as number | null) ?? tf };
      void tv;
      base = dunBase;
    }
  }
  if (snapBase && period !== "dun") {
    let tv = 0;
    let tf = 0;
    for (const r of rows) {
      const b0 = snapBase[r.listing_id];
      if (!b0) continue;
      const v = Math.max(0, (r.views ?? 0) - b0.v);
      const f = Math.max(0, (r.favorites ?? 0) - b0.f);
      stats[r.listing_id] = { ...(stats[r.listing_id] ?? { visits: 0, favorites: 0, orders: 0, revenue: 0 }), favorites: f };
      tv += v;
      tf += f;
    }
    if (tot) tot = { ...tot, favorites: (tot.favorites as number | null) ?? tf };
    void tv;
  }
  if (period === "tum") {
    // tüm zamanlar: Etsy'nin ilan başına toplam görüntülenme ve favori sayısı (API)
    let tv = 0;
    let tf = 0;
    for (const r of rows) {
      const v = r.views ?? 0;
      const f = r.favorites ?? 0;
      stats[r.listing_id] = { ...(stats[r.listing_id] ?? { visits: 0, favorites: 0, orders: 0, revenue: 0 }), favorites: f };
      all[r.listing_id] = { ...(all[r.listing_id] ?? { visits: 0, favorites: 0, orders: 0, revenue: 0 }), favorites: f };
      void v;
      tv += v;
      tf += f;
    }
    if (tot) tot = { ...tot, favorites: (tot.favorites as number | null) ?? tf };
    void tv;
  }
  const { data: carts } = await pCarts;
  // Kaynak: panelden çıkan ilanlar nereden geldi (trend / referans / ürün ailesi-grup)
  const { data: dsrc } = await pDsrc;
  const refIds = [...new Set(((dsrc ?? []) as { ref_id: string | null }[]).map((d) => d.ref_id).filter((x): x is string => !!x))];
  const winnerRefs = new Set<string>();
  const groupRefs = new Set<string>();
  const chunks: string[][] = [];
  for (let i = 0; i < refIds.length; i += 200) chunks.push(refIds.slice(i, i + 200));
  for (const { data: rr } of await Promise.all(chunks.map((c) => supabase.from("design_refs").select("id, analysis").in("id", c))))
    for (const r of (rr ?? []) as { id: string; analysis: { winner?: unknown; mode?: string } | null }[]) {
      if (r.analysis?.mode === "grup") groupRefs.add(r.id);
      else if (r.analysis?.winner) winnerRefs.add(r.id);
    }
  const sources: Record<number, "trend" | "referans" | "aile" | "grup"> = {};
  for (const d of (dsrc ?? []) as { card_id: string | null; ref_id: string | null; etsy: { listingId?: number } | null }[]) {
    const lid = d.etsy?.listingId;
    if (!lid) continue;
    sources[lid] = d.ref_id ? (groupRefs.has(d.ref_id) ? "grup" : winnerRefs.has(d.ref_id) ? "aile" : "referans") : d.card_id ? "trend" : sources[lid] ?? "trend";
  }
  // Reklam (Veri yükleme'den)
  const [{ data: adl }, { data: adk }, [{ count: kwBank }, { count: kwDone }, { count: kwWait }]] = await Promise.all([pAdl, pAdk, pKw]);
  // tablo henüz yoksa (göç çalışmadıysa) boş döner
  const { data: bdg } = await pBdg;
  const badges: Record<number, string[]> = {};
  for (const b of (bdg ?? []) as { listing_id: number; badges: string[] }[]) if (b.badges?.length) badges[b.listing_id] = b.badges;
  const { data: lastRun } = await pLastRun;
  const hasStats = Object.keys(all).length > 0;
  // Etsy'nin mağaza sayfasında yazan toplam satış ("255 sales") — sadece tüm zamanlarda gösterilir
  const soldCount = await pSold;

  // tablo henüz kurulmadıysa (SQL çalıştırılmadıysa) hata vermez, boş gelir
  // düzeltme takibi: Düzelt sayfasında değiştirilen ilanların öncesi / sonrası
  const edits = await pEdits;
  const fixes: Record<number, FixTrack> = {};
  if (edits.length) {
    const ids = [...new Set(edits.map((e) => e.listing_id))];
    const snapsE = await fetchAll<{ listing_id: number; day: string; views: number; favorites: number }>((a, b) =>
      supabase.from("listing_snapshots").select("listing_id, day, views, favorites").in("listing_id", ids.slice(0, 900)).order("day").range(a, b),
    );
    const byL = (id: number) => snapsE.filter((x) => x.listing_id === id);
    const salesBy: Record<number, number[]> = {};
    for (const t of txs) if (t.listing_id) (salesBy[t.listing_id] ??= []).push(new Date(t.created_at).getTime());
    const nowT = nowMs();
    for (const id of ids) {
      const f = trackFix({ edits: edits.filter((e) => e.listing_id === id), snaps: byL(id), sales: salesBy[id] ?? [], now: nowT });
      if (f) {
        // erken işaret (renk 7. günde verilir): düzeltmeden bu yana gelen satış, favori ve görüntülenme
        const t0 = new Date(f.at).getTime();
        const d0 = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(f.at));
        const sn = byL(id);
        const before = [...sn].reverse().find((x) => x.day <= d0) ?? sn[0];
        const last = sn[sn.length - 1];
        const row = rows.find((r) => r.listing_id === id);
        const vNow = row?.views ?? last?.views ?? 0;
        const fNow = row?.favorites ?? last?.favorites ?? 0;
        f.since = {
          sales: (salesBy[id] ?? []).filter((t) => t >= t0).length,
          views: before ? Math.max(0, vNow - before.views) : null,
          favs: before ? Math.max(0, fNow - before.favorites) : null,
        };
        fixes[id] = f;
      }
    }
    for (const r of rows) r.fix = fixes[r.listing_id] ?? null;
  }
  const covers = Object.fromEntries((((await pCov).data ?? []) as CoverCheck[]).map((c) => [c.listing_id, cleanCover(c)]));

  const props: AnalysisProps = {
    rows: rows,
    lastSync: lastSync,
    period: period,
    base: base,
    baseDay: baseDay,
    firstSnap: (firstSnap?.day as string) ?? null,
    stats: hasStats || txs.length || period === "dun" ? stats : null,
    all: hasStats || txs.length ? all : null,
    statDay: statDay,
    carts: (carts ?? []) as { period: string; carts: number; listings: number; revenue: number }[],
    lastKopru: (lastRun?.created_at as string) ?? null,
    soldCount: soldCount,
    badges: badges,
    sources: sources,
    ads: (adl ?? []) as AdRow[],
    adKeywords: (adk ?? []) as AdKw[],
    covers: covers,
    kw: { bank: kwBank ?? 0, done: kwDone ?? 0, wait: kwWait ?? 0 },
    totals: tot ? { visits: (tot.visits as number | null) ?? null, orders: tot.orders as number, revenue: Number(tot.revenue), conversion: tot.conversion == null ? null : Number(tot.conversion), favorites: (tot.favorites as number | null) ?? null } : null,
  };
  setAnalysisCache(cacheKey, version, props);
  return <AnalysisView {...props} />;
}
