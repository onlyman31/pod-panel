import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const maxDuration = 30;

/** Köprü eklentisinin kapısı: Etsy İstatistik rakamlarını yazar. Yetki: hesaba özel 48 haneli köprü anahtarı
 *  (sadece istatistik yazabilir; okuma, silme ya da Etsy'de işlem yetkisi yok). */
type Row = { id: number; visits: number; favorites: number; orders: number; revenue: number };

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { token?: string; action?: string; range?: string; day?: string | null; rows?: Row[]; rowsCount?: number } | null;
  const token = String(body?.token ?? "");
  if (!/^[0-9a-f]{48}$/.test(token)) return NextResponse.json({ error: "yetkisiz" }, { status: 401 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  if (body?.action === "carts") {
    const c = body as unknown as { period?: string; carts?: number; listings?: number; revenue?: number };
    const period = String(c.period ?? "");
    if (!/^(gun:\d{4}-\d{2}-\d{2}|last_7|last_30)$/.test(period)) return NextResponse.json({ error: "geçersiz dönem" }, { status: 400 });
    const { error } = await sb.rpc("kopru_carts", { p_token: token, p_period: period, p_carts: Math.round(Number(c.carts) || 0), p_listings: Math.round(Number(c.listings) || 0), p_revenue: Number(c.revenue) || 0 });
    if (error) return NextResponse.json({ error: error.message.includes("yetkisiz") ? "yetkisiz" : "yazılamadı" }, { status: 400 });
    return NextResponse.json({ ok: true });
  }
  if (body?.action === "badges") {
    const raw = (body as unknown as { rows?: { id?: unknown; badges?: unknown }[] }).rows;
    const rows = (Array.isArray(raw) ? raw : []).slice(0, 400).map((r) => ({
      id: String(Math.trunc(Number(r.id) || 0)),
      badges: (Array.isArray(r.badges) ? r.badges : []).map((b) => String(b).slice(0, 40)).slice(0, 6),
    })).filter((r) => r.id !== "0");
    const { data, error } = await sb.rpc("kopru_badges", { p_token: token, p_rows: rows });
    if (error) return NextResponse.json({ error: error.message.includes("yetkisiz") ? "yetkisiz" : "yazılamadı" }, { status: 400 });
    return NextResponse.json({ saved: data });
  }
  if (body?.action === "totals") {
    const t = body as unknown as { range?: string; visits?: number; orders?: number; revenue?: number; conversion?: number | null; favorites?: number | null };
    const rg = String(t.range ?? "");
    if (!["today", "yesterday", "last_7", "last_30", "all_time"].includes(rg)) return NextResponse.json({ error: "geçersiz dönem" }, { status: 400 });
    const { error } = await sb.rpc("kopru_totals", {
      p_token: token,
      p_range: rg,
      p_visits: Math.round(Number(t.visits) || 0),
      p_orders: Math.round(Number(t.orders) || 0),
      p_revenue: Number(t.revenue) || 0,
      p_conversion: t.conversion == null ? null : Number(t.conversion),
      p_favorites: t.favorites == null ? null : Math.round(Number(t.favorites)),
    });
    if (error) return NextResponse.json({ error: error.message.includes("yetkisiz") ? "yetkisiz" : "yazılamadı" }, { status: 400 });
    return NextResponse.json({ ok: true });
  }
  const range = String(body?.range ?? "");
  if (!["today", "yesterday", "last_7", "last_30", "all_time"].includes(range)) return NextResponse.json({ error: "geçersiz dönem" }, { status: 400 });
  if (body?.action === "ingest") {
    const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, 200).map((r) => ({
      id: String(Math.trunc(Number(r.id) || 0)),
      visits: Math.max(0, Math.round(Number(r.visits) || 0)),
      favorites: Math.max(0, Math.round(Number(r.favorites) || 0)),
      orders: Math.max(0, Math.round(Number(r.orders) || 0)),
      revenue: Math.max(0, Number(r.revenue) || 0),
    }));
    const day = range === "yesterday" && /^\d{4}-\d{2}-\d{2}$/.test(String(body.day ?? "")) ? body.day : null;
    if (range === "yesterday" && !day) return NextResponse.json({ error: "gün yok" }, { status: 400 });
    const { data, error } = await sb.rpc("kopru_ingest", { p_token: token, p_range: range, p_day: day, p_rows: rows });
    if (error) return NextResponse.json({ error: error.message.includes("yetkisiz") ? "yetkisiz" : "yazılamadı" }, { status: error.message.includes("yetkisiz") ? 401 : 400 });
    return NextResponse.json({ saved: data });
  }
  if (body?.action === "done") {
    const { error } = await sb.rpc("kopru_done", { p_token: token, p_range: range, p_rows: Math.round(Number(body.rowsCount) || 0), p_note: null });
    if (error) return NextResponse.json({ error: "yazılamadı" }, { status: 400 });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "geçersiz istek" }, { status: 400 });
}
