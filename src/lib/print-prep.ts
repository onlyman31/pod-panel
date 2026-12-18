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
/* Harf içi dolgu temizliği: yapay zekâ O, A, B, R gibi harflerin içini  */
/* arka plan sanıp koyu renkle boyayabiliyor. Tek renk harf dolgusunun   */
/* içinde kalan düz koyu boşlukları şeffaf yapar; göz bebeği, desen ve    */
/* çizgilere dokunmaz.                                                    */
/* ------------------------------------------------------------------ */

function edt(mask: Uint8Array, w: number, h: number): Float32Array {
  // Felzenszwalb kesin Öklid mesafe dönüşümü: maske içindeki her pikselin maske dışına uzaklığı
  const INF = 1e12;
  const f = new Float64Array(Math.max(w, h));
  const d = new Float64Array(Math.max(w, h));
  const v = new Int32Array(Math.max(w, h));
  const z = new Float64Array(Math.max(w, h) + 1);
  const g = new Float64Array(w * h);
  const pass = (n: number) => {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  };
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = mask[y * w + x] ? INF : 0;
    pass(h);
    for (let y = 0; y < h; y++) g[y * w + x] = d[y];
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = g[y * w + x];
    pass(w);
    for (let x = 0; x < w; x++) out[y * w + x] = Math.sqrt(d[x]);
  }
  return out;
}

function dilateSquare(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    // ileri-geri iki geçişle yatay genişletme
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

function toLab(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const fx = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * fx(Y) - 16, 500 * (fx(X) - fx(Y)), 200 * (fx(Y) - fx(Z))];
}

export async function clearCounters(input: Buffer): Promise<{ png: Buffer; removed: number }> {
  const meta = await sharp(input).metadata();
  const W = meta.width ?? 1;
  const H = meta.height ?? 1;
  const s = Math.min(1, 1200 / Math.max(W, H));
  const w = Math.max(1, Math.round(W * s));
  const h = Math.max(1, Math.round(H * s));
  const { data } = await sharp(input).ensureAlpha().resize(w, h, { kernel: "cubic" }).raw().toBuffer({ resolveWithObject: true });
  const n = w * h;
  const a = new Uint8Array(n);
  const dark = new Uint8Array(n);
  const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    a[i] = data[p + 3] > 128 ? 1 : 0;
    const [l, aa, bb] = toLab(data[p], data[p + 1], data[p + 2]);
    L[i] = l; A[i] = aa; B[i] = bb;
    dark[i] = a[i] && l < 30 ? 1 : 0;
  }
  const D = edt(dark, w, h);
  const T = edt(a, w, h);
  const dv: number[] = [];
  for (let i = 0; i < n; i++) if (dark[i]) dv.push(D[i]);
  if (dv.length < 50) return { png: input, removed: 0 };
  dv.sort((x, y) => x - y);
  const sw = Math.max(dv[Math.floor(dv.length * 0.6)], 1.5);

  // D > 1.1·sw bileşenleri
  const thick = new Uint8Array(n);
  for (let i = 0; i < n; i++) thick[i] = D[i] > sw * 1.1 ? 1 : 0;
  const lab = new Int32Array(n).fill(0);
  const comps: number[][] = [];
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!thick[i] || lab[i]) continue;
    const id = comps.length + 1;
    const px: number[] = [];
    stack.push(i);
    lab[i] = id;
    while (stack.length) {
      const q = stack.pop()!;
      px.push(q);
      const x = q % w, y = (q - x) / w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nq = ny * w + nx;
        if (thick[nq] && !lab[nq]) {
          lab[nq] = id;
          stack.push(nq);
        }
      }
    }
    comps.push(px);
  }

  const remove = new Uint8Array(n);
  let removedComps = 0;
  const coreT = Math.max(2.6 * sw, 4);
  const k1 = Math.floor((Math.floor(sw * 3) | 1) / 2);
  const k2 = Math.floor((Math.floor(sw * 7) | 1) / 2);
  for (const px of comps) {
    if (px.length < 30) continue;
    let md = 0;
    for (const q of px) if (D[q] > md) md = D[q];
    if (md <= coreT) continue;
    // blob tek renk mi
    let mL = 0, mA = 0, mB = 0;
    for (const q of px) { mL += L[q]; mA += A[q]; mB += B[q]; }
    mL /= px.length; mA /= px.length; mB /= px.length;
    let sL = 0, sA = 0, sB = 0;
    for (const q of px) { sL += (L[q] - mL) ** 2; sA += (A[q] - mA) ** 2; sB += (B[q] - mB) ** 2; }
    const bstd = (Math.sqrt(sL / px.length) + Math.sqrt(sA / px.length) + Math.sqrt(sB / px.length)) / 3;
    if (bstd >= 9) continue;
    // halka: bileşenin etrafındaki bant
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (const q of px) { const x = q % w, y = (q - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const bx0 = Math.max(0, x0 - k2 - 1), by0 = Math.max(0, y0 - k2 - 1), bx1 = Math.min(w - 1, x1 + k2 + 1), by1 = Math.min(h - 1, y1 + k2 + 1);
    const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
    const cm = new Uint8Array(bw * bh);
    for (const q of px) { const x = q % w, y = (q - x) / w; cm[(y - by0) * bw + (x - bx0)] = 1; }
    const big = dilateSquare(cm, bw, bh, k2);
    const small = dilateSquare(cm, bw, bh, k1);
    let ring = 0, transp = 0, fillN = 0;
    const cols: number[] = [];
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const li = y * bw + x;
      if (!big[li] || small[li]) continue;
      const gi = (y + by0) * w + (x + bx0);
      ring++;
      if (!a[gi]) transp++;
      else if (!dark[gi]) { fillN++; cols.push(gi); }
    }
    if (ring < 20 || transp / ring > 0.05 || fillN / ring < 0.6) continue;
    const med = (arr: Float32Array) => { const v = cols.map((g) => arr[g]).sort((p, q) => p - q); return v[Math.floor(v.length / 2)]; };
    const cL = med(L), cA = med(A), cB = med(B);
    let flatN = 0;
    for (const g of cols) if (Math.hypot(L[g] - cL, A[g] - cA, B[g] - cB) < 14) flatN++;
    if (flatN / cols.length <= 0.85) continue;
    // harf boşluğu mu: şeffafa olan mesafe / boşluk büyüklüğü küçük olmalı
    let mt = Infinity;
    for (const q of px) if (T[q] < mt) mt = T[q];
    if (mt / md >= 5) continue;
    for (const q of px) remove[q] = 255;
    removedComps++;
  }
  if (!removedComps) return { png: input, removed: 0 };

  const maskBig = await sharp(Buffer.from(remove), { raw: { width: w, height: h, channels: 1 } })
    .resize(W, H, { kernel: "cubic" })
    .blur(1)
    .extractChannel(0)
    .raw()
    .toBuffer({ resolveWithObject: true })
    .then((r) => {
      if (r.info.channels !== 1 || r.info.width !== W || r.info.height !== H) throw new Error("maske boyutu tutmadı");
      return r.data;
    });
  const full = await sharp(input).ensureAlpha().raw().toBuffer();
  for (let i = 0, N = W * H; i < N; i++) {
    const m = maskBig[i];
    if (m) full[i * 4 + 3] = Math.round(full[i * 4 + 3] * (1 - m / 255));
  }
  const png = await sharp(full, { raw: { width: W, height: H, channels: 4 } }).png({ compressionLevel: 6 }).toBuffer();
  return { png, removed: removedComps };
}
