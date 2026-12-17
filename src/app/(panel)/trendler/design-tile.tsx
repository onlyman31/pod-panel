"use client";

import { useState, useTransition } from "react";
import { deleteDesign, setDesignSaved } from "../actions";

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
};

const checker = {
  backgroundImage:
    "linear-gradient(45deg,#e9ebef 25%,transparent 25%),linear-gradient(-45deg,#e9ebef 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e9ebef 75%),linear-gradient(-45deg,transparent 75%,#e9ebef 75%)",
  backgroundSize: "16px 16px",
  backgroundPosition: "0 0,0 8px,8px -8px,-8px 0",
};

export function DesignTile({ d }: { d: DesignItem }) {
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [dark, setDark] = useState(false);
  const [big, setBig] = useState(false);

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
      {big && d.view && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6" onClick={() => setBig(false)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={d.view} alt={d.concept} className="max-h-full max-w-full rounded-lg" style={checker} />
        </div>
      )}
    </li>
  );
}
