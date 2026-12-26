import { FONTS, type FontDef } from "./text-fonts";

/** Metin tasarım: metni yapıştır → çok satan yazılı tişört tarzlarında hazır yerleşimler → seç → şeffaf PNG tasarım olarak kaydet */
export type Style = { id: string; label: string; fonts: [string, string?]; kind: "klasik" | "scriptBold" | "yay" | "yigin" | "golge" | "kolej" };
export const STYLES: Style[] = [
  { id: "retro", label: "Retro kalın", fonts: ["Fraunces"], kind: "klasik" },
  { id: "script", label: "El yazısı + kalın", fonts: ["Pacifico", "Archivo Black"], kind: "scriptBold" },
  { id: "yay", label: "Yaylı retro", fonts: ["Shrikhand", "Righteous"], kind: "yay" },
  { id: "yigin", label: "Yığın (kelime kelime)", fonts: ["Bebas Neue"], kind: "yigin" },
  { id: "golge", label: "70'ler gölgeli", fonts: ["Caprasimo"], kind: "golge" },
  { id: "kolej", label: "Kolej", fonts: ["Graduate"], kind: "kolej" },
  { id: "balon", label: "Balon / Y2K", fonts: ["Titan One"], kind: "golge" },
  { id: "western", label: "Western", fonts: ["Rye", "Sancreek"], kind: "yay" },
];
export const SHIRTS = [
  { name: "Ivory", bg: "#efe8d8", dark: false },
  { name: "White", bg: "#f7f7f5", dark: false },
  { name: "Butter", bg: "#f3dfa2", dark: false },
  { name: "Blossom", bg: "#f2c6cf", dark: false },
  { name: "Chambray", bg: "#bcd0e2", dark: false },
  { name: "Moss", bg: "#6f7a52", dark: true },
  { name: "Pepper", bg: "#4d4c4a", dark: true },
  { name: "Black", bg: "#1f1f1f", dark: true },
];
export const W = 1536;
export const H = 1920;

function fit(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, maxW: number, maxPx: number) {
  let px = maxPx;
  for (; px > 20; px -= 4) {
    ctx.font = font(px);
    if (ctx.measureText(text).width <= maxW) break;
  }
  return px;
}

export function draw(c: HTMLCanvasElement, st: Style, lines: string[], fonts: [string, string?], ink: string, accent: string, even = false) {
  const ctx = c.getContext("2d")!;
  const sx = c.width / W;
  ctx.setTransform(sx, 0, 0, sx, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const f1 = FONTS.find((f) => f.family === fonts[0]);
  const f2 = FONTS.find((f) => f.family === (fonts[1] ?? fonts[0]));
  const F = (fd: FontDef | undefined, fam: string) => (px: number) => `${fd?.weight ?? 400} ${px}px "${fam}"`;
  const A = F(f1, fonts[0]);
  const B = F(f2, fonts[1] ?? fonts[0]);
  const maxW = W * 0.86;
  const L = lines.filter(Boolean);
  if (!L.length) return;
  type Row = { t: string; f: (px: number) => string; px: number };
  let rows: Row[] = [];
  if (st.kind === "yigin") {
    const words = L.join(" ").toUpperCase().split(/\s+/).slice(0, 8);
    rows = words.map((t) => ({ t, f: A, px: fit(ctx, t, A, maxW, 520) }));
  } else if (st.kind === "scriptBold" && L.length > 1) {
    rows = L.map((t, i) => (i === 0 ? { t, f: A, px: fit(ctx, t, A, maxW, 380) } : { t: t.toUpperCase(), f: B, px: fit(ctx, t.toUpperCase(), B, maxW, 300) }));
  } else if (st.kind === "kolej") {
    rows = L.map((t) => ({ t: t.toUpperCase(), f: A, px: fit(ctx, t.toUpperCase(), A, maxW, 360) }));
  } else {
    rows = L.map((t, i) => ({ t, f: i === 0 || st.kind !== "yay" ? A : B, px: fit(ctx, t, i === 0 || st.kind !== "yay" ? A : B, maxW, 420) }));
  }
  // "Satırlar eşit boy": her satır en dar satırın boyuna iner (yoksa her satır genişliği doldurur, kısa satır büyük görünür)
  if (even && rows.length > 1) {
    const m = Math.min(...rows.map((r) => r.px));
    rows = rows.map((r) => ({ ...r, px: m }));
  }
  // toplam yükseklik tuvale sığsın
  const gap = 0.12;
  let total = rows.reduce((s, r) => s + r.px * (1 + gap), 0) + (st.kind === "yay" && rows.length > 1 ? rows[0].px * 0.4 : 0);
  const maxH = H * 0.8;
  if (total > maxH) {
    const k = maxH / total;
    rows = rows.map((r) => ({ ...r, px: Math.floor(r.px * k) }));
    total = maxH;
  }
  let y = (H - total) / 2;
  rows.forEach((r, i) => {
    y += r.px * (1 + gap);
    ctx.font = r.f(r.px);
    if (st.kind === "yay" && i === 0 && rows.length > 1) {
      // üst satır yay üzerinde
      const radius = W * 0.9;
      const cx = W / 2;
      const cy = y + radius - r.px * 0.35;
      const chars = [...r.t];
      const widths = chars.map((ch) => ctx.measureText(ch).width);
      const totalW = widths.reduce((a, b) => a + b, 0);
      let ang = -totalW / 2 / radius;
      ctx.fillStyle = ink;
      chars.forEach((ch, k) => {
        const a = ang + widths[k] / 2 / radius;
        ctx.save();
        ctx.translate(cx + radius * Math.sin(a), cy - radius * Math.cos(a));
        ctx.rotate(a);
        ctx.fillText(ch, 0, 0);
        ctx.restore();
        ang += widths[k] / radius;
      });
      y += r.px * 0.4; // yayın ortası yukarı kalkar; alt satır yaya değmesin
      return;
    }
    if (st.kind === "golge") {
      ctx.fillStyle = accent;
      ctx.fillText(r.t, W / 2 + r.px * 0.06, y + r.px * 0.06);
    }
    if (st.kind === "kolej") {
      ctx.lineJoin = "round";
      ctx.lineWidth = r.px * 0.12;
      ctx.strokeStyle = accent;
      ctx.strokeText(r.t, W / 2, y);
    }
    ctx.fillStyle = ink;
    ctx.fillText(r.t, W / 2, y);
  });
}

