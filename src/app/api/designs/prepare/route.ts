import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { cleanDesign, fitToPrint } from "@/lib/print-prep";
import { accessToken, uploadFile } from "@/lib/drive-oauth";

export const maxDuration = 120;

type Sb = Awaited<ReturnType<typeof createClient>>;

/** Baskıya hazırla: temizlik + (geçici) klasik büyütmeyle 4200×4800 300 DPI dosya.
 *  Ana tasarım hazırlanınca yapay zekâ koyu sürümü de hazırlanır (Upscayl klasörüne birlikte gider). */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { id?: string } | null;
  const id = String(body?.id ?? "");
  const r = await prepById(supabase, u.user.id, id);
  if (r.ok) {
    const { data: kids } = await supabase.from("designs").select("id").eq("dark_of", id).eq("status", "ok").eq("print_status", "none");
    for (const k of kids ?? []) await prepById(supabase, u.user.id, k.id as string).catch(() => null);
  }
  return NextResponse.json(r, { status: r.status ?? 200 });
}

async function prepById(supabase: Sb, uid: string, id: string): Promise<{ ok: boolean; error?: string; status?: number; report?: unknown; scale?: number }> {
  const { data: d } = await supabase.from("designs").select("id, storage_path, status, shop_id, prep_report").eq("id", id).maybeSingle();
  if (!d || d.status !== "ok" || !d.storage_path) return { ok: false, error: "Tasarım bulunamadı.", status: 404 };

  const { data: file, error: dlErr } = await supabase.storage.from("designs").download(d.storage_path);
  if (dlErr || !file) return { ok: false, error: "Tasarım dosyası okunamadı.", status: 500 };

  try {
    const { png: clean, report } = await cleanDesign(Buffer.from(await file.arrayBuffer()));
    const { png: print, scale } = await fitToPrint(clean);
    const base = `${uid}/${d.id}`;
    const up1 = await supabase.storage.from("designs").upload(`${base}-clean.png`, clean, { contentType: "image/png", upsert: true });
    const up2 = await supabase.storage.from("designs").upload(`${base}-print.png`, print, { contentType: "image/png", upsert: true });
    if (up1.error || up2.error) throw new Error("Dosya kaydedilemedi.");

    // Drive bağlıysa: temiz dosyayı "Büyütülecek" klasörüne koy (Upscayl oradan alır)
    let driveTodoId: string | null = null;
    let driveNote = "Drive bağlı değil";
    const { data: dw } = await supabase.from("drive_oauth").select("todo_folder_id").maybeSingle();
    if (dw?.todo_folder_id) {
      try {
        const token = await accessToken();
        // Dosya adı mağaza adıyla başlar: ara klasörler ortak, karışmasın
        let shopName = "Genel";
        if (d.shop_id) {
          const { data: shop } = await supabase.from("shops").select("name").eq("id", d.shop_id).maybeSingle();
          if (shop?.name) shopName = shop.name as string;
        }
        const safe = shopName.replace(/[^A-Za-z0-9]+/g, "") || "Genel";
        const f = await uploadFile(token, dw.todo_folder_id as string, `${safe}-${d.id.slice(0, 8)}.png`, clean);
        driveTodoId = f.id;
        driveNote = "Büyütülecek klasörüne kondu";
      } catch {
        driveNote = "Drive'a yazılamadı";
      }
    }
    await supabase
      .from("designs")
      .update({
        clean_path: `${base}-clean.png`,
        print_path: `${base}-print.png`,
        print_status: "clean",
        drive_todo_id: driveTodoId,
        prep_report: { ...(((d.prep_report as { placement?: string } | null)?.placement ? { placement: (d.prep_report as { placement: string }).placement } : {})), ...keepOnPrep(d.prep_report), ...report, classicScale: Math.round(scale * 100) / 100, preparedAt: new Date().toISOString(), drive: driveNote },
      })
      .eq("id", d.id);
    return { ok: true, report, scale };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Hazırlanamadı." };
  }
}

/** Temizlemede korunanlar: elle eklenen koyu tişört konturu/yazı rengi, açık tişört siyah yazı ve tek seferlik şablon ayarı */
function keepOnPrep(pr: unknown): Record<string, unknown> {
  const r = (pr ?? {}) as Record<string, unknown> & { dark?: { kind?: string } | null };
  const out: Record<string, unknown> = {};
  if (r.dark?.kind === "outline") {
    out.dark = r.dark;
    if (r.dark_prev) out.dark_prev = r.dark_prev;
  }
  if (r.tpl_override) out.tpl_override = r.tpl_override;
  const lt = r.light as { kind?: string } | null | undefined;
  if (lt?.kind === "manual") out.light = lt;
  return out;
}
