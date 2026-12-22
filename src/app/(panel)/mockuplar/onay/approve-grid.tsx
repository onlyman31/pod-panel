"use client";

import { useEffect, useRef, useState } from "react";
import { approveTemplate, quickDesignUrls, saveApproveTemplate } from "../actions";

export type ApproveItem = {
  id: string;
  name: string;
  color: string;
  kind: string;
  approved: boolean;
  thumb: string | null;
  size: number[] | null;
  corners: number[][] | null;
  placeCorners: Record<string, number[][]>;
  approvedPlaces: Record<string, boolean>;
};
// motorla aynı: minimalist / cep alanı, ayrı çizilmemişse büyük çerçeveden türetilir
const SUB: Record<string, [number, number, number, number]> = { orta: [0.225, 0.775, 0.05, 0.6], cep: [0.735, 0.925, 0.05, 0.24] };
function subQuad(q: number[][], [u0, u1, v0, v1]: [number, number, number, number]) {
  const at = (u: number, v: number) => [0, 1].map((k) => (1 - u) * (1 - v) * q[0][k] + u * (1 - v) * q[1][k] + u * v * q[2][k] + (1 - u) * v * q[3][k]);
  return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
}
function cornersFor(it: ApproveItem, place: string): number[][] | null {
  if (place === "buyuk" || !SUB[place]) return it.corners;
  return it.placeCorners?.[place] ?? (it.corners ? subQuad(it.corners, SUB[place]) : null);
}
const DARK = ["Black", "Pepper", "Graphite", "Navy", "Espresso", "Blue Spruce", "Moss", "Midnight", "Hemp", "Grey", "Brown", "Crimson"];

/** Anında görünüm: şablon fotoğrafı + tasarım çerçevenin içine düz yerleştirilmiş (gerçek önizleme gelene kadar) */
function Quick({ it, corners, ds, place }: { it: ApproveItem; corners: number[][]; ds: { light: string | null; dark: string | null }; place?: string }) {
  if (!it.thumb || !it.size) return null;
  const [W, H] = it.size;
  const k = Math.min(1, 1100 / Math.max(W, H));
  const w = W * k,
    h = H * k;
  const c = corners.map(([x, y]) => [x * k, y * k]);
  const ux = c[1][0] - c[0][0], uy = c[1][1] - c[0][1];
  const vx = c[3][0] - c[0][0], vy = c[3][1] - c[0][1];
  const fw = Math.hypot(ux, uy), fh = Math.hypot(vx, vy);
  // tasarım (1050x1200) çerçeveye en-boy korunarak, üstten ortalı sığar
  // tasarımın kendi oranı bilinmiyor: büyükte dikey, minimalistte yatay şerit, cepte kare varsay
  const da = place === "orta" ? 3 : place === "cep" ? 1 : 1050 / 1200;
  let dw = fw, dh = fw / da;
  if (dh > fh) (dh = fh), (dw = fh * da);
  const ox = (fw - dw) / 2;
  const src = (DARK.some((d) => it.color.includes(d)) && ds.dark) || ds.light;
  if (!src) return null;
  const m = `matrix(${ux / fw},${uy / fw},${vx / fh},${vy / fh},${c[0][0]},${c[0][1]})`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
      <image href={it.thumb} x={0} y={0} width={w} height={h} />
      <g transform={m}>
        <image href={src} x={ox} y={0} width={dw} height={dh} />
      </g>
    </svg>
  );
}
const KIND: Record<string, string> = { katli: "Katlı", model: "Modelli", duz: "Düz" };
// aynı anda en fazla 4 önizleme (hepsi birden istenince hepsi yavaşlıyor; üsttekiler önce gelsin)
let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= 4) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

const PLACES = [
  ["buyuk", "Büyük"],
  ["orta", "Minimalist"],
  ["cep", "Cep"],
] as const;

