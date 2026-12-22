"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { saveTemplateArea } from "../actions";

type Area = { rect: number[] | null; angle: number; folded: boolean; print_scale: number; fill?: boolean; corners?: number[][] | null };
type Drag = { mode: "new" | "move" | "tl" | "tr" | "bl" | "br" | "c0" | "c1" | "c2" | "c3" | "e0" | "e1" | "e2" | "e3" | "cmove" | "rot"; x: number; y: number; r: number[]; c?: number[][] };

/** dikdörtgen + açı → 4 köşe (sol-üst, sağ-üst, sağ-alt, sol-alt) */
function rectCorners(r: number[], angle: number): number[][] {
  const [x0, y0, x1, y1] = r;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const a = (angle * Math.PI) / 180;
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ].map(([x, y]) => [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)]);
}
/** çerçeve içindeki (u,v) noktası: 4 köşeden çift doğrusal */
function lerpQuad(c: number[][], u: number, v: number) {
  const [tl, tr, br, bl] = c;
  const top = [tl[0] + (tr[0] - tl[0]) * u, tl[1] + (tr[1] - tl[1]) * u];
  const bot = [bl[0] + (br[0] - bl[0]) * u, bl[1] + (br[1] - bl[1]) * u];
  return [top[0] + (bot[0] - top[0]) * v, top[1] + (bot[1] - top[1]) * v];
}
type FillInfo = { u0: number; u1: number; v0: number; v1: number };
function innerQuad(c: number[][], f: FillInfo) {
  return [lerpQuad(c, f.u0, f.v0), lerpQuad(c, f.u1, f.v0), lerpQuad(c, f.u1, f.v1), lerpQuad(c, f.u0, f.v1)];
}
/** köşeleri merkez etrafında derece kadar döndür */
function rotateCorners(c: number[][], deg: number) {
  const c0 = [c.reduce((a, q) => a + q[0], 0) / 4, c.reduce((a, q) => a + q[1], 0) / 4];
  const a = (deg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  return c.map(([x, y]) => [c0[0] + (x - c0[0]) * ca - (y - c0[1]) * sa, c0[1] + (x - c0[0]) * sa + (y - c0[1]) * ca]);
}
/** çerçevenin şu anki açısı (üst kenarın eğimi), derece */
function cornersAngle(c: number[][]) {
  return (Math.atan2(c[1][1] - c[0][1], c[1][0] - c[0][0]) * 180) / Math.PI;
}
/** döndürme tutamacı: üst kenarın ortasından dışarı doğru */
function rotHandle(c: number[][], hs: number) {
  const [tl, tr, , bl] = c;
  const m = [(tl[0] + tr[0]) / 2, (tl[1] + tr[1]) / 2];
  const up = [tl[0] - bl[0], tl[1] - bl[1]];
  const L = Math.hypot(up[0], up[1]) || 1;
  return { m, h: [m[0] + (up[0] / L) * hs * 3, m[1] + (up[1] / L) * hs * 3] };
}
function bbox(c: number[][]) {
  const xs = c.map((q) => q[0]);
  const ys = c.map((q) => q[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round);
}
function inPoly(p: { x: number; y: number }, poly: number[][]) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

export function AreaEditor(props: {
  id: string;
  src: string;
  color: string;
  init: Area;
  baseCfg: { areas?: Record<string, unknown>[]; hide?: unknown };
  designs: { id: string; label: string; img: string | null }[];
}) {
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [rect, setRect] = useState<number[] | null>(props.init.rect);
  const [angle, setAngle] = useState(props.init.angle);
  const [folded, setFolded] = useState(props.init.folded);
  const [scale, setScale] = useState(props.init.print_scale || 1);
  // her zaman doğrudan tasarımla: çerçeve = tasarımın kendisi
  const [fill, setFill] = useState(true);
  const [corners, setCorners] = useState<number[][] | null>(props.init.corners ?? (props.init.rect ? rectCorners(props.init.rect, props.init.angle || 0) : null));
  const [fillInfo, setFillInfo] = useState<{ f: FillInfo; at: string; d: string } | null>(null);
  const [design, setDesign] = useState(props.designs[0]?.id ?? "");
  // seçili tasarımın şeffaf kenarı kırpılmış hali (motor da böyle kırpıyor): editörde canlı gösterim için
  const [dimg, setDimg] = useState<{ url: string; w: number; h: number } | null>(null);
  // ince ayar: ← → ok tuşları 0,1° (Shift ile 1°) döndürür; yazı kutusundayken çalışmaz
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA")) return;
      e.preventDefault();
      const step = (e.shiftKey ? 1 : 0.1) * (e.key === "ArrowLeft" ? -1 : 1);
      setCorners((c) => (c ? rotateCorners(c, step) : c));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const dsrc = props.designs.find((x) => x.id === design)?.img ?? null;
  useEffect(() => {
    if (!dsrc) return;
    let dead = false;
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => {
      if (dead) return;
      try {
        const cv = document.createElement("canvas");
        const k = Math.min(1, 900 / Math.max(im.naturalWidth, im.naturalHeight));
        cv.width = Math.round(im.naturalWidth * k);
        cv.height = Math.round(im.naturalHeight * k);
        const g = cv.getContext("2d")!;
        g.drawImage(im, 0, 0, cv.width, cv.height);
        const px = g.getImageData(0, 0, cv.width, cv.height).data;
        let x0 = cv.width, y0 = cv.height, x1 = -1, y1 = -1;
        for (let y = 0; y < cv.height; y++)
          for (let x = 0; x < cv.width; x++)
            if (px[(y * cv.width + x) * 4 + 3] > 20) {
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
              if (y < y0) y0 = y;
              if (y > y1) y1 = y;
            }
        if (x1 < 0) return setDimg({ url: im.src, w: im.naturalWidth, h: im.naturalHeight });
        const out = document.createElement("canvas");
        out.width = x1 - x0 + 1;
        out.height = y1 - y0 + 1;
        out.getContext("2d")!.drawImage(cv, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
        setDimg({ url: out.toDataURL("image/png"), w: out.width, h: out.height });
      } catch {
        setDimg({ url: im.src, w: im.naturalWidth, h: im.naturalHeight });
      }
    };
    im.onerror = () => {
      // kırpma için izin gelmezse kırpmadan göster
      if (dead) return;
      const im2 = new Image();
      im2.onload = () => !dead && setDimg({ url: dsrc, w: im2.naturalWidth, h: im2.naturalHeight });
      im2.src = dsrc;
    };
    im.src = dsrc;
    return () => {
      dead = true;
    };
  }, [dsrc]);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [saving, start] = useTransition();
  const drag = useRef<Drag | null>(null);
  const svg = useRef<SVGSVGElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  // fotoğraf sayfa hazır olmadan önbellekten yüklendiyse onLoad kaçar: boyutu elle al
  useEffect(() => {
    const im = imgRef.current;
    if (im && im.complete && im.naturalWidth && !nat) setNat({ w: im.naturalWidth, h: im.naturalHeight });
  }, [nat]);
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
    if (fill && corners) {
      const rh = rotHandle(corners, hs);
      if (Math.hypot(p.x - rh.h[0], p.y - rh.h[1]) < hs * 1.2) return void (drag.current = { mode: "rot", x: p.x, y: p.y, r: [], c: corners.map((q) => [...q]) });
      const k = corners.findIndex(([x, y]) => Math.abs(p.x - x) < hs * 1.4 && Math.abs(p.y - y) < hs * 1.4);
      // tasarım seçiliyse çerçeve = tasarımın kendisi: tutunca önce tasarımın görünen sınırına oturur
      const base = live ? innerQuad(corners, live) : corners.map((q) => [...q]);
      if (k >= 0) {
        if (live) setCorners(base);
        return void (drag.current = { mode: (`c${k}` as Drag["mode"]), x: p.x, y: p.y, r: [], c: base });
      }
      const mids = corners.map((q, i) => [(q[0] + corners[(i + 1) % 4][0]) / 2, (q[1] + corners[(i + 1) % 4][1]) / 2]);
      const e2 = mids.findIndex(([x, y]) => Math.abs(p.x - x) < hs * 1.3 && Math.abs(p.y - y) < hs * 1.3);
      if (e2 >= 0) {
        if (live) setCorners(base);
        return void (drag.current = { mode: (`e${e2}` as Drag["mode"]), x: p.x, y: p.y, r: [], c: base });
      }
      if (inPoly(p, corners)) return void (drag.current = { mode: "cmove", x: p.x, y: p.y, r: [], c: corners.map((q) => [...q]) });
    }
    if (rect && !fill) {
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
    // çerçeve köşeleri tek tek kırpılmaz (kırpılınca şekli bozulup tasarım eğri basılıyordu):
    // fotoğrafın dışına biraz taşabilir; motor zaten yalnızca tişörtün üstüne basar
    const lx = (v: number) => Math.max(-nat.w * 0.5, Math.min(nat.w * 1.5, v));
    const ly = (v: number) => Math.max(-nat.h * 0.5, Math.min(nat.h * 1.5, v));
    const [x0, y0, x1, y1] = d.r;
    const dx = p.x - d.x;
    const dy = p.y - d.y;
    if (d.c && d.mode === "rot") {
      // Canva gibi: üstteki tutamaçtan çevir, tasarım merkezinden döner
      const c0 = [d.c.reduce((a, q) => a + q[0], 0) / 4, d.c.reduce((a, q) => a + q[1], 0) / 4];
      // hassas: 1° adım ve ölü bölge yok, fare ne kadar giderse o kadar döner (0,1° hassasiyet).
      // Shift basılıysa 15°'lik adımlar. İnce ayar için ok tuşları / ±0,1° düğmeleri var.
      let deg = ((Math.atan2(p.y - c0[1], p.x - c0[0]) - Math.atan2(d.y - c0[1], d.x - c0[0])) * 180) / Math.PI;
      if (deg > 180) deg -= 360;
      if (deg < -180) deg += 360;
      deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg * 10) / 10;
      return setCorners(rotateCorners(d.c, deg));
    }
    if (d.c && d.mode === "cmove") {
      // bütün çerçeve birlikte kayar; merkezi fotoğrafın içinde kalır
      const c0 = [d.c.reduce((a, q) => a + q[0], 0) / 4, d.c.reduce((a, q) => a + q[1], 0) / 4];
      const mx = Math.max(-c0[0], Math.min(nat.w - c0[0], dx));
      const my = Math.max(-c0[1], Math.min(nat.h - c0[1], dy));
      return setCorners(fitShift(d.c.map(([x, y]) => [x + mx, y + my])));
    }
    if (d.c && dimg && (d.mode.startsWith("e") || /^c\d$/.test(d.mode))) {
      // TASARIM GİBİ (Mockup Studio / Canva): oran kilitli, tasarım hiç bozulmaz.
      // Hangi kenarı/köşeyi çekersen o yöne büyür-küçülür; karşı kenar/köşe yerinde kalır.
      const c = d.c;
      const ux = c[1][0] - c[0][0], uy = c[1][1] - c[0][1];
      const vx = c[3][0] - c[0][0], vy = c[3][1] - c[0][1];
      const W = Math.hypot(ux, uy) || 1, H = Math.hypot(vx, vy) || 1;
      const u = [ux / W, uy / W], v = [vx / H, vy / H];
      const r = dimg.h / dimg.w;
      const ds = dx * u[0] + dy * u[1], dt = dx * v[0] + dy * v[1];
      const MIN = 30;
      let s0 = 0, s1 = W, t0 = 0, t1 = H;
      if (d.mode.startsWith("e")) {
        const k = Number(d.mode.slice(1)); // 0 üst, 1 sağ, 2 alt, 3 sol
        if (k === 0 || k === 2) {
          const nh = Math.max(MIN, k === 0 ? H - dt : H + dt);
          const nw = nh / r;
          if (k === 0) t0 = H - nh; else t1 = nh;
          s0 = W / 2 - nw / 2; s1 = W / 2 + nw / 2;
        } else {
          const nw = Math.max(MIN, k === 3 ? W - ds : W + ds);
          const nh = nw * r;
          if (k === 3) s0 = W - nw; else s1 = nw;
          t0 = 0; t1 = nh; // üst kenar (yakaya uzaklık) yerinde kalır
        }
      } else {
        const k = Number(d.mode.slice(1)); // 0 sol-üst, 1 sağ-üst, 2 sağ-alt, 3 sol-alt
        const sx = k === 0 || k === 3 ? -1 : 1, sy = k === 0 || k === 1 ? -1 : 1;
        // köşegen yönünde ne kadar çekildi
        const grow = (sx * ds + sy * dt * r) / (1 + r * r);
        const nw = Math.max(MIN, W + grow * 1), nh = nw * r;
        if (sx < 0) s0 = W - nw; else s1 = nw;
        if (sy < 0) t0 = H - nh; else t1 = nh;
      }
      const at = (ss: number, tt: number) => [lx(c[0][0] + ss * u[0] + tt * v[0]), ly(c[0][1] + ss * u[1] + tt * v[1])];
      return setCorners(fitBetween(c, [at(s0, t0), at(s1, t0), at(s1, t1), at(s0, t1)]));
    }
    if (d.c && d.mode.startsWith("e")) {
      // kenar: sadece o kenar, kendi dik yönünde (çerçeve dönük olsa da) içeri/dışarı gider
      const k = Number(d.mode.slice(1));
      const a = d.c[k], b = d.c[(k + 1) % 4];
      const oa = d.c[(k + 2) % 4], ob = d.c[(k + 3) % 4];
      const n0 = [(a[0] + b[0]) / 2 - (oa[0] + ob[0]) / 2, (a[1] + b[1]) / 2 - (oa[1] + ob[1]) / 2];
      const nl = Math.hypot(n0[0], n0[1]) || 1;
      const n = [n0[0] / nl, n0[1] / nl];
      const t = Math.max(-nl * 0.85, dx * n[0] + dy * n[1]);
      return setCorners(d.c.map((q, i) => (i === k || i === (k + 1) % 4 ? [lx(q[0] + n[0] * t), ly(q[1] + n[1] * t)] : q)));
    }
    if (d.c && d.mode.startsWith("c")) {
      // köşe: sadece tutulan köşenin iki kenarı gider, karşı köşe ve diğer kenarlar yerinde kalır
      // (çerçeve kendi açısında; en ve boy ayrı ayrı değişir)
      const k = Number(d.mode.slice(1));
      const c = d.c;
      const ux = c[1][0] - c[0][0], uy = c[1][1] - c[0][1];
      const vx = c[3][0] - c[0][0], vy = c[3][1] - c[0][1];
      const W = Math.hypot(ux, uy) || 1, H = Math.hypot(vx, vy) || 1;
      const u = [ux / W, uy / W], v = [vx / H, vy / H];
      const px = c[k][0] + dx - c[0][0], py = c[k][1] + dy - c[0][1];
      const s = px * u[0] + py * u[1], t = px * v[0] + py * v[1];
      let s0 = 0, s1 = W, t0 = 0, t1 = H;
      const MIN = 20;
      if (k === 0 || k === 3) s0 = Math.min(s, s1 - MIN);
      else s1 = Math.max(s, s0 + MIN);
      if (k === 0 || k === 1) t0 = Math.min(t, t1 - MIN);
      else t1 = Math.max(t, t0 + MIN);
      const at = (ss: number, tt: number) => [lx(c[0][0] + ss * u[0] + tt * v[0]), ly(c[0][1] + ss * u[1] + tt * v[1])];
      return setCorners([at(s0, t0), at(s1, t0), at(s1, t1), at(s0, t1)]);
    }
    if (d.mode === "new" && fill) {
      const r = [d.x, d.y, cx(p.x), cy(p.y)];
      setRect(r);
      return setCorners(rectCorners([Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])], 0));
    }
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
    const wasFill = drag.current?.mode === "rot" || drag.current?.mode?.startsWith("c") || drag.current?.mode?.startsWith("e") || (fill && drag.current?.mode === "new");
    drag.current = null;
    if (fill && corners) {
      const xs = corners.map((q) => q[0]);
      const ys = corners.map((q) => q[1]);
      if (Math.max(...xs) - Math.min(...xs) < 10 || Math.max(...ys) - Math.min(...ys) < 10) setCorners(null);
      else setRect([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round));
      if (wasFill) return;
    }
    if (rect) {
      const r = [Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])].map(Math.round);
      setRect(r[2] - r[0] < 10 || r[3] - r[1] < 10 ? null : r);
    }
  };

  const cfgNow = () => {
    const c = structuredClone(props.baseCfg) as { areas?: Record<string, unknown>[] };
    const areas = c.areas?.length ? c.areas : [{ type: "tisort", align: "top" }];
    areas[0] = fill && corners
      ? { ...areas[0], rect: bbox(corners), angle: 0, folded: false, print_scale: 1, fill: true, corners: corners.map((q) => q.map(Math.round)) }
      : { ...areas[0], rect, angle, folded, print_scale: scale, fill: false };
    c.areas = areas;
    return c;
  };

  const ok = fill ? !!corners : !!rect;
  // motorla aynı hesap: tasarım çerçeveye oranı korunarak en büyük boyda, ortada ve üstten
  const live: FillInfo | null = (() => {
    if (!fill || !corners || !dimg) return null;
    // motor bu çerçeve ve bu tasarımla denendiyse onun yerleşimi (kesilmesin diye küçültme dahil) aynen gösterilir
    if (fillInfo && fillInfo.d === design && fillInfo.at === JSON.stringify(corners)) return fillInfo.f;
    const [tl, tr, br, bl] = corners;
    const fw = (Math.hypot(tr[0] - tl[0], tr[1] - tl[1]) + Math.hypot(br[0] - bl[0], br[1] - bl[1])) / 2;
    const fh = (Math.hypot(bl[0] - tl[0], bl[1] - tl[1]) + Math.hypot(br[0] - tr[0], br[1] - tr[1])) / 2;
    // her tasarım aynı genişlikte: genişlik = çerçeve genişliği, boy tasarıma göre (aşağı uzayabilir)
    // motorla aynı: çerçeveye sığdır (oran korunur, üstten ve ortadan)
    const nhFull = (dimg.h * fw) / dimg.w;
    const k = Math.min(1, fh / nhFull);
    const u0 = (1 - k) / 2;
    return { u0, u1: 1 - u0, v0: 0, v1: (nhFull * k) / fh };
  })();
  const liveQuad = live && corners ? innerQuad(corners, live) : null;
  // tasarım seçilince turuncu çerçeve tasarımın kendisine oturur (çerçeve = tasarım, arada boşluk kalmaz)
  useEffect(() => {
    if (drag.current || !live || !corners) return;
    if (!(live.u0 > 0.003 || live.v1 < 0.997)) return;
    const id = requestAnimationFrame(() => setCorners(innerQuad(corners, live)));
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live?.u0, live?.v1, dimg?.url]);

  // kolye, saç, takı gibi tasarımın ÜSTÜNDE kalan şeyler: motorun maskesiyle şeffaf katman
  const [occ, setOcc] = useState<string | null>(null);
  const occBusy = useRef(false);
  const loadOcc = async () => {
    if (occBusy.current || !design || !(fill && corners)) return;
    occBusy.current = true;
    try {
      const res = await fetch("/api/mockups/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId: props.id, designId: design, cfg: cfgNow(), color: props.color, occluder: true }),
        signal: AbortSignal.timeout(90_000),
      });
      if ((res.headers.get("content-type") ?? "").startsWith("image/png")) {
        const u = URL.createObjectURL(await res.blob());
        setOcc((old) => {
          if (old) URL.revokeObjectURL(old);
          return u;
        });
      }
    } catch {
      // katman gelmezse editör yine çalışır
    } finally {
      occBusy.current = false;
    }
  };
  // tişörtün alt sınırı (her sütunda): kolye katmanında alttan yukarı ilk tişört pikseli
  const bottomRef = useRef<{ w: number; h: number; b: Int32Array } | null>(null);
  /** tasarımın alt kenarı tişörtün altını geçiyorsa ne kadar geçtiği (0 = sığıyor) */
  const overBottom = (c: number[][]) => {
    const bm = bottomRef.current;
    if (!bm || !nat) return 0;
    let worst = 0;
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const x = c[3][0] + (c[2][0] - c[3][0]) * t, y = c[3][1] + (c[2][1] - c[3][1]) * t;
      const cx = Math.round((x / nat.w) * bm.w);
      if (cx < 0 || cx >= bm.w) continue;
      const lim = ((bm.b[cx] + 1) / bm.h) * nat.h - nat.h * 0.006;
      worst = Math.max(worst, y - lim);
    }
    return worst;
  };
  const [limitHit, setLimitHit] = useState(false);
  /** büyütmede: tişörtün altına sığacak kadar üst-ortadan küçült */
  const fitScale = (c: number[][]) => {
    if (overBottom(c) <= 0) return c;
    const a = [(c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2];
    let lo = 0.2, hi = 1;
    for (let i = 0; i < 18; i++) {
      const m = (lo + hi) / 2;
      const t = c.map(([x, y]) => [a[0] + (x - a[0]) * m, a[1] + (y - a[1]) * m]);
      if (overBottom(t) > 0) hi = m;
      else lo = m;
    }
    setLimitHit(true);
    return c.map(([x, y]) => [a[0] + (x - a[0]) * lo, a[1] + (y - a[1]) * lo]);
  };
  /** kenardan/köşeden büyütmede: tişörtün altına değdiği yerde durur (oran bozulmaz) */
  const fitBetween = (from: number[][], to: number[][]) => {
    if (overBottom(to) <= 0) return to;
    if (overBottom(from) > 0) return to.length ? fitScale(to) : to;
    let lo = 0, hi = 1;
    const mix = (m: number) => from.map((q, i) => [q[0] + (to[i][0] - q[0]) * m, q[1] + (to[i][1] - q[1]) * m]);
    for (let i = 0; i < 18; i++) {
      const m = (lo + hi) / 2;
      if (overBottom(mix(m)) > 0) hi = m;
      else lo = m;
    }
    setLimitHit(true);
    return mix(lo);
  };
  /** taşımada: tişörtün altını geçmeyecek kadar yukarıda tut */
  const fitShift = (c: number[][]) => {
    const o = overBottom(c);
    if (o <= 0) return c;
    setLimitHit(true);
    return c.map(([x, y]) => [x, y - o]);
  };
  // fare tekerleği çerçevenin üstündeyken: tasarım üst-orta noktasından büyür/küçülür (oran korunur)
  useEffect(() => {
    const el = svg.current;
    if (!el || !fill || !corners || !nat) return;
    const onWheel = (e: WheelEvent) => {
      const b = el.getBoundingClientRect();
      const p = { x: ((e.clientX - b.left) / b.width) * nat.w, y: ((e.clientY - b.top) / b.height) * nat.h };
      if (!inPoly(p, corners)) return;
      e.preventDefault();
      const f = Math.exp(-Math.max(-300, Math.min(300, e.deltaY)) * (e.shiftKey ? 0.00025 : 0.001));
      setCorners((c) => {
        if (!c) return c;
        const a = [(c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2];
        const n = c.map(([x, y]) => [a[0] + (x - a[0]) * f, a[1] + (y - a[1]) * f]);
        return f > 1 ? fitScale(n) : n;
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fill, corners, nat]);
  const fitScaleRef = useRef(fitScale);
  useEffect(() => {
    fitScaleRef.current = fitScale;
  });
  useEffect(() => {
    if (!occ || !nat) return;
    const im = new Image();
    im.onload = () => {
      const w = Math.min(600, im.width), h = Math.round((im.height * w) / im.width);
      const cv = document.createElement("canvas");
      cv.width = w;
      cv.height = h;
      const g = cv.getContext("2d");
      if (!g) return;
      g.drawImage(im, 0, 0, w, h);
      const a = g.getImageData(0, 0, w, h).data;
      const b = new Int32Array(w);
      for (let x = 0; x < w; x++) {
        let y = h - 1;
        while (y > 0 && a[(y * w + x) * 4 + 3] > 128) y--;
        b[x] = y;
      }
      bottomRef.current = { w, h, b };
      // kayıtlı çerçeve tişörtün altını geçiyorsa açılışta sığdır (ayarda gördüğün = baskı)
      setCorners((c) => (c && fill ? fitScaleRef.current(c) : c));
    };
    im.src = occ;
  }, [occ, nat, fill]);
  const occFirst = useRef(false);
  useEffect(() => {
    if (occFirst.current || !nat || !design || !corners) return;
    occFirst.current = true;
    const id = setTimeout(() => void loadOcc(), 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nat, design, corners]);

  const runPreview = async () => {
    void loadOcc();
    if (!ok) return setMsg("Önce baskı alanını çiz.");
    if (!design) return setMsg("Denemek için baskıya hazır bir tasarım lazım.");
    setBusy(true);
    setMsg("Gerçek motorla deneniyor (~20 sn)…");
    try {
      const res = await fetch("/api/mockups/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId: props.id, designId: design, cfg: cfgNow(), color: props.color }),
        signal: AbortSignal.timeout(90_000),
      });
      if ((res.headers.get("content-type") ?? "").startsWith("image/")) {
        const fh = res.headers.get("x-mockup-fill");
        try {
          const f = fh ? (JSON.parse(fh) as FillInfo) : null;
          if (f && corners && (f.u0 > 0.003 || f.v1 < 0.997 || f.v0 > 0.003)) {
            // motor tasarımı çerçeveden küçük yerleştirdiyse (tişörtün altı vb.) turuncu çerçeve tasarımın
            // gerçek yerine oturur: ekranda gördüğün = baskı, Kaydet'e basınca da bu kaydedilir
            const nc = innerQuad(corners, f);
            setCorners(nc);
            setFillInfo({ f: { u0: 0, u1: 1, v0: 0, v1: 1 }, at: JSON.stringify(nc), d: design });
          } else {
            setFillInfo(f && corners ? { f, at: JSON.stringify(corners), d: design } : null);
          }
        } catch {
          setFillInfo(null);
        }
        if (preview) URL.revokeObjectURL(preview);
        setPreview(URL.createObjectURL(await res.blob()));
        setMsg("");
      } else {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        setMsg(j?.error ?? "Önizleme yapılamadı.");
      }
    } catch (e) {
      setMsg(e instanceof DOMException && e.name === "TimeoutError" ? "Önizleme 90 sn'de gelmedi; 👁 Önizleme'ye bir daha bas." : "Bağlantı koptu, bir daha dene.");
    }
    setBusy(false);
  };

  const save = () =>
    start(async () => {
      if (!ok) return setMsg("Önce baskı alanını çiz.");
      const r = await saveTemplateArea(
        props.id,
        fill && corners ? { rect: bbox(corners), angle: 0, folded: false, print_scale: 1, fill: true, corners } : { rect: rect!, angle, folded, print_scale: scale, fill: false },
      );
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
        {/* dış kutu: fotoğrafın dışına taşan tutamaçlar bu boşlukta görünür, düğmelerin üstüne binmez */}
        <div className="overflow-hidden rounded-lg bg-[#e9ebef] p-[6%]">
        <div
          className="relative mx-auto w-full select-none bg-[#f2f3f5]"
          style={nat ? { maxWidth: `calc((100vh - 460px) * ${(nat.w / nat.h).toFixed(4)})` } : undefined}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img ref={imgRef} src={props.src} alt="şablon" className="block w-full" draggable={false} onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
          {nat && (
            <svg
              ref={svg}
              viewBox={`0 0 ${nat.w} ${nat.h}`}
              className="absolute inset-0 h-full w-full cursor-crosshair touch-none overflow-visible"
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
            >
              {fill && corners && (
                <defs>
                  <clipPath id="frameClip" clipPathUnits="userSpaceOnUse">
                    <polygon points={corners.map((q) => q.join(",")).join(" ")} />
                  </clipPath>
                  <clipPath id="photoClip" clipPathUnits="userSpaceOnUse">
                    <rect x={0} y={0} width={nat.w} height={nat.h} />
                  </clipPath>
                </defs>
              )}
              {fill && liveQuad && dimg && (
                <g clipPath="url(#photoClip)">
                <g clipPath="url(#frameClip)">
                <image
                  href={dimg.url}
                  x={0}
                  y={0}
                  width={dimg.w}
                  height={dimg.h}
                  preserveAspectRatio="none"
                  opacity={0.92}
                  pointerEvents="none"
                  transform={`matrix(${(liveQuad[1][0] - liveQuad[0][0]) / dimg.w} ${(liveQuad[1][1] - liveQuad[0][1]) / dimg.w} ${(liveQuad[3][0] - liveQuad[0][0]) / dimg.h} ${(liveQuad[3][1] - liveQuad[0][1]) / dimg.h} ${liveQuad[0][0]} ${liveQuad[0][1]})`}
                />
                </g>
                </g>
              )}
              {fill && liveQuad && occ && nat && (
                <image href={occ} x={0} y={0} width={nat.w} height={nat.h} preserveAspectRatio="none" pointerEvents="none" />
              )}
              {fill && corners && (
                <g>
                  <polygon points={corners.map((q) => q.join(",")).join(" ")} fill="rgba(255,90,30,0.02)" stroke="#ff5a1e" strokeWidth={hs * 0.2} className="cursor-move" />
                  {corners.map((q, i) => {
                    const n = corners[(i + 1) % 4];
                    return <rect key={`e${i}`} x={(q[0] + n[0]) / 2 - hs * 0.45} y={(q[1] + n[1]) / 2 - hs * 0.45} width={hs * 0.9} height={hs * 0.9} rx={hs * 0.15} fill="#ff5a1e" className={i % 2 ? "cursor-ew-resize" : "cursor-ns-resize"} />;
                  })}
                  {liveQuad && (
                    <polygon
                      points={liveQuad.map((q) => q.join(",")).join(" ")}
                      fill="none"
                      stroke="#1e6bff"
                      strokeDasharray={`${hs} ${hs * 0.6}`}
                      strokeWidth={hs * 0.2}
                      pointerEvents="none"
                    />
                  )}
                  {(() => {
                    const r = rotHandle(corners, hs);
                    return (
                      <g>
                        <line x1={r.m[0]} y1={r.m[1]} x2={r.h[0]} y2={r.h[1]} stroke="#ff5a1e" strokeWidth={hs * 0.15} />
                        <circle cx={r.h[0]} cy={r.h[1]} r={hs * 0.75} fill="#ff5a1e" stroke="#fff" strokeWidth={hs * 0.15} className="cursor-grab" />
                        <text x={r.h[0]} y={r.h[1]} textAnchor="middle" dominantBaseline="central" fontSize={hs * 1.0} fill="#fff" pointerEvents="none">
                          ↻
                        </text>
                      </g>
                    );
                  })()}
                  {corners.map(([x, y], i) => (
                    <circle key={i} cx={x} cy={y} r={hs * 0.6} fill="#fff" stroke="#ff5a1e" strokeWidth={hs * 0.2} className="cursor-pointer" />
                  ))}
                </g>
              )}
              {rect && !fill && (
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
        </div>
        {limitHit && (
          <p className="rounded-lg bg-[#fff6d6] px-3 py-1.5 text-xs text-[#9a6700]">
            Tasarım tişörtün alt kenarına (katlanma yeri) geldi: daha aşağı büyümez ki kesilmesin. Daha büyük istersen yukarı taşı.
          </p>
        )}
        <p className="text-xs text-muted">
          <b>Turuncu çerçeve = baskı alanı.</b> Tasarım çerçevenin <b>içine sığdırılır</b>: oranı korunur, üstten ve ortadan hizalanır, hiç kesilmez.
          Tutunca çerçeve tasarımın kendisine oturur ve tasarım gibi davranır: hangi kenarı ya da köşeyi çekersen tasarım o yöne büyür/küçülür, karşı taraf yerinde kalır.
          Ortadan tutunca taşınır, üstteki <b>↻</b> ile çevrilir, fare tekerleği tasarımı üstten büyütür/küçültür (Shift ile ince). Tasarım hiçbir zaman sündürülmez.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <select value={design} onChange={(e) => setDesign(e.target.value)} className="h-10 max-w-[260px] rounded-lg border border-line-strong bg-white px-2 text-sm">
            {props.designs.length === 0 && <option value="">Baskıya hazır tasarım yok</option>}
            {props.designs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
          {fill && corners && (
            <div className="flex h-10 items-center gap-1 rounded-lg border border-line-strong px-1 text-sm" title="İnce açı ayarı (klavyede ← → da olur, Shift ile 1°)">
              {[-1, -0.1].map((v) => (
                <button key={v} type="button" onClick={() => setCorners((c) => (c ? rotateCorners(c, v) : c))} className="cursor-pointer rounded px-2 py-1 hover:bg-[#f2f3f5]">
                  ↺ {Math.abs(v).toString().replace(".", ",")}°
                </button>
              ))}
              <span className="min-w-[52px] text-center font-semibold tabular-nums">{cornersAngle(corners).toFixed(1).replace(".", ",")}°</span>
              {[0.1, 1].map((v) => (
                <button key={v} type="button" onClick={() => setCorners((c) => (c ? rotateCorners(c, v) : c))} className="cursor-pointer rounded px-2 py-1 hover:bg-[#f2f3f5]">
                  ↻ {v.toString().replace(".", ",")}°
                </button>
              ))}
              <button type="button" onClick={() => setCorners((c) => (c ? rotateCorners(c, -cornersAngle(c)) : c))} className="cursor-pointer rounded px-2 py-1 text-muted hover:bg-[#f2f3f5] hover:text-ink">
                Düz
              </button>
            </div>
          )}
          <button type="button" disabled={busy || !ok} onClick={runPreview} className="h-10 cursor-pointer rounded-lg border border-line-strong px-4 text-sm font-semibold hover:border-ink disabled:opacity-50">
            {busy ? "Deneniyor…" : "👁 Önizleme"}
          </button>
          <button type="button" disabled={saving || !ok} onClick={save} className="h-10 cursor-pointer rounded-lg bg-ink px-4 text-sm font-semibold text-white hover:bg-black disabled:opacity-50">
            {saving ? "Kaydediliyor…" : "💾 Kaydet"}
          </button>
          <button
            type="button"
            onClick={() => {
              setRect(props.init.rect);
              setAngle(props.init.angle);
              setFolded(props.init.folded);
              setScale(props.init.print_scale || 1);
              setFill(!!props.init.fill);
              setCorners(props.init.corners ?? null);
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
