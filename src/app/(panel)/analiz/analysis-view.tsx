"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { unEntity, ageDays, daysLeft, diagnose, isDead, statusHelp, scoreListing, statusOf, swapSuggestions, tagPool, toCsv, type ListingRow, type Row, type Stat, type TagStat } from "@/lib/shop-analysis";
import { coverCat, COVER_CATS, type CoverCat } from "@/lib/cover-check";
import { checkCovers, familyOf, finishSync, setBadges, syncListingsPage, syncSalesTx, type CoverCheck, type FamilyMember } from "./actions";
import { applySwap, checkSwap, type SwapCheck } from "./swap-actions";

type Cart = { period: string; carts: number; listings: number; revenue: number };
export type Props = {
  rows: ListingRow[];
  lastSync: string;
  period: string;
  base: Record<number, { v: number; f: number }> | null;
  baseDay: string | null;
  firstSnap: string | null;
  stats: Record<number, Stat> | null;
  all: Record<number, Stat> | null;
  statDay: string | null;
  carts: Cart[];
  lastKopru: string | null;
  soldCount?: number | null;
  badges?: Record<number, string[]>;
  sources?: Record<number, "trend" | "referans" | "aile" | "grup">;
  ads?: AdRow[];
  adKeywords?: AdKw[];
  covers?: Record<number, CoverCheck>;
  /** eRank kelime bankası ve doğrulama sırası */
  kw?: { bank: number; done: number; wait: number };
  totals: { visits: number | null; orders: number; revenue: number; conversion: number | null; favorites: number | null } | null;
};

const QUICK: { id: string; emoji: string; label: string; test: (r: Row) => boolean; soon?: boolean }[] = [
  { id: "tum", emoji: "📋", label: "Tüm ilanlar", test: () => true },
  { id: "satis", emoji: "💰", label: "Satış alanlar", test: (r: Row) => (r.all?.orders ?? 0) > 0 },
  { id: "olu", emoji: "😴", label: "30+ gün, hiç görüntülenme ve favori yok", test: (r: Row) => r.state === "active" && r.age >= 30 && isDead(r) },
  { id: "fav", emoji: "💔", label: "30+ gün, hiç favori yok", test: (r: Row) => r.state === "active" && r.age >= 30 && r.favorites === 0 },
  { id: "ilgi", emoji: "🛒", label: "İlgi var, satış yok / dönüşüm düşük", test: (r: Row) => interestAlert(r) !== null },
  { id: "seo", emoji: "📝", label: "Zayıf başlık / etiket", test: (r: Row) => r.state === "active" && r.score < 50 },
  { id: "taslak", emoji: "🗂", label: "Taslaklar", test: (r: Row) => r.state === "draft" },
  { id: "duzelt", emoji: "✏️", label: "Düzeltilenler", test: (r: Row) => !!r.fix },
];

const FCOL: Record<string, { bg: string; border: string; solid: string }> = {
  olu: { bg: "#fff1ea", border: "#f6cdb8", solid: "#d9542b" },
  fav: { bg: "#fdeef3", border: "#f4c4d4", solid: "#c2416e" },
  ilgi: { bg: "#eef6ff", border: "#bcd8f7", solid: "#1f6fb2" },
  seo: { bg: "#fff7e0", border: "#f1dc9c", solid: "#b7860b" },
  taslak: { bg: "#eef1f6", border: "#d5dbe6", solid: "#4b5563" },
  tum: { bg: "#edf3fe", border: "#c7d7f6", solid: "#2f6fdb" },
  satis: { bg: "#e9f7ef", border: "#bfe3cf", solid: "#0f7a4a" },
  duzelt: { bg: "#f1ecfd", border: "#d9cbf7", solid: "#6d4ad8" },
};

const FIX_UI: Record<string, { label: string; cls: string }> = {
  bekle: { label: "Veri bekliyor", cls: "bg-[#eef1f6] text-[#4b5563]" },
  iyi: { label: "Yükseliyor ↑", cls: "bg-ok-bg text-ok" },
  ayni: { label: "Aynı →", cls: "bg-[#fff6dc] text-[#92650a]" },
  kotu: { label: "Düşüyor ↓", cls: "bg-warn-bg text-warn" },
};

export type AdRow = { period: string; listing_id: number | null; title: string; views: number; clicks: number; orders: number; revenue: number; spend: number; uploaded_at: string };
export type AdKw = { id: number; period: string; listing_id: number | null; listing_title: string; keyword: string; views: number; clicks: number; orders: number; revenue: number; spend: number; closed: boolean; uploaded_at: string };

type SortKey = "age" | "views" | "favorites" | "score" | "conv" | "visits" | "orders" | "revenue";
/** Dönüşüm: ziyaretin yüzde kaçı siparişe döndü (köprü verisi; 20 ziyaretten azsa güvenilmez) */
const conv = (r: Row) => (r.st && r.st.visits > 0 ? (r.st.orders / r.st.visits) * 100 : -1);
const nf = new Intl.NumberFormat("tr-TR");

/**
 * İlgi var ama satış yok / dönüşüm düşük: tüm zamanlar verisiyle (ilan başına sepet sayısını Etsy göstermiyor,
 * o yüzden favori + ziyaret + sipariş). Dönen metin uyarının nedeni; null ise uyarı yok.
 */
export function interestAlert(r: Row): { reason: string; kind: "nosale" | "lowconv" } | null {
  if (r.state !== "active" || !r.all) return null;
  const fav = Math.max(r.all.favorites, r.favorites);
  const { visits, orders } = r.all;
  if (orders === 0 && (fav >= 5 || visits >= 40)) return { kind: "nosale", reason: `${fav} favori, ${visits} ziyaret, hiç satış yok` };
  if (orders > 0 && visits >= 60 && (orders / visits) * 100 < 1) return { kind: "lowconv", reason: `${visits} ziyaretten ${orders} satış (dönüşüm %${((orders / visits) * 100).toFixed(1)})` };
  if (orders > 0 && fav >= 15 && fav / orders >= 15) return { kind: "lowconv", reason: `${fav} favoriye ${orders} satış` };
  return null;
}
const tone: Record<string, string> = {
  warn: "bg-warn-bg text-warn",
  mid: "bg-[#fff6dc] text-[#92650a]",
  ok: "bg-ok-bg text-ok",
  gray: "bg-[#eef0f4] text-muted",
};

