"use client";

import { useEffect, useState } from "react";
import type { DesignItem } from "./design-tile";

/** Kuyruktaki kartta: Etsy'ye taslak gönder + kapak seçimi + durum */
export function EtsyBox({ d, onChange }: { d: DesignItem; onChange: () => void }) {
  const s = d.etsy ?? null;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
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

  if (s?.status === "done" && s.listingId)
    return (
      <div className="flex flex-col gap-1 rounded-md bg-[#fff3e8] px-2 py-1.5 text-[11px]">
        <a href={`https://www.etsy.com/your/shops/me/listing-editor/edit/${s.listingId}`} target="_blank" rel="noreferrer" className="font-bold text-[#c2410c] underline">
          🟠 Etsy&apos;de taslak ↗
        </a>
        {s.sku && <span className="text-muted">SKU: {s.sku}</span>}
        {s.section && <span className="text-muted">Bölüm: {s.section}</span>}
        {s.cover && <span className="text-muted">Kapak: {s.cover}</span>}
        {s.notes?.map((n) => (
          <span key={n} className="text-warn">
            ⚠ {n}
          </span>
        ))}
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
