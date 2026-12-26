import "server-only";
import sharp from "sharp";

/** Podbul baskı dosyası ölçüsü */
export const PRINT_W = 4200;
export const PRINT_H = 4800;
export const PRINT_DPI = 300;

export type CleanReport = {
  hadTransparency: boolean;
  backgroundRemoved: boolean;
  specksRemoved: number;
  haloPixels: number;
  width: number;
  height: number;
};

/**
 * Tasarımı baskı için temizler (ücretsiz, panelin kendi kodu):
 * - arka plan düz gelmişse kenarlardan doldurarak siler
 * - yarı saydam kenarları sertleştirir, beyazımsı haleyi temizler
 * - kopuk küçük lekeleri siler
 * - boş kenarları kırpar
 */
export async function cleanDesign(input: Buffer): Promise<{ png: Buffer; report: CleanReport }> {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const px = new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
  const n = w * h;

  // 1) Zaten şeffaf mı?
  let transparent = 0;
  for (let i = 0; i < n; i++) if (px[i * 4 + 3] < 250) transparent++;
  const hadTransparency = transparent / n > 0.01;

  // 2) Düz arka planı sil: kenar piksellerinden başlayıp benzer renkleri şeffaf yap
  let backgroundRemoved = false;
  if (!hadTransparency) {
    const corners = [0, w - 1, (h - 1) * w, n - 1].map((i) => [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]);
    const bg = [0, 1, 2].map((c) => Math.round(corners.reduce((s, k) => s + k[c], 0) / 4));
    const dist = (i: number) => Math.abs(px[i * 4] - bg[0]) + Math.abs(px[i * 4 + 1] - bg[1]) + Math.abs(px[i * 4 + 2] - bg[2]);
    const seen = new Uint8Array(n);
    const queue = new Int32Array(n);
    let head = 0;
    let tail = 0;
    const push = (i: number) => {
      if (!seen[i] && dist(i) < 48) {
        seen[i] = 1;
        queue[tail++] = i;
      }
    };
    for (let x = 0; x < w; x++) {
      push(x);
      push((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      push(y * w);
      push(y * w + w - 1);
    }
    while (head < tail) {
      const i = queue[head++];
      const d = dist(i);
      px[i * 4 + 3] = d < 24 ? 0 : Math.round(((d - 24) / 24) * 255); // yumuşak kenar
      const x = i % w;
      const y = (i - x) / w;
      if (x > 0) push(i - 1);
      if (x < w - 1) push(i + 1);
      if (y > 0) push(i - w);
      if (y < h - 1) push(i + w);
    }
    backgroundRemoved = tail > n * 0.05;
  }

  // 3) Kenar sertleştirme ve beyaz hale temizliği
  let haloPixels = 0;
  for (let i = 0; i < n; i++) {
    const a = px[i * 4 + 3];
    if (a === 0 || a === 255) continue;
    if (a < 24) {
      px[i * 4 + 3] = 0;
      continue;
    }
    if (a > 232) {
      px[i * 4 + 3] = 255;
      continue;
    }
    const luma = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    if (luma > 225 && a < 200) {
      px[i * 4 + 3] = 0;
      haloPixels++;
    }
  }

  // 4) Kopuk küçük lekeleri sil: çok küçük (< 60 px) her parça ve ana tasarımın dışında kalan küçük parçalar.
  //    Tasarımın içindeki konfeti/nokta gibi kasıtlı süsler korunur.
  const label = new Int32Array(n);
  const stack = new Int32Array(n);
  const comps: { size: number; x0: number; y0: number; x1: number; y1: number }[] = [{ size: 0, x0: 0, y0: 0, x1: 0, y1: 0 }];
  for (let s = 0; s < n; s++) {
    if (label[s] !== 0 || px[s * 4 + 3] === 0) continue;
    const id = comps.length;
    const c = { size: 0, x0: w, y0: h, x1: 0, y1: 0 };
    comps.push(c);
    let top = 0;
    stack[top++] = s;
    label[s] = id;
    while (top > 0) {
      const i = stack[--top];
      c.size++;
      const x = i % w;
      const y = (i - x) / w;
      if (x < c.x0) c.x0 = x;
      if (x > c.x1) c.x1 = x;
      if (y < c.y0) c.y0 = y;
      if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if ((dx === 0 && dy === 0) || xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (label[j] === 0 && px[j * 4 + 3] !== 0) {
            label[j] = id;
            stack[top++] = j;
          }
        }
      }
    }
  }
  const smallLimit = Math.max(60, Math.round(n * 0.00015));
  const pad = Math.round(Math.max(w, h) * 0.015);
  let bx0 = w, by0 = h, bx1 = -1, by1 = -1;
  for (let id = 1; id < comps.length; id++) {
    const c = comps[id];
    if (c.size < smallLimit) continue;
    bx0 = Math.min(bx0, c.x0); by0 = Math.min(by0, c.y0); bx1 = Math.max(bx1, c.x1); by1 = Math.max(by1, c.y1);
  }
  const drop = new Uint8Array(comps.length);
  let specksRemoved = 0;
  for (let id = 1; id < comps.length; id++) {
    const c = comps[id];
    if (c.size >= smallLimit) continue;
    const outside = bx1 < 0 || c.x1 < bx0 - pad || c.x0 > bx1 + pad || c.y1 < by0 - pad || c.y0 > by1 + pad;
    if (c.size < 60 || outside) {
      drop[id] = 1;
      specksRemoved++;
    }
  }
  if (specksRemoved) for (let i = 0; i < n; i++) if (drop[label[i]]) px[i * 4 + 3] = 0;

  // 5) Boş kenarları kırp
  let minX = w,
    minY = h,
    maxX = -1,
    maxY = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (px[(y * w + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
  if (maxX < 0) throw new Error("Tasarımda görünür bir şey kalmadı.");

  const cleaned = sharp(Buffer.from(px.buffer, px.byteOffset, px.length), { raw: { width: w, height: h, channels: 4 } }).extract({
    left: minX,
    top: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  });
  const png = await cleaned.png({ compressionLevel: 6 }).toBuffer();
  return {
    png,
    report: { hadTransparency, backgroundRemoved, specksRemoved, haloPixels, width: maxX - minX + 1, height: maxY - minY + 1 },
  };
}

/**
 * Temiz (ya da Upscayl ile büyütülmüş) tasarımı 4200×4800 şeffaf tuvale, üst-ortaya hizalı yerleştirir, 300 DPI yazar.
 */
export async function fitToPrint(input: Buffer): Promise<{ png: Buffer; scale: number }> {
  const meta = await sharp(input).metadata();
  const sw = meta.width ?? 1;
  const sh = meta.height ?? 1;
  const scale = Math.min(PRINT_W / sw, PRINT_H / sh);
  const rw = Math.round(sw * scale);
  const rh = Math.round(sh * scale);
  const resized = await sharp(input).resize(rw, rh, { kernel: "lanczos3" }).png().toBuffer();
  const png = await sharp({ create: { width: PRINT_W, height: PRINT_H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: resized, left: Math.round((PRINT_W - rw) / 2), top: 0 }])
    .withMetadata({ density: PRINT_DPI })
    .png({ compressionLevel: 6 })
    .toBuffer();
  return { png, scale };
}

/* ------------------------------------------------------------------ */
/* Koyu tişört sürümü: koyu tişörtte okunmayan, tek başına duran koyu    */
/* yazı ve süsleri krem renge çevirir. Açık bir dolguya yaslanan koyu    */
/* konturlara, 3D gölgelere ve harf içlerine dokunmaz.                   */
/* ------------------------------------------------------------------ */

export const CREAM: [number, number, number] = [243, 234, 215];
export const DARK_SHIRTS = ["Pepper", "Espresso", "Black", "Navy", "Graphite"];
/** Beyaz yazının kaybolduğu açık tişört renkleri */
export const LIGHT_SHIRTS = ["Ivory", "White", "Butter", "Blossom", "Chalky Mint"];
export const CHARCOAL: [number, number, number] = [42, 38, 35];

function luminance100(r: number, g: number, b: number) {
  const lin = (c: number) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const Y = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return Y > 0.008856 ? 116 * Math.cbrt(Y) - 16 : 903.3 * Y;
}

function dilate1(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let last = -1e9;
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) last = x;
      if (x - last <= r) tmp[y * w + x] = 1;
    }
    last = 1e9;
    for (let x = w - 1; x >= 0; x--) {
      if (mask[y * w + x]) last = x;
      if (last - x <= r) tmp[y * w + x] = 1;
    }
  }
  for (let x = 0; x < w; x++) {
    let last = -1e9;
    for (let y = 0; y < h; y++) {
      if (tmp[y * w + x]) last = y;
      if (y - last <= r) out[y * w + x] = 1;
    }
    last = 1e9;
    for (let y = h - 1; y >= 0; y--) {
      if (tmp[y * w + x]) last = y;
      if (last - y <= r) out[y * w + x] = 1;
    }
  }
  return out;
}

/** Koyu tişört sürümü: siyah/koyu yazı ve çizgiler (saydam zemine değen) krem rengine çevrilir; tasarımın gerisi aynı kalır */
export async function darkShirtVersion(input: Buffer): Promise<{ png: Buffer; recolored: number }> {
  return recolorForShirt(input, "dark");
}

/** Açık tişört sürümü: beyaz/çok açık yazı ve çizgiler (saydam zemine değen) koyu renge çevrilir; fotoğraftaki beyazlara dokunulmaz */
export async function lightShirtVersion(input: Buffer): Promise<{ png: Buffer; recolored: number }> {
  return recolorForShirt(input, "light");
}

async function recolorForShirt(input: Buffer, mode: "dark" | "light"): Promise<{ png: Buffer; recolored: number }> {
  // Hedef: koyu tişörtte kaybolan koyu yazı/çizgi (ya da açık tişörtte beyaz yazı). Karar HARF HARF değil SATIR SATIR verilir:
  // aynı yazı satırındaki harfler ya hep birlikte değişir ya hiç değişmez (yarısı krem, yarısı kırmızı "PETALS" hatası olmasın).
  // Renkli koyu yazı (koyu kırmızı gibi) kreme değil, aynı tonun açık hâline çevrilir (renk uyumu).
  const STRICT = (r: number, g: number, b: number) =>
    mode === "dark" ? luminance100(r, g, b) < 32 : luminance100(r, g, b) > 86 && Math.max(r, g, b) - Math.min(r, g, b) < 40;
  const LOOSE = (r: number, g: number, b: number) =>
    mode === "dark" ? luminance100(r, g, b) < 46 : luminance100(r, g, b) > 80 && Math.max(r, g, b) - Math.min(r, g, b) < 55;
  const meta = await sharp(input).metadata();
  const W = meta.width ?? 1;
  const H = meta.height ?? 1;
  const s = Math.min(1, 1200 / Math.max(W, H));
  const w = Math.max(1, Math.round(W * s));
  const h = Math.max(1, Math.round(H * s));
  const { data } = await sharp(input).ensureAlpha().resize(w, h, { kernel: "cubic" }).raw().toBuffer({ resolveWithObject: true });
  const n = w * h;
  const dark = new Uint8Array(n);
  const light = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    if (data[p + 3] <= 128) continue;
    if (LOOSE(data[p], data[p + 1], data[p + 2])) dark[i] = 1;
    else light[i] = 1;
  }
  type Comp = { px: number[]; x0: number; y0: number; x1: number; y1: number; strict: number; r: number; g: number; b: number };
  const comps: Comp[] = [];
  const lab = new Int32Array(n);
  const stack: number[] = [];
  let id = 0;
  for (let i = 0; i < n; i++) {
    if (!dark[i] || lab[i]) continue;
    id++;
    const c: Comp = { px: [], x0: w, y0: h, x1: 0, y1: 0, strict: 0, r: 0, g: 0, b: 0 };
    stack.push(i);
    lab[i] = id;
    while (stack.length) {
      const q = stack.pop()!;
      c.px.push(q);
      const p = q * 4;
      c.r += data[p];
      c.g += data[p + 1];
      c.b += data[p + 2];
      if (STRICT(data[p], data[p + 1], data[p + 2])) c.strict++;
      const x = q % w, y = (q - x) / w;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nq = ny * w + nx;
        if (dark[nq] && !lab[nq]) { lab[nq] = id; stack.push(nq); }
      }
    }
    if (c.px.length < 15) continue;
    // bileşenin çevresindeki 2 piksellik bant: açık renkli dolguya değiyorsa (resmin içindeki gölge/çizgi) dokunulmaz
    const bx0 = Math.max(0, c.x0 - 3), by0 = Math.max(0, c.y0 - 3), bx1 = Math.min(w - 1, c.x1 + 3), by1 = Math.min(h - 1, c.y1 + 3);
    const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
    const cm = new Uint8Array(bw * bh);
    for (const q of c.px) { const x = q % w, y = (q - x) / w; cm[(y - by0) * bw + (x - bx0)] = 1; }
    const dl = dilate1(cm, bw, bh, 2);
    let ring = 0, touch = 0;
    for (let yy = 0; yy < bh; yy++) for (let xx = 0; xx < bw; xx++) {
      const li = yy * bw + xx;
      if (!dl[li] || cm[li]) continue;
      ring++;
      if (light[(yy + by0) * w + (xx + bx0)]) touch++;
    }
    if (!ring || touch / ring >= 0.25) continue;
    comps.push(c);
  }
  // satırlara grupla: dikeyde örtüşen, yatayda yakın bileşenler aynı yazı satırı
  const groups: Comp[][] = [];
  const sorted = [...comps].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  for (const c of sorted) {
    const ch = c.y1 - c.y0 + 1;
    const g = groups.find((gr) => gr.some((o) => {
      const ov = Math.min(o.y1, c.y1) - Math.max(o.y0, c.y0);
      const oh = o.y1 - o.y0 + 1;
      const gapX = Math.max(0, Math.max(o.x0, c.x0) - Math.min(o.x1, c.x1));
      return ov > 0.5 * Math.min(ch, oh) && gapX < 3 * Math.max(ch, oh);
    }));
    if (g) g.push(c);
    else groups.push([c]);
  }
  const plans: { color: [number, number, number]; px: number[] }[] = [];
  let recolored = 0;
  for (const g of groups) {
    const total = g.reduce((t, c) => t + c.px.length, 0);
    const strict = g.reduce((t, c) => t + c.strict, 0);
    // satırın en az %20'si gerçekten kayboluyorsa bütün satır değişir; değilse hiçbiri değişmez
    if (strict / total < (g.length >= 3 ? 0.2 : 0.5)) continue; // tek başına küçük şekil (kalp vb.) için eski kadar sıkı
    const mr = g.reduce((t, c) => t + c.r, 0) / total, mg = g.reduce((t, c) => t + c.g, 0) / total, mb = g.reduce((t, c) => t + c.b, 0) / total;
    const sat = (Math.max(mr, mg, mb) - Math.min(mr, mg, mb)) / 255;
    let color: [number, number, number] = mode === "dark" ? CREAM : CHARCOAL;
    if (mode === "dark" && sat > 0.18) {
      // renkli koyu yazı → aynı tonun açık hâli (koyu kırmızı → açık gül, lacivert → açık mavi)
      const mx = Math.max(mr, mg, mb, 1);
      const t = 0.62;
      color = [mr, mg, mb].map((v) => Math.round((v / mx) * 255 * (1 - t) + 245 * t)) as [number, number, number];
    }
    plans.push({ color, px: g.flatMap((c) => c.px) });
    recolored += g.length;
  }
  if (!recolored) return { png: input, recolored: 0 };
  const full = await sharp(input).ensureAlpha().raw().toBuffer();
  for (const plan of plans) {
    const rec = new Uint8Array(n);
    for (const q of plan.px) rec[q] = 255;
    const mask = await sharp(Buffer.from(rec), { raw: { width: w, height: h, channels: 1 } })
      .resize(W, H, { kernel: "cubic" })
      .blur(1)
      .extractChannel(0)
      .raw()
      .toBuffer({ resolveWithObject: true })
      .then((r) => {
        if (r.info.channels !== 1 || r.info.width !== W || r.info.height !== H) throw new Error("maske boyutu tutmadı");
        return r.data;
      });
    const TO = plan.color;
    for (let i = 0, N = W * H; i < N; i++) {
      const m = mask[i] / 255;
      if (!m) continue;
      const p = i * 4;
      full[p] = Math.round(full[p] * (1 - m) + TO[0] * m);
      full[p + 1] = Math.round(full[p + 1] * (1 - m) + TO[1] * m);
      full[p + 2] = Math.round(full[p + 2] * (1 - m) + TO[2] * m);
    }
  }
  const png = await sharp(full, { raw: { width: W, height: H, channels: 4 } }).withMetadata({ density: PRINT_DPI }).png({ compressionLevel: 6 }).toBuffer();
  return { png, recolored };
}
