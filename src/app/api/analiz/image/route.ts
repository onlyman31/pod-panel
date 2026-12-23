import { NextResponse, type NextRequest } from "next/server";
import { applyImageUpload } from "@/app/(panel)/analiz/edit-actions";

export const maxDuration = 60;

/** Düzelt sayfası → bilgisayardan görsel ekleme (sunucu işlemi 1 MB sınırına takılmasın diye ayrı kapı).
 *  Etsy'ye ancak formda onay=1 varsa gider. */
export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ ok: false, error: "Geçersiz istek" }, { status: 400 });
  const lid = Number(form.get("listingId"));
  if (!Number.isFinite(lid) || lid <= 0) return NextResponse.json({ ok: false, error: "İlan yok" }, { status: 400 });
  const r = await applyImageUpload(lid, form, form.get("onay") === "1");
  return NextResponse.json(r, { status: r.ok ? 200 : 400 });
}
