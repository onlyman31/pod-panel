import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const maxDuration = 60;

/** ChatGPT köprüsü eklentisinin kapısı: sıradaki görsel işini verir, sonucu parça parça alır.
 *  Yetki: role = 'gpt' olan 48 haneli bağlantı anahtarı (sadece bu işleri yapabilir). */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { token?: string; action?: "claim" | "chunk" | "finish"; id?: number; seq?: number; data?: string; error?: string } | null;
  const token = String(body?.token ?? "");
  if (!/^[0-9a-f]{48}$/.test(token)) return NextResponse.json({ error: "yetkisiz" }, { status: 401 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

  if (body?.action === "claim") {
    const { data, error } = await sb.rpc("gpt_claim", { p_token: token });
    if (error) return NextResponse.json({ error: "yetkisiz" }, { status: 401 });
    const job = (data as { id: number; prompt: string; refs: string[]; width: number; height: number }[] | null)?.[0] ?? null;
    return NextResponse.json({ job });
  }
  if (body?.action === "chunk") {
    const d = String(body.data ?? "");
    if (!body.id || body.seq == null || !d || d.length > 3_000_000) return NextResponse.json({ error: "eksik" }, { status: 400 });
    const { error } = await sb.rpc("gpt_chunk", { p_token: token, p_id: body.id, p_seq: body.seq, p_data: d });
    if (error) return NextResponse.json({ error: "yetkisiz" }, { status: 401 });
    return NextResponse.json({ ok: true });
  }
  if (body?.action === "finish") {
    if (!body.id) return NextResponse.json({ error: "eksik" }, { status: 400 });
    const { error } = await sb.rpc("gpt_finish", { p_token: token, p_id: body.id, p_error: body.error ? String(body.error).slice(0, 300) : null });
    if (error) return NextResponse.json({ error: "yetkisiz" }, { status: 401 });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "bilinmeyen işlem" }, { status: 400 });
}
