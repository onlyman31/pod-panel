"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { deleteDesign, duplicateDesign, setDesignQueued, setDesignSaved } from "../actions";
import type { SeoResult } from "@/lib/seo";
import { SeoButton } from "./seo-button";
import { StudioActions } from "./studio-actions";
import { OutlineBox } from "./outline-box";
import { MockupPicker } from "./mockup-picker";
import { EtsyBox } from "./etsy-box";
import { AutoBox, StudioButton, VideoBox } from "./video-auto";

export type DesignItem = {
  id: string;
  status: "pending" | "ok" | "error";
  error: string;
  saved: boolean;
  /** listeleme kuyruğuna eklendiği an (yoksa null) */
  queuedAt?: string | null;
  inStudio?: boolean;
  showStudioBtn?: boolean;
  automation?: boolean;
  autoPaused?: boolean;
  auto?: { run?: string; status?: "running" | "done" | "waiting" | "error"; step?: string; at?: string; error?: string; note?: string } | null;
  video?: { path: string; seconds: number; at: string; view: string | null } | null;
  /** Etsy taslak durumu */
  etsy?: { status?: "running" | "done" | "error"; at?: string; step?: string; listingId?: number; error?: string; notes?: string[]; cover?: string; sku?: string; section?: string } | null;
  concept: string;
  product: string;
  productType: string;
  hasTemplates: boolean;
  /** her ilana eklenen sabit görsel (chart) sayısı */
  charts: number;
  /** aynı ilanın koyu/açık tişört renk sürümleri */
  colorVersions: { id: string; kind: "dark" | "light"; view: string | null }[];
  /** referans görsel (stüdyodan üretildiyse), büyütünce yan yana gösterilir */
  refView: string | null;
  /** tarihe göre gruplamada: hangi referanstan */
  refTitle?: string | null;
  /** bu ürün için açık şablon sayısı (eksik mockup tespiti) */
  tplCount: number;
  mockTpls: string[] | null;
  placement?: string | null;
  size: string;
  quality: string;
  model: string;
  view: string | null;
  download: string | null;
  createdAt: string;
  mockups: { name: string; view: string | null; download: string | null }[];
  seo: SeoResult | null;
  variant: string | null;
  darkOf: string | null;
  hasDark: boolean;
  printStatus: "none" | "clean" | "upscaled" | "ready";
  cleanView: string | null;
  cleanDownload: string | null;
  printDownload: string | null;
  darkDownload: string | null;
  report: {
    hadTransparency?: boolean;
    backgroundRemoved?: boolean;
    specksRemoved?: number;
    haloPixels?: number;
    classicScale?: number;
    drive?: string;
    driveLink?: string | null;
    mockupDrive?: string;
    upscayl?: { source?: string; finalScale?: number };
    flow?: { status: "running" | "done" | "error"; step: "prep" | "mock" | "seo" | ""; at: string; error?: string; note?: string };
  };
};

const SHIRTS = [
  { name: "Ivory", hex: "#efe6d2" },
  { name: "Blue Jean", hex: "#5d7891" },
  { name: "Espresso", hex: "#4b3a2f" },
  { name: "Pepper", hex: "#56524d" },
  { name: "Siyah", hex: "#1c1c1c" },
  { name: "Beyaz", hex: "#ffffff" },
];

const checker = {
  backgroundImage:
    "linear-gradient(45deg,#e9ebef 25%,transparent 25%),linear-gradient(-45deg,#e9ebef 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e9ebef 75%),linear-gradient(-45deg,transparent 75%,#e9ebef 75%)",
  backgroundSize: "16px 16px",
  backgroundPosition: "0 0,0 8px,8px -8px,-8px 0",
};

const VARIANT_TR: Record<string, string> = { style: "Aynı stil · yeni tasarım", free: "Aynı ruh · serbest", fresh: "Yeni fikir", edit: "✏️ Düzenleme", light: "☀️ Açık tişört sürümü", dark: "🌙 Koyu tişört sürümü" };

