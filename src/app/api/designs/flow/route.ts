import { after, NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 300;

type Flow = { status: "running" | "done" | "error"; step: "prep" | "mock" | "seo" | ""; at: string; error?: string; note?: string };

/**
 * Sakla / Devam et: hazırla → mockup → SEO işini SUNUCUDA yürütür.
 * Hemen cevap döner; iş arka planda sürer (sayfa kapansa da biter). Durum designs.prep_report.flow'da tutulur.
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { id?: string; prep?: boolean; mock?: boolean; seo?: boolean; tpls?: string[]; chain?: boolean } | null;
  const id = String(body?.id ?? "");
  const { data: d } = await supabase.from("designs").select("id, prep_report").eq("id", id).maybeSingle();
  if (!d) return NextResponse.json({ ok: false, error: "Tasarım bulunamadı." });

  const prev = (d.prep_report as { flow?: Flow } | null)?.flow;
  if (!body?.chain && prev?.status === "running" && Date.now() - new Date(prev.at).getTime() < 6 * 60_000) return NextResponse.json({ ok: true, already: true });

  const setFlow = async (f: Partial<Flow>) => {
    const { data: cur } = await supabase.from("designs").select("prep_report").eq("id", id).maybeSingle();
    const pr = (cur?.prep_report as Record<string, unknown> | null) ?? {};
    const flow = { ...((pr.flow as Flow) ?? {}), ...f, at: new Date().toISOString() };
    await supabase.from("designs").update({ prep_report: { ...pr, flow } }).eq("id", id);
  };
  await setFlow({ status: "running", step: "", error: undefined, note: undefined });

  const origin = req.nextUrl.origin;
  const cookie = req.headers.get("cookie") ?? "";
  const call = async (path: string, b: object) => {
    const r = await fetch(origin + path, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(b) });
    return (await r.json().catch(() => null)) as { ok?: boolean; error?: string; noTemplates?: boolean; seo?: { status?: string } } | null;
  };

  // Her adım ayrı sunucu çağrısında yürür (temizlik + 14 mockup tek çağrının 5 dk sınırını aşıp yarıda kalıyordu):
  // ilk adım biter bitmez kalan adımlar yeni bir çağrıya devredilir.
  const next = async (rest: { mock?: boolean; seo?: boolean }) => {
    const r = await fetch(origin + "/api/designs/flow", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ id, ...rest, ...(Array.isArray(body?.tpls) ? { tpls: body.tpls } : {}), chain: true }),
    }).catch(() => null);
    const j = r ? ((await r.json().catch(() => null)) as { ok?: boolean } | null) : null;
    if (!j?.ok) throw new Error("Sonraki adım başlatılamadı; ▶ Devam et ile sürdür.");
  };
  after(async () => {
    try {
      if (body?.prep) {
        await setFlow({ step: "prep" });
        const r = await call("/api/designs/prepare", { id });
        if (!r?.ok) throw new Error(r?.error ?? "Hazırlanamadı.");
        if (body?.mock || body?.seo) return await next({ mock: body?.mock, seo: body?.seo });
      }
      if (body?.mock) {
        await setFlow({ step: "mock" });
        const r = await call("/api/designs/mockups", Array.isArray(body?.tpls) ? { id, tpls: body.tpls } : { id });
        if (!r?.ok && !r?.noTemplates) throw new Error(r?.error ?? "Mockup yapılamadı.");
        if (body?.seo) return await next({ seo: true });
      }
      if (body?.seo) {
        await setFlow({ step: "seo" });
        const r = await call("/api/designs/seo", { designId: id });
        if (!r?.ok) throw new Error(r?.error ?? "SEO yazılamadı.");
        if (r.seo?.status === "waiting") await setFlow({ note: "SEO eRank kelimelerini bekliyor" });
      }
      await setFlow({ status: "done", step: "" });
    } catch (e) {
      await setFlow({ status: "error", error: e instanceof Error ? e.message : "Olmadı." });
    }
  });
  return NextResponse.json({ ok: true });
}
