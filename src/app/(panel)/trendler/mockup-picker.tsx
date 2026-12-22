"use client";

import { useEffect, useMemo, useState } from "react";
import { setDesignPlacement, setDesignSaved } from "../actions";

const PLACES: { id: string; label: string; hint: string }[] = [
  { id: "buyuk", label: "Büyük", hint: "Ön yüzün tamamı" },
  { id: "orta", label: "Minimalist", hint: "Göğüs ortası, daha küçük" },
  { id: "cep", label: "Cep", hint: "Sol göğüs (cep yeri)" },
];

type Area = { fill: boolean; corners: number[][] | null; rect: number[] | null; angle: number; print_scale: number };
type Tpl = { id: string; name: string; color: string; kind: string; url: string | null; area: Area };

const KIND_TR: Record<string, string> = { katli: "Katlı", manken: "Manken", model: "Modelli", duz: "Düz" };

function TplCard(props: {
  t: Tpl;
  src: string | null;
  state: "" | "wait" | "run" | "err";
  on: boolean;
  made: boolean;
  toggle: () => void;
  retry: () => void;
  zoom: (src: string, label: string, id: string) => void;
}) {
  const { t } = props;
  return (
    <button
      type="button"
      onClick={props.toggle}
      className={"flex cursor-pointer flex-col gap-1 rounded-lg border-2 p-1.5 text-left transition " + (props.on ? "border-accent bg-[#fff6f1]" : "border-line hover:border-line-strong")}
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-md bg-[#f2f3f5]">
        {props.src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={props.src}
            alt={t.name}
            loading="lazy"
            title="Büyütmek için tıkla"
            onClick={(e) => {
              e.stopPropagation();
              props.zoom(props.src!, `${t.color || t.name}${t.kind ? " · " + (KIND_TR[t.kind] ?? t.kind) : ""}`, t.id);
            }}
            className="absolute inset-0 h-full w-full cursor-zoom-in object-cover"
          />
        ) : (
          <>
            {t.url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={t.url} alt={t.name} loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-40 blur-[1px]" />
            )}
            <span className="absolute inset-x-2 top-1/2 -translate-y-1/2 rounded bg-white/90 px-2 py-1 text-center text-[11px] font-semibold">
              {props.state === "err" ? (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    props.retry();
                  }}
                  className="text-warn"
                >
                  Olmadı · tekrar dene
                </span>
              ) : props.state === "run" ? (
                "⏳ Hazırlanıyor…"
              ) : (
                "Sırada…"
              )}
            </span>
          </>
        )}
        <span className={"absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded border text-[11px] font-bold " + (props.on ? "border-accent bg-accent text-white" : "border-line-strong bg-white/90")}>
          {props.on ? "✓" : ""}
        </span>
        {props.made && <span className="absolute right-1.5 top-1.5 rounded bg-ok-bg px-1.5 py-0.5 text-[10px] font-semibold text-ok">üretildi</span>}
      </div>
      <span className="line-clamp-1 text-[11px] font-semibold">
        {t.color || t.name}
        {t.kind && <span className="font-normal text-muted"> · {KIND_TR[t.kind] ?? t.kind}</span>}
      </span>
    </button>
  );
}