export function DesignTile({ d }: { d: DesignItem }) {
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [dark, setDark] = useState(false);
  // büyük görünümde zemin: koyu tişört tasarımı gerçek hâliyle görünsün
  const [bigBg, setBigBg] = useState<"koyu" | "siyah" | "acik" | "dama">("koyu");
  const [big, setBig] = useState(false);
  const [compare, setCompare] = useState(false);
  const [shirt, setShirt] = useState(SHIRTS[0].hex);
  const router = useRouter();
  const [mk, setMk] = useState<"idle" | "run">("idle");
  const [mkMsg, setMkMsg] = useState<string | null>(null);
  const [gallery, setGallery] = useState(false);
  const [open, setOpen] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverLocal, setCoverLocal] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const coverName = coverLocal ?? d.etsy?.cover ?? d.mockups[0]?.name ?? "";
  const makeCover = async (name: string) => {
    setCoverBusy(true);
    setCoverLocal(name);
    await fetch("/api/etsy/draft", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: d.id, cover: name }) }).catch(() => null);
    setCoverBusy(false);
    router.refresh();
  };

  const [flow, setFlow] = useState<"" | "prep" | "mock" | "seo">("");
  const [flowErr, setFlowErr] = useState("");
  const [seoLocal, setSeoNow] = useState<SeoResult | null>(null);
  // Sunucudan gelen (arka plan akışı yazmış olabilir) ile elde yazılanın yenisi geçerli
  const seoNow: SeoResult | null =
    seoLocal && (!d.seo?.generatedAt || (seoLocal.generatedAt ?? "") >= (d.seo.generatedAt ?? "")) ? seoLocal : d.seo;
  // Arka plan akışı (sunucuda): durum prep_report.flow'da
  const sf = d.report?.flow;
  const serverRunning = sf?.status === "running";

  const post = async <T,>(url: string, body: object): Promise<T | null> => {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return (await res.json().catch(() => null)) as T | null;
  };

  /** Tek akış: hazırla → mockup → SEO. Eksik adımlar yapılır, bitenler atlanır. */
  const runFlow = async (opt: { prep: boolean; mock: boolean; seo: boolean }) => {
    setFlowErr("");
    setFlow(opt.prep ? "prep" : opt.mock ? "mock" : "seo");
    const r = await post<{ ok?: boolean; error?: string }>("/api/designs/flow", { id: d.id, ...opt }).catch(() => null);
    if (!r?.ok) setFlowErr(r?.error ?? "Başlatılamadı, tekrar dene.");
    router.refresh();
    setTimeout(() => setFlow(""), 4000);
  };

  // Sunucudaki akış sürerken kart kendini yeniler (sayfa kapanıp açılsa da devam eder)
  useEffect(() => {
    if (!serverRunning) return;
    const t = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(t);
  }, [serverRunning, router]);

  // SEO eRank kelimelerini bekliyorsa: eklentiye "şimdi topla" de, kelimeler gelene kadar kendi kendine tekrar dene
  const [bridge, setBridge] = useState<"" | "yok" | "var">("");
  const [bridgeMsg, setBridgeMsg] = useState("");
  const step = flow || (serverRunning ? sf?.step || "prep" : "");
  const waiting = d.saved && (seoNow?.status === "waiting" || !!seoNow?.partial) && !step;
  useEffect(() => {
    if (!waiting) return;
    const t0 = setTimeout(() => setBridge(document.documentElement.dataset.erankBridge ? "var" : "yok"), 0);
    window.postMessage({ source: "pod-panel", type: "erank-now" }, "*");
    const onMsg = (e: MessageEvent) => {
      if (e.data?.source === "erank-bridge" && typeof e.data.text === "string") setBridgeMsg(e.data.text);
    };
    window.addEventListener("message", onMsg);
    let tries = 0;
    const timer = setInterval(async () => {
      if (++tries > 40) return clearInterval(timer);
      const r = await post<{ ok?: boolean; seo?: SeoResult }>("/api/designs/seo", { designId: d.id }).catch(() => null);
      if (r?.ok && r.seo && r.seo.status !== "waiting" && !r.seo.partial) {
        clearInterval(timer);
        setSeoNow(r.seo);
        router.refresh();
      }
    }, 45000);
    return () => {
      clearTimeout(t0);
      clearInterval(timer);
      window.removeEventListener("message", onMsg);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, d.id]);

  // eklenti kurulu ve kelime topluyor (henüz "tamamlandı" ya da hata demedi)
  const erankBusy = waiting && bridge === "var" && !/tamamlandı|hak|giriş|Hata/i.test(bridgeMsg);
  const missing = { prep: d.printStatus === "none", mock: d.hasTemplates && d.mockups.length < Math.max(1, d.tplCount), seo: seoNow?.status !== "ready" || ((seoNow?.tags?.length ?? 0) < 13 && !seoNow?.extraSeeds) };
  const toggleSave = () =>
    start(async () => {
      await setDesignSaved(d.id, !d.saved);
      if (!d.saved && !d.darkOf && d.variant !== "light" && (missing.prep || missing.mock || missing.seo)) void runFlow(missing);
    });

  const duplicate = () =>
    start(async () => {
      const r = await duplicateDesign(d.id);
      if (!r.ok) window.alert(r.message ?? "Kopyalanamadı.");
      else router.refresh();
    });

  /** Koyu sürüm yapılınca: tasarım zaten hazırsa koyu dosyayı da hazırla ve mockupları yenile */
  const darkMade = async (newId: string) => {
    if (!d.saved || d.printStatus === "none") return;
    setFlow("mock");
    await post("/api/designs/prepare", { id: newId }).catch(() => null);
    setFlow("");
    await runFlow({ prep: false, mock: true, seo: false });
  };

  const makeMockups = async () => {
    setMkMsg(null);
    await runFlow({ prep: false, mock: true, seo: false });
  };

  const ready = !missing.prep && !missing.mock && !missing.seo && (!seoNow?.partial || (seoNow.tags?.length ?? 0) >= 13) && d.mockups.length > 0;
  return (
    <li className="flex h-full flex-col gap-2 rounded-lg border border-line p-2">
      <div className="relative aspect-[4/5] overflow-hidden rounded-md" style={dark ? { background: "#1b1e24" } : checker}>
        {d.status === "ok" && d.view ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={d.view} alt={d.concept} loading="lazy" onClick={() => setBig(true)} title="Büyüt (referansla yan yana)" className="h-full w-full cursor-zoom-in object-contain" />
        ) : d.status === "pending" ? (
          <div className="flex h-full items-center justify-center text-sm text-muted">⏳ Üretiliyor…</div>
        ) : (
          <div className="flex h-full items-center justify-center p-3 text-center text-xs font-semibold text-warn">{d.error || "Üretilemedi"}</div>
        )}
        {d.status === "ok" && (
          <button
            type="button"
            onClick={() => setDark(!dark)}
            className="absolute right-1.5 top-1.5 cursor-pointer rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold shadow"
            title="Koyu/açık zeminde gör"
          >
            {dark ? "☀" : "☾"}
          </button>
        )}
      </div>
      {d.status === "ok" && (
        <div className="flex flex-wrap items-center gap-1">
          {d.placement && !d.darkOf && (
            <span
              className={
                "rounded px-1.5 py-0.5 text-[10px] font-bold " +
                (d.placement === "cep" ? "bg-[#fde8d7] text-[#a04a00]" : d.placement === "metin" ? "bg-[#fff6e0] text-[#8a5a00]" : d.placement === "orta" ? "bg-[#e3f1fb] text-[#155a8a]" : "bg-[#e9e5fb] text-[#4a2fa6]")
              }
            >
              {d.placement === "cep" ? "👕 Cep" : d.placement === "metin" ? "🔤 Metin" : d.placement === "orta" ? "➖ Minimalist" : "⬛ Büyük"}
            </span>
          )}
          {(d.variant || d.darkOf) && (
            <span className={"rounded px-1.5 py-0.5 text-[10px] font-semibold " + (d.darkOf ? "bg-[#2b2f36] text-white" : "bg-[#eef0f3]")}>
              {d.darkOf ? "🌙 Koyu sürüm" : VARIANT_TR[d.variant ?? ""] ?? d.variant}
            </span>
          )}
          {d.colorVersions.length > 0 && <span className="rounded bg-[#eef0f3] px-1.5 py-0.5 text-[10px] font-semibold">🎨 +{d.colorVersions.length} renk</span>}
          {d.automation && !d.darkOf && d.variant !== "light" && (
            <span className={"rounded px-1.5 py-0.5 text-[10px] font-semibold " + (d.autoPaused ? "bg-[#eef0f3] text-muted" : "bg-[#efe9ff] text-[#5b3cc4]")} title="Otomasyon">
              {d.autoPaused ? "⏸ Pasif" : d.auto?.status === "running" ? "⏳ Otomasyon" : "▶ Aktif"}
            </span>
          )}
        </div>
      )}
      <p className="line-clamp-1 text-xs" title={d.concept}>
        {d.concept}
      </p>
      {d.status === "ok" && d.saved && !d.darkOf && d.variant !== "light" && (
        <div className="flex items-center gap-1 text-[13px]" aria-label="durum">
          {[
            { t: "Temizlik", ok: !missing.prep, i: "🧼" },
            { t: `Mockup ${d.mockups.length}/${d.tplCount}`, ok: !missing.mock, i: "🖼" },
            { t: "SEO", ok: !missing.seo && (!seoNow?.partial || (seoNow.tags?.length ?? 0) >= 13), i: "✍️" },
            { t: "Video", ok: !!d.video, i: "🎬" },
            { t: "Kuyruk", ok: !!d.queuedAt, i: "📥" },
            { t: "Etsy taslağı", ok: !!d.etsy?.listingId, i: "🟠" },
          ].map((c) => (
            <span key={c.t} title={c.t + (c.ok ? " ✓" : " · yok")} className={"flex h-6 w-6 items-center justify-center rounded " + (c.ok ? "bg-ok-bg" : "bg-[#f0f2f5] opacity-40 grayscale")}>
              {c.i}
            </span>
          ))}
        </div>
      )}
      {d.status === "ok" && (
        <div className="mt-auto flex flex-col gap-1.5">
          {/* Üst satır: ana iş (Sakla / Devam et / Kuyruk…) tam genişlik */}
          <div className="flex">
            {!d.saved ? (
              <button type="button" disabled={pending} onClick={toggleSave} className="h-8 flex-1 cursor-pointer rounded-md bg-[#e8366b] text-xs font-semibold text-white hover:bg-[#cf2558]">
                ♡ Sakla
              </button>
            ) : d.darkOf || d.variant === "light" ? (
              <span className="flex-1 text-[10px] text-muted">Ana tasarımın renk sürümü</span>
            ) : step ? (
              <span className="flex h-8 flex-1 items-center justify-center rounded-md bg-[#f0f2f5] text-xs font-semibold">⏳ Çalışıyor…</span>
            ) : d.etsy?.listingId ? (
              <a href={`https://www.etsy.com/your/shops/me/listing-editor/edit/${d.etsy.listingId}`} target="_blank" rel="noreferrer" className="flex h-8 flex-1 items-center justify-center rounded-md bg-[#fff3e8] text-xs font-semibold text-[#c2410c]">
                🟠 Etsy&apos;de taslak ↗
              </a>
            ) : d.queuedAt ? (
              <Link href="/kuyruk" className="flex h-8 flex-1 items-center justify-center rounded-md bg-[#efe9ff] text-xs font-semibold text-[#5b3cc4]">
                📥 Kuyrukta
              </Link>
            ) : ready ? (
              <button type="button" disabled={pending} onClick={() => start(() => setDesignQueued(d.id, true))} className="h-8 flex-1 cursor-pointer rounded-md bg-[#5b3cc4] text-xs font-semibold text-white hover:bg-[#4a2fa6] disabled:opacity-50">
                📥 Kuyruğa ekle
              </button>
            ) : (
              <button type="button" onClick={() => runFlow(missing)} className="h-8 flex-1 cursor-pointer rounded-md bg-ink text-xs font-semibold text-white hover:bg-black">
                ▶ Devam et
              </button>
            )}
          </div>
          {/* Alt satır: aynı boyda yardımcı düğmeler */}
          <div className="grid grid-flow-col auto-cols-fr gap-1.5">
            {!d.saved && d.hasTemplates && !d.darkOf && d.variant !== "light" && (
              <button type="button" onClick={() => setPicker(true)} title="Saklamadan önce mockupta gör" className={"flex h-8 min-w-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-md border border-line-strong bg-white px-1 text-[11px] font-semibold text-ink hover:border-ink disabled:opacity-50"}>
                👁 Mockup
              </button>
            )}
            {!d.darkOf && d.variant !== "light" && (
              <button type="button" disabled={pending} onClick={duplicate} className={"flex h-8 min-w-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-md border border-line-strong bg-white px-1 text-[11px] font-semibold text-ink hover:border-ink disabled:opacity-50"} title="Birebir kopyasını oluşturur (aynı görsel, aynı boyut, aynı renk). Değişikliği kopyada yaparsın, orijinal olduğu gibi kalır.">
                ⧉ Kopyala
              </button>
            )}
            <button type="button" onClick={() => setOpen(true)} className={"flex h-8 min-w-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-md border border-line-strong bg-white px-1 text-[11px] font-semibold text-ink hover:border-ink disabled:opacity-50"} title="Tüm araçlar">
              ⋯ Detay
            </button>
          </div>
        </div>
      )}
      {d.status !== "ok" && (
        <button type="button" disabled={pending} onClick={() => start(() => deleteDesign(d.id))} className="h-8 cursor-pointer rounded-md border border-line-strong text-xs hover:border-warn">
          🗑 Sil
        </button>
      )}
      {picker && (
        <MockupPicker
          id={d.id}
          view={d.view}
          productType={d.productType}
          selected={d.mockTpls}
          placement={d.placement}
          made={d.mockups}
          unsaved={!d.saved}
          onClose={() => setPicker(false)}
          onStarted={() => {
            setPicker(false);
            setFlow("mock");
            router.refresh();
            setTimeout(() => setFlow(""), 4000);
          }}
        />
      )}
      {open && (
        <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/50 p-4 pt-10" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="flex w-full max-w-3xl gap-4 rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex w-56 shrink-0 flex-col gap-2">
              <div className="aspect-[4/5] overflow-hidden rounded-md" style={dark ? { background: "#1b1e24" } : checker}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {d.view && <img src={d.view} alt={d.concept} onClick={() => setBig(true)} className="h-full w-full cursor-zoom-in object-contain" />}
              </div>
              <button type="button" onClick={() => setDark(!dark)} className="cursor-pointer text-[11px] text-muted hover:text-ink">
                {dark ? "☀ Açık zeminde gör" : "☾ Koyu zeminde gör"}
              </button>
              <p className="text-xs">{d.concept}</p>
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex justify-end">
                <button type="button" onClick={() => setOpen(false)} className="cursor-pointer px-2 text-xl text-muted" aria-label="Kapat">
                  ×
                </button>
              </div>
      {(d.variant || d.darkOf) && (
        <span className={"w-fit rounded px-1.5 py-0.5 text-[10px] font-semibold " + (d.darkOf ? "bg-[#2b2f36] text-white" : "bg-[#eef0f3]")}>
          {d.darkOf ? "🌙 Koyu tişört sürümü" : VARIANT_TR[d.variant ?? ""] ?? d.variant}
        </span>
      )}
      {d.refTitle && <span className="truncate text-[10px] text-muted" title={d.refTitle}>Referans: {d.refTitle}</span>}
      {d.colorVersions.length > 0 && (
        <div className="flex flex-col gap-1 rounded-md border border-line bg-[#fafbfc] p-1.5">
          {d.colorVersions.map((c) => (
            <div key={c.id} className="flex items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {c.view && <img src={c.view} alt="" className={"h-10 w-8 rounded object-contain " + (c.kind === "dark" ? "bg-[#3a3a3a]" : "bg-[#f3ecdf]")} />}
              <span className="flex-1 text-[10px] leading-tight">
                {c.kind === "light" ? "☀️ Açık tişört sürümü · Ivory/White mockuplarında kullanılır" : "🌙 Koyu tişört sürümü · Pepper/Espresso mockuplarında kullanılır"}
              </span>
              <button type="button" title="Renk sürümünü kaldır" disabled={pending} onClick={() => start(() => deleteDesign(c.id))} className="cursor-pointer text-xs text-muted hover:text-warn">
                ✕
              </button>
            </div>
          ))}
          <span className="text-[10px] text-muted">Aynı ilanın parçası; ayrıca saklanmaz.</span>
        </div>
      )}
      <p className="text-[10px] text-muted">
        {d.product} · {d.size} · {d.quality}
      </p>
      <div className="flex items-center gap-1.5">
        {d.status === "ok" && (
          <>
            <button
              type="button"
              disabled={pending}
              onClick={toggleSave}
              className={
                "h-8 flex-1 cursor-pointer rounded-md text-xs font-semibold " +
                (d.saved ? "bg-[#fde7f1] text-[#b0246a]" : "bg-[#e8366b] text-white hover:bg-[#cf2558]")
              }
            >
              {d.saved ? "♥ Saklandı" : "♡ Sakla"}
            </button>
            {d.download && (
              <a href={d.download} className="flex h-8 items-center rounded-md border border-line-strong px-2 text-xs font-semibold hover:border-ink" title="PNG indir">
                ⬇
              </a>
            )}
            {!d.darkOf && d.variant !== "light" && (
              <button type="button" disabled={pending} onClick={duplicate} className="h-8 cursor-pointer rounded-md border border-line-strong px-2 text-xs font-semibold hover:border-ink disabled:opacity-50" title="Birebir kopya: orijinal olduğu gibi kalır">
                ⧉ Kopyala
              </button>
            )}
          </>
        )}
        {confirm ? (
          <button type="button" disabled={pending} onClick={() => start(() => deleteDesign(d.id))} className="h-8 cursor-pointer rounded-md bg-warn px-2 text-xs font-semibold text-white">
            Sil?
          </button>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} className="h-8 cursor-pointer rounded-md border border-line-strong px-2 text-xs hover:border-warn" title="Sil">
            🗑
          </button>
        )}
      </div>
      {d.status === "ok" && <StudioActions id={d.id} isDarkVersion={!!d.darkOf || d.variant === "light"} hasDark={d.hasDark} onDarkMade={darkMade} />}
      {d.status === "ok" && !d.darkOf && d.variant !== "light" && <OutlineBox id={d.id} view={d.view} />}
      {d.status === "ok" && !d.darkOf && d.variant !== "light" && d.showStudioBtn && !d.inStudio && <StudioButton id={d.id} />}
      {d.status === "ok" && !d.darkOf && d.variant !== "light" && d.automation && <AutoBox d={d} onChange={() => router.refresh()} />}
      {d.status === "ok" && d.saved && (d.darkOf || d.variant === "light") && (
        <p className="rounded-md bg-[#eef0f3] px-2 py-1.5 text-[10px] text-muted">Ana tasarımın koyu tişört mockup&apos;larında ve KOYU baskı dosyasında kullanılır. Ayrıca saklamana gerek yok.</p>
      )}
      {d.status === "ok" && d.saved && !d.darkOf && d.variant !== "light" && (
        <div className="flex flex-col gap-1.5 rounded-md border border-line bg-[#fafbfc] p-1.5">
          <ol className="flex flex-col gap-0.5 text-[11px]">
            {[
              { k: "prep", t: "Temizlendi", done: !missing.prep },
              { k: "mock", t: !d.hasTemplates ? `Mockup · ${d.product.toLowerCase()} şablonu yok` : d.mockups.length ? `Mockuplar (${d.mockups.length}/${d.tplCount})` : "Mockuplar", done: !missing.mock },
              {
                k: "seo",
                t:
                  seoNow?.status === "waiting"
                    ? "SEO · eRank'te kelimeler toplanıyor…"
                    : seoNow?.partial && (seoNow.tags?.length ?? 0) < 13
                      ? `SEO · ${seoNow.tags?.length ?? 0}/13 etiket, eksikler eRank'te aranıyor…`
                      : "Başlık · etiket · açıklama",
                done: !missing.seo && (!seoNow?.partial || (seoNow.tags?.length ?? 0) >= 13),
              },
            ].map((st) => (
              <li key={st.k} className={"flex items-center gap-1.5 " + (st.done ? "text-ok" : step === st.k ? "font-semibold text-ink" : "text-muted")}>
                <span className="w-4 text-center">{st.done ? "✓" : step === st.k ? "⏳" : "○"}</span>
                {st.t}
                {step === st.k && st.k === "mock" && <span className="text-muted">(~1 dk)</span>}
              </li>
            ))}
          </ol>
          {!missing.prep && !missing.mock && !missing.seo && (!seoNow?.partial || (seoNow.tags?.length ?? 0) >= 13) && d.mockups.length > 0 ? (
            <>
              <span className="rounded bg-ok-bg px-2 py-1 text-center text-[11px] font-bold text-ok">✅ Listelemeye hazır</span>
              {d.queuedAt && <EtsyBox d={d} onChange={() => router.refresh()} />}
              {d.queuedAt ? (
                <div className="flex items-center gap-1">
                  <Link href="/kuyruk" className="flex h-8 flex-1 items-center justify-center rounded-md bg-[#efe9ff] text-xs font-semibold text-[#5b3cc4] hover:bg-[#e3d9ff]">
                    📥 Kuyrukta
                  </Link>
                  <button type="button" disabled={pending} onClick={() => start(() => setDesignQueued(d.id, false))} title="Kuyruktan çıkar" className="h-8 cursor-pointer rounded-md border border-line-strong px-2 text-xs hover:border-ink disabled:opacity-50">
                    ✕
                  </button>
                </div>
              ) : (
                <button type="button" disabled={pending} onClick={() => start(() => setDesignQueued(d.id, true))} className="h-8 cursor-pointer rounded-md bg-[#5b3cc4] text-xs font-semibold text-white hover:bg-[#4a2fa6] disabled:opacity-50">
                  📥 Kuyruğa ekle
                </button>
              )}
            </>
          ) : (
            !step && (missing.prep || missing.mock || missing.seo) && (
              // eRank arka planda kelime toplarken düğme kapalı: bitince SEO kendiliğinden yazılır
              <button type="button" disabled={erankBusy} onClick={() => runFlow(missing)} className="h-8 cursor-pointer rounded-md bg-ink text-xs font-semibold text-white hover:bg-black disabled:cursor-wait disabled:bg-[#6b7280]">
                {erankBusy ? "⏳ eRank'te aranıyor… bitince kendiliğinden yazılır" : missing.prep && missing.mock ? "▶ Hazırla · mockup · SEO" : seoNow?.status === "waiting" && !missing.mock ? "↻ Şimdi kontrol et" : "▶ Devam et"}
              </button>
            )
          )}
          {(d.mockups.length > 0 || !missing.seo) && (
            <div className="flex gap-1">
              {d.mockups.length > 0 && (
                <button type="button" onClick={() => setGallery(true)} className="h-8 flex-1 cursor-pointer rounded-md bg-accent text-xs font-semibold text-white hover:opacity-90">
                  🖼 Mockuplar
                </button>
              )}
              {d.mockups.length > 0 && !step && (
                <button type="button" onClick={makeMockups} disabled={mk === "run"} title="Mockupları yeniden üret" className="h-8 cursor-pointer rounded-md border border-line-strong px-2 text-xs hover:border-ink disabled:opacity-50">
                  {mk === "run" ? "⏳" : "↻"}
                </button>
              )}
            </div>
          )}
          {!missing.prep && d.hasTemplates && !step && (
            <button type="button" onClick={() => setPicker(true)} className="h-8 cursor-pointer rounded-md border border-accent text-xs font-semibold text-accent hover:bg-[#fff6f1]">
              🎯 Mockup seç{d.mockTpls ? ` (${d.tplCount} seçili)` : ""}
            </button>
          )}
          {d.mockups.length >= 3 && <VideoBox d={d} onChange={() => router.refresh()} />}
          {!missing.seo && <SeoButton key={seoNow?.title ?? "seo"} designId={d.id} initial={seoNow} images={d.mockups.length + d.charts} />}
          {!missing.prep && (
            <button type="button" onClick={() => setCompare(true)} className="text-left text-[10px] text-muted hover:text-ink">
              🖨 Baskı dosyası: {d.printStatus === "ready" ? <b className="text-ok">keskin ✓</b> : <span>geçici · sipariş gelince Upscayl ile keskinleşir</span>} · dosyalar ↗
            </button>
          )}
          {waiting && (
            <span className="text-[10px] text-muted">
              {bridge === "yok"
                ? "⚠ eRank köprüsü bu Chrome'da kurulu değil; kelimeler eklentinin kurulu olduğu Chrome açıkken toplanır."
                : bridgeMsg || "eRank arka planda küçük pencerede çalışıyor; bitince SEO kendiliğinden yazılır."}
            </span>
          )}
          {!d.hasTemplates && (
            <Link href="/mockuplar" className="text-[10px] font-semibold text-accent underline">
              ➕ {d.product} mockup şablonu ekle; eklenince burada ▶ Devam et çıkar
            </Link>
          )}
          {step && <span className="text-[10px] text-muted">Sunucuda çalışıyor; sayfayı kapatsan da devam eder.</span>}
          {!step && sf?.status === "error" && <span className="text-[10px] font-semibold text-warn">{sf.error}</span>}
          {flowErr && <span className="text-[10px] font-semibold text-warn">{flowErr}</span>}
          {mkMsg && <span className="text-[10px] font-semibold text-warn">{mkMsg}</span>}
        </div>
      )}
            </div>
          </div>
        </div>
      )}
      {compare && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 pt-10" onMouseDown={(e) => e.target === e.currentTarget && setCompare(false)}>
          <div className="flex w-full max-w-4xl flex-col gap-3 rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-display text-lg font-bold">Baskı dosyası · önce / sonra</h2>
              <button type="button" onClick={() => setCompare(false)} className="cursor-pointer px-2 text-xl text-muted" aria-label="Kapat">×</button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">Tişört rengi:</span>
              {SHIRTS.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => setShirt(c.hex)}
                  className={"flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold " + (shirt === c.hex ? "border-ink" : "border-line")}
                >
                  <span className="h-3.5 w-3.5 rounded-full border border-line-strong" style={{ background: c.hex }} />
                  {c.name}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              {[
                { t: "Önce (üretilen)", src: d.view },
                { t: "Sonra (temizlenmiş)", src: d.cleanView },
              ].map((x) => (
                <figure key={x.t} className="flex flex-col gap-1.5">
                  <figcaption className="text-xs font-semibold text-muted">{x.t}</figcaption>
                  <div className="flex aspect-[4/5] items-center justify-center overflow-hidden rounded-lg p-6" style={{ background: shirt }}>
                    {x.src ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={x.src} alt={x.t} className="max-h-full max-w-full object-contain" />
                    ) : (
                      <span className="text-xs text-muted">Hazırlanıyor…</span>
                    )}
                  </div>
                </figure>
              ))}
            </div>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              <li>Arka plan: {d.report.backgroundRemoved ? "düz arka plan silindi" : d.report.hadTransparency ? "zaten şeffaftı" : "—"}</li>
              <li>Silinen leke: {d.report.specksRemoved ?? 0}</li>
              <li>Temizlenen kenar halesi: {d.report.haloPixels ?? 0} piksel</li>
              <li>Boş kenarlar kırpıldı, tasarım baskı alanının üst ortasına yerleşti</li>
              {d.report.drive && <li>Drive: {d.report.drive}</li>}
            </ul>
            <div className="flex flex-wrap gap-2">
              {d.cleanDownload && (
                <a href={d.cleanDownload} className="flex h-9 items-center rounded-lg border border-line-strong px-3 text-sm font-semibold hover:border-ink">
                  ⬇ Temiz PNG (Upscayl için)
                </a>
              )}
              {d.printDownload && (
                <a href={d.printDownload} className="flex h-9 items-center rounded-lg border border-line-strong px-3 text-sm font-semibold hover:border-ink">
                  {d.printStatus === "ready" ? "⬇ Baskı dosyası 4200×4800 · 300 DPI (Upscayl)" : "⬇ 4200×4800 · 300 DPI (klasik büyütme, geçici)"}
                </a>
              )}
              {d.printStatus === "ready" && d.darkDownload && (
                <a href={d.darkDownload} className="flex h-9 items-center rounded-lg border border-line-strong bg-[#3b3b37] px-3 text-sm font-semibold text-white hover:opacity-90">
                  ⬇ KOYU tişört baskı dosyası (Pepper, Espresso…)
                </a>
              )}
              {d.printStatus === "ready" && d.report.driveLink && (
                <a href={d.report.driveLink} target="_blank" rel="noreferrer" className="flex h-9 items-center rounded-lg border border-line-strong px-3 text-sm font-semibold hover:border-ink">
                  Drive&apos;da aç ↗
                </a>
              )}
            </div>
            <p className="text-xs text-muted">
              {d.printStatus === "ready"
                ? "Baskı dosyası Upscayl'ın yapay zekâ büyütmesiyle yapıldı ve Drive'da Baskı Dosyaları / mağaza klasöründe."
                : `4200×4800 dosyası şimdilik klasik büyütmeyle (${d.report.classicScale ?? "?"}×). Upscayl'da büyütüp "Büyütülenleri tamamla"ya basınca keskin hali gelir.`}
            </p>
          </div>
        </div>
      )}
      {gallery && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 pt-8" onMouseDown={(e) => e.target === e.currentTarget && setGallery(false)}>
          <div className="flex w-full max-w-6xl flex-col gap-3 rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold">Mockuplar · {d.mockups.length} görsel</h2>
                <p className="text-xs text-muted">
                  ★ işaretli görsel Etsy&apos;de kapak olur; değiştirmek için başka bir görselin altındaki <b>☆ Kapak yap</b>&apos;a bas.
                  {d.etsy?.listingId ? " Etsy'deki taslağa yansıması için kartta ↻ Etsy taslağını güncelle'ye bas." : ""} {d.report.mockupDrive ? `Drive: ${d.report.mockupDrive}.` : ""}
                </p>
              </div>
              <button type="button" onClick={() => setGallery(false)} className="cursor-pointer px-2 text-xl text-muted" aria-label="Kapat">×</button>
            </div>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
              {[...d.mockups]
                .sort((a, b) => (a.name === coverName ? -1 : b.name === coverName ? 1 : 0))
                .map((m) => (
                <li key={m.name} className="flex flex-col gap-1">
                  {m.view && (
                    <a href={m.view} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={m.view} alt={m.name} loading="lazy" className="aspect-square w-full rounded-lg object-cover" />
                    </a>
                  )}
                  <div className="flex items-center justify-between text-xs">
                    {m.name === coverName ? (
                      <span className="font-semibold text-[#c2410c]">★ Kapak · {m.name}</span>
                    ) : (
                      <span className="flex items-center gap-2 text-muted">
                        {m.name}
                        <button type="button" disabled={coverBusy} onClick={() => makeCover(m.name)} className="cursor-pointer rounded border border-line-strong px-1.5 py-0.5 text-[11px] font-semibold text-ink hover:border-[#c2410c] disabled:opacity-50">
                          ☆ Kapak yap
                        </button>
                      </span>
                    )}
                    {m.download && (
                      <a href={m.download} className="font-semibold text-accent">
                        ⬇ İndir
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {big && d.view && (
        <div className="fixed inset-0 z-50 flex items-center justify-center gap-4 bg-black/70 p-6" onClick={() => setBig(false)}>
          {d.refView && (
            <figure className="flex h-full max-w-[48%] flex-col items-center justify-center gap-2">
              <figcaption className="rounded bg-white/90 px-2 py-0.5 text-xs font-semibold">Referans</figcaption>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={d.refView} alt="referans" className="max-h-[calc(100%-2rem)] max-w-full rounded-lg bg-white object-contain" />
            </figure>
          )}
          <figure className={"flex h-full flex-col items-center justify-center gap-2 " + (d.refView ? "max-w-[48%]" : "max-w-full")}>
            {d.refView && <figcaption className="rounded bg-white/90 px-2 py-0.5 text-xs font-semibold">Oluşturulan tasarım</figcaption>}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={d.view}
              alt={d.concept}
              className={"max-w-full rounded-lg " + (d.refView ? "max-h-[calc(100%-5rem)]" : "max-h-[calc(100%-3rem)]")}
              style={bigBg === "dama" ? checker : { background: bigBg === "koyu" ? "#3a3b3d" : bigBg === "siyah" ? "#141518" : "#f4f1ea" }}
            />
            <div className="flex gap-1 rounded-lg bg-white/90 p-1 text-xs font-semibold" onClick={(e) => e.stopPropagation()}>
              {(
                [
                  ["koyu", "Koyu gri"],
                  ["siyah", "Siyah"],
                  ["acik", "Krem"],
                  ["dama", "Şeffaf"],
                ] as const
              ).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setBigBg(k)} className={"cursor-pointer rounded px-2 py-1 " + (bigBg === k ? "bg-ink text-white" : "hover:bg-[#eef0f3]")}>
                  {l}
                </button>
              ))}
            </div>
          </figure>
        </div>
      )}
    </li>
  );
}
