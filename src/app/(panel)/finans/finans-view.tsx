"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition } from "react";
import type { Expense, ListingProfit } from "@/lib/finance";
import { toCsv } from "@/lib/shop-analysis";
import { deleteExpense, saveExpense, saveGoals, syncFinance } from "./actions";

type Summary = { revenue: number; orders: number; cost: number; fees: number; ads: number; refunds: number; external: number; net: number; adsNoSale: number; adsUnassigned: number };
type Ext = { id: number; date: string; description: string; usd: number; amount: number; currency: string; recurring: boolean; company: string; source: string };
type Led = { entry_id: number; created_at: string; description: string; ledger_type: string; amount: number; kind: string };
type Props = {
  from: string;
  to: string;
  tab: string;
  rate: number;
  rateDay: string | null;
  synced: string | null;
  hasData: boolean;
  summary: Summary;
  goals: { daily_orders: number; monthly_profit: number; low_wallet: number };
  progress: { todayOrders: number; weekAvg: number };
  cash: { podbul: number | null; etsy: number | null; mercury: { total: number; accounts: { name: string; availableBalance: number }[] } | null; mercuryErr: string | null };
  mercuryTx: { id: string; created_at: string; amount: number; status: string; kind: string; counterparty: string; description: string; category: string; account_name: string }[];
  rows: (ListingProfit & { image: string | null })[];
  expenses: Expense[];
  external: Ext[];
  ledger: Led[];
};

const KEY = "podPara";
const sub = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};
const ist = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
const KIND_TR: Record<string, string> = { satis: "Satış", reklam: "Reklam", iade: "İade", odeme: "Ödeme / yatış", kesinti: "Etsy kesintisi", vergi: "Satış vergisi (Etsy öder)" };

