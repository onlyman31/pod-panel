"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createBrowser } from "@/lib/supabase/browser";
import { deleteChart } from "./actions";

export type ChartItem = { name: string; path: string; view: string | null };

/** Her ilana mockuplardan sonra eklenen sabit görseller (beden tablosu, renk tablosu…) */
export function Charts({ uid, items }: { uid: string; items: ChartItem[] }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const router = useRouter();

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setMsg("Yükleniyor…");
    const sb = createBrowser();
    let n = items.length;
    try {
      for (const f of Array.from(files)) {
        if (f.size > 25 * 1024 * 1024) throw new Error(`${f.name} 25 MB'tan büyük.`);
        n++;
        const clean = f.name.replace(/[^A-Za-z0-9._-]+/g, "_");
        const path = `${uid}/charts/${String(n).padStart(2, "0")}-${clean}`;
        const up = await sb.storage.from("mockups").upload(path, f, { upsert: true, contentType: f.type || "image/jpeg" });
        if (up.error) throw new Error(`${f.name} yüklenemedi.`);
      }
      setMsg("Yüklendi ✓");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Yüklenemedi.");
    }
    setBusy(false);
  };

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold">📋 Sabit görseller (chartlar) · {items.length}</h2>
          <p className="text-xs text-muted">
            Beden tablosu, renk tablosu gibi her ilanda mockuplardan sonra gelen görseller. Bir kez yükle; SEO skorunda görsel sayısına eklenir. Sıra dosya adındaki numaraya göredir.
          </p>
        </div>
        <label className={"flex h-9 cursor-pointer items-center rounded-lg bg-ink px-3 text-sm font-semibold text-white " + (busy ? "opacity-50" : "")}>
          ➕ Chart yükle
          <input type="file" accept="image/*" multiple disabled={busy} className="hidden" onChange={(e) => upload(e.target.files)} />
        </label>
      </div>
      {msg && <p className="text-xs font-semibold text-muted">{msg}</p>}
      {items.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">
          {items.map((c) => (
            <li key={c.path} className="flex flex-col gap-1 rounded-lg border border-line p-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {c.view ? <img src={c.view} alt={c.name} className="aspect-square w-full rounded object-contain" /> : <div className="aspect-square rounded bg-[#eef0f3]" />}
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[10px] text-muted">{c.name}</span>
                <button
                  type="button"
                  title="Sil"
                  onClick={async () => {
                    await deleteChart(c.path);
                    router.refresh();
                  }}
                  className="cursor-pointer text-xs text-muted hover:text-warn"
                >
                  🗑
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
