import "server-only";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { createClient } from "@/lib/supabase/server";

/** ChatGPT köprüsü (Ercan, 31 Ara 2026): görseller OpenAI API yerine Ercan'ın ChatGPT'sinde, Chrome eklentisiyle
 *  yavaş yavaş üretilir. Panel işi sıraya koyar, eklenti alır, üretir, sonucu parça parça geri yazar; panel burada bekler. */

export type ImageSource = "api" | "chatgpt";

export async function imageSource(): Promise<ImageSource> {
  const supabase = await createClient();
  const { data } = await supabase.from("ai_prefs").select("image_source").maybeSingle();
  return (data?.image_source as ImageSource) ?? "api";
}

export class GptBridgeError extends Error {}

/** ChatGPT'nin verdiği oranlar: 1:1, 2:3, 3:2 */
function aspectWords(w: number, h: number) {
  const r = w / h;
  if (r > 1.2) return "landscape 3:2";
  if (r < 0.83) return "portrait 2:3";
  return "square 1:1";
}

async function refJpeg(b: Buffer) {
  const out = await sharp(b).flatten({ background: "#ffffff" }).resize({ width: 1536, height: 1536, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  return out.toString("base64");
}

/** Görseli ChatGPT köprüsüyle üret; en fazla waitMs bekler (rota süre sınırı). Aynı istek tekrar gelirse aynı iş kullanılır. */
export async function chatgptImage(opts: {
  prompt: string;
  images?: Buffer[];
  width: number;
  height: number;
  transparent: boolean;
  purpose?: string;
  ref?: string;
  waitMs?: number;
}): Promise<Buffer> {
  const supabase = await createClient();
  const refs = await Promise.all((opts.images ?? []).slice(0, 3).map(refJpeg));
  const prompt =
    `${opts.images?.length ? "Using the attached image as the reference, " : ""}create this image (${aspectWords(opts.width, opts.height)}, high detail${opts.transparent ? ", transparent background (PNG with alpha), no backdrop, no checkerboard pattern" : ""}). Reply with the image only, no text.\n\n` +
    opts.prompt;
  const key = createHash("sha256").update(prompt).update(refs.join("|")).update(`${opts.width}x${opts.height}`).digest("hex").slice(0, 40);

  // aynı iş zaten varsa onu bekle; yoksa sıraya koy
  const { data: prev } = await supabase
    .from("gpt_jobs")
    .select("id, status")
    .eq("job_key", key)
    .in("status", ["bekliyor", "calisiyor", "hazir"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  let id = prev?.id as number | undefined;
  if (!id) {
    const { data: ins, error } = await supabase
      .from("gpt_jobs")
      .insert({ job_key: key, prompt, refs, width: opts.width, height: opts.height, purpose: opts.purpose ?? null, ref: opts.ref ?? null })
      .select("id")
      .single();
    if (error || !ins) throw new GptBridgeError("ChatGPT köprüsüne iş eklenemedi: " + (error?.message ?? ""));
    id = ins.id as number;
  }

  const deadline = Date.now() + (opts.waitMs ?? 250_000);
  for (;;) {
    const { data: j } = await supabase.from("gpt_jobs").select("status, error, tries").eq("id", id).single();
    if (j?.status === "hazir") break;
    if (j?.status === "hata") throw new GptBridgeError(`ChatGPT bu görseli üretemedi (${j.error ?? "hata"}).`);
    if (Date.now() > deadline) {
      const { count } = await supabase.from("gpt_jobs").select("id", { count: "exact", head: true }).in("status", ["bekliyor", "calisiyor"]);
      throw new GptBridgeError(
        `ChatGPT köprüsü bu görseli henüz bitirmedi (sırada ${count ?? "?"} iş${j?.error === "login" ? "; ChatGPT'ye giriş yapılmamış" : j?.error === "limit" ? "; ChatGPT sınırına takıldı, bekliyor" : ""}). Biraz sonra tekrar deneyin, iş kaybolmaz.`,
      );
    }
    await new Promise((r) => setTimeout(r, 4000));
  }

  const { data: parts } = await supabase.from("gpt_chunks").select("seq, data").eq("job_id", id).order("seq");
  const b64 = (parts ?? []).map((p) => p.data as string).join("");
  if (!b64) throw new GptBridgeError("ChatGPT görseli panele ulaşmadı.");
  await supabase.from("gpt_jobs").update({ status: "alindi" }).eq("id", id);
  await supabase.from("gpt_chunks").delete().eq("job_id", id);
  let raw: Buffer = Buffer.from(b64, "base64");
  if (opts.transparent) raw = await clearEdgeBackground(raw);
  // istenen ölçüye getir (oran farklıysa ortalayıp sığdır; şeffaf kenar)
  return sharp(raw)
    .ensureAlpha()
    .resize({ width: opts.width, height: opts.height, fit: "contain", background: opts.transparent ? { r: 0, g: 0, b: 0, alpha: 0 } : { r: 255, g: 255, b: 255, alpha: 1 }, kernel: "lanczos3" })
    .png()
    .toBuffer();
}

/** ChatGPT şeffaf yerine düz/damalı arka planla verirse: sadece kenardan bağlı arka planı siler
 *  (tasarımın içindeki beyazlar — kar, tüy, harf içi — delinmez). Zaten şeffafsa dokunmaz. */
export async function clearEdgeBackground(png: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  let transparentPx = 0;
  for (let i = 3; i < data.length; i += 4 * 97) if (data[i] < 250) transparentPx++;
  if (transparentPx > 20) return png;
  // arka plan renkleri: dört köşe + kenar örnekleri (damalı desende iki renk olur)
  const at = (x: number, y: number) => (y * W + x) * 4;
  const samples: [number, number, number][] = [];
  for (const [x, y] of [[2, 2], [W - 3, 2], [2, H - 3], [W - 3, H - 3], [W >> 1, 2], [2, H >> 1], [W - 3, H >> 1], [W >> 1, H - 3], [12, 2], [2, 12]]) {
    const i = at(x, y);
    samples.push([data[i], data[i + 1], data[i + 2]]);
  }
  const bgs: [number, number, number][] = [];
  for (const c of samples) if (!bgs.some((b) => Math.abs(b[0] - c[0]) + Math.abs(b[1] - c[1]) + Math.abs(b[2] - c[2]) < 24)) bgs.push(c);
  if (bgs.length > 2) return png; // kenarlar düz bir arka plan değil: dokunma
  const isBg = (i: number) => bgs.some((b) => Math.abs(data[i] - b[0]) + Math.abs(data[i + 1] - b[1]) + Math.abs(data[i + 2] - b[2]) < 30);
  const seen = new Uint8Array(W * H);
  const stack: number[] = [];
  for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
  while (stack.length) {
    const p = stack.pop()!;
    if (seen[p]) continue;
    seen[p] = 1;
    if (!isBg(p * 4)) continue;
    data[p * 4 + 3] = 0;
    const x = p % W;
    const y = (p / W) | 0;
    if (x > 0) stack.push(p - 1);
    if (x < W - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - W);
    if (y < H - 1) stack.push(p + W);
  }
  return sharp(data, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
}