function downloadCsv(name: string, csv: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

type PeriodData = Pick<Props, "period" | "base" | "baseDay" | "stats" | "all" | "statDay" | "totals" | "soldCount">;
const PERIOD_IDS = ["bugun", "dun", "7", "30", "tum"];
const periodUrl = (id: string) => (id === "tum" ? "/analiz" : `/analiz?donem=${id}`);

export function AnalysisView({ rows: raw, lastSync, period: period0, base: base0, baseDay: baseDay0, firstSnap, stats: stats0, all: all0, statDay: statDay0, carts, totals: totals0, soldCount: soldCount0, badges: badges0 = {}, sources = {}, ads = [], adKeywords = [], covers: covers0 = {}, kw }: Props) {
  // Dönem düğmeleri (Ercan: "dün, bugün, 7 gün çok yavaş geçiyor"): sayfa yeniden yüklenmez; döneme bağlı rakamlar arka planda
  // önceden çekilir, tıklayınca anında değişir. Sunucudan yeni veri gelirse (Etsy'den çek sonrası) hafıza sıfırlanır.
  const fromProps: PeriodData = { period: period0, base: base0, baseDay: baseDay0, stats: stats0, all: all0, statDay: statDay0, totals: totals0, soldCount: soldCount0 };
  const [pd, setPd] = useState<PeriodData>(fromProps);
  const [srcStats, setSrcStats] = useState(stats0);
  const [srcRows, setSrcRows] = useState(raw);
  const pdCache = useRef(new Map<string, PeriodData>());
  const [pdGen, setPdGen] = useState(0);
  if (srcStats !== stats0 || srcRows !== raw) {
    setSrcStats(stats0);
    setSrcRows(raw);
    setPd(fromProps);
    setPdGen((g) => g + 1);
  }
  const [pdLoading, setPdLoading] = useState<string | null>(null);
  const [, startPd] = useTransition();
  const loadPd = async (id: string): Promise<PeriodData | null> => {
    const hit = pdCache.current.get(id);
    if (hit) return hit;
    const r = await fetch(`/api/analiz/donem?donem=${id}`, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return null;
    const j = (await r.json().catch(() => null)) as PeriodData | null;
    if (j && j.period === id) pdCache.current.set(id, j);
    return j && j.period === id ? j : null;
  };
  useEffect(() => {
    pdCache.current = new Map([[period0, { period: period0, base: base0, baseDay: baseDay0, stats: stats0, all: all0, statDay: statDay0, totals: totals0, soldCount: soldCount0 }]]);
    let stop = false;
    // diğer dönemler sırayla, sayfa açıldıktan biraz sonra (sunucuyu boğmadan)
    const t = setTimeout(async () => {
      for (const id of PERIOD_IDS) {
        if (stop) break;
        if (!pdCache.current.has(id)) await loadPd(id);
      }
    }, 800);
    return () => {
      stop = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdGen]);
  const switchPeriod = async (id: string) => {
    if (id === pd.period) return;
    window.history.replaceState(null, "", periodUrl(id));
    const hit = pdCache.current.get(id);
    if (hit) {
      startPd(() => setPd(hit));
      return;
    }
    setPdLoading(id);
    const d = await loadPd(id);
    setPdLoading(null);
    if (d) startPd(() => setPd(d));
    else window.location.assign(periodUrl(id));
  };
  const { period, base, baseDay, stats, all, statDay, totals, soldCount } = pd;
  const [badges, setBdg] = useState<Record<number, string[]>>(badges0);
  const router = useRouter();
  const [tab, setTab] = useState<"ilan" | "kelime" | "reklam" | "kaynak">("ilan");
  const [quick, setQuick] = useState<string | null>("tum");
  // kapak kontrolü: sadece sen basınca çalışır, Etsy'de bir şey değiştirmez
  const [covers, setCovers] = useState<Record<number, CoverCheck>>(covers0);
  const [coverRun, setCoverRun] = useState<{ done: number; total: number; err?: string } | null>(null);
  const coverStop = useRef(false);
  const [coverPick, setCoverPick] = useState<CoverCat | null>(null);
  // durum filtresi (Satış yapıyor, Satışı durdu, Ölü ilan…)
  const [statusPick, setStatusPick] = useState<string>("");
  const [q, setQ] = useState("");
  const [minAge, setMinAge] = useState("");
  const [maxViews, setMaxViews] = useState("");
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: "age", dir: -1 });
  const [page, setPage] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const [only, setOnly] = useState<{ label: string; ids: Set<number> } | null>(null);
  const [drawerTab, setDrawerTab] = useState<"neden" | "etiket">("neden");
  const [tip, setTip] = useState<{ x: number; y: number; title: string; meaning: string; advice: string } | null>(null);
  const [sync, setSync] = useState<{ done: number; total: number; msg?: string; err?: boolean } | null>(null);
  const [syncing, startSync] = useTransition();

  const rows: Row[] = useMemo(
    () =>
      raw.map((l0) => {
        const l = { ...l0, title: unEntity(l0.title) };
        const { score, checks } = scoreListing(l);
        const b = base?.[l.listing_id];
        return {
          ...l,
          tags: l.tags ?? [],
          age: ageDays(l.etsy_created_at),
          st: stats ? (stats[l.listing_id] ?? { visits: 0, favorites: 0, orders: 0, revenue: 0 }) : null,
          all: all ? (all[l.listing_id] ?? { visits: 0, favorites: 0, orders: 0, revenue: 0 }) : null,
          pViews: base ? Math.max(0, l.views - (b?.v ?? 0)) : null,
          pFavs: base ? Math.max(0, l.favorites - (b?.f ?? 0)) : null,
          score,
          checks,
        };
      }),
    [raw, base, stats, all],
  );
  const pool = useMemo(() => tagPool(rows), [rows]);
  const swaps = useMemo(() => swapSuggestions(rows, pool), [rows, pool]);

  // SKU'su boş ya da şablondan kalma CC0000 olan ilanlar (her ilanın kendi SKU'su olmalı)
  const skuBad = useMemo(() => rows.filter((r) => !r.sku || /^cc0+$/i.test(r.sku.trim())).map((r) => r.listing_id), [rows]);
  const counts = useMemo(() => Object.fromEntries(QUICK.map((f) => [f.id, rows.filter(f.test).length])), [rows]);
  const active = rows.filter((r) => r.state === "active");
  const drafts = rows.length - active.length;
  const sumViews = active.reduce((s, r) => s + (r.pViews ?? r.views), 0);
  // Üst kartlar: Etsy İstatistik sayfasının kendi toplamı varsa birebir o (Etsy'deki rakam), yoksa ilanların toplamı
  const sumFavs = totals?.favorites ?? active.reduce((s, r) => s + (r.st ? r.st.favorites : (r.pFavs ?? r.favorites)), 0);
  // ilan başı ziyaret yalnız ekran görüntüsünden gelir; o dönem için yüklenmemişse 0 değil "bilinmiyor" gösterilir
  const hasVisits = rows.some((r) => (r.st?.visits ?? 0) > 0);
  const sumVisits = totals && totals.visits != null ? totals.visits : hasVisits && stats ? rows.reduce((s, r) => s + (r.st?.visits ?? 0), 0) : null;
  const sumOrders = totals ? totals.orders : stats ? rows.reduce((s, r) => s + (r.st?.orders ?? 0), 0) : null;
  const sumRevenue = totals ? totals.revenue : stats ? rows.reduce((s, r) => s + (r.st?.revenue ?? 0), 0) : null;
  const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  const avgScore = active.length ? Math.round(active.reduce((s, r) => s + r.score, 0) / active.length) : 0;
  const periodLabel = period === "bugun" ? "bugün" : period === "dun" ? "dün" : period === "tum" ? "tüm zamanlar" : base || stats ? `son ${period} gün` : "tüm zamanlar";

  const filtered0 = useMemo(() => {
    const f = QUICK.find((x) => x.id === quick);
    const needle = q.trim().toLowerCase();
    const ma = Number(minAge) || 0;
    const mv = maxViews === "" ? null : Number(maxViews);
    const out = rows.filter(
      (r) =>
        (!only || only.ids.has(r.listing_id)) &&
        (!f || f.test(r)) &&
        (!statusPick || statusOf(r).label === statusPick) &&
        r.age >= ma &&
        (mv == null || (r.pViews ?? r.views) <= mv) &&
        (!needle || r.title.toLowerCase().includes(needle) || (r.sku ?? "").toLowerCase().includes(needle) || r.tags.some((t) => t.toLowerCase().includes(needle))),
    );
    const val = (r: Row) => (sort.k === "views" ? (r.pViews ?? r.views) : sort.k === "favorites" ? (r.pFavs ?? r.favorites) : sort.k === "score" ? r.score : sort.k === "conv" ? conv(r) : sort.k === "visits" ? (r.st?.visits ?? -1) : sort.k === "orders" ? (r.st?.orders ?? -1) : sort.k === "revenue" ? (r.st?.revenue ?? -1) : r.age);
    return out.sort((a, b) => (val(a) - val(b)) * sort.dir);
  }, [rows, quick, q, minAge, maxViews, sort, only, statusPick]);
  // kapak kontrolü alt filtresi (sadece "hiç favori yok" filtresinde)
  const filtered = useMemo(() => (quick === "fav" && coverPick ? filtered0.filter((r) => coverCat(covers[r.listing_id]) === coverPick) : filtered0), [filtered0, quick, coverPick, covers]);

  /** Düzelt sayfasındaki "Sonraki ilan" için: şu anki filtre ve sıralamadaki ilanlar */
  const saveQueue = () => {
    try {
      sessionStorage.setItem("podDuzeltSira", JSON.stringify({ label: only?.label ?? QUICK.find((x) => x.id === quick)?.label ?? "Tüm ilanlar", ids: filtered.map((r) => r.listing_id) }));
    } catch {}
  };

  const statusCounts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of rows) m[statusOf(r).label] = (m[statusOf(r).label] ?? 0) + 1;
    return m;
  }, [rows]);

  const PAGE = 50;
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const shown = filtered.slice(page * PAGE, page * PAGE + PAGE);
  const cur = sel != null ? rows.find((r) => r.listing_id === sel) ?? null : null;

  const runSync = () =>
    startSync(async () => {
      const startedAt = new Date().toISOString();
      let done = 0;
      let total = 0;
      for (const state of ["active", "draft"] as const) {
        for (let off = 0; off < 20_000; off += 100) {
          const r = await syncListingsPage(state, off);
          if (!r.ok) {
            setSync({ done, total, msg: r.error ?? "Hata", err: true });
            return;
          }
          if (off === 0) total += r.total;
          done += r.got;
          setSync({ done, total });
          if (r.got < 100) break;
          await new Promise((res) => setTimeout(res, 300));
        }
      }
      await finishSync(startedAt);
      const sx = await syncSalesTx();
      setSync({ done, total, msg: `${nf.format(done)} ilan çekildi${sx.ok ? " · satışlar güncellendi" : ` · satışlar alınamadı: ${sx.error}`}.` });
      router.refresh();
    });
  // Köprü artık gece çalışmadığı için: sayfa açıldığında ilan listesi 20 saatten eskiyse Etsy API'sinden kendiliğinden tazelenir
  // (sadece resmî API; günlük görüntülenme kaydı da böylece devam eder)
  const autoRan = useRef(false);
  useEffect(() => {
    // günde bir kez: o gün (İstanbul) henüz çekim yapılmadıysa panel ilk açılışta API'den çeker
    const ist = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(d);
    if (autoRan.current || (lastSync && ist(new Date(lastSync)) === ist(new Date()))) return;
    autoRan.current = true;
    runSync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastSync]);

  const exportList = () => {
    downloadCsv(
      `magaza-analizi-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        ["Listing ID", "Durum", "Başlık", "SKU", "Yaş (gün)", "Görüntülenme (API)", "Favori (API)", `Ziyaret (${periodLabel})`, `Favori (${periodLabel})`, `Sipariş (${periodLabel})`, `Gelir $ (${periodLabel})`, "Sipariş (tüm zamanlar)", "SEO puanı", "Etiket sayısı", "Etiketler", "Link"],
        filtered.map((r) => [r.listing_id, statusOf(r).label, r.title, r.sku, r.age, r.views, r.favorites, r.st?.visits ?? null, r.st?.favorites ?? null, r.st?.orders ?? null, r.st?.revenue ?? null, r.all?.orders ?? null, r.score, r.tags.length, r.tags.join(", "), r.url ?? `https://www.etsy.com/listing/${r.listing_id}`]),
      ),
    );
  };
  const exportPool = () => {
    const list = [...pool.values()].sort((a, b) => b.avgViews - a.avgViews);
    downloadCsv(
      `kelime-havuzu-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        ["Kelime", "Durum", "Kaç ilanda", "Toplam görüntülenme", "Toplam favori", "İlan başı görüntülenme"],
        list.map((t) => [t.tag, t.kind === "good" ? "Çalışıyor" : t.kind === "bad" ? "Çalışmıyor" : "Veri az", t.n, t.views, t.favs, Math.round(t.avgViews)]),
      ),
    );
  };

  const sortTh = (k: SortKey, label: string) => (
    <th className="cursor-pointer select-none whitespace-nowrap px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-muted hover:text-ink" onClick={() => setSort((s) => ({ k, dir: s.k === k ? ((-s.dir) as 1 | -1) : -1 }))}>
      {label} {sort.k === k ? <span className="text-accent">{sort.dir === -1 ? "↓" : "↑"}</span> : <span className="text-[#c4c9d2]">↕</span>}
    </th>
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Başlık */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Mağaza analizi</h1>
          <p className="mt-1 text-sm text-muted">
            {lastSync ? (
              <>
                <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-ok align-middle" />
                Son çekim: {new Date(lastSync).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" })} · SahinKayaStudio · Etsy&apos;de hiçbir şey değiştirilmez, sadece okunur
              </>
            ) : (
              "Henüz veri çekilmedi."
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-[#e9ebf0] p-1">
            {[
              ["bugun", "Bugün"],
              ["dun", "Dün"],
              ["7", "7 gün"],
              ["30", "30 gün"],
              ["tum", "Tümü"],
            ].map(([id, label]) => (
              <button key={id} type="button" onClick={() => void switchPeriod(id)} className={"cursor-pointer rounded-lg px-3 py-1.5 text-[13px] font-semibold " + ((pdLoading ?? period) === id ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink")}>
                {label}
                {pdLoading === id && <span className="ml-1 inline-block animate-spin">⟳</span>}
              </button>
            ))}
          </div>
          <button type="button" onClick={runSync} disabled={syncing} className="h-10 cursor-pointer whitespace-nowrap rounded-xl bg-accent px-4 text-sm font-semibold text-white hover:brightness-105 disabled:cursor-wait disabled:opacity-70">
            {syncing ? `Çekiliyor… ${sync ? `${nf.format(sync.done)}/${nf.format(sync.total)}` : ""}` : "⟳ Etsy'den çek"}
          </button>
          <button type="button" onClick={tab === "kelime" ? exportPool : exportList} disabled={!rows.length} className="h-10 cursor-pointer whitespace-nowrap rounded-xl border border-line-strong bg-white px-4 text-sm font-semibold hover:border-accent hover:text-accent disabled:opacity-50">
            ⬇ Excel
          </button>
        </div>
      </div>

      {sync?.msg && <div className={"rounded-xl px-4 py-2.5 text-sm font-medium " + (sync.err ? "bg-warn-bg text-warn" : "bg-ok-bg text-ok")}>{sync.msg}</div>}
      {(period === "7" || period === "30") && !base && !stats && rows.length > 0 && (
        <div className="rounded-xl bg-[#fff6dc] px-4 py-2.5 text-sm text-[#92650a]">
          Dönem rakamları için günlük kayıt gerekiyor. Kayıt {firstSnap ? `${new Date(firstSnap).toLocaleDateString("tr-TR")} tarihinde` : "ilk çekimde"} başladı; yarından itibaren dönem farkları görünür. Şimdilik tüm zamanlar gösteriliyor.
        </div>
      )}
      {period === "dun" && <p className="-mt-2 text-xs text-muted">{statDay ? `"Dün" rakamları ${new Date(statDay).toLocaleDateString("tr-TR", { dateStyle: "long" })} günü içindir.` : "Dün için henüz günlük kayıt yok; Veri yükleme → İstatistik sayfasından dünün ekran görüntüsünü yapıştır."}</p>}
      {base && baseDay && period !== "tum" && <p className="-mt-2 text-xs text-muted">Dönem rakamları {new Date(baseDay).toLocaleDateString("tr-TR")} kaydından bugüne kadarki farktır.</p>}

      {!rows.length ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-white px-6 py-16 text-center">
          <div className="text-4xl">📊</div>
          <h2 className="text-lg font-bold">Mağazanı ilk kez çek</h2>
          <p className="max-w-md text-sm text-muted">Bütün aktif ve taslak ilanların Etsy&apos;den okunur (yaklaşık 1 dakika). Etsy&apos;de hiçbir şey değiştirilmez.</p>
          <button type="button" onClick={runSync} disabled={syncing} className="mt-2 h-11 cursor-pointer rounded-xl bg-accent px-6 text-sm font-semibold text-white disabled:opacity-70">
            {syncing ? `Çekiliyor… ${sync ? `${nf.format(sync.done)}/${nf.format(sync.total)}` : ""}` : "⟳ Etsy'den çek"}
          </button>
        </div>
      ) : (
        <>
          <CartCard carts={carts} />

          {/* Sekmeler */}
          <div className="flex gap-1 border-b border-line-strong">
            {(
              [
                ["ilan", "İlanlar", rows.length],
                ["kelime", "Kelime havuzu", pool.size],
                ["reklam", "Reklamlar", ads.length || null],
                ["kaynak", "🧪 Kaynaklar", null],
              ] as const
            ).map(([id, label, n]) => (
              <button key={id} type="button" onClick={() => setTab(id)} className={"-mb-px cursor-pointer border-b-2 px-4 py-2.5 text-sm font-semibold " + (tab === id ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink")}>
                {label}
                {n != null && <span className={"ml-2 rounded-full px-2 py-0.5 text-[11px] " + (tab === id ? "bg-[#edf3fe] text-accent" : "bg-[#e9ebf0] text-muted")}>{nf.format(n)}</span>}
              </button>
            ))}
          </div>

          {/* Özet */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-7">
            <Kpi icon="🛍" color="#2f6fdb" label="Aktif ilan" value={nf.format(active.length)} sub={`+ ${drafts} taslak`} />
            <Kpi icon="👁" color="#7c4ddb" label={`Görüntülenme · ${base ? periodLabel : "tüm zamanlar"}`} value={nf.format(sumViews)} sub={`Etsy API · ilan başı ${active.length ? (sumViews / active.length).toFixed(1) : 0}`} />
            {sumVisits != null ? (
              <Kpi icon="🚶" color="#2f6fdb" label={`Ziyaret · ${periodLabel}`} value={nf.format(sumVisits)} sub={totals?.visits != null ? "Etsy'deki mağaza toplamı" : `ilan başı ${rows.length ? (sumVisits / rows.length).toFixed(1) : 0}`} />
            ) : (
              <Kpi icon="🚶" color="#2f6fdb" label={`Ziyaret · ${periodLabel}`} value="—" sub="İstatistik yükleyince gelir" pending />
            )}
            <Kpi icon="♥" color="#d6336c" label={`Favori · ${periodLabel}`} value={nf.format(sumFavs)} sub={`ilan başı ${active.length ? (sumFavs / active.length).toFixed(2) : 0}`} />
            <Kpi icon="✦" color={avgScore >= 70 ? "#0f9d58" : "#d97706"} label="Ortalama SEO puanı" value={String(avgScore)} sub={`${counts.seo} ilan 50'nin altında`} warn={avgScore < 50} />
            {sumOrders != null ? (
              <Kpi
                icon="📦"
                color="#0d9488"
                label={soldCount ? "Satış · tüm zamanlar" : `Sipariş · ${periodLabel}`}
                value={nf.format(soldCount ?? sumOrders)}
                sub={`${soldCount ? `${nf.format(sumOrders)} sipariş · ` : ""}dönüşüm %${totals?.conversion != null ? totals.conversion.toFixed(1) : sumVisits ? ((sumOrders / sumVisits) * 100).toFixed(1) : "0"}${!soldCount && totals ? " · Etsy toplamı" : ""}`}
              />
            ) : (
              <Kpi icon="📦" color="#0d9488" label={`Sipariş · ${periodLabel}`} value="—" sub="İstatistik yükleyince gelir" pending />
            )}
            {sumRevenue != null ? (
              <Kpi icon="$" color="#16a34a" label={`Gelir · ${periodLabel}`} value={usd.format(sumRevenue)} sub={sumOrders ? `sipariş başı ${usd.format(sumRevenue / sumOrders)}` : "—"} />
            ) : (
              <Kpi icon="$" color="#16a34a" label={`Gelir · ${periodLabel}`} value="—" sub="İstatistik yükleyince gelir" pending />
            )}
          </div>

          {tab === "ilan" && (
            <>
              <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
                <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-[0_1px_3px_rgba(16,24,40,.06)]">
                  <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-white px-4 py-2.5">
                    <span className="mr-1 text-[11px] font-bold uppercase tracking-wide text-muted">Listeyi süz</span>
                    {QUICK.map((q0) => {
                      const f = { ...q0, soon: q0.id === "satis" && !all };
                      const on = quick === f.id;
                      const c = FCOL[f.id];
                      return (
                        <button
                          key={f.id}
                          type="button"
                          disabled={f.soon}
                          title={f.soon ? "Sipariş verisi gelince çalışacak" : `${f.label} · tıkla, liste süzülsün`}
                          onClick={() => {
                            setQuick(on ? null : f.id);
                            setPage(0);
                          }}
                          style={on ? { background: c.solid, borderColor: c.solid } : { background: c.bg, borderColor: c.border }}
                          className={"inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[12.5px] font-semibold transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60 " + (on ? "text-white" : "text-ink")}
                        >
                          <span className="text-sm leading-none">{f.emoji}</span>
                          {f.label}
                          <span className={"rounded-full px-1.5 text-[11px] font-bold tabular-nums " + (on ? "bg-white/25" : "bg-white/80 text-muted")}>{f.soon ? "—" : nf.format(counts[f.id] ?? 0)}</span>
                        </button>
                      );
                    })}
                  </div>
                  {quick === "fav" && (() => {
                    const todo = filtered0.filter((r) => !covers[r.listing_id]);
                    const bad = filtered0.filter((r) => covers[r.listing_id]?.verdict === "sorun").length;
                    const running = !!coverRun && coverRun.done < coverRun.total && !coverRun.err;
                    const run = async (list: Row[]) => {
                      coverStop.current = false;
                      const ids = list.map((r) => r.listing_id);
                      setCoverRun({ done: 0, total: ids.length });
                      for (let i = 0; i < ids.length; i += 6) {
                        if (coverStop.current) break;
                        let res = await checkCovers(ids.slice(i, i + 6));
                        // geçici bir hata (yoğunluk, zaman aşımı) tüm işi durdurmasın: bir kez bekleyip yeniden dene
                        if (!res.ok || res.results.length === 0) {
                          await new Promise((ok) => setTimeout(ok, 4000));
                          res = await checkCovers(ids.slice(i, i + 6));
                        }
                        if (!res.ok) {
                          setCoverRun({ done: i, total: ids.length, err: `${res.error} · kaldığı yerden devam etmek için tekrar bas` });
                          return;
                        }
                        setCovers((c) => ({ ...c, ...Object.fromEntries(res.results.map((x) => [x.listing_id, x])) }));
                        setCoverRun({ done: Math.min(i + 6, ids.length), total: ids.length });
                      }
                      setCoverRun((c) => (c ? { ...c, done: c.total } : c));
                    };
                    return (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[#f4c4d4] px-4 py-3" style={{ background: "linear-gradient(90deg,#fdeef3,#ffffff)" }}>
                        <span className="text-[13px] font-semibold text-[#c2416e]">💔 {nf.format(filtered0.length)} ilan görülmüş ama favori almamış</span>
                        <span className="text-[12px] text-muted">
                          → büyük ihtimalle kapak / tasarım sorunu
                          {filtered0.length - todo.length > 0 && ` · ${nf.format(filtered0.length - todo.length)} kontrol edildi, ${nf.format(bad)} kapakta sorun var`}
                        </span>
                        <span className="ml-auto flex items-center gap-2">
                          {!running && bad > 0 && (
                            <Link href="/analiz/toplu" className="inline-flex h-9 items-center gap-2 rounded-lg bg-ink px-4 text-[13px] font-bold text-white shadow-sm hover:bg-black">🧰 Toplu düzelt ({nf.format(bad)})</Link>
                          )}
                          {running ? (
                            <>
                              <span className="text-[12.5px] font-semibold tabular-nums text-[#c2416e]">Kontrol ediliyor… {nf.format(coverRun!.done)} / {nf.format(coverRun!.total)}</span>
                              <button type="button" onClick={() => { coverStop.current = true; setCoverRun((c) => (c ? { ...c, total: c.done } : c)); }} className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-[#f4c4d4] bg-white px-3 text-[13px] font-semibold text-[#c2416e] hover:brightness-95">Durdur</button>
                            </>
                          ) : (
                            <>
                              {coverRun?.err && <span className="text-[12.5px] font-semibold text-warn">Hata: {coverRun.err}</span>}
                              {todo.length > 0 && filtered0.length - todo.length > 0 && (
                                <button type="button" onClick={() => run(filtered0.filter((r) => covers[r.listing_id]))} className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-[#f4c4d4] bg-white px-3 text-[13px] font-semibold text-[#c2416e] hover:brightness-95">↻ Kontrol edilen {nf.format(filtered0.length - todo.length)} ilanı yeniden</button>
                              )}
                              {todo.length > 0 ? (
                                <button type="button" onClick={() => run(todo)} className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#c2416e] px-4 text-[13px] font-bold text-white shadow-sm hover:brightness-110">🔍 Kapakları kontrol et ({nf.format(todo.length)} ilan)</button>
                              ) : (
                                <button type="button" onClick={() => run(filtered0)} className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-[#f4c4d4] bg-white px-4 text-[13px] font-semibold text-[#c2416e] hover:brightness-95">↻ Hepsini yeniden kontrol et</button>
                              )}
                            </>
                          )}
                        </span>
                        {filtered0.length - todo.length > 0 && (
                          <div className="flex w-full flex-wrap items-center gap-1.5 pt-1">
                            <span className="mr-1 text-[11px] font-bold uppercase tracking-wide text-muted">Kapak sonucu</span>
                            {[{ id: null as CoverCat | null, label: "Hepsi" }, ...COVER_CATS].map((c) => {
                              const n = c.id ? filtered0.filter((r) => coverCat(covers[r.listing_id]) === c.id).length : filtered0.length;
                              const on = coverPick === c.id;
                              return (
                                <button key={c.id ?? "hepsi"} type="button" onClick={() => { setCoverPick(c.id); setPage(0); }} className={"inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[12px] font-semibold transition hover:brightness-95 " + (on ? "border-[#c2416e] bg-[#c2416e] text-white" : "border-[#f4c4d4] bg-white text-ink")}>
                                  {c.label}
                                  <span className={"rounded-full px-1.5 text-[10.5px] font-bold tabular-nums " + (on ? "bg-white/25" : "bg-[#fdeef3] text-muted")}>{nf.format(n)}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                  <div className="flex flex-wrap items-center gap-2 border-b border-line bg-[#fcfcfd] px-4 py-3">
                    <input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="Başlık, etiket ya da SKU ara" className="h-9 w-60 rounded-lg border border-line-strong px-3 text-sm outline-none focus:border-accent" />
                    <select value={statusPick} onChange={(e) => { setStatusPick(e.target.value); setPage(0); }} title="İlanları duruma göre süz" className={"h-9 cursor-pointer rounded-lg border px-2 text-sm outline-none focus:border-accent " + (statusPick ? "border-accent bg-[#edf3fe] font-semibold text-accent" : "border-line-strong text-ink")}>
                      <option value="">Durum: hepsi</option>
                      {["Satış yapıyor", "Satışı durdu", "Görünüyor, ilgi yok", "Ölü ilan", "Zayıf SEO", "Normal", "Yeni", "Taslak"].map((l) => (
                        <option key={l} value={l}>
                          {l} ({nf.format(statusCounts[l] ?? 0)})
                        </option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1.5 text-[13px] text-muted">
                      Yaş ≥ <input value={minAge} onChange={(e) => { setMinAge(e.target.value.replace(/\D/g, "")); setPage(0); }} className="h-9 w-16 rounded-lg border border-line-strong px-2 text-sm text-ink outline-none focus:border-accent" placeholder="0" /> gün
                    </label>
                    <label className="flex items-center gap-1.5 text-[13px] text-muted">
                      Görüntülenme ≤ <input value={maxViews} onChange={(e) => { setMaxViews(e.target.value.replace(/\D/g, "")); setPage(0); }} className="h-9 w-16 rounded-lg border border-line-strong px-2 text-sm text-ink outline-none focus:border-accent" placeholder="—" />
                    </label>
                    {skuBad.length > 0 && !only && (
                      <button
                        type="button"
                        onClick={() => { setOnly({ label: `SKU eksik / CC0000 · ${skuBad.length} ilan`, ids: new Set(skuBad) }); setQuick(null); setPage(0); }}
                        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[#f3c7b1] bg-warn-bg px-3 text-[13px] font-semibold text-warn hover:brightness-95"
                      >
                        ⚠ SKU eksik / CC0000: {nf.format(skuBad.length)}
                      </button>
                    )}
                    {only && (
                      <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#edf3fe] px-3 text-[13px] font-semibold text-accent">
                        {only.label}
                        <button type="button" className="cursor-pointer" onClick={() => setOnly(null)}>✕</button>
                      </span>
                    )}
                    <span className="ml-auto text-[13px] text-muted">
                      <b className="text-ink">{nf.format(filtered.length)}</b> ilan
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="ptable w-full border-separate border-spacing-0 text-sm">
                      <thead>
                        <tr>
                          <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">İlan</th>
                          <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Düzeltme</th>
                          {sortTh("age", "Yaş · son satış")}
                          {sortTh("views", "Görüntülenme")}
                          {sortTh("favorites", "Favori")}
                          {sortTh("orders", "Sipariş")}
                          {sortTh("revenue", "Gelir")}
                          {sortTh("score", "SEO")}
                          <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted">Durum</th>
                          <th className="w-24 px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-muted">İşlem</th>
                        </tr>
                      </thead>
                      <tbody>
                        {shown.map((r) => {
                          const st = statusOf(r);
                          const on = sel === r.listing_id;
                          const v = r.pViews ?? r.views;
                          const f = r.st ? r.st.favorites : (r.pFavs ?? r.favorites);
                          return (
                            <tr key={r.listing_id} onClick={() => { setSel(r.listing_id); setDrawerTab("neden"); }} className={"group cursor-pointer transition-colors " + (on ? "bg-[#edf3fe]" : "hover:bg-[#f6f9ff]")}>
                              <td className={"border-b border-line px-4 py-3 " + (on ? "shadow-[inset_4px_0_0_#2f6fdb]" : "")}>
                                <div className="flex min-w-0 items-center gap-3">
                                  <div className="relative shrink-0">
                                    {r.image_url ? (
                                      // eslint-disable-next-line @next/next/no-img-element
                                      <img src={r.image_url} alt="" className="h-12 w-12 rounded-xl object-cover ring-1 ring-black/5 transition group-hover:scale-105" loading="lazy" />
                                    ) : (
                                      <div className="h-12 w-12 rounded-xl bg-[#eef0f4]" />
                                    )}
                                    {/* Etsy'deki gibi rozet: küçük resmin köşesinde */}
                                    {(badges[r.listing_id] ?? []).includes("Bestseller") && <span className="absolute -left-1 -top-1.5 rounded-full bg-[#f1641e] px-1.5 py-[1px] text-[8.5px] font-bold text-white shadow">Bestseller</span>}
                                    {(badges[r.listing_id] ?? []).includes("Popular now") && <span className="absolute -bottom-1.5 -left-1 rounded-full bg-[#d6336c] px-1.5 py-[1px] text-[8.5px] font-bold text-white shadow">Popular now</span>}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="max-w-[340px] truncate font-semibold text-ink group-hover:text-accent">{r.title}</div>
                                    <div className="mt-1 flex flex-wrap items-center gap-1">
                                      <span className="rounded bg-[#f1ecfd] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#6d4ad8]">{r.sku ?? `#${r.listing_id}`}</span>
                                      {covers[r.listing_id] && (
                                        <span title={`Kapak kontrolü (${new Date(covers[r.listing_id].checked_at).toLocaleDateString("tr-TR")}): ${covers[r.listing_id].notes.join(" · ")}`} className={"max-w-[300px] truncate rounded px-1.5 py-0.5 text-[10.5px] font-semibold " + (covers[r.listing_id].verdict === "sorun" ? "bg-[#fff6dc] text-[#92650a]" : "bg-ok-bg text-ok")}>
                                          {covers[r.listing_id].verdict === "sorun" ? "⚠ " : "✓ "}
                                          {covers[r.listing_id].notes.join(" · ")}
                                        </span>
                                      )}
                                      {interestAlert(r) && <span title={interestAlert(r)!.reason} className="rounded bg-[#eef6ff] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#1f6fb2]">{interestAlert(r)!.kind === "nosale" ? "🛒 İlgi var, satış yok" : "🛒 Dönüşüm düşük"}</span>}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="border-b border-line px-3" title={r.fix ? `Düzeltildi: ${new Date(r.fix.at).toLocaleDateString("tr-TR")} (${r.fix.kinds.join(", ")})\n${r.fix.info}` : undefined}>
                                {r.fix ? (
                                  <div className="flex flex-col items-start gap-0.5 whitespace-nowrap">
                                    <span className="text-[10.5px] font-semibold text-[#6d4ad8]">✏️ {new Date(r.fix.at).toLocaleDateString("tr-TR", { day: "numeric", month: "short" })}</span>
                                    <span className={"rounded-md px-1.5 py-0.5 text-[11px] font-bold " + FIX_UI[r.fix.res].cls}>{FIX_UI[r.fix.res].label}</span>
                                  </div>
                                ) : (
                                  <span className="text-[#c4c9d2]">—</span>
                                )}
                              </td>
                              <td className="border-b border-line px-3 text-right"><AgeCell r={r} /></td>
                              <td className="border-b border-line px-3 text-right tabular-nums"><Num n={v} /></td>
                              <td className="border-b border-line px-3 text-right tabular-nums"><Num n={f} /></td>
                              {r.st ? (
                                <>
                                  <td className="border-b border-line px-3 text-right tabular-nums">{r.st.orders ? <span className="inline-flex h-6 min-w-7 items-center justify-center rounded-md bg-ok-bg px-1.5 text-xs font-bold text-ok">{r.st.orders}</span> : <span className="text-muted">0</span>}</td>
                                  <td className="border-b border-line px-3 text-right tabular-nums font-semibold">{r.st.revenue ? usd.format(r.st.revenue) : <span className="font-normal text-muted">—</span>}</td>
                                </>
                              ) : (
                                <>
                                  <td className="border-b border-line px-3 text-right text-[#c4c9d2]" title="Köprü çekince gelir">—</td>
                                  <td className="border-b border-line px-3 text-right text-[#c4c9d2]" title="Köprü çekince gelir">—</td>
                                </>
                              )}
                              <td className="border-b border-line px-3 text-right">
                                <Ring score={r.score} />
                              </td>
                              <td className="border-b border-line px-3">
                                <span
                                  onMouseEnter={(e) => { const b = e.currentTarget.getBoundingClientRect(); setTip({ x: b.left, y: b.bottom + 6, ...statusHelp(r) }); }}
                                  onMouseLeave={() => setTip(null)}
                                  className={"inline-flex cursor-help items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold " + tone[st.tone]}
                                >
                                  <i className="h-1.5 w-1.5 rounded-full bg-current" />
                                  {st.label}
                                  <span className="opacity-60">ⓘ</span>
                                </span>
                              </td>
                              <td className="border-b border-line px-3 text-right">
                                <Link href={`/analiz/duzelt/${r.listing_id}`} onClick={(e) => { e.stopPropagation(); saveQueue(); }} className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-gradient-to-r from-[#6d4ad8] to-[#2f6fdb] px-3 text-xs font-semibold text-white shadow-sm transition hover:brightness-110">
                                  ✏️ Düzelt
                                </Link>
                              </td>
                            </tr>
                          );
                        })}
                        {!shown.length && (
                          <tr>
                            <td colSpan={10} className="px-4 py-10 text-center text-sm text-muted">Bu filtreye uyan ilan yok.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px] text-muted">
                    <span>
                      {filtered.length ? page * PAGE + 1 : 0}–{Math.min(filtered.length, (page + 1) * PAGE)} / {nf.format(filtered.length)}
                    </span>
                    <span className="flex gap-2">
                      <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} className="cursor-pointer rounded-lg border border-line-strong px-3 py-1 disabled:opacity-40">‹ Önceki</button>
                      <button type="button" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} className="cursor-pointer rounded-lg border border-line-strong px-3 py-1 disabled:opacity-40">Sonraki ›</button>
                    </span>
                  </div>
                </div>

                {/* Sağ panel */}
                <div className="sticky top-4 max-h-[calc(100vh-32px)] overflow-auto rounded-2xl border border-line bg-white shadow-[0_4px_16px_rgba(16,24,40,.08)]">
                  {!cur ? (
                    <div className="px-6 py-16 text-center text-sm text-muted">
                      <div className="mb-2 text-3xl">👈</div>
                      Bir ilana tıkla: neden çalışmadığı, düzeltme fikirleri ve etiketleri burada açılır.
                    </div>
                  ) : (
                    <Drawer onEdit={saveQueue} badges={badges[cur.listing_id] ?? []} onBadges={(b) => { setBdg({ ...badges, [cur.listing_id]: b }); void setBadges(cur.listing_id, b); }} r={cur} pool={pool} swaps={swaps.byListing.get(cur.listing_id) ?? []} tab={drawerTab} setTab={setDrawerTab} periodLabel={periodLabel} />
                  )}
                </div>
              </div>
            </>
          )}

          {tab === "kelime" && kw && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white px-4 py-3 text-[13px]">
              <span className="font-bold">eRank kelime bankası</span>
              <span className="rounded-full bg-ok-bg px-2.5 py-0.5 font-semibold text-ok">{kw.bank.toLocaleString("tr-TR")} kelime</span>
              <span className="rounded-full bg-[#eef3ff] px-2.5 py-0.5 font-semibold text-[#2f4fb8]">{kw.done.toLocaleString("tr-TR")} arama kontrol edildi</span>
              <span className="rounded-full bg-[#fff6e0] px-2.5 py-0.5 font-semibold text-[#8a5a00]">{kw.wait.toLocaleString("tr-TR")} arama sırada</span>
              <span className="text-xs text-muted">Aşağıdaki havuz ilanlarındaki etiketlerin performansı; banka ise eRank&apos;te doğrulanmış kelimeler.</span>
            </div>
          )}
          {tab === "kelime" && (
            <PoolView
              pool={pool}
              groups={swaps.groups}
              showListings={(label, ids) => {
                setOnly({ label, ids: new Set(ids) });
                setQuick(null);
                setPage(0);
                setTab("ilan");
              }}
            />
          )}

          {tab === "reklam" && <AdsView ads={ads} kws={adKeywords} />}
          {tab === "kaynak" && <SourcesView rows={rows} sources={sources} />}

          <p className="text-xs leading-relaxed text-muted">
            Görüntülenme, favori, sipariş ve gelir Etsy API&apos;sinden (kesin) gelir; ziyaret, sepet ve arama terimleri Veri yükleme sayfasındaki ekran görüntülerinden gelir. Kelime havuzu şimdilik ziyaret ve favoriye göre hesaplanıyor.
          </p>
        </>
      )}
      {tip && (
        <div className="pointer-events-none fixed z-50 w-72 rounded-xl border border-line bg-white p-3 text-[12.5px] leading-relaxed shadow-xl" style={{ left: Math.min(tip.x, (typeof window !== "undefined" ? window.innerWidth : 1600) - 300), top: tip.y }}>
          <div className="mb-1 font-bold text-ink">{tip.title}</div>
          <div className="text-muted">{tip.meaning}</div>
          <div className="mt-2 rounded-lg bg-[#edf3fe] px-2.5 py-1.5 text-[#1e4fb8]">💡 {tip.advice}</div>
        </div>
      )}
    </div>
  );
}

function Kpi({ label, value, sub, warn, pending, icon, color }: { label: string; value: string; sub: string; warn?: boolean; pending?: boolean; icon: string; color: string }) {
  return (
    <div
      className={"relative overflow-hidden rounded-2xl border-2 px-4 py-4 shadow-[0_1px_2px_rgba(16,24,40,.05)] " + (pending ? "border-dashed border-line-strong bg-white" : "")}
      style={pending ? undefined : { background: `linear-gradient(135deg, ${color}2e 0%, ${color}14 60%, #ffffff 100%)`, borderColor: `${color}40` }}
      title={pending ? "Ziyaret, sipariş ve gelir Etsy İstatistik sayfasından köprüyle çekilecek" : undefined}
    >
      <div className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full opacity-[0.14]" style={{ background: color }} />
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base font-bold text-white shadow-sm" style={{ background: pending ? "#cbd2dc" : `linear-gradient(135deg, ${color}, ${color}cc)` }}>
          {icon}
        </span>
        <span className="text-[12px] font-semibold leading-tight text-muted">{label}</span>
      </div>
      <div className={"mt-3 text-[26px] font-bold leading-none tracking-tight " + (warn ? "text-warn" : pending ? "text-[#c4c9d2]" : "text-ink")}>{value}</div>
      <div className="mt-1.5 text-xs font-medium" style={{ color: pending ? undefined : color }}>
        <span className={pending ? "text-muted" : ""}>{sub}</span>
      </div>
    </div>
  );
}

function Drawer({ r, pool, swaps, tab, setTab, periodLabel, onEdit, badges, onBadges }: { badges: string[]; onBadges: (b: string[]) => void; onEdit: () => void; r: Row; pool: Map<string, TagStat>; swaps: { weak: string; strong: string }[]; tab: "neden" | "etiket"; setTab: (t: "neden" | "etiket") => void; periodLabel: string }) {
  const d = diagnose(r, swaps);
  const st = statusOf(r);
  const norm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, " ");
  return (
    <div>
      <div className="relative overflow-hidden border-b border-line bg-gradient-to-br from-[#eef3fd] via-white to-[#f6f0ff] p-4">
        <div className="flex gap-3.5">
          {r.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={r.image_url} alt="" className="h-20 w-20 shrink-0 rounded-2xl object-cover shadow-md ring-2 ring-white" />
          ) : (
            <div className="h-20 w-20 shrink-0 rounded-2xl bg-[#eef0f4]" />
          )}
          <div className="min-w-0">
            <div className="text-[15px] font-bold leading-snug text-ink">{r.title}</div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
              <span className={"inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold " + tone[st.tone]}>
                <i className="h-1.5 w-1.5 rounded-full bg-current" />
                {st.label}
              </span>
              <span className={"rounded-full px-2.5 py-1 font-semibold " + ageTone(r.age)}>🕒 {r.age} gündür yayında</span>
              {r.last_sale_days != null && <span className="rounded-full bg-ok-bg px-2.5 py-1 font-semibold text-ok">💰 Son satış {r.last_sale_days === 0 ? "bugün" : `${r.last_sale_days} gün önce`}</span>}
              {r.state === "active" && daysLeft(r.ends_at) != null && (
                <span className={"rounded-full px-2.5 py-1 font-semibold " + (daysLeft(r.ends_at)! <= 14 ? "bg-[#fdeeee] text-[#b42323]" : "bg-[#f3f4f6] text-muted")}>
                  ⏳ {daysLeft(r.ends_at)! <= 0 ? "Süresi doldu" : `4 ayın bitmesine ${daysLeft(r.ends_at)} gün`}
                </span>
              )}
              {r.sku && <span className="rounded-full bg-[#f1ecfd] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#6d4ad8]"># {r.sku}</span>}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <Link href={`/analiz/duzelt/${r.listing_id}`} onClick={onEdit} className="inline-flex h-8 items-center gap-1 rounded-lg bg-accent px-3 text-xs font-semibold text-white shadow-sm hover:brightness-105">
                ✏️ Düzelt
              </Link>
              {r.listing_id && (
                <a href={r.url ?? `https://www.etsy.com/listing/${r.listing_id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">
                  Etsy&apos;de aç ↗
                </a>
              )}
            </div>
          </div>
        </div>
        <div className="mt-4 inline-flex w-full rounded-xl bg-white/70 p-1 ring-1 ring-line">
          {(
            [
              ["neden", "🩺 Neden & düzeltme"],
              ["etiket", "🏷 Etiketler"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setTab(id)} className={"flex-1 cursor-pointer rounded-lg px-3 py-2 text-[13px] font-semibold transition " + (tab === id ? "bg-accent text-white shadow-sm" : "text-muted hover:text-ink")}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-3 p-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          {r.st ? (
            <>
              <StatMini label="ziyaret" v={nf.format(r.st.visits)} color="#2f6fdb" bg="#edf3fe" />
              <StatMini label="sipariş" v={nf.format(r.st.orders)} color="#0f7a4a" bg="#e6f6ee" />
              <StatMini label="gelir" v={r.st.revenue ? `$${Math.round(r.st.revenue)}` : "$0"} color="#0d9488" bg="#e6f7f5" />
            </>
          ) : (
            <>
              <PendingMini label="ziyaret" />
              <PendingMini label="sipariş" />
              <PendingMini label="gelir" />
            </>
          )}
          <Mini label="görüntülenme" v={r.views} p={r.pViews} periodLabel={periodLabel} />
          <Mini label="favori" v={r.favorites} p={r.pFavs} periodLabel={periodLabel} />
          <div className={"rounded-xl px-1 py-2.5 " + (r.score >= 70 ? "bg-ok-bg" : r.score >= 50 ? "bg-[#fff6dc]" : "bg-warn-bg")}>
            <b className={"block text-lg " + (r.score >= 70 ? "text-ok" : r.score >= 50 ? "text-[#92650a]" : "text-warn")}>{r.score}</b>
            <span className="text-[11px] text-muted">SEO puanı</span>
          </div>
        </div>

        {tab === "neden" ? (
          <>
            {d.why.length > 0 ? (
              <div className="rounded-xl bg-warn-bg p-3">
                <div className="mb-1.5 text-[13px] font-bold">🩺 Neden çalışmıyor?</div>
                <ul className="list-disc space-y-1 pl-4 text-[13px] leading-relaxed text-[#7c2d12]">
                  {d.why.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="rounded-xl bg-ok-bg p-3 text-[13px] font-semibold text-ok">✓ Bu ilanda belirgin bir sorun görünmüyor.</div>
            )}
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#f7f8fa] px-3 py-2 text-[12.5px]">
              <span className="font-semibold text-muted">Etsy rozeti:</span>
              {(["Bestseller", "Popular now"] as const).map((b) => {
                const on = badges.includes(b);
                return (
                  <button
                    key={b}
                    type="button"
                    title="Etsy'de bu rozeti gördüysen işaretle; listede küçük resmin köşesinde görünür"
                    onClick={() => onBadges(on ? badges.filter((x) => x !== b) : [...badges, b])}
                    className={"h-7 cursor-pointer rounded-full px-3 text-[11.5px] font-bold transition " + (on ? (b === "Bestseller" ? "bg-[#f1641e] text-white" : "bg-[#d6336c] text-white") : "border border-line-strong bg-white text-muted hover:border-accent hover:text-accent")}
                  >
                    {on ? "✓ " : "+ "}
                    {b}
                  </button>
                );
              })}
            </div>
            {interestAlert(r) && <InterestBox r={r} />}
            {r.all && r.all.orders > 0 && <WinnerBox r={r} />}
            {d.fix.length > 0 && (
              <div className="rounded-xl bg-[#f7f8fa] p-3">
                <div className="mb-1.5 text-[13px] font-bold">💡 Düzeltme fikirleri</div>
                <ol className="space-y-1.5 text-[13px] leading-relaxed">
                  {d.fix.map((f, i) => (
                    <li key={f} className="flex gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-line-strong bg-white text-[11px] font-bold">{i + 1}</span>
                      {f}
                    </li>
                  ))}
                </ol>
              </div>
            )}
            <div>
              <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">SEO kontrolü</div>
              {r.checks.map((c) => (
                <div key={c.label} className="flex items-center justify-between gap-2 border-b border-dashed border-line py-1.5 text-[13px] last:border-0">
                  <span>
                    {c.label}
                    {c.goal && <span className="block text-[11px] leading-snug text-muted">{c.goal}</span>}
                  </span>
                  <span className={"whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold " + (c.infoOnly ? "bg-[#eef1f6] text-[#4b5563]" : c.ok ? tone.ok : tone.warn)}>
                    {c.ok && !c.infoOnly ? "✓ " : ""}
                    {c.info}
                  </span>
                </div>
              ))}
            </div>
            <p className="text-xs leading-relaxed text-muted">Düzeltmek için &quot;✏️ Düzelt&quot;e bas: başlık, etiket ve mockup orada değişir; Etsy&apos;de hiçbir şey senin onayın olmadan değişmez.</p>
          </>
        ) : (
          <>
            <div>
              <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">Etiketler · kelime havuzuna göre</div>
              <div className="flex flex-wrap gap-1.5">
                {r.tags.map((t) => {
                  const s = pool.get(norm(t));
                  const k = s?.kind ?? "idle";
                  return (
                    <span
                      key={t}
                      title={s ? `${s.n} ilanda · ilan başı ${s.avgViews.toFixed(1)} görüntülenme, ${s.favs} favori` : "veri yok"}
                      className={
                        "rounded-lg px-2 py-1 text-[12.5px] font-semibold " +
                        (k === "good" ? "bg-ok-bg text-ok" : k === "bad" ? "border border-[#f3c7b1] bg-white text-warn line-through decoration-warn/40" : "bg-[#f3f4f6] text-muted")
                      }
                    >
                      {t}
                    </span>
                  );
                })}
                {Array.from({ length: Math.max(0, 13 - r.tags.length) }).map((_, i) => (
                  <span key={i} className="rounded-lg border border-dashed border-line-strong px-2 py-1 text-[12.5px] text-muted">boş</span>
                ))}
              </div>
              <div className="mt-2 flex gap-3 text-[11px] text-muted">
                <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-ok" />çalışıyor</span>
                <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-warn" />çalışmıyor</span>
                <span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-[#d1d5db]" />veri az</span>
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">Havuzdan değiştirme önerisi</div>
              {swaps.length ? (
                swaps.map((s) => (
                  <div key={s.weak} className="flex flex-wrap items-center gap-2 border-b border-line py-2 text-[13px] last:border-0">
                    <span className="rounded-lg border border-[#f3c7b1] px-2 py-0.5 font-semibold text-warn line-through decoration-warn/40">{s.weak}</span>
                    <span className="font-bold text-muted">→</span>
                    <span className="rounded-lg bg-ok-bg px-2 py-0.5 font-semibold text-ok">{s.strong}</span>
                    <span className="text-xs text-muted">{pool.get(s.strong)?.n} ilanda çalışıyor</span>
                  </div>
                ))
              ) : (
                <p className="text-[13px] text-muted">Bu ilan için havuzda uygun öneri yok.</p>
              )}
              <p className="mt-2 text-xs text-muted">Uygulamadan önce her öneri eRank ile kontrol edilecek, sen onaylayacaksın.</p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Yaşa göre renk: yeni yeşil, 1-3 ay mavi, 3-6 ay sarı, 6+ ay turuncu */
/** Liste hücresi: satış yoksa yaşı, satış varsa son satışı; 4 ayın bitmesine 14 gün veya daha az kaldıysa kırmızı uyarı */
function AgeCell({ r }: { r: Row }) {
  const dl = r.state === "active" ? daysLeft(r.ends_at) : null;
  return (
    <div className="flex flex-col items-end gap-0.5 whitespace-nowrap">
      {r.last_sale_days != null ? (
        <span title={`${r.age} gündür yayında`} className="inline-block rounded-md bg-ok-bg px-2 py-0.5 text-xs font-semibold text-ok">
          💰 {r.last_sale_days === 0 ? "bugün" : `${r.last_sale_days} g önce`}
        </span>
      ) : (
        <span title="Henüz satış yok · gündür yayında" className={"inline-block rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums " + ageTone(r.age)}>
          {r.age} gün
        </span>
      )}
      {dl != null && dl <= 14 && (
        <span title={`Etsy'deki bitiş: ${new Date(r.ends_at!).toLocaleDateString("tr-TR")} · otomatik yenileme kapalı`} className="rounded-md bg-[#fdeeee] px-1.5 py-0.5 text-[10.5px] font-bold text-[#b42323]">
          ⏳ {dl <= 0 ? "süresi doldu" : `${dl} gün kaldı`}
        </span>
      )}
    </div>
  );
}

function ageTone(age: number) {
  return age < 30 ? "bg-[#e6f6ee] text-[#0f7a4a]" : age < 90 ? "bg-[#e8f0fe] text-[#2f6fdb]" : age < 180 ? "bg-[#fff4d6] text-[#a16207]" : "bg-[#ffece3] text-[#c2410c]";
}

function Num({ n }: { n: number }) {
  return n === 0 ? (
    <span className="inline-flex h-6 min-w-7 items-center justify-center rounded-md bg-warn-bg px-1.5 text-xs font-bold text-warn">0</span>
  ) : (
    <span className="font-semibold text-ink">{nf.format(n)}</span>
  );
}

function Ring({ score }: { score: number }) {
  const c = score >= 70 ? "#16a34a" : score >= 50 ? "#d99a00" : "#dc4c1f";
  return (
    <span className="inline-flex h-9 w-9 items-center justify-center rounded-full" style={{ background: `conic-gradient(${c} ${score * 3.6}deg, #eceef2 0)` }} title={`SEO puanı ${score}/100`}>
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-[11px] font-bold" style={{ color: c }}>
        {score}
      </span>
    </span>
  );
}

function PendingMini({ label }: { label: string }) {
  return (
    <div className="rounded-xl border border-dashed border-line-strong bg-[#fafbfc] px-1 py-2.5" title="İstatistik sayfasından gelecek">
      <b className="block text-lg text-[#c4c9d2]">—</b>
      <span className="text-[11px] text-muted">{label}</span>
    </div>
  );
}

function StatMini({ label, v, color, bg }: { label: string; v: string; color: string; bg: string }) {
  return (
    <div className="rounded-xl px-1 py-2.5" style={{ background: bg }}>
      <b className="block text-lg" style={{ color }}>{v}</b>
      <span className="text-[11px] text-muted">{label}</span>
    </div>
  );
}

function Mini({ label, v, p, periodLabel }: { label: string; v: number; p: number | null; periodLabel: string }) {
  return (
    <div className={"rounded-xl px-1 py-2.5 " + (label === "favori" ? "bg-[#fdeef3]" : "bg-[#f1ecfd]")}>
      <b className={"block text-lg " + ((p ?? v) === 0 ? "text-warn" : label === "favori" ? "text-[#c2416e]" : "text-[#6d4ad8]")}>{nf.format(p ?? v)}</b>
      <span className="text-[11px] text-muted">{label}</span>
      {p != null && <span className="block text-[10.5px] text-muted">toplam {nf.format(v)} · {periodLabel}</span>}
    </div>
  );
}

function PoolView({ pool, groups, showListings }: { pool: Map<string, TagStat>; groups: ReturnType<typeof swapSuggestions>["groups"]; showListings: (label: string, ids: number[]) => void }) {
  const list = [...pool.values()];
  const good = list.filter((t) => t.kind === "good").sort((a, b) => b.avgViews - a.avgViews);
  const bad = list.filter((t) => t.kind === "bad").sort((a, b) => b.n - a.n);
  const maxAvg = good[0]?.avgViews || 1;
  const [showAll, setShowAll] = useState(false);
  const table = (items: TagStat[], kind: "good" | "bad") => (
    <table className="ptable w-full text-sm">
      <thead>
        <tr className="text-[11px] uppercase tracking-wide text-muted">
          <th className="px-4 py-2 text-left font-semibold">Kelime</th>
          <th className="px-3 py-2 text-right font-semibold">Kaç ilanda</th>
          <th className="px-3 py-2 text-right font-semibold">İlan başı görüntülenme</th>
          <th className="px-3 py-2 text-right font-semibold">Favori</th>
          <th className="px-4 py-2" />
        </tr>
      </thead>
      <tbody>
        {items.slice(0, showAll ? 200 : 15).map((t) => (
          <tr key={t.tag} className="border-t border-line">
            <td className="px-4 py-2 font-semibold">{t.tag}</td>
            <td className="px-3 py-2 text-right tabular-nums">{t.n}</td>
            <td className={"px-3 py-2 text-right tabular-nums " + (kind === "bad" ? "font-bold text-warn" : "")}>{t.avgViews.toFixed(1)}</td>
            <td className="px-3 py-2 text-right tabular-nums">{t.favs}</td>
            <td className="px-4 py-2">
              <span className="inline-block h-1.5 w-20 overflow-hidden rounded-full bg-[#eceef2] align-middle">
                <i className={"block h-full rounded-full " + (kind === "good" ? "bg-ok" : "bg-warn")} style={{ width: kind === "good" ? `${Math.max(6, (t.avgViews / maxAvg) * 100)}%` : "5%" }} />
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="overflow-hidden rounded-2xl border border-line bg-white">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h3 className="font-bold">✅ Çalışan kelimeler</h3>
            <span className="text-xs text-muted">{good.length} kelime</span>
          </div>
          {table(good, "good")}
        </div>
        <div className="overflow-hidden rounded-2xl border border-line bg-white">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h3 className="font-bold">⛔ Çalışmayan kelimeler</h3>
            <span className="text-xs text-muted">{bad.length} kelime · 3+ ilanda, hiç favori yok</span>
          </div>
          {table(bad, "bad")}
        </div>
      </div>
      {(good.length > 15 || bad.length > 15) && (
        <button type="button" onClick={() => setShowAll(!showAll)} className="mx-auto cursor-pointer text-sm font-semibold text-accent">
          {showAll ? "Daha az göster" : "Hepsini göster"}
        </button>
      )}
      <div className="overflow-hidden rounded-2xl border border-line bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h3 className="font-bold">🔁 Değiştirme önerileri</h3>
          <span className="text-xs text-muted">çalışan kelime benzer ilanı anlatıyor ama o ilanda yok · {groups.length} öneri</span>
        </div>
        {groups.slice(0, 60).map((g) => (
          <SwapRow key={g.weak + g.strong} g={g} showListings={showListings} />
        ))}
        {!groups.length && <p className="px-4 py-8 text-center text-sm text-muted">Şimdilik öneri yok.</p>}
        <p className="border-t border-line px-4 py-2.5 text-xs text-muted">&quot;Kontrol et&quot;: kelime eRank&apos;te aranıyor mu ve her ilanın görseline bakılarak tasarımı gerçekten anlatıyor mu, panel kendisi test eder. Etsy&apos;de değişiklik sadece senin onayınla yapılır.</p>
      </div>
    </div>
  );
}

/** Satan ilan: Esra hocanın kuralıyla ürün ailesi türet (Tasarım Stüdyosu'na referans olarak gider); grup sürümü Stüdyo'daki tasarım kartından yapılır */
function WinnerBox({ r }: { r: Row }) {
  const [busy, start] = useTransition();
  const [mode, setMode] = useState<"aile" | "grup" | null>(null);
  const [res, setRes] = useState<{ ok: boolean; refId?: string; concepts?: { variant: string; tr: string }[]; plan?: string; error?: string } | null>(null);
  const run = (m: "aile" | "grup") =>
    start(async () => {
      setMode(m);
      setRes(null);
      const x = await fetch("/api/analiz/family", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ listingId: r.listing_id, mode: m }) })
        .then((y) => y.json())
        .catch(() => ({ ok: false, error: "Sunucuya ulaşılamadı." }));
      setRes(x);
    });
  const [fam, setFam] = useState<FamilyMember[] | null>(null);
  const loadFam = () => start(async () => setFam(await familyOf(r.listing_id)));
  const LBL: Record<string, string> = mode === "grup" ? { style: "Ekip sürümü", free: "Aile / gezi sürümü", fresh: "İş yeri / okul sürümü" } : { style: "Aynı stil · yeni konu", free: "Aynı konu · çok satan stil", fresh: "Yakın niş / yeni vesile" };
  return (
    <div className="rounded-xl border border-[#f2d48a] bg-gradient-to-br from-[#fffaeb] to-[#fff3d6] p-3">
      <div className="mb-1 text-[13px] font-bold">🏆 Kazanan ilan · büyütelim</div>
      <p className="mb-2.5 text-[12px] leading-relaxed text-[#7a5a0a]">
        {r.all!.orders} satış, {r.all!.visits} ziyaret. Bu ilana dokunmadan, satış verisine ve bu ilanın başlık/etiketlerine göre yeni ilanlar türet.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => run("aile")} className="h-9 cursor-pointer rounded-lg bg-gradient-to-r from-[#d97706] to-[#ea580c] px-3 text-[13px] font-semibold text-white hover:brightness-110 disabled:opacity-60">
          {busy && mode === "aile" ? "⏳ Aile hazırlanıyor…" : "🧬 Ürün ailesi türet"}
        </button>
      </div>
      {res && !res.ok && <p className="mt-2 text-xs font-semibold text-warn">{res.error}</p>}
      {res?.ok && (
        <div className="mt-3 rounded-lg bg-white/80 p-2.5 text-[12.5px] leading-relaxed">
          <ul className="space-y-1">
            {(res.concepts ?? []).map((c) => (
              <li key={c.variant}>
                <b>{LBL[c.variant] ?? c.variant}:</b> {c.tr}
              </li>
            ))}
          </ul>
          {res.plan && <p className="mt-2 rounded-md bg-[#f1ecfd] px-2 py-1.5 text-[#4c2fa8]">👥 {res.plan}</p>}
          <Link href="/studyo" className="mt-2 inline-block font-semibold text-accent hover:underline">
            Tasarım Stüdyosu&apos;nda üret →
          </Link>
        </div>
      )}
      <div className="mt-3 border-t border-[#f2d48a] pt-2.5">
        {!fam ? (
          <button type="button" disabled={busy} onClick={loadFam} className="cursor-pointer text-[12.5px] font-semibold text-[#a16207] hover:underline">
            📈 Bu ilandan türetilenler işe yaradı mı?
          </button>
        ) : fam.length === 0 ? (
          <p className="text-[12px] text-[#7a5a0a]">Bu ilandan henüz türetilmiş tasarım yok.</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wide text-[#a16207]">Türetilenler · 7. günde ilk bakış, 14. günde karar</div>
            {fam.map((m) => (
              <div key={m.designId} className="flex items-center justify-between gap-2 rounded-lg bg-white/80 px-2.5 py-1.5 text-[12px]">
                <span className="min-w-0 truncate">{m.concept}</span>
                <span className="flex shrink-0 items-center gap-2">
                  {m.listingId && <span className="tabular-nums text-muted">{m.visits} ziyaret · {m.favorites} fav · {m.orders} sipariş</span>}
                  <span className={"rounded-full px-2 py-0.5 text-[10.5px] font-bold " + (m.verdict.startsWith("✓") ? "bg-ok-bg text-ok" : m.verdict.startsWith("✕") ? "bg-warn-bg text-warn" : "bg-[#eef1f6] text-[#4b5563]")}>{m.verdict}</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Reklamlar: Veri yükleme'den gelen reklam ilanları ve kapatılacak kelimeler (kapatma Etsy'de senin elinle) */
function AdsView({ ads, kws }: { ads: AdRow[]; kws: AdKw[] }) {
  const [closed, setClosed] = useState<Set<number>>(() => new Set(kws.filter((k) => k.closed).map((k) => k.id)));
  const usd = (n: number) => `$${n.toFixed(2)}`;
  if (!ads.length && !kws.length)
    return (
      <div className="rounded-2xl border border-line bg-white px-6 py-14 text-center">
        <div className="text-3xl">📣</div>
        <h2 className="mt-2 text-lg font-bold">Reklam verisi yok</h2>
        <p className="mx-auto mt-1 max-w-lg text-sm text-muted">
          Menüden <b>Veri yükleme → Reklam yükle</b>: Etsy Ads sayfasını Spend&apos;e göre sıralayıp ilk iki sayfanın ekran görüntüsünü yapıştır. Kelimeler için <b>Reklam kelimeleri</b>.
        </p>
        <Link href="/veri?tur=reklam" className="mt-4 inline-flex h-10 items-center rounded-xl bg-accent px-4 text-sm font-semibold text-white">Reklam yükle →</Link>
      </div>
    );
  const spend = ads.reduce((s, a) => s + a.spend, 0);
  const rev = ads.reduce((s, a) => s + a.revenue, 0);
  // kapatılacaklar: para harcamış, tıklanmış ama hiç sipariş getirmemiş kelimeler
  const kill = kws.filter((k) => k.orders === 0 && k.spend >= 1 && k.clicks >= 3).sort((a, b) => b.spend - a.spend);
  const toggle = async (k: AdKw) => {
    const on = !closed.has(k.id);
    const n = new Set(closed);
    if (on) n.add(k.id);
    else n.delete(k.id);
    setClosed(n);
    await fetch("/api/veri/kelime-kapat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: k.id, closed: on }) }).catch(() => null);
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi icon="💸" color="#dc4c1f" label="Reklam harcaması" value={usd(spend)} sub={`${ads.length} ilan · son yükleme`} />
        <Kpi icon="💰" color="#0f7a4a" label="Reklam geliri" value={usd(rev)} sub={spend ? `ROAS ${(rev / spend).toFixed(2)}` : "—"} />
        <Kpi icon="🛒" color="#2f6fdb" label="Reklam siparişi" value={String(ads.reduce((s, a) => s + a.orders, 0))} sub={`${ads.reduce((s, a) => s + a.clicks, 0)} tık`} />
        <Kpi icon="✂️" color="#b7860b" label="Kapatılacak kelime" value={String(kill.filter((k) => !closed.has(k.id)).length)} sub="para yakıp satış getirmeyen" />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="overflow-hidden rounded-2xl border border-line bg-white">
          <div className="border-b border-line px-4 py-3 font-bold">📣 Reklamdaki ilanlar · harcamaya göre</div>
          <table className="ptable w-full text-[13px]">
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-muted">
                <th className="px-4 py-2 text-left">İlan</th>
                <th className="px-2 py-2 text-right">Tık</th>
                <th className="px-2 py-2 text-right">Sipariş</th>
                <th className="px-2 py-2 text-right">Harcama</th>
                <th className="px-4 py-2 text-right">Gelir</th>
              </tr>
            </thead>
            <tbody>
              {ads.slice(0, 60).map((a, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="max-w-[260px] truncate px-4 py-2 font-medium">{a.title}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{a.clicks}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{a.orders ? <b className="text-ok">{a.orders}</b> : 0}</td>
                  <td className={"px-2 py-2 text-right tabular-nums " + (a.orders === 0 && a.spend >= 2 ? "font-bold text-warn" : "")}>{usd(a.spend)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{usd(a.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="overflow-hidden rounded-2xl border border-line bg-white">
          <div className="border-b border-line px-4 py-3">
            <div className="font-bold">✂️ Kapatılacak kelimeler</div>
            <div className="text-xs text-muted">Etsy Ads → ilanı aç → kelimenin yanındaki düğmeyi kapat. Kapattıktan sonra burada &quot;Kapattım&quot; işaretle.</div>
          </div>
          {kill.length === 0 && <p className="px-4 py-8 text-center text-sm text-muted">Şimdilik para yakan kelime yok (ya da kelime görüntüsü yüklenmedi).</p>}
          {kill.slice(0, 80).map((k) => (
            <div key={k.id} className={"flex items-center justify-between gap-2 border-t border-line px-4 py-2 text-[13px] " + (closed.has(k.id) ? "opacity-50" : "")}>
              <div className="min-w-0">
                <div className="font-semibold">{k.keyword}</div>
                <div className="truncate text-[11.5px] text-muted">{k.listing_title || "ilan"} · {k.clicks} tık · {usd(k.spend)} harcama · 0 sipariş</div>
              </div>
              <button type="button" onClick={() => toggle(k)} className={"h-8 shrink-0 cursor-pointer rounded-lg px-3 text-xs font-bold " + (closed.has(k.id) ? "bg-ok text-white" : "border border-line-strong bg-white hover:border-accent hover:text-accent")}>
                {closed.has(k.id) ? "✓ Kapattım" : "Kapattım"}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Kaynaklar: panelden çıkan ilanlar nereden geldi ve hangisi işe yarıyor (30+ günlük ilanlar karşılaştırılır) */
function SourcesView({ rows, sources }: { rows: Row[]; sources: Record<number, "trend" | "referans" | "aile" | "grup"> }) {
  const groups: { id: string; label: string; emoji: string; test: (r: Row) => boolean }[] = [
    { id: "trend", label: "Trend raporundan", emoji: "📈", test: (r) => sources[r.listing_id] === "trend" },
    { id: "referans", label: "Referans görselden", emoji: "🖼", test: (r) => sources[r.listing_id] === "referans" },
    { id: "aile", label: "Ürün ailesi", emoji: "🧬", test: (r) => sources[r.listing_id] === "aile" },
    { id: "grup", label: "Grup sürümü", emoji: "👥", test: (r) => sources[r.listing_id] === "grup" },
    { id: "diger", label: "Panel dışı (elle / eski)", emoji: "📁", test: (r) => !sources[r.listing_id] },
  ];
  const stat = (list: Row[]) => {
    const old = list.filter((r) => r.state === "active" && r.age >= 14);
    const n = old.length || 1;
    // ziyaret verisi ilan başına artık yok: Etsy API'nin kesin görüntülenmesi kullanılır
    const v = old.reduce((s, r) => s + (r.views ?? 0), 0);
    const f = old.reduce((s, r) => s + (r.all?.favorites ?? r.favorites), 0);
    const o = old.reduce((s, r) => s + (r.all?.orders ?? 0), 0);
    const sold = old.filter((r) => (r.all?.orders ?? 0) > 0).length;
    // durum: yeşil = satış almış, sarı = 30 günü geçmiş ve hiç satmamış, mavi = henüz satmamış ama 30 günden genç
    const green = list.filter((r) => (r.all?.orders ?? 0) > 0).length;
    const yellow = list.filter((r) => (r.all?.orders ?? 0) === 0 && r.age >= 30).length;
    const blue = list.length - green - yellow;
    return { total: list.length, old: old.length, v: v / n, f: f / n, o, soldPct: old.length ? (sold / old.length) * 100 : 0, green, yellow, blue };
  };
  const all = groups.map((g) => ({ ...g, s: stat(rows.filter(g.test)) }));
  const best = Math.max(...all.map((g) => g.s.soldPct));
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-muted">Panelden çıkan ilanlar hangi yolla üretildi ve 14 günü geçenler ne kadar iş yaptı. İşe yaramayan kaynaktan uzak durmak ya da o sistemi değiştirmek için.</p>
      <div className="grid gap-3 md:grid-cols-3 2xl:grid-cols-5">
        {all.map((g) => (
          <div key={g.id} className={"rounded-2xl border bg-white p-4 " + (g.s.old && g.s.soldPct === best ? "border-[#bfe3cf] shadow-[0_0_0_3px_#e9f7ef]" : "border-line")}>
            <div className="flex items-center gap-2 text-[15px] font-bold">
              <span className="text-xl">{g.emoji}</span> {g.label}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5 text-[12px] font-semibold">
              <span title="İlanda, henüz satış yok (30 günden genç)" className="rounded-lg border border-[#c9dafe] bg-[#eaf1ff] px-2 py-0.5 text-[#1d4ed8]">{g.s.blue} ilanda</span>
              <span title="Satış almaya başlayan ilanlar" className="rounded-lg border border-[#bfe3cf] bg-ok-bg px-2 py-0.5 text-ok">{g.s.green} satıyor</span>
              <span title="30 günü geçti, hiç satış almadı" className="rounded-lg border border-[#f1dc9a] bg-[#fdf6e0] px-2 py-0.5 text-[#8a6a00]">{g.s.yellow} 30+ gün satışsız</span>
            </div>
            <div className="mt-1 text-xs text-muted">{g.s.total} ilan · {g.s.old} tanesi 14+ günlük</div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-[13px]">
              <div className="rounded-lg bg-[#f7f8fa] p-2"><div className="text-[11px] text-muted">Satış alan</div><b className={g.s.soldPct >= 10 ? "text-ok" : g.s.old ? "text-warn" : ""}>%{g.s.soldPct.toFixed(1)}</b></div>
              <div className="rounded-lg bg-[#f7f8fa] p-2"><div className="text-[11px] text-muted">Toplam sipariş</div><b>{g.s.o}</b></div>
              <div className="rounded-lg bg-[#f7f8fa] p-2"><div className="text-[11px] text-muted">İlan başı görüntülenme</div><b>{g.s.v.toFixed(1)}</b></div>
              <div className="rounded-lg bg-[#f7f8fa] p-2"><div className="text-[11px] text-muted">İlan başı favori</div><b>{g.s.f.toFixed(2)}</b></div>
            </div>
            {g.s.old > 0 && g.s.old < 10 && <div className="mt-2 text-[11px] text-muted">Az ilan var; karar için en az 10 ilan bekle.</div>}
          </div>
        ))}
      </div>
      <FixedSummary rows={rows} />
    </div>
  );
}

/** Panelde düzeltilen ilanlar: düzeltmeden sonra işe yaradı mı (7+ gün sonra öncesi/sonrası karşılaştırılır) */
function FixedSummary({ rows }: { rows: Row[] }) {
  const fixed = rows.filter((r) => !!r.fix);
  const [open, setOpen] = useState<string | null>(null);
  const of = (res: string) => fixed.filter((r) => r.fix!.res === res);
  const cells = [
    { id: "iyi", label: "Yükseliyor ↑", cls: "text-ok" },
    { id: "ayni", label: "Aynı →", cls: "text-[#8a5a00]" },
    { id: "kotu", label: "Düşüyor ↓", cls: "text-warn" },
    { id: "bekle", label: "Veri bekliyor", cls: "text-muted" },
  ];
  const orders = fixed.reduce((s, r) => s + (r.all?.orders ?? 0), 0);
  const list = open ? of(open) : [];
  return (
    <div className="rounded-2xl border border-[#ddd3fb] bg-white p-4">
      <div className="flex items-center gap-2 text-[15px] font-bold">
        <span className="text-xl">✏️</span> Panelde düzeltilenler
      </div>
      <div className="mt-1 text-xs text-muted">{fixed.length} ilan düzeltildi · bu ilanların toplam siparişi {orders} · sonuç düzeltmeden en az 7 gün sonra görünür · kutuya tıkla, ilanları gör</div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-[13px] md:grid-cols-4">
        {cells.map((c) => {
          const n = of(c.id).length;
          return (
            <button
              key={c.id}
              type="button"
              disabled={!n}
              onClick={() => setOpen(open === c.id ? null : c.id)}
              className={"cursor-pointer rounded-lg p-2 text-left disabled:cursor-default " + (open === c.id ? "bg-[#efe9ff] ring-2 ring-[#c9b8f7]" : "bg-[#f7f8fa] hover:bg-[#f1f2f5]")}
            >
              <div className="text-[11px] text-muted">{c.label}</div>
              <b className={c.cls}>{n}</b>
            </button>
          );
        })}
      </div>
      {list.length > 0 && (
        <div className="mt-3 overflow-hidden rounded-xl border border-line">
          {list.map((r) => (
            <div key={r.listing_id} className="flex items-center gap-3 border-t border-line px-3 py-2 first:border-t-0">
              {r.image_url ? <img src={r.image_url} alt="" className="h-10 w-10 shrink-0 rounded-md object-cover" /> : <div className="h-10 w-10 shrink-0 rounded-md bg-[#f1f2f5]" />}
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-semibold">{r.title}</div>
                <div className="truncate text-[11.5px] text-muted">
                  ✏️ {new Date(r.fix!.at).toLocaleDateString("tr-TR", { day: "numeric", month: "long" })} · {r.fix!.kinds.join(", ")} · {r.fix!.info}
                </div>
                {r.fix!.since && (
                  <div className="mt-1 flex flex-wrap gap-1 text-[11px] font-semibold">
                    <span className="text-muted">Düzeltmeden beri:</span>
                    <span className={"rounded-full px-2 py-0.5 " + (r.fix!.since.sales ? "bg-ok-bg text-ok" : "bg-[#f1f2f5] text-muted")}>🛒 {r.fix!.since.sales ? `${r.fix!.since.sales} satış geldi` : "satış yok"}</span>
                    {r.fix!.since.favs != null && <span className={"rounded-full px-2 py-0.5 " + (r.fix!.since.favs ? "bg-[#fdecef] text-[#c2416b]" : "bg-[#f1f2f5] text-muted")}>❤ {r.fix!.since.favs ? `${r.fix!.since.favs} favori aldı` : "favori yok"}</span>}
                    {r.fix!.since.views != null && <span className={"rounded-full px-2 py-0.5 " + (r.fix!.since.views ? "bg-[#eef3ff] text-[#2f4fb8]" : "bg-[#f1f2f5] text-muted")}>👁 {r.fix!.since.views ? `${r.fix!.since.views} görüntülenme aldı` : "görüntülenme yok"}</span>}
                  </div>
                )}
              </div>
              <a href={`/analiz/duzelt/${r.listing_id}`} className="shrink-0 rounded-lg border border-line-strong px-2.5 py-1 text-[12px] font-semibold hover:border-accent hover:text-accent">Düzelt</a>
              <a href={`https://www.etsy.com/listing/${r.listing_id}`} target="_blank" rel="noreferrer" className="shrink-0 text-[12px] font-semibold text-accent hover:underline">Etsy ↗</a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Tek değiştirme önerisi: kontrol (eRank + tasarıma uygunluk) → onaylı uygulama */
function SwapRow({ g, showListings }: { g: ReturnType<typeof swapSuggestions>["groups"][number]; showListings: (label: string, ids: number[]) => void }) {
  const [chk, setChk] = useState<SwapCheck | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ask, setAsk] = useState(false);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const fits = chk?.items.filter((i) => i.fits) ?? [];
  const misfit = chk?.items.filter((i) => !i.fits) ?? [];
  return (
    <div className="border-b border-line px-4 py-3 last:border-0">
      <div className="grid grid-cols-[1fr_auto] items-center gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="rounded-lg border border-[#f3c7b1] px-2 py-0.5 font-semibold text-warn line-through decoration-warn/40">{g.weak}</span>
            <span className="font-bold text-muted">→</span>
            <span className="rounded-lg bg-ok-bg px-2 py-0.5 font-semibold text-ok">{g.strong}</span>
            {chk && <span className={"rounded-full px-2 py-0.5 text-[11px] font-semibold " + (chk.erankOk ? "bg-ok-bg text-ok" : "bg-warn-bg text-warn")}>{chk.erankNote}</span>}
          </div>
          <div className="mt-1 text-xs text-muted">
            {g.listings.length} ilanda · &quot;{g.strong}&quot; {g.strongStat.n} ilanda ilan başı {g.strongStat.avgViews.toFixed(1)} görüntülenme getiriyor; &quot;{g.weak}&quot; {g.weakStat.n} ilanda hiç favori getirmemiş
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => showListings(`${g.weak} → ${g.strong}`, g.listings)} className="h-8 cursor-pointer whitespace-nowrap rounded-lg border border-line-strong bg-white px-3 text-[13px] font-semibold hover:border-accent hover:text-accent">
            {g.listings.length} ilanı gör
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              start(async () => {
                setErr(null);
                setDoneMsg(null);
                const r = await checkSwap(g.weak, g.strong, g.listings);
                if (r.ok) setChk(r.data);
                else setErr(r.error);
              })
            }
            className="h-8 cursor-pointer whitespace-nowrap rounded-lg bg-gradient-to-r from-[#7c5cf0] to-[#4f7cf7] px-3 text-[13px] font-semibold text-white hover:brightness-110 disabled:opacity-60"
          >
            {busy && !ask ? "⏳ Kontrol ediliyor…" : chk ? "↻ Yeniden kontrol" : "🔍 Kontrol et"}
          </button>
        </div>
      </div>
      {err && <p className="mt-2 text-xs font-semibold text-warn">{err}</p>}
      {doneMsg && <p className="mt-2 rounded-lg bg-ok-bg px-3 py-2 text-xs font-semibold text-ok">{doneMsg}</p>}
      {chk && chk.erankOk && chk.items.length > 0 && !doneMsg && (
        <div className="mt-3 rounded-xl border border-line bg-[#fafbfc] p-3">
          <div className="mb-2 text-xs font-semibold">
            <span className="text-ok">✓ {fits.length} ilanda tasarıma uyuyor</span>
            {misfit.length > 0 && <span className="ml-3 text-warn">✕ {misfit.length} ilanda uymuyor (bunlara dokunulmaz)</span>}
          </div>
          <div className="flex max-h-64 flex-col gap-1.5 overflow-auto">
            {chk.items.map((i) => (
              <div key={i.id} className="flex items-center gap-2.5 text-[12.5px]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {i.image ? <img src={i.image} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover" /> : <span className="h-9 w-9 shrink-0 rounded-md bg-line" />}
                <span className={"shrink-0 font-bold " + (i.fits ? "text-ok" : "text-warn")}>{i.fits ? "✓" : "✕"}</span>
                <span className="min-w-0 flex-1 truncate">{i.title}</span>
                <span className="shrink-0 text-muted">{i.reason}</span>
              </div>
            ))}
          </div>
          {fits.length > 0 &&
            (ask ? (
              <div className="mt-3 rounded-lg bg-[#fff6dc] p-3 text-[13px]">
                <p className="font-medium text-[#92650a]">
                  ⚠️ {fits.length} yayındaki ilanda &quot;{g.weak}&quot; etiketi &quot;{g.strong}&quot; ile değişecek. Başlık, görsel, fiyat ve diğer etiketler aynı kalır; eski hali kayda geçer.
                </p>
                <div className="mt-2 flex gap-2">
                  <button type="button" disabled={busy} onClick={() => setAsk(false)} className="h-9 cursor-pointer rounded-lg border border-line-strong bg-white px-3 text-[13px] font-semibold">
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      start(async () => {
                        const r = await applySwap(g.weak, g.strong, fits.map((f) => f.id), true);
                        setAsk(false);
                        if (r.ok) setDoneMsg(`${r.data.done} ilanda etiket değişti${r.data.skipped ? `, ${r.data.skipped} ilan zaten değişmişti` : ""}.`);
                        else setErr(r.error);
                      })
                    }
                    className="h-9 cursor-pointer rounded-lg bg-accent px-3 text-[13px] font-semibold text-white disabled:opacity-60"
                  >
                    {busy ? "Uygulanıyor…" : "Onayla, Etsy'de uygula"}
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => setAsk(true)} className="mt-3 h-9 cursor-pointer rounded-lg bg-accent px-3.5 text-[13px] font-semibold text-white hover:brightness-105">
                Uygun {fits.length} ilanda değiştir…
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

/** Sepette bırakılanlar: dün, 7, 10, 20, 30 gün (10 ve 20 gün günlük kayıtlardan toplanır) */
function CartCard({ carts }: { carts: Cart[] }) {
  if (!carts.length) return null;
  const days = carts
    .filter((c) => c.period.startsWith("gun:"))
    .map((c) => ({ ...c, day: c.period.slice(4) }))
    .sort((a, b) => (a.day < b.day ? 1 : -1));
  const byP = Object.fromEntries(carts.map((c) => [c.period, c]));
  const sumDays = (n: number) => (days.length >= n ? days.slice(0, n).reduce((s, d) => s + d.carts, 0) : null);
  const items: { label: string; v: number | null; note?: string }[] = [
    { label: "Dün", v: days[0]?.carts ?? null, note: days[0] ? new Date(days[0].day).toLocaleDateString("tr-TR", { day: "numeric", month: "short" }) : undefined },
    { label: "Son 7 gün", v: byP.last_7?.carts ?? null },
    { label: "Son 10 gün", v: sumDays(10), note: days.length < 10 ? `${days.length}/10 gün birikti` : undefined },
    { label: "Son 20 gün", v: sumDays(20), note: days.length < 20 ? `${days.length}/20 gün birikti` : undefined },
    { label: "Son 30 gün", v: byP.last_30?.carts ?? null, note: byP.last_30 ? `${byP.last_30.listings} ilan · $${Math.round(Number(byP.last_30.revenue))} potansiyel` : undefined },
  ];
  return (
    <div className="rounded-2xl border border-[#f6d9b8] bg-gradient-to-r from-[#fff4ea] to-white px-4 py-3.5">
      <div className="mb-2.5 flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#ea7a2a] text-base text-white shadow-sm">🛒</span>
        <span className="text-sm font-bold">Sepette bırakılanlar</span>
        <span className="text-xs text-muted">· sepete eklenip henüz alınmayan</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {items.map((i) => (
          <div key={i.label} className="rounded-xl bg-white px-3 py-2.5 ring-1 ring-[#f6d9b8]">
            <div className="text-[11px] font-semibold text-muted">{i.label}</div>
            <div className={"mt-0.5 text-xl font-bold " + (i.v == null ? "text-[#c4c9d2]" : "text-[#c2560f]")}>{i.v == null ? "—" : nf.format(i.v)}</div>
            {i.note && <div className="text-[10.5px] text-muted">{i.note}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** İlgi var, satış yok: inceleme adımları + elle girilen rakip fiyatıyla karşılaştırma (Etsy'de otomatik tarama yok) */
function InterestBox({ r }: { r: Row }) {
  const a = interestAlert(r)!;
  const key = `podRakip:${r.listing_id}`;
  const [txt, setTxt] = useState(() => {
    try { return localStorage.getItem(key) ?? ""; } catch { return ""; }
  });
  const prices = txt.split(/[^0-9.,]+/).map((x) => parseFloat(x.replace(",", "."))).filter((n) => n > 0 && n < 1000);
  const avg = prices.length ? prices.reduce((s, n) => s + n, 0) / prices.length : null;
  const mine = r.price;
  const diff = avg != null && mine ? ((mine - avg) / avg) * 100 : null;
  const q = (r.tags[0] ?? r.title.split(" ").slice(0, 4).join(" ")).trim();
  const save = (v: string) => { setTxt(v); try { localStorage.setItem(key, v); } catch {} };
  return (
    <div className="rounded-xl border border-[#bcd8f7] bg-gradient-to-br from-[#f3f8ff] to-[#e9f2fd] p-3">
      <div className="mb-1 text-[13px] font-bold">🛒 İlgi var, satış yok · neden alınmıyor?</div>
      <p className="mb-2 text-[12px] leading-relaxed text-[#2a4f7a]">{a.reason}. İnsanlar beğeniyor ama karar anında vazgeçiyor.</p>
      <ol className="mb-2.5 list-decimal space-y-1 pl-4 text-[12px] leading-relaxed text-[#2a4f7a]">
        <li>İlanı incele: kapak dışındaki fotoğraflar, renk ve beden görselleri, kargo süresi.</li>
        <li>
          Rakip fiyatlarına bak: Etsy&apos;de{" "}
          <a href={`https://www.etsy.com/search?q=${encodeURIComponent(q)}`} target="_blank" rel="noreferrer" className="font-semibold text-accent underline">“{q}” aramasını aç ↗</a>
          , ilk sayfadaki benzer tişörtlerin fiyatlarını aşağıya yaz.
        </li>
        <li>Rakipler senden ucuzsa önce indirimi artırmayı ya da fiyatı biraz düşürmeyi dene; 14 gün izle.</li>
      </ol>
      <label className="mb-1 block text-[11.5px] font-semibold text-[#2a4f7a]">Rakip fiyatları ($, boşluk ya da virgülle)</label>
      <input value={txt} onChange={(e) => save(e.target.value)} placeholder="ör. 24.99 22.50 27" className="w-full rounded-lg border border-[#bcd8f7] bg-white px-2.5 py-1.5 text-[13px] tabular-nums outline-none focus:border-accent" />
      {avg != null && (
        <div className="mt-2 rounded-lg bg-white/80 px-2.5 py-2 text-[12px] leading-relaxed">
          Rakip ortalaması <b className="tabular-nums">${avg.toFixed(2)}</b> ({prices.length} fiyat)
          {mine ? <> · senin fiyatın <b className="tabular-nums">${mine.toFixed(2)}</b></> : " · ilanın fiyatı panelde yok"}
          {diff != null && (
            <div className={"mt-1 font-semibold " + (diff > 5 ? "text-warn" : "text-ok")}>
              {diff > 5
                ? `Rakiplerden %${diff.toFixed(0)} pahalısın. Öneri: indirimi artırmayı ya da fiyatı düşürmeyi dene.`
                : "Fiyatın rakiplerle uyumlu. Sorun büyük ihtimalle fotoğraflarda ya da kargo süresinde."}
            </div>
          )}
          <div className="mt-1 text-[11px] text-muted">Sadece öneri; fiyatı panel değiştirmez.</div>
        </div>
      )}
    </div>
  );
}
