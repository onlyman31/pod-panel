import { after, NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { EtsyError } from "@/lib/etsy";
import { fixDraft, sendDraft, type EtsyState } from "@/lib/etsy-draft";

export const maxDuration = 300;

/**
 * Kuyruktaki tasarımları Etsy'ye TASLAK gönderir (tek ya da toplu). Hemen döner; iş sunucuda sırayla yürür.
 * Durum designs.etsy'de. Yayınlama YOK.
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { ids?: string[] } | null;
  const ids = [...new Set((b?.ids ?? []).map(String))].slice(0, 25);
  if (!ids.length) return NextResponse.json({ ok: false, error: "Tasarım seçilmedi." });

  const { data: rows } = await supabase.from("designs").select("id, etsy").in("id", ids);
  const todo = (rows ?? []).filter((r) => {
    const s = r.etsy as EtsyState | null;
    if (s?.listingId && s.status === "done") return false;
    if (s?.status === "running" && Date.now() - new Date(s.at).getTime() < 8 * 60_000) return false;
    return true;
  });
  const { count: sent } = await supabase.from("designs").select("id", { count: "exact", head: true }).not("etsy->listingId", "is", null);

  const set = (id: string) => async (s: Partial<EtsyState>) => {
    const { data: cur } = await supabase.from("designs").select("etsy").eq("id", id).maybeSingle();
    const next = { ...((cur?.etsy as EtsyState | null) ?? {}), ...s, at: new Date().toISOString() };
    await supabase.from("designs").update({ etsy: next }).eq("id", id);
  };
  for (const r of todo) await set(r.id as string)({ status: "running", step: "Sırada", error: undefined, notes: undefined });

  after(async () => {
    let n = sent ?? 0;
    for (const r of todo) {
      const id = r.id as string;
      try {
        const res = await sendDraft(id, set(id), n);
        await set(id)({ status: "done", step: "", listingId: res.listingId, notes: res.notes, cover: res.cover, sku: res.sku, section: res.section });
        n++;
      } catch (e) {
        await set(id)({ status: "error", step: "", error: e instanceof EtsyError ? e.message : e instanceof Error ? e.message : "Bilinmeyen hata" });
      }
    }
  });
  return NextResponse.json({ ok: true, started: todo.length, skipped: ids.length - todo.length });
}

/** Önceden gönderilmiş taslağa SKU + bölüm uygula */
export async function PUT(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as { id?: string } | null;
  try {
    return NextResponse.json({ ok: true, etsy: await fixDraft(String(b?.id ?? "")) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

/** Kapak seçimi (gönderilmeden önce) */
export async function PATCH(req: NextRequest) {
  const supabase = await createClient();
  const b = (await req.json().catch(() => null)) as { id?: string; cover?: string } | null;
  if (!b?.id) return NextResponse.json({ ok: false });
  const { data: cur } = await supabase.from("designs").select("etsy").eq("id", b.id).maybeSingle();
  await supabase.from("designs").update({ etsy: { ...((cur?.etsy as object) ?? {}), cover: b.cover ?? null } }).eq("id", b.id);
  return NextResponse.json({ ok: true });
}
