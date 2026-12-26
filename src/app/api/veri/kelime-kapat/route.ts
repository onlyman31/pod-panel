import { clearAnalysisCache } from "@/lib/analysis-cache";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Reklam kelimesini "Etsy'de kapattım" diye işaretler (Etsy'ye dokunmaz) */
export async function POST(req: NextRequest) {
  clearAnalysisCache();
  const supabase = await createClient();
  const body = (await req.json().catch(() => null)) as { id?: number; closed?: boolean } | null;
  if (!body?.id) return NextResponse.json({ ok: false }, { status: 400 });
  const { error } = await supabase.from("ad_keywords").update({ closed: !!body.closed }).eq("id", body.id);
  return NextResponse.json({ ok: !error });
}
