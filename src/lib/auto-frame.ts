import "server-only";
import sharp from "sharp";
import { askJson } from "@/lib/openai";

/**
 * Yeni mockup fotoğrafı için baskı alanını (büyük) kendiliğinden çizer.
 * Yapay zekâ fotoğrafta 3 nokta bulur: yakanın ön alt ortası, koltuk altı hizasında tişörtün sol ve sağ kenarı.
 * Çerçeve bu noktalardan sabit kuralla çıkar (her şablonda aynı ölçü):
 *   genişlik = göğüs genişliğinin %56'sı (~12 inç), üst = yakanın 0,11 göğüs altı, boy = genişlik × 1,2, açı = tişörtün açısı.
 * Minimalist ve cep yerleri bu çerçeveden motorda otomatik türetilir.
 */
export const FRAME_RULE = { width: 0.56, topGap: 0.11, aspect: 1.2 };

type Pt = { x: number; y: number };
type Marks = { found: boolean; collar: Pt; left: Pt; right: Pt };

const pt = { type: "object", additionalProperties: false, required: ["x", "y"], properties: { x: { type: "number" }, y: { type: "number" } } };
const schema = {
  type: "object",
  additionalProperties: false,
  required: ["found", "collar", "left", "right"],
  properties: { found: { type: "boolean" }, collar: pt, left: pt, right: pt },
};

/** Fotoğrafı küçültüp üstüne %10'luk ızgara çizer (yapay zekâ koordinatı daha doğru okusun) */
async function gridded(buf: Buffer) {
  const img = sharp(buf).rotate().resize(1024, 1024, { fit: "inside" });
  const { data, info } = await img.jpeg({ quality: 85 }).toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  let lines = "";
  for (let i = 1; i < 10; i++) {
    const x = Math.round((W * i) / 10), y = Math.round((H * i) / 10);
    lines += `<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="#00ffff" stroke-opacity="0.55" stroke-width="1"/>`;
    lines += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#00ffff" stroke-opacity="0.55" stroke-width="1"/>`;
    lines += `<text x="${x + 2}" y="12" font-size="11" fill="#ffff00" font-family="sans-serif">${i / 10}</text>`;
    lines += `<text x="2" y="${y - 2}" font-size="11" fill="#ffff00" font-family="sans-serif">${i / 10}</text>`;
  }
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${lines}</svg>`);
  const out = await sharp(data).composite([{ input: svg, top: 0, left: 0 }]).jpeg({ quality: 85 }).toBuffer();
  return "data:image/jpeg;base64," + out.toString("base64");
}

/** Fotoğraftan büyük baskı çerçevesi (4 köşe, fotoğraf pikseli). Bulamazsa null. */
export async function autoFrame(buf: Buffer, W: number, H: number, apiKey?: string): Promise<number[][] | null> {
  const img = await gridded(buf);
  const m = await askJson<Marks>({
    system:
      "You locate garment landmarks on a t-shirt product photo (flat-lay, folded, or worn by a model). The image has a cyan grid every 0.1 of width/height, labelled in yellow. Return coordinates normalized 0..1 (x = fraction of image width from the left, y = fraction of image height from the top). Be precise to about 0.01. If several shirts are visible, use the main / most centered front-facing one. If no t-shirt front is visible, set found=false.",
    user:
      "Find on the main t-shirt: (1) collar = the lowest point of the FRONT neckline (the bottom middle of the collar rib, where the front of the neck opening ends; not the back label); (2) left = the left side edge of the shirt body at armpit level (where the sleeve meets the body, image-left); (3) right = the right side edge of the shirt body at armpit level (image-right). For folded shirts, left/right are the folded side edges at the same height. Ignore sleeves sticking out. If the collar is cut off at the top of the photo, estimate where it is (y can be slightly below 0).",
    schemaName: "shirt_marks",
    schema,
    images: [img],
    timeoutMs: 90000,
    apiKey,
  });
  if (!m?.found) return null;
  const P = (p: Pt) => [p.x * W, p.y * H];
  const C = P(m.collar), L = P(m.left), R = P(m.right);
  let ux = R[0] - L[0], uy = R[1] - L[1];
  const w = Math.hypot(ux, uy);
  if (!(w > W * 0.08)) return null;
  ux /= w;
  uy /= w;
  let vx = -uy, vy = ux;
  if (vy < 0) {
    vx = -vx;
    vy = -vy;
  }
  // açı aşırıysa (yanlış nokta) güvenme
  if (Math.abs(Math.atan2(uy, ux)) > (25 * Math.PI) / 180) return null;
  const pw = FRAME_RULE.width * w;
  const ph = pw * FRAME_RULE.aspect;
  const tx = C[0] + vx * FRAME_RULE.topGap * w, ty = C[1] + vy * FRAME_RULE.topGap * w;
  const tl = [tx - (ux * pw) / 2, ty - (uy * pw) / 2];
  const tr = [tx + (ux * pw) / 2, ty + (uy * pw) / 2];
  const br = [tr[0] + vx * ph, tr[1] + vy * ph];
  const bl = [tl[0] + vx * ph, tl[1] + vy * ph];
  return [tl, tr, br, bl].map(([x, y]) => [Math.round(x), Math.round(y)]);
}

export function rectOf(c: number[][]) {
  const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
