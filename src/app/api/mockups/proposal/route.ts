import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Çerçeve önerisi (Claude'un çizdiği): GET tüm şablonları (taslaklar dahil) listeler,
 * POST bir şablona önerilen 4 köşeyi yazar. Şablon TASLAK kalır: kullanıcı düzenleyicide
 * görüp Kaydet'e basınca kullanıma açılır.
 */
async function auth() {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  return u.user ? supabase : null;
}

export async function GET() {
  const supabase = await auth();
  if (!supabase) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const { data } = await supabase.from("mockup_templates").select("id, product, name, color, kind, enabled, storage_path, cfg").order("product").order("name");
  const list = data ?? [];
  const { data: sig } = list.length ? await supabase.storage.from("mockups").createSignedUrls(list.map((t) => t.storage_path as string), 3600) : { data: [] };
  const url = new Map((sig ?? []).map((s) => [s.path, s.signedUrl]));
  return NextResponse.json({
    ok: true,
    templates: list.map((t) => {
      const cfg = (t.cfg as { draft?: boolean; proposed?: boolean; areas?: Record<string, unknown>[] } | null) ?? {};
      const a = (cfg.areas?.[0] ?? {}) as Record<string, unknown>;
      return {
        id: t.id,
        product: t.product,
        name: t.name,
        color: t.color,
        kind: t.kind,
        enabled: t.enabled,
        draft: !!cfg.draft,
        proposed: !!cfg.proposed,
        corners: Array.isArray(a.corners) ? a.corners : null,
        url: url.get(t.storage_path as string) ?? null,
      };
    }),
  });
}

export async function POST(req: NextRequest) {
  const supabase = await auth();
  if (!supabase) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { id?: string; corners?: number[][]; color?: string; kind?: string } | null;
  const c = body?.corners;
  if (!body?.id || !Array.isArray(c) || c.length !== 4 || c.some((q) => !Array.isArray(q) || q.length !== 2 || q.some((v) => !Number.isFinite(v))))
    return NextResponse.json({ ok: false, error: "Geçersiz çerçeve." }, { status: 400 });
  const { data: t } = await supabase.from("mockup_templates").select("cfg").eq("id", body.id).maybeSingle();
  if (!t) return NextResponse.json({ ok: false, error: "Şablon yok." }, { status: 404 });
  const cfg = structuredClone((t.cfg as { draft?: boolean; areas?: Record<string, unknown>[] } | null) ?? {}) as Record<string, unknown> & { areas?: Record<string, unknown>[] };
  if (!cfg.draft) return NextResponse.json({ ok: false, error: "Bu şablonun çerçevesi zaten kaydedilmiş; dokunulmadı." }, { status: 409 });
  const corners = c.map((q) => q.map((v) => Math.round(Math.max(-20000, Math.min(20000, v)))));
  const xs = corners.map((q) => q[0]);
  const ys = corners.map((q) => q[1]);
  const areas = cfg.areas?.length ? cfg.areas : [{ type: "tisort", align: "top" }];
  areas[0] = { ...areas[0], rect: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], angle: 0, folded: false, print_scale: 1, fill: true, corners };
  cfg.areas = areas;
  cfg.proposed = true; // taslak kalır; kullanıcı Kaydet'e basınca kullanıma açılır
  const patch: Record<string, unknown> = { cfg };
  if (typeof body.color === "string" && body.color.trim()) patch.color = body.color.trim().slice(0, 40);
  if (body.kind === "katli" || body.kind === "model") patch.kind = body.kind;
  const { error } = await supabase.from("mockup_templates").update(patch).eq("id", body.id);
  return NextResponse.json({ ok: !error, error: error ? "Kaydedilemedi." : null });
}