function Card({
  it,
  design,
  place,
  ds,
  onApproved,
}: {
  it: ApproveItem;
  design: string;
  place: string;
  ds: { light: string | null; dark: string | null };
  onApproved: (id: string, v: boolean) => void;
}) {
  // her yerleşimin kendi alanı: büyük, minimalist, cep (birini ayarlamak diğerini değiştirmez)
  const [cmap, setCmap] = useState<Record<string, number[][] | null>>(() => ({ buyuk: it.corners, orta: cornersFor(it, "orta"), cep: cornersFor(it, "cep") }));
  const corners = cmap[place] ?? null;
  const setCorners = (n: number[][]) => setCmap((m) => ({ ...m, [place]: n }));
  const [quickAt, setQuickAt] = useState("");
  const quick = quickAt === place;
  const setQuick = (on: boolean) => setQuickAt(on ? place : "");
  const [src, setSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [ver, setVer] = useState(0);
  const [err, setErr] = useState(false);
  const [zoom, setZoom] = useState(false);
  const old = useRef<string | null>(null);

  useEffect(() => {
    let dead = false;
    const wait = Promise.resolve();
    wait.then(() => !dead && slot(() => {
      if (!dead) setBusy(true);
      return fetch("/api/mockups/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId: it.id, designId: design, cache: true, placement: place }),
      });
    })
      .then(async (r) => {
        if (dead) return;
        if (r.ok && (r.headers.get("content-type") ?? "").startsWith("image/")) {
          const u = URL.createObjectURL(await r.blob());
          if (old.current) URL.revokeObjectURL(old.current);
          old.current = u;
          setSrc(u);
          setErr(false);
          setQuick(false);
        } else setErr(true);
      })
      .catch(() => !dead && setErr(true))
      .finally(() => !dead && setBusy(false)));
    return () => {
      dead = true;
    };
  }, [it.id, design, place, ver]);

  const [saving, setSaving] = useState(false);
  // ayar ekranda anında yapılır; kaydetme ve gerçek önizleme "Onayla"da
  const nudge = (op: string) => {
    if (!corners) return;
    const c = corners;
    const ux = c[1][0] - c[0][0], uy = c[1][1] - c[0][1];
    const vx = c[3][0] - c[0][0], vy = c[3][1] - c[0][1];
    const top = [(c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2];
    const sc = (f: number) => c.map(([x, y]) => [top[0] + (x - top[0]) * f, top[1] + (y - top[1]) * f]);
    const mv = (dx: number, dy: number) => c.map(([x, y]) => [x + dx, y + dy]);
    const rot = (deg: number) => {
      const cx = (c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4, cy = (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4;
      const r = (deg * Math.PI) / 180, co = Math.cos(r), si = Math.sin(r);
      return c.map(([x, y]) => [cx + (x - cx) * co - (y - cy) * si, cy + (x - cx) * si + (y - cy) * co]);
    };
    const n =
      op === "sol_don" ? rot(-1) : op === "sag_don" ? rot(1) :
      op === "buyut" ? sc(1.04) : op === "kucult" ? sc(1 / 1.04) : op === "yukari" ? mv(-vx * 0.02, -vy * 0.02) : op === "asagi" ? mv(vx * 0.02, vy * 0.02) : op === "sola" ? mv(-ux * 0.02, -uy * 0.02) : mv(ux * 0.02, uy * 0.02);
    setCorners(n);
    setQuick(true);
    if (place === "buyuk" && it.approved) onApproved(it.id, false);
  };
  const showQuick = quick && corners && it.thumb && corners && it.thumb && it.size && (ds.light || ds.dark);
  const view = (cls: string) =>
    showQuick ? (
      <div className={"relative " + cls}>
        <Quick it={it} corners={corners!} ds={ds} place={place} />
      </div>
    ) : null;
  useEffect(() => {
    if (!zoom) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setZoom(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [zoom]);
  const btn = "h-8 min-w-8 cursor-pointer rounded-md border border-line-strong bg-white px-2 text-xs font-semibold hover:border-ink disabled:opacity-40";
  const controls = (
    <>
      <div className="flex flex-wrap gap-1">
        <button type="button" className={btn} onClick={() => nudge("buyut")}>
          Büyüt
        </button>
        <button type="button" className={btn} onClick={() => nudge("kucult")}>
          Küçült
        </button>
        <button type="button" className={btn} onClick={() => nudge("yukari")} title="Yukarı">
          ↑
        </button>
        <button type="button" className={btn} onClick={() => nudge("asagi")} title="Aşağı">
          ↓
        </button>
        <button type="button" className={btn} onClick={() => nudge("sola")} title="Sola">
          ←
        </button>
        <button type="button" className={btn} onClick={() => nudge("saga")} title="Sağa">
          →
        </button>
        <button type="button" className={btn} onClick={() => nudge("sol_don")} title="Sola döndür (1°)">
          ↺
        </button>
        <button type="button" className={btn} onClick={() => nudge("sag_don")} title="Sağa döndür (1°)">
          ↻
        </button>
      </div>
      <button
        type="button"
        disabled={busy || saving}
        onClick={async () => {
          setSaving(true);
          if (place === "buyuk" && it.approved && !quick) {
            const r = await approveTemplate(it.id, false);
            if (r.ok) onApproved(it.id, false);
          } else {
            const r = corners ? await saveApproveTemplate(it.id, corners, place) : { ok: false };
            if (r.ok) {
              if (place === "buyuk") onApproved(it.id, true);
              if (quick) {
                setBusy(true);
                setVer((v) => v + 1);
              }
            }
          }
          setSaving(false);
        }}
        className={"h-9 cursor-pointer rounded-lg text-sm font-semibold disabled:opacity-50 " + (it.approved ? "border border-line-strong bg-white" : "bg-[#3fb27f] text-white")}
      >
        {saving
          ? "Kaydediliyor…"
          : place !== "buyuk"
            ? quick
              ? `✓ ${place === "cep" ? "Cep" : "Minimalist"} alanını kaydet`
              : `${place === "cep" ? "Cep" : "Minimalist"} alanı (büyüğü etkilemez)`
            : it.approved && !quick
              ? "Onayı kaldır"
              : quick
                ? "✓ Onayla (kaydet)"
                : "✓ Onayla"}
      </button>
    </>
  );
  return (
    <div className={"flex flex-col gap-2 rounded-xl border-2 bg-white p-2 " + (it.approved ? "border-[#3fb27f]" : "border-line")}>
      <div className="relative aspect-square overflow-hidden rounded-lg bg-[#f2f3f5]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {src && (
          <img
            src={src}
            alt={it.name}
            title="Büyütmek için tıkla"
            onClick={() => setZoom(true)}
            className={"h-full w-full cursor-zoom-in object-cover " + (busy ? "opacity-50" : "")}
          />
        )}
        {showQuick && (
          <div className="absolute inset-0 cursor-zoom-in" onClick={() => setZoom(true)}>
            <Quick it={it} corners={corners!} ds={ds} place={place} />
          </div>
        )}
        {(busy || err) && !showQuick && (
          <span className="absolute inset-x-3 top-1/2 -translate-y-1/2 rounded bg-white/90 py-1 text-center text-xs font-semibold">
            {busy ? "⏳ Hazırlanıyor…" : "Olmadı"}
          </span>
        )}
        {showQuick && <span className="absolute bottom-1.5 left-1.5 rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold">⚡ ayar görünümü · Onayla deyince kaydedilir</span>}
        {it.approved && <span className="absolute right-1.5 top-1.5 rounded bg-[#3fb27f] px-1.5 py-0.5 text-[11px] font-bold text-white">✓ Onaylı</span>}
      </div>
      <div className="text-xs font-semibold">
        {it.color || it.name} <span className="font-normal text-muted">· {KIND[it.kind] ?? it.kind}</span>
      </div>
      {controls}
      {zoom && (src || showQuick) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setZoom(false)}>
          <div className="flex max-h-full flex-col gap-2 rounded-xl bg-white p-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 text-sm font-semibold">
              <span>
                {it.color || it.name} · {KIND[it.kind] ?? it.kind} {(busy || showQuick) && <span className="font-normal text-muted">· {showQuick ? "⚡ ayar görünümü" : "⏳ yenileniyor…"}</span>}
              </span>
              <button type="button" onClick={() => setZoom(false)} className="cursor-pointer rounded-md border border-line-strong px-2 py-0.5">
                ✕ Kapat
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {showQuick ? (
              view("aspect-square h-[calc(100vh-210px)] max-w-full overflow-hidden rounded-lg")
            ) : (
              <img src={src!} alt={it.name} className={"max-h-[calc(100vh-210px)] w-auto rounded-lg object-contain " + (busy ? "opacity-60" : "")} />
            )}
            <div className="flex flex-col gap-2">{controls}</div>
          </div>
        </div>
      )}
    </div>
  );
}

export function ApproveGrid({ items, designs }: { items: ApproveItem[]; designs: { id: string; label: string }[] }) {
  const [list, setList] = useState(items);
  const [design, setDesign] = useState(designs[0]?.id ?? "");
  const [place, setPlace] = useState("buyuk");
  const [ds, setDs] = useState<{ light: string | null; dark: string | null }>({ light: null, dark: null });
  useEffect(() => {
    let dead = false;
    if (!design) return;
    // küçük tasarım kopyası ilk önizlemeyle oluşur: bulunana kadar birkaç kez tekrar dene
    let n = 0;
    let t: ReturnType<typeof setTimeout>;
    const tryLoad = () =>
      quickDesignUrls(design).then((r) => {
        if (dead) return;
        setDs(r);
        if (!r.light && !r.dark && ++n < 12) t = setTimeout(tryLoad, 4000);
      });
    t = setTimeout(tryLoad, 1500);
    return () => {
      dead = true;
      clearTimeout(t);
    };
  }, [design]);
  const done = list.filter((x) => x.approved).length;
  if (!designs.length) return <p className="text-sm text-muted">Önce baskıya hazırlanmış bir tişört tasarımı lazım (deneme için).</p>;
  return (
    <div className="flex flex-col gap-3">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-3">
        <select value={design} onChange={(e) => setDesign(e.target.value)} className="h-9 max-w-[320px] rounded-lg border border-line-strong px-2 text-sm">
          {designs.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </select>
        <div className="flex h-9 items-center gap-1 rounded-lg border border-line-strong px-1 text-sm">
          {PLACES.map(([k, l]) => (
            <button key={k} type="button" onClick={() => setPlace(k)} className={"cursor-pointer rounded px-2 py-1 " + (place === k ? "bg-ink text-white" : "hover:bg-[#f2f3f5]")}>
              {l}
            </button>
          ))}
        </div>
        <span className="ml-auto text-sm">
          <b>{done}</b> / {list.length} onaylı
        </span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3">
        {list.map((it) => (
          <Card key={it.id} it={it} design={design} place={place} ds={ds} onApproved={(id, v) => setList((l) => l.map((x) => (x.id === id ? { ...x, approved: v } : x)))} />
        ))}
      </div>
    </div>
  );
}
