"use client";

import { useEffect, useId, useRef, useState } from "react";
import { addTemplateArea, applyPlaceSizeToAll, approveTemplate, quickDesignUrls, removeTemplateArea, saveApproveTemplate, saveApproveTemplateAll } from "../actions";
import { previewFetch } from "@/lib/engine-client";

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
  /** tüm baskı alanları (ikili / önlü-arkalı mockuplarda birden fazla) */
  areas: { corners: number[][] | null; placeCorners: Record<string, number[][]>; stretch?: Record<string, boolean> }[];
  approvedPlaces: Record<string, boolean>;
};
// motorla aynı: minimalist / cep alanı, ayrı çizilmemişse büyük çerçeveden türetilir
const SUB: Record<string, [number, number, number, number]> = { orta: [0.225, 0.775, 0.05, 0.6], cep: [0.735, 0.925, 0.05, 0.24], metin: [0.1, 0.9, 0.03, 0.52] };
function subQuad(q: number[][], [u0, u1, v0, v1]: [number, number, number, number]) {
  const at = (u: number, v: number) => [0, 1].map((k) => (1 - u) * (1 - v) * q[0][k] + u * (1 - v) * q[1][k] + u * v * q[2][k] + (1 - u) * v * q[3][k]);
  return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
}
function cornersOf(a: { corners: number[][] | null; placeCorners: Record<string, number[][]> }, place: string): number[][] | null {
  if (place === "buyuk" || !SUB[place]) return a.corners;
  return a.placeCorners?.[place] ?? (a.corners ? subQuad(a.corners, SUB[place]) : null);
}
type AreaMap = Record<string, number[][] | null>;
const mapOf = (a: { corners: number[][] | null; placeCorners: Record<string, number[][]> }): AreaMap => ({ buyuk: a.corners, orta: cornersOf(a, "orta"), cep: cornersOf(a, "cep"), metin: cornersOf(a, "metin") });
// Kırışık haritası: tişört fotoğrafındaki gölge ve ışık (yerel parlaklığa göre) ayrı iki görsele çıkarılır.
// Gölge "multiply", ışık "screen" ile tasarıma işlenir: tasarım kırışığın içine basılmış gibi görünür.
const shadeCache = new Map<string, Promise<{ dark: string; light: string } | null>>();
function shadeMaps(url: string): Promise<{ dark: string; light: string } | null> {
  if (!shadeCache.has(url))
    shadeCache.set(
      url,
      new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          try {
            const W = img.naturalWidth, H = img.naturalHeight;
            const cv = document.createElement("canvas");
            cv.width = W;
            cv.height = H;
            const cx = cv.getContext("2d")!;
            cx.drawImage(img, 0, 0);
            const px = cx.getImageData(0, 0, W, H);
            const g = new Float32Array(W * H);
            for (let i = 0; i < W * H; i++) g[i] = 0.299 * px.data[i * 4] + 0.587 * px.data[i * 4 + 1] + 0.114 * px.data[i * 4 + 2];
            // yerel ortalama: küçültüp yumuşatarak (hızlı bulanıklaştırma)
            const sm = document.createElement("canvas");
            const sw = Math.max(8, Math.round(W / 24)), sh = Math.max(8, Math.round(H / 24));
            sm.width = sw;
            sm.height = sh;
            const sx = sm.getContext("2d")!;
            sx.filter = "blur(1.5px)";
            sx.drawImage(img, 0, 0, sw, sh);
            const big = document.createElement("canvas");
            big.width = W;
            big.height = H;
            const bx = big.getContext("2d")!;
            bx.imageSmoothingQuality = "high";
            bx.drawImage(sm, 0, 0, W, H);
            const mp = bx.getImageData(0, 0, W, H).data;
            const dk = cx.createImageData(W, H), lt = cx.createImageData(W, H);
            for (let i = 0; i < W * H; i++) {
              const m = 0.299 * mp[i * 4] + 0.587 * mp[i * 4 + 1] + 0.114 * mp[i * 4 + 2] + 1;
              const r = g[i] / m;
              const d = Math.max(0, Math.min(1, 1 - (1 - r) * 1.6)) * 255; // gölge (1 = etkisiz)
              const l = Math.max(0, Math.min(1, (r - 1) * 1.4)) * 255; // ışık (0 = etkisiz)
              dk.data[i * 4] = dk.data[i * 4 + 1] = dk.data[i * 4 + 2] = d;
              dk.data[i * 4 + 3] = 255;
              lt.data[i * 4] = lt.data[i * 4 + 1] = lt.data[i * 4 + 2] = l;
              lt.data[i * 4 + 3] = 255;
            }
            cx.putImageData(dk, 0, 0);
            const dark = cv.toDataURL("image/jpeg", 0.85);
            cx.putImageData(lt, 0, 0);
            const light = cv.toDataURL("image/jpeg", 0.85);
            resolve({ dark, light });
          } catch {
            resolve(null);
          }
        };
        img.onerror = () => resolve(null);
        img.src = url;
      }),
    );
  return shadeCache.get(url)!;
}
// Motor tasarımın etrafındaki şeffaf boşluğu kırpıp öyle yerleştiriyor; ayar görünümü de aynısını yapsın
const trimCache = new Map<string, Promise<{ x: number; y: number; w: number; h: number; W: number; H: number } | null>>();
function trimBox(url: string) {
  if (!trimCache.has(url))
    trimCache.set(
      url,
      new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          try {
            const W = img.naturalWidth, H = img.naturalHeight;
            const cv = document.createElement("canvas");
            cv.width = W;
            cv.height = H;
            const cx = cv.getContext("2d")!;
            cx.drawImage(img, 0, 0);
            const d = cx.getImageData(0, 0, W, H).data;
            let x0 = W, y0 = H, x1 = -1, y1 = -1;
            for (let y = 0; y < H; y++)
              for (let x = 0; x < W; x++)
                if (d[(y * W + x) * 4 + 3] > 8) {
                  if (x < x0) x0 = x;
                  if (x > x1) x1 = x;
                  if (y < y0) y0 = y;
                  if (y > y1) y1 = y;
                }
            resolve(x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, W, H });
          } catch {
            resolve(null);
          }
        };
        img.onerror = () => resolve(null);
        img.src = url;
      }),
    );
  return trimCache.get(url)!;
}
function useTrim(url: string | null) {
  const [t, setT] = useState<{ x: number; y: number; w: number; h: number; W: number; H: number } | null>(null);
  useEffect(() => {
    let dead = false;
    if (url) trimBox(url).then((r) => !dead && setT(r));
    return () => {
      dead = true;
    };
  }, [url]);
  return t;
}
function useShade(url: string | null) {
  const [m, setM] = useState<{ dark: string; light: string } | null>(null);
  useEffect(() => {
    let dead = false;
    if (url) shadeMaps(url).then((r) => !dead && setM(r));
    return () => {
      dead = true;
    };
  }, [url]);
  return m;
}
const DARK = ["Black", "Pepper", "Graphite", "Navy", "Espresso", "Blue Spruce", "Moss", "Midnight", "Hemp", "Grey", "Brown", "Crimson"];

