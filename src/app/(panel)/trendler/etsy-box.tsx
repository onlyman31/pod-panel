"use client";

import { useEffect, useState } from "react";
import type { DesignItem } from "./design-tile";

/** Kuyruktaki kartta: Etsy'ye taslak gönder + kapak seçimi + durum */
export function EtsyBox({ d, onChange }: { d: DesignItem; onChange: () => void }) {
  const s = d.etsy ?? null;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const running = s?.status === "running";

  useEffect(() => {
    if (!running) return;
    const t = setInterval(onChange, 5000);
    return () => clearInterval(t);
  }, [running, onChange]);

  const send = async () => {
    setBusy(true);
    setErr(null);
    const r = await fetch("/api/etsy/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [d.id] }) })
      .then((x) => x.json())
      .catch(() => null);
    setBusy(false);
    if (!r?.ok) setErr(r?.error ?? "Gönderilemedi.");
    onChange();
  };
  const setCover = async (cover: string) => {
    await fetch("/api/etsy/draft", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: d.id, cover }) });
    onChange();
  };

  const sync = async () => {
    setBusy(true);
    setErr(null);
    const r = await fetch("/api/etsy/draft", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: d.id }) })
      .then((x) => x.json())
      .catch(() => null);
    setBusy(false);
    if (!r?.ok) setErr(r?.error ?? "Güncellenemedi.");
    onChange();
  };
  const remove = async () => {
    setBusy(true);
    setErr(null);
    const r = await fetch(`/api/etsy/draft?id=${d.id}`, { method: "DELETE" })
      .then((x) => x.json())
      .catch(() => null);
    setBusy(false);
    setConfirmDel(false);
    if (!r?.ok) setErr(r?.error ?? "Silinemedi.");
    onChange();
  };

  if (s?.listingId)
    return (
      <div className="flex flex-col gap-1 rounded-md bg-[#fff3e8] px-2 py-1.5 text-[11px]">
        <a href={`https://www.etsy.com/your/shops/me/listing-editor/edit/${s.listingId}`} target="_blank" rel="noreferrer" className="font-bold text-[#c2410c] underline">
          🟠 Etsy&apos;de taslak ↗
        </a>
        {s.sku && <span className="text-muted">SKU: {s.sku}</span>}
        {s.section && <span className="text-muted">Bölüm: {s.section}</span>}
        {!running && d.mockups.length > 0 && (
          <label className="flex items-center gap-1 text-[10px] text-muted">
            Kapak:
            <select value={s.cover ?? ""} onChange={(e) => setCover(e.target.value)} className="h-6 flex-1 rounded border border-line-strong bg-white text-[10px] text-ink">
              <option value="">Otomatik (kurala göre)</option>
              {d.mockups.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {s.notes?.map((n) => (
          <span key={n} className="text-warn">
            ⚠ {n}
          </span>
        ))}
        {s.error && <span className="text-warn">⚠ {s.error}</span>}
        {running ? (
          <span className="font-semibold text-ink">⏳ {s.step || "Güncelleniyor"}…</span>
        ) : confirmDel ? (
          <div className="flex items-center gap-1">
            <span className="flex-1 text-warn">Etsy&apos;deki taslak silinsin mi?</span>
            <button type="button" onClick={remove} disabled={busy} className="h-7 cursor-pointer rounded bg-warn px-2 text-[11px] font-semibold text-white disabled:opacity-50">
              Sil
            </button>
            <button type="button" onClick={() => setConfirmDel(false)} className="h-7 cursor-pointer rounded border border-line-strong px-2 text-[11px]">
              Vazgeç
            </button>
          </div>
        ) : (
          <div className="flex gap-1">
            <button type="button" onClick={sync} disabled={busy} title="Paneldeki başlık, etiket, açıklama, mockup, kapak, video ve fiyatları Etsy taslağına yazar" className="h-7 flex-1 cursor-pointer rounded bg-[#f1641e] text-[11px] font-semibold text-white hover:bg-[#d4541a] disabled:opacity-50">
              ↻ Etsy taslağını güncelle
            </button>
            <button type="button" onClick={() => setConfirmDel(true)} disabled={busy} title="Etsy'deki taslağı sil" className="h-7 cursor-pointer rounded border border-warn px-2 text-[11px] text-warn disabled:opacity-50">
              🗑
            </button>
          </div>
        )}
        {err && <span className="text-warn">{err}</span>}
      </div>
    );

  return (
    <div className="flex flex-col gap-1">
      {d.mockups.length > 0 && !running && (
        <label className="flex items-center gap-1 text-[10px] text-muted">
          Kapak:
          <select value={s?.cover ?? ""} onChange={(e) => setCover(e.target.value)} className="h-6 flex-1 rounded border border-line-strong bg-white text-[10px] text-ink">
            <option value="">Otomatik (kurala göre)</option>
            {d.mockups.map((m) => (
              <option key={m.name} value={m.name}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        type="button"
        onClick={send}
        disabled={busy || running}
        className="h-8 cursor-pointer rounded-md bg-[#f1641e] text-xs font-semibold text-white hover:bg-[#d4541a] disabled:opacity-60"
      >
        {running ? `⏳ ${s?.step || "Gönderiliyor"}…` : busy ? "…" : s?.status === "error" && !s.listingId ? "↻ Etsy'ye tekrar gönder" : "🟠 Etsy'ye taslak gönder"}
      </button>
      {s?.status === "error" && (
        <span className="text-[10px] text-warn">
          {s.error}
          {s.listingId ? ` · taslak #${s.listingId} açıldı, Etsy'de kontrol et` : ""}
        </span>
      )}
      {err && <span className="text-[10px] text-warn">{err}</span>}
    </div>
  );
}
