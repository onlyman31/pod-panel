import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const maxDuration = 60;

/** eRank sayfasında çalışan günlük görevin kapısı: bekleyen aramaları verir, sonuçları bankaya yazar.
 *  Yetki: hesaba özel 48 haneli eRank bağlantı anahtarı (sadece bu iki işi yapabilir). */
const ORIGIN = "https://members.erank.com";
const cors = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: cors });
}

type Item = { keyword: string; searches: number; clicks: number; ctr: number; competition: number | null; chars: number; trend: { date: string; value: number }[] };

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as {
    token?: string;
    action?: "pending" | "ingest";
    limit?: number;
    seed?: string;
    items?: Item[];
    failed?: boolean;
    note?: string;
  } | null;
  const token = String(body?.token ?? "");
  if (!/^[0-9a-f]{48}$/.test(token)) return NextResponse.json({ error: "yetkisiz" }, { status: 401, headers: cors });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (body?.action === "pending") {
    const { data, error } = await sb.rpc("kw_pending", { p_token: token, p_limit: Math.min(Number(body.limit) || 20, 60) });
    if (error) return NextResponse.json({ error: "yetkisiz" }, { status: 401, headers: cors });
    return NextResponse.json({ seeds: (data ?? []).map((r: { seed: string }) => r.seed) }, { headers: cors });
  }
  if (body?.action === "ingest" && typeof body.seed === "string") {
    const items = (Array.isArray(body.items) ? body.items : []).slice(0, 1200).map((i) => ({
      keyword: String(i.keyword ?? "").slice(0, 140),
      searches: Math.max(0, Math.round(Number(i.searches) || 0)),
      clicks: Math.max(0, Math.round(Number(i.clicks) || 0)),
      ctr: Math.max(0, Math.round(Number(i.ctr) || 0)),
      competition: i.competition == null || !Number.isFinite(Number(i.competition)) ? null : Math.round(Number(i.competition)),
      chars: Math.round(Number(i.chars) || String(i.keyword ?? "").length),
      trend: Array.isArray(i.trend) ? i.trend.slice(-12).map((t) => ({ date: String(t.date).slice(0, 12), value: Number(t.value) || 0 })) : [],
    }));
    const { data, error } = await sb.rpc("kw_ingest", { p_token: token, p_seed: body.seed, p_items: items, p_failed: !!body.failed, p_note: body.note ?? null });
    if (error) return NextResponse.json({ error: "yazılamadı" }, { status: 400, headers: cors });
    return NextResponse.json({ saved: data }, { headers: cors });
  }
  return NextResponse.json({ error: "geçersiz istek" }, { status: 400, headers: cors });
}