/** Anında görünüm: şablon fotoğrafı + tasarım çerçevenin içine düz yerleştirilmiş (gerçek önizleme gelene kadar) */
/** Anlık önizlemede baskı stili ve opaklık (gerçek motorun Vintage / DTG 2-4 / opaklık ayarının tarayıcıdaki karşılığı) */
export type QuickLook = { print?: string; opacity?: number; strength?: number };
const LOOK_FILTER: Record<string, { sat: number; tint: [number, number, number]; slope: number; holes: number; freq: string; alpha: number; lift: number; ms: number; mi: number }> = {
  // ms/mi: gerçek motorun çıktısına göre ölçülüp ayarlandı (önizleme kaydedilenle aynı tonda görünsün)
  dtg1: { sat: 1, tint: [1, 1, 1], slope: 1, holes: 0, freq: "1", alpha: 1, lift: 0, ms: 1.1, mi: -0.15 },
  vintage: { sat: 0.55, tint: [1, 0.94, 0.86], slope: 0.82, holes: 0.6, freq: "0.9", alpha: 0.93, lift: 0.02, ms: 1.05, mi: -0.22 },
  dtg2: { sat: 0.92, tint: [1, 1, 1], slope: 1, holes: 0.3, freq: "1.4 0.35", alpha: 1, lift: 0, ms: 1.1, mi: -0.15 },
  dtg3: { sat: 1.18, tint: [1, 1, 1], slope: 1.08, holes: 0, freq: "1", alpha: 1, lift: 0, ms: 1.1, mi: -0.15 },
  dtg4: { sat: 0.8, tint: [1, 1, 1], slope: 0.94, holes: 0, freq: "1", alpha: 0.86, lift: 0.04, ms: 1.1, mi: -0.15 },
};
function LookFilter({ id, mode, strength }: { id: string; mode: string; strength?: number }) {
  const m = LOOK_FILTER[mode];
  if (!m) return null;
  // stil gücü: DTG 1 ile seçili stil arasında (1 = normal, >1 daha belirgin) — motordaki karışımla aynı mantık
  const k = typeof strength === "number" && mode !== "dtg1" ? Math.min(1.5, Math.max(0, strength)) : 1;
  const b0 = LOOK_FILTER.dtg1;
  const L = (a: number, b: number) => a + (b - a) * k;
  const f = { ...m, sat: Math.max(0, L(b0.sat, m.sat)), tint: m.tint.map((t, i) => L(b0.tint[i], t)) as [number, number, number], slope: L(b0.slope, m.slope), holes: Math.max(0, L(b0.holes, m.holes)), alpha: Math.min(1, L(b0.alpha, m.alpha)), lift: L(b0.lift, m.lift), ms: L(b0.ms, m.ms), mi: L(b0.mi, m.mi) };
  const [r, g, b] = f.tint;
  const S = f.slope * f.ms;
  const off = ((1 - f.slope) / 2 + f.lift) * f.ms + f.mi;
  return (
    <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
      <feColorMatrix in="SourceGraphic" type="saturate" values={String(f.sat)} result="s" />
      <feColorMatrix in="s" type="matrix" values={`${r} 0 0 0 0  0 ${g} 0 0 0  0 0 ${b} 0 0  0 0 0 ${f.alpha} 0`} result="t" />
      <feComponentTransfer in="t" result="c">
        <feFuncR type="linear" slope={S} intercept={off} />
        <feFuncG type="linear" slope={S} intercept={off} />
        <feFuncB type="linear" slope={S} intercept={off} />
      </feComponentTransfer>
      {f.holes > 0 ? (
        <>
          <feTurbulence type="fractalNoise" baseFrequency={f.freq} numOctaves={2} seed={7} result="n" />
          <feColorMatrix in="n" type="matrix" values={`0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  ${-f.holes * 3.2} 0 0 0 ${1 + f.holes * 1.35}`} result="h" />
          <feComposite in="c" in2="h" operator="in" />
        </>
      ) : null}
    </filter>
  );
}

