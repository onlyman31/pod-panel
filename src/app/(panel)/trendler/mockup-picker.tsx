"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { setDesignPlacement, setDesignSaved, setMockOverride } from "../actions";
import { nudgeQuad, placeQuad, placeStretch } from "@/lib/tpl-override";
import { Quick, type ApproveItem } from "../mockuplar/onay/approve-grid";
import { previewFetch } from "@/lib/engine-client";
import { loadTemplates } from "@/lib/templates-client";

const PLACES: { id: string; label: string; hint: string }[] = [
  { id: "buyuk", label: "Büyük", hint: "Ön yüzün tamamı" },
  { id: "orta", label: "Minimalist", hint: "Göğüs ortası, daha küçük" },
  { id: "cep", label: "Cep", hint: "Sol göğüs (cep yeri)" },
];

type Area = { fill: boolean; corners: number[][] | null; rect: number[] | null; angle: number; print_scale: number };
type TArea = { corners: number[][] | null; place_corners: Record<string, number[][]> | null; stretch: boolean; place_stretch: Record<string, boolean> | null };
type Tpl = { id: string; name: string; color: string; kind: string; url: string | null; area: Area; areas?: TArea[]; size?: number[] | null; lists?: string[] };
/** Baskı stilleri (MockupListing'deki gibi): DTG 1 standart, 2 lif dokusu, 3 tok/canlı, 4 yıkanmış, Vintage */
export const PRINT_MODES: [string, string, string][] = [
  ["dtg1", "DTG 1", "Standart su bazlı mat pamuk"],
  ["dtg2", "DTG 2", "Garment-dyed yüksek lif dokusu"],
  ["dtg3", "DTG 3", "Çift beyaz astarlı tok mat pamuk (canlı)"],
  ["dtg4", "DTG 4", "Yıkanmış hafif soluk mat pamuk"],
  ["vintage", "Vintage", "Eskitilmiş, yıkanmış retro baskı (çatlaklı)"],
];
type Ov = { quads: number[][][]; stretch: boolean[]; text?: string; opacity?: number; print?: string; strength?: number; outline?: string };

const KIND_TR: Record<string, string> = { katli: "Katlı", manken: "Manken", model: "Modelli", duz: "Düz" };

