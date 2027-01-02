import "server-only";
import { createClient } from "@/lib/supabase/server";

const BASE = "https://api.openai.com/v1";

export const TEXT_MODEL = "gpt-6-luna";
/** Sırayla denenir: hesapta ilk açık olan kullanılır */
export const IMAGE_MODELS = ["gpt-image-2.6-flare", "gpt-image-2.5-flare", "gpt-image-2"];

export class AiError extends Error {
  constructor(
    message: string,
    public kind: "not_connected" | "auth" | "quota" | "moderation" | "model" | "api" | "network",
  ) {
    super(message);
  }
}

async function myKey(): Promise<string> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("openai_get_key");
  if (error || !data) throw new AiError("OpenAI bağlı değil. Ayarlar'dan API anahtarını gir.", "not_connected");
  return data as string;
}

/** Fiyatlar (1M token başına, dolar · OpenAI fiyat sayfası, Aralık 2026) */
const IMG_PRICE = { text: 5, image: 8, out: 30 };
const TEXT_PRICE: Record<string, { in: number; out: number }> = { "gpt-6-luna": { in: 0.1, out: 0.5 } };
const WEB_CALL = 0.01;
/** Görsel cevabında token bilgisi gelmezse kaliteye göre yaklaşık tutar */
const IMG_FALLBACK: Record<string, number> = { low: 0.02, medium: 0.06, high: 0.2, auto: 0.2 };

type ImgUsage = { input_tokens?: number; output_tokens?: number; input_tokens_details?: { text_tokens?: number; image_tokens?: number } };

/** Harcama sayacına bir satır yazar; hata olursa sessizce geçer (asıl işi asla bozmaz) */
async function logUsage(row: {
  kind: "gorsel" | "duzenleme" | "yazi";
  model: string;
  quality?: string;
  size?: string;
  ok?: boolean;
  ref?: string;
  purpose?: string;
  in_text?: number;
  in_image?: number;
  out_tokens?: number;
  web_calls?: number;
  cost_usd: number;
}) {
  try {
    const supabase = await createClient();
    await supabase.from("ai_usage").insert({ ...row, cost_usd: Math.round(row.cost_usd * 100000) / 100000 });
  } catch {
    /* sayacın hatası işi durdurmaz */
  }
}

function imageCost(u: ImgUsage | undefined, quality: string) {
  const out = u?.output_tokens ?? 0;
  const inImg = u?.input_tokens_details?.image_tokens ?? 0;
  const inText = u?.input_tokens_details?.text_tokens ?? Math.max(0, (u?.input_tokens ?? 0) - inImg);
  const cost = out ? (inText * IMG_PRICE.text + inImg * IMG_PRICE.image + out * IMG_PRICE.out) / 1e6 : (IMG_FALLBACK[quality] ?? 0.2);
  return { in_text: inText, in_image: inImg, out_tokens: out, cost_usd: cost };
}

type OpenAiErr = { error?: { message?: string; code?: string; type?: string } };

function toError(status: number, body: OpenAiErr | null): AiError {
  const code = body?.error?.code ?? "";
  const msg = body?.error?.message ?? "";
  if (status === 401) return new AiError("OpenAI bu anahtarı kabul etmedi (silinmiş ya da yanlış olabilir).", "auth");
  if (status === 429 || code === "insufficient_quota" || code === "billing_hard_limit_reached")
    return new AiError(
      code === "insufficient_quota" || code === "billing_hard_limit_reached"
        ? "OpenAI kredi bakiyen bitti ya da aylık harcama sınırına ulaşıldı. platform.openai.com → Billing'den bakiye yükle, sonra tekrar dene."
        : "OpenAI şu an çok fazla istek alıyor, biraz sonra tekrar dene.",
      "quota",
    );
  if (code === "moderation_blocked" || /safety|moderation/i.test(msg))
    return new AiError("OpenAI bu tasarımı içerik kuralları nedeniyle üretmedi. Konsepti değiştirip tekrar dene.", "moderation");
  if (status === 404 || code === "model_not_found") return new AiError("Model bu hesapta açık değil.", "model");
  if (status === 403 && /verif/i.test(msg))
    return new AiError("Bu görsel modeli için OpenAI kuruluş doğrulaması istiyor (platform.openai.com → Settings → Organization → Verify).", "model");
  if (status >= 500)
    return new AiError("OpenAI'ın kendi sunucusunda geçici bir arıza oldu (senin hesabınla ya da bakiyenle ilgisi yok). Birkaç dakika sonra tekrar dene.", "api");
  return new AiError(`OpenAI hata verdi (${status})${msg ? ": " + msg.slice(0, 160) : ""}`, "api");
}

async function call<T>(key: string, path: string, init: RequestInit & { timeoutMs?: number }): Promise<T> {
  try {
    return await callOnce<T>(key, path, init);
  } catch (e) {
    // OpenAI'ın kendi sunucu arızası (5xx): istek işlenmedi, 3 sn bekleyip bir kez daha dene
    if (e instanceof AiError && e.kind === "api" && (e as AiError & { status?: number }).status! >= 500) {
      await new Promise((r) => setTimeout(r, 3000));
      return await callOnce<T>(key, path, init);
    }
    throw e;
  }
}

