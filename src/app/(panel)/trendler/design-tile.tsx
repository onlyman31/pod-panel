"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteDesign, setDesignSaved } from "../actions";
import type { SeoResult } from "@/lib/seo";
import { SeoButton } from "./seo-button";
import { StudioActions } from "./studio-actions";

export type DesignItem = {
  id: string;
  status: "pending" | "ok" | "error";
  error: string;
  saved: boolean;
  concept: string;
  product: string;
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

const VARIANT_TR: Record<string, string> = { style: "Aynı stil · yeni tasarım", free: "Aynı ruh · serbest", fresh: "Yeni fikir", edit: "✏️ Düzenleme" };

export function DesignTile({ d }: { d: DesignItem }) {
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [dark, setDark] = useState(false);
  const [big, setBig] = useState(false);
  const [prep, setPrep] = useState<"idle" | "run" | "err">("idle");
  const [prepErr, setPrepErr] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const [shirt, setShirt] = useState(SHIRTS[0].hex);
  const router = useRouter();
  const [mk, setMk] = useState<"idle" | "run">("idle");
  const [mkMsg, setMkMsg] = useState<string | null>(null);
  const [gallery, setGallery] = useState(false);

  const makeMockups = async () => {
    setMk("run");
    setMkMsg(null);
    try {
      const res = await fetch("/api/designs/mockups", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: d.id }) });
      const r = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; made?: number; total?: number; failed?: { name: string; error?: string }[] } | null;
      if (!r?.ok) setMkMsg(r?.error ?? "Mockup yapılamadı.");
      else {
        setMkMsg(r.failed?.length ? `${r.made}/${r.total} mockup yapıldı · olmayan: ${r.failed.map((f) => f.name).join(", ")}` : null);
        router.refresh();
        setGallery(true);
      }
    } catch {
      setMkMsg("Bağlantı koptu, tekrar dene.");
    }
    setMk("idle");
  };

  const prepare = async () => {
    setPrep("run");
    setPrepErr(null);
    try {
      const res = await fetch("/api/designs/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: d.id }),
      });
      const r = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!r?.ok) {
        setPrep("err");
        setPrepErr(r?.error ?? "Hazırlanamadı.");
        return;
      }
      setPrep("idle");
      router.refresh();
      setCompare(true);
    } catch {
      setPrep("err");
      setPrepErr("Bağlantı koptu.");
    }
  };

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-line p-2">
      <div className="relative aspect-[4/5] overflow-hidden rounded-md" style={dark ? { background: "#1b1e24" } : checker}>
        {d.status === "ok" && d.view ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={d.view} alt={d.concept} loading="lazy" onClick={() => setBig(true)} className="h-full w-full cursor-zoom-in object-contain" />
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
      {(d.variant || d.darkOf) && (
        <span className={"w-fit rounded px-1.5 py-0.5 text-[10px] font-semibold " + (d.darkOf ? "bg-[#2b2f36] text-white" : "bg-[#eef0f3]")}>
          {d.darkOf ? "🌙 Koyu tişört sürümü" : VARIANT_TR[d.variant ?? ""] ?? d.variant}
        </span>
      )}
      {d.hasDark && <span className="w-fit rounded bg-[#2b2f36] px-1.5 py-0.5 text-[10px] font-semibold text-white">🌙 Koyu sürümü var</span>}
      <p className="line-clamp-2 text-xs" title={d.concept}>
        {d.concept}
      </p>
      <p className="text-[10px] text-muted">
        {d.product} · {d.size} · {d.quality}
      </p>
      <div className="flex items-center gap-1.5">
        {d.status === "ok" && (
          <>
            <button
              type="button"
              disabled={pending}
              onClick={() => start(() => setDesignSaved(d.id, !d.saved))}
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
      {d.status === "ok" && <StudioActions id={d.id} isDarkVersion={!!d.darkOf} hasDark={d.hasDark} />}
      {d.status === "ok" && d.saved && (
        <div className="flex flex-col gap-1">
          {d.printStatus === "none" ? (
            <button type="button" disabled={prep === "run"} onClick={prepare} className="h-8 cursor-pointer rounded-md bg-ink text-xs font-semibold text-white hover:bg-black disabled:opacity-60">
              {prep === "run" ? "Temizleniyor…" : "🧼 Baskıya hazırla"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCompare(true)}
              className={
                "h-8 cursor-pointer rounded-md border text-xs font-semibold " +
                (d.printStatus === "ready" ? "border-[#9fd9b4] bg-ok-bg text-ok" : "border-line-strong bg-[#fff6e0] text-[#8a5a00]")
              }
            >
              {d.printStatus === "ready" ? "✅ Baskıya hazır · gör" : "⏳ Upscayl bekliyor · önce/sonra"}
            </button>
          )}
          {d.printStatus === "ready" && (
            <div className="flex gap-1">
              <button
                type="button"
                disabled={mk === "run"}
                onClick={d.mockups.length ? () => setGallery(true) : makeMockups}
                className="h-8 flex-1 cursor-pointer rounded-md bg-accent text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
              >
                {mk === "run" ? "Mockuplar yapılıyor… (~2 dk)" : d.mockups.length ? `🖼 Mockuplar (${d.mockups.length})` : "🖼 Mockup üret"}
              </button>
              {d.mockups.length > 0 && mk !== "run" && (
                <button type="button" onClick={makeMockups} title="Yeniden üret" className="h-8 cursor-pointer rounded-md border border-line-strong px-2 text-xs hover:border-ink">
                  ↻
                </button>
              )}
            </div>
          )}
          {d.printStatus === "ready" && <SeoButton designId={d.id} initial={d.seo} />}
          {mkMsg && <span className="text-[10px] font-semibold text-warn">{mkMsg}</span>}
          {prepErr && <span className="text-[10px] font-semibold text-warn">{prepErr}</span>}
        </div>
      )}
      {compare && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 pt-10" onMouseDown={(e) => e.target === e.currentTarget && setCompare(false)}>
          <div className="flex w-full max-w-4xl flex-col gap-3 rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-display text-lg font-bold">Baskıya hazırlık: önce / sonra</h2>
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
                <p className="text-xs text-muted">İlk görsel kapak. {d.report.mockupDrive ? `Drive: ${d.report.mockupDrive}.` : ""}</p>
              </div>
              <button type="button" onClick={() => setGallery(false)} className="cursor-pointer px-2 text-xl text-muted" aria-label="Kapat">×</button>
            </div>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
              {d.mockups.map((m, i) => (
                <li key={m.name} className="flex flex-col gap-1">
                  {m.view && (
                    <a href={m.view} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={m.view} alt={m.name} loading="lazy" className="aspect-square w-full rounded-lg object-cover" />
                    </a>
                  )}
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted">
                      {i === 0 ? "★ Kapak · " : ""}
                      {m.name}
                    </span>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6" onClick={() => setBig(false)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={d.view} alt={d.concept} className="max-h-full max-w-full rounded-lg" style={checker} />
        </div>
      )}
    </li>
  );
}
