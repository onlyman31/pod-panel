"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Koyu tişört konturu: koyu parçaların etrafına ince krem çizgi. Sadece koyu tişört mockuplarında kullanılır. */
export function OutlineBox({ id, view }: { id: string; view: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [applied, setApplied] = useState(false);
  const [prev, setPrev] = useState<string | null>(null);
  const [cur, setCur] = useState<string | null>(null);
  const [thick, setThick] = useState("orta");

  const call = async (action: string, extra: Record<string, unknown> = {}) => {
    setErr("");
    setBusy(action);
    const r = await fetch("/api/designs/outline", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action, ...extra }) })
      .then((x) => x.json())
      .catch(() => null);
    setBusy("");
    if (!r?.ok) setErr(r?.error ?? "Bağlantı hatası, bir daha dene.");
    return r?.ok ? r : null;
  };

  const toggle = async () => {
    if (open) return setOpen(false);
    setOpen(true);
    const r = await call("status");
    if (r) {
      setApplied(!!r.applied);
      setCur(r.view ?? null);
    }
  };

  const make = async (t: string) => {
    setThick(t);
    const r = await call("make", { thick: t });
    if (r) setPrev(r.view);
  };

  const apply = async () => {
    const r = await call("apply");
    if (r) {
      setApplied(true);
      setCur(r.view ?? prev);
      setPrev(null);
      router.refresh();
    }
  };

  const remove = async () => {
    const r = await call("remove");
    if (r) {
      setApplied(false);
      setCur(null);
      router.refresh();
    }
  };

  const shirt = { background: "#4a4846" };
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-line bg-[#fafbfc] p-1.5">
      <button type="button" onClick={toggle} className="flex cursor-pointer items-center justify-between text-left text-[11px] font-semibold">
        <span>🖊 Koyu tişört kontürü {applied && <span className="ml-1 rounded bg-[#e6f4ea] px-1 text-[10px] text-[#1e7a3c]">✓ Uygulandı</span>}</span>
        <span className="text-muted">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <>
          <p className="text-[10px] leading-snug text-muted">
            Koyu parçaların etrafına ince krem çizgi ekler; renkler değişmez. Sadece Pepper, Espresso, Black gibi koyu tişört mockuplarında kullanılır, açık tişört aynı kalır.
          </p>
          <div className="flex items-center gap-1">
            {[
              ["ince", "İnce"],
              ["orta", "Orta"],
              ["kalin", "Kalın"],
            ].map(([k, t]) => (
              <button
                key={k}
                type="button"
                disabled={!!busy}
                onClick={() => make(k)}
                className={"h-7 flex-1 cursor-pointer rounded-md border text-[11px] font-semibold disabled:opacity-50 " + (prev && thick === k ? "border-ink bg-ink text-white" : "border-line-strong hover:border-ink")}
              >
                {busy === "make" && thick === k ? "Çiziliyor…" : t}
              </button>
            ))}
          </div>
          {(prev || cur) && (
            <div className="grid grid-cols-2 gap-1">
              <figure className="flex flex-col gap-0.5">
                <div className="aspect-[4/5] overflow-hidden rounded" style={shirt}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {view && <img src={view} alt="" className="h-full w-full object-contain" />}
                </div>
                <figcaption className="text-center text-[10px] text-muted">Önce</figcaption>
              </figure>
              <figure className="flex flex-col gap-0.5">
                <a href={prev ?? cur ?? undefined} target="_blank" rel="noreferrer" className="block aspect-[4/5] overflow-hidden rounded" style={shirt} title="Büyük aç">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={(prev ?? cur)!} alt="" className="h-full w-full object-contain" />
                </a>
                <figcaption className="text-center text-[10px] text-muted">{prev ? "Kontürlü (önizleme)" : "Kontürlü (uygulanan)"}</figcaption>
              </figure>
            </div>
          )}
          {prev && (
            <button type="button" disabled={!!busy} onClick={apply} className="h-7 cursor-pointer rounded-md bg-[#1e7a3c] text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50">
              {busy === "apply" ? "Uygulanıyor…" : "✓ Koyu tişörtlerde bunu kullan"}
            </button>
          )}
          {applied && !prev && (
            <button type="button" disabled={!!busy} onClick={remove} className="h-7 cursor-pointer rounded-md border border-line-strong text-[11px] hover:border-warn disabled:opacity-50">
              {busy === "remove" ? "Kaldırılıyor…" : "Kontürü kaldır"}
            </button>
          )}
          {applied && <p className="text-[10px] text-muted">Mevcut koyu tişört mockupları için &quot;Mockupları yeniden üret&quot;e bas.</p>}
          {err && <p className="text-[10px] text-warn">{err}</p>}
        </>
      )}
    </div>
  );
}