async function callOnce<T>(key: string, path: string, init: RequestInit & { timeoutMs?: number }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      ...init,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
      cache: "no-store",
      signal: AbortSignal.timeout(init.timeoutMs ?? 60000),
    });
  } catch {
    throw new AiError("OpenAI'a ulaşılamadı (zaman aşımı).", "network");
  }
  const body = (await res.json().catch(() => null)) as (T & OpenAiErr) | null;
  if (!res.ok || !body) {
    const err = toError(res.status, body) as AiError & { status?: number };
    err.status = res.status;
    throw err;
  }
  return body;
}

/** Kaydetmeden önce: anahtar çalışıyor mu? */
export async function testOpenAiKey(key: string) {
  await call<{ data: unknown[] }>(key.trim(), "/models", { method: "GET", timeoutMs: 15000 });
}

/** Yazı modeline sorar, JSON şemasına uyan cevap döner */
export async function askJson<T>(opts: {
  system: string;
  user: string;
  schemaName: string;
  schema: object;
  timeoutMs?: number;
  model?: string;
  webSearch?: boolean;
  /** Arka plan işleri (oturum yok) için: anahtar doğrudan verilir */
  apiKey?: string;
  /** Görsel(ler): data:image/...;base64,... ya da https adresi */
  images?: string[];
  /** Harcama sayacı için: hangi tasarım / ilan */
  ref?: string;
}): Promise<T> {
  // Yazı kaynağı Claude seçiliyse (Ayarlar / Yapay zekâ harcaması) Claude'a sor; arka plan işleri (apiKey verilen) OpenAI'da kalır
  if (!opts.apiKey) {
    const { textSource, askClaude, claudeCost, ClaudeError } = await import("@/lib/claude");
    if ((await textSource()) === "claude") {
      try {
        const r = await askClaude<T>(opts);
        await logUsage({ kind: "yazi", model: r.model, purpose: opts.schemaName, ref: opts.ref, in_text: r.inT, out_tokens: r.outT, web_calls: r.web, cost_usd: claudeCost(r.inT, r.outT, r.web) });
        return r.data;
      } catch (e) {
        if (e instanceof ClaudeError) throw new AiError(e.message, e.kind === "not_connected" ? "not_connected" : e.kind === "auth" ? "auth" : e.kind === "quota" ? "quota" : e.kind === "network" ? "network" : "api");
        throw e;
      }
    }
  }
  const key = opts.apiKey ?? (await myKey());
  type Resp = {
    output?: { type: string; content?: { type: string; text?: string }[] }[];
    output_text?: string;
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  const r = await call<Resp>(key, "/responses", {
    method: "POST",
    timeoutMs: opts.timeoutMs ?? 90000,
    body: JSON.stringify({
      model: opts.model ?? TEXT_MODEL,
      reasoning: { effort: "low" },
      ...(opts.webSearch
        ? { tools: [{ type: "web_search", search_context_size: "medium", user_location: { type: "approximate", country: "US" } }] }
        : {}),
      input: [
        { role: "system", content: opts.system },
        opts.images?.length
          ? { role: "user", content: [{ type: "input_text", text: opts.user }, ...opts.images.map((u) => ({ type: "input_image", image_url: u }))] }
          : { role: "user", content: opts.user },
      ],
      text: { format: { type: "json_schema", name: opts.schemaName, schema: opts.schema, strict: true } },
    }),
  });
  {
    const model = opts.model ?? TEXT_MODEL;
    const pr = TEXT_PRICE[model] ?? TEXT_PRICE[TEXT_MODEL];
    const inT = r.usage?.input_tokens ?? 0;
    const outT = r.usage?.output_tokens ?? 0;
    const web = (r.output ?? []).filter((o) => o.type === "web_search_call").length;
    // arka plan işleri (oturumsuz) sayaca yazılamaz; yalnızca paneldeki işler sayılır
    if (!opts.apiKey)
      await logUsage({ kind: "yazi", model, purpose: opts.schemaName, ref: opts.ref, in_text: inT, out_tokens: outT, web_calls: web, cost_usd: (inT * pr.in + outT * pr.out) / 1e6 + web * WEB_CALL });
  }
  const text =
    r.output_text ??
    (r.output ?? [])
      .flatMap((o) => o.content ?? [])
      .filter((c) => c.type === "output_text")
      .map((c) => c.text ?? "")
      .join("");
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AiError("Yapay zekânın cevabı okunamadı. Tekrar dene.", "api");
  }
}

export type ImageResult = { png: Buffer; model: string; transparent: boolean };

