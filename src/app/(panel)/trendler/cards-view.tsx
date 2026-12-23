"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { RLink } from "./research-link";
import { newConcepts, refreshDailyPicks, refreshPodFeed, refreshTrendCards } from "../actions";
import { PlacementCounts, defaultCounts, expandCounts, type PlaceCounts } from "../placement-counts";
import { PRODUCTS, isProduct, type ProductType } from "@/lib/products";

export type CardRow = {
  id: string;
  topic_key: string;
  title_en: string;
  title_tr: string;
  summary_tr: string;
  category: string;
  sources: string[];
  headlines: { title: string; link: string; source: string; at: string }[];
  trend_score: number;
  pod_score: number;
  demand: string;
  ip_risk: string;
  ip_note: string;
  lifespan: string;
  peak_date: string | null;
  hot?: boolean;
  fast_tr?: string;
  lasting_tr?: string;
  feed_at?: string | null;
  source_label?: string;
  source_url?: string;
  urgency?: string;
  concepts: { en: string; tr: string }[];
  traffic: number | null;
  first_seen: string;
  updated_at: string;
};

const CAT: Record<string, { label: string; cls: string }> = {
  spor: { label: "Spor", cls: "bg-[#e3f6e8] text-[#1e7a46]" },
  eglence: { label: "Eğlence", cls: "bg-[#fde7f1] text-[#b0246a]" },
  ozel_gun: { label: "Özel gün", cls: "bg-[#efe9fb] text-[#5b3cc4]" },
  politika: { label: "Politika", cls: "bg-[#eef0f3] text-[#4a5160]" },
  kultur: { label: "Kültür", cls: "bg-[#eef0f3] text-[#4a5160]" },
  teknoloji: { label: "Teknoloji", cls: "bg-[#e6effc] text-[#2257d6]" },
  hayvan_doga: { label: "Hayvan & doğa", cls: "bg-[#e6f4ec] text-[#1e7a46]" },
  mizah: { label: "Mizah", cls: "bg-[#fff6d6] text-[#9a6700]" },
  is: { label: "İş", cls: "bg-[#eef0f3] text-[#4a5160]" },
  dunya: { label: "Dünya", cls: "bg-[#eef0f3] text-[#4a5160]" },
  gundem: { label: "Gündem", cls: "bg-[#eef0f3] text-[#4a5160]" },
};
const DEMAND: Record<string, { label: string; cls: string }> = {
  viral: { label: "Viral", cls: "border-[#c9ced8] text-ink" },
  yuksek: { label: "Yüksek talep", cls: "border-[#9fd9b4] bg-[#f1fbf4] text-[#1e7a46]" },
  orta: { label: "Orta talep", cls: "border-[#f0d48a] bg-[#fffaeb] text-[#9a6700]" },
  dusuk: { label: "Düşük talep", cls: "border-[#e3e6eb] text-muted" },
};
const RISK: Record<string, { label: string; cls: string }> = {
  yok: { label: "İsim/logo riski: yok", cls: "border-[#9fd9b4] bg-[#f1fbf4] text-[#1e7a46]" },
  dusuk: { label: "İsim/logo riski: düşük", cls: "border-[#9fd9b4] bg-[#f1fbf4] text-[#1e7a46]" },
  orta: { label: "İsim/logo riski: orta", cls: "border-[#f0d48a] bg-[#fffaeb] text-[#9a6700]" },
  yuksek: { label: "İsim/logo riski: yüksek", cls: "border-[#f3b8a5] bg-[#fff1ec] text-[#b3361b]" },
};
const LIFE: Record<string, string> = {
  cok_kisa: "Çok kısa",
  birkac_gun: "Birkaç gün",
  birkac_hafta: "Birkaç hafta",
  sezonluk: "Sezonluk",
  surekli: "Sürekli (yıl boyu)",
};

const QUALITY: Record<string, string> = { low: "Taslak (en ucuz)", medium: "Normal", high: "Yüksek (en pahalı)" };

const dateFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "Europe/Istanbul" });
const timeFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

const sel = "h-10 rounded-lg border border-line-strong bg-white px-2 text-sm";
const orangeBtn = "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#f05a22] px-3 text-sm font-semibold text-white hover:bg-[#d84a15] disabled:opacity-60";

function Chip({ cls, children }: { cls: string; children: React.ReactNode }) {
  return <span className={"whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold " + cls}>{children}</span>;
}

const peakFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "UTC" });

/** Zirve tarihine kalan gün; 21 günden azsa Etsy için geç */
function PeakChip({ date }: { date: string | null }) {
  if (!date) return null;
  const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z").getTime();
  const days = Math.round((new Date(date + "T00:00:00Z").getTime() - today) / 86400_000);
  if (days < 0) return <Chip cls="border-line text-muted">Zirve geçti</Chip>;
  if (days < 21)
    return (
      <Chip cls="border-[#f3b8a5] bg-[#fff1ec] text-[#b3361b]">
        ⛔ Etsy için geç · zirve {peakFmt.format(new Date(date + "T00:00:00Z"))} ({days} gün)
      </Chip>
    );
  return (
    <Chip cls={days < 45 ? "border-[#f0d48a] bg-[#fffaeb] text-[#9a6700]" : "border-line text-ink"}>
      ⏳ Zirve {peakFmt.format(new Date(date + "T00:00:00Z"))} ({days} gün)
    </Chip>
  );
}

function sourcesText(s: string[]) {
  return s.length <= 2 ? s.join(", ") : `${s.slice(0, 2).join(", ")} +${s.length - 2}`;
}

