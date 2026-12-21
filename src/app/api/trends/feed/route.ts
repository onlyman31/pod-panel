import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { runPodFeed } from "@/lib/hot-trends";

export const maxDuration = 300;

/** Zamanlayıcı (Supabase, 2 saatte bir) buraya gizli anahtarla istek atar; süresi dolan şirketlerin POD akışı yazılır */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { token?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token : "";
  if (!/^[0-9a-f]{64}$/.test(token)) return NextResponse.json({ error: "yetkisiz" }, { status: 401 });
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: ok } = await supabase.rpc("trends_token_ok", { p_token: token });
  if (ok !== true) return NextResponse.json({ error: "yetkisiz" }, { status: 401 });
  const n = await runPodFeed(supabase, token);
  return NextResponse.json({ ok: true, cards: n });
}
