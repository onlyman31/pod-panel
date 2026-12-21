import { after, NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { setAuto, STUDIO_OR, type AutoState } from "@/lib/automation";
import { buildDesignVideo } from "@/lib/design-video";
import type { SeoResult } from "@/lib/seo";

export const maxDuration = 300;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Otomasyonun bir adımı: sıradaki tasarımı alır, eksik olanı yapar
 * (sakla → temizlik → mockup → SEO → video → kuyruk), sonra bir sonrakini başlatır.
 * Pasife alınan tasarımlara dokunmaz.
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false }, { status: 401 });
  const { runId } = ((await req.json().catch(() => null)) ?? {}) as { runId?: string };
  const { data: run } = await supabase.from("automation").select("run_id, stopped, done").maybeSingle();
  if (!run || run.run_id !== runId || run.stopped) return NextResponse.json({ ok: true, ended: true });

  const { data: rows } = await supabase
    .from("designs")
    .select("id, saved, print_status, seo, video, queued_at, auto, product_type, variant, dark_of, parent_id, status, mock_tpls")
    .or(STUDIO_OR)
    .eq("status", "ok")
    .eq("auto_paused", false)
    .order("created_at", { ascending: true })
    .limit(300);
  const { data: tpls } = await supabase.from("mockup_templates").select("id, product").eq("enabled", true);
  const tplCount = (p: string, sel?: string[] | null) =>
    sel ? sel.filter((x) => (tpls ?? []).some((t) => t.id === x)).length : (tpls ?? []).filter((t) => t.product === p).length || (tpls ?? []).filter((t) => t.product === "tshirt").length;
  const ids = (rows ?? []).map((r) => r.id as string);
  const { data: mc } = ids.length ? await supabase.from("design_mockups").select("design_id").in("design_id", ids) : { data: [] };
  const mockCount = new Map<string, number>();
  for (const m of mc ?? []) mockCount.set(m.design_id as string, (mockCount.get(m.design_id as string) ?? 0) + 1);

  const seoOk = (s: SeoResult | null) => !!s && s.status === "ready" && (s.tags?.length ?? 0) >= 13 && !!s.title;
  const isColor = (r: { dark_of?: unknown; variant?: unknown; parent_id?: unknown }) => !!r.dark_of || (r.variant === "light" && !!r.parent_id);
  const next = (rows ?? []).find((r) => {
    if (isColor(r)) return false;
    if ((r.auto as AutoState | null)?.run === runId) return false;
    const complete = !!r.queued_at && !!r.video;
    return !complete;
  });
  const left = (rows ?? []).filter((r) => !isColor(r) && (r.auto as AutoState | null)?.run !== runId && !(r.queued_at && r.video)).length;

  if (!next) {
    await supabase.from("automation").update({ status: "done", note: "Bitti", updated_at: new Date().toISOString() }).eq("run_id", runId);
    return NextResponse.json({ ok: true, ended: true });
  }
  await supabase.from("automation").update({ note: `${left} tasarım kaldı`, updated_at: new Date().toISOString() }).eq("run_id", runId);

  const origin = req.nextUrl.origin;
  const cookie = req.headers.get("cookie") ?? "";
  const call = async (path: string, b: object) => {
    const r = await fetch(origin + path, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(b) });
    return (await r.json().catch(() => null)) as { ok?: boolean; error?: string; noTemplates?: boolean; seo?: SeoResult } | null;
  };
  const id = next.id as string;

  after(async () => {
    try {
      await setAuto(id, { run: runId!, status: "running", step: "Başlıyor", error: undefined, note: undefined });
      if (!next.saved) await supabase.from("designs").update({ saved: true }).eq("id", id);
      if (!next.print_status || next.print_status === "none") {
        await setAuto(id, { step: "Temizlik" });
        const r = await call("/api/designs/prepare", { id });
        if (!r?.ok) throw new Error(r?.error ?? "Temizlenemedi.");
      }
      if ((mockCount.get(id) ?? 0) < tplCount(next.product_type as string, next.mock_tpls as string[] | null)) {
        await setAuto(id, { step: "Mockup" });
        const r = await call("/api/designs/mockups", { id });
        if (!r?.ok && !r?.noTemplates) throw new Error(r?.error ?? "Mockup yapılamadı.");
      }
      let seo = next.seo as SeoResult | null;
      if (!seoOk(seo)) {
        await setAuto(id, { step: "SEO" });
        let r = await call("/api/designs/seo", { designId: id });
        seo = r?.seo ?? null;
        // eRank kelimeleri arka planda toplanıyor: ~4 dk bekle
        for (let i = 0; i < 5 && seo && !seoOk(seo) && (seo.status === "waiting" || seo.partial); i++) {
          await sleep(45_000);
          r = await call("/api/designs/seo", { designId: id });
          seo = r?.seo ?? seo;
        }
      }
      if (!next.video) {
        await setAuto(id, { step: "Video" });
        await buildDesignVideo(id);
      }
      if (seoOk(seo)) {
        await supabase.from("designs").update({ queued_at: next.queued_at ?? new Date().toISOString() }).eq("id", id);
        await setAuto(id, { status: "done", step: "" });
      } else {
        await setAuto(id, { status: "waiting", step: "", note: "SEO eRank kelimelerini bekliyor; otomasyonu sonra tekrar başlat." });
      }
      const { data: cur } = await supabase.from("automation").select("done").maybeSingle();
      await supabase.from("automation").update({ done: (cur?.done ?? 0) + 1, updated_at: new Date().toISOString() }).eq("run_id", runId);
    } catch (e) {
      await setAuto(id, { status: "error", step: "", error: e instanceof Error ? e.message : "Olmadı." });
    }
    await fetch(origin + "/api/automation/step", { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify({ runId }) }).catch(() => null);
  });
  return NextResponse.json({ ok: true, id });
}
