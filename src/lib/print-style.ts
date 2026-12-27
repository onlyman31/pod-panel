import sharp from "sharp";

/**
 * Baskı dosyasına mockupta seçilen baskı stilini uygular (motordaki _vintage / _dtg_style'ın aynısı):
 * müşteri mockupta ne gördüyse tişörte o basılsın. dtg2 (lif dokusu) kumaşın kendisidir, dosyaya uygulanmaz.
 * Sabit tohum: aynı tasarım her seferinde aynı çıkar.
 */
export const PRINT_STYLES = ["vintage", "dtg3", "dtg4"] as const;
export type PrintStyle = (typeof PRINT_STYLES)[number];
export const isPrintStyle = (s: unknown): s is PrintStyle => PRINT_STYLES.includes(s as PrintStyle);
export const PRINT_STYLE_TR: Record<PrintStyle, string> = { vintage: "VINTAGE", dtg3: "CANLI", dtg4: "YIKANMIS" };

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Gürültü alanı: küçük boyda rastgele, bulanıklaştırılıp tam boya büyütülür (0..1) */
async function noiseField(w: number, h: number, down: number, sigma: number, seed: number): Promise<Float32Array> {
  const sw = Math.max(8, Math.round(w / down));
  const sh = Math.max(8, Math.round(h / down));
  const r = rng(seed);
  const buf = Buffer.alloc(sw * sh);
  for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(r() * 256);
  let img = sharp(buf, { raw: { width: sw, height: sh, channels: 1 } });
  if (sigma >= 0.3) img = img.blur(Math.max(0.3, sigma));
  const out = await img.resize(w, h, { kernel: "cubic" }).raw().toBuffer();
  const f = new Float32Array(w * h);
  // normalize: ortalama 0, std 1
  let s = 0;
  for (let i = 0; i < f.length; i++) s += out[i];
  const m = s / f.length;
  let v = 0;
  for (let i = 0; i < f.length; i++) v += (out[i] - m) ** 2;
  const sd = Math.sqrt(v / f.length) || 1;
  for (let i = 0; i < f.length; i++) f[i] = (out[i] - m) / sd;
  return f;
}

export async function applyPrintStyle(input: Buffer, style: PrintStyle, strength = 1): Promise<Buffer> {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width,
    h = info.height;
  const px = new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
  // stil gücü (motordaki _style_strength ile aynı): orijinal ile stilli arasında karışım, >1 daha belirgin
  const k = Number.isFinite(strength) ? Math.min(1.5, Math.max(0, strength)) : 1;
  const orig = Math.abs(k - 1) >= 0.01 ? Uint8Array.from(px) : null;

  if (style === "vintage") {
    // aşınma: geniş lekeler + iki ölçekte çatlak ağı + küçük dökülmeler (motordakiyle aynı oranlar)
    const blot = await noiseField(w, h, 60, 0, 1717);
    const c1 = await noiseField(w, h, 4, Math.max(0.4, w / 320 / 4), 1718);
    const c2 = await noiseField(w, h, 2, Math.max(0.5, w / 700 / 2), 1719);
    const sp = await noiseField(w, h, 1, 1, 1720);
    for (let i = 0, p = 0; i < w * h; i++, p += 4) {
      let r = px[p],
        g = px[p + 1],
        b = px[p + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      r = r * 0.55 + lum * 0.45;
      g = g * 0.55 + lum * 0.45;
      b = b * 0.55 + lum * 0.45;
      r *= 1.0;
      g *= 0.93;
      b *= 0.8;
      const mid = 128;
      r = (r - mid) * 0.82 + mid;
      g = (g - mid) * 0.82 + mid;
      b = (b - mid) * 0.82 + mid;
      const dk = 1 - 0.18 * (lum / 255);
      px[p] = r * dk;
      px[p + 1] = g * dk;
      px[p + 2] = b * dk;
      const bl = Math.min(1, Math.max(0, (0.5 + blot[i] * 0.29 - 0.4) * 2));
      const cr = Math.max(Math.max(0, 1 - Math.abs(c1[i]) * 4.5), Math.max(0, 1 - Math.abs(c2[i]) * 4.0) * 0.8);
      const spk = Math.min(1, Math.max(0, (0.5 + sp[i] * 0.29 - 0.55) * 7));
      const wear = Math.min(1, Math.max(0.15, 1 - 0.25 * bl - 0.6 * cr - 0.3 * spk));
      px[p + 3] = px[p + 3] * wear * 0.93;
    }
  } else if (style === "dtg3") {
    for (let p = 0; p < px.length; p += 4) {
      const lum = 0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2];
      for (let k = 0; k < 3; k++) px[p + k] = (lum + (px[p + k] - lum) * 1.18 - 128) * 1.06 + 128;
      px[p + 3] = px[p + 3] * 1.05;
    }
  } else if (style === "dtg4") {
    for (let p = 0; p < px.length; p += 4) {
      const lum = 0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2];
      for (let k = 0; k < 3; k++) px[p + k] = (px[p + k] * 0.8 + lum * 0.2) * 0.94 + 255 * 0.04;
      px[p + 3] = px[p + 3] * 0.86;
    }
  }
  if (orig) for (let i = 0; i < px.length; i++) px[i] = orig[i] + (px[i] - orig[i]) * k;
  const meta = await sharp(input).metadata();
  return sharp(Buffer.from(px.buffer, px.byteOffset, px.length), { raw: { width: w, height: h, channels: 4 } })
    .png({ compressionLevel: 6 })
    .withMetadata({ density: meta.density ?? 300 })
    .toBuffer();
}

/** Mockup ayarlarında en çok seçilen baskı stili (DTG 1/2 dosyayı değiştirmez → null) */
export function styleFromOverrides(ov: Record<string, { print?: string; vintage?: boolean }> | null | undefined): PrintStyle | null {
  const count = new Map<PrintStyle, number>();
  for (const v of Object.values(ov ?? {})) {
    const s = v?.print ?? (v?.vintage ? "vintage" : null);
    if (isPrintStyle(s)) count.set(s, (count.get(s) ?? 0) + 1);
  }
  let best: PrintStyle | null = null;
  for (const [s, n] of count) if (!best || n > (count.get(best) ?? 0)) best = s;
  return best;
}

/** Seçilen stildeki mockup ayarlarının ortalama etki gücü (yoksa 1 = normal) */
export function strengthFromOverrides(ov: Record<string, { print?: string; vintage?: boolean; strength?: number }> | null | undefined, style: PrintStyle | null): number {
  if (!style) return 1;
  const v = Object.values(ov ?? {}).filter((o) => (o?.print ?? (o?.vintage ? "vintage" : null)) === style).map((o) => (typeof o.strength === "number" && Number.isFinite(o.strength) ? Math.min(1.5, Math.max(0.1, o.strength)) : 1));
  if (!v.length) return 1;
  return Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100;
}
