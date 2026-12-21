"use client";

import { useEffect, useMemo, useState } from "react";

type Area = { fill: boolean; corners: number[][] | null; rect: number[] | null; angle: number; print_scale: number };
type Tpl = { id: string; name: string; color: string; kind: string; url: string | null; area: Area };
type Img = { url: string; w: number; h: number };

const KIND_TR: Record<string, string> = { katli: "Katlı", manken: "Manken", model: "Modelli", duz: "Düz" };

function lerpQuad(c: number[][], u: number, v: number) {
  const [tl, tr, br, bl] = c;
  const top = [tl[0] + (tr[0] - tl[0]) * u, tl[1] + (tr[1] - tl[1]) * u];
  const bot = [bl[0] + (br[0] - bl[0]) * u, bl[1] + (br[1] - bl[1]) * u];
  return [top[0] + (bot[0] - top[0]) * v, top[1] + (bot[1] - top[1]) * v];
}

/** Motorla aynı kural: yeni çerçevede genişlik = çerçeve genişliği, boy tasarıma göre; eski ayarda kutuya sığdır, üstten */
function placeQuad(a: Area, img: Img): number[][] | null {
  if (a.fill && a.corners) {
    const [tl, tr, br, bl] = a.corners;
    const fw = (Math.hypot(tr[0] - tl[0], tr[1] - tl[1]) + Math.hypot(br[0] - bl[0], br[1] - bl[1])) / 2;
    const fh = (Math.hypot(bl[0] - tl[0], bl[1] - tl[1]) + Math.hypot(br[0] - tr[0], br[1] - tr[1])) / 2;
    const v1 = (img.h * fw) / img.w / fh;
    return [lerpQuad(a.corners, 0, 0), lerpQuad(a.corners, 1, 0), lerpQuad(a.corners, 1, v1), lerpQuad(a.corners, 0, v1)];
  }
  if (!a.rect) return null;
  const [x0, y0, x1, y1] = a.rect;
  let w = (x1 - x0) * (a.print_scale || 1);
  let h = (w * img.h) / img.w;
  if (h > y1 - y0) {
    h = y1 - y0;
    w = (h * img.w) / img.h;
  }
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const r = ((a.angle || 0) * Math.PI) / 180;
  return [
    [cx - w / 2, y0],
    [cx + w / 2, y0],
    [cx + w / 2, y0 + h],
    [cx - w / 2, y0 + h],
  ].map(([x, y]) => [cx + (x - cx) * Math.cos(r) - (y - cy) * Math.sin(r), cy + (x - cx) * Math.sin(r) + (y - cy) * Math.cos(r)]);
}

function TplCard(props: { t: Tpl; img: Img | null; on: boolean; made: boolean; toggle: () => void }) {
  const { t, img } = props;
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const q = img ? placeQuad(t.area, img) : null;
  return (
    <button
      type="button"
      onClick={props.toggle}
      className={"flex cursor-pointer flex-col gap-1 rounded-lg border-2 p-1.5 text-left transition " + (props.on ? "border-accent bg-[#fff6f1]" : "border-line hover:border-line-strong")}
    >
      <div className="relative aspect-square w-full overflow-hidden rounded-md bg-[#f2f3f5]">
        {t.url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={t.url} alt={t.name} loading="lazy" className="absolute inset-0 h-full w-full object-cover" onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
        )}
        {nat && img && q && (
          <svg viewBox={`0 0 ${nat.w} ${nat.h}`} preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 h-full w-full">
            <image
              href={img.url}
              x={0}
              y={0}
              width={img.w}
              height={img.h}
              preserveAspectRatio="none"
              transform={`matrix(${(q[1][0] - q[0][0]) / img.w} ${(q[1][1] - q[0][1]) / img.w} ${(q[3][0] - q[0][0]) / img.h} ${(q[3][1] - q[0][1]) / img.h} ${q[0][0]} ${q[0][1]})`}
            />
          </svg>
        )}
        <span className={"absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded border text-[11px] font-bold " + (props.on ? "border-accent bg-accent text-white" : "border-line-strong bg-white/90")}>
          {props.on ? "✓" : ""}
        </span>
        {props.made && <span className="absolute right-1.5 top-1.5 rounded bg-ok-bg px-1.5 py-0.5 text-[10px] font-semibold text-ok">üretildi</span>}
        {!t.area.fill && <span className="absolute bottom-1.5 left-1.5 rounded bg-white/90 px-1.5 py-0.5 text-[9px] text-muted" title="Baskı alanı eski ayarla kayıtlı; önizleme yaklaşık">eski ayar</span>}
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
  made: string[];
  onClose: () => void;
  onStarted: () => void;
}) {
  const [tpls, setTpls] = useState<Tpl[] | null>(null);
  const [err, setErr] = useState("");
  const [img, setImg] = useState<Img | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);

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

  // Tasarımın boş (şeffaf) kenarları kırpılır: motor da kırpılmış tasarımı yerleştirir
  useEffect(() => {
    if (!props.view) return;
    let dead = false;
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => {
      if (dead) return;
      try {
        const S = 400 / Math.max(im.naturalWidth, im.naturalHeight);
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(im.naturalWidth * S));
        c.height = Math.max(1, Math.round(im.naturalHeight * S));
        const x = c.getContext("2d")!;
        x.drawImage(im, 0, 0, c.width, c.height);
        const px = x.getImageData(0, 0, c.width, c.height).data;
        let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
        for (let y = 0; y < c.height; y++)
          for (let xx = 0; xx < c.width; xx++)
            if (px[(y * c.width + xx) * 4 + 3] > 8) {
              if (xx < x0) x0 = xx;
              if (xx > x1) x1 = xx;
              if (y < y0) y0 = y;
              if (y > y1) y1 = y;
            }
        if (x1 < 0) return setImg({ url: im.src, w: im.naturalWidth, h: im.naturalHeight });
        const sx = Math.floor(x0 / S), sy = Math.floor(y0 / S);
        const sw = Math.ceil((x1 - x0 + 1) / S), sh = Math.ceil((y1 - y0 + 1) / S);
        const k = Math.min(1, 900 / Math.max(sw, sh));
        const out = document.createElement("canvas");
        out.width = Math.max(1, Math.round(sw * k));
        out.height = Math.max(1, Math.round(sh * k));
        out.getContext("2d")!.drawImage(im, sx, sy, sw, sh, 0, 0, out.width, out.height);
        setImg({ url: out.toDataURL("image/png"), w: out.width, h: out.height });
      } catch {
        setImg({ url: im.src, w: im.naturalWidth, h: im.naturalHeight });
      }
    };
    im.onerror = () => {
      const im2 = new Image();
      im2.onload = () => !dead && setImg({ url: props.view!, w: im2.naturalWidth, h: im2.naturalHeight });
      im2.src = props.view!;
    };
    im.src = props.view;
    return () => {
      dead = true;
    };
  }, [props.view]);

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
    const r = (await fetch("/api/designs/flow", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: props.id, mock: true, tpls: ordered }) })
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
          <span className="text-xs text-muted">Önizleme yaklaşık: kırışık ve gölge son üretimde gelir.</span>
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
                <TplCard key={t.id} t={t} img={img} on={sel.has(t.id)} made={props.made.includes(t.name)} toggle={() => toggle(t.id)} />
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
            {busy ? "Başlatılıyor…" : `${sel.size} mockup üret`}
          </button>
        </div>
      </div>
    </div>
  );
}