export function FinansView(p: Props) {
  const router = useRouter();
  const cur = useSyncExternalStore(sub, () => { try { return localStorage.getItem(KEY) ?? "USD"; } catch { return "USD"; } }, () => "USD");
  const tl = cur === "TL" && p.rate > 0;
  const setCur = (c: string) => { try { localStorage.setItem(KEY, c); window.dispatchEvent(new Event("storage")); } catch {} };
  const f = (usd: number, sign = false) => {
    const v = tl ? usd * p.rate : usd;
    const s = new Intl.NumberFormat("tr-TR", { style: "currency", currency: tl ? "TRY" : "USD", maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 }).format(Math.abs(v));
    return (v < 0 ? "−" : sign && v > 0 ? "+" : "") + s;
  };
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [editGoals, setEditGoals] = useState(false);
  const [g, setG] = useState(p.goals);
  type SortK = "title" | "qty" | "revenue" | "cost" | "fees" | "ads" | "refunds" | "net" | "marj" | "suggestion";
  const [sort0, setSort0] = useState<{ k: SortK; dir: 1 | -1 }>({ k: "net", dir: -1 });
  // aynı başlığa tekrar basınca yön değişir; ilk basışta sayılar büyükten küçüğe, yazılar A→Z
  const setSort = (k: SortK) => setSort0((o) => (o.k === k ? { k, dir: o.dir === 1 ? -1 : 1 } : { k, dir: k === "title" || k === "suggestion" ? 1 : -1 }));
  // HIZ: sekme değişimi sunucuya gitmez (veri zaten sayfada); sadece adres çubuğu güncellenir
  const [tab, setTab] = useState(p.tab);
  const go = (q: Record<string, string>) => router.push(`/finans?${new URLSearchParams({ from: p.from, to: p.to, sekme: tab, ...q })}`);
  const goTab = (id: string) => {
    setTab(id);
    window.history.replaceState(null, "", `/finans?${new URLSearchParams({ from: p.from, to: p.to, sekme: id })}`);
  };

  const today = ist();
  const month0 = today.slice(0, 8) + "01";
  const prevEnd = new Date(new Date(month0 + "T12:00:00Z").getTime() - 86_400_000).toISOString().slice(0, 10);
  const PRE: [string, string, string][] = [
    ["Bu ay", month0, today],
    ["Geçen ay", prevEnd.slice(0, 8) + "01", prevEnd],
    ["Son 30 gün", new Date(new Date(today + "T12:00:00Z").getTime() - 29 * 86_400_000).toISOString().slice(0, 10), today],
    ["Bu yıl", today.slice(0, 5) + "01-01", today],
  ];
  const sync = () =>
    start(async () => {
      setMsg(null);
      const r = await syncFinance();
      setMsg(r.ok ? { ok: true, text: `Güncellendi: ${r.data.tx} satış kalemi, ${r.data.ledger} Etsy kaydı, ${r.data.costs} üretim maliyeti${r.data.mercury ? `, ${r.data.mercury} Mercury hareketi` : ""}${r.data.rate ? ` · kur ${r.data.rate.toFixed(2)} ₺` : ""}.` } : { ok: false, text: r.error });
      router.refresh();
    });

  const s = p.summary;
  const monthProfitPct = p.goals.monthly_profit ? Math.max(0, Math.min(100, (s.net / p.goals.monthly_profit) * 100)) : 0;
  // Podbul cüzdanı: uyarı sınırının altı turuncu, 10 $ altı kırmızı
  const lowWallet = p.cash.podbul != null && p.cash.podbul < p.goals.low_wallet;
  const critWallet = p.cash.podbul != null && p.cash.podbul < 10;
  const kasa = (p.cash.podbul ?? 0) + (p.cash.etsy ?? 0) + (p.cash.mercury?.total ?? 0);
  // kâr marjı: net kârın satışa oranı (satış = iadeler düşülmüş, Etsy'deki gibi)
  const marjOf = (net: number, sales: number) => (sales > 0 ? (net / sales) * 100 : null);
  const pct = (x: number | null) => (x == null ? "—" : `%${x.toFixed(1).replace(".", ",")}`);
  const sales = s.revenue - s.refunds;
  const marj = marjOf(s.net, sales);
  const sortVal = (r: (typeof p.rows)[number]): number | string => (sort0.k === "marj" ? (marjOf(r.net, r.revenue) ?? -1e9) : r[sort0.k]);
  const rows = [...p.rows].sort((a, b) => {
    const x = sortVal(a), y = sortVal(b);
    const c = typeof x === "string" || typeof y === "string" ? String(x).localeCompare(String(y), "tr") : x - y;
    return c * sort0.dir;
  });
  const th = (k: SortK, label: string, align: "left" | "right" = "right", title?: string) => (
    <th title={title} className={"cursor-pointer select-none whitespace-nowrap py-2.5 hover:text-ink " + (align === "left" ? "px-4 text-left" : "px-2 text-right") + (sort0.k === k ? " text-ink" : "")} onClick={() => setSort(k)}>
      {label} <span className="text-[9px]">{sort0.k === k ? (sort0.dir === -1 ? "▼" : "▲") : "↕"}</span>
    </th>
  );

  const card = "rounded-2xl border border-line bg-white p-4 shadow-[0_1px_3px_rgba(16,24,40,.05)]";
  // renkli kart: üstte renk şeridi, renkten beyaza hafif geçiş, renkli kenarlık
  const tcard = "relative overflow-hidden rounded-2xl border p-4 shadow-[0_1px_3px_rgba(16,24,40,.06)]";
  const tint = (c: string) => ({ background: `linear-gradient(135deg, ${c}1f 0%, ${c}0a 45%, #ffffff 100%)`, borderColor: `${c}40`, boxShadow: `inset 0 3px 0 ${c}` });
  const walletColor = critWallet ? "#c81e1e" : lowWallet ? "#e8710a" : "#0d9488";
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">💵 Finans</h1>
          <p className="mt-1 text-sm text-muted">Satış, üretim maliyeti ve Etsy kesintileri otomatik gelir (sadece okunur) · harici giderleri sen girersin{p.synced ? ` · son satış kaydı ${new Date(p.synced).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl bg-[#e9ecf2] p-1">
            {PRE.map(([l, a, b]) => (
              <button key={l} type="button" onClick={() => go({ from: a, to: b })} className={"h-8 cursor-pointer rounded-lg px-3 text-[13px] font-semibold " + (p.from === a && p.to === b ? "bg-white text-accent shadow-sm" : "text-muted hover:text-ink")}>{l}</button>
            ))}
          </div>
          <input type="date" value={p.from} max={p.to} onChange={(e) => e.target.value && go({ from: e.target.value })} className="h-10 rounded-lg border border-line-strong px-2 text-[13px] font-semibold" />
          <span className="text-muted">–</span>
          <input type="date" value={p.to} min={p.from} max={today} onChange={(e) => e.target.value && go({ to: e.target.value })} className="h-10 rounded-lg border border-line-strong px-2 text-[13px] font-semibold" />
          <div className="flex rounded-xl bg-[#e9ecf2] p-1" title={p.rate ? `1 USD = ${p.rate.toFixed(2)} ₺ (TCMB, ${p.rateDay})` : "Kur henüz çekilmedi: Etsy'den güncelle'ye bas"}>
            {["TL", "USD"].map((c) => (
              <button key={c} type="button" disabled={c === "TL" && !p.rate} onClick={() => setCur(c)} className={"h-8 cursor-pointer rounded-lg px-3.5 text-[13px] font-bold disabled:opacity-40 " + ((c === "TL") === tl ? "bg-white text-accent shadow-sm" : "text-muted")}>{c}</button>
            ))}
          </div>
          <button type="button" disabled={busy} onClick={sync} className="h-10 cursor-pointer rounded-xl bg-accent px-4 text-sm font-semibold text-white shadow-sm hover:brightness-105 disabled:opacity-60">{busy ? "⏳ Güncelleniyor…" : "⟳ Etsy'den güncelle"}</button>
        </div>
      </div>

      {msg && <div className={"rounded-xl px-4 py-2.5 text-sm font-medium " + (msg.ok ? "bg-ok-bg text-ok" : "bg-warn-bg text-warn")}>{msg.text}</div>}
      {!p.hasData && !msg && (
        <div className="rounded-xl bg-[#fff6dc] px-4 py-3 text-[13px] font-medium text-[#92650a]">
          Henüz finans verisi yok. Etsy&apos;nin satış ve ödeme kayıtlarını okumak için yeni bir izin gerekiyor: <b>Ayarlar → Etsy → &quot;Yeniden bağlan&quot;</b>a bas, Etsy&apos;de onayla. Sonra burada <b>⟳ Etsy&apos;den güncelle</b>.
        </div>
      )}

      {/* Hedefler */}
      <div className="grid gap-3 md:grid-cols-2">
        <div className={tcard} style={tint("#2f6fdb")}>
          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-muted">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#edf3fe]">🎯</span> Günlük sipariş hedefi · {p.goals.daily_orders}
            <button type="button" onClick={() => setEditGoals(!editGoals)} className="ml-auto cursor-pointer text-accent">✏️ değiştir</button>
          </div>
          <div className="mt-2 text-2xl font-extrabold">{p.progress.todayOrders} <span className="text-[15px] font-semibold text-muted">/ {p.goals.daily_orders} bugün</span></div>
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-[#eceef2]"><i className="block h-full rounded-full bg-gradient-to-r from-[#2f6fdb] to-[#6d4ad8]" style={{ width: `${Math.min(100, (p.progress.todayOrders / p.goals.daily_orders) * 100)}%` }} /></div>
          <div className="mt-1.5 text-xs text-muted">Son 7 gün ortalaması: {p.progress.weekAvg.toFixed(1)} sipariş/gün</div>
        </div>
        <div className={tcard} style={tint(s.net >= 0 ? "#0f7a4a" : "#c2410c")}>
          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-muted">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-ok-bg">📈</span> Dönem kâr hedefi · {f(p.goals.monthly_profit)}
            <button type="button" onClick={() => setEditGoals(!editGoals)} className="ml-auto cursor-pointer text-accent">✏️ değiştir</button>
          </div>
          <div className="mt-2 text-2xl font-extrabold">{f(s.net)} <span className={"text-[15px] font-bold " + (s.net >= 0 ? "text-ok" : "text-warn")}>· kâr marjı {pct(marj)}</span></div>
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-[#eceef2]"><i className="block h-full rounded-full bg-gradient-to-r from-[#16a34a] to-[#0f7a4a]" style={{ width: `${monthProfitPct}%` }} /></div>
          <div className="mt-1.5 text-xs text-muted">Seçili dönemin net kârı (harici giderler düşülmüş) · hedefin %{Math.round(monthProfitPct)}&apos;i</div>
        </div>
      </div>
      {editGoals && (
        <div className={card + " flex flex-wrap items-end gap-3"}>
          {([["daily_orders", "Günlük sipariş hedefi"], ["monthly_profit", "Aylık kâr hedefi ($)"], ["low_wallet", "Podbul cüzdanı uyarı sınırı ($)"]] as const).map(([k, l]) => (
            <label key={k} className="flex flex-col gap-1 text-[12px] font-semibold text-muted">
              {l}
              <input type="number" value={g[k]} onChange={(e) => setG({ ...g, [k]: Number(e.target.value) })} className="h-10 w-44 rounded-lg border border-line-strong px-3 text-sm text-ink" />
            </label>
          ))}
          <button type="button" disabled={busy} onClick={() => start(async () => { await saveGoals(g); setEditGoals(false); router.refresh(); })} className="h-10 cursor-pointer rounded-lg bg-accent px-4 text-sm font-semibold text-white">Kaydet</button>
        </div>
      )}

      {/* Kasa */}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <div className={tcard} style={tint("#4f46e5")}>
          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-muted"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/80">🏦</span> Mercury bakiyesi</div>
          {p.cash.mercury ? (
            <>
              <div className="mt-2 text-2xl font-extrabold text-[#4f46e5]">{f(p.cash.mercury.total)}</div>
              <div className="mt-1 truncate text-xs text-muted" title={p.cash.mercury.accounts.map((a) => `${a.name}: ${f(a.availableBalance)}`).join(" · ")}>
                {p.cash.mercury.accounts.length} hesap · kullanılabilir bakiye
              </div>
            </>
          ) : p.cash.mercuryErr ? (
            <>
              <div className="mt-2 text-xl font-bold text-warn">Okunamadı</div>
              <div className="mt-1 text-xs text-muted">{p.cash.mercuryErr}</div>
            </>
          ) : (
            <>
              <div className="mt-2 text-xl font-bold text-muted">Bağlı değil</div>
              <Link href="/ayarlar" className="mt-1 inline-block text-xs font-semibold text-accent">Ayarlar → Mercury bağlantısı ›</Link>
            </>
          )}
        </div>
        <div className={tcard} style={tint(walletColor)}>
          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-muted"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/80">👛</span> Podbul cüzdanı</div>
          <div className="mt-2 text-2xl font-extrabold" style={{ color: walletColor }}>{p.cash.podbul == null ? "—" : f(p.cash.podbul)}</div>
          <div className={"mt-1 text-xs " + (critWallet ? "font-semibold text-[#c81e1e]" : "text-muted")}>{critWallet ? "⛔ $10'un altında: siparişler basılamayabilir, hemen yükle" : lowWallet ? `⚠ ${f(p.goals.low_wallet)} sınırının altında` : `uyarı sınırı ${f(p.goals.low_wallet)}`}</div>
        </div>
        <div className={tcard} style={tint("#f1641e")}>
          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-muted"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/80">⏳</span> Etsy hesabındaki bakiye</div>
          <div className="mt-2 text-2xl font-extrabold text-[#d4520f]">{p.cash.etsy == null ? "—" : f(p.cash.etsy)}</div>
          <div className="mt-1 text-xs text-muted">Etsy ödeme hesabının son kaydı</div>
        </div>
        <div className="rounded-2xl bg-gradient-to-br from-[#2f6fdb] to-[#6d4ad8] p-4 text-white shadow-sm">
          <div className="text-[12.5px] font-semibold text-[#dfe6ff]">💰 Toplam kasa</div>
          <div className="mt-2 text-2xl font-extrabold">{f(kasa)}</div>
          <div className="mt-1 text-xs text-[#dfe6ff]">{p.cash.mercury ? "Mercury + Podbul + Etsy bakiye" : "Podbul + Etsy bakiye (Mercury bağlanınca eklenecek)"}</div>
        </div>
      </div>

      {/* Özet */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        {(
          [
            ["Satışlar", f(s.revenue - s.refunds), `${s.orders} sipariş · iade ${f(s.refunds)} düşüldü`, "💰", "#0f9d58"],
            ["Üretim maliyeti", f(-s.cost), "tedarikçi: baskı + kargo", "🏭", "#e8710a"],
            ["Etsy kesintileri", f(-s.fees), "ilan, işlem, ödeme işleme", "🧾", "#d9542b"],
            ["Pazarlama", f(-s.ads), "Etsy Ads + Offsite + Etsy Plus", "📣", "#7c4ddb"],
            ["Harici giderler", f(-s.external), "abonelik, fatura vb.", "💳", "#2f6fdb"],
            ["Net kâr", f(s.net), `kâr marjı ${pct(marj)}${s.orders ? ` · sipariş başı ${f(s.net / s.orders)}` : ""}`, s.net >= 0 ? "📈" : "📉", s.net >= 0 ? "#0f7a4a" : "#c2410c"],
          ] as const
        ).map(([l, v, d, icon, color]) => (
          <div key={l} className={tcard} style={tint(color)}>
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base shadow-sm" style={{ background: "rgba(255,255,255,.85)" }}>{icon}</span>
              <span className="text-[12px] font-semibold leading-tight text-muted">{l}</span>
            </div>
            <div className="mt-2.5 text-[22px] font-extrabold leading-none tabular-nums" style={{ color }}>{v}</div>
            <div className="mt-1.5 text-[11.5px] font-medium" style={{ color }}>{d}</div>
          </div>
        ))}
      </div>

      {/* Bölümler */}
      <div className="flex flex-wrap gap-2">
        {[["ilan", "📋 İlan kârlılığı"], ["gider", "🧾 Harici giderler"], ["rapor", "📑 Raporlar"], ["kayit", "🧮 Etsy ödeme kayıtları"], ["mercury", "🏦 Mercury hareketleri"]].map(([id, l]) => (
          <button key={id} type="button" onClick={() => goTab(id)} className={"h-11 cursor-pointer rounded-xl border px-4 text-sm font-bold " + (tab === id ? "border-accent bg-accent text-white shadow-sm" : "border-line-strong bg-white text-ink hover:border-accent hover:text-accent")}>{l}</button>
        ))}
      </div>

      {tab === "ilan" && (
        <div className="overflow-hidden rounded-2xl border border-line bg-white">
          <table className="ptable w-full text-[13px]">
            <thead className="text-[10.5px] uppercase tracking-wide text-muted">
              <tr>
                {th("title", "İlan", "left")}
                {th("qty", "Satış")}
                {th("revenue", "Gelir")}
                {th("cost", "Üretim maliyeti")}
                {th("fees", "Etsy kesintisi")}
                {th("ads", "Reklam ⓘ", "right", "Offsite Ads siparişten otomatik gelir. Etsy Ads ilan bazında Etsy'den gelmiyor: Veri yükleme → Reklam yükle ekran görüntüsünden eklenir.")}
                {th("refunds", "İade")}
                {th("net", "Net kâr")}
                {th("marj", "Kâr %")}
                {th("suggestion", "Öneri", "left")}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr><td colSpan={10} className="px-4 py-10 text-center text-muted">Bu dönemde satış yok ya da veri henüz çekilmedi.</td></tr>
              )}
              {rows.map((r) => (
                <tr key={r.listing_id} className="border-t border-line">
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {r.image ? <img src={r.image} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" /> : <span className="h-10 w-10 shrink-0 rounded-lg bg-[#eef0f4]" />}
                      <Link href={`/analiz/duzelt/${r.listing_id}`} className="max-w-[300px] truncate font-semibold hover:text-accent">{r.title}</Link>
                    </div>
                  </td>
                  <td className="px-2 text-right tabular-nums">{r.qty}</td>
                  <td className="px-2 text-right tabular-nums">{f(r.revenue)}</td>
                  <td className="px-2 text-right tabular-nums text-muted">{r.cost ? f(-r.cost) : "—"}</td>
                  <td className="px-2 text-right tabular-nums text-muted">{r.fees ? f(-r.fees) : "—"}</td>
                  <td className="px-2 text-right tabular-nums text-muted">{r.ads ? f(-r.ads) : "—"}</td>
                  <td className="px-2 text-right tabular-nums text-muted">{r.refunds ? f(-r.refunds) : "—"}</td>
                  <td className={"px-2 text-right font-extrabold tabular-nums " + (r.net >= 0 ? "text-ok" : "text-warn")}>{f(r.net)}</td>
                  <td className={"px-2 text-right font-bold tabular-nums " + (r.net >= 0 ? "text-ok" : "text-warn")}>{pct(marjOf(r.net, r.revenue))}</td>
                  <td className="px-4">{r.suggestion && <span className={"inline-block rounded-full px-2.5 py-1 text-[11px] font-bold " + (r.suggestion.startsWith("⚠") ? "bg-[#fff1ea] text-[#c2410c]" : r.suggestion.startsWith("↩") ? "bg-[#fdeef3] text-[#be185d]" : r.suggestion.startsWith("💡") ? "bg-[#edf3fe] text-[#1e4fb8]" : "bg-[#eef1f6] text-[#4b5563]")}>{r.suggestion}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {(s.adsNoSale >= 1 || s.adsUnassigned >= 1) && (
            <div className="flex flex-col gap-1.5 border-t border-[#f1dc9c] bg-[#fffbeb] px-4 py-2.5 text-[12.5px]">
              {s.adsNoSale >= 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span><b>Bu dönemde satış yapmamış ilanların reklamı</b> <span className="text-[#7a5a0a]">· tabloda sadece satan ilanlar var; bunlar Mağaza analizi → Reklamlar&apos;da</span></span>
                  <b className="tabular-nums text-warn">{f(-s.adsNoSale)}</b>
                </div>
              )}
              {s.adsUnassigned >= 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span><b>İlana bağlanamayan reklam harcaması</b> <span className="text-[#7a5a0a]">· silinmiş, pasif ya da süresi dolmuş ilanlar, Etsy Plus aboneliği, yüklenmemiş reklam ekranları</span></span>
                  <b className="tabular-nums text-warn">{f(-s.adsUnassigned)}</b>
                </div>
              )}
              <div className="text-[11px] text-[#7a5a0a]">İkisi de üstteki toplam net kârdan zaten düşülüyor.</div>
            </div>
          )}
          <p className="border-t border-line px-4 py-2 text-[11.5px] text-muted">Üretim maliyeti ve Etsy kesintileri siparişlere bağlı olduğu için ilanlara fiyat payına göre dağıtılır. İlan bazında reklam, Veri yükleme → Reklam görüntüsünden gelir. Fiyata panel dokunmaz; öneriler sadece öneridir.</p>
        </div>
      )}

      {tab === "gider" && <Expenses list={p.expenses} external={p.external} f={f} />}

      {tab === "rapor" && (
        <div className={card}>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-bold">📑 Kâr-zarar · {new Date(p.from + "T12:00:00Z").toLocaleDateString("tr-TR")} – {new Date(p.to + "T12:00:00Z").toLocaleDateString("tr-TR")}</h3>
            <button
              type="button"
              onClick={() => {
                const lines: (string | number)[][] = [
                  ["Satış geliri", s.revenue], ["Üretim maliyeti", -s.cost], ["Etsy kesintileri", -s.fees], ["Reklam", -s.ads], ["İadeler", -s.refunds], ["Harici giderler", -s.external], ["Net kâr", s.net], ["Kâr marjı (%)", marj == null ? "" : +marj.toFixed(1)],
                  [], ["İlan", "Satış", "Gelir", "Üretim", "Etsy kesintisi", "Reklam", "İade", "Net", "Kâr %"],
                  ...p.rows.map((r) => [r.title, r.qty, +r.revenue.toFixed(2), +(-r.cost).toFixed(2), +(-r.fees).toFixed(2), +(-r.ads).toFixed(2), +(-r.refunds).toFixed(2), +r.net.toFixed(2), r.revenue > 0 ? +((r.net / r.revenue) * 100).toFixed(1) : ""]),
                  [], ["Harici giderler"], ...p.external.map((e) => [e.date, e.description, +e.usd.toFixed(2)]),
                ];
                const blob = new Blob([toCsv(["Kalem", "USD"], lines.map((l) => l.map((x) => (typeof x === "number" ? x : x))))], { type: "text/csv;charset=utf-8" });
                const a = document.createElement("a");
                a.href = URL.createObjectURL(blob);
                a.download = `kar-zarar-${p.from}-${p.to}.csv`;
                a.click();
              }}
              className="h-9 cursor-pointer rounded-lg border border-line-strong bg-white px-3.5 text-[13px] font-semibold hover:border-accent hover:text-accent"
            >
              ⬇ Excel (CSV)
            </button>
          </div>
          {[["Satış geliri", s.revenue], ["Üretim maliyeti", -s.cost], ["Etsy kesintileri", -s.fees], ["Reklam", -s.ads], ["İadeler", -s.refunds], ["Harici giderler", -s.external]].map(([l, v]) => (
            <div key={l as string} className="flex justify-between border-b border-dashed border-line py-2 text-[14px]">
              <span>{l}</span>
              <span className="tabular-nums font-semibold">{f(v as number)}</span>
            </div>
          ))}
          <div className={"flex justify-between pt-3 text-[16px] font-extrabold " + (s.net >= 0 ? "text-ok" : "text-warn")}>
            <span>Net kâr</span>
            <span className="tabular-nums">{f(s.net)}</span>
          </div>
          <div className={"flex justify-between pt-1.5 text-[14px] font-bold " + (s.net >= 0 ? "text-ok" : "text-warn")}>
            <span>Kâr marjı (net kâr ÷ satışlar)</span>
            <span className="tabular-nums">{pct(marj)}</span>
          </div>
          <p className="mt-3 text-xs text-muted">Tarihi üstteki takvimden seç (bu ay, geçen ay ya da iki tarih arası). İadeler, Etsy&apos;nin geri verdiği ve vermediği kesintilerle birlikte gerçek tutarlarla düşülür.</p>
        </div>
      )}

      {tab === "mercury" && (
        <div className="overflow-hidden rounded-2xl border border-line bg-white">
          <table className="ptable w-full text-[13px]">
            <thead className="text-[10.5px] uppercase tracking-wide text-muted">
              <tr><th className="px-4 py-2.5 text-left">Tarih</th><th className="px-2 py-2.5 text-left">Karşı taraf</th><th className="px-2 py-2.5 text-left">Açıklama</th><th className="px-2 py-2.5 text-left">Kategori</th><th className="px-2 py-2.5 text-left">Durum</th><th className="px-4 py-2.5 text-right">Tutar</th></tr>
            </thead>
            <tbody>
              {p.mercuryTx.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-muted">{p.cash.mercury ? "Bu dönemde hareket yok. \"Etsy'den güncelle\" Mercury hareketlerini de çeker." : "Mercury bağlı değil. Ayarlar → Mercury bağlantısı."}</td></tr>
              )}
              {p.mercuryTx.map((t) => (
                <tr key={t.id} className="border-t border-line">
                  <td className="px-4 py-2 text-muted">{new Date(t.created_at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</td>
                  <td className="px-2 font-semibold">{t.counterparty || "—"}</td>
                  <td className="max-w-[320px] truncate px-2 text-muted">{t.description || "—"}</td>
                  <td className="px-2">{t.category ? <span className="rounded-full bg-[#eef1f6] px-2 py-0.5 text-[11px] font-semibold text-[#4b5563]">{t.category}</span> : "—"}</td>
                  <td className="px-2 text-[12px] text-muted">{t.status}</td>
                  <td className={"px-4 text-right font-semibold tabular-nums " + (t.amount >= 0 ? "text-ok" : "text-warn")}>{f(t.amount, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line px-4 py-2.5 text-[11.5px] text-muted">Mercury hareketleri sadece gösterilir; kâra eklenmez (Etsy yatışları ve Podbul yüklemeleri zaten başka kalemlerde sayılıyor).</p>
        </div>
      )}

      {tab === "kayit" && (
        <div className="overflow-hidden rounded-2xl border border-line bg-white">
          <table className="ptable w-full text-[13px]">
            <thead className="text-[10.5px] uppercase tracking-wide text-muted">
              <tr><th className="px-4 py-2.5 text-left">Tarih</th><th className="px-2 py-2.5 text-left">Açıklama</th><th className="px-2 py-2.5 text-left">Tür</th><th className="px-4 py-2.5 text-right">Tutar</th></tr>
            </thead>
            <tbody>
              {p.ledger.length === 0 && <tr><td colSpan={4} className="px-4 py-10 text-center text-muted">Bu dönemde kayıt yok.</td></tr>}
              {p.ledger.map((l) => (
                <tr key={l.entry_id} className="border-t border-line">
                  <td className="px-4 py-2 text-muted">{new Date(l.created_at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</td>
                  <td className="px-2">{l.description || l.ledger_type}</td>
                  <td className="px-2"><span className="rounded-full bg-[#eef1f6] px-2 py-0.5 text-[11px] font-semibold text-[#4b5563]">{KIND_TR[l.kind] ?? l.kind}</span></td>
                  <td className={"px-4 text-right font-semibold tabular-nums " + (l.amount >= 0 ? "text-ok" : "text-warn")}>{f(l.amount, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Expenses({ list, external, f }: { list: Expense[]; external: Ext[]; f: (n: number) => string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [e, setE] = useState({ day: new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date()), description: "", amount: "", currency: "USD" as "USD" | "TRY", recurring: false, company: "SahinKayaStudio" });
  const [err, setErr] = useState<string | null>(null);
  const add = () =>
    start(async () => {
      setErr(null);
      const r = await saveExpense({ ...e, amount: Number(String(e.amount).replace(",", ".")) });
      if (!r.ok) return setErr(r.error);
      setE({ ...e, description: "", amount: "", recurring: false });
      router.refresh();
    });
  const inp = "h-10 rounded-lg border border-line-strong px-3 text-sm";
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-2xl border border-line bg-white p-4">
        <div className="mb-2 text-sm font-bold">➕ Gider ekle</div>
        <div className="flex flex-wrap items-end gap-2">
          <input type="date" value={e.day} onChange={(x) => setE({ ...e, day: x.target.value })} className={inp} />
          <input value={e.description} onChange={(x) => setE({ ...e, description: x.target.value })} placeholder="Açıklama (ör. Claude aboneliği)" className={inp + " w-72"} />
          <input value={e.amount} onChange={(x) => setE({ ...e, amount: x.target.value })} inputMode="decimal" placeholder="Tutar" className={inp + " w-28"} />
          <select value={e.currency} onChange={(x) => setE({ ...e, currency: x.target.value as "USD" | "TRY" })} className={inp + " bg-white font-semibold"}>
            <option value="USD">USD</option>
            <option value="TRY">TL</option>
          </select>
          <input value={e.company} onChange={(x) => setE({ ...e, company: x.target.value })} placeholder="Şirket / mağaza" className={inp + " w-44"} />
          <label className="flex h-10 items-center gap-2 text-[13px] font-medium"><input type="checkbox" checked={e.recurring} onChange={(x) => setE({ ...e, recurring: x.target.checked })} className="h-4 w-4" /> Her ay tekrar eder</label>
          <button type="button" disabled={busy} onClick={add} className="h-10 cursor-pointer rounded-lg bg-accent px-4 text-sm font-semibold text-white disabled:opacity-60">Ekle</button>
        </div>
        {err && <p className="mt-2 text-xs font-semibold text-warn">{err}</p>}
        <p className="mt-2 text-[11.5px] text-muted">TL girilen giderler günün TCMB kuruyla dolara çevrilir. Fatura maillerinden ve Mercury&apos;den otomatik gelen giderler de buraya düşecek (sıradaki adım).</p>
      </div>
      <div className="overflow-hidden rounded-2xl border border-line bg-white">
        <div className="border-b border-line px-4 py-2.5 text-sm font-bold">Bu dönemdeki giderler · {f(external.reduce((s, x) => s + x.usd, 0))}</div>
        <table className="ptable w-full text-[13px]">
          <tbody>
            {external.length === 0 && <tr><td className="px-4 py-8 text-center text-muted">Bu dönemde harici gider yok.</td></tr>}
            {external.map((x, i) => (
              <tr key={`${x.id}-${x.date}-${i}`} className="border-t border-line">
                <td className="px-4 py-2 text-muted">{new Date(x.date + "T12:00:00Z").toLocaleDateString("tr-TR")}</td>
                <td className="px-2 font-medium">{x.description} {x.recurring && <span className="ml-1 rounded-full bg-[#f1ecfd] px-2 py-0.5 text-[10.5px] font-bold text-[#6d4ad8]">her ay</span>}</td>
                <td className="px-2 text-muted">{x.company}</td>
                <td className="px-2 text-right tabular-nums">{x.currency === "TRY" ? `${x.amount.toLocaleString("tr-TR")} ₺` : ""}</td>
                <td className="px-2 text-right font-semibold tabular-nums">{f(x.usd)}</td>
                <td className="px-4 text-right">
                  <button type="button" disabled={busy} onClick={() => start(async () => { if (confirm("Bu gider silinsin mi?" + (x.recurring ? " (her ay tekrar eden kaydın tamamı silinir)" : ""))) { await deleteExpense(x.id); router.refresh(); } })} className="cursor-pointer text-xs font-semibold text-muted hover:text-warn">Sil</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length > 0 && <p className="text-[11.5px] text-muted">Toplam {list.length} gider kaydı · {list.filter((x) => x.recurring).length} tanesi her ay tekrar ediyor.</p>}
    </div>
  );
}