export type PickRow = {
  card_id: string;
  product: string;
  score: number;
  why_tr: string;
  family_tr: string;
  group_tr: string;
  timing_tr: string;
};

export function CardsView({
  cards,
  connected,
  lastCardAt,
  designCounts,
  picks,
  picksAt,
  picksContext,
  pickCards,
  shopId,
  shopName,
  shopProducts,
  hotCards,
  feedCards,
  focus = false,
}: {
  cards: CardRow[];
  connected: boolean;
  lastCardAt: string | null;
  designCounts: Record<string, number>;
  picks: PickRow[];
  picksAt: string | null;
  picksContext: string;
  pickCards: CardRow[];
  shopId: string;
  shopName: string;
  shopProducts: ProductType[];
  hotCards: CardRow[];
  feedCards: CardRow[];
  /** "Bugünün önerileri": sadece ne üretmeli + bugün değen sıcak fırsatlar */
  focus?: boolean;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [risk, setRisk] = useState("all");
  const [life, setLife] = useState("all");
  const [sort, setSort] = useState("pod");
  const [hideWeak, setHideWeak] = useState(true);
  const [detail, setDetail] = useState<CardRow | null>(null);
  const [gen, setGen] = useState<{ card: CardRow; product?: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const autoRan = useRef(false);
  const [picking, startPick] = useTransition();
  const [pickMsg, setPickMsg] = useState<string | null>(null);

  const runPicks = () =>
    startPick(async () => {
      setPickMsg("Bugünün önerileri hazırlanıyor… (yaklaşık 30 saniye)");
      const r = await refreshDailyPicks(shopId);
      setPickMsg(r.ok ? null : r.message);
      router.refresh();
    });

  const run = (force: boolean) =>
    start(async () => {
      setMsg(force ? "Yapay zekâ gündemi okuyor ve internette araştırıyor… (1–3 dakika)" : "Yapay zekâ gündemi okuyup kartları yazıyor… (yaklaşık 1 dakika)");
      const r = await refreshTrendCards(force);
      setMsg(r.message);
      router.refresh();
      if (r.ok && (r.added ?? 0) > 0) runPicks();
    });

  // Sayfa açılınca: kartlar 3 saatten, öneriler 12 saatten eskiyse kendiliğinden güncelle
  useEffect(() => {
    if (autoRan.current || !connected) return;
    autoRan.current = true;
    const cardsStale = !lastCardAt || Date.now() - new Date(lastCardAt).getTime() > 3 * 3600_000;
    const picksStale = !picksAt || Date.now() - new Date(picksAt).getTime() > 12 * 3600_000;
    if (cardsStale) run(false);
    else if (picksStale) runPicks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, lastCardAt, picksAt]);

  const list = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase("tr-TR");
    const out = cards.filter(
      (c) =>
        (cat === "all" || c.category === cat) &&
        (life === "all" || c.lifespan === life) &&
        (risk === "all" || (risk === "safe" ? c.ip_risk !== "yuksek" : c.ip_risk === "yok" || c.ip_risk === "dusuk")) &&
        (!hideWeak || c.pod_score > 3) &&
        (!needle || (c.title_tr + " " + c.title_en + " " + c.summary_tr).toLocaleLowerCase("tr-TR").includes(needle)),
    );
    out.sort((a, b) =>
      sort === "trend"
        ? b.trend_score - a.trend_score
        : sort === "new"
          ? (a.first_seen < b.first_seen ? 1 : -1)
          : b.pod_score - a.pod_score || b.trend_score - a.trend_score,
    );
    return out;
  }, [cards, q, cat, risk, life, sort, hideWeak]);

  const cats = useMemo(() => [...new Set(cards.map((c) => c.category))], [cards]);
  const hidden = cards.length - list.length;
  const weakN = cards.filter((c) => c.pod_score <= 3).length;
  const redN = cards.filter((c) => c.ip_risk === "yuksek").length;
  const showAll = () => {
    setHideWeak(false);
    setRisk("all");
    setCat("all");
    setLife("all");
    setQ("");
  };

  if (!connected) {
    return (
      <div className="rounded-xl border border-line bg-white p-8 text-center text-muted">
        Trend kartlarını yapay zekâ yazar. Önce{" "}
        <Link href="/ayarlar" className="font-semibold text-accent underline">
          Ayarlar&apos;dan OpenAI anahtarını bağla
        </Link>
        .
      </div>
    );
  }

  const pickById = new Map(pickCards.map((c) => [c.id, c]));
  const hotShown = focus
    ? [
        ...hotCards.filter((c) => !(c.fast_tr ?? "").toLocaleLowerCase("tr-TR").includes("değmez") && c.pod_score >= 4).slice(0, 3),
        // Bugünün büyük olayları: telif riski yüksek ama isimsiz açısı olan (ör. ünlü vefatı) — riskiyle birlikte
        ...feedCards.filter((c) => c.ip_risk === "yuksek" && c.category !== "politika" && c.pod_score >= 3).slice(0, 3),
      ]
    : hotCards;

  return (
    <div className="flex flex-col gap-3">
      {focus ? (
        <p className="rounded-xl border border-line bg-white px-4 py-3 text-sm leading-relaxed">
          <strong>⭐ Bugünün önerileri:</strong> sadece bugün üretmeye değenler. Önce aşağıdaki sıralı listeden başla; altta da
          bugün patlayan ve hızlı yoldan değen birkaç gündem var. Gerisi için 24 saat / 3 gün / 7 gün sekmelerine bak.
        </p>
      ) : (
        <FeedSection cards={feedCards} onDetail={setDetail} onGen={(c) => setGen({ card: c })} />
      )}
      <section className="flex flex-col gap-3 rounded-xl border-2 border-[#f5b08f] bg-[#fff9f5] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold">🎯 {shopName}: bugün ne üretmeli</h2>
            <p className="text-xs text-muted">
              Ömrü Etsy&apos;ye yeten, telifsiz potansiyeli yüksek trendler; senin satışların ve Esra Hoca&apos;nın kurallarına
              (ürün ailesi, grup siparişi) göre sıralı.{picksContext ? ` ${picksContext}.` : ""}
              {picksAt ? ` Hazırlandı: ${timeFmt.format(new Date(picksAt))}.` : ""}
            </p>
          </div>
          <button type="button" disabled={picking} onClick={runPicks} className="h-9 cursor-pointer rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold hover:border-ink disabled:opacity-60">
            {picking ? "Hazırlanıyor…" : "↻ Yeniden öner"}
          </button>
        </div>
        {pickMsg && <p className="text-sm font-semibold">{pickMsg}</p>}
        {picks.length === 0 ? (
          <p className="text-sm text-muted">{picking ? "Öneriler hazırlanıyor…" : "Henüz öneri yok."}</p>
        ) : (
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
            {picks.map((p, i) => {
              const c = pickById.get(p.card_id);
              if (!c) return null;
              const n = designCounts[c.id] ?? 0;
              return (
                <li key={p.card_id} className="flex flex-col gap-2 rounded-xl border border-line bg-white p-3">
                  <div className="flex items-start gap-2">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#f05a22] text-sm font-bold text-white">{i + 1}</span>
                    <button type="button" onClick={() => setDetail(c)} className="min-w-0 cursor-pointer text-left">
                      <h3 className="line-clamp-2 text-sm font-bold leading-snug hover:text-accent">{c.title_tr}</h3>
                      <p className="line-clamp-1 text-[11px] text-muted">{c.title_en}</p>
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Chip cls="border-[#f5b08f] bg-[#fff7f2] text-[#b3361b]">{isProduct(p.product) ? PRODUCTS[p.product].label : p.product}</Chip>
                    <Chip cls="border-line text-ink">POD {c.pod_score}</Chip>
                    <Chip cls="border-line text-muted">⚡ {LIFE[c.lifespan] ?? c.lifespan}</Chip>
                    <PeakChip date={c.peak_date} />
                  </div>
                  <p className="text-xs leading-relaxed">{p.why_tr}</p>
                  <p className="text-xs text-muted">⏱ {p.timing_tr}</p>
                  <p className="text-xs">
                    <strong>Ürün ailesi:</strong> {p.family_tr}
                  </p>
                  {p.group_tr && (
                    <p className="text-xs">
                      <strong>Grup siparişi:</strong> {p.group_tr}
                    </p>
                  )}
                  <div className="mt-auto flex items-center gap-2 pt-1">
                    <button type="button" onClick={() => setGen({ card: c, product: p.product })} className={orangeBtn}>
                      ✦ Tasarım üret
                    </button>
                    {n > 0 && (
                      <Link href={`/trendler?sekme=tasarimlar&kart=${c.id}`} className="text-xs font-semibold text-accent hover:underline">
                        Tasarımlar ({n})
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-[#f3b8a5] bg-white p-4">
        <div>
          <h2 className="font-display text-lg font-bold">{focus ? "🔥 Bugün değen sıcak fırsatlar" : "🔥 Sıcak gündem: son 24 saatte patlayanlar"}</h2>
          <p className="text-xs text-muted">
            ABD&apos;de bugün çok yazılan ve aranan olaylar (politika, spor, eğlence, viral anlar). Saatlik taramayla birlikte
            kendiliğinden yazılır. Normal Etsy sıralaması bunlar için yavaş: &quot;Hızlı yol&quot; bugün tasarla, yarın reklamla
            yayınla demektir; &quot;Kalıcı açı&quot; olaydan haftalarca kullanılabilecek isimsiz bir slogan çıkıp çıkmadığını söyler.
          </p>
        </div>
        {hotShown.length === 0 ? (
          <p className="text-sm text-muted">{focus ? "Bugün hızlı yoldan değen bir gündem yok; yukarıdaki listeye odaklan. " : ""}Son 24 saatte patlayan olay yok ya da henüz yazılmadı (her saat başı 7 geçe güncellenir).</p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
            {hotShown.map((c) => {
              const worthless = (c.fast_tr ?? "").toLocaleLowerCase("tr-TR").includes("değmez");
              return (
                <li key={c.id} className={"flex flex-col gap-2 rounded-xl border p-3 " + (worthless ? "border-line bg-ground" : "border-[#f3b8a5] bg-[#fff7f4]")}>
                  <button type="button" onClick={() => setDetail(c)} className="cursor-pointer text-left">
                    <h3 className="line-clamp-2 text-sm font-bold leading-snug hover:text-accent">{c.title_tr}</h3>
                    <p className="line-clamp-1 text-[11px] text-muted">{c.title_en}</p>
                  </button>
                  <div className="flex flex-wrap gap-1.5">
                    <span className={"rounded-md px-2 py-0.5 text-xs font-semibold " + (CAT[c.category]?.cls ?? CAT.gundem.cls)}>{CAT[c.category]?.label ?? c.category}</span>
                    <Chip cls="border-line text-ink">{c.sources.length} kaynak</Chip>
                    {c.traffic ? <Chip cls="border-line text-ink">Google {c.traffic.toLocaleString("tr-TR")}+</Chip> : null}
                    <Chip cls="border-line text-ink">POD {c.pod_score}</Chip>
                    <Chip cls={RISK[c.ip_risk]?.cls ?? ""}>🛡 {RISK[c.ip_risk]?.label}</Chip>
                  </div>
                  {c.fast_tr ? (
                    <>
                      <p className="text-xs">
                        <strong>⚡ Hızlı yol:</strong> {c.fast_tr}
                      </p>
                      <p className="text-xs">
                        <strong>♾ Kalıcı açı:</strong> {c.lasting_tr}
                      </p>
                    </>
                  ) : (
                    <p className="text-xs">{c.summary_tr}</p>
                  )}
                  {c.ip_risk === "yuksek" && c.ip_note && (
                    <p className="rounded-md bg-[#fdecea] px-2 py-1 text-xs text-[#b3261e]">
                      <strong>🛡 Telif riski yüksek:</strong> {c.ip_note}
                    </p>
                  )}
                  <div className="mt-auto flex items-center gap-2 pt-1">
                    <button type="button" onClick={() => setGen({ card: c })} className={worthless ? orangeBtn.replace("bg-[#f05a22]", "bg-[#9aa1ad]").replace("hover:bg-[#d84a15]", "hover:bg-[#7d8490]") : orangeBtn}>
                      ✦ Tasarım üret
                    </button>
                    <span className="ml-auto text-[11px] text-muted">🕒 {timeFmt.format(new Date(c.first_seen))}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {!focus && (<>
      <h2 className="mt-2 font-display text-lg font-bold">Tüm trendler</h2>
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Trendlerde ara…"
          className="h-10 min-w-[220px] flex-1 rounded-lg border border-line-strong bg-white px-3 text-sm outline-none focus:border-accent"
        />
        <select value={cat} onChange={(e) => setCat(e.target.value)} className={sel} aria-label="Kategori">
          <option value="all">Tüm kategoriler</option>
          {cats.map((c) => (
            <option key={c} value={c}>
              {CAT[c]?.label ?? c}
            </option>
          ))}
        </select>
        <select value={risk} onChange={(e) => setRisk(e.target.value)} className={sel} aria-label="Telif">
          <option value="all">Tüm konular</option>
          <option value="safe">İsim/logo riski yüksek olanlar gizli</option>
          <option value="clean">Sadece isim/logo riski yok/düşük</option>
        </select>
        <select value={life} onChange={(e) => setLife(e.target.value)} className={sel} aria-label="Ömür">
          <option value="all">Tüm ömürler</option>
          {Object.entries(LIFE).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} className={sel} aria-label="Sırala">
          <option value="pod">POD puanı</option>
          <option value="trend">Trend puanı</option>
          <option value="new">En yeni</option>
        </select>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={hideWeak} onChange={(e) => setHideWeak(e.target.checked)} />
          Zayıfları gizle
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button type="button" disabled={pending} onClick={() => run(true)} className="h-9 cursor-pointer rounded-lg border border-line-strong bg-white px-3 font-semibold hover:border-ink disabled:opacity-60">
          {pending ? "Kartlar yazılıyor…" : "✦ Kartları yapay zekâyla güncelle"}
        </button>
        {hidden > 0 && (
          <button type="button" onClick={showAll} className="cursor-pointer rounded-lg bg-[#fff6d6] px-2.5 py-1 font-semibold text-[#7a5200] hover:underline">
            {hidden} kart gizli ({weakN} zayıf{redN > 0 && risk !== "all" ? `, ${redN} yüksek isim/logo riskli` : ""}) · hepsini göster
          </button>
        )}
        <span className="text-muted">
          {list.length} / {cards.length} trend
          {lastCardAt && ` · son güncelleme ${timeFmt.format(new Date(lastCardAt))}`}
        </span>
        {msg && <span className="font-semibold">{msg}</span>}
      </div>

      {cards.length === 0 ? (
        <div className="rounded-xl border border-line bg-white p-8 text-center text-muted">
          {pending ? "İlk kartlar hazırlanıyor, yaklaşık 1 dakika…" : "Henüz kart yok. Yukarıdan güncelle."}
        </div>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(310px,1fr))] gap-3">
          {list.map((c) => {
            const n = designCounts[c.id] ?? 0;
            return (
              <li key={c.id} className="flex flex-col gap-2 rounded-xl border border-line bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-line-strong">
                <button type="button" onClick={() => setDetail(c)} className="flex cursor-pointer flex-col gap-2 text-left">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="line-clamp-2 text-[15px] font-bold leading-snug">{c.title_tr}</h3>
                      <p className="mt-0.5 line-clamp-1 text-xs text-muted">{c.title_en}</p>
                    </div>
                    <span
                      className={
                        "shrink-0 rounded-md border px-1.5 py-0.5 text-xs font-bold tabular-nums " +
                        (c.trend_score >= 80 ? "border-[#f3b8a5] text-[#b3361b]" : "border-[#f0d48a] text-[#9a6700]")
                      }
                      title="Trend puanı (kaç kaynak yazıyor, Google araması, tazelik)"
                    >
                      ↗ {c.trend_score}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className={"rounded-md px-2 py-0.5 font-semibold " + (CAT[c.category]?.cls ?? CAT.gundem.cls)}>{CAT[c.category]?.label ?? c.category}</span>
                    <span className="min-w-0 flex-1 truncate text-muted" title={c.sources.join(", ")}>
                      {sourcesText(c.sources)}
                    </span>
                    <span className="font-bold" title="Tişört/ürün olarak satma ihtimali (1–10)">
                      POD {c.pod_score}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Chip cls={DEMAND[c.demand]?.cls ?? DEMAND.orta.cls}>{DEMAND[c.demand]?.label ?? c.demand}</Chip>
                    <Chip cls={RISK[c.ip_risk]?.cls ?? RISK.orta.cls}>🛡 {RISK[c.ip_risk]?.label ?? c.ip_risk}</Chip>
                    <Chip cls="border-line text-muted">⚡ {LIFE[c.lifespan] ?? c.lifespan}</Chip>
                    <PeakChip date={c.peak_date} />
                  </div>
                </button>
                <div className="mt-auto flex items-center gap-2 border-t border-line pt-3">
                  <button type="button" onClick={() => setGen({ card: c })} className={n > 0 ? orangeBtn.replace("bg-[#f05a22]", "bg-ink").replace("hover:bg-[#d84a15]", "hover:bg-black") : orangeBtn}>
                    ✦ {n > 0 ? "Yeniden üret" : "Tasarım üret"}
                  </button>
                  {n > 0 && (
                    <Link href={`/trendler?sekme=tasarimlar&kart=${c.id}`} className="inline-flex h-9 items-center gap-1 rounded-lg border border-line-strong px-2.5 text-sm font-semibold hover:border-ink">
                      Tasarımlar <span className="rounded-full bg-[#f05a22] px-1.5 text-xs text-white">{n}</span>
                    </Link>
                  )}
                  <span className="ml-auto text-xs text-muted">🕒 {dateFmt.format(new Date(c.first_seen))}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      </>)}

      {detail && (
        <DetailModal
          card={detail}
          onClose={() => setDetail(null)}
          onGenerate={() => {
            setGen({ card: detail });
            setDetail(null);
          }}
        />
      )}
      {gen && <GenerateModal card={gen.card} initialProduct={gen.product} shopId={shopId} shopName={shopName} shopProducts={shopProducts} onClose={() => setGen(null)} />}
    </div>
  );
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-12" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={"flex w-full flex-col gap-4 rounded-2xl bg-white p-5 shadow-xl " + (wide ? "max-w-2xl" : "max-w-xl")}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-display text-lg font-bold leading-snug">{title}</h2>
          <button type="button" onClick={onClose} className="cursor-pointer rounded-md px-2 text-xl leading-none text-muted hover:text-ink" aria-label="Kapat">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function DetailModal({ card: c, onClose, onGenerate }: { card: CardRow; onClose: () => void; onGenerate: () => void }) {
  // Başlık uzun bir haber cümlesi; aramada işe yarayan ilk 3 anlamlı kelimeyi al
  const STOP = new Set("the a an and or of for to in on at with by from is are be as its it this that new now early starts start gets get your our their more most why how what who".split(" "));
  const core = c.title_en
    .replace(/[^A-Za-z0-9' ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w.toLowerCase()))
    .slice(0, 3)
    .join(" ")
    .toLowerCase();
  const term = core + " shirt";
  const q = encodeURIComponent(term);
  const qc = encodeURIComponent(core);
  return (
    <Modal title={c.title_tr} onClose={onClose} wide>
      <p className="-mt-3 text-sm text-muted">{c.title_en}</p>
      <div className="flex flex-wrap gap-1.5">
        <Chip cls="border-line text-ink">↗ Trend {c.trend_score}</Chip>
        <Chip cls="border-line text-ink">POD {c.pod_score}/10</Chip>
        <Chip cls={DEMAND[c.demand]?.cls ?? ""}>{DEMAND[c.demand]?.label}</Chip>
        <Chip cls={RISK[c.ip_risk]?.cls ?? ""}>🛡 {RISK[c.ip_risk]?.label}</Chip>
        <Chip cls="border-line text-muted">⚡ {LIFE[c.lifespan]}</Chip>
        <PeakChip date={c.peak_date} />
        {c.traffic ? <Chip cls="border-line text-muted">Google: {c.traffic.toLocaleString("tr-TR")}+ arama</Chip> : null}
      </div>
      <button type="button" onClick={onGenerate} className={orangeBtn + " justify-center"}>
        ✦ Tasarım üret
      </button>
      <p className="text-sm leading-relaxed">{c.summary_tr}</p>
      {c.ip_note && (
        <p className="rounded-lg bg-[#fffaeb] px-3 py-2 text-sm text-[#7a5200]">
          <strong>Telifsiz kalmak için:</strong> {c.ip_note}
        </p>
      )}
      <div>
        <h3 className="mb-1.5 text-sm font-bold">Tasarım fikirleri</h3>
        <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm">
          {c.concepts.map((k, i) => (
            <li key={i}>{k.tr}</li>
          ))}
        </ol>
      </div>
      <div>
        <h3 className="mb-1.5 text-sm font-bold">Haberler ({c.sources.length} kaynak)</h3>
        <ul className="flex flex-col gap-1 text-xs">
          {c.headlines.map((h) => (
            <li key={h.link}>
              <span className="text-muted">{h.source}:</span>{" "}
              <a href={h.link} target="_blank" rel="noreferrer" className="hover:underline">
                {h.title}
              </a>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap gap-3 border-t border-line pt-3 text-xs font-semibold">
        <span className="text-muted">Aranacak: &quot;{term}&quot; (tıklayınca kopyalanır)</span>
        <RLink href={`https://members.erank.com/keyword-tool?keyword=${q}&source=etsy&country=USA`} term={term}>eRank</RLink>
        <RLink href={`https://www.etsy.com/search?q=${q}`} term={term}>Etsy&apos;de ara</RLink>
        <RLink href={`/marka?q=${qc}`} term={core}>USPTO marka</RLink>
        <RLink href={`https://trends.google.com/explore?geo=US&date=now%207-d&q=${qc}`} term={core}>Google Trends</RLink>
      </div>
    </Modal>
  );
}

type Job = { label: string; state: "wait" | "run" | "ok" | "err"; error?: string };

function GenerateModal({
  card,
  initialProduct,
  shopId,
  shopName,
  shopProducts,
  onClose,
}: {
  card: CardRow;
  initialProduct?: string;
  shopId: string;
  shopName: string;
  shopProducts: ProductType[];
  onClose: () => void;
}) {
  const router = useRouter();
  const options = shopProducts.length ? shopProducts : (["tshirt"] as ProductType[]);
  const [product, setProduct] = useState<string>(initialProduct && options.includes(initialProduct as ProductType) ? initialProduct : options[0]);
  const [quality, setQuality] = useState("medium");
  const [concepts, setConcepts] = useState(card.concepts);
  const [picked, setPicked] = useState<boolean[]>(card.concepts.map(() => true));
  const [own, setOwn] = useState("");
  const [showOwn, setShowOwn] = useState(false);
  const [hint, setHint] = useState("");
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [rewriting, startRewrite] = useTransition();
  const [rwMsg, setRwMsg] = useState<string | null>(null);
  const autoFixed = useRef(false);

  // Eski usul konseptler (ürün adı ya da [NAME] gibi yer tutucu içeren) pencere açılınca kendiliğinden yeniden yazılır
  useEffect(() => {
    if (autoFixed.current) return;
    const stale = card.concepts.some((k) => /\[[A-Z ]+\]|\b(mug|ornament|poster|sweatshirt|tote)\b/i.test(k.en));
    if (!stale) return;
    autoFixed.current = true;
    startRewrite(async () => {
      setRwMsg("Konseptler güncelleniyor…");
      const r = await newConcepts(card.id, "");
      if (r.ok && r.concepts) {
        setConcepts(r.concepts);
        setPicked(r.concepts.map(() => true));
        setRwMsg(null);
      } else setRwMsg(r.message ?? "Konseptler güncellenemedi.");
    });
  }, [card]);

  const chosen = [
    ...concepts.filter((_, i) => picked[i]).map((k) => ({ en: k.en, tr: k.tr })),
    ...(showOwn && own.trim().length >= 5 ? [{ en: own.trim(), tr: own.trim() }] : []),
  ];
  const running = jobs?.some((j) => j.state === "wait" || j.state === "run") ?? false;
  const done = jobs && !running;

  const [counts, setCounts] = useState<PlaceCounts>(defaultCounts());
  const generate = async () => {
    const places = expandCounts(counts);
    const list = chosen.flatMap((k) => places.map((pl) => ({ ...k, pl, tr: places.length > 1 || pl !== "buyuk" ? `${k.tr} · ${PL_TR[pl]}` : k.tr })));
    setJobs(list.map((k) => ({ label: k.tr, state: "run" })));
    await Promise.all(
      list.map(async (k, i) => {
        try {
          const res = await fetch("/api/designs/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ cardId: card.id, shopId, concept: k.en, conceptTr: k.tr, product, quality, placement: k.pl }),
          });
          const r = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
          setJobs((js) => js && js.map((j, n) => (n === i ? { ...j, state: r?.ok ? "ok" : "err", error: r?.error ?? "Hata" } : j)));
        } catch {
          setJobs((js) => js && js.map((j, n) => (n === i ? { ...j, state: "err", error: "Bağlantı koptu" } : j)));
        }
      }),
    );
    router.refresh();
  };

  return (
    <Modal title="Trendden tasarım üret" onClose={() => !running && onClose()} wide>
      <div className="-mt-2 rounded-lg bg-ground px-3 py-2 text-sm">
        <div className="font-semibold">{card.title_tr}</div>
        <div className="text-xs text-muted">{card.title_en}</div>
      </div>

      {!jobs && (
        <>
          <div className="flex flex-wrap gap-3">
            <label className="flex flex-col gap-1 text-[13px] font-semibold">
              Ürün tipi ({shopName})
              <select value={product} onChange={(e) => setProduct(e.target.value)} className={sel}>
                {options.map((k) => (
                  <option key={k} value={k}>
                    {PRODUCTS[k].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[13px] font-semibold">
              Kalite
              <select value={quality} onChange={(e) => setQuality(e.target.value)} className={sel}>
                {Object.entries(QUALITY).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[13px] font-semibold">Tasarımın yeri ve adedi (her konsept için)</span>
            <PlacementCounts value={counts} onChange={setCounts} />
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold">Üretilecek konseptleri seç</span>
            </div>
            {concepts.map((k, i) => (
              <label
                key={i}
                className={"flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm " + (picked[i] ? "border-[#f5b08f] bg-[#fff7f2]" : "border-line")}
              >
                <input type="checkbox" checked={picked[i] ?? false} onChange={(e) => setPicked((p) => p.map((x, n) => (n === i ? e.target.checked : x)))} className="mt-1" />
                <span className="flex flex-col gap-1">
                  <span>{k.tr}</span>
                  <span className="text-xs text-muted">{k.en}</span>
                </span>
              </label>
            ))}
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={hint}
                onChange={(e) => setHint(e.target.value)}
                placeholder="İstersen yön ver: ör. daha komik olsun, retro rozet tarzı…"
                className="h-9 min-w-[200px] flex-1 rounded-lg border border-line-strong px-3 text-sm outline-none focus:border-accent"
              />
              <button
                type="button"
                disabled={rewriting}
                onClick={() =>
                  startRewrite(async () => {
                    setRwMsg(null);
                    const r = await newConcepts(card.id, hint);
                    if (r.ok && r.concepts) {
                      setConcepts(r.concepts);
                      setPicked(r.concepts.map(() => true));
                    } else setRwMsg(r.message ?? "Olmadı.");
                  })
                }
                className="h-9 cursor-pointer rounded-lg border border-line-strong px-3 text-sm font-semibold hover:border-ink disabled:opacity-60"
              >
                {rewriting ? "Yazılıyor…" : "↻ Yeni konseptler yaz"}
              </button>
            </div>
            {rwMsg && <p className={"text-xs font-semibold " + (rewriting ? "text-muted" : "text-warn")}>{rwMsg}</p>}
            <button type="button" onClick={() => setShowOwn(!showOwn)} className="w-fit cursor-pointer text-sm font-semibold text-accent">
              {showOwn ? "▾" : "▸"} Kendi yönergemi yazayım
            </button>
            {showOwn && (
              <textarea
                value={own}
                onChange={(e) => setOwn(e.target.value)}
                rows={3}
                placeholder="Tasarımı anlat (Türkçe yazabilirsin). Tasarımdaki yazılar İngilizce olur; yazının aynısını tırnak içinde yaz."
                className="rounded-lg border border-line-strong p-3 text-sm outline-none focus:border-accent"
              />
            )}
          </div>

          <p className="text-xs text-muted">
            Arka plan şeffaf üretilir (poster hariç). Telif kuralların (kızıl haç, marka, takım, ünlü adı, araç silueti, &quot;Road
            Trip&quot;, &quot;Most Likely To&quot;…) her tasarıma otomatik eklenir. Ücret OpenAI bakiyenden düşer.
          </p>
          <button type="button" disabled={chosen.length === 0 || expandCounts(counts).length === 0 || rewriting} onClick={generate} className={orangeBtn + " h-11 justify-center text-base"}>
            ✦ {chosen.length * expandCounts(counts).length} tasarım üret
          </button>
        </>
      )}

      {jobs && (
        <div className="flex flex-col gap-2">
          {jobs.map((j, i) => (
            <div key={i} className="flex items-start gap-3 rounded-lg border border-line p-3 text-sm">
              <span className="w-6 shrink-0 text-center">{j.state === "ok" ? "✅" : j.state === "err" ? "⚠️" : "⏳"}</span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="line-clamp-2">{j.label}</span>
                {j.state === "run" && <span className="text-xs text-muted">Üretiliyor… (30 sn – 2 dk)</span>}
                {j.state === "err" && <span className="text-xs font-semibold text-warn">{j.error}</span>}
              </span>
            </div>
          ))}
          {done && (
            <div className="flex flex-wrap gap-2">
              <Link href={`/trendler?sekme=tasarimlar&kart=${card.id}`} className={orangeBtn + " h-10"}>
                Tasarımları gör
              </Link>
              <button type="button" onClick={onClose} className="h-10 cursor-pointer rounded-lg border border-line-strong px-4 text-sm font-semibold">
                Kapat
              </button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

const URG: Record<string, { label: string; cls: string }> = {
  bugun: { label: "⏰ Bugün tasarla", cls: "border-[#f3b8a5] bg-[#fff1ec] text-[#b3361b]" },
  bu_hafta: { label: "Bu hafta", cls: "border-[#f0d48a] bg-[#fffaeb] text-[#9a6700]" },
  birkac_hafta: { label: "Birkaç hafta", cls: "border-line text-ink" },
  sezonluk: { label: "Sezonluk", cls: "border-[#9fd9b4] bg-[#f1fbf4] text-[#1e7a46]" },
};

/** PodMate benzeri günlük akış: olay bazlı, en yeni üstte; siyaset ve yüksek isim riski varsayılan gizli */
function FeedSection({ cards, onDetail, onGen }: { cards: CardRow[]; onDetail: (c: CardRow) => void; onGen: (c: CardRow) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [cat, setCat] = useState("all");
  const [src, setSrc] = useState("all");
  const [urg, setUrg] = useState("all");
  const [minScore, setMinScore] = useState(0);
  const [showRisky, setShowRisky] = useState(false);
  const autoRan = useRef(false);
  const latest = cards[0]?.feed_at ?? null;

  const run = () =>
    start(async () => {
      setMsg("Yapay zekâ ABD gündemini (listeler, gişe, aramalar, özel günler) internette araştırıyor… (2–4 dakika)");
      const r = await refreshPodFeed();
      setMsg(r.ok ? null : r.message);
      router.refresh();
    });

  // Akış 8 saatten eskiyse sayfa açılınca kendiliğinden yenile (zamanlayıcı 6 saatte bir zaten yazar)
  useEffect(() => {
    if (autoRan.current) return;
    autoRan.current = true;
    if (!latest || Date.now() - new Date(latest).getTime() > 8 * 3600_000) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latest]);

  const sources = useMemo(() => [...new Set(cards.map((c) => c.source_label || "Diğer"))], [cards]);
  const cats = useMemo(() => [...new Set(cards.map((c) => c.category))], [cards]);
  // Yüksek telif riskli büyük olaylar (ör. ünlü vefatı) gizlenmez, riskiyle gösterilir; sadece siyaset varsayılan gizli
  const risky = (c: CardRow) => c.category === "politika";
  const list = cards
    .filter(
      (c) =>
        (showRisky || !risky(c)) &&
        (cat === "all" || c.category === cat) &&
        (src === "all" || (c.source_label || "Diğer") === src) &&
        (urg === "all" || c.urgency === urg) &&
        c.pod_score >= minScore,
    )
    .sort((a, b) => b.pod_score * b.trend_score - a.pod_score * a.trend_score);
  const hiddenRisky = cards.filter(risky).length;
  const sel = "h-8 rounded-lg border border-line bg-white px-2 text-xs";

  return (
    <section className="flex flex-col gap-3 rounded-xl border-2 border-[#9fc3f5] bg-[#f6f9ff] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold">📈 Güncel POD trendleri (ABD)</h2>
          <p className="text-xs text-muted">
            Her gün baştan: müzik listeleri, gişe, diziler, viral anlar, Google aramaları ve yaklaşan özel günler. Her kart bir
            olay; telifsiz tişört açısıyla.{" "}
            {latest ? `Son güncelleme: ${timeFmt.format(new Date(latest))} · 6 saatte bir kendiliğinden yenilenir.` : "Henüz yazılmadı."}
          </p>
        </div>
        <button type="button" onClick={run} disabled={pending} className={orangeBtn}>
          {pending ? "Araştırılıyor…" : "↻ Şimdi yenile"}
        </button>
      </div>
      {msg && <p className="rounded-lg bg-white px-3 py-2 text-xs">{msg}</p>}
      {cards.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <select value={cat} onChange={(e) => setCat(e.target.value)} className={sel}>
            <option value="all">Tüm kategoriler</option>
            {cats.map((c) => (
              <option key={c} value={c}>{CAT[c]?.label ?? c}</option>
            ))}
          </select>
          <select value={src} onChange={(e) => setSrc(e.target.value)} className={sel}>
            <option value="all">Tüm kaynaklar</option>
            {sources.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select value={urg} onChange={(e) => setUrg(e.target.value)} className={sel}>
            <option value="all">Her aciliyet</option>
            {Object.entries(URG).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
          <select value={minScore} onChange={(e) => setMinScore(Number(e.target.value))} className={sel}>
            <option value={0}>Her POD puanı</option>
            <option value={5}>POD 5+</option>
            <option value={7}>POD 7+</option>
            <option value={8}>POD 8+</option>
          </select>
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={showRisky} onChange={(e) => setShowRisky(e.target.checked)} />
            Siyaset konularını da göster ({hiddenRisky})
          </label>
          <span className="ml-auto text-xs text-muted">{list.length} / {cards.length} trend</span>
        </div>
      )}
      {list.length === 0 ? (
        <p className="text-sm text-muted">{pending ? "Hazırlanıyor…" : "Gösterilecek trend yok."}</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-3">
          {list.map((c) => {
            const worthless = (c.fast_tr ?? "").toLocaleLowerCase("tr-TR").startsWith("değmez");
            return (
              <li key={c.id} className="flex flex-col gap-2 rounded-xl border border-[#c9dbf7] bg-white p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-muted">
                  <span className="font-semibold text-ink">{c.source_label || "Araştırma"}</span>
                  {c.peak_date && <span>· zirve {c.peak_date.slice(5).split("-").reverse().join(".")}</span>}
                  {c.source_url && (
                    <a href={c.source_url} target="_blank" rel="noreferrer" className="ml-auto text-accent underline">
                      kaynak ↗
                    </a>
                  )}
                </div>
                <button type="button" onClick={() => onDetail(c)} className="cursor-pointer text-left">
                  <h3 className="line-clamp-3 text-sm font-bold leading-snug hover:text-accent">{c.title_tr}</h3>
                  <p className="line-clamp-2 text-[11px] text-muted">{c.title_en}</p>
                </button>
                <p className="line-clamp-3 text-xs">{c.summary_tr}</p>
                <div className="flex flex-wrap gap-1.5">
                  <span className={"rounded-md px-2 py-0.5 text-xs font-semibold " + (CAT[c.category]?.cls ?? CAT.gundem.cls)}>{CAT[c.category]?.label ?? c.category}</span>
                  {c.urgency && URG[c.urgency] && <Chip cls={URG[c.urgency].cls}>{URG[c.urgency].label}</Chip>}
                  <Chip cls="border-line text-ink">Trend {c.trend_score}</Chip>
                  <Chip cls="border-line text-ink">POD {c.pod_score}/10</Chip>
                  <Chip cls={RISK[c.ip_risk]?.cls ?? ""}>🛡 {RISK[c.ip_risk]?.label}</Chip>
                </div>
                {c.fast_tr && <p className="text-xs"><strong>⚡ Hızlı yol:</strong> {c.fast_tr}</p>}
                {c.lasting_tr && <p className="text-xs"><strong>♾ Kalıcı açı:</strong> {c.lasting_tr}</p>}
                <div className="mt-auto pt-1">
                  <button
                    type="button"
                    onClick={() => onGen(c)}
                    className={worthless ? orangeBtn.replace("bg-[#f05a22]", "bg-[#9aa1ad]").replace("hover:bg-[#d84a15]", "hover:bg-[#7d8490]") : orangeBtn}
                  >
                    ✦ Tasarım üret
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const PL_TR: Record<string, string> = { buyuk: "Büyük", orta: "Minimalist", cep: "Cep" };
