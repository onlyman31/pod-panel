import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const maxDuration = 20;

/** Telegram → panel: hatırlatmadaki "✅ Yapıldı" düğmesi. Yetki: setWebhook'ta verilen gizli anahtar (başlıkta gelir). */
export async function POST(req: NextRequest) {
  const secret = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!/^[0-9a-f]{48}$/.test(secret)) return NextResponse.json({ ok: false }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { callback_query?: { id: string; data?: string } } | null;
  const cq = body?.callback_query;
  const m = /^([gh]):(\d{4}-\d{2}-\d{2})$/.exec(cq?.data ?? "");
  if (!cq || !m) return NextResponse.json({ ok: true });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const kind = m[1] === "g" ? "gunluk" : "haftalik";
  const { data, error } = await sb.rpc("hatirlat_isaretle", { p_secret: secret, p_kind: kind, p_day: m[2] });
  if (error || !data) return NextResponse.json({ ok: false }, { status: 401 });
  const { token, chat, uploaded } = data as { token: string; chat: string; uploaded: boolean };
  const tg = (method: string, payload: object) =>
    fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }).catch(() => null);
  const day = new Date(m[2] + "T12:00:00Z").toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
  await tg("answerCallbackQuery", { callback_query_id: cq.id, text: uploaded ? "✅ Kaydedildi" : "Kaydedildi, ama görüntü panelde yok" });
  if (!uploaded)
    await tg("sendMessage", {
      chat_id: chat,
      text: kind === "gunluk" ? `⚠️ ${day} için "Yapıldı" dedin ama o günün istatistik görüntüsü panelde yok. Panel → Veri yükleme → İstatistik'ten yapıştır.` : `⚠️ Haftalık "Yapıldı" dedin ama bu hafta reklam görüntüsü panelde yok. Panel → Veri yükleme → Reklam.`,
    });
  return NextResponse.json({ ok: true });
}
