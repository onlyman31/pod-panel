"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { setAutoPaused, setDesignStudio } from "../actions";
import type { DesignItem } from "./design-tile";

/** Trend tasarımını stüdyoya aktar */
export function StudioButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  if (done)
    return (
      <Link href="/studyo?sekme=tasarim" className="rounded-md bg-[#efe9ff] px-2 py-1.5 text-center text-[11px] font-semibold text-[#5b3cc4]">
        ✓ Stüdyoya aktarıldı →
      </Link>
    );
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => start(async () => {
        await setDesignStudio(id, true);
        setDone(true);
      })}
      className="h-8 cursor-pointer rounded-md border border-[#5b3cc4] text-xs font-semibold text-[#5b3cc4] hover:bg-[#efe9ff] disabled:opacity-50"
    >
      🎨 Tasarım Stüdyosu&apos;na aktar
    </button>
  );
}

const AUTO_TR: Record<string, string> = { running: "⏳ Otomasyon", done: "✓ Otomasyon bitti", waiting: "⏸ SEO bekliyor", error: "⚠ Otomasyon hatası" };

/** Otomasyon: aktif/pasif + son durum */
export function AutoBox({ d, onChange }: { d: DesignItem; onChange: () => void }) {
  const [pending, start] = useTransition();
  const a = d.auto;
  const running = a?.status === "running";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(onChange, 6000);
    return () => clearInterval(t);
  }, [running, onChange]);
  return (
    <div className="flex flex-col gap-1 rounded-md border border-line px-2 py-1.5">
      <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px] font-semibold">
        <span>{d.autoPaused ? "⏸ Otomasyon: Pasif" : "▶ Otomasyon: Aktif"}</span>
        <input
          type="checkbox"
          checked={!d.autoPaused}
          disabled={pending}
          onChange={(e) => start(async () => {
            await setAutoPaused(d.id, !e.target.checked);
            onChange();
          })}
          className="h-4 w-8 cursor-pointer accent-[#5b3cc4]"
          title="Pasif tasarıma otomasyon dokunmaz"
        />
      </label>
      {a?.status && (
        <span className={"text-[10px] " + (a.status === "error" ? "text-warn" : "text-muted")}>
          {AUTO_TR[a.status]}
          {a.step ? ` · ${a.step}` : ""}
          {a.error ? ` · ${a.error}` : ""}
          {a.note ? ` · ${a.note}` : ""}
        </span>
      )}
    </div>
  );
}

/** 🎬 Video üret / izle / sil (otomatik değil; sen istersen) */
export function VideoBox({ d, onChange }: { d: DesignItem; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const v = d.video;
  const make = async () => {
    setBusy(true);
    setErr(null);
    const r = await fetch("/api/designs/video", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: d.id }) })
      .then((x) => x.json())
      .catch(() => null);
    setBusy(false);
    if (!r?.ok) setErr(r?.error ?? "Video yapılamadı.");
    else setOpen(true);
    onChange();
  };
  const del = async () => {
    await fetch(`/api/designs/video?id=${d.id}`, { method: "DELETE" });
    setOpen(false);
    onChange();
  };
  return (
    <>
      <div className="flex gap-1">
        {v ? (
          <>
            <button type="button" onClick={() => setOpen(true)} className="h-8 flex-1 cursor-pointer rounded-md bg-[#1f2937] text-xs font-semibold text-white hover:bg-black">
              🎬 Video · {v.seconds} sn
            </button>
            <button type="button" onClick={make} disabled={busy} title="Videoyu yeniden üret" className="h-8 cursor-pointer rounded-md border border-line-strong px-2 text-xs hover:border-ink disabled:opacity-50">
              {busy ? "⏳" : "↻"}
            </button>
          </>
        ) : (
          <button type="button" onClick={make} disabled={busy} className="h-8 flex-1 cursor-pointer rounded-md border border-[#1f2937] text-xs font-semibold text-[#1f2937] hover:bg-[#f3f4f6] disabled:opacity-60">
            {busy ? "⏳ Video yapılıyor (~1 dk)…" : "🎬 Video üret"}
          </button>
        )}
      </div>
      {err && <span className="text-[10px] text-warn">{err}</span>}
      {open && v?.view && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setOpen(false)}>
          <div className="flex w-full max-w-lg flex-col gap-3 rounded-xl bg-white p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">Slayt video · {v.seconds} sn</h2>
              <button type="button" onClick={() => setOpen(false)} className="cursor-pointer text-xl">
                ✕
              </button>
            </div>
            <video src={v.view} controls autoPlay loop muted playsInline className="w-full rounded-lg bg-black" />
            <p className="text-xs text-muted">Beğendiysen bir şey yapma: Etsy&apos;ye taslak gönderirken video da eklenir. Beğenmediysen sil ya da yeniden üret.</p>
            <div className="flex gap-2">
              <button type="button" onClick={make} disabled={busy} className="h-9 flex-1 cursor-pointer rounded-lg border border-line-strong text-sm font-semibold hover:border-ink disabled:opacity-50">
                {busy ? "⏳ Yapılıyor…" : "↻ Yeniden üret"}
              </button>
              <button type="button" onClick={del} className="h-9 flex-1 cursor-pointer rounded-lg border border-warn text-sm font-semibold text-warn">
                🗑 Videoyu sil
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
