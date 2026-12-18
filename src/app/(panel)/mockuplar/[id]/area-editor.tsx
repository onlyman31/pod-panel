"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { saveTemplateArea } from "../actions";

type Area = { rect: number[] | null; angle: number; folded: boolean; print_scale: number };
type Drag = { mode: "new" | "move" | "tl" | "tr" | "bl" | "br"; x: number; y: number; r: number[] };

export function AreaEditor(props: {
  id: string;
  src: string;
  color: string;
  init: Area;
  baseCfg: { areas?: Record<string, unknown>[]; hide?: unknown };
  designs: { id: string; label: string }[];
}) {
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [rect, setRect] = useState<number[] | null>(props.init.rect);
  const [angle, setAngle] = useState(props.init.angle);
  const [folded, setFolded] = useState(props.init.folded);
  const [scale, setScale] = useState(props.init.print_scale || 1);
  const [design, setDesign] = useState(props.designs[0]?.id ?? "");
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [saving, start] = useTransition();
  const drag = useRef<Drag | null>(null);
  const svg = useRef<SVGSVGElement | null>(null);
  const router = useRouter();

  const pt = (e: React.PointerEvent) => {
    const b = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - b.left) / b.width) * nat!.w, y: ((e.clientY - b.top) / b.height) * nat!.h };
  };
  const hs = nat ? Math.max(nat.w, nat.h) * 0.018 : 20; // köşe tutamacı boyu

  const down = (e: React.PointerEvent) => {
    if (!nat) return;
    const p = pt(e);
    svg.current?.setPointerCapture(e.pointerId);
    if (rect) {
      const [x0, y0, x1, y1] = rect;
      const near = (x: number, y: number) => Math.abs(p.x - x) < hs * 1.4 && Math.abs(p.y - y) < hs * 1.4;
      const corner = near(x0, y0) ? "tl" : near(x1, y0) ? "tr" : near(x0, y1) ? "bl" : near(x1, y1) ? "br" : null;
      if (corner) return void (drag.current = { mode: corner, x: p.x, y: p.y, r: rect });
      if (p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1) return void (drag.current = { mode: "move", x: p.x, y: p.y, r: rect });
    }
    drag.current = { mode: "new", x: p.x, y: p.y, r: [p.x, p.y, p.x, p.y] };
    setRect([p.x, p.y, p.x, p.y]);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !nat) return;
    const p = pt(e);
    const cx = (v: number) => Math.max(0, Math.min(nat.w, v));
    const cy = (v: number) => Math.max(0, Math.min(nat.h, v));
    const [x0, y0, x1, y1] = d.r;
    const dx = p.x - d.x;
    const dy = p.y - d.y;
    if (d.mode === "new") setRect([d.x, d.y, cx(p.x), cy(p.y)]);
    else if (d.mode === "move") {
      const mx = Math.max(-x0, Math.min(nat.w - x1, dx));
      const my = Math.max(-y0, Math.min(nat.h - y1, dy));
      setRect([x0 + mx, y0 + my, x1 + mx, y1 + my]);
    } else if (d.mode === "tl") setRect([cx(x0 + dx), cy(y0 + dy), x1, y1]);
    else if (d.mode === "tr") setRect([x0, cy(y0 + dy), cx(x1 + dx), y1]);
    else if (d.mode === "bl") setRect([cx(x0 + dx), y0, x1, cy(y1 + dy)]);
    else setRect([x0, y0, cx(x1 + dx), cy(y1 + dy)]);
  };
  const up = () => {
    drag.current = null;
    if (rect) {
      const r = [Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])].map(Math.round);
      setRect(r[2] - r[0] < 10 || r[3] - r[1] < 10 ? null : r);
    }
  };

  const cfgNow = () => {
    const c = structuredClone(props.baseCfg) as { areas?: Record<string, unknown>[] };
    const areas = c.areas?.length ? c.areas : [{ type: "tisort", align: "top" }];
    areas[0] = { ...areas[0], rect, angle, folded, print_scale: scale };
    c.areas = areas;
    return c;
  };

  const runPreview = async () => {
    if (!rect) return setMsg("Önce baskı alanını çiz.");
    if (!design) return setMsg("Denemek için baskıya hazır bir tasarım lazım.");
    setBusy(true);
    setMsg("Gerçek motorla deneniyor (~20 sn)…");
    try {
      const res = await fetch("/api/mockups/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId: props.id, designId: design, cfg: cfgNow(), color: props.color }),
      });
      if ((res.headers.get("content-type") ?? "").startsWith("image/")) {
        if (preview) URL.revokeObjectURL(preview);
        setPreview(URL.createObjectURL(await res.blob()));
        setMsg("");
      } else {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        setMsg(j?.error ?? "Önizleme yapılamadı.");
      }
    } catch {
      setMsg("Bağlantı koptu, bir daha dene.");
    }
    setBusy(false);
  };

  const save = () =>
    start(async () => {
      if (!rect) return setMsg("Önce baskı alanını çiz.");
      const r = await saveTemplateArea(props.id, { rect, angle, folded, print_scale: scale });
      setMsg(r.error ?? "Kaydedildi ✓ Bundan sonraki mockup üretimleri bu yerleşimle yapılır.");
      if (!r.error) router.refresh();
    });

  // Kılavuz: 12×16 baskı oranında, kutunun üstünden başlayan tahmini tasarım alanı
  let guide: number[] | null = null;
  if (rect) {
    const [x0, y0, x1, y1] = rect;
    const w = (x1 - x0) * scale;
    const h = Math.min(w * (16 / 12), y1 - y0);
    const cx = (x0 + x1) / 2;
    guide = [cx - w / 2, y0, w, h];
  }
  const cxr = rect ? (rect[0] + rect[2]) / 2 : 0;
  const cyr = rect ? (rect[1] + rect[3]) / 2 : 0;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4">
        <div className="relative w-full select-none overflow-hidden rounded-lg bg-[#f2f3f5]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={props.src} alt="şablon" className="block w-full" draggable={false} onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
          {nat && (
            <svg
              ref={svg}
              viewBox={`0 0 ${nat.w} ${nat.h}`}
              className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
            >
              {rect && (
                <g transform={`rotate(${angle} ${cxr} ${cyr})`}>
                  <rect
                    x={Math.min(rect[0], rect[2])}
                    y={Math.min(rect[1], rect[3])}
                    width={Math.abs(rect[2] - rect[0])}
                    height={Math.abs(rect[3] - rect[1])}
                    fill="rgba(255,90,30,0.08)"
                    stroke="#ff5a1e"
                    strokeWidth={hs * 0.25}
                    className="cursor-move"
                  />
                  {guide && <rect x={guide[0]} y={guide[1]} width={guide[2]} height={guide[3]} fill="none" stroke="#1e6bff" strokeDasharray={`${hs} ${hs * 0.6}`} strokeWidth={hs * 0.18} pointerEvents="none" />}
                  {[
                    [rect[0], rect[1]],
                    [rect[2], rect[1]],
                    [rect[0], rect[3]],
                    [rect[2], rect[3]],
                  ].map(([x, y], i) => (
                    <rect key={i} x={x - hs / 2} y={y - hs / 2} width={hs} height={hs} fill="#fff" stroke="#ff5a1e" strokeWidth={hs * 0.2} />
                  ))}
                </g>
              )}
            </svg>
          )}
        </div>
        <p className="text-xs text-muted">
          Turuncu kutu = baskı alanı. Mavi kesikli çizgi = 12×16 baskının yaklaşık yeri (katlı tişörtte motor genişliği tişörtün kendisine göre ayarlar,
          kesin sonuç için Önizleme&apos;ye bak).
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">Açı: {angle.toFixed(1)}°</span>
            <input type="range" min={-15} max={15} step={0.5} value={angle} onChange={(e) => setAngle(Number(e.target.value))} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">Baskı boyu: %{Math.round(scale * 100)}</span>
            <input type="range" min={0.6} max={1.3} step={0.02} value={scale} onChange={(e) => setScale(Number(e.target.value))} />
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={folded} onChange={(e) => setFolded(e.target.checked)} />
          Katlanmış tişört (baskı genişliği tişörtün kendisine göre ayarlanır)
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <select value={design} onChange={(e) => setDesign(e.target.value)} className="h-10 max-w-[260px] rounded-lg border border-line-strong bg-white px-2 text-sm">
            {props.designs.length === 0 && <option value="">Baskıya hazır tasarım yok</option>}
            {props.designs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
          <button type="button" disabled={busy || !rect} onClick={runPreview} className="h-10 cursor-pointer rounded-lg border border-line-strong px-4 text-sm font-semibold hover:border-ink disabled:opacity-50">
            {busy ? "Deneniyor…" : "👁 Önizleme"}
          </button>
          <button type="button" disabled={saving || !rect} onClick={save} className="h-10 cursor-pointer rounded-lg bg-ink px-4 text-sm font-semibold text-white hover:bg-black disabled:opacity-50">
            {saving ? "Kaydediliyor…" : "💾 Kaydet"}
          </button>
          <button
            type="button"
            onClick={() => {
              setRect(props.init.rect);
              setAngle(props.init.angle);
              setFolded(props.init.folded);
              setScale(props.init.print_scale || 1);
            }}
            className="h-10 cursor-pointer rounded-lg px-3 text-sm text-muted hover:text-ink"
          >
            ↺ Geri al
          </button>
        </div>
        {msg && <p className="text-sm">{msg}</p>}
      </section>
      <section className="flex flex-col gap-2 rounded-xl border border-line bg-white p-4">
        <h2 className="font-display text-base font-bold">Önizleme</h2>
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="önizleme" className="w-full rounded-lg" />
        ) : (
          <p className="text-sm text-muted">Kutuyu çizip &quot;👁 Önizleme&quot;ye bas; seçtiğin tasarım bu şablona gerçek motorla yerleştirilir.</p>
        )}
      </section>
    </div>
  );
}