function TplCard(props: {
  t: Tpl;
  src: string | null;
  state: "" | "wait" | "run" | "err";
  on: boolean;
  made: boolean;
  custom?: boolean;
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
        {props.custom ? (
          <span className="absolute right-1.5 top-1.5 rounded bg-[#5b3cc4] px-1.5 py-0.5 text-[10px] font-semibold text-white" title="Bu tasarıma özel ayar (tek seferlik)">özel ayar</span>
        ) : (
          props.made && <span className="absolute right-1.5 top-1.5 rounded bg-ok-bg px-1.5 py-0.5 text-[10px] font-semibold text-ok">üretildi</span>
        )}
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
  const [all, setAll] = useState<Tpl[] | null>(null);
  // Şablon listesi: önce liste seçilir ("Tümü" de olabilir), sadece o listedekiler çizilir
  const [list, setList] = useState<string | null>(null);
  // Önizleme kendiliğinden başlamaz: liste seçilip "Önizle"ye basılınca çizilir
  const [started, setStarted] = useState(false);
  const [listTotals, setListTotals] = useState<Record<string, number>>({});
  const lists = useMemo(() => [...new Set([...(all ?? []).flatMap((t) => t.lists ?? []), ...Object.keys(listTotals)])].sort((a, b) => a.localeCompare(b, "tr")), [all, listTotals]);
  const tpls = useMemo(() => (all && started ? (list === null ? all : all.filter((t) => (t.lists ?? []).includes(list))) : null), [all, list, started]);
  const chooseList = (l: string | null) => {
    setList(l);
    setStarted(false);
    const members = l === null ? all ?? [] : (all ?? []).filter((t) => (t.lists ?? []).includes(l));
    // daha önce seçimi kaydedilmiş tasarımda o seçim korunur; yeni tasarımda seçilen listenin tamamı seçilir
    if (!props.selected?.length) setSel(new Set(members.map((t) => t.id)));
  };
  const [err, setErr] = useState("");
  const [prev, setPrev] = useState<Record<string, { src: string | null; state: "" | "wait" | "run" | "err" }>>({});
  const [tick, setTick] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [place, setPlace] = useState(props.placement ?? "buyuk");
  const [big, setBig] = useState<{ src: string; label: string; id: string } | null>(null);
  // tek tasarıma özel, tek seferlik şablon ayarı (şablon kütüphanesine yazılmaz; üretince silinir)
  const [ov, setOv] = useState<Record<string, Ov>>({});
  const ovRef = useRef<Record<string, Ov>>({});
  useEffect(() => {
    ovRef.current = ov;
  }, [ov]);
  // toplu stil (sadece bu tasarım, seçili mockupların hepsine; şablona yazılmaz)
  const [bulk, setBulk] = useState<{ print?: string; strength?: number; opacity?: number; text?: string; outline?: string }>({});
  const [bulkSt, setBulkSt] = useState(false);
  const [bulkOp, setBulkOp] = useState(false);
  const [ai, setAi] = useState(0);
  const [quickOn, setQuickOn] = useState(false);
  const [, setRendering] = useState(false);
  const [txtBusy, setTxtBusy] = useState("");
  const [tsize, setTsize] = useState<Record<string, number[]>>({});
  const renderTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const renderSeq = useRef(0);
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
    setOv({});
    setBulk({});
    await setDesignPlacement(props.id, p);
    // önizlemeler yeni yerleşimle baştan
    setPrev({});
    setTick((x) => x + 1);
  };

  useEffect(() => {
    let dead = false;
    loadTemplates(props.productType)
      .then((r) => {
        if (dead) return;
        if (!r?.ok) return setErr(r?.error ?? "Şablonlar alınamadı.");
        const got = (r.templates ?? []) as Tpl[];
        setAll(got);
        setListTotals(r.listTotals ?? {});
        const init = props.selected ? got.filter((t) => props.selected!.includes(t.id)) : got;
        setSel(new Set(init.map((t) => t.id)));
        // saklı liste eski olabilir (yeni liste yapıldıysa): arka planda tazele, sadece şablon/liste bilgisini güncelle
        loadTemplates(props.productType, true).then((f) => {
          if (dead || !f?.ok) return;
          setAll((f.templates ?? []) as Tpl[]);
          setListTotals(f.listTotals ?? {});
        });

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
        const o = ovRef.current[t.id];
        const r = await previewFetch({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o ? { templateId: t.id, designId: props.id, placement: place, override: { place, ...o } } : { templateId: t.id, designId: props.id, cache: true, placement: place }) }).catch(() => null);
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

  const baseOv = (t: Tpl): Ov | null => {
    const areas = (t.areas ?? []).length ? t.areas! : [{ corners: t.area.corners, place_corners: null, stretch: false, place_stretch: null }];
    const quads = areas.map((a) => placeQuad(a, place) ?? []);
    if (!quads.some((q) => q.length === 4)) return null;
    return { quads, stretch: areas.map((a) => placeStretch(a, place)) };
  };
  const renderReal = (id: string, o: Ov | null, delay: number) => {
    if (renderTimer.current) clearTimeout(renderTimer.current);
    // her yeni ayar eski (yoldaki) çizimi geçersiz kılar: eski sonuç gelip yeni ayarın üstüne yazmaz
    const seq = ++renderSeq.current;
    renderTimer.current = setTimeout(async () => {
      if (seq !== renderSeq.current) return;
      setRendering(true);
      const r = await previewFetch({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(o ? { templateId: id, designId: props.id, placement: place, override: { place, ...o } } : { templateId: id, designId: props.id, cache: true, placement: place }),
      }).catch(() => null);
      if (seq !== renderSeq.current) return;
      setRendering(false);
      if (r && r.ok && (r.headers.get("content-type") ?? "").startsWith("image/")) {
        const u = URL.createObjectURL(await r.blob());
        setPrev((p) => ({ ...p, [id]: { src: u, state: "" } }));
        setBig((b) => (b && b.id === id ? { ...b, src: u } : b));
        setQuickOn(false);
      }
    }, delay);
  };
  const nudge = (op: string) => {
    if (!big) return;
    const t = (tpls ?? []).find((x) => x.id === big.id);
    if (!t) return;
    const cur = ov[t.id] ?? baseOv(t);
    if (!cur) return;
    const q = cur.quads[ai];
    if (!q || q.length !== 4) return;
    const n: Ov = { ...cur, quads: cur.quads.map((x, i) => (i === ai && op !== "oran" ? nudgeQuad(x, op) : x)), stretch: cur.stretch.map((x, i) => (i === ai && (op.startsWith("gen_") || op.startsWith("dar_")) ? true : op === "oran" && i === ai ? false : x)) };
    setOv((p) => ({ ...p, [t.id]: n }));
    // anlık önizleme (tarayıcıda); durunca gerçek motor sessizce çizip yerine koyar (bekleme yazısı yok)
    setQuickOn(true);
    renderReal(t.id, n, 1200);
  };
  // bu mockupta yazı rengi (krem / beyaz / siyah): yazısı boyanmış kopya hazırlanır, sadece bu mockupta kullanılır
  const pickVariant = async (text: string | undefined, outline: string | undefined, busy: string) => {
    if (!big) return;
    const t = (tpls ?? []).find((x) => x.id === big.id);
    if (!t) return;
    const cur = ov[t.id] ?? baseOv(t);
    if (!cur) return;
    setErr("");
    if (text || outline) {
      setTxtBusy(busy);
      const r = await fetch("/api/designs/outline", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: props.id, action: "variant", text, outline }) })
        .then((x) => x.json())
        .catch(() => null);
      setTxtBusy("");
      if (!r?.ok) return setErr(r?.error ?? "Hazırlanamadı.");
    }
    const n: Ov = { ...cur, text, outline };
    setOv((p) => ({ ...p, [t.id]: n }));
    renderReal(t.id, n, 0);
  };
  const pickText = (k: string) => {
    const cur = big ? ov[big.id] : undefined;
    return pickVariant(k === "yok" ? undefined : k, cur?.outline, k);
  };
  // bu mockupta kontür: tasarımın koyu parçalarının dışına krem çizgi (koyu tişörtte okunsun)
  const pickOutline = (k: string) => {
    const cur = big ? ov[big.id] : undefined;
    return pickVariant(cur?.text, k === "yok" ? undefined : k, "o-" + k);
  };
  // bu mockupta opaklık: düğmeyle çubuk açılır, çekince yeniden çizilir (null = şablon ayarı)
  const [opOpen, setOpOpen] = useState(false);
  const pickOpacity = (v: number | null) => {
    if (!big) return;
    const t = (tpls ?? []).find((x) => x.id === big.id);
    if (!t) return;
    const cur = ov[t.id] ?? baseOv(t);
    if (!cur) return;
    const n: Ov = { ...cur, opacity: v ?? undefined };
    setOv((p) => ({ ...p, [t.id]: n }));
    setQuickOn(true);
    renderReal(t.id, n, 1200);
  };
  // baskı stilinin gücü (Vintage / DTG 2-4): düğmeyle çubuk açılır; 1 = normal, null = normal
  const [stOpen, setStOpen] = useState(false);
  const pickStrength = (v: number | null) => {
    if (!big) return;
    const t = (tpls ?? []).find((x) => x.id === big.id);
    if (!t) return;
    const cur = ov[t.id] ?? baseOv(t);
    if (!cur) return;
    const n: Ov = { ...cur, strength: v == null || Math.abs(v - 1) < 0.005 ? undefined : v };
    setOv((p) => ({ ...p, [t.id]: n }));
    setQuickOn(true);
    renderReal(t.id, n, 1200);
  };
  // bu mockupta baskı görünümü: normal ya da vintage (eskitilmiş, yıkanmış)
  const pickPrint = (mode: string) => {
    if (!big) return;
    const t = (tpls ?? []).find((x) => x.id === big.id);
    if (!t) return;
    const cur = ov[t.id] ?? baseOv(t);
    if (!cur) return;
    const n: Ov = { ...cur, print: mode === "dtg1" ? undefined : mode };
    setOv((p) => ({ ...p, [t.id]: n }));
    setQuickOn(true);
    renderReal(t.id, n, 1200);
  };
  const applyBulk = async (patch: { print?: string | null; strength?: number | null; opacity?: number | null; text?: string | null; outline?: string | null }) => {
    const nb = { ...bulk };
    for (const [k, v] of Object.entries(patch)) (nb as Record<string, unknown>)[k] = v == null ? undefined : v;
    setErr("");
    if (("text" in patch || "outline" in patch) && (nb.text || nb.outline)) {
      setTxtBusy("bulk");
      const r = await fetch("/api/designs/outline", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: props.id, action: "variant", text: nb.text, outline: nb.outline }) })
        .then((x) => x.json())
        .catch(() => null);
      setTxtBusy("");
      if (!r?.ok) return setErr(r?.error ?? "Hazırlanamadı.");
    }
    setBulk(nb);
    const next = { ...ovRef.current };
    const ids = [...sel];
    for (const id of ids) {
      const t = (tpls ?? []).find((x) => x.id === id);
      const base = next[id] ?? (t ? baseOv(t) : null);
      if (!base) continue;
      const o: Ov = { ...base };
      for (const [k, v] of Object.entries(patch)) (o as Record<string, unknown>)[k] = v == null || (k === "print" && v === "dtg1") ? undefined : v;
      next[id] = o;
    }
    ovRef.current = next;
    setOv(next);
    setPrev((p) => {
      const n = { ...p };
      for (const id of ids) delete n[id];
      return n;
    });
    setTick((x) => x + 1);
  };
  const resetOv = () => {
    if (!big) return;
    const id = big.id;
    setOv((p) => {
      const n = { ...p };
      delete n[id];
      return n;
    });
    setQuickOn(false);
    renderReal(id, null, 0);
  };
  const bigT = big ? (tpls ?? []).find((x) => x.id === big.id) ?? null : null;
  useEffect(() => {
    const u = bigT?.url;
    if (!u || !bigT || bigT.size || tsize[bigT.id]) return;
    const im = new Image();
    im.onload = () => setTsize((p) => ({ ...p, [bigT.id]: [im.naturalWidth, im.naturalHeight] }));
    im.src = u;
  }, [bigT, tsize]);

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
    const ordered = (all ?? []).filter((t) => sel.has(t.id)).map((t) => t.id);
    if (props.unsaved) await setDesignSaved(props.id, true);
    // bu tasarıma özel ayarlar: sadece bu üretimde kullanılır, sonra kendiliğinden silinir
    await setMockOverride(props.id, Object.fromEntries(Object.entries(ov).filter(([k]) => sel.has(k)).map(([k, v]) => [k, { place, ...v }])));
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
            {all && (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold">Şablon listesi</span>
                {[null, ...lists].map((l) => (
                  <button
                    key={l ?? "__all"}
                    type="button"
                    onClick={() => chooseList(l)}
                    className={"cursor-pointer rounded-md border px-2 py-1.5 text-left text-xs " + (list === l ? "border-[#2f6fdb] bg-[#eef4ff] font-semibold" : "border-line hover:border-line-strong")}
                  >
                    {l ?? "Tümü"} <span className="text-muted">({l === null ? all?.length ?? 0 : (all ?? []).filter((t) => (t.lists ?? []).includes(l)).length})</span>
                    {l !== null && (listTotals[l] ?? 0) > (all ?? []).filter((t) => (t.lists ?? []).includes(l)).length && (
                      <span className="block text-[10px] font-normal text-[#a16207]">{(listTotals[l] ?? 0) - (all ?? []).filter((t) => (t.lists ?? []).includes(l)).length} şablon henüz onaylı değil</span>
                    )}
                  </button>
                ))}
                {lists.length === 0 && <span className="text-[10px] leading-snug text-muted">Liste yok. Mockup şablonları sayfasında şablonları seçip liste yapabilirsin.</span>}
                <button
                  type="button"
                  onClick={() => {
                    if (started) setTick((x) => x + 1);
                    else setStarted(true);
                  }}
                  className="mt-1 h-9 cursor-pointer rounded-md bg-[#2f6fdb] text-sm font-semibold text-white hover:bg-[#2459b8]"
                >
                  {started ? "↻ Önizlemeyi yenile" : "▶ Önizle"}
                </button>
              </div>
            )}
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
            {started && (
              <div className="flex flex-col gap-2 rounded-lg border border-line bg-[#fafafa] p-2">
                <span className="text-xs font-semibold">Toplu ayar <span className="font-normal text-muted">· seçili {sel.size} mockup, sadece bu tasarım</span></span>
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">Baskı</span>
                  <div className="flex flex-wrap gap-1">
                    {PRINT_MODES.map(([v, t, d]) => (
                      <button key={v} type="button" title={d} disabled={!sel.size} onClick={() => void applyBulk({ print: v })} className={"h-7 cursor-pointer rounded-md border px-1.5 text-[11px] font-semibold disabled:opacity-50 " + ((bulk.print ?? "dtg1") === v ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-line-strong")}>
                        {t}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(bulk.print ?? "dtg1") !== "dtg1" && (
                      <button type="button" disabled={!sel.size} onClick={() => setBulkSt((x) => !x)} className={"h-7 cursor-pointer rounded-md border px-1.5 text-[11px] font-semibold disabled:opacity-50 " + (bulkSt || bulk.strength != null ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-line-strong")}>
                        Etki{bulk.strength != null ? ` %${Math.round(bulk.strength * 100)}` : ""}
                      </button>
                    )}
                    <button type="button" disabled={!sel.size} onClick={() => setBulkOp((x) => !x)} className={"h-7 cursor-pointer rounded-md border px-1.5 text-[11px] font-semibold disabled:opacity-50 " + (bulkOp || bulk.opacity != null ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-line-strong")}>
                      Opaklık{bulk.opacity != null ? ` %${Math.round(bulk.opacity * 100)}` : ""}
                    </button>
                  </div>
                  {bulkSt && (bulk.print ?? "dtg1") !== "dtg1" && (
                    <label className="flex items-center gap-1.5 text-[11px]">
                      <input type="range" min={10} max={150} step={5} defaultValue={Math.round((bulk.strength ?? 1) * 100)} onMouseUp={(e) => void applyBulk({ strength: Number((e.target as HTMLInputElement).value) / 100 })} onTouchEnd={(e) => void applyBulk({ strength: Number((e.target as HTMLInputElement).value) / 100 })} onKeyUp={(e) => void applyBulk({ strength: Number((e.target as HTMLInputElement).value) / 100 })} className="min-w-0 flex-1 cursor-pointer accent-[#1f2937]" aria-label="Toplu stil etkisi" />
                      <span className="w-9 text-right tabular-nums">%{Math.round((bulk.strength ?? 1) * 100)}</span>
                    </label>
                  )}
                  {bulkOp && (
                    <label className="flex items-center gap-1.5 text-[11px]">
                      <input type="range" min={40} max={100} step={5} defaultValue={Math.round((bulk.opacity ?? 0.95) * 100)} onMouseUp={(e) => void applyBulk({ opacity: Number((e.target as HTMLInputElement).value) / 100 })} onTouchEnd={(e) => void applyBulk({ opacity: Number((e.target as HTMLInputElement).value) / 100 })} onKeyUp={(e) => void applyBulk({ opacity: Number((e.target as HTMLInputElement).value) / 100 })} className="min-w-0 flex-1 cursor-pointer accent-[#1f2937]" aria-label="Toplu opaklık" />
                      <span className="w-9 text-right tabular-nums">%{Math.round((bulk.opacity ?? 0.95) * 100)}</span>
                    </label>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">Yazı rengi</span>
                  <div className="flex flex-wrap gap-1">
                    {[["yok", "Aynı"], ["krem", "Krem"], ["beyaz", "Beyaz"], ["siyah", "Siyah"]].map(([k, t]) => (
                      <button key={"bt" + k} type="button" disabled={!sel.size || !!txtBusy} onClick={() => void applyBulk({ text: k === "yok" ? null : k })} className={"h-7 cursor-pointer rounded-md border px-1.5 text-[11px] font-semibold disabled:opacity-50 " + ((bulk.text ?? "yok") === k ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-line-strong")}>
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">Kontür</span>
                  <div className="flex flex-wrap gap-1">
                    {[["yok", "Yok"], ["ince", "İnce"], ["orta", "Orta"], ["kalin", "Kalın"]].map(([k, t]) => (
                      <button key={"bo" + k} type="button" disabled={!sel.size || !!txtBusy} onClick={() => void applyBulk({ outline: k === "yok" ? null : k })} className={"h-7 cursor-pointer rounded-md border px-1.5 text-[11px] font-semibold disabled:opacity-50 " + ((bulk.outline ?? "yok") === k ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-line-strong")}>
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
                {txtBusy === "bulk" && <span className="text-[11px] text-muted">Hazırlanıyor…</span>}
              </div>
            )}
            <div className="flex items-baseline justify-between text-sm">
              <span>Seçili</span>
              <strong>
                {sel.size}
                <span className="font-normal text-muted"> / {all?.length ?? 0}</span>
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
            {!all && !err && <p className="text-sm text-muted">Şablonlar yükleniyor…</p>}
            {all && !started && (
              <div className="flex flex-col items-center gap-4 py-10">
                <p className="text-sm font-semibold">Önce şablon listesini seç, sonra “Önizle”ye bas.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {[null, ...lists].map((l) => (
                    <button
                      key={l ?? "__all"}
                      type="button"
                      onClick={() => chooseList(l)}
                      className={"h-11 cursor-pointer rounded-xl border px-5 text-sm font-semibold " + (list === l ? "border-[#2f6fdb] bg-[#eef4ff]" : "border-line-strong bg-white hover:border-[#2f6fdb]")}
                    >
                      {list === l ? "✓ " : ""}
                      {l ?? "Tümü"} <span className="font-normal text-muted">({l === null ? all.length : all.filter((t) => (t.lists ?? []).includes(l)).length})</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (started) setTick((x) => x + 1);
                    else setStarted(true);
                  }}
                  className="h-11 cursor-pointer rounded-xl bg-[#2f6fdb] px-8 text-sm font-semibold text-white hover:bg-[#2459b8]"
                >
                  ▶ Önizle ({list === null ? all.length : all.filter((t) => (t.lists ?? []).includes(list)).length} şablon)
                </button>
              </div>
            )}
            {tpls && !tpls.length && <p className="text-sm text-muted">Bu ürün için etkin şablon yok. Mockup şablonları sayfasından ekle.</p>}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {shown.map((t) => (
                <TplCard
                  key={t.id}
                  t={t}
                  src={(tick > 0 || ov[t.id] ? null : madeView.get(t.name)) ?? prev[t.id]?.src ?? null}
                  state={prev[t.id]?.state ?? "wait"}
                  on={sel.has(t.id)}
                  made={madeView.has(t.name)}
                  custom={!!ov[t.id]}
                  toggle={() => toggle(t.id)}
                  retry={() => setTick((x) => x + 1)}
                  zoom={(src, label, id) => {
                    setAi(0);
                    setQuickOn(false);
                    setBig({ src, label, id });
                  }}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 border-t border-line px-5 py-3">
          <span className="text-xs text-muted">{tpls ? `${tpls.length} şablon gösteriliyor` : ""}</span>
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
            <div className="relative self-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={big.src} alt={big.label} className="max-h-[calc(100vh-300px)] w-auto rounded-lg object-contain" />
              {quickOn && bigT && ov[bigT.id] && (bigT.size ?? tsize[bigT.id]) && props.view && (
                <div className="absolute inset-0 overflow-hidden rounded-lg">
                  <Quick
                    it={{ id: bigT.id, name: bigT.name, color: bigT.color, kind: bigT.kind, approved: true, thumb: bigT.url, size: (bigT.size ?? tsize[bigT.id])!, corners: null, placeCorners: {}, areas: [], approvedPlaces: {} } as ApproveItem}
                    quads={ov[bigT.id].quads.filter((q) => q.length === 4)}
                    ds={{ light: props.view, dark: props.view }}
                    place={place}
                    active={ai}
                    stretch={ov[bigT.id].stretch}
                    look={{ print: ov[bigT.id].print, opacity: ov[bigT.id].opacity, strength: ov[bigT.id].strength }}
                  />
                </div>
              )}
            </div>
            {bigT && baseOv(bigT) && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-[#fafbfc] p-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="mr-1 font-semibold">Sadece bu tasarım için ayarla</span>
                  {(ov[bigT.id] ?? baseOv(bigT))!.quads.length > 1 &&
                    (ov[bigT.id] ?? baseOv(bigT))!.quads.map((_, i) => (
                      <button key={i} type="button" onClick={() => setAi(i)} className={"h-7 cursor-pointer rounded-md border px-2 font-semibold " + (i === ai ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}>
                        Alan {i + 1}
                      </button>
                    ))}
                  <span className="ml-auto text-muted">Şablon kütüphanesi değişmez; mockuplar üretilince bu ayar silinir.</span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {[
                    ["buyut", "Büyüt"],
                    ["kucult", "Küçült"],
                    ["yukari", "↑"],
                    ["asagi", "↓"],
                    ["sola", "←"],
                    ["saga", "→"],
                    ["sol_don", "↺"],
                    ["sag_don", "↻"],
                  ].map(([k, t]) => (
                    <button key={k} type="button" onClick={() => nudge(k)} className="h-8 min-w-8 cursor-pointer rounded-md border border-line-strong bg-white px-2 text-xs font-semibold hover:border-ink">
                      {t}
                    </button>
                  ))}
                  <span className="ml-2 text-muted">Genişlet:</span>
                  {[
                    ["gen_sol", "⇤ Sol"],
                    ["gen_sag", "Sağ ⇥"],
                    ["gen_ust", "⤒ Üst"],
                    ["gen_alt", "⤓ Alt"],
                  ].map(([k, t]) => (
                    <button key={k} type="button" onClick={() => nudge(k)} className="h-8 cursor-pointer rounded-md border border-line-strong bg-white px-2 text-xs font-semibold hover:border-ink">
                      {t}
                    </button>
                  ))}
                  <span className="ml-2 text-muted">Daralt:</span>
                  {[
                    ["dar_sol", "Sol ⇥"],
                    ["dar_sag", "⇤ Sağ"],
                    ["dar_ust", "⤓ Üst"],
                    ["dar_alt", "⤒ Alt"],
                  ].map(([k, t]) => (
                    <button key={k} type="button" onClick={() => nudge(k)} className="h-8 cursor-pointer rounded-md border border-line-strong bg-white px-2 text-xs font-semibold hover:border-ink">
                      {t}
                    </button>
                  ))}
                  {ov[bigT.id]?.stretch[ai] && (
                    <button type="button" onClick={() => nudge("oran")} className="h-8 cursor-pointer rounded-md border border-line-strong bg-white px-2 text-xs font-semibold hover:border-ink">
                      Oranı koru
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <span className="mr-1 text-muted">Yazı rengi (sadece bu mockup):</span>
                  {[
                    ["yok", "Aynı"],
                    ["krem", "Krem"],
                    ["beyaz", "Beyaz"],
                    ["siyah", "Siyah"],
                  ].map(([k, t]) => (
                    <button
                      key={k}
                      type="button"
                      disabled={!!txtBusy}
                      onClick={() => void pickText(k)}
                      className={"h-8 cursor-pointer rounded-md border px-2 text-xs font-semibold disabled:opacity-50 " + ((ov[bigT.id]?.text ?? "yok") === k ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}
                    >
                      {txtBusy === k ? "Hazırlanıyor…" : t}
                    </button>
                  ))}
                  <span className="ml-2 mr-1 text-muted">Kontür:</span>
                  {[
                    ["yok", "Yok"],
                    ["ince", "İnce"],
                    ["orta", "Orta"],
                    ["kalin", "Kalın"],
                  ].map(([k, t]) => (
                    <button
                      key={"o" + k}
                      type="button"
                      disabled={!!txtBusy}
                      title="Tasarımın koyu parçalarının dışına krem kontür (sadece bu mockup)"
                      onClick={() => void pickOutline(k)}
                      className={"h-8 cursor-pointer rounded-md border px-2 text-xs font-semibold disabled:opacity-50 " + ((ov[bigT.id]?.outline ?? "yok") === k ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}
                    >
                      {txtBusy === "o-" + k ? "Hazırlanıyor…" : t}
                    </button>
                  ))}
                  <span className="ml-2 mr-1 text-muted">Baskı:</span>
                  {PRINT_MODES.map(([v, t, d]) => (
                    <button
                      key={v}
                      type="button"
                      title={d}
                      onClick={() => pickPrint(v)}
                      className={"h-8 cursor-pointer rounded-md border px-2 text-xs font-semibold " + ((ov[bigT.id]?.print ?? "dtg1") === v ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}
                    >
                      {t}
                    </button>
                  ))}
                  {(ov[bigT.id]?.print ?? "dtg1") !== "dtg1" && (
                    <button
                      type="button"
                      onClick={() => setStOpen((x) => !x)}
                      title="Seçili baskı stilinin etkisini azalt / artır"
                      className={"ml-2 h-8 cursor-pointer rounded-md border px-2 text-xs font-semibold " + (stOpen || ov[bigT.id]?.strength != null ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}
                    >
                      Etki{ov[bigT.id]?.strength != null ? ` %${Math.round(ov[bigT.id]!.strength! * 100)}` : ""}
                    </button>
                  )}
                  {stOpen && (ov[bigT.id]?.print ?? "dtg1") !== "dtg1" && (
                    <span className="flex items-center gap-2 rounded-md border border-line-strong bg-white px-2 py-1">
                      <input type="range" min={10} max={150} step={5} value={Math.round((ov[bigT.id]?.strength ?? 1) * 100)} onChange={(e) => pickStrength(Number(e.target.value) / 100)} className="w-40 cursor-pointer accent-[#1f2937]" aria-label="Stil etkisi" />
                      <span className="w-10 text-right tabular-nums">%{Math.round((ov[bigT.id]?.strength ?? 1) * 100)}</span>
                      {ov[bigT.id]?.strength != null && (
                        <button type="button" onClick={() => pickStrength(null)} className="cursor-pointer text-muted hover:text-ink" title="Normal etkiye dön">
                          ↺
                        </button>
                      )}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setOpOpen((x) => !x)}
                    className={"ml-2 h-8 cursor-pointer rounded-md border px-2 text-xs font-semibold " + (opOpen || ov[bigT.id]?.opacity != null ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}
                  >
                    Opaklık{ov[bigT.id]?.opacity != null ? ` %${Math.round(ov[bigT.id]!.opacity! * 100)}` : ""}
                  </button>
                  {opOpen && (
                    <span className="flex items-center gap-2 rounded-md border border-line-strong bg-white px-2 py-1">
                      <input type="range" min={40} max={100} step={1} value={Math.round((ov[bigT.id]?.opacity ?? 0.94) * 100)} onChange={(e) => pickOpacity(Number(e.target.value) / 100)} className="w-40 cursor-pointer accent-[#1f2937]" aria-label="Opaklık" />
                      <span className="w-9 text-right tabular-nums">%{Math.round((ov[bigT.id]?.opacity ?? 0.94) * 100)}</span>
                      {ov[bigT.id]?.opacity != null && (
                        <button type="button" onClick={() => pickOpacity(null)} className="cursor-pointer text-muted hover:text-ink" title="Şablon ayarına dön">
                          ↺
                        </button>
                      )}
                    </span>
                  )}
                  {err && <span className="text-xs font-semibold text-warn">{err}</span>}
                  {ov[bigT.id] && (
                    <button type="button" onClick={resetOv} className="ml-auto h-8 cursor-pointer rounded-md border border-line-strong bg-white px-2 text-xs hover:border-warn">
                      ↺ Şablon ayarına dön
                    </button>
                  )}
                </div>
              </div>
            )}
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
