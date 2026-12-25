import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { parseRadar } from "@/lib/radar-parse";

// Bilgisayardaki Telegram okuyucusu buraya gelir (köprü anahtarıyla). Sadece kanal mesajlarını alır, hiçbir yere bir şey göndermez.
const sb = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
const tokOk = (t: unknown): t is string => typeof t === "string" && /^[0-9a-f]{48}$/.test(t);

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token");
  if (!tokOk(token)) return NextResponse.json({ ok: false, error: "yetkisiz" }, { status: 401 });
  const { data, error } = await sb().rpc("radar_last", { p_token: token });
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 401 });
  return NextResponse.json({ ok: true, last: Number(data ?? 0) });
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as { token?: unknown; messages?: { id: number; date: string; text: string }[] } | null;
  if (!tokOk(b?.token)) return NextResponse.json({ ok: false, error: "yetkisiz" }, { status: 401 });
  const rows: Record<string, unknown>[] = [];
  const broken: number[] = [];
  for (const m of (b?.messages ?? []).slice(0, 200)) {
    if (!m || typeof m.text !== "string" || !Number.isFinite(Number(m.id))) continue;
    const p = parseRadar(m.text);
    if (p.looksLikeRadar && !p.items.length) broken.push(Number(m.id));
    for (const it of p.items) rows.push({ ...it, msg_id: Number(m.id), posted_at: m.date ?? "" });
  }
  const alert = broken.length ? `mesaj düzeni değişmiş olabilir, ${broken.length} mesaj okunamadı (mesaj no: ${broken.slice(0, 5).join(", ")}). Panelde okuyucunun güncellenmesi gerekiyor.` : null;
  const { data, error } = await sb().rpc("radar_ingest", { p_token: b!.token, p_rows: rows, p_alert: alert });
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, items: rows.length, added: data, broken: broken.length });
}