export function MockupPicker(props: {
  id: string;
  view: string | null;
  productType: string;
  selected: string[] | null;
  placement?: string | null;
  made: { name: string; view: string | null }[];
  /** saklanmamış tasarım: önce önizleme, beğenirse "Sakla ve üret" */
  unsaved?: boolean;
  onClose: () => void;
  onStarted: () => void;
}) {
  const [tpls, setTpls] = useState<Tpl[] | null>(null);
  const [err, setErr] = useState("");
  const [prev, setPrev] = useState<Record<string, { src: string | null; state: "" | "wait" | "run" | "err" }>>({});
  const [tick, setTick] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [place, setPlace] = useState(props.placement ?? "buyuk");
  const [big, setBig] = useState<{ src: string; label: string; id: string } | null>(null);
  useEffect(() => {
    if (!big) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setBig(null);
      }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [big]);
  const pickPlace = async (p: string) => {
    if (p === place) return;
    setPlace(p);
    await setDesignPlacement(props.id, p);
    // önizlemeler yeni yerleşimle baştan
    setPrev({});
    setTick((x) => x + 1);
  };

  useEffect(() => {
    let dead = false;
    fetch(`/api/mockups/templates?product=${encodeURIComponent(props.productType)}`)
      .then((r) => r.json())
      .then((r: { ok?: boolean; templates?: Tpl[]; error?: string }) => {
        if (dead) return;
        if (!r?.ok) return setErr(r?.error ?? "Şablonlar alınamadı.");
        const list = r.templates ?? [];
        setTpls(list);
        const init = props.selected ? list.filter((t) => props.selected!.includes(t.id)) : list;
        setSel(new Set(init.map((t) => t.id)));
      })
      .catch(() => !dead && setErr("Şablonlar alınamadı."));
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const madeView = useMemo(() => new Map(props.made.filter((m) => m.view).map((m) => [m.name, m.view as string])), [props.made]);

  // Gerçek motor önizlemesi: üretilmiş mockup varsa o gösterilir; yoksa motor 3'er 3'er çalışır (saklanır, ikinci açılış anında)
  useEffect(() => {
    if (!tpls) return;
    let dead = false;
    const jobs = tpls.filter((t) => (tick > 0 || !madeView.has(t.name)) && !(prev[t.id]?.src));
    let k = 0;
    const worker = async () => {
      while (!dead && k < jobs.length) {
        const t = jobs[k++];
        setPrev((p) => ({ ...p, [t.id]: { src: null, state: "run" } }));
        const r = await fetch("/api/mockups/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ templateId: t.id, designId: props.id, cache: true, placement: place }) }).catch(() => null);
        if (dead) return;
        if (r && r.ok && (r.headers.get("content-type") ?? "").startsWith("image/")) {
          const u = URL.createObjectURL(await r.blob());
          setPrev((p) => ({ ...p, [t.id]: { src: u, state: "" } }));
        } else setPrev((p) => ({ ...p, [t.id]: { src: null, state: "err" } }));
      }
    };
    void Promise.all([worker(), worker(), worker(), worker(), worker()]);
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tpls, tick]);

  const shown = useMemo(() => {
    const s = q.trim().toLocaleLowerCase("tr");
    return (tpls ?? []).filter((t) => !s || `${t.name} ${t.color} ${KIND_TR[t.kind] ?? t.kind}`.toLocaleLowerCase("tr").includes(s));
  }, [tpls, q]);

  const toggle = (id: string) =>
    setSel((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const run = async () => {
    if (!sel.size) return setErr("En az bir mockup seç.");
    setBusy(true);
    setErr("");
    const ordered = (tpls ?? []).filter((t) => sel.has(t.id)).map((t) => t.id);
    if (props.unsaved) await setDesignSaved(props.id, true);
    const r = (await fetch("/api/designs/flow", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(props.unsaved ? { id: props.id, prep: true, mock: true, seo: true, tpls: ordered } : { id: props.id, mock: true, tpls: ordered }),
    })
      .then((x) => x.json())
      .catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!r?.ok) return setErr(r?.error ?? "Başlatılamadı, tekrar dene.");
    props.onStarted();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 pt-8" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center gap-3 border-b border-line px-5 py-3">
          <h2 className="font-display text-lg font-bold">Mockup seç</h2>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Renk ya da şablon ara…" className="h-9 w-60 rounded-md border border-line-strong px-3 text-sm" />
          <span className="text-xs text-muted">Görseller gerçek motor çıktısıdır; ilk açılışta hazırlanır, sonra anında gelir.</span>
          <button type="button" onClick={props.onClose} className="ml-auto cursor-pointer text-xl text-muted hover:text-ink" aria-label="Kapat">
            ✕
          </button>
        </div>
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-52 shrink-0 flex-col gap-3 border-r border-line p-4">
            <div className="aspect-[4/5] overflow-hidden rounded-md bg-[#f2f3f5]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {props.view && <img src={props.view} alt="tasarım" className="h-full w-full object-contain" />}
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold">Tasarımın yeri</span>
              {PLACES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void pickPlace(p.id)}
                  className={"cursor-pointer rounded-md border px-2 py-1.5 text-left text-xs " + (place === p.id ? "border-accent bg-[#fff6f1] font-semibold" : "border-line hover:border-line-strong")}
                >
                  {p.label}
                  <span className="block text-[10px] font-normal text-muted">{p.hint}</span>
                </button>
              ))}
            </div>
            <div className="flex items-baseline justify-between text-sm">
              <span>Seçili</span>
              <strong>
                {sel.size}
                <span className="font-normal text-muted"> / {tpls?.length ?? 0}</span>
              </strong>
            </div>
            <div className="flex gap-3 text-xs">
              <button type="button" className="cursor-pointer font-semibold text-accent" onClick={() => setSel(new Set([...sel, ...shown.map((t) => t.id)]))}>
                {q ? "Görünenleri seç" : "Tümünü seç"}
              </button>
              <button type="button" className="cursor-pointer text-muted hover:text-ink" onClick={() => setSel(new Set())}>
                Temizle
              </button>
            </div>
            <p className="text-[11px] leading-snug text-muted">Sadece seçtiklerin üretilir ve bu tasarım için hatırlanır; otomasyon da bu seçimi kullanır. Seçimden çıkardığın mockuplar silinir.</p>
          </aside>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {!tpls && !err && <p className="text-sm text-muted">Şablonlar yükleniyor…</p>}
            {tpls && !tpls.length && <p className="text-sm text-muted">Bu ürün için etkin şablon yok. Mockup şablonları sayfasından ekle.</p>}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {shown.map((t) => (
                <TplCard
                  key={t.id}
                  t={t}
                  src={(tick > 0 ? null : madeView.get(t.name)) ?? prev[t.id]?.src ?? null}
                  state={prev[t.id]?.state ?? "wait"}
                  on={sel.has(t.id)}
                  made={madeView.has(t.name)}
                  toggle={() => toggle(t.id)}
                  retry={() => setTick((x) => x + 1)}
                  zoom={(src, label, id) => setBig({ src, label, id })}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 border-t border-line px-5 py-3">
          <span className="text-xs text-muted">{tpls?.length ?? 0} şablon</span>
          {err && <span className="text-xs font-semibold text-warn">{err}</span>}
          <button type="button" onClick={props.onClose} className="ml-auto h-9 cursor-pointer rounded-md border border-line-strong px-4 text-sm hover:border-ink">
            Vazgeç
          </button>
          <button type="button" onClick={run} disabled={busy || !sel.size} className="h-9 cursor-pointer rounded-md bg-accent px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
            {busy ? "Başlatılıyor…" : props.unsaved ? `♡ Sakla ve ${sel.size} mockup üret` : `${sel.size} mockup üret`}
          </button>
        </div>
      </div>
      {big && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4" onClick={() => setBig(null)}>
          <div className="flex max-h-full flex-col gap-2 rounded-xl bg-white p-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 text-sm font-semibold">
              <span>{big.label}</span>
              <button type="button" onClick={() => setBig(null)} className="cursor-pointer rounded-md border border-line-strong px-2 py-0.5">
                ✕ Kapat
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={big.src} alt={big.label} className="max-h-[calc(100vh-160px)] w-auto rounded-lg object-contain" />
            <button
              type="button"
              onClick={() => toggle(big.id)}
              className={"h-10 cursor-pointer rounded-lg text-sm font-semibold " + (sel.has(big.id) ? "border border-line-strong bg-white" : "bg-accent text-white")}
            >
              {sel.has(big.id) ? "✓ Seçildi · seçimi kaldır" : "Bu mockupı seç"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
