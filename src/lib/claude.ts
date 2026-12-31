import "server-only";
import { createClient } from "@/lib/supabase/server";

/** Claude API (Ercan, 31 Ara 2026): yazı işleri (fikir, SEO, kalite kontrolü) Claude'da çalışabilir — hediye kredi.
 *  askJson ile aynı sözleşme: JSON şemasına uyan cevap döner. Şema "cevap" aracı olarak verilir, Claude onu doldurur. */

export const CLAUDE_TEXT_MODEL = "claude-haiku-5-5";
/** 1M token başına dolar (Claude fiyat sayfası, Aralık 2026; 100k token altı istemler) */
const PRICE = { in: 0.1, out: 0.5 };
const WEB = 0.01;

export class ClaudeError extends Error {
  constructor(
    message: string,
    public kind: "not_connected" | "auth" | "quota" | "api" | "network",
  ) {
    super(message);
  }
}

export async function textSource(): Promise<"openai" | "claude"> {
  const supabase = await createClient();
  const { data } = await supabase.from("ai_prefs").select("text_source").maybeSingle();
  return data?.text_source === "claude" ? "claude" : "openai";
}

async function claudeKey(): Promise<string> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("claude_get_key");
  if (error || !data) throw new ClaudeError("Claude bağlı değil. Ayarlar'dan Claude API anahtarını gir.", "not_connected");
  return data as string;
}

type Block = { type: string; text?: string; name?: string; input?: unknown; id?: string };
type Resp = { content?: Block[]; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number; server_tool_use?: { web_search_requests?: number } }; error?: { type?: string; message?: string } };

async function post(key: string, body: object, timeoutMs: number): Promise<Resp> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    const j = (await r.json().catch(() => ({}))) as Resp;
    if (!r.ok) {
      const msg = j.error?.message ?? "";
      if (r.status === 401 || r.status === 403) throw new ClaudeError("Claude API anahtarı geçersiz.", "auth");
      if (/credit balance|billing|insufficient/i.test(msg)) throw new ClaudeError("Claude kredisi bitti. console.anthropic.com → Billing.", "quota");
      if (r.status === 429 || r.status === 529) throw new ClaudeError("Claude şu an yoğun, biraz sonra tekrar dene.", "quota");
      throw new ClaudeError("Claude hata verdi: " + (msg || r.status), "api");
    }
    return j;
  } catch (e) {
    if (e instanceof ClaudeError) throw e;
    throw new ClaudeError("Claude'a ulaşılamadı (ağ / zaman aşımı).", "network");
  } finally {
    clearTimeout(t);
  }
}

export async function testClaudeKey(key: string) {
  await post(key.trim(), { model: CLAUDE_TEXT_MODEL, max_tokens: 8, messages: [{ role: "user", content: "ok" }] }, 20000);
}

function imageBlock(u: string) {
  const m = u.match(/^data:(image\/[a-z+]+);base64,(.*)$/i);
  if (m) return { type: "image", source: { type: "base64", media_type: m[1].toLowerCase() === "image/jpg" ? "image/jpeg" : m[1].toLowerCase(), data: m[2] } };
  return { type: "image", source: { type: "url", url: u } };
}

export async function askClaude<T>(opts: {
  system: string;
  user: string;
  schemaName: string;
  schema: object;
  timeoutMs?: number;
  webSearch?: boolean;
  images?: string[];
}): Promise<{ data: T; inT: number; outT: number; web: number; model: string }> {
  const key = await claudeKey();
  const tool = { name: "cevap", description: `Return the final answer (${opts.schemaName}) exactly in this JSON shape.`, input_schema: opts.schema };
  const tools: object[] = [tool];
  if (opts.webSearch) tools.push({ type: "web_search_20250305", name: "web_search", max_uses: 5, user_location: { type: "approximate", country: "US" } });
  const userContent = opts.images?.length ? [{ type: "text", text: opts.user }, ...opts.images.map(imageBlock)] : opts.user;
  const messages: { role: "user" | "assistant"; content: unknown }[] = [{ role: "user", content: userContent }];
  const system = opts.system + (opts.webSearch ? "\n\nWhen you are done (after any web searches), you MUST call the `cevap` tool with the final answer." : "\n\nAnswer only by calling the `cevap` tool.");
  let inT = 0;
  let outT = 0;
  let web = 0;
  for (let turn = 0; turn < 4; turn++) {
    const r = await post(
      key,
      { model: CLAUDE_TEXT_MODEL, max_tokens: 8000, system, messages, tools, tool_choice: opts.webSearch ? { type: "auto" } : { type: "tool", name: "cevap" } },
      opts.timeoutMs ?? 90000,
    );
    inT += r.usage?.input_tokens ?? 0;
    outT += r.usage?.output_tokens ?? 0;
    web += r.usage?.server_tool_use?.web_search_requests ?? 0;
    const use = (r.content ?? []).find((b) => b.type === "tool_use" && b.name === "cevap");
    if (use) return { data: use.input as T, inT, outT, web, model: CLAUDE_TEXT_MODEL };
    // web aramasından sonra durakladıysa (pause_turn) ya da araca geçmediyse: devam ettir
    messages.push({ role: "assistant", content: r.content ?? [] });
    if (r.stop_reason !== "pause_turn") {
      const txt = (r.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
      const m = txt.match(/\{[\s\S]*\}/);
      if (m) {
        try {
          return { data: JSON.parse(m[0]) as T, inT, outT, web, model: CLAUDE_TEXT_MODEL };
        } catch {}
      }
      messages.push({ role: "user", content: "Now call the `cevap` tool with the final answer." });
    }
  }
  throw new ClaudeError("Claude'un cevabı okunamadı. Tekrar dene.", "api");
}

export const claudeCost = (inT: number, outT: number, web: number) => (inT * PRICE.in + outT * PRICE.out) / 1e6 + web * WEB;
