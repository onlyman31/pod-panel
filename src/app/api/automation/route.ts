import { randomBytes } from "node:crypto";
import { after, NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** ▶ Otomasyonu başlat / ■ Durdur */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { action?: "start" | "stop" } | null;
  if (b?.action === "stop") {
    await supabase.from("automation").upsert({ stopped: true, status: "stopped", note: "Durduruldu", updated_at: new Date().toISOString() });
    return NextResponse.json({ ok: true });
  }
  const runId = randomBytes(6).toString("hex");
  await supabase.from("automation").upsert({ run_id: runId, status: "running", stopped: false, done: 0, note: "Başladı", started_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  const origin = req.nextUrl.origin;
  const cookie = req.headers.get("cookie") ?? "";
  after(async () => {
    await fetch(origin + "/api/automation/step", { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify({ runId }) }).catch(() => null);
  });
  return NextResponse.json({ ok: true, runId });
}
