import { NextResponse, type NextRequest } from "next/server";
import { createClient, getAuth } from "@/lib/supabase/server";
import { loadIpTerms } from "@/lib/trend-data";
import { AiError } from "@/lib/openai";
import { isProduct } from "@/lib/products";
import { analyzeRef, toDataUrl } from "@/lib/studio";

export const maxDuration = 150;

/** Referansı okur: stil + telif kontrolü + 3 özgün konsept */
export async function POST(req: NextRequest) {
  const me = await getAuth();
  if (!me) return NextResponse.json({ ok: false, error: "Giriş yapılmamış." }, { status: 401 });
  const supabase = await createClient();
  const body = (await req.json().catch(() => null)) as { refId?: string } | null;
  const { data: ref } = await supabase.from("design_refs").select("id, storage_path, product_type").eq("id", String(body?.refId ?? "")).maybeSingle();
  if (!ref) return NextResponse.json({ ok: false, error: "Referans bulunamadı." });
  const { data: f } = await supabase.storage.from("designs").download(ref.storage_path as string);
  if (!f) return NextResponse.json({ ok: false, error: "Referans görseli okunamadı." });
  try {
    const { dataUrl } = await toDataUrl(Buffer.from(await f.arrayBuffer()));
    const product = isProduct(ref.product_type as string) ? (ref.product_type as "tshirt") : "tshirt";
    const a = await analyzeRef(dataUrl, product, await loadIpTerms(supabase));
    await supabase.from("design_refs").update({ analysis: a, ip_status: a.ip_status, title: a.title_tr.slice(0, 80) }).eq("id", ref.id);
    return NextResponse.json({ ok: true, analysis: a });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof AiError ? e.message : "Referans okunamadı, tekrar dene." });
  }
}
