/**
 * Tek tasarıma özel, TEK SEFERLİK şablon ayarı ("Mockup seç" büyütme penceresinde yapılır).
 * Kütüphanedeki şablona hiç yazılmaz: sadece bu tasarımın mockupları üretilirken şablon ayarının
 * bir kopyasına uygulanır, üretim bitince silinir.
 */
/** text: bu mockupta yazı rengi (krem / beyaz / siyah); yoksa tasarımın kendi yazısı */
/** strength: baskı stilinin gücü (1 normal, 0.1–1.5) */
/** print: bu mockupta baskı stili (vintage / dtg2 / dtg3 / dtg4; yoksa DTG 1 standart). vintage: eski kayıtlar için */
export type TplOverride = { place: string; quads: number[][][]; stretch: boolean[]; text?: string; vintage?: boolean; opacity?: number; print?: string; strength?: number; outline?: string };

const bbox = (c: number[][]) => {
  const xs = c.map((p) => p[0]),
    ys = c.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

/** Şablon ayarının KOPYASINA özel alanı uygular (girdi değişmez) */
export function applyOverride<T>(cfg: T, ov: TplOverride | null | undefined): T {
  if (!ov || !Array.isArray(ov.quads)) return cfg;
  const c = structuredClone(cfg) as { areas?: Record<string, unknown>[] };
  (c.areas ?? []).forEach((a, i) => {
    const pm = ov.print && ["vintage", "dtg2", "dtg3", "dtg4"].includes(ov.print) ? ov.print : ov.vintage ? "vintage" : null;
    if (pm) a.print_mode = pm;
    if (pm && typeof ov.strength === "number" && Number.isFinite(ov.strength)) a.print_strength = Math.min(1.5, Math.max(0.1, ov.strength));
    if (typeof ov.opacity === "number" && Number.isFinite(ov.opacity)) a.opacity = Math.min(1, Math.max(0.3, ov.opacity));
    const q = ov.quads[i];
    if (!Array.isArray(q) || q.length !== 4) return;
    const s = !!ov.stretch?.[i];
    if (ov.place === "orta" || ov.place === "cep" || ov.place === "metin") {
      a.place_corners = { ...((a.place_corners as Record<string, number[][]> | undefined) ?? {}), [ov.place]: q };
      a.place_stretch = { ...((a.place_stretch as Record<string, boolean> | undefined) ?? {}), [ov.place]: s };
    } else {
      a.corners = q;
      a.rect = bbox(q);
      a.stretch = s;
    }
  });
  return c as T;
}

/** Ekrandaki ayar düğmeleri (Şablon onayı ekranındakiyle aynı adımlar) */
export function nudgeQuad(c: number[][], op: string): number[][] {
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
  const ext = (idx: number[], dx: number, dy: number) => c.map(([x, y], i) => (idx.includes(i) ? [x + dx, y + dy] : [x, y]));
  switch (op) {
    case "gen_sag": return ext([1, 2], ux * 0.03, uy * 0.03);
    case "gen_sol": return ext([0, 3], -ux * 0.03, -uy * 0.03);
    case "gen_ust": return ext([0, 1], -vx * 0.03, -vy * 0.03);
    case "gen_alt": return ext([2, 3], vx * 0.03, vy * 0.03);
    case "dar_sag": return ext([1, 2], -ux * 0.03, -uy * 0.03);
    case "dar_sol": return ext([0, 3], ux * 0.03, uy * 0.03);
    case "dar_ust": return ext([0, 1], vx * 0.03, vy * 0.03);
    case "dar_alt": return ext([2, 3], -vx * 0.03, -vy * 0.03);
    case "sol_don": return rot(-1);
    case "sag_don": return rot(1);
    case "buyut": return sc(1.04);
    case "kucult": return sc(1 / 1.04);
    case "yukari": return mv(-vx * 0.02, -vy * 0.02);
    case "asagi": return mv(vx * 0.02, vy * 0.02);
    case "sola": return mv(-ux * 0.02, -uy * 0.02);
    default: return mv(ux * 0.02, uy * 0.02);
  }
}

// motorla aynı: minimalist / cep alanı, ayrı çizilmemişse büyük çerçeveden türetilir
// metin: yazılı tasarımlar için göğüste geniş ama kısa alan (büyük çerçevenin üst yarısı); motora "büyük" olarak bu köşelerle gider
const SUB: Record<string, [number, number, number, number]> = { orta: [0.225, 0.775, 0.05, 0.6], cep: [0.735, 0.925, 0.05, 0.24], metin: [0.1, 0.9, 0.03, 0.52] };
export function placeQuad(a: { corners?: unknown; place_corners?: unknown }, place: string): number[][] | null {
  const base = Array.isArray(a.corners) && a.corners.length === 4 ? (a.corners as number[][]) : null;
  if (place === "buyuk" || !SUB[place]) return base;
  const own = (a.place_corners as Record<string, number[][]> | undefined)?.[place];
  if (Array.isArray(own) && own.length === 4) return own;
  if (!base) return null;
  const [u0, u1, v0, v1] = SUB[place];
  const at = (u: number, v: number) => [0, 1].map((k) => (1 - u) * (1 - v) * base[0][k] + u * (1 - v) * base[1][k] + u * v * base[2][k] + (1 - u) * v * base[3][k]);
  return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
}
export function placeStretch(a: { stretch?: unknown; place_stretch?: unknown }, place: string): boolean {
  if (place === "orta" || place === "cep" || place === "metin") return !!(a.place_stretch as Record<string, boolean> | undefined)?.[place];
  return !!a.stretch;
}

/** Motor "metin" yerleşimini bilmez: alan köşeleri metin alanına çevrilip "büyük" olarak gönderilir */
export function resolveMetin(cfg: { areas?: Record<string, unknown>[] } | null | undefined) {
  for (const a of cfg?.areas ?? []) {
    if (a.placement !== "metin") continue;
    const q = placeQuad(a, "metin");
    if (q) {
      a.corners = q.map(([x, y]) => [Math.round(x), Math.round(y)]);
      const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
      a.rect = [Math.round(Math.min(...xs)), Math.round(Math.min(...ys)), Math.round(Math.max(...xs) - Math.min(...xs)), Math.round(Math.max(...ys) - Math.min(...ys))];
      a.stretch = placeStretch(a, "metin");
    }
    a.placement = "buyuk";
    delete a.place_corners;
  }
  return cfg;
}

export const TEXT_COLORS = ["krem", "beyaz", "siyah"];
export const OUTLINES = ["ince", "orta", "kalin"];
/** Tek mockupluk tasarım kopyasının anahtarı: yazı rengi + kontür (ikisi de yoksa null) */
export function variantKey(ov: { text?: string; outline?: string } | null | undefined): string | null {
  const t = ov?.text && TEXT_COLORS.includes(ov.text) ? ov.text : null;
  const o = ov?.outline && OUTLINES.includes(ov.outline) ? ov.outline : null;
  return t || o ? `${t ?? "ayni"}-${o ?? "yok"}` : null;
}
/** Yazı rengi / kontür uygulanmış tasarım kopyası (key: variantKey) */
export const textVariantPath = (uid: string, designId: string, key: string) => `${uid}/${designId}-txt6-${key}.png`;
