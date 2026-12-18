import { after, NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { scanAll } from "@/lib/trend-sources";
import { runHotCards } from "@/lib/hot-trends";

export const maxDuration = 300;

/** Zamanlayıcı (Supabase) buraya gizli anahtarla istek atar; panel tarar ve veritabanına yazar */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { token?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token : "";
  if (!/^[0-9a-f]{64}$/.test(token)) return NextResponse.json({ error: "yetkisiz" }, { status: 401 });

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: ok } = await supabase.rpc("trends_token_ok", { p_token: token });
  if (ok !== true) return NextResponse.json({ error: "yetkisiz" }, { status: 401 });

  const scan = await scanAll();
  const { data: added, error } = await supabase.rpc("trends_ingest", {
    p_token: token,
    p_items: scan.items,
    p_ok: scan.ok,
    p_failed: scan.failed,
  });
  if (error) return NextResponse.json({ error: "kaydedilemedi" }, { status: 500 });
  // Cevaptan sonra: o gün patlayan olaylar için "sıcak gündem" kartları
  after(async () => {
    await runHotCards(supabase, token);
  });
  return NextResponse.json({ ok: scan.ok, failed: scan.failed.length, items: scan.items.length, added });
}