/** Görsel üretir; açık olan ilk modeli kullanır, şeffaf arka plan desteklenmezse düz arka planla dener */
/** Görsel kaynağı ChatGPT köprüsüyse görsel orada üretilir (ücretsiz, yavaş); harcama sayacına 0 dolar yazılır */
async function viaBridge(opts: { prompt: string; images?: Buffer[]; width: number; height: number; transparent: boolean; quality: string; ref?: string; purpose?: string; waitMs?: number }, kind: "gorsel" | "duzenleme"): Promise<ImageResult | null> {
  const { imageSource, chatgptImage, GptBridgeError } = await import("@/lib/gpt-bridge");
  if ((await imageSource()) !== "chatgpt") return null;
  try {
    const png = await chatgptImage(opts);
    await logUsage({ kind, model: "chatgpt", quality: opts.quality, size: `${opts.width}x${opts.height}`, ok: true, ref: opts.ref, purpose: opts.purpose, in_text: 0, in_image: 0, out_tokens: 0, web_calls: 0, cost_usd: 0 });
    return { png, model: "chatgpt", transparent: opts.transparent };
  } catch (e) {
    if (e instanceof GptBridgeError) throw new AiError(e.message, "api");
    throw e;
  }
}

export async function generateImage(opts: { prompt: string; width: number; height: number; quality: string; ref?: string; purpose?: string; waitMs?: number }): Promise<ImageResult> {
  const viaGpt = await viaBridge({ ...opts, transparent: true }, "gorsel");
  if (viaGpt) return viaGpt;
  const key = await myKey();
  let lastErr: AiError | null = null;
  for (const model of IMAGE_MODELS) {
    for (const transparent of [true, false]) {
      try {
        const r = await call<{ data: { b64_json?: string }[]; usage?: ImgUsage }>(key, "/images/generations", {
          method: "POST",
          timeoutMs: 240000,
          body: JSON.stringify({
            model,
            prompt: opts.prompt,
            n: 1,
            size: `${opts.width}x${opts.height}`,
            quality: opts.quality,
            output_format: "png",
            ...(transparent ? { background: "transparent" } : {}),
          }),
        });
        const b64 = r.data?.[0]?.b64_json;
        await logUsage({ kind: "gorsel", model, quality: opts.quality, size: `${opts.width}x${opts.height}`, ok: !!b64, ref: opts.ref, purpose: opts.purpose, ...imageCost(r.usage, opts.quality) });
        if (!b64) throw new AiError("OpenAI görsel döndürmedi.", "api");
        return { png: Buffer.from(b64, "base64"), model, transparent };
      } catch (e) {
        if (!(e instanceof AiError)) throw e;
        lastErr = e;
        if (e.kind === "model") break; // sonraki modele geç
        if (e.kind === "api" && transparent && /background|transparent/i.test(e.message)) continue; // şeffafsız dene
        throw e;
      }
    }
  }
  throw lastErr ?? new AiError("Görsel üretilemedi.", "api");
}

/** Var olan görsel(ler)den yeni görsel üretir (düzenleme / stil referansı) */
export async function editImage(opts: { images: Buffer[]; prompt: string; width: number; height: number; quality: string; ref?: string; purpose?: string }): Promise<ImageResult> {
  const viaGpt = await viaBridge({ ...opts, transparent: !/kapak/i.test(opts.purpose ?? "") }, "duzenleme");
  if (viaGpt) return viaGpt;
  const key = await myKey();
  let lastErr: AiError | null = null;
  for (const model of IMAGE_MODELS) {
    for (const transparent of [true, false]) {
      const fd = new FormData();
      fd.append("model", model);
      fd.append("prompt", opts.prompt);
      fd.append("n", "1");
      fd.append("size", `${opts.width}x${opts.height}`);
      fd.append("quality", opts.quality);
      fd.append("output_format", "png");
      if (transparent) fd.append("background", "transparent");
      opts.images.forEach((b, i) => fd.append("image[]", new Blob([new Uint8Array(b)], { type: "image/png" }), `ref${i}.png`));
      let res: Response;
      try {
        res = await fetch(BASE + "/images/edits", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}` },
          body: fd,
          cache: "no-store",
          signal: AbortSignal.timeout(240000),
        });
      } catch {
        throw new AiError("OpenAI'a ulaşılamadı (zaman aşımı).", "network");
      }
      const body = (await res.json().catch(() => null)) as ({ data?: { b64_json?: string }[]; usage?: ImgUsage } & OpenAiErr) | null;
      if (res.ok)
        await logUsage({ kind: "duzenleme", model, quality: opts.quality, size: `${opts.width}x${opts.height}`, ok: !!body?.data?.[0]?.b64_json, ref: opts.ref, purpose: opts.purpose, ...imageCost(body?.usage, opts.quality) });
      if (res.ok && body?.data?.[0]?.b64_json) return { png: Buffer.from(body.data[0].b64_json, "base64"), model, transparent };
      const err = res.ok ? new AiError("OpenAI görsel döndürmedi.", "api") : toError(res.status, body);
      lastErr = err;
      if (err.kind === "model") break;
      if (err.kind === "api" && transparent && /background|transparent/i.test(err.message)) continue;
      throw err;
    }
  }
  throw lastErr ?? new AiError("Görsel düzenlenemedi.", "api");
}

/** Bağlantı testi: kayıtlı anahtar geçerli mi (ücretsiz, görsel üretmez) */
export async function checkOpenAi() {
  await call<{ data: unknown[] }>(await myKey(), "/models", { method: "GET", timeoutMs: 15000 });
}
