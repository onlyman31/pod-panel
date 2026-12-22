"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Tişört rengine göre düzeltme (elle, önizlemeli):
 *  - Kontür / Yazı Krem-Beyaz → KOYU tişört sürümü (Pepper, Espresso, Black…)
 *  - Yazı Siyah → AÇIK tişört sürümü (Ivory, White, Butter, Blossom, Chalky Mint)
 * İkisi birlikte kullanılabilir. Tasarımın kendisi ve figürlerin renkleri değişmez.
 */
export function OutlineBox({ id, view }: { id: string; view: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [applied, setApplied] = useState({ dark: false, light: false });
  const [cur, setCur] = useState<{ dark: string | null; light: string | null }>({ dark: null, light: null });
  const [prev, setPrev] = useState<string | null>(null);
  const [thick, setThick] = useState("yok");
  const [text, setText] = useState("yok");
  const side: "dark" | "light" = text === "siyah" ? "light" : "dark";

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
      setApplied({ dark: !!r.applied, light: !!r.appliedLight });
      setCur({ dark: r.view ?? null, light: r.viewLight ?? null });
    }
  };

  const make = async (t: string, x: string) => {
    // siyah yazı açık tişört içindir: kontür orada kullanılmaz
    const th = x === "siyah" ? "yok" : t;
    setThick(th);
    setText(x);
    setPrev(null);
    if (th === "yok" && x === "yok") return;
    const r = await call("make", { thick: th, text: x });
    if (r) setPrev(r.view);
  };

  const apply = async () => {
    const r = await call("apply", { side });
    if (r) {
      setApplied((a) => ({ ...a, [side]: true }));
      setCur((c) => ({ ...c, [side]: r.view ?? prev }));
      setPrev(null);
      router.refresh();
    }
  };

  const remove = async (s: "dark" | "light") => {
    const r = await call("remove", { side: s });
    if (r) {
      setApplied((a) => ({ ...a, [s]: false }));
      setCur((c) => ({ ...c, [s]: null }));
      router.refresh();
    }
  };

  const bg = side === "light" ? { background: "#efe9dc" } : { background: "#4a4846" };
  const shown = prev ?? cur[side];
  const row = (label: string, val: string, opts: string[][], pick: (k: string) => void) => (
    <div className="flex items-center gap-1">
      <span className="w-12 shrink-0 text-[10px] font-semibold text-muted">{label}</span>
      {opts.map(([k, t]) => (
        <button
          key={k}
          type="button"
          disabled={!!busy}
          onClick={() => pick(k)}
          className={"h-7 flex-1 cursor-pointer rounded-md border text-[11px] font-semibold disabled:opacity-40 " + (val === k ? "border-ink bg-ink text-white" : "border-line-strong hover:border-ink")}
        >
          {t}
        </button>
      ))}
    </div>
  );
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-line bg-[#fafbfc] p-1.5">
      <button type="button" onClick={toggle} className="flex cursor-pointer items-center justify-between text-left text-[11px] font-semibold">
        <span>
          🖊 Kontür ve yazı rengi
          {applied.dark && <span className="ml-1 rounded bg-[#e6f4ea] px-1 text-[10px] text-[#1e7a3c]">✓ koyu tişört</span>}
          {applied.light && <span className="ml-1 rounded bg-[#e6f4ea] px-1 text-[10px] text-[#1e7a3c]">✓ açık tişört</span>}
        </span>
        <span className="text-muted">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <>
          <p className="text-[10px] leading-snug text-muted">
            Kontür ve Krem/Beyaz yazı sadece koyu tişört mockuplarında (Pepper, Espresso, Black…) kullanılır. Siyah yazı sadece açık tişörtlerde (Ivory, White, Butter, Blossom, Chalky Mint) kullanılır: beyaz/açık yazıyı siyaha çevirir. İkisi birlikte uygulanabilir. Figürlerin renkleri değişmez.
          </p>
          {row("Kontür", thick, [["yok", "Yok"], ["ince", "İnce"], ["orta", "Orta"], ["kalin", "Kalın"]], (k) => make(k, text === "siyah" ? "yok" : text))}
          {row("Yazı", text, [["yok", "Aynı"], ["krem", "Krem"], ["beyaz", "Beyaz"], ["siyah", "Siyah"]], (k) => make(thick, k))}
          {busy === "make" && <p className="text-[10px] text-muted">Çiziliyor…</p>}
          {shown && (
            <div className="grid grid-cols-2 gap-1">
              <figure className="flex flex-col gap-0.5">
                <div className="aspect-[4/5] overflow-hidden rounded" style={bg}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {view && <img src={view} alt="" className="h-full w-full object-contain" />}
                </div>
                <figcaption className="text-center text-[10px] text-muted">Önce</figcaption>
              </figure>
              <figure className="flex flex-col gap-0.5">
                <a href={shown} target="_blank" rel="noreferrer" className="block aspect-[4/5] overflow-hidden rounded" style={bg} title="Büyük aç">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={shown} alt="" className="h-full w-full object-contain" />
                </a>
                <figcaption className="text-center text-[10px] text-muted">
                  {side === "light" ? "Açık tişört sürümü" : "Koyu tişört sürümü"} {prev ? "(önizleme)" : "(uygulanan)"}
                </figcaption>
              </figure>
            </div>
          )}
          {prev && (
            <button type="button" disabled={!!busy} onClick={apply} className="h-7 cursor-pointer rounded-md bg-[#1e7a3c] text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50">
              {busy === "apply" ? "Uygulanıyor…" : side === "light" ? "✓ Açık tişörtlerde bunu kullan" : "✓ Koyu tişörtlerde bunu kullan"}
            </button>
          )}
          {!prev && (applied.dark || applied.light) && (
            <div className="flex gap-1">
              {applied.dark && (
                <button type="button" disabled={!!busy} onClick={() => remove("dark")} className="h-7 flex-1 cursor-pointer rounded-md border border-line-strong text-[11px] hover:border-warn disabled:opacity-50">
                  Koyu tişört düzeltmesini kaldır
                </button>
              )}
              {applied.light && (
                <button type="button" disabled={!!busy} onClick={() => remove("light")} className="h-7 flex-1 cursor-pointer rounded-md border border-line-strong text-[11px] hover:border-warn disabled:opacity-50">
                  Açık tişört düzeltmesini kaldır
                </button>
              )}
            </div>
          )}
          {(applied.dark || applied.light) && <p className="text-[10px] text-muted">Önceden üretilmiş mockuplar için &quot;Mockupları yeniden üret&quot;e bas.</p>}
          {err && <p className="text-[10px] text-warn">{err}</p>}
        </>
      )}
    </div>
  );
}
