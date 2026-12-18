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