export function Quick({ it, quads, ds, place, active, occ, stretch, look }: { it: ApproveItem; quads: number[][][]; ds: { light: string | null; dark: string | null }; place?: string; active?: number; occ?: string | null; stretch?: boolean[]; look?: QuickLook }) {
  const shade = useShade(it.thumb);
  const srcEarly = (DARK.some((d) => it.color.includes(d)) && ds.dark) || ds.light;
  const trim = useTrim(srcEarly);
  if (!it.thumb || !it.size) return null;
  const [W, H] = it.size;
  const k = Math.min(1, 1100 / Math.max(W, H));
  const w = W * k,
    h = H * k;
  const src = (DARK.some((d) => it.color.includes(d)) && ds.dark) || ds.light;
  if (!src) return null;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
      <image href={it.thumb} x={0} y={0} width={w} height={h} />
      {quads.map((q, i) => (
        <QuickOne key={i} q={q} k={k} src={src} place={place} mark={quads.length > 1 && i === active} stretch={!!stretch?.[i]} thumb={it.thumb!} w={w} h={h} shade={shade} trim={trim} look={look} />
      ))}
      {/* kolye, saç, takı: tasarımın ÜSTÜNDE kalır (gerçek önizlemedeki gibi) */}
      {occ && <image href={occ} x={0} y={0} width={w} height={h} preserveAspectRatio="none" />}
    </svg>
  );
}
function QuickOne({ q, k, src, place, stretch, thumb, w, h, shade, trim, look }: { q: number[][]; k: number; src: string; place?: string; mark?: boolean; stretch?: boolean; thumb: string; w: number; h: number; shade?: { dark: string; light: string } | null; trim?: { x: number; y: number; w: number; h: number; W: number; H: number } | null; look?: QuickLook }) {
  const mid = useId().replace(/:/g, "");
  const fid = `${mid}f`;
  // look verilince (ayar pencereleri) önizleme motora göre ayarlı karışımla çizilir; stil yoksa DTG 1
  const lookMode = look ? (look.print && LOOK_FILTER[look.print] ? look.print : "dtg1") : null;
  const c = q.map(([x, y]) => [x * k, y * k]);
  const ux = c[1][0] - c[0][0], uy = c[1][1] - c[0][1];
  const vx = c[3][0] - c[0][0], vy = c[3][1] - c[0][1];
  const fw = Math.hypot(ux, uy), fh = Math.hypot(vx, vy);
  // tasarım (1050x1200) çerçeveye en-boy korunarak, üstten ortalı sığar
  // tasarımın kendi oranı bilinmiyor: büyükte dikey, minimalistte yatay şerit, cepte kare varsay
  const da = trim ? trim.w / trim.h : place === "orta" ? 3 : place === "cep" ? 1 : place === "metin" ? 1.6 : 1050 / 1200;
  let dw = fw, dh = fw / da;
  if (dh > fh) (dh = fh), (dw = fh * da);
  if (stretch) (dw = fw), (dh = fh);
  const ox = (fw - dw) / 2;
  const A = ux / fw, B = uy / fw, C = vx / fh, D = vy / fh, E = c[0][0], F = c[0][1];
  const m = `matrix(${A},${B},${C},${D},${E},${F})`;
  // ters dönüşüm: tişört fotoğrafı tasarımın üstüne birebir hizalı gelsin (kırışık ve gölge tasarıma geçer)
  const det = A * D - B * C || 1;
  const inv = `matrix(${D / det},${-B / det},${-C / det},${A / det},${(C * F - D * E) / det},${(B * E - A * F) / det})`;
  const par = stretch ? "none" : "xMidYMid meet";
  return (
    <g transform={m}>
      <defs>
        {lookMode && <LookFilter id={fid} mode={lookMode} strength={look?.strength} />}
        <mask id={mid} maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" style={{ maskType: "alpha" }}>
          <svg x={ox} y={0} width={dw} height={dh} viewBox={trim ? `${trim.x} ${trim.y} ${trim.w} ${trim.h}` : undefined} preserveAspectRatio={par} overflow="hidden">
            {trim ? <image href={src} x={0} y={0} width={trim.W} height={trim.H} /> : <image href={src} x={0} y={0} width={dw} height={dh} preserveAspectRatio={par} />}
          </svg>
        </mask>
      </defs>
      {/* kumaş dokusu: kırışık gölgeleri ve ışık tasarımın üstüne işlenir (gerçek baskı gibi);
          tasarım + doku aynı grupta karışır, grup tasarımın şekliyle kırpılır */}
      <g mask={`url(#${mid})`} style={{ isolation: "isolate" }} filter={lookMode ? `url(#${fid})` : undefined} opacity={typeof look?.opacity === "number" ? look.opacity : undefined}>
        <svg x={ox} y={0} width={dw} height={dh} viewBox={trim ? `${trim.x} ${trim.y} ${trim.w} ${trim.h}` : undefined} preserveAspectRatio={par} overflow="hidden">
            {trim ? <image href={src} x={0} y={0} width={trim.W} height={trim.H} /> : <image href={src} x={0} y={0} width={dw} height={dh} preserveAspectRatio={par} />}
          </svg>
        <g transform={inv}>
          {shade && !lookMode ? (
            <>
              {/* kırışık gölgesi + ışığı (gerçek baskı gibi) ve hafif kumaş dokusu */}
              <image href={shade.dark} x={0} y={0} width={w} height={h} preserveAspectRatio="none" style={{ mixBlendMode: "multiply" }} />
              <image href={shade.light} x={0} y={0} width={w} height={h} preserveAspectRatio="none" style={{ mixBlendMode: "screen" }} opacity={0.7} />
              <image href={thumb} x={0} y={0} width={w} height={h} style={{ mixBlendMode: "soft-light" }} opacity={0.35} />
            </>
          ) : (
            <>
              <image href={thumb} x={0} y={0} width={w} height={h} style={{ mixBlendMode: "soft-light" }} opacity={0.85} />
              <image href={thumb} x={0} y={0} width={w} height={h} style={{ mixBlendMode: "multiply" }} opacity={0.25} />
            </>
          )}
        </g>
      </g>
    </g>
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
  ["metin", "Metin"],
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
  // her baskı alanı (Alan 1, 2…) ve her yerleşimin kendi çerçevesi
  const [amap, setAmap] = useState<AreaMap[]>(() => (it.areas.length ? it.areas : [{ corners: it.corners, placeCorners: it.placeCorners }]).map(mapOf));
  const [ai, setAi] = useState(0);
  // Genişlet kullanılan alan: tasarım alana esnetilerek yerleşir
  const [smap, setSmap] = useState<Record<string, boolean>[]>(() => (it.areas.length ? it.areas : [{ stretch: {} }]).map((a) => ({ ...((a as { stretch?: Record<string, boolean> }).stretch ?? {}) })));
  // Kayıtlı hal: büyütülmüş pencere "Onayla/Kaydet"e basılmadan kapatılırsa buna dönülür
  const saved = useRef<{ amap: AreaMap[]; smap: Record<string, boolean>[]; approved: boolean } | null>(null);
  if (saved.current === null) saved.current = { amap, smap, approved: it.approved };
  const stretchNow = !!smap[ai]?.[place];
  const corners = amap[ai]?.[place] ?? null;
  const setCorners = (n: number[][]) => setAmap((l) => l.map((m, i) => (i === ai ? { ...m, [place]: n } : m)));
  const quads = amap.map((m) => m[place]).filter((q): q is number[][] => !!q && q.length === 4);
  const [occ, setOcc] = useState<string | null>(null);
  const occAsked = useRef(false);
  // kolye/saç katmanı ekrandaki (kaydedilmemiş) alana göre hesaplanır; ayar durunca yenilenir
  const occTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const occSeq = useRef(0);
  const loadOcc = (quadsNow?: number[][][]) => {
    if (!design) return;
    if (occTimer.current) clearTimeout(occTimer.current);
    occTimer.current = setTimeout(() => {
      const seq = ++occSeq.current;
      occAsked.current = true;
      previewFetch({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId: it.id, designId: design, occluder: true, quads: quadsNow }),
      })
        .then(async (r) => {
          if (seq !== occSeq.current) return;
          if (r.ok && (r.headers.get("content-type") ?? "").startsWith("image/png")) setOcc(URL.createObjectURL(await r.blob()));
        })
        .catch(() => null);
    }, 700);
  };
  const [quickAt, setQuickAt] = useState("");
  const quick = quickAt === place + ":" + ai;
  const setQuick = (on: boolean) => setQuickAt(on ? place + ":" + ai : "");
  const [src, setSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [ver, setVer] = useState(0);
  const [err, setErr] = useState(false);
  const [zoom, setZoom] = useState(false);
  const old = useRef<string | null>(null);

  const shownKey = useRef("");
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    let dead = false;
    const n0 = nudges.current;
    // Tasarım ya da yerleşim değiştiyse eski görüntüyü hemen kaldır (yanlış tasarım ekranda kalmasın)
    const key = design + "|" + place;
    if (shownKey.current && shownKey.current !== key) {
      if (old.current) URL.revokeObjectURL(old.current);
      old.current = null;
      setSrc(null);
    }
    shownKey.current = key;
    setBusy(true);
    setErr(false);
    // Sıra beklerken iptal olan (eski tasarımın) istekler hiç gönderilmez; sıra boşuna dolmaz
    slot(() => {
      if (dead) return Promise.resolve(null);
      return previewFetch({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId: it.id, designId: design, cache: true, placement: place }),
      });
    })
      .then(async (r) => {
        if (dead || !r) return;
        if (r.ok && (r.headers.get("content-type") ?? "").startsWith("image/")) {
          const u = URL.createObjectURL(await r.blob());
          if (dead) return URL.revokeObjectURL(u);
          if (old.current) URL.revokeObjectURL(old.current);
          old.current = u;
          setSrc(u);
          setErr(false);
          if (nudges.current === n0) setQuick(false);
        } else setErr(true);
      })
      .catch(() => !dead && setErr(true))
      .finally(() => !dead && setBusy(false));
    return () => {
      dead = true;
    };
  }, [it.id, design, place, ver]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const [saving, setSaving] = useState(false);
  const [sizeBusy, setSizeBusy] = useState(false);
  const [edgeOpen, setEdgeOpen] = useState(false);
  const [inclApproved, setInclApproved] = useState(false);
  // minimalist / cep için ayrı onay: o yerleşim bu şablonda kaydedildi mi
  const [placeOk, setPlaceOk] = useState<Record<string, boolean>>(() => ({ ...(it.approvedPlaces ?? {}) }));
  const okHere = place === "buyuk" ? it.approved : !!placeOk[place];
  const placeName = place === "cep" ? "Cep" : place === "metin" ? "Metin" : "Minimalist";
  // önizleme yüklenirken ayar düğmesine basıldıysa, geç gelen eski önizleme ayar görünümünü kapatmasın
  const nudges = useRef(0);
  // ayar ekranda anında yapılır; kaydetme ve gerçek önizleme "Onayla"da
  // çok alanlı şablonda (renk tablosu): bir alanı ayarlamak bütün alanlara aynı oranda uygulanır
  const [allAreas, setAllAreas] = useState(false);
  const multi = amap.length > 1;
  // "Tüm alanlara uygula": seçili alanın boyu, konumu ve kenarları her tişörte kendi kutusunda birebir kopyalanır.
  // Kutu yeri: aynı sütundaki / satırdaki alanların ortanca sol-üst köşesi (tek tek oynanmış alan bozmaz).
  const unified = (src: AreaMap[], from: number): AreaMap[] => {
    const A = src[from]?.[place] as number[][] | undefined;
    if (!A || A.length !== 4) return src;
    const tl = src.map((m) => (m[place] as number[][] | undefined)?.[0] ?? null);
    const w = Math.hypot(A[1][0] - A[0][0], A[1][1] - A[0][1]) || 1;
    const h = Math.hypot(A[3][0] - A[0][0], A[3][1] - A[0][1]) || 1;
    const med = (v: number[]) => { const a = [...v].sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
    const anchor = (i: number) => {
      const p = tl[i];
      if (!p) return null;
      const col = tl.filter((q): q is number[] => !!q && Math.abs(q[0] - p[0]) < w / 2).map((q) => q[0]);
      const row = tl.filter((q): q is number[] => !!q && Math.abs(q[1] - p[1]) < h / 2).map((q) => q[1]);
      return [med(col), med(row)];
    };
    const a0 = anchor(from);
    if (!a0) return src;
    return src.map((m, i) => {
      const ai2 = anchor(i);
      if (i === from || !ai2) return m;
      const dx = ai2[0] - a0[0], dy = ai2[1] - a0[1];
      return { ...m, [place]: A.map(([x, y]) => [x + dx, y + dy]) };
    });
  };
  const toggleAll = (on: boolean) => {
    setAllAreas(on);
    if (!on || !multi || !corners) return;
    const next = unified(amap, ai);
    nudges.current++;
    setAmap(next);
    setSmap((l) => { const c2 = [...l]; while (c2.length < amap.length) c2.push({}); const st = !!c2[ai]?.[place]; return c2.map((m) => ({ ...m, [place]: st })); });
    setQuick(true);
    loadOcc(next.map((m) => (m[place] ?? m.buyuk) as number[][]));
    if (place === "buyuk" && it.approved) onApproved(it.id, false);
  };
  const nudge = (op: string) => {
    if (!corners) return;
    const one = (c: number[][]) => {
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
    // tek kenarı genişlet (tasarım bozulmaz: motor tasarımı oranını koruyarak alana sığdırır)
    const ext = (idx: number[], dx: number, dy: number) => c.map(([x, y], i) => (idx.includes(i) ? [x + dx, y + dy] : [x, y]));
    const n =
      op === "gen_sag" ? ext([1, 2], ux * 0.03, uy * 0.03) :
      op === "gen_sol" ? ext([0, 3], -ux * 0.03, -uy * 0.03) :
      op === "gen_ust" ? ext([0, 1], -vx * 0.03, -vy * 0.03) :
      op === "gen_alt" ? ext([2, 3], vx * 0.03, vy * 0.03) :
      op === "dar_sag" ? ext([1, 2], -ux * 0.03, -uy * 0.03) :
      op === "dar_sol" ? ext([0, 3], ux * 0.03, uy * 0.03) :
      op === "dar_ust" ? ext([0, 1], vx * 0.03, vy * 0.03) :
      op === "dar_alt" ? ext([2, 3], -vx * 0.03, -vy * 0.03) :
      op === "sol_don" ? rot(-1) : op === "sag_don" ? rot(1) :
      op === "buyut" ? sc(1.04) : op === "kucult" ? sc(1 / 1.04) : op === "yukari" ? mv(-vx * 0.02, -vy * 0.02) : op === "asagi" ? mv(vx * 0.02, vy * 0.02) : op === "sola" ? mv(-ux * 0.02, -uy * 0.02) : mv(ux * 0.02, uy * 0.02);
      return n;
    };
    const all = multi && allAreas;
    const base = all ? unified(amap, ai) : amap;
    const next = base.map((m, i) => (i === ai || (all && m[place]) ? { ...m, [place]: one((i === ai ? corners : m[place]) as number[][]) } : m));
    nudges.current++;
    setAmap(next);
    if (op.startsWith("gen_") || op.startsWith("dar_")) setSmap((l) => { const c2 = [...l]; while (c2.length < amap.length) c2.push({}); return c2.map((m, i) => (i === ai || all ? { ...m, [place]: true } : m)); });
    else if (all) setSmap((l) => { const c2 = [...l]; while (c2.length < amap.length) c2.push({}); const st = !!c2[ai]?.[place]; return c2.map((m) => ({ ...m, [place]: st })); });
    setQuick(true);
    loadOcc(next.map((m) => (m[place] ?? m.buyuk) as number[][]));
    if (place === "buyuk" && it.approved) onApproved(it.id, false); // ekranda; kaydedilmez, Kapat'ta geri gelir
  };
  const showQuick = quick && corners && it.thumb && corners && it.thumb && it.size && (ds.light || ds.dark);
  const view = (cls: string) =>
    showQuick ? (
      <div className={"relative " + cls}>
        <Quick it={it} quads={quads} ds={ds} place={place} active={ai} occ={occ} stretch={amap.map((_, i) => !!smap[i]?.[place])} />
      </div>
    ) : null;
  // Kaydetmeden kapatınca: ekranda yapılan ayarlar silinir, kayıtlı hal ve onay geri gelir
  const closeZoom = () => {
    setZoom(false);
    if (quick && saved.current) {
      setAmap(saved.current.amap);
      setSmap(saved.current.smap);
      setQuick(false);
      if (saved.current.approved && !it.approved) onApproved(it.id, true);
      setOcc(null);
    }
  };
  useEffect(() => {
    if (!zoom) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && closeZoom();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [zoom]);
  const btn = "h-8 min-w-8 cursor-pointer rounded-md border border-line-strong bg-white px-2 text-xs font-semibold hover:border-ink disabled:opacity-40";
  // ana ayar düğmeleri (boyut ve konum): biraz daha büyük, kolay basılsın
  const bigBtn = "h-10 min-w-10 cursor-pointer rounded-lg border border-line-strong bg-white px-2.5 text-base font-semibold hover:border-ink disabled:opacity-40";
  const [areaBusy, setAreaBusy] = useState(false);
  const renderControls = (big: boolean) => (
    <>
      <div className="flex flex-wrap items-center gap-1 text-[11px]">
        {amap.map((_, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setAi(i)}
            className={"h-7 cursor-pointer rounded-md border px-2 font-semibold " + (i === ai ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")}
          >
            Alan {i + 1}
          </button>
        ))}
        <button
          type="button"
          disabled={areaBusy || amap.length >= 6}
          onClick={async () => {
            setAreaBusy(true);
            const r = await addTemplateArea(it.id);
            setAreaBusy(false);
            if (r.ok && r.corners) {
              setAmap((l) => [...l, mapOf({ corners: r.corners!, placeCorners: {} })]);
              setSmap((l) => [...l, {}]);
              setAi(amap.length);
              setBusy(true);
              setVer((v) => v + 1);
            }
          }}
          className="h-7 cursor-pointer rounded-md border border-dashed border-accent px-2 font-semibold text-accent hover:bg-[#eef4ff] disabled:opacity-40"
          title="İkili / önlü-arkalı mockuplar için ikinci baskı alanı"
        >
          ＋ Baskı alanı ekle
        </button>
        {ai > 0 && (
          <button
            type="button"
            disabled={areaBusy}
            onClick={async () => {
              setAreaBusy(true);
              const r = await removeTemplateArea(it.id, ai);
              setAreaBusy(false);
              if (r.ok) {
                setAmap((l) => l.filter((_, i) => i !== ai));
                setSmap((l) => l.filter((_, i) => i !== ai));
                setAi(0);
                setBusy(true);
                setVer((v) => v + 1);
              }
            }}
            className="h-7 cursor-pointer rounded-md border border-line-strong px-2 text-warn hover:border-warn"
          >
            🗑 Alan {ai + 1}&apos;i sil
          </button>
        )}
      </div>
      {multi && (
        <label className="flex cursor-pointer items-center gap-2 self-start rounded-md border border-line-strong bg-white px-2 py-1 text-[11px] font-semibold">
          <input type="checkbox" checked={allAreas} onChange={(e) => toggleAll(e.target.checked)} className="cursor-pointer accent-[#1f2937]" />
          Tüm alanlara uygula — seçili alan ({ai + 1}) hepsine kopyalanır ({amap.length} alan)
        </label>
      )}
      <div className="flex flex-wrap items-center gap-1 text-[11px]">
        {big && <span className="w-14 text-muted">Boyut:</span>}
        <button type="button" className={big ? bigBtn : btn} onClick={() => nudge("buyut")} title="Oranı koruyarak büyüt">
          ＋ Büyüt
        </button>
        <button type="button" className={big ? bigBtn : btn} onClick={() => nudge("kucult")} title="Oranı koruyarak küçült">
          － Küçült
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1 text-[11px]">
        {big && <span className="w-14 text-muted">Konum:</span>}
        <button type="button" className={big ? bigBtn : btn} onClick={() => nudge("yukari")} title="Yukarı">↑</button>
        <button type="button" className={big ? bigBtn : btn} onClick={() => nudge("asagi")} title="Aşağı">↓</button>
        <button type="button" className={big ? bigBtn : btn} onClick={() => nudge("sola")} title="Sola">←</button>
        <button type="button" className={big ? bigBtn : btn} onClick={() => nudge("saga")} title="Sağa">→</button>
        <button type="button" className={big ? bigBtn : btn} onClick={() => nudge("sol_don")} title="Sola döndür (1°)">↺</button>
        <button type="button" className={big ? bigBtn : btn} onClick={() => nudge("sag_don")} title="Sağa döndür (1°)">↻</button>
      </div>
      {stretchNow && (
        <button
          type="button"
          className={btn + " self-start"}
          title="Esnetmeyi kapat: tasarım kendi oranıyla sığar"
          onClick={() => {
            nudges.current++;
            setSmap((l) => l.map((m, i) => (i === ai || (multi && allAreas) ? { ...m, [place]: false } : m)));
            setQuick(true);
          }}
        >
          Oranı koru (esnetmeyi kapat)
        </button>
      )}
      <button
        type="button"
        onClick={() => setEdgeOpen((v) => !v)}
        className="self-start cursor-pointer text-[11px] font-semibold text-muted hover:text-ink"
      >
        {edgeOpen ? "▾" : "▸"} Kenarları ayrı ayarla (genişlet / daralt)
      </button>
      {edgeOpen && (
        <div className="flex flex-col gap-1 rounded-md bg-[#f6f7f9] p-1.5">
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            <span className="w-14 text-muted">Genişlet{stretchNow ? " (esner)" : ""}:</span>
            <button type="button" className={btn} onClick={() => nudge("gen_sol")} title="Sol kenarı genişlet">⇤ Sol</button>
            <button type="button" className={btn} onClick={() => nudge("gen_sag")} title="Sağ kenarı genişlet">Sağ ⇥</button>
            <button type="button" className={btn} onClick={() => nudge("gen_ust")} title="Üst kenarı genişlet">⤒ Üst</button>
            <button type="button" className={btn} onClick={() => nudge("gen_alt")} title="Alt kenarı genişlet">⤓ Alt</button>
          </div>
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            <span className="w-14 text-muted">Daralt:</span>
            <button type="button" className={btn} onClick={() => nudge("dar_sol")} title="Sol kenarı içeri al">Sol ⇥</button>
            <button type="button" className={btn} onClick={() => nudge("dar_sag")} title="Sağ kenarı içeri al">⇤ Sağ</button>
            <button type="button" className={btn} onClick={() => nudge("dar_ust")} title="Üst kenarı aşağı al">⤓ Üst</button>
            <button type="button" className={btn} onClick={() => nudge("dar_alt")} title="Alt kenarı yukarı al">⤒ Alt</button>
          </div>
        </div>
      )}
      <button
        type="button"
        disabled={busy || saving}
        onClick={async () => {
          setSaving(true);
          if (place === "buyuk" && it.approved && !quick) {
            const r = await approveTemplate(it.id, false);
            if (r.ok) {
              onApproved(it.id, false);
              if (saved.current) saved.current = { ...saved.current, approved: false };
            }
          } else {
            const list = amap.map((m, i) => ({ corners: m[place] as number[][], stretch: !!smap[i]?.[place] }));
            const r = multi && allAreas && list.every((x) => x.corners?.length === 4)
              ? await saveApproveTemplateAll(it.id, list, place)
              : corners ? await saveApproveTemplate(it.id, corners, place, ai, stretchNow) : { ok: false };
            if (r.ok) {
              saved.current = { amap, smap, approved: place === "buyuk" ? true : (saved.current?.approved ?? it.approved) };
              if (place === "buyuk") onApproved(it.id, true);
              else setPlaceOk((m) => ({ ...m, [place]: true }));
              if (quick) {
                setBusy(true);
                setVer((v) => v + 1);
              }
            }
          }
          setSaving(false);
        }}
        className={"h-9 cursor-pointer rounded-lg text-sm font-semibold disabled:opacity-50 " + (okHere ? "border border-line-strong bg-white" : "bg-[#3fb27f] text-white")}
      >
        {saving
          ? "Kaydediliyor…"
          : place !== "buyuk"
            ? quick
              ? `✓ ${placeName} alanını kaydet`
              : okHere
                ? `${placeName} alanı (büyüğü etkilemez)`
                : `✓ ${placeName} alanını onayla`
            : it.approved && !quick
              ? "Onayı kaldır"
              : quick
                ? "✓ Onayla (kaydet)"
                : "✓ Onayla"}
      </button>
      {ai === 0 && (
        <div className="flex flex-col gap-1">
        <button
          type="button"
          disabled={busy || saving || quick || sizeBusy}
          onClick={async () => {
            const name = place === "cep" ? "cep" : place === "orta" ? "minimalist" : place === "metin" ? "metin" : "büyük";
            const kime = place === "buyuk" ? `aynı çekim türündeki (${KIND[it.kind] ?? it.kind}) bütün şablonlara` : "diğer bütün şablonlara";
            const onayli = inclApproved ? "ONAYLILAR DAHİL" : "onaylılar hariç";
            if (!window.confirm(`Bu şablondaki ${name} alanının BOYU ve KONUMU ${kime} (${onayli}) uygulansın mı? Onların mevcut ${name} ayarı bununla değişir (eski hali yedekte saklanır); sonra farklı duranları tek tek düzeltirsin.`)) return;
            setSizeBusy(true);
            const r = await applyPlaceSizeToAll(it.id, place, inclApproved);
            setSizeBusy(false);
            window.alert(r.ok ? `${r.count} şablona uygulandı${r.skipped ? `, ${r.skipped} onaylı şablona dokunulmadı` : ""}. Sayfa yenileniyor.` : r.message ?? "Olmadı");
            if (r.ok) window.location.reload();
          }}
          title={quick ? "Önce bu alanı kaydet" : place === "buyuk" ? "Bu şablonun büyük alanının boy ve konumunu aynı çekim türündeki şablonlara uygular" : "Bu şablonun alanının boy ve konumunu diğer şablonlara uygular"}
          className="h-8 w-full cursor-pointer whitespace-nowrap rounded-lg border border-[#2f6fdb] bg-[#2f6fdb] px-2 text-[11px] font-semibold text-white hover:bg-[#2459b8] disabled:cursor-default disabled:border-[#c9d6ee] disabled:bg-[#e9eef8] disabled:text-[#7d8aa3]"
        >
          {sizeBusy ? "Uygulanıyor…" : "⇲ Hepsine uygula (boy + konum)"}
        </button>
        <label className="flex self-start cursor-pointer items-center gap-1 text-[11px] text-muted" title="İşaretliyse onaylı şablonlar da değişir; işaretsizse onaylılara dokunulmaz">
          <input type="checkbox" checked={inclApproved} onChange={(e) => setInclApproved(e.target.checked)} className="h-3.5 w-3.5" />
          onaylılar da
        </label>
        </div>
      )}
    </>
  );
  return (
    <div className={"flex flex-col gap-2 rounded-xl border-2 bg-white p-2 " + (okHere ? "border-[#3fb27f]" : "border-line")}>
      <div className="relative aspect-square overflow-hidden rounded-lg bg-[#f2f3f5]">
        {/* önizleme gelene kadar şablon fotoğrafı görünür (boş beyaz kutu yok) */}
        {!src && it.thumb && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={it.thumb} alt="" className="absolute inset-0 h-full w-full object-cover" />
        )}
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
            <Quick it={it} quads={quads} ds={ds} place={place} active={ai} occ={occ} stretch={amap.map((_, i) => !!smap[i]?.[place])} />
          </div>
        )}
        {/* HIZ: gerçek önizleme gelene kadar kayıtlı alanla anında görünüm (gerçeği gelince yerini alır) */}
        {busy && !showQuick && quads.length > 0 && it.thumb && it.size && (ds.light || ds.dark) && (
          <div className="absolute inset-0">
            <Quick it={it} quads={quads} ds={ds} place={place} active={ai} stretch={amap.map((_, i) => !!smap[i]?.[place])} />
            <span className="absolute bottom-1.5 left-1.5 rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold">⚡ hızlı görünüm · gerçeği hazırlanıyor…</span>
          </div>
        )}
        {(busy || err) && !showQuick && !(busy && quads.length > 0 && it.thumb && it.size && (ds.light || ds.dark)) && (
          <span className="absolute inset-x-3 top-1/2 -translate-y-1/2 rounded bg-white/90 py-1 text-center text-xs font-semibold">
            {busy ? "⏳ Hazırlanıyor…" : "Olmadı"}
          </span>
        )}
        {showQuick && <span className="absolute bottom-1.5 left-1.5 rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold">⚡ ayar görünümü · Onayla deyince kaydedilir</span>}
        {okHere ? (
          <span className="absolute right-1.5 top-1.5 rounded bg-[#3fb27f] px-1.5 py-0.5 text-[11px] font-bold text-white">✓ {place === "buyuk" ? "Onaylı" : `${placeName} onaylı`}</span>
        ) : place !== "buyuk" ? (
          <span className="absolute right-1.5 top-1.5 rounded bg-[#9aa1ad] px-1.5 py-0.5 text-[11px] font-bold text-white">{placeName} ayarlanmadı</span>
        ) : null}
      </div>
      <div className="flex items-center gap-1 text-xs font-semibold">
        <span className="min-w-0 flex-1 truncate">
          {it.color || it.name} <span className="font-normal text-muted">· {KIND[it.kind] ?? it.kind}</span>
        </span>
        {([["buyuk", "B", "Büyük"], ["orta", "M", "Minimalist"], ["cep", "C", "Cep"], ["metin", "T", "Metin"]] as const).map(([k, l, n]) => {
          const ok = k === "buyuk" ? it.approved : !!placeOk[k];
          return (
            <span
              key={k}
              title={`${n}: ${ok ? "onaylı" : "ayarlanmadı"}`}
              className={"flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold " + (ok ? "bg-[#3fb27f] text-white" : "bg-[#e6e8ec] text-[#8a909b]") + (k === place ? " ring-2 ring-ink ring-offset-1" : "")}
            >
              {l}
            </span>
          );
        })}
      </div>
      {renderControls(false)}
      {zoom && (src || showQuick) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={closeZoom}>
          <div className="flex max-h-full flex-col gap-2 overflow-y-auto rounded-xl bg-white p-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 text-sm font-semibold">
              <span>
                {it.color || it.name} · {KIND[it.kind] ?? it.kind} {(busy || showQuick) && <span className="font-normal text-muted">· {showQuick ? "⚡ ayar görünümü" : "⏳ yenileniyor…"}</span>}
              </span>
              <button type="button" onClick={closeZoom} className="cursor-pointer rounded-md border border-line-strong px-2 py-0.5">
                ✕ Kapat
              </button>
            </div>
            {/* Görüntü kutusu hep aynı boyda: ayar görünümü ile gerçek önizleme arasında pencere büyüyüp küçülmez, düğmeler yerinden oynamaz */}
            <div className="relative aspect-square h-[calc(100vh-420px)] max-w-full self-center overflow-hidden rounded-lg bg-[#f2f3f5]">
              {showQuick ? (
                view("h-full w-full")
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={src!} alt={it.name} className={"h-full w-full object-contain " + (busy ? "opacity-60" : "")} />
              )}
            </div>
            <div className="flex flex-col gap-2">{renderControls(true)}</div>
          </div>
        </div>
      )}
    </div>
  );
}

export function ApproveGrid({ items, designs, single }: { items: ApproveItem[]; designs: { id: string; label: string }[]; single?: boolean }) {
  const [list, setList] = useState(items);
  const [design, setDesignRaw] = useState(designs[0]?.id ?? "");
  const [place, setPlaceRaw] = useState("buyuk");
  // Sayfa yenilenince (yayın, F5) seçili yerleşim ve deneme tasarımı kaybolmasın
  useEffect(() => {
    try {
      const p = localStorage.getItem("podOnayPlace");
      const d = localStorage.getItem("podOnayDesign");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (p && ["buyuk", "orta", "cep", "metin"].includes(p)) setPlaceRaw(p);
      if (d && designs.some((x) => x.id === d)) setDesignRaw(d);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setPlace = (p: string) => {
    setPlaceRaw(p);
    try { localStorage.setItem("podOnayPlace", p); } catch {}
  };
  const setDesign = (d: string) => {
    setDesignRaw(d);
    try { localStorage.setItem("podOnayDesign", d); } catch {}
  };
  const [ds, setDs] = useState<{ light: string | null; dark: string | null }>({ light: null, dark: null });
  useEffect(() => {
    let dead = false;
    if (!design) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDs({ light: null, dark: null }); // eski tasarım hızlı görünümde görünmesin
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
  if (!designs.length) return <p className="text-sm text-muted">Deneme için en az bir tişört tasarımı lazım (Tasarım Stüdyosu’ndan üret).</p>;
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
          <b>{place === "buyuk" ? done : list.filter((x) => x.approvedPlaces?.[place]).length}</b> / {list.length} {place === "buyuk" ? "onaylı" : place === "cep" ? "cep onaylı" : place === "metin" ? "metin onaylı" : "minimalist onaylı"}
        </span>
      </div>
      <div className={single ? "grid max-w-[560px] grid-cols-1 gap-3" : "grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3"}>
        {list.map((it) => (
          <Card key={it.id} it={it} design={design} place={place} ds={ds} onApproved={(id, v) => setList((l) => l.map((x) => (x.id === id ? { ...x, approved: v } : x)))} />
        ))}
      </div>
    </div>
  );
}
